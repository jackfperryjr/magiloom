import { atom } from 'jotai'
import { classifyRoom, localeFromCode } from '../lib/roomLocale'
import { ambienceFromCode } from '../lib/roomAmbient'
import { computeSky, type SkyState } from '../lib/elanthianTime'
import { CLEAR, type WeatherState, type WeatherRegion } from '../lib/weather'
import { computeMoonPositions, type MoonCorrections, type MoonPosition } from '../lib/moons'
import { currentNodeAtom } from './map'
import { tickAtom } from './combat'

// Where the character is: the room, its locale and ambience, what's carried, and the
// sky over it (weather, day/night, moons). Split out of store/game.ts; re-exported
// from there.

// ── Room ──────────────────────────────────────────────────────────────────────
// `uid` is the native DR room id from <nav rm='NNNN'/>. Empty when the room has
// no id, or when Lich predates 5.20.0 / we're connected directly — the automapper
// falls back to scraping the title tag in that case.
export interface RoomState {
  name: string
  uid: string
  description: string
  exits: string[]
  objs: string
  players: string[]
  playerNames: string[]
}
export const roomAtom = atom<RoomState>({ name: '', uid: '', description: '', exits: [], objs: '', players: [], playerNames: [] })

// Coarse locale of the current room (cave / forest / tavern / …). Drives the ambient
// room-tint overlay; recomputes whenever the room changes.
//
// The BAKED value wins wherever the shipped map has the room. The live classifier
// only ever sees one room, and over the shipped corpus that produced 5,121 pairs of
// connected same-title rooms that classified differently — a tint that flickered as
// you walked a street. The bake sees the graph and smooths those runs to one locale
// (see scripts/build-rooms.js). Live classification stays the fallback for rooms the
// crawl never recorded, where a flicker is still better than no tint at all.
export const roomLocaleAtom = atom(get => {
  const baked = get(currentNodeAtom)?.locale
  if (baked) return localeFromCode(baked)
  const r = get(roomAtom)
  return classifyRoom(r.name, r.description)
})

// The room's ambient EFFECT (embers at a forge, underwater in a sunken ship), a
// different axis from its locale colour — see lib/roomAmbient. Rare by design: ~2%
// of rooms have one. Baked-only, deliberately. These effects are far more assertive
// than a tint, so a live keyword guess putting drifting embers in the wrong room is
// worth avoiding at the cost of missing unmapped ones.
export const roomAmbienceAtom = atom(get => ambienceFromCode(get(currentNodeAtom)?.ambience))

// Incremented on every server prompt (end of a command response). The automapper
// watches this to know when the current room is fully populated so it can fold it
// into the map — a prompt marks the room name/desc/exits as all having landed.
export const promptCountAtom = atom<number>(0)

// ── Inventory ─────────────────────────────────────────────────────────────────
export const inventoryLinesAtom = atom<string[]>([])

// ── Ambient: weather + Elanthian sky (day/night) ────────────────────────────────
// weatherAtom is driven by ambient weather messages + the `weather` command
// (lib/weather.ts). skyAtom is closed-form off the wall clock (lib/elanthianTime.ts)
// and recomputes each tick — no polling, and correct from the first frame, so it is
// never null. skyCorrectionAtom carries the offset a TIME report taught us, if any.
// Both feed AmbientOverlay and the Calendar panel.
export const weatherAtom = atom<WeatherState>(CLEAR)
// Whether the server has sent a <drWeather> snapshot this session. Once it has, it
// keeps the sky current itself and the once-a-minute silent WEATHER poll (App.tsx)
// stands down. Reset with the session, so a session without the tag keeps polling.
export const serverWeatherSeenAtom = atom(false)

// Which weather message set the current room uses — latched off desert-only prose so
// a Muspar'i reading isn't graded against the temperate table.
export const weatherRegionAtom = atom<WeatherRegion>('standard')
export const skyCorrectionAtom = atom<number>(0)
export const skyAtom = atom<SkyState>(get => {
  get(tickAtom) // re-evaluate every second so day/night advances live
  return computeSky(Date.now(), get(skyCorrectionAtom))
})

// Moon positions are closed-form from each moon's orbit (lib/moons.ts): no anchor,
// no network, correct on connect. moonCorrectionsAtom holds the per-moon offset that
// a witnessed rise/set taught us, which is normally empty because the model already
// agrees. moonsAtom recomputes off tickAtom so arcs and countdowns advance live.
export const moonCorrectionsAtom = atom<MoonCorrections>({})
export const moonsAtom = atom<MoonPosition[]>(get => {
  get(tickAtom) // recompute each second so arc + countdowns advance live
  return computeMoonPositions(Date.now(), get(moonCorrectionsAtom))
})
