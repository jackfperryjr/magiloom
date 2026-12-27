import { applyGagSub as applyGagSubRules, type TextRule } from '../../lib/rules'

// ── Gags & substitutions ────────────────────────────────────────────────────
// A subset of the highlight rules (action gag/sub) applied to incoming text at
// INGEST — a gag drops the line, a sub rewrites its text before it's shown. App
// pushes the current character's gag/sub rules here whenever highlights load;
// class gating is applied live via disabledClassesAtom in dispatch.
export type { TextRule }

// The matching itself lives in lib/rules.ts, shared with the renderer and with the
// Test box in the highlights editor, so every pattern goes through the regex guard
// in one place. This just holds the current character's rules.
let _gagSubRules: TextRule[] = []
export function setGagSubRules(rules: TextRule[]): void {
  _gagSubRules = rules
}

/** The line's text after gags and subs; null when a gag drops it. */
export function applyGagSub(text: string, disabled: ReadonlySet<string>): string | null {
  return applyGagSubRules(text, _gagSubRules, disabled)
}
