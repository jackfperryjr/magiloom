import { atom } from 'jotai'
import type { Getter, Setter } from 'jotai'
import { injuriesFromTouch, isHealthy } from '../../lib/injuries'
import { patientBodyAtom, bodySubjectAtom } from '../character'

// TOUCH capture: after an empath sends `touch <patient>`, we buffer the response
// lines (a health assessment) until the next prompt, parse them into the
// patient's wounds (injuriesFromTouch), and show them on the Patient view. The
// diagnostic link expires, so the panel offers a Refresh (re-touch) that re-arms
// this. The response still echoes to the main output (not suppressed).

let _touchName: string | null = null
let _touchBuf: string[] = []
export const beginTouchCaptureAtom = atom(null, (get, set, name: string) => {
  _touchName = name
  _touchBuf = []
  // Switch to the Patient view and show the patient immediately — keep any prior
  // wounds (e.g. on a refresh of the same patient) until the new response parses.
  const prev = get(patientBodyAtom)
  set(patientBodyAtom, { name, injuries: prev?.name === name ? prev.injuries : {} })
  set(bodySubjectAtom, 'patient')
})

/** Buffer a main line of a pending TOUCH assessment. The line still shows. */
export function touchLine(text: string): void {
  if (_touchName) _touchBuf.push(text)
}

/**
 * A TOUCH response lands as one server message ending in this prompt. Parse the
 * buffered lines into the patient's wounds — but only once at least one line has
 * arrived, so an unrelated prompt (vitals fire often) between sending `touch` and
 * the reply doesn't close an empty capture.
 */
export function touchPrompt(get: Getter, set: Setter): void {
  if (!(_touchName && _touchBuf.length > 0)) return
  const name = _touchName
  const scraped = injuriesFromTouch(_touchBuf)
  // The scrape is heuristic: an empty result on a refresh is far more
  // likely a parse miss than a patient who healed between touches, so
  // don't blank a reading we already have.
  const prev = get(patientBodyAtom)
  const keepPrev = isHealthy(scraped) && prev?.name === name && !isHealthy(prev.injuries)
  if (!keepPrev) set(patientBodyAtom, { name, injuries: scraped })
  _touchName = null
  _touchBuf = []
}

/** Drop any capture in flight: structured injury data won, or the session reset. */
export function cancelTouch(): void {
  _touchName = null
  _touchBuf = []
}
