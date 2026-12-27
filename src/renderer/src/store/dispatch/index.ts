import { atom } from 'jotai'
import type { GameEvent } from '../../lib/sge-parser'
import { ServerClock } from '../../lib/serverClock'
import { injuriesFromImages } from '../../lib/injuries'
import { receiveInvEnvelopeAtom } from '../inventory'
import { disabledClassesAtom } from '../session'
import {
  vitalsAtom,
  vitalsSeenAtom,
  bodyInjuriesAtom,
  patientBodyAtom,
  bodySubjectAtom,
  injuryPendingAtom,
  injuryDialogSubject,
  indicatorsAtom,
  activeSpellAtom,
} from '../character'
import { roomAtom, promptCountAtom } from '../world'
import { roundtimeAtom, castTimeAtom, bumpHeat } from '../combat'
import { outputLinesAtom, appendMain, mkLine, mkSeparator, nextLineId, markOutputDirty, takeOutputDirty } from '../output'
import { gameMoveLine } from './movement'
import { applyGagSub } from './gags'
import { holdingsLine, holdingsPrompt, resetHoldings } from './holdings'
import { touchLine, touchPrompt, cancelTouch } from './touch'
import { wealthLine, wealthPrompt, silentInfoPrompt, resetWealth } from './wealth'
import { verbListLine, verbInfoLine, verbListPrompt, verbInfoPrompt, resetVerbs } from './verbs'
import { silentProfileLine, profileCardLine, profileCardPrompt, resetProfile } from './profile'
import { skyLine, drWeather, resetSky } from './sky'
import { lichListLine, resetLichList } from './lichList'
import { spellLine, openSpellBatch, spellsPrompt, resetSpells } from './spells'
import { lookCapturing, lookLine, lookPrompt, resetLook } from './look'
import { expTextFigures, expPrompt, expEvent, resetExpCapture } from './exp'
import { routeLine, mirrorLine } from './route'

// ── Dispatch ──────────────────────────────────────────────────────────────────
// Every parsed game event lands here. A line of text runs a fixed pipeline: the
// listeners that must see everything, then the silent captures (each may swallow
// the line), then gags, then the readers that turn blocks into panels or cards,
// and finally routing. The ORDER is the behaviour — a capture placed after gags
// could be gagged blind; one placed after routing would leak its lines into main.
// Each capture's state lives in its own module beside this one.

// Whether a real health reading has arrived for this session. The vitals start
// at a placeholder, not a measurement, so the first push must not be diffed
// against them as if it were a hit (see the 'vitals' case).
let _healthSeen = false

const _serverClock = new ServerClock()

/** Session reset: clear every capture in flight so it can't bleed into the next character. */
export function resetCaptures(): void {
  _healthSeen = false
  cancelTouch()
  resetVerbs()
  resetProfile()
  resetWealth()
  resetLook()
  resetExpCapture()
  resetHoldings()
  resetSpells()
  resetSky()
  resetLichList()
}

export const dispatchGameEventAtom = atom(null, (get, set, event: GameEvent) => {
  switch (event.type) {
    case 'text': {
      // Listeners that see every main line, before anything can swallow it: the
      // game's movement confirmation (the automapper's authoritative direction,
      // covers Lich `;go2`), a pending TOUCH assessment, account holdings, and the
      // Wealth panel (which can itself swallow the panel's silent INFO).
      if (event.stream === 'main') {
        gameMoveLine(event.text)
        touchLine(event.text)
        holdingsLine(event)
        if (wealthLine(get, set, event.text, event.styles)) return
      }
      // The silent fetches the user never sees, before gags (which the user
      // doesn't apply to them).
      if (verbListLine(event.text)) return
      if (silentProfileLine(event.text, event.styles)) return
      if (verbInfoLine(event.text)) return
      // Gags & substitutions: drop or rewrite the line before it's routed. Runs
      // after the internal silent sweeps but before panel routing, so a gag
      // hides it everywhere and a sub is reflected in whichever panel the line
      // lands in.
      {
        const subbed = applyGagSub(event.text, get(disabledClassesAtom))
        if (subbed === null) return // gagged
        event.text = subbed // sub rewrite (no-op if unchanged)
      }
      // Ambient weather + Elanthian clock (may hide a silent sky poll's reply).
      if (event.stream === 'main' && skyLine(get, set, event.text)) return
      if (event.stream === 'lich' && lichListLine(set, event.text)) return
      // Blocks read off main into a panel or a card: active spells (Spells panel
      // only), a PROFILE card, a LOOK portrait card.
      if (event.stream === 'main') {
        if (spellLine(event.text)) return
        if (profileCardLine(get, set, event.text, lookCapturing())) return
        if (lookLine(event.text)) return
      }
      const line = mkLine(event.text, event.styles, event.stream, event.links, event.bolds)
      expTextFigures(get, set, event.text)
      routeLine(get, set, event, line)
      mirrorLine(get, set, event, line)
      break
    }

    case 'roomName':
      set(roomAtom, {
        ...get(roomAtom),
        name: event.name,
      })
      break

    // <nav> leads the room feed on arrival, so this lands before roomName/roomDesc
    // — which is why roomDesc must not clear it.
    case 'roomId':
      set(roomAtom, { ...get(roomAtom), uid: event.uid })
      break

    case 'roomDesc':
      set(roomAtom, {
        ...get(roomAtom),
        description: event.description,
        exits: [],
        objs: '',
        players: [],
        playerNames: [],
      })
      break

    case 'roomExits':
      set(roomAtom, { ...get(roomAtom), exits: event.exits })
      break

    case 'roomObjs':
      set(roomAtom, { ...get(roomAtom), objs: event.objs })
      break

    case 'roomPlayers': {
      const playerList = event.players
        .replace(/^(Also here|You also see):\s*/i, '')
        .split(/,\s*/)
        .filter(p => p.trim())
      set(roomAtom, { ...get(roomAtom), players: playerList, playerNames: playerList })
      break
    }

    case 'playerArrived': {
      const currentPlayers = get(roomAtom).playerNames
      if (!currentPlayers.includes(event.player)) {
        const newPlayers = [...currentPlayers, event.player]
        set(roomAtom, { ...get(roomAtom), players: newPlayers, playerNames: newPlayers })
      }
      break
    }

    case 'playerDeparted': {
      const currentPlayers2 = get(roomAtom).playerNames
      const newPlayers2 = currentPlayers2.filter(p => p !== event.player)
      set(roomAtom, { ...get(roomAtom), players: newPlayers2, playerNames: newPlayers2 })
      break
    }

    case 'expSkill':
    case 'expSleep':
    case 'expClear':
    case 'expMeta':
    case 'expRested':
      expEvent(get, set, event)
      break

    case 'vitals': {
      const prev = get(vitalsAtom)
      // A drop in health means we just took a hit — flash the panel, scaled a
      // little by how hard the hit was.
      //
      // The FIRST health reading of a session is a baseline, never a hit: vitals
      // start at a placeholder 100/100 (see vitalsAtom / resetSessionAtom), so
      // logging in on anything less than full health read as a drop and flashed
      // the panel red on every connect.
      if (event.field === 'health') {
        if (!_healthSeen) {
          _healthSeen = true
          set(vitalsSeenAtom, true)
        } else if (event.value < prev.health.value) {
          const dropFrac = prev.health.max > 0 ? (prev.health.value - event.value) / prev.health.max : 0
          bumpHeat(get, set, 0.55 + Math.min(0.45, dropFrac * 2))
        }
      }
      set(vitalsAtom, {
        ...prev,
        [event.field]: { value: event.value, max: event.max ?? prev[event.field].max },
      })
      break
    }

    case 'injuries': {
      // A complete snapshot of one body's wounds/scars — replace wholesale.
      const injuries = injuriesFromImages(event.images)
      const who = injuryDialogSubject(event.dialogId, event.title)
      if (!who) {
        set(bodyInjuriesAtom, injuries)
        set(injuryPendingAtom, false)
        break
      }
      // A window about someone else (an empath's patient). Structured data beats
      // the TOUCH text scrape, so it wins and cancels any capture in flight.
      set(patientBodyAtom, { name: who, injuries })
      set(bodySubjectAtom, 'patient')
      cancelTouch()
      break
    }

    case 'drWeather':
      drWeather(get, set, event)
      break

    case 'artwork':
      // Official art for the text that follows. Only the main window has room
      // for a card; anywhere else it would just be noise.
      if (event.stream !== 'main') break
      set(
        outputLinesAtom,
        appendMain(get(outputLinesAtom), {
          id: nextLineId(),
          text: '',
          styles: [],
          stream: 'main',
          timestamp: Date.now(),
          artwork: event.picture,
        }),
      )
      markOutputDirty()
      break

    case 'inventoryTree':
      // One envelope of a `_inventory manager` walk; store/inventory.ts owns the
      // assembly and decides whether more branches need requesting.
      set(receiveInvEnvelopeAtom, event.envelope)
      break

    case 'indicator':
      set(indicatorsAtom, { ...get(indicatorsAtom), [event.id]: event.active })
      break

    case 'spell':
      // DR sends the tag only on change: a name on PREPARE, "None" on cast or
      // release. Its <castTime> usually rides the same line but trails by a line
      // or two for targeted/tattoo/strained preps, so zero it here and let it
      // fill in — a stale ready-time from the last prep must never show.
      set(activeSpellAtom, event.name)
      set(castTimeAtom, 0)
      break

    case 'roundtime':
      set(roundtimeAtom, _serverClock.toLocal(event.expires))
      break

    case 'cast_time':
      set(castTimeAtom, _serverClock.toLocal(event.expires))
      break

    case 'percClear':
      openSpellBatch()
      break

    case 'prompt':
      // A prompt ends one server message: every block read since the last one is
      // complete, so each capture commits (or gives up) here, in this order.
      _serverClock.observe(event.time, Date.now())
      wealthPrompt(get, set)
      holdingsPrompt(set)
      silentInfoPrompt()
      touchPrompt(get, set)
      spellsPrompt(set)
      expPrompt()
      verbListPrompt(get, set)
      verbInfoPrompt(get, set)
      profileCardPrompt(get, set)
      lookPrompt(get, set)
      // Space out consecutive command-response chunks: if new content landed in
      // the main output since the last prompt, flush a separator (blank line).
      if (takeOutputDirty()) set(outputLinesAtom, appendMain(get(outputLinesAtom), mkSeparator()))
      // Signal the automapper that a full server message just closed — the room
      // atom now holds a complete room (name/desc/exits) it can fold into the map.
      set(promptCountAtom, get(promptCountAtom) + 1)
      break
  }
})
