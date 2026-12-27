import type { Setter } from 'jotai'
import type { GameEvent } from '../../lib/sge-parser'
import { HoldingsReader } from '../../lib/holdings'
import { holdingsCaptureAtom } from '../holdings'

// Account inventory: collects INVENTORY LIST / VAULT reports as they go past (see
// lib/holdings). It only listens — the reports still print as normal — and hands a
// finished one to holdingsCaptureAtom at the prompt that ends it.
const _holdings = new HoldingsReader()
let _holdingsSeq = 0

export function holdingsLine(event: Extract<GameEvent, { type: 'text' }>): void {
  _holdings.line(event)
}
/** A typed command (VAULT FAMILY says which vault the next vault sheet is). */
export function holdingsCommand(command: string): void {
  _holdings.command(command)
}
export function holdingsPrompt(set: Setter): void {
  const report = _holdings.prompt()
  if (report) set(holdingsCaptureAtom, { ...report, seq: ++_holdingsSeq })
}
export function resetHoldings(): void {
  _holdings.reset()
}
