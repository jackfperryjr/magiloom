// Shapes and constants the login screens share.

export type Screen =
  | 'account-list'
  | 'credentials'
  | 'beacons'
  | 'instance-select'
  | 'character-select'
  | 'chargen'
  | 'connecting'
  | 'magiloom-account'
  | 'watch-select'

// The two entry screens are tabs of the same landing card; everything after them
// is a step of the flow and hides the tab bar.
export const TABBED: Screen[] = ['credentials', 'beacons']

export interface SGECharacter  { id: string; name: string }
export interface SGEInstance   { code: string; name: string }
export interface SavedAccount  { name: string; lastCharacter?: string }
// Mirrors AppSettings['loginPaths'][number] (env.d.ts) — the shapes in that file are
// module-scoped, so the login screen restates the ones it uses, as it already does
// for SGECharacter/SGEInstance/SavedAccount.
export interface LoginPath {
  id:           string
  account:      string
  game:         GameCode
  instance:     string
  instanceName: string
  charId:       string
  charName:     string
  lich:         boolean
  usedAt:       number
}

/** Most-recently-walked path first. */
export const sortBeacons = (b: LoginPath[]): LoginPath[] =>
  [...b].sort((x, y) => (y.usedAt ?? 0) - (x.usedAt ?? 0))

// ─── Game selector ────────────────────────────────────────────────────────────
// Lives on the server screen (post-login) rather than the entry screens: which
// games an account can play isn't knowable until SGE answers with its instance
// list. Switching games re-filters that list by instance-code prefix.
//
// GemStone IV is shown but inert until its protocol support lands. A disabled
// <button> would swallow the hover events its tooltip needs, so it stays
// clickable-but-inert via aria-disabled instead.
export type GameCode = 'DR' | 'GS4'

export const GAMES: { code: GameCode; name: string; glyph: string; prefix: string; ready: boolean }[] = [
  { code: 'DR',  name: 'DragonRealms', glyph: '🐉', prefix: 'DR', ready: true  },
  { code: 'GS4', name: 'GemStone IV',  glyph: '💎', prefix: 'GS', ready: false },
]

export const gamePrefix = (g: GameCode): string => GAMES.find(x => x.code === g)?.prefix ?? 'DR'

// Friendly display names for known DR instances. Each also gets its own accent
// colour (see .login-instance-btn[data-inst] in login.css) so the servers are
// tellable apart at a glance — Platinum and Prime Test especially, since picking
// the wrong one is a wasted login.
// The game name isn't repeated here — the game selector sits directly above.
// Anything not listed falls back to the name SGE itself reports.
export const INSTANCE_LABELS: Record<string, string> = {
  DR:  'Prime',
  DRX: 'Platinum',
  DRF: 'The Fallen',
  DRT: 'Prime Test',
  DRD: 'Development',
  GS3: 'Prime',
  GSX: 'Platinum',
  GSF: 'Shattered',
  GST: 'Test',
}
