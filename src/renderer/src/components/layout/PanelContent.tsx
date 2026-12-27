import { useAtomValue, useSetAtom } from 'jotai'
import { useEffect, useMemo, useRef, useState, Fragment, type CSSProperties } from 'react'
import { createPortal } from 'react-dom'
import {
  roomAtom,
  activeSpellAtom,
  activeSpellsAtom,
  inventoryLinesAtom,
  handsAtom,
  expAtom,
  combatLinesAtom,
  atmoLinesAtom,
  convLinesAtom,
  thoughtLinesAtom,
  deathsAtom,
  avatarsAtom,
  selfNameAtom,
  serverAvatarsAtom,
  tickAtom,
  logonLinesAtom,
  connectionStatusAtom,
  promptCountAtom,
  wealthAtom,
  beginSilentInfoAtom,
  roomLocaleAtom,
  skyAtom,
  type OutputLine,
} from '../../store/game'
import { ranksGained, sleepState, hasFieldExp } from '../../lib/exp-parser'
import { invSnapshotAtom, invStatusAtom, invErrorAtom, refreshInventoryAtom, ensureInventoryAtom } from '../../store/inventory'
import { isClosed, summarizeCarried } from '../../lib/inventory'
import { resolveAvatarSrc } from '../../lib/avatar'
import { groupExpSkills } from '../../lib/expGroups'
import { CURRENCIES, DENOMS, formatCoins, platLabel } from '../../lib/wealth'
import { roomArt, coinArt } from '../../lib/artAssets'
import { roomArtKey, roomNightKey, roomNightOpacity } from '../../lib/artKeys'
import { GuildRow } from '../ui/GuildRow'
import { EmptyState } from '../ui/EmptyState'
import { useEnsureAvatars } from '../../hooks/useAvatars'
import { useProfile } from '../../hooks/useProfile'
import { Tooltip } from '../ui/Tooltip'
import { useEscapeKey } from '../../hooks/useEscapeKey'
import { onActivateKey } from '../../lib/a11y'

// ── Auto-scroll helper ─────────────────────────────────────────────────────────
// The actual scrollable box is the parent .panel-content-scroll (which has the
// real height cap); this wrapper itself can't be height-constrained via a %
// height since its parent's height is intrinsic, so we scroll the parent instead.
// Follows the tail only when a line is added (`count` changes). It used to take an
// array of deps, which is a new array every render, so any re-render (the clock
// tick) yanked a reader who'd scrolled up back to the bottom.
function ScrollPanel({ children, count }: { children: React.ReactNode; count: number }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = ref.current?.parentElement
    if (el) el.scrollTop = el.scrollHeight
  }, [count])
  return <div ref={ref}>{children}</div>
}

export function RoomPanel() {
  const room = useAtomValue(roomAtom)
  const locale = useAtomValue(roomLocaleAtom)
  const daylight = useAtomValue(skyAtom).daylight
  // A painted header for the kind of place this is (lib/roomLocale), once there is a
  // room to describe. Keyed by the picture so a change of scenery fades in. Outdoor
  // types also have a night painting of the same scene, laid over the day one and
  // faded in with the game clock; roofed types have none and keep the day painting.
  const banner = room.name ? roomArt(roomArtKey(locale)) : undefined
  const night = banner ? roomArt(roomNightKey(locale)) : undefined
  const nightOpacity = night ? roomNightOpacity(daylight) : 0

  return (
    <div className="room-panel">
      {banner && (
        <div className="room-banner" aria-hidden>
          <div key={banner} className="room-banner-art">
            <img src={banner} alt="" draggable={false} />
            {night && <img src={night} alt="" draggable={false} className="room-banner-night" style={{ opacity: nightOpacity }} />}
          </div>
        </div>
      )}
      <div className="room-name">{room.name || '—'}</div>
      {room.description && <div className="room-desc">{room.description}</div>}
      {room.playerNames.length > 0 && (
        <div className="room-line">
          <span className="panel-key">Also here</span>
          <span className="room-line-v">{room.playerNames.join(', ')}</span>
        </div>
      )}
      {/* The object list arrives from the game with its own lead-in ("You also see
          …"), so it stands on its own rather than taking a key. */}
      {room.objs && <div className="room-objs">{room.objs}</div>}
      {room.exits.length > 0 && (
        <div className="room-exits">
          <span className="panel-key">Exits</span>
          <div className="room-exit-chips">
            {room.exits.map(dir => (
              <button key={dir} className="panel-chip room-exit" onClick={() => window.dr.game.send(dir)} data-tooltip={'go ' + dir}>
                {dir}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

// ── Experience Panel ───────────────────────────────────────────────────────────
const MIND_COLORS: Record<string, string> = {
  clear: 'var(--text-dim)',
  dabbling: '#6bc5a0',
  perusing: '#5fbcd4',
  learning: '#6badd0',
  absorbing: '#7b8fe8',
  'mind lock': '#e06060',
  'mind  lock': '#e06060',
}

/**
 * Colour a skill by how close it is to mind lock, as a ramp over the 0–34 pool
 * rather than by mindstate word. The words are only seven steps and DR reports
 * the exact figure, so the ramp shows a skill filling up between words: cool
 * blue at clear, through green and amber, to the same red the word table used
 * for lock. `mind` is the "17/34" fraction; skills without one fall back to the
 * word, which is all the fraction-less report form gives us.
 */
const MIND_POOL_MAX = 34
/** Where DR stops taking new field experience — worth flagging before it hits. */
const NEAR_LOCK = 28

function mindValue(mind: string): number {
  const n = parseInt(mind.split('/')[0] ?? '', 10)
  return Number.isFinite(n) ? n : -1
}

/**
 * The row's colour. Only the HUE is set here — lightness comes from the theme
 * (`--mind-l` in panels.css), because a ramp bright enough to read on the dark
 * themes is invisible on Parchment. A skill DR gave no fraction for falls back
 * to the word table; a cleared one stays dim.
 */
function mindStyle(word: string | undefined, mind: string): CSSProperties {
  const v = mindValue(mind)
  if (v < 0) {
    return { color: word ? (MIND_COLORS[word.toLowerCase()] ?? 'var(--text-main)') : 'var(--text-dim)' }
  }
  if (v === 0) return { color: 'var(--text-dim)' }
  const t = Math.min(1, v / MIND_POOL_MAX)
  return { '--mind-h': Math.round(195 - 195 * t) } as CSSProperties
}

/** Elapsed session time, as the panel shows it: "3h 12m", "47m", "<1m". */
function elapsedLabel(since: number, now: number): string {
  const mins = Math.max(0, Math.floor((now - since) / 60_000))
  if (mins < 1) return '<1m'
  const h = Math.floor(mins / 60)
  const m = mins % 60
  if (!h) return `${m}m`
  return m ? `${h}h ${m}m` : `${h}h`
}

/** Ranks gained, trimmed: "2.5" not "2.50", "0" not "0.00". */
function ranksLabel(n: number): string {
  return n
    .toFixed(2)
    .replace(/\.00$/, '')
    .replace(/(\.\d)0$/, '$1')
}

const SLEEP_NOTE: Record<string, string> = {
  resting: 'Resting — absorbing only, no new field experience',
  deep: 'Deep sleep — no new field experience or absorption',
}

/**
 * A rested-exp duration, tightened for a third-of-a-panel tile: "4h 38m", "45m",
 * and an em dash for nothing. DR only ever reports whole minutes.
 */
function restedLabel(secs: number): string {
  if (secs <= 0) return '—'
  const h = Math.floor(secs / 3600)
  const m = Math.floor((secs % 3600) / 60)
  if (!h) return `${m}m`
  return m ? `${h}h ${m}m` : `${h}h`
}

export function ExperiencePanel() {
  const exp = useAtomValue(expAtom)
  // The session clock is the one figure that moves on its own, so it rides the
  // shared 1 s tick rather than a timer of its own.
  const now = useAtomValue(tickAtom)
  const activeSkills = exp.skills.filter(hasFieldExp)
  // Free accounts have no rested experience at all, and a character can have a
  // circle and TDPs while nothing is absorbing — so the tiles are shown whenever
  // the report has landed, reading "—" for what the character doesn't have,
  // rather than disappearing and leaving the panel looking broken.
  const rested = exp.rested
  const sleep = sleepState(exp.sleep)
  const gained = ranksGained(exp.skills, exp.baselines)

  // Gated on the report as a whole, NOT on skills: a character with no field
  // experience still has every figure above the skill table, and gating on
  // skills hid the lot.
  const reported = exp.skills.length > 0 || exp.circle > 0 || exp.tdps > 0 || exp.favors > 0 || Boolean(exp.overallMind)
  if (!reported) {
    return <EmptyState art="waiting">Waiting for experience data — or type EXP</EmptyState>
  }

  return (
    <div className="exp-panel">
      {/* The figures that aren't a skill row get the sidebar's stat tiles, so they
          read as totals rather than as more lines of the table. The row wraps:
          six of these don't fit across a narrow sidebar in one line. */}
      <div className="panel-stats panel-stats-lead panel-stats-wrap">
        {exp.circle > 0 && (
          <div className="panel-stat" data-tooltip="Circles earned.">
            <span className="panel-stat-n">{exp.circle}</span>
            <span className="panel-stat-k">circle</span>
          </div>
        )}
        {exp.tdps > 0 && (
          <div className="panel-stat" data-tooltip="Unspent Time Development Points.">
            <span className="panel-stat-n">{exp.tdps}</span>
            <span className="panel-stat-k">TDPs</span>
          </div>
        )}
        {exp.favors > 0 && (
          <div className="panel-stat" data-tooltip="Favors held with the gods.">
            <span className="panel-stat-n">{exp.favors}</span>
            <span className="panel-stat-k">favors</span>
          </div>
        )}
        {exp.overallMind && (
          <div className="panel-stat panel-stat-wide" data-tooltip="Overall state of mind.">
            <span className="panel-stat-n panel-stat-word">{exp.overallMind}</span>
            <span className="panel-stat-k">mind</span>
          </div>
        )}
        {/* Counted from where each skill stood when we first saw it this session,
            so it starts at zero on connect and only ever climbs. */}
        <div className="panel-stat" data-tooltip="Ranks gained since this session started.">
          <span className="panel-stat-n">{ranksLabel(gained)}</span>
          <span className="panel-stat-k">gained</span>
        </div>
        <div className="panel-stat" data-tooltip="Time since this session started.">
          <span className="panel-stat-n">{elapsedLabel(exp.sessionStart, now)}</span>
          <span className="panel-stat-k">session</span>
        </div>
      </div>
      {sleep !== 'awake' && <div className={`exp-sleep exp-sleep-${sleep}`}>☾ {SLEEP_NOTE[sleep]}</div>}
      {/* Pinned to the top of the panel while the skill table scrolls under it —
          see .exp-rested. */}
      <div className="exp-rested">
        <div className="panel-section">Rested EXP</div>
        <div className="panel-stats panel-stats-lead">
          <div className="panel-stat" data-tooltip="Rested experience banked while logged out.">
            <span className="panel-stat-n">{restedLabel(rested?.stored ?? 0)}</span>
            <span className="panel-stat-k">stored</span>
          </div>
          <div className="panel-stat" data-tooltip="Rested experience still spendable in this cycle.">
            <span className="panel-stat-n" style={{ color: (rested?.usable ?? 0) > 0 ? 'var(--accent)' : undefined }}>
              {restedLabel(rested?.usable ?? 0)}
            </span>
            <span className="panel-stat-k">usable</span>
          </div>
          <div className="panel-stat" data-tooltip="Time until the next cycle refills the usable share.">
            <span className="panel-stat-n">{restedLabel(rested?.refresh ?? 0)}</span>
            <span className="panel-stat-k">refresh</span>
          </div>
        </div>
      </div>
      {/* The totals above are worth showing on their own, so the "no field exp"
          case replaces the table rather than the whole panel. */}
      {activeSkills.length === 0 && <EmptyState art="experience">No skills have field experience</EmptyState>}
      <table className="exp-table">
        <tbody>
          {groupExpSkills(activeSkills).map(group => (
            <Fragment key={group.name}>
              <tr className="exp-group-head">
                <td colSpan={4}>{group.name}</td>
              </tr>
              {group.skills.map(s => {
                // A skill this close to lock is about to stop taking experience —
                // the glow is there to be caught out of the corner of the eye.
                const nearLock = mindValue(s.mind) >= NEAR_LOCK
                return (
                  <tr key={s.name} className="exp-row">
                    <td className="exp-skill">{s.name}</td>
                    <td className="exp-rank">{s.rank}</td>
                    <td className="exp-pct">{s.pct}%</td>
                    <td
                      className={nearLock ? 'exp-mind exp-mind-lock' : 'exp-mind'}
                      style={mindStyle(s.mindWord, s.mind)}
                      data-tooltip={s.mindWord}
                    >
                      {s.mind}
                    </td>
                  </tr>
                )
              })}
            </Fragment>
          ))}
        </tbody>
      </table>
    </div>
  )
}

// ── Spells Panel ───────────────────────────────────────────────────────────────
// Active buffs (name + expiry) come from DR's percWindow — see activeSpellsAtom.
// One roisaen ≈ one minute, so each row runs a live mm:ss countdown (driven by
// tickAtom) toward its `expires` time. The bar is relative to the longest-
// remaining spell; the final minutes turn amber/red so expiring buffs stand out.
// Colors: expiring (≤3 min) red, soon (≤8 min) amber, otherwise accent.
function spellDurColor(sec: number): string {
  if (sec <= 180) return 'var(--color-warning, #e06060)'
  if (sec <= 480) return '#e0b050'
  return 'var(--accent)'
}

// Gradient fill: darker at the base, brightening toward the leading edge for a
// subtle glow. color-mix keeps it in step with whichever expiry color is active.
function spellBarFill(color: string): string {
  return `linear-gradient(90deg, color-mix(in oklab, ${color} 35%, transparent) 0%, ${color} 100%)`
}

function fmtDur(sec: number): string {
  const m = Math.floor(sec / 60)
  const s = sec % 60
  return `${m}:${s.toString().padStart(2, '0')}`
}

export function SpellsPanel() {
  const spells = useAtomValue(activeSpellsAtom)
  const prepared = useAtomValue(activeSpellAtom)
  useAtomValue(tickAtom) // re-render every second so the countdowns tick down

  const preparing = prepared && prepared !== 'None' ? <div className="active-spell">Preparing: {prepared}</div> : null
  if (spells.length === 0) return preparing ?? <EmptyState art="spells">No active spells</EmptyState>

  const now = Date.now()
  const secLeft = (s: { expires: number }) => Math.max(0, Math.ceil((s.expires - now) / 1000))
  // Bars are relative to the longest TIMED buff; untimed ones don't set the scale.
  const max = Math.max(...spells.filter(s => s.kind === 'timed').map(secLeft), 1)
  return (
    <div className="spells-panel">
      {preparing}
      {spells.map(s => {
        // Fading = under a minute, time unknown: a sliver in the expiring colour.
        // Indefinite/OM: full bar, no countdown. Percent buffs show their own %.
        let label: string, pct: number, color: string
        if (s.kind === 'fading') {
          label = 'Fading'
          pct = 3
          color = spellDurColor(0)
        } else if (s.kind === 'indefinite') {
          label = '∞'
          pct = 100
          color = 'var(--accent)'
        } else if (s.kind === 'percent') {
          label = `${s.percent}%`
          pct = s.percent
          color = 'var(--accent)'
        } else {
          const sec = secLeft(s)
          label = fmtDur(sec)
          pct = Math.min(100, (sec / max) * 100)
          color = spellDurColor(sec)
        }
        return (
          <div key={s.name} className="spell-row">
            <div className="spell-row-head">
              <span className="spell-name">{s.name}</span>
              <span className="spell-dur" style={{ color }}>
                {label}
              </span>
            </div>
            <div className="spell-bar-track">
              <div className="spell-bar-fill" style={{ width: `${pct}%`, background: spellBarFill(color) }} />
            </div>
          </div>
        )
      })}
    </div>
  )
}

// ── Combat Panel ───────────────────────────────────────────────────────────────
export function CombatPanel() {
  const lines = useAtomValue(combatLinesAtom)
  if (lines.length === 0) return <EmptyState art="combat">No combat yet</EmptyState>
  return (
    <ScrollPanel count={lines.length}>
      {lines.map((l: OutputLine) => (
        <div key={l.id} className="combat-line">
          <span className="panel-line-time">{convTime(l.timestamp)}</span>
          <span className="panel-line-text">{l.text}</span>
        </div>
      ))}
    </ScrollPanel>
  )
}

// ── Atmo Panel ─────────────────────────────────────────────────────────────────
export function AtmoPanel() {
  const lines = useAtomValue(atmoLinesAtom)
  if (lines.length === 0) return <EmptyState art="atmo">No atmospheric messages yet</EmptyState>
  return (
    <ScrollPanel count={lines.length}>
      {lines.map((l: OutputLine) => (
        <div key={l.id} className="atmo-line">
          <span className="panel-line-time">{convTime(l.timestamp)}</span>
          <span className="panel-line-text">{l.text}</span>
        </div>
      ))}
    </ScrollPanel>
  )
}

// ── Conversation Panel ─────────────────────────────────────────────────────────
// The speaker/verb prefix ("SoAndSo says") keeps its preset color; the quoted
// text is toned down to a soft (non-bright) white so the speech itself reads
// calmly while the colored prefix still identifies who's talking and how.
const convColor = (preset?: string) => {
  switch (preset) {
    case 'speech':
      return 'var(--color-speech)'
    case 'whisper':
      return 'var(--color-whisper)'
    case 'thought':
      return 'var(--color-thought)'
    default:
      return 'var(--text-main)'
  }
}

// Third-person verb for the message-type label; "You" uses the base form.
const CONV_VERB: Record<string, [string, string]> = {
  speech: ['says', 'say'],
  whisper: ['whispers', 'whisper'],
  thought: ['thinks', 'think'],
}
const convVerb = (preset: string | undefined, isYou: boolean): string => {
  const pair = preset ? CONV_VERB[preset] : undefined
  return pair ? pair[isYou ? 1 : 0] : ''
}

// Just the spoken part: from the first quote onward, dropping the "Name says,"
// lead-in (which now lives in the message header instead).
const convBody = (text: string): string => {
  const q = text.indexOf('"')
  return q === -1 ? text : text.slice(q)
}

// A directed message ("You whisper to Refia, ...", "Elanthys says to you, ...")
// names its target between the verb and the quote. Parse only the well-formed
// prefix before the quote so message bodies can't false-match.
const convTarget = (text: string): string | undefined => {
  const q = text.indexOf('"')
  if (q === -1) return undefined
  return text.slice(0, q).match(/\bto\s+([A-Z][a-z'-]+|you)\b/)?.[1]
}

const convTime = (ts: number): string => {
  const d = new Date(ts)
  const h = d.getHours() % 12 === 0 ? 12 : d.getHours() % 12
  const ampm = d.getHours() < 12 ? 'AM' : 'PM'
  return `${h}:${String(d.getMinutes()).padStart(2, '0')} ${ampm}`
}

// Group consecutive lines from the same speaker AND message type into one chat
// bubble, so the avatar + header show once per turn. Lines with
// no detected speaker stand on their own as plain system text.
function groupConversation(lines: OutputLine[]): { speaker?: string; preset?: string; target?: string; lines: OutputLine[] }[] {
  const groups: { speaker?: string; preset?: string; target?: string; lines: OutputLine[] }[] = []
  for (const l of lines) {
    const preset = l.styles[0]?.preset
    const target = convTarget(l.text)
    const prev = groups[groups.length - 1]
    if (prev && prev.speaker && prev.speaker === l.speaker && prev.preset === preset && prev.target === target) prev.lines.push(l)
    else groups.push({ speaker: l.speaker, preset, target, lines: [l] })
  }
  return groups
}

// Popup card shown when a conversation avatar is clicked — the same larger
// avatar + PROFILE summary as the character menu's header, for other players.
// `doc` is the window the avatar was clicked in — the panel may be popped out.
function ProfileCard({
  name,
  src,
  x,
  y,
  doc,
  onClose,
}: {
  name: string
  src: string
  x: number
  y: number
  doc: Document
  onClose: () => void
}) {
  const profile = useProfile(name, true)
  useEscapeKey(onClose)
  return createPortal(
    <>
      <div className="profile-card-backdrop" role="presentation" onClick={onClose} />
      <div className="profile-card" role="dialog" aria-label={profile?.name || name} style={{ left: x, top: y }}>
        <img className="profile-card-avatar" src={src} alt="" />
        <div className="profile-card-body">
          <div className="char-menu-name">{profile?.name || name}</div>
          <GuildRow guild={profile?.guild} />
          <div className="char-menu-field">
            <span className="char-menu-k">Spouse</span>
            <span className="char-menu-v">{profile?.spouse ?? '—'}</span>
          </div>
          <div className="char-menu-field">
            <span className="char-menu-k">Roleplay</span>
            <span className="char-menu-v">{profile?.roleplay ?? '—'}</span>
          </div>
          <div className="char-menu-field">
            <span className="char-menu-k">PvP</span>
            <span className="char-menu-v">{profile?.pvp ?? '—'}</span>
          </div>
        </div>
      </div>
    </>,
    doc.body,
  )
}

export function ConversationPanel() {
  const lines = useAtomValue(convLinesAtom)
  const avatars = useAtomValue(avatarsAtom)
  const server = useAtomValue(serverAvatarsAtom)
  const self = useAtomValue(selfNameAtom)
  const groups = groupConversation(lines)
  const [card, setCard] = useState<{ name: string; src: string; x: number; y: number; doc: Document } | null>(null)
  useEnsureAvatars(groups.map(g => g.speaker).filter((s): s is string => !!s))

  // Open the profile popup for a clicked avatar, positioned beside it (to the
  // left since the panel sits on the right edge), clamped to the viewport.
  const openCard = (e: React.MouseEvent, speaker: string, src: string) => {
    const name = speaker === 'You' ? self : speaker
    if (!name) return
    const r = e.currentTarget.getBoundingClientRect()
    const doc = e.currentTarget.ownerDocument
    const win = doc.defaultView ?? window
    const CARD_W = 290,
      CARD_H = 150
    let x = r.left - CARD_W - 10
    if (x < 8) x = Math.min(r.right + 10, win.innerWidth - CARD_W - 8)
    const y = Math.max(8, Math.min(r.top - 6, win.innerHeight - CARD_H - 8))
    setCard({ name, src, x, y, doc })
  }

  if (lines.length === 0) return <EmptyState art="conversation">No conversation yet</EmptyState>
  return (
    <ScrollPanel count={lines.length}>
      {groups.map(group => {
        // Lines with no detected speaker render as plain system text.
        if (!group.speaker) {
          return (
            <div key={group.lines[0]!.id} className="conv-msg conv-msg-plain">
              {group.lines.map(l => (
                <div key={l.id} className="conv-msg-text">
                  {l.text}
                </div>
              ))}
            </div>
          )
        }
        const speaker = group.speaker
        const src = resolveAvatarSrc(speaker, avatars, server, self)
        const color = convColor(group.preset)
        const verb = convVerb(group.preset, speaker === 'You')
        const label = verb && group.target ? `${verb} to ${group.target}` : verb
        return (
          <div key={group.lines[0]!.id} className="conv-msg">
            <Tooltip text={`View ${speaker}`}>
              <button
                type="button"
                className="img-btn conv-avatar-btn"
                aria-label={`View ${speaker}`}
                onClick={e => openCard(e, speaker, src)}
              >
                <img className="conv-avatar" src={src} alt="" />
              </button>
            </Tooltip>
            <div className="conv-msg-main">
              <div className="conv-msg-header">
                <span className="conv-msg-name" style={{ color }}>
                  {speaker}
                </span>
                {label && <span className="conv-msg-verb">{label}</span>}
                <span className="conv-msg-time">{convTime(group.lines[0]!.timestamp)}</span>
              </div>
              {group.lines.map(l => (
                <div key={l.id} className="conv-msg-text">
                  {convBody(l.text)}
                </div>
              ))}
            </div>
          </div>
        )
      })}
      {card && <ProfileCard {...card} onClose={() => setCard(null)} />}
    </ScrollPanel>
  )
}

// ── Thoughts Panel ─────────────────────────────────────────────────────────────
// The ESP/amunet network, kept apart from the Conversation panel: it's a different
// room's worth of talk and on a busy network it buries what's actually being said
// in front of you.
//
// A networked thought reads "[General]-Prime:Someone: "text"" — a channel, the
// instance it came from, the sender, then the message. Splitting those out lets the
// channel become a chip and the sender a name, so the feed scans like a chat log
// instead of a wall of brackets. Anything that doesn't fit (a local "You think…",
// a system notice, an unfamiliar network format) falls back to the whole line, so
// nothing is ever hidden just because it wasn't recognised.
const THOUGHT_RE = /^\s*\[([^\]]+)\](?:\s*-\s*([A-Za-z]+))?\s*:\s*([A-Za-z][\w'-]*)\s*:\s*(.*)$/

interface ParsedThought {
  channel?: string
  sender?: string
  body: string
}

function parseThought(l: OutputLine): ParsedThought {
  const m = THOUGHT_RE.exec(l.text)
  if (m) return { channel: m[1]!.trim(), sender: m[3], body: m[4]!.trim() }
  return { sender: l.speaker, body: l.text }
}

export function ThoughtsPanel() {
  const lines = useAtomValue(thoughtLinesAtom)
  if (lines.length === 0) return <EmptyState art="thoughts">No thoughts yet</EmptyState>
  return (
    <ScrollPanel count={lines.length}>
      {lines.map((l: OutputLine) => {
        const t = parseThought(l)
        return (
          <div key={l.id} className="thought-line">
            <span className="panel-line-time">{convTime(l.timestamp)}</span>
            <span className="panel-line-text">
              {t.channel && <span className="thought-channel">{t.channel}</span>}
              {t.sender && <span className="thought-sender">{t.sender}</span>}
              <span className="thought-text">{t.body}</span>
            </span>
          </div>
        )
      })}
    </ScrollPanel>
  )
}

// ── Inventory Panel ────────────────────────────────────────────────────────────
// A carry summary rather than a text dump: what's in each hand, what you're hauling,
// and one line per thing you're wearing or holding. It reads the structured snapshot
// (`_inventory manager`), so unlike the old INV capture it can't be silently wrong —
// the full tree, and anything actionable, lives in the item manager.
//
// The inv text stream is still shown as a fallback when no snapshot has been taken,
// so a character who typed INV isn't left staring at nothing.
const INV_HEADER_RE = /^\s*(?:your worn items are|you are wearing)\s*:?\s*$/i

/**
 * An empty hand. handsAtom stores '' for one (the game's own "Empty" is normalised
 * away in the store), so this is the single placeholder — one spelling, one style.
 * Lived in HudBar until the HUD's hands slot was removed as a duplicate of the two
 * rows below; this panel is the only place hands are shown now.
 */
function EmptyHand() {
  return <span className="hand-empty">empty</span>
}

export function InventoryPanel({ onManage, onAccount }: { onManage?: () => void; onAccount?: () => void } = {}) {
  const lines = useAtomValue(inventoryLinesAtom).filter(l => !INV_HEADER_RE.test(l))
  const snapshot = useAtomValue(invSnapshotAtom)
  const status = useAtomValue(invStatusAtom)
  const error = useAtomValue(invErrorAtom)
  const hands = useAtomValue(handsAtom)
  const refresh = useSetAtom(refreshInventoryAtom)
  const ensure = useSetAtom(ensureInventoryAtom)
  const conn = useAtomValue(connectionStatusAtom)
  const prompts = useAtomValue(promptCountAtom)

  // Take a walk on our own rather than waiting to be asked. Without this the panel
  // only ever had a snapshot if you'd opened the item manager, so a session where
  // you just typed INV fell through to the raw text below — the structured view was
  // opt-in by accident. `idle` is also what clearInventoryAtom resets to, so this
  // re-arms after a reconnect or a character switch.
  //
  // Gated on a prompt having arrived: `_inventory manager` is fire-and-forget, and
  // one sent while the character is still logging in is simply lost, which costs a
  // 12s timeout and a retry before anything appears.
  useEffect(() => {
    if (conn === 'connected' && prompts > 0) ensure()
  }, [status, conn, prompts, ensure])

  // Everything hanging off the character — what you'd actually be carrying. Items on
  // the ground are in the snapshot too, and are not your problem.
  //
  // This panel is the at-a-glance view, so it deliberately does NOT list what you're
  // wearing: that's a dozen-odd rows of jewellery and armour that change maybe once a
  // session, and it pushed the parts that DO change (hands, containers) off screen.
  // Worn items collapse to a single count here and live in full in the pop-out
  // manager. What's left is what you'd actually act on mid-session.
  const carried = useMemo(() => (snapshot ? summarizeCarried(snapshot) : null), [snapshot])

  return (
    <div className="inv-sum">
      <div className="panel-btn-row">
        {onManage && (
          <button className="panel-btn" onClick={onManage}>
            Manage items…
          </button>
        )}
        {onAccount && (
          <button className="panel-btn" onClick={onAccount} data-tooltip="What every character was last seen holding">
            All characters…
          </button>
        )}
        <button className="panel-btn" disabled={status === 'loading'} onClick={() => refresh(true)}>
          {status === 'loading' ? 'Reading…' : 'Refresh'}
        </button>
      </div>

      <div className="inv-sum-hands">
        <div>
          <span className="panel-key">Right</span>
          <span>{hands.right || <EmptyHand />}</span>
        </div>
        <div>
          <span className="panel-key">Left</span>
          <span>{hands.left || <EmptyHand />}</span>
        </div>
      </div>

      {/* Failures are reported ABOVE whatever is on screen rather than instead of
          it. Refresh keeps the old tree visible while it reloads, so a walk that
          failed used to leave the previous snapshot sitting there unchanged and
          unremarked — which reads as the Refresh button doing nothing at all,
          rather than as the game having failed to answer. The numbers below are
          then knowingly stale, and the message says so. */}
      {status === 'error' && error && <div className="inv-sum-error">{error}</div>}

      {snapshot && carried ? (
        <>
          {/* Three numbers, one row: what you're hauling, how many things that is,
              and how much of it is worn (the list this panel used to spell out). */}
          <div className="panel-stats">
            <div className="panel-stat" data-tooltip="Total weight of everything on you, in the game's raw units.">
              <span className="panel-stat-n">{carried.weight}</span>
              <span className="panel-stat-k">load</span>
            </div>
            <div className="panel-stat" data-tooltip="Every item on you, including things inside containers.">
              <span className="panel-stat-n">{carried.items}</span>
              <span className="panel-stat-k">items</span>
            </div>
            <div className="panel-stat" data-tooltip="Items you're wearing. Open the manager to see them.">
              <span className="panel-stat-n">{carried.worn}</span>
              <span className="panel-stat-k">worn</span>
            </div>
          </div>

          {/* Containers, with how many things are directly inside each. Capacity is
              deliberately not shown as a ratio: the server's weight and capacity
              figures are on different raw scales (see weightOf/capacityOf), so any
              "7/12" here would be invented. */}
          {carried.containers.length === 0 ? (
            <EmptyState art="inventory">Your containers are empty.</EmptyState>
          ) : (
            carried.containers.map(({ item, count }) => (
              <div
                key={item.id}
                className="panel-row panel-row-click"
                role="button"
                tabIndex={0}
                onClick={onManage}
                onKeyDown={onManage ? onActivateKey(onManage) : undefined}
              >
                <span className="panel-row-name">{item.name}</span>
                {isClosed(item) && <span className="panel-tag panel-tag-warn">closed</span>}
                <span className="panel-row-num">{count}</span>
              </div>
            ))
          )}
        </>
      ) : status === 'loading' ? (
        <EmptyState art="waiting">Reading your inventory…</EmptyState>
      ) : // Nothing under the message on error. A failed walk used to fall through to the
      // raw INV text, which read as the panel having quietly reverted — and that text
      // is whatever was last typed, so it's stale, unordered, and contradicts the
      // message above it. When the walk fails, the message is the whole answer.
      status === 'error' ? null : lines.length > 0 ? (
        lines.map((line, i) => (
          <div key={i} className="inv-line">
            {line}
          </div>
        ))
      ) : (
        <EmptyState art="inventory">Refresh to read your inventory.</EmptyState>
      )}
    </div>
  )
}

// ── Wealth Panel ───────────────────────────────────────────────────────────────
// Coins, debt and active purchases — everything WEALTH and INFO report. The data
// comes from whichever of those last ran (typed, a Lich script, or this panel's
// own silent INFO), so the panel is only ever as fresh as that; it refreshes when
// it first opens and every five minutes while it's open, and costs nothing when
// it isn't. INFO is RT-free and its reply is hidden from the game window.
const WEALTH_POLL_MS = 5 * 60_000

function agoLabel(at: number, now: number): string {
  const min = Math.floor((now - at) / 60_000)
  if (min < 1) return 'just now'
  if (min < 60) return `${min} min ago`
  return `${Math.floor(min / 60)} hr ago`
}

export function WealthPanel() {
  const wealth = useAtomValue(wealthAtom)
  const conn = useAtomValue(connectionStatusAtom)
  const prompts = useAtomValue(promptCountAtom)
  const now = useAtomValue(tickAtom)
  const beginSilentInfo = useSetAtom(beginSilentInfoAtom)
  const ready = conn === 'connected' && prompts > 0 // a command sent mid-login is lost

  const refresh = (): void => {
    beginSilentInfo()
    void window.dr?.game?.send('info')
  }

  useEffect(() => {
    if (!ready) return
    if (!wealth) refresh()
    const id = window.setInterval(refresh, WEALTH_POLL_MS)
    return () => window.clearInterval(id)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `wealth` only seeds an empty panel; re-running on every report would restart the poll each time one lands
  }, [ready])

  if (!wealth) {
    return (
      <EmptyState art={ready ? 'waiting' : 'wealth'}>{ready ? 'Reading your wealth…' : 'Waiting for wealth — or type WEALTH'}</EmptyState>
    )
  }

  const held = CURRENCIES.filter(c => (wealth.currencies[c]?.copper ?? 0) > 0)
  return (
    <div className="wealth-panel">
      <div className="panel-btn-row">
        <button className="panel-btn" onClick={refresh} disabled={!ready}>
          Refresh
        </button>
      </div>

      {/* One tile per currency, valued in platinum — the unit players think in. The
          exact coins are in the rows below and in the tooltip. Currencies don't sum:
          they trade at changing exchange rates, so there's no grand total. */}
      <div className="panel-stats panel-stats-lead">
        {CURRENCIES.map(c => {
          const h = wealth.currencies[c]
          return (
            <div
              key={c}
              className="panel-stat"
              data-tooltip={h ? `${h.copper.toLocaleString()} copper ${c} — value in platinum.` : `No ${c} reported.`}
            >
              {coinArt(c, 'gold') && <img className="coin-icon coin-icon-lead" src={coinArt(c, 'gold')} alt="" draggable={false} />}
              <span className="panel-stat-n">{platLabel(h?.copper ?? 0)}</span>
              <span className="panel-stat-k">{c.toLowerCase()}</span>
            </div>
          )
        })}
      </div>

      <div className="panel-section">Coins</div>
      {held.length === 0 ? (
        <EmptyState art="wealth" compact>
          No coins on you.
        </EmptyState>
      ) : (
        held.map(c => (
          <div key={c} className="panel-row">
            <span className="panel-row-name">{c}</span>
            <span className="panel-row-num coin-chips" data-tooltip={formatCoins(wealth.currencies[c]!.coins)}>
              {DENOMS.filter(m => (wealth.currencies[c]!.coins[m] ?? 0) > 0).map(m => (
                <span key={m} className="coin-chip">
                  {coinArt(c, m) ? (
                    <img className="coin-icon" src={coinArt(c, m)} alt={m} draggable={false} />
                  ) : (
                    <span className="coin-chip-k">{m}</span>
                  )}
                  {(wealth.currencies[c]!.coins[m] ?? 0).toLocaleString()}
                </span>
              ))}
            </span>
          </div>
        ))
      )}

      {wealth.debt !== null && (
        <>
          <div className="panel-section">Debt</div>
          {wealth.debt.length === 0 ? (
            <div className="panel-empty">No debt.</div>
          ) : (
            wealth.debt.map((d, i) => (
              <div key={i} className="panel-row" data-tooltip="Pay at the provincial debt office, or BANK DEBT for an urchin runner.">
                <span className="panel-row-name">{d.to}</span>
                <span className="panel-tag panel-tag-warn">{d.currency}</span>
                <span className="panel-row-num">{formatCoins(d.coins)}</span>
              </div>
            ))
          )}
        </>
      )}

      {wealth.purchases !== null && (
        <>
          <div className="panel-section">Active purchases</div>
          {wealth.purchases.length === 0 ? (
            <div className="panel-empty">No active purchases.</div>
          ) : (
            wealth.purchases.map((p, i) => (
              <div key={i} className="panel-row">
                <span className="panel-row-name">{p.name}</span>
                {p.charges !== null && (
                  <span className="panel-row-num" data-tooltip="Charges remaining.">
                    {p.charges}
                    {' '}
                    {p.charges === 1 ? 'charge' : 'charges'}
                  </span>
                )}
              </div>
            ))
          )}
        </>
      )}

      <div className="wealth-updated">Updated {agoLabel(wealth.at, now)}</div>
    </div>
  )
}

// ── Deaths Panel ───────────────────────────────────────────────────────────────
export function DeathsPanel() {
  const lines = useAtomValue(deathsAtom)
  if (lines.length === 0) return <EmptyState art="deaths">No deaths recorded</EmptyState>
  return (
    <ScrollPanel count={lines.length}>
      {lines.map((l: OutputLine) => (
        <div key={l.id} className="death-line">
          <span className="panel-line-time">{convTime(l.timestamp)}</span>
          <span className="death-text">{l.text}</span>
        </div>
      ))}
    </ScrollPanel>
  )
}

// ── Connections Panel (logons / logoffs / disconnects) ──────────────────────────
export function ConnectionsPanel() {
  const lines = useAtomValue(logonLinesAtom)
  if (lines.length === 0) return <EmptyState art="logons">No logons or logoffs yet</EmptyState>
  return (
    <ScrollPanel count={lines.length}>
      {lines.map(l => (
        <div key={l.id} className={'conn-line conn-' + l.kind}>
          <span className="panel-line-time">{convTime(l.timestamp)}</span>
          <span className="conn-dot" />
          <span className="conn-text">{l.text}</span>
        </div>
      ))}
    </ScrollPanel>
  )
}
