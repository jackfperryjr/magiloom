import { atom } from 'jotai'
import type { Getter, Setter } from 'jotai'
import type { GameEvent } from '../../lib/sge-parser'
import { parseExpSkills, parseRestedExp, parseCircle, parseOverallMind, hasFieldExp } from '../../lib/exp-parser'
import { guildFromInfoLine } from '../../lib/artKeys'
import { SilentReport } from '../../lib/silentReport'
import { selfGuildAtom } from '../character'
import { type ExpSkill, expAtom, withBaseline, clearSkillExp, EXP_DRAIN_RE } from '../exp'

// Experience: the readable EXP report (and the background poller's silent copy of
// it), the figures that ride report text, and the exp component pushes.

// Plain "exp" reports omit skills that have decayed back to 0 field experience
// rather than printing them at 0% — so a skill silently dropping out of a fresh
// report (vs. never having been mentioned at all) means it's now cleared.
// Tracks the names seen in the run of exp-report lines currently being read.
let _expBatchNames: Set<string> | null = null
// The background poller's EXP report, kept out of the game output. The window is
// opened by the report's own first line ("Circle: N") and closed by the prompt that
// ends it — see lib/silentReport for why it can't simply be a flag set on send.
const _silentExp = new SilentReport(/^Circle:\s*\d+$/)

// ── Silent exp poll ───────────────────────────────────────────────────────────
// Called by the background poller before sending "exp", so the report it gets
// back is kept out of the main game panel. Nothing is hidden until that report
// actually starts (see lib/silentReport).
export const beginSilentExpAtom = atom(null, () => {
  _silentExp.begin()
})

/**
 * The player typed `exp`. Pre-open the batch on the command itself, not the first
 * matching report line — a report with zero active skills never matches at all,
 * so waiting for a match to start the batch meant it could never close.
 */
export function noteTypedExp(): void {
  _expBatchNames = new Set()
  _silentExp.cancel() // manual send wins over any pending background poll
}

/**
 * Figures read from any line's text before routing: a logon/boost drain, and the
 * three EXP figures that ride the report TEXT rather than any component.
 */
export function expTextFigures(get: Getter, set: Setter, text: string): void {
  // A logon or boost drain wipes all field experience at once; clear the
  // panel to match. The message itself still routes to output below.
  if (EXP_DRAIN_RE.test(text)) {
    const exp = get(expAtom)
    set(expAtom, { ...exp, skills: exp.skills.map(clearSkillExp) })
  }

  // Three figures ride the EXP report TEXT rather than any component:
  // rested exp (the `exp rexp` component that ought to carry it arrives
  // empty every single time), the circle, and the overall mindstate. Read
  // here rather than on the parser's component path so a silent background
  // poll fills the panel too: this runs before the routing below suppresses
  // the report, and the lines still show in main when the player asked.
  const rested = parseRestedExp(text)
  if (rested) set(expAtom, { ...get(expAtom), rested })
  const circle = parseCircle(text)
  if (circle !== null) set(expAtom, { ...get(expAtom), circle })
  const overallMind = parseOverallMind(text)
  if (overallMind !== null) set(expAtom, { ...get(expAtom), overallMind })
  // INFO's header line carries the guild, which picks the menu crest.
  const guild = guildFromInfoLine(text)
  if (guild && guild !== get(selfGuildAtom)) set(selfGuildAtom, guild)
}

/** Whether this line belongs to the poller's own EXP report (and so stays out of main). */
export function silentExpLine(text: string, mono: boolean): boolean {
  return _silentExp.line(text, mono)
}

/**
 * Keep the side-panel skill list in sync with the readable EXP report:
 * a contiguous run of report lines is one snapshot, and any previously
 * known skill that drops out of it has decayed back to 0% / clear.
 */
export function expReportLine(get: Getter, set: Setter, text: string): void {
  const reportedSkills = parseExpSkills(text)
  if (reportedSkills.length > 0) {
    if (!_expBatchNames) _expBatchNames = new Set()
    const exp = get(expAtom)
    let skills = exp.skills
    let baselines = exp.baselines
    for (const r of reportedSkills) {
      _expBatchNames.add(r.name)
      const entry: ExpSkill = {
        name: r.name,
        rank: parseInt(r.rank, 10),
        pct: parseInt(r.pct, 10),
        mind: r.frac,
        mindWord: r.mind || undefined,
      }
      const idx = skills.findIndex(s => s.name === r.name)
      skills = idx >= 0 ? skills.map((s, i) => (i === idx ? entry : s)) : [...skills, entry]
      baselines = withBaseline(baselines, entry)
    }
    set(expAtom, { ...exp, skills, baselines })
  } else if (_expBatchNames) {
    const exp = get(expAtom)
    const seen = _expBatchNames
    set(expAtom, {
      ...exp,
      skills: exp.skills.map(s => (seen.has(s.name) ? s : clearSkillExp(s))),
    })
    _expBatchNames = null
    // The silent window is NOT closed here. The report's tail — total
    // ranks, TDPs, rested exp, state of mind — arrives AFTER the last
    // skill line; the prompt that ends the report closes it instead.
  }
}

/**
 * The prompt that ends the poller's EXP report closes its window. A report with
 * no active skills never opens a batch-close line of its own, so the batch is
 * dropped here too.
 */
export function expPrompt(): void {
  if (_silentExp.prompt()) _expBatchNames = null
}

type ExpEvent = Extract<GameEvent, { type: 'expSkill' | 'expSleep' | 'expClear' | 'expMeta' | 'expRested' }>

/** The exp window's component pushes. */
export function expEvent(get: Getter, set: Setter, event: ExpEvent): void {
  switch (event.type) {
    case 'expSkill': {
      const skill = { name: event.name, rank: event.rank, pct: event.pct, mind: event.mind, mindWord: event.mindWord }
      const exp = get(expAtom)
      const idx = exp.skills.findIndex(s => s.name === skill.name)
      const skills = idx >= 0 ? exp.skills.map((s, i) => (i === idx ? skill : s)) : [...exp.skills, skill]
      // Baseline from the live push as well as the report, so a skill that
      // ticks up before this session's first EXP report still counts from
      // where it started rather than from the report.
      set(expAtom, { ...exp, skills, baselines: withBaseline(exp.baselines, skill) })
      break
    }

    case 'expSleep': {
      const exp = get(expAtom)
      if (exp.sleep !== event.text) set(expAtom, { ...exp, sleep: event.text })
      break
    }

    // DR announces decay by pushing an EMPTY exp component for the skill rather
    // than a 0% one, so this is the only live signal that a skill went back to
    // clear. Unknown names are ignored — the exp window declares components for
    // skills the character has never trained.
    case 'expClear': {
      const exp = get(expAtom)
      const idx = exp.skills.findIndex(s => s.name === event.name)
      if (idx >= 0 && hasFieldExp(exp.skills[idx]!)) {
        set(expAtom, { ...exp, skills: exp.skills.map((s, i) => (i === idx ? clearSkillExp(s) : s)) })
      }
      break
    }

    case 'expMeta': {
      const exp = get(expAtom)
      set(expAtom, {
        ...exp,
        tdps: event.tdps ?? exp.tdps,
        favors: event.favors ?? exp.favors,
      })
      break
    }

    case 'expRested': {
      const exp = get(expAtom)
      set(expAtom, {
        ...exp,
        rested: { stored: event.stored, usable: event.usable, refresh: event.refresh },
      })
      break
    }
  }
}

export function resetExpCapture(): void {
  _expBatchNames = null
  _silentExp.cancel()
}
