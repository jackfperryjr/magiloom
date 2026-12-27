// ── Movement direction from the game's own confirmation ────────────────────────
// The game narrates each successful compass move ("You go east.", "You run
// southeast.") no matter who issued it — typed, clicked, or Lich `;go2` (which
// moves us server-side, so the outbound-command capture never sees it). This is
// the automapper's authoritative direction signal. Posture lines ("You stand up.",
// "You sit down.") are excluded via the verb blacklist.
const MOVE_VERB_SKIP = new Set(['stand', 'sit', 'kneel', 'lie', 'lay', 'get'])
const GAME_MOVE_RE = /^You\s+([a-z]+)\s+(north|south|east|west|northeast|northwest|southeast|southwest|up|down|out|in)\.?$/i
function parseGameMove(text: string): string | null {
  const m = text.trim().match(GAME_MOVE_RE)
  if (!m || MOVE_VERB_SKIP.has(m[1]!.toLowerCase())) return null
  return m[2]!.toLowerCase()
}
let _gameMove: { dir: string; move: string; ts: number } | null = null
export function currentGameMove(): { dir: string; move: string; ts: number } | null {
  return _gameMove
}
export function clearGameMove(): void {
  _gameMove = null
}

/** A main line: remember it if it's the game confirming a move. */
export function gameMoveLine(text: string): void {
  const md = parseGameMove(text)
  if (md) _gameMove = { dir: md, move: md, ts: Date.now() }
}
