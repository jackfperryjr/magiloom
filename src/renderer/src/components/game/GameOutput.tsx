import { useAtomValue, useSetAtom } from 'jotai'
import { createPortal } from 'react-dom'
import { useEffect, useRef, useState, useLayoutEffect, useCallback, memo, Fragment } from 'react'
import {
  outputLinesAtom,
  avatarsAtom,
  serverAvatarsAtom,
  aiAvatarsAtom,
  selfNameAtom,
  connectionStatusAtom,
  setOutputBufferSize,
  type OutputLine,
} from '../../store/game'
import { parseExpSkills, type ParsedExpSkill } from '../../lib/exp-parser'
import { listLineKind, listRowText, listBlockText } from '../../lib/listBlocks'
import type { LinkSpan } from '../../lib/sge-parser'
import { resolveAvatarSrc } from '../../lib/avatar'
import { promptFromLook } from '../../lib/lookPortrait'
import { artworkThumbUrl, artworkFullUrl } from '../../lib/artwork'
import { useEnsureAvatars } from '../../hooks/useAvatars'
import type { Highlight } from '../ui/HighlightsModal'
import { matchHighlight as matchHighlightRule } from '../../lib/rules'
import { onActivateKey } from '../../lib/a11y'

// ── Exp skill line helpers ────────────────────────────────────────────────────
interface ParsedInfoPair {
  label: string
  value: string
  bonus?: string
}

const MIND_COLORS_OUTPUT: Record<string, string> = {
  clear: 'var(--text-dim)',
  dabbling: '#6bc5a0',
  perusing: '#5fbcd4',
  learning: '#6badd0',
  absorbing: '#7b8fe8',
  'mind lock': '#e06060',
}

function mindColorOutput(word: string): string {
  return MIND_COLORS_OUTPUT[word.toLowerCase()] ?? 'var(--text-main)'
}

// INFO's own field names. Used both to recognise the line and, more importantly, to
// find where its second column starts — see parseInfoPairs.
const INFO_FIELDS =
  'Name|Race|Guild|Gender|Age|Circle|Strength|Reflex|Agility|Charisma|Discipline|Wisdom|' +
  'Intelligence|Stamina|Concentration|Favors|TDPs|PIRP Points|Encumbrance|Luck|Wealth|Debt|Max'
const INFO_START_RE = new RegExp(`^(?:${INFO_FIELDS})\\s*:`, 'i')
// Lines that open with an INFO field name but belong to other commands: EXP's lone
// "Circle: 200" header and PROFILE's "Name: Refia Highwind". INFO never starts a line
// with Circle (it rides the Gender row), and its Name row always carries Race too.
// Without this each became a one-row INFO run with its own Copy info button.
function isInfoStart(t: string): boolean {
  if (!INFO_START_RE.test(t)) return false
  if (/^Circle\s*:/i.test(t)) return false
  if (/^Name\s*:/i.test(t) && !/\bRace\s*:/i.test(t)) return false
  return true
}
const INFO_FIELD_RE = new RegExp(`^(?:${INFO_FIELDS})$`, 'i')
const INFO_HEAD_ROW_RE = /^(?:Name|Gender)$/i
// The eight attribute rows (Strength … Stamina) — spaced off as their own block.
const INFO_ATTR_ROW_RE = /^(?:Strength|Agility|Discipline|Intelligence|Stamina|Reflex|Charisma|Wisdom)$/i
// The gap is `\s*`, not `\s+`: a field name can end up butted straight against the
// previous value once the padding is gone, and a known field name is head enough.
// "PIRP Points" is INFO's one two-word label; spelled out so it isn't read as "Points".
const INFO_HEAD_RE = /(\s*)(PIRP Points|[A-Za-z]+)\s*:\s*/g
// A stat that's being buffed reads "136 +13". Only split a bare number followed by a
// signed number — anything looser would carve up values like "3 gold Kronars".
const INFO_BONUS_RE = /^(\d+)\s+([+-]\d+)$/

/**
 * Split an INFO line into its label/value columns.
 *
 * Column boundaries are found STRUCTURALLY, by locating the next field name, rather
 * than by looking for a wide gap. The gap can't be trusted: a buffed attribute
 * ("Discipline : 136 +13") arrives with the bonus in its own styled span, and the
 * XML path collapses runs of spaces when it reassembles the line — so the padding
 * that used to separate the columns is gone by the time we see it, and a gap-based
 * split swallowed the whole of the next column into the value.
 */
function parseInfoPairs(text: string): ParsedInfoPair[] {
  INFO_HEAD_RE.lastIndex = 0
  const heads: { label: string; at: number; from: number }[] = []
  let m: RegExpExecArray | null
  while ((m = INFO_HEAD_RE.exec(text)) !== null) {
    const gap = m[1]!,
      label = m[2]!
    // "Word:" starts a new column when it opens the line, when it's one of INFO's own
    // field names, or when the game did leave a real gap. Otherwise it's a colon
    // inside a value and splitting there would break the value in half.
    if (heads.length > 0 && !INFO_FIELD_RE.test(label) && gap.length < 2) continue
    heads.push({ label, at: m.index + gap.length, from: m.index + m[0].length })
  }

  const pairs: ParsedInfoPair[] = []
  heads.forEach((h, i) => {
    const raw = text.slice(h.from, i + 1 < heads.length ? heads[i + 1]!.at : text.length).trim()
    if (!raw) return
    const b = INFO_BONUS_RE.exec(raw)
    pairs.push(b ? { label: h.label, value: b[1]!, bonus: b[2]! } : { label: h.label, value: raw })
  })
  return pairs
}

/**
 * Copyable text for an INFO line, rebuilt from its columns rather than taken from
 * the raw line. The raw is only reliable when nothing on the line was styled (see
 * above), so pasting a full INFO screen used to come out aligned everywhere except
 * the one buffed row. Rebuilding every row keeps the block square.
 */
function infoCopyText(pairs: ParsedInfoPair[]): string {
  return pairs
    .map(p => `${p.label.padStart(13)} : ${p.value}${p.bonus ? ` ${p.bonus}` : ''}`.padEnd(30))
    .join('')
    .trimEnd()
}

// ── Preset class map ──────────────────────────────────────────────────────────
const PRESET_CLASS: Record<string, string> = {
  echo: 'preset-echo',
  'echo-script': 'preset-echo-script',
  system: 'preset-system',
  roomname: 'preset-roomname',
  roomdesc: 'preset-roomdesc',
  roomexits: 'preset-roomexits',
  // DR's flowing room render uses camelCase preset ids for name/desc:
  roomName: 'preset-roomname',
  roomDesc: 'preset-roomdesc',
  whisper: 'preset-whisper',
  speech: 'preset-speech',
  thought: 'preset-thought',
  bonus: 'preset-bonus',
  penalty: 'preset-penalty',
  warning: 'preset-warning',
  mono: 'preset-mono',
}

// Classes disabled for the active character — highlights tagged with one are
// skipped. Mirrors the _highlights module var (set from App on char load/toggle).
let _disabledClasses: ReadonlySet<string> = new Set()
export function setDisabledClasses(s: ReadonlySet<string>) {
  _disabledClasses = s
}

// Highlight matching lives in lib/rules.ts so the live renderer and the Test box in
// the highlights editor run the same code (and both go through the regex guard).
function matchHighlight(text: string, highlights: Highlight[]): Highlight | null {
  return matchHighlightRule(text, highlights, _disabledClasses)
}

// Splice inline bold substrings (and any clickable links) into `text`, returning
// a mix of plain text, <span.game-link> and <span.text-bold> nodes. Links and
// bold spans are assumed not to overlap; a span starting inside an earlier one
// is skipped defensively.
// `hlColor` (set when the line matches a text-color highlight) is applied inline
// to the bold spans so the highlight wins — otherwise `.text-bold`'s own color
// rule would override the color inherited from the parent line div.
function buildSpans(text: string, links: LinkSpan[], bolds: string[], hlColor?: string): React.ReactNode[] {
  type Mark = { start: number; end: number; kind: 'link'; link: LinkSpan } | { start: number; end: number; kind: 'bold' }
  const marks: Mark[] = []
  for (const l of links) {
    if (!l.text) continue
    const idx = text.indexOf(l.text)
    if (idx >= 0) marks.push({ start: idx, end: idx + l.text.length, kind: 'link', link: l })
  }
  for (const b of bolds) {
    if (!b) continue
    const idx = text.indexOf(b)
    if (idx >= 0) marks.push({ start: idx, end: idx + b.length, kind: 'bold' })
  }
  marks.sort((a, b) => a.start - b.start)

  const parts: React.ReactNode[] = []
  let pos = 0,
    key = 0
  for (const m of marks) {
    if (m.start < pos) continue // overlaps an earlier span — skip
    if (m.start > pos) parts.push(<span key={key++}>{text.slice(pos, m.start)}</span>)
    if (m.kind === 'link') {
      const link = m.link
      parts.push(
        <span
          key={key++}
          className="game-link"
          role="button"
          tabIndex={-1}
          onClick={() => _sendFn?.(expandCmd(link.cmd))}
          onKeyDown={onActivateKey(() => _sendFn?.(expandCmd(link.cmd)))}
          data-tooltip={link.cmd}
          data-cmd={link.cmd}
        >
          {text.slice(m.start, m.end)}
        </span>,
      )
    } else {
      parts.push(
        <span key={key++} className="text-bold" style={hlColor ? { color: hlColor } : undefined}>
          {text.slice(m.start, m.end)}
        </span>,
      )
    }
    pos = m.end
  }
  if (pos < text.length) parts.push(<span key={key++}>{text.slice(pos)}</span>)
  return parts
}

// LOOK-at-player portrait card: avatar on the left, description text on the right.
// Uses hooks (so only this rare card re-renders when avatars load); ensures the
// server-backed avatar for the name is fetched, then resolves custom → letter.
function LookCard({ name, lines, self: ownLook, profile }: { name: string; lines: string[]; self?: boolean; profile?: boolean }) {
  const avatars = useAtomValue(avatarsAtom)
  const serverAvatars = useAtomValue(serverAvatarsAtom)
  const aiAvatars = useAtomValue(aiAvatarsAtom)
  const setAiAvatars = useSetAtom(aiAvatarsAtom)
  const self = useAtomValue(selfNameAtom)
  const status = useAtomValue(connectionStatusAtom)
  useEnsureAvatars([name])

  const key = name.trim().toLowerCase()
  const custom = avatars[key] || serverAvatars[key] // real upload / bucket image
  const realImage = custom || aiAvatars[key] || null // a photo/portrait (not the letter)
  // Precedence: real image → AI-generated portrait → letter avatar.
  const src = realImage || resolveAvatarSrc(name, avatars, serverAvatars, self)

  const [zoomed, setZoomed] = useState(false)
  useEffect(() => {
    if (!zoomed) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setZoomed(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [zoomed])

  // Generate a portrait from the LOOK text when the character has no real avatar.
  // Cached server-side, so this fires at most once per character. Never from our
  // own LOOK: the cache is shared, and the second-person text ("You have …") has no
  // pronouns to read gender from, so the first portrait others see would be worse.
  // Flagged at capture ("You are …"), so a title can't break it; the name match
  // is a backstop.
  const isSelf = !!ownLook || (!!self && key === self.trim().toLowerCase())
  useEffect(() => {
    // PROFILE cards show only the image already set for the character: its text isn't
    // a physical description, so it never asks for a portrait.
    if (profile || status !== 'connected' || isSelf || custom || aiAvatars[key] !== undefined) return
    let cancelled = false
    void window.dr.portrait.generate(name, promptFromLook(lines)).then(url => {
      if (!cancelled) setAiAvatars(prev => ({ ...prev, [key]: url }))
    })
    return () => {
      cancelled = true
    }
  }, [key, name, lines, isSelf, custom, aiAvatars, status, setAiAvatars, profile])

  return (
    <div
      className={'game-line look-card' + (profile ? ' out-card out-card-start out-card-profile' : '')}
      data-copy-text={lines.join('\n')}
      data-copy-atomic=""
    >
      {realImage ? (
        <button type="button" className="img-btn" onClick={() => setZoomed(true)} data-tooltip="Click to enlarge">
          <img className="look-avatar look-avatar-zoomable" src={src} alt={name} />
        </button>
      ) : (
        <img className="look-avatar" src={src} alt={name} />
      )}
      <div className="look-card-text">
        {lines.map((l, i) => (
          <div key={i} className="look-card-line">
            {l}
          </div>
        ))}
      </div>
      {zoomed &&
        realImage &&
        createPortal(
          <div className="modal-overlay look-lightbox" role="presentation" onClick={() => setZoomed(false)}>
            <img className="look-lightbox-img" src={realImage} alt={name} />
          </div>,
          document.body,
        )}
    </div>
  )
}

// Official artwork from <resource picture>: the small thumbnail sits in the
// stream, and a click opens the full picture in the same lightbox LOOK portraits
// use. A picture play.net doesn't have removes the card rather than leaving a
// broken-image box in the output.
function ArtworkCard({ picture }: { picture: string }) {
  const [zoomed, setZoomed] = useState(false)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    if (!zoomed) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setZoomed(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [zoomed])

  if (failed) return null
  return (
    <div className="game-line artwork-card">
      <button type="button" className="img-btn" onClick={() => setZoomed(true)} data-tooltip="Click to enlarge">
        <img className="artwork-thumb" src={artworkThumbUrl(picture)} alt="Artwork" onError={() => setFailed(true)} />
      </button>
      {zoomed &&
        createPortal(
          <div className="modal-overlay look-lightbox" role="presentation" onClick={() => setZoomed(false)}>
            <img className="look-lightbox-img" src={artworkFullUrl(picture)} alt="Artwork" />
          </div>,
          document.body,
        )}
    </div>
  )
}

// Memoized so appending a new line doesn't re-render (and re-run the regex
// classification below on) every existing line. `line` objects are immutable —
// appended by reference — so a shallow prop compare skips all unchanged lines,
// turning an O(n) re-render per append into a single new-line render. The
// `highlights` array reference is stable between edits (see setHighlights), so
// it participates correctly in the default shallow comparison.
const GameLine = memo(function GameLine({ line, highlights }: { line: OutputLine; highlights: Highlight[] }) {
  // LOOK-at-player block: portrait (avatar) beside the description text
  if (line.look) return <LookCard name={line.look.name} lines={line.look.lines} self={line.look.self} profile={line.look.profile} />
  if (line.artwork) return <ArtworkCard picture={line.artwork} />

  // Chunk separator — a blank line's worth of space between command responses
  if (line.separator) return <div className="game-separator" aria-hidden />

  // Labeled divider (e.g. the "Disconnected" line): centered date+time on the
  // line (plus the reason, when one is known), terminating into a red arrow badge
  // with the white label.
  if (line.divider) {
    const stamp = new Date(line.timestamp).toLocaleString(undefined, {
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    })
    return (
      <div className="game-divider game-divider-error">
        <span className="game-divider-line" />
        <span className="game-divider-time">{stamp}</span>
        {line.dividerNote && <span className="game-divider-note">{line.dividerNote}</span>}
        <span className="game-divider-line" />
        <span className="game-divider-badge">{line.divider}</span>
      </div>
    )
  }

  const hl = matchHighlight(line.text, highlights)
  const isMention = _playerRe ? _playerRe.test(line.text) : false
  const isShopLine = Boolean(
    line.links?.some(l => l.cmd.startsWith('shop')) || /\b(shop|goods for sale|you see:|shop window)\b/i.test(line.text),
  )
  const isShopHeader = /goods for sale|you see:|shop window/i.test(line.text)
  const isShopSurface = Boolean(line.links?.some(l => /^shop\s+#\d+$/i.test(l.cmd)))
  const isShopItem = Boolean(line.links?.some(l => /^shop\s+#\d+\s+on\s+#\d+$/i.test(l.cmd)))
  const isShopFooter = /\[type shop/i.test(line.text)
  const isShopDetail = /^(Short|Tap|Worn|Cost|Look|Read):/i.test(line.text.trim())

  const isExpLine = /\w[\w\s]*?:\s+\d+\s+\d+%\s+(?:[a-zA-Z][a-zA-Z ]*?\s+)?[[(]\d+\/\d+[\])]/.test(line.text)
  const isExpHeader = /Circle:|Showing all skills|SKILL:.*Rank|Total Ranks|Time Development|Overall state|EXP HELP/i.test(line.text)
  const isExpMeta = /Favors:|TDPs:|Deaths:|Departs:|Rested EXP|Cycle Refreshes/i.test(line.text)

  // INFO's prose rows that sit INSIDE the stat block (between the Name/Gender header
  // and the attributes). They join the copy run so one click takes the whole screen.
  const isInfoProse = /^You were born|^Your birthday/i.test(line.text.trim())
  const isInfoLine =
    isInfoStart(line.text.trim()) ||
    isInfoProse ||
    /^You have \d+ active/i.test(line.text.trim()) ||
    /^\[You can pay/i.test(line.text.trim())

  // A row of INVENTORY LIST or a vault report: tagged so the run of them can be
  // copied in one click (see ListCopyButton), and copied as the game laid it out.
  const listKind = listLineKind(line)
  const copyText = listKind ? listRowText(listKind, line) : line.text

  // Report card (EXP / INFO / SPELLS / KHRI) — tagged on append, see lib/outputCards.
  const cardCls = line.card ? ` out-card out-card-${line.card}` + (line.cardStart ? ' out-card-start' : '') : ''

  const classList = [
    'game-line' + cardCls,
    ...line.styles.map(s => (s.preset ? (PRESET_CLASS[s.preset] ?? '') : s.bold ? 'text-bold' : '')),
    listKind ? `list-row list-row-${listKind}` : '',
    isShopLine ? 'shop-line' : '',
    isShopHeader ? 'shop-header' : '',
    isShopSurface ? 'shop-surface' : '',
    isShopItem ? 'shop-item' : '',
    isShopDetail ? 'shop-detail' : '',
    isShopFooter ? 'shop-footer' : '',
    isExpLine ? 'exp-line' : '',
    isExpHeader ? 'exp-header' : '',
    isExpMeta ? 'exp-meta' : '',
    isInfoLine ? 'info-line' : '',
    isInfoProse ? 'info-run' : '',
    isMention ? 'mention' : '',
  ].filter(Boolean)

  const style: React.CSSProperties = {}
  if (hl) {
    if (hl.color) style.color = hl.color
    if (hl.bgcolor) style.background = hl.bgcolor
    if (hl.bold) style.fontWeight = 'bold'
  } else if (line.styles[0]?.color) {
    style.color = line.styles[0].color
  } else if (line.styles[0]?.bold) {
    style.fontWeight = 'bold'
  }

  // Info attribute lines: parse Label: Value pairs into a column grid. Runs BEFORE
  // the bold branch below, because the only thing ever bold on an INFO line is an
  // attribute's buff ("136 +13") — letting that branch claim the line meant a buffed
  // row rendered as flat text while every row around it kept the grid.
  if (isInfoLine) {
    const pairs = parseInfoPairs(line.text)
    if (pairs.length > 0) {
      // The Name/Gender header rows carry three short-labelled columns (one with a
      // long title in it); the attribute rows carry two with long labels. They get
      // different fixed column sets so each kind lines up with its own kind.
      const head = INFO_HEAD_ROW_RE.test(pairs[0]!.label)
      const attr = INFO_ATTR_ROW_RE.test(pairs[0]!.label)
      return (
        <div
          className={'game-line info-data-line info-run' + cardCls + (head ? ' info-data-head' : '') + (attr ? ' info-data-attr' : '')}
          data-copy-text={infoCopyText(pairs)}
          data-copy-atomic=""
        >
          {pairs.map((p, i) => (
            <Fragment key={p.label + i}>
              {i > 0 && <div className="info-data-sep" />}
              <InfoPairHalf pair={p} />
            </Fragment>
          ))}
          <InfoCopyButton />
        </div>
      )
    }
  }

  // Inline bold spans (optionally alongside links) — splice them into the text
  // so emphasized words stay on the same line as their surrounding sentence.
  if (line.bolds && line.bolds.length > 0) {
    return (
      <div className={classList.join(' ')} style={style} data-copy-text={line.text}>
        {buildSpans(line.text, line.links ?? [], line.bolds, hl?.color || undefined)}
      </div>
    )
  }

  // Render with clickable link spans if line has <d cmd> links
  if (line.links && line.links.length > 0) {
    const isExits = line.links.every(l => l.cmd.startsWith('go '))

    if (isExits) {
      const dirs = line.links.map(l => expandCmd(l.cmd))
      return (
        <div className={classList.join(' ')} style={style} data-copy-text={line.text}>
          <span className="game-dim">Obvious paths: </span>
          {dirs.map((dir, i) => (
            <span key={dir}>
              <span
                className="game-link"
                role="button"
                tabIndex={-1}
                onClick={() => _sendFn?.(dir)}
                onKeyDown={onActivateKey(() => _sendFn?.(dir))}
                data-cmd={dir}
              >
                {dir}
              </span>
              {i < dirs.length - 1 && <span className="game-dim">, </span>}
            </span>
          ))}
        </div>
      )
    }

    // Generic link rendering — splice links into surrounding text
    let remaining = line.text
    const parts: React.ReactNode[] = []
    let key = 0
    for (const link of line.links) {
      const idx = remaining.indexOf(link.text)
      if (idx === -1) continue
      if (idx > 0) parts.push(<span key={key++}>{remaining.slice(0, idx)}</span>)
      parts.push(
        <span
          key={key++}
          className="game-link"
          role="button"
          tabIndex={-1}
          onClick={() => _sendFn?.(expandCmd(link.cmd))}
          onKeyDown={onActivateKey(() => _sendFn?.(expandCmd(link.cmd)))}
          data-tooltip={link.cmd}
          data-cmd={link.cmd}
        >
          {link.text}
        </span>,
      )
      remaining = remaining.slice(idx + link.text.length)
    }
    if (remaining) parts.push(<span key={key++}>{remaining}</span>)
    return (
      <div className={classList.join(' ')} style={style} data-copy-text={copyText}>
        {parts}
        {listKind && <ListCopyButton kind={listKind} />}
      </div>
    )
  }

  // Exp skill lines: parse and render in a 2-column grid so spaces don't collapse
  if (isExpLine) {
    const skills = parseExpSkills(line.text)
    if (skills.length > 0) {
      return (
        <div className={'game-line exp-data-line' + cardCls} data-copy-text={line.text} data-copy-atomic="">
          <ExpSkillHalf s={skills[0]!} />
          {skills[1] && (
            <>
              <div className="exp-data-sep" />
              <ExpSkillHalf s={skills[1]} />
            </>
          )}
          <ExpCopyButton />
        </div>
      )
    }
  }

  return (
    <div className={classList.join(' ')} style={style} data-copy-text={copyText}>
      {line.text}
      {listKind && <ListCopyButton kind={listKind} />}
    </div>
  )
})

function ExpSkillHalf({ s }: { s: ParsedExpSkill }) {
  return (
    <div className="exp-data-half">
      <span className="exp-data-name">{s.name}</span>
      <span className="exp-data-rank">{s.rank}</span>
      <span className="exp-data-pct">{s.pct}%</span>
      <span className="exp-data-mind" style={{ color: mindColorOutput(s.mind) }}>
        {s.mind ? `${s.mind} (${s.frac})` : s.frac}
      </span>
    </div>
  )
}

// Copies a whole run of rows in one click — an EXP readout's skills, an inventory
// list, a vault report. Every row of the run renders one, and CSS shows only the
// button under the LAST row (panels.css) — a line can't know whether it opens a run
// without looking at its neighbours, which would cost GameLine its memo. So the run
// is read back off the DOM at click time instead: this row and every row of the same
// kind directly before it, each by its canonical data-copy-text.
function RunCopyButton({
  rowClass,
  label,
  join = rows => rows.join('\n'),
}: {
  /** The class every row of the run carries, and no other line does. */
  rowClass: string
  label: string
  /** Rows → clipboard text. */
  join?: (rows: string[]) => string
}) {
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    if (!copied) return
    const t = window.setTimeout(() => setCopied(false), 1400)
    return () => window.clearTimeout(t)
  }, [copied])

  const copy = async (e: React.MouseEvent<HTMLButtonElement>) => {
    const rows: string[] = []
    let el: Element | null = e.currentTarget.closest('.' + rowClass)
    for (; el instanceof HTMLElement && el.classList.contains(rowClass); el = el.previousElementSibling) {
      rows.unshift(el.dataset.copyText ?? '')
    }
    try {
      await navigator.clipboard.writeText(join(rows))
      setCopied(true)
    } catch {
      /* clipboard blocked — leave the icon as-is rather than lying */
    }
  }

  return (
    <div className="exp-copy-wrap">
      <button className={'exp-copy-btn' + (copied ? ' exp-copy-btn-done' : '')} onClick={copy}>
        <svg
          viewBox="0 0 16 16"
          width="12"
          height="12"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          {copied ? (
            <path d="M3 8.5l3.2 3.2L13 4.8" />
          ) : (
            <>
              <rect x="5.5" y="5.5" width="8" height="8" rx="1.5" />
              <path d="M10.5 5.5v-2a1 1 0 0 0-1-1h-6a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2" />
            </>
          )}
        </svg>
        {copied ? 'Copied' : label}
      </button>
    </div>
  )
}

const ExpCopyButton = () => <RunCopyButton rowClass="exp-data-line" label="Copy skills" />
// INFO from the Name row down to Luck. The Wealth/Debt section after it is not part of
// the run, so the button lands under the attributes.
const InfoCopyButton = () => <RunCopyButton rowClass="info-run" label="Copy info" />

// INVENTORY LIST and the vault reports (VAULT STANDARD / VAULT FAMILY). The rows are
// pulled back to the margin as a block, so what is pasted keeps the nesting and
// loses the indent the game puts in front of the whole list.
const LIST_COPY_LABEL = { inv: 'Copy inventory', vault: 'Copy vault' } as const
function ListCopyButton({ kind }: { kind: keyof typeof LIST_COPY_LABEL }) {
  return <RunCopyButton rowClass={`list-row-${kind}`} label={LIST_COPY_LABEL[kind]} join={listBlockText} />
}

function InfoPairHalf({ pair }: { pair: ParsedInfoPair }) {
  return (
    <div className="info-data-half">
      <span className="info-data-label">{pair.label}</span>
      <span className="info-data-value">
        {pair.value}
        {pair.bonus && <span className="info-data-bonus"> {pair.bonus}</span>}
      </span>
    </div>
  )
}

// Strip "go " prefix — DR accepts bare directions: sw, n, northeast, etc.
function expandCmd(cmd: string): string {
  return cmd.replace(/^go\s+/, '')
}

let _highlights: Highlight[] = []
export function setHighlights(h: Highlight[]) {
  _highlights = h
}

let _sendFn: ((cmd: string) => void) | null = null
export function setSendFn(fn: (cmd: string) => void) {
  _sendFn = fn
}

// Player name — used to flag lines that mention the current character (@mention).
let _playerRe: RegExp | null = null
export function setPlayerName(name: string) {
  const n = name.trim()
  _playerRe = n ? new RegExp(`\\b${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i') : null
}

// Forward the user's Output Buffer Size setting to the store, which owns the
// rolling cap on the line array. (Previously this only set a local var that was
// never read, so the setting had no effect.)
export function setOutputBuffer(v: number) {
  setOutputBufferSize(v)
}

export function GameOutput() {
  const lines = useAtomValue(outputLinesAtom)
  const containerRef = useRef<HTMLDivElement>(null)
  const bottomRef = useRef<HTMLDivElement>(null)
  // Track whether user has scrolled up — use ref not state to avoid re-renders
  const userScrolled = useRef(false)
  const [showJump, setShowJump] = useState(false)

  // Use layoutEffect so scroll happens synchronously after DOM update,
  // preventing the flash of un-scrolled content. Keyed on `lines` so it only
  // auto-follows when new content arrives — otherwise an unrelated re-render
  // (e.g. hiding the jump button) would fire an instant scroll that clobbers
  // the smooth scroll from jumpToPresent.
  useLayoutEffect(() => {
    if (!userScrolled.current) {
      bottomRef.current?.scrollIntoView({ behavior: 'instant' })
    }
  }, [lines])

  // While a smooth jump-to-present is animating, onScroll fires at intermediate
  // (not-yet-at-bottom) positions; ignore those so the button doesn't flicker
  // back on. A real user scroll (wheel/touch) cancels the guard immediately.
  const isJumping = useRef(false)

  const handleScroll = () => {
    const el = containerRef.current
    if (!el) return
    const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 60
    if (isJumping.current) {
      if (atBottom) isJumping.current = false
      return
    }
    userScrolled.current = !atBottom
    setShowJump(prev => (prev === !atBottom ? prev : !atBottom))
  }

  const cancelJump = () => {
    isJumping.current = false
  }

  const jumpToPresent = () => {
    userScrolled.current = false
    isJumping.current = true
    setShowJump(false)
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }

  const handleCopy = useCallback((e: React.ClipboardEvent<HTMLDivElement>) => {
    const selection = window.getSelection()
    if (!selection || selection.isCollapsed || !containerRef.current) return
    const range = selection.getRangeAt(0)
    const parts: string[] = []
    for (const el of containerRef.current.querySelectorAll<HTMLElement>('.game-line')) {
      if (!range.intersectsNode(el)) continue
      const elRange = document.createRange()
      elRange.selectNodeContents(el)
      const startsBefore = range.compareBoundaryPoints(Range.START_TO_START, elRange) <= 0
      const endsAfter = range.compareBoundaryPoints(Range.END_TO_END, elRange) >= 0
      // Lines laid out as a GRID (exp rows, info rows, look cards) are built from
      // separate elements whose visible spacing and separators come from CSS, not from
      // text. Reading a sub-range of one back gives the text nodes run together with
      // the punctuation gone — "Strength42" for what reads as "Strength : 42". So they
      // are atomic: any overlap copies the whole canonical line. Since the first and
      // last line of a selection are precisely the partial ones, without this the two
      // ends of every multi-line copy came out mangled.
      const atomic = el.dataset.copyAtomic !== undefined
      if ((startsBefore && endsAfter) || atomic) {
        parts.push(el.dataset.copyText ?? el.textContent ?? '')
      } else {
        // Ordinary prose line, only partly selected — copy exactly that part, clamped
        // to the line's bounds. Half a sentence should copy as half a sentence.
        const clamped = document.createRange()
        clamped.setStart(
          startsBefore ? elRange.startContainer : range.startContainer,
          startsBefore ? elRange.startOffset : range.startOffset,
        )
        clamped.setEnd(endsAfter ? elRange.endContainer : range.endContainer, endsAfter ? elRange.endOffset : range.endOffset)
        parts.push(clamped.toString())
      }
    }
    if (parts.length === 0) return
    e.clipboardData.setData('text/plain', parts.join('\n'))
    e.preventDefault()
  }, [])

  // Right-click a game link → small menu to copy the raw command it sends
  // (e.g. "buy #12903261 from #12903260"), so it can be pasted into a script.
  // Delegated here rather than per-span so memoized GameLines stay untouched.
  const [linkMenu, setLinkMenu] = useState<{ x: number; y: number; cmd: string } | null>(null)
  const handleContextMenu = useCallback((e: React.MouseEvent<HTMLDivElement>) => {
    const el = (e.target as HTMLElement).closest<HTMLElement>('.game-link[data-cmd]')
    if (!el?.dataset.cmd) return
    e.preventDefault()
    setLinkMenu({ x: e.clientX, y: e.clientY, cmd: el.dataset.cmd })
  }, [])
  useEffect(() => {
    if (!linkMenu) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setLinkMenu(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [linkMenu])
  const copyLinkCmd = async () => {
    if (!linkMenu) return
    try {
      await navigator.clipboard.writeText(linkMenu.cmd)
    } catch {
      /* clipboard blocked */
    }
    setLinkMenu(null)
  }

  return (
    <>
      <div
        ref={containerRef}
        className="game-output"
        onScroll={handleScroll}
        onWheel={cancelJump}
        onTouchStart={cancelJump}
        onCopy={handleCopy}
        onContextMenu={handleContextMenu}
      >
        {lines.map(line => (
          <GameLine key={line.id} line={line} highlights={_highlights} />
        ))}
        <div ref={bottomRef} />
      </div>
      {showJump && (
        <button className="jump-present" onClick={jumpToPresent}>
          Jump to present ↓
        </button>
      )}
      {linkMenu &&
        createPortal(
          <>
            <div
              className="panel-ctx-backdrop"
              role="presentation"
              onClick={() => setLinkMenu(null)}
              onContextMenu={e => {
                e.preventDefault()
                setLinkMenu(null)
              }}
            />
            <div className="panel-ctx-menu" role="menu" style={{ top: linkMenu.y, left: linkMenu.x }}>
              <div className="panel-ctx-item" role="menuitem" tabIndex={0} onClick={copyLinkCmd} onKeyDown={onActivateKey(copyLinkCmd)}>
                Copy command
              </div>
            </div>
          </>,
          document.body,
        )}
    </>
  )
}
