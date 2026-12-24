/**
 * Stream parser tests — native room id from <nav>, stream routing, and exp components.
 *
 * DR historically sent a bare <nav/> and the only room id available was the
 * "(NNNN)" tag ShowRoomID appended to the room title. Lich 5.20.0 (upstream
 * #1491) made <nav rm='NNNN'/> the authoritative source and stopped forcing
 * ShowRoomID on, which removes the title tag for most players — so the automapper
 * depends on this tag being read correctly, and on it CLEARING when a room has no
 * id (otherwise a no-id room inherits the previous room's and matches as the same
 * room, the bug upstream #1467 fixed on their side).
 *
 * Run: npm run test:tools
 */

import { parseLine, resetParser, type GameEvent } from './sge-parser'

let passed = 0
const failures: string[] = []
function check(name: string, cond: boolean, detail = ''): void {
  if (cond) passed++
  else failures.push(name + (detail ? ` — ${detail}` : ''))
}
const eq = (name: string, got: unknown, want: unknown): void =>
  check(name, got === want, `got ${JSON.stringify(got)}, wanted ${JSON.stringify(want)}`)

/** Parse one line in isolation and return the room ids it emitted. */
function roomIds(raw: string): string[] {
  resetParser()
  return parseLine(raw)
    .filter((e: GameEvent): e is Extract<GameEvent, { type: 'roomId' }> => e.type === 'roomId')
    .map(e => e.uid)
}

// ── The id is read off the rm attribute ──────────────────────────────────────
eq('nav rm single-quoted', roomIds("<nav rm='10041'/>")[0], '10041')
eq('nav rm double-quoted', roomIds('<nav rm="10041"/>')[0], '10041')
eq('nav rm without self-closing slash', roomIds("<nav rm='10041'>")[0], '10041')
eq('long ids survive intact', roomIds("<nav rm='4294967295'/>")[0], '4294967295')

// ── Absent / unusable ids clear rather than carry forward ────────────────────
// Each of these must still EMIT (with an empty uid) so the store overwrites the
// previous room's id — emitting nothing would leave the stale id in place.
eq('bare nav emits', roomIds('<nav/>').length, 1)
eq('bare nav clears', roomIds('<nav/>')[0], '')
eq('empty rm clears', roomIds("<nav rm=''/>")[0], '')
eq('non-numeric rm clears', roomIds("<nav rm='abc'/>")[0], '')
eq('partially numeric rm clears', roomIds("<nav rm='10041x'/>")[0], '')

// ── A closing </nav> must NOT clear the id the opening tag just set ──────────
eq('closing nav emits nothing', roomIds('</nav>').length, 0)
eq('self-closing pair keeps the id', roomIds("<nav rm='10041'/></nav>").join(','), '10041')

// ── The tag coexists with the rest of the room feed ──────────────────────────
// <nav> leads the room feed on arrival, so it shares a line with the stream
// window that carries the room name. Both events must come through.
{
  resetParser()
  const events = parseLine("<nav rm='10041'/><streamWindow id='room' subtitle=' - [The Crossing, Town Square]'/>")
  const ids = events.filter(e => e.type === 'roomId').map(e => (e as { uid: string }).uid)
  const names = events.filter(e => e.type === 'roomName').map(e => (e as { name: string }).name)
  eq('id parsed alongside room name', ids[0], '10041')
  eq('room name still parsed', names[0], '[The Crossing, Town Square]')
}

// ── Stream routing ───────────────────────────────────────────────────────────
// DR splits player talk across several stream ids; all of them are one feed as far
// as the Conversation panel is concerned. `thoughts` (ESP) stays its own stream.
/** The stream each text event landed on, for one pushStream + one line of text. */
function streamOf(id: string): string | undefined {
  resetParser()
  const events = parseLine(`<pushStream id='${id}'/>Someone says, "Hello."`)
  return events.find(e => e.type === 'text')?.stream
}
eq('talk routes to speech', streamOf('talk'), 'speech')
eq('whispers routes to speech', streamOf('whispers'), 'speech')
eq('whisper routes to speech', streamOf('whisper'), 'speech')
eq('conversation routes to speech', streamOf('conversation'), 'speech')
eq('speech still routes to speech', streamOf('speech'), 'speech')
eq('thoughts gets its own stream', streamOf('thoughts'), 'thoughts')
eq('combat still routes to combat', streamOf('combat'), 'combat')
eq('an unknown stream falls back to main', streamOf('nosuchstream'), 'main')

// Lich's own chatter is retagged onto the 'lich' stream by content, with no
// pushStream involved. The Scripts panel's `;list` reader keys off this, and
// gating that reader on 'main' instead silently did nothing at all — so the
// routing is asserted here rather than assumed.
/** The stream a bare (non-XML) line lands on, past the login phase. */
function bareStream(text: string): string | undefined {
  resetParser()
  parseLine('<prompt time="1">&gt;</prompt>')
  return parseLine(text).find(e => e.type === 'text')?.stream
}
eq('a --- Lich: notice routes to lich', bareStream('--- Lich: no active scripts'), 'lich')
eq(
  'a real ;list reply routes to lich',
  bareStream('--- Lich: afk2, almanac, sanowret-crystal, t2, hunting-buddy2, combat-trainer2'),
  'lich',
)
eq('script chatter routes to lich', bareStream('[bigshot: hunting]'), 'lich')
eq('ordinary game text still routes to main', bareStream('You see a small rock.'), 'main')

// ── Monospace blocks ─────────────────────────────────────────────────────────
// <output class="mono"/> makes DR's ASCII blocks (guild registers, maps, tables)
// render verbatim, indentation and all. Two things about it have to hold, because
// together they leaked DR's worn-item refresh into the game window: the toggle has
// to turn back OFF, and while it's on it must not steal text from other streams.
/** Text events (stream + text) from a sequence of lines, past the login phase. */
function feed(lines: string[]): { stream: string; text: string }[] {
  resetParser()
  parseLine('<prompt time="1">&gt;</prompt>')
  return lines
    .flatMap(l => parseLine(l))
    .filter((e): e is Extract<GameEvent, { type: 'text' }> => e.type === 'text')
    .map(e => ({ stream: e.stream, text: e.text }))
}

// The worn-item refresh DR sends after every wear/remove/stow: bare indented lines
// on the inv stream, which belong to the Inventory panel and nowhere else.
const WORN = [
  "<pushStream id='inv'/>\n",
  '  a pair of copper zills\n',
  '  some faded silk slippers\n',
  '<popStream/>\n',
  'You slide a pair of copper zills onto your finger.\n',
]

{
  const out = feed(['<output class="mono"/>\n', '  +----+\n'])
  eq('a mono line keeps its indentation', out[0]?.text, '  +----+')
  eq('and stays on main when main is open', out[0]?.stream, 'main')
}
{
  const out = feed(['<output class="mono"/>\n', ...WORN])
  eq('mono does not pull inv text into main', out.filter(l => l.stream === 'inv').length, 2)
  eq('the action line is still main', out[out.length - 1]?.stream, 'main')
}
// DR closes the block by re-opening the tag empty, but a plain close has to work
// too — the toggle used to be one-way, so one missed close stuck for the session.
eq(
  'an empty class ends mono',
  feed(['<output class="mono"/>\n', '<output class=""/>\n', '  a pair of copper zills\n'])[0]?.text,
  'a pair of copper zills',
)
eq(
  'a closing tag ends mono',
  feed(['<output class="mono"/>\n', '</output>\n', '  a pair of copper zills\n'])[0]?.text,
  'a pair of copper zills',
)
eq(
  'a prompt ends mono',
  feed(['<output class="mono"/>\n', '<prompt time="2">&gt;</prompt>\n', '  a pair of copper zills\n'])[0]?.text,
  'a pair of copper zills',
)

// ── Exp components ───────────────────────────────────────────────────────────
/** Parse one exp component and return the single exp event it produced. */
function expEvent(id: string, body: string): GameEvent | undefined {
  resetParser()
  return parseLine(`<component id='${id}'>${body}</component>`).find(
    e => e.type === 'expSkill' || e.type === 'expClear' || e.type === 'expMeta',
  )
}

{
  const e = expEvent('exp Athletics', '        Athletics:  305 66% learning     [ 17/34]') as Extract<GameEvent, { type: 'expSkill' }>
  eq('bracketed form is a skill', e?.type, 'expSkill')
  eq('bracketed rank', e?.rank, 305)
  eq('bracketed pct', e?.pct, 66)
  eq('bracketed mind', e?.mind, '17/34')
  eq('bracketed word', e?.mindWord, 'learning')
}

// Ranks pass four digits and DR groups them — a bare \d+ read 1,305 as 1.
{
  const e = expEvent('exp Athletics', '        Athletics:  1,305 66% learning     [ 17/34]') as Extract<GameEvent, { type: 'expSkill' }>
  eq('comma-grouped rank parses whole', e?.rank, 1305)
}

// The fraction-less form was previously unmatched and fell through to the TDP
// branch, so the push was dropped on the floor.
{
  const e = expEvent('exp Athletics', '        Athletics:  305 66% learning') as Extract<GameEvent, { type: 'expSkill' }>
  eq('word-only form is a skill', e?.type, 'expSkill')
  eq('word-only rank', e?.rank, 305)
  eq('word-only pct', e?.pct, 66)
  eq('word-only word', e?.mindWord, 'learning')
  eq('word-only has no fraction', e?.mind, '')
}

// An empty body is how DR says the skill decayed back to clear.
{
  const e = expEvent('exp Athletics', '') as Extract<GameEvent, { type: 'expClear' }>
  eq('empty component clears', e?.type, 'expClear')
  eq('cleared skill is named', e?.name, 'Athletics')
}
eq('whitespace-only component clears', expEvent('exp Athletics', '   ')?.type, 'expClear')

// Self-closing is the same statement with no closing tag to hang it on. It must
// also leave no component open — otherwise the next one's body is read as this
// skill's exp.
{
  resetParser()
  const events = parseLine(
    "<component id='exp Athletics'/><component id='exp Outdoorsmanship'>  Outdoors:  22 3% clear [ 1/34]</component>",
  )
  const cleared = events.find(e => e.type === 'expClear') as Extract<GameEvent, { type: 'expClear' }>
  const skill = events.find(e => e.type === 'expSkill') as Extract<GameEvent, { type: 'expSkill' }>
  eq('self-closing component clears', cleared?.name, 'Athletics')
  eq('the next component is still its own skill', skill?.name, 'Outdoorsmanship')
  eq('and carries its own rank', skill?.rank, 22)
}

// The summary rows share the component and must not be read as skills.
{
  const e = expEvent('exp tdp', 'TDPs: 3,348  Favors: 50') as Extract<GameEvent, { type: 'expMeta' }>
  eq('tdp row is meta', e?.type, 'expMeta')
  eq('comma-grouped TDPs parse whole', e?.tdps, 3348)
  eq('favors parse', e?.favors, 50)
}

// ── Rested exp ───────────────────────────────────────────────────────────────
// The figures themselves are exp-parser's job (see exp-parser.test.ts); what
// matters here is that a filled `exp rexp` component becomes an event, and that
// one carrying anything else — the free-account "unlock" line — does not.
{
  resetParser()
  const e = parseLine(
    "<component id='exp rexp'>Rested EXP Stored: 4:38 hours  Usable This Cycle: 1 hour  Cycle Refreshes: 45 minutes</component>",
  ).find(x => x.type === 'expRested') as Extract<GameEvent, { type: 'expRested' }>
  eq('filled rexp component is rested exp', e?.type, 'expRested')
  eq('and carries the parsed figures', e?.stored, 4 * 3600 + 38 * 60)
}
{
  resetParser()
  const events = parseLine("<component id='exp rexp'>[Unlock Rested Experience with a subscription]</component>")
  eq(
    'locked rexp reports nothing',
    events.some(e => e.type === 'expRested' || e.type === 'expSkill'),
    false,
  )
}

// ── Sleep ────────────────────────────────────────────────────────────────────
// Both notices verbatim from logged sessions. The empty push matters as much as
// the filled one: it is the only way DR says the character woke up.
{
  resetParser()
  const e = parseLine(
    "<component id='exp sleep'><b>You are fully relaxed and your mind has entered a state of deep sleep.  To wake up and start learning again, type: AWAKEN</b></component>",
  ).find(x => x.type === 'expSleep') as Extract<GameEvent, { type: 'expSleep' }>
  eq('deep sleep is reported', e?.type, 'expSleep')
  eq('and keeps the notice', /deep sleep/.test(e?.text ?? ''), true)
}
{
  resetParser()
  const e = parseLine(
    "<component id='exp sleep'><b>You are relaxed and your mind has entered a state of rest.  To wake up and start learning again, type: AWAKEN</b></component>",
  ).find(x => x.type === 'expSleep') as Extract<GameEvent, { type: 'expSleep' }>
  eq('resting is reported', /state of rest/.test(e?.text ?? ''), true)
  eq('and is not deep sleep', /deep sleep/.test(e?.text ?? ''), false)
}
{
  resetParser()
  const e = parseLine("<component id='exp sleep'></component>").find(x => x.type === 'expSleep') as Extract<GameEvent, { type: 'expSleep' }>
  eq('an empty sleep component means awake', e?.text, '')
}
{
  resetParser()
  const events = parseLine("<component id='exp sleep'/>")
  const e = events.find(x => x.type === 'expSleep') as Extract<GameEvent, { type: 'expSleep' }>
  eq('self-closing sleep is awake too', e?.text, '')
  // It must not be mistaken for a skill named "sleep" decaying to clear.
  eq(
    'and is not an expClear',
    events.some(x => x.type === 'expClear'),
    false,
  )
}

// ── Artwork ──────────────────────────────────────────────────────────────────
// Both shapes verbatim from a logged session: an NPC portrait ahead of a LOOK,
// and the "no art" marker that leads every room title.
{
  resetParser()
  const events = parseLine('<resource picture="10033"/>')
  const e = events.find(x => x.type === 'artwork') as Extract<GameEvent, { type: 'artwork' }>
  eq('a picture becomes artwork', e?.picture, '10033')
  eq('on the main stream', e?.stream, 'main')
}
{
  resetParser()
  const events = parseLine('<resource picture="0"/><style id="roomName" />[Wilds, Pine Needle Path] (**)')
  eq(
    'picture 0 is not artwork',
    events.some(x => x.type === 'artwork'),
    false,
  )
  const title = events.find(x => x.type === 'text') as Extract<GameEvent, { type: 'text' }>
  eq('and the room title line is untouched', title?.text, '[Wilds, Pine Needle Path] (**)')
  eq('keeping its roomName style', title?.styles[0]?.preset, 'roomName')
}
{
  resetParser()
  eq(
    'a garbled id is ignored',
    parseLine('<resource picture="12a"/>').some(x => x.type === 'artwork'),
    false,
  )
  eq(
    'an absurd id is ignored',
    parseLine('<resource picture="123456789012"/>').some(x => x.type === 'artwork'),
    false,
  )
}

// ── Server weather snapshot ──────────────────────────────────────────────────
// Not yet seen in our own logs; shapes follow the attributes as documented in
// lib/sge-parser.ts. The text attribute arrives entity-encoded like any other.
{
  resetParser()
  const e = parseLine('<drWeather room="0" status="known" text="A light rain patters silently down from dark skies above."/>').find(
    x => x.type === 'drWeather',
  ) as Extract<GameEvent, { type: 'drWeather' }>
  eq('known weather is reported', e?.status, 'known')
  eq('for the current room', e?.room, '0')
  eq('with its sentence', e?.text, 'A light rain patters silently down from dark skies above.')
}
{
  resetParser()
  const e = parseLine('<drWeather room="1234" status="known" text="The sky&apos;s clear &amp; blue."/>').find(
    x => x.type === 'drWeather',
  ) as Extract<GameEvent, { type: 'drWeather' }>
  eq('a numbered room is kept', e?.room, '1234')
  eq('entities in the text are decoded', e?.text, "The sky's clear & blue.")
}
{
  resetParser()
  const e = parseLine('<drWeather room="0" status="unavailable"/>').find(x => x.type === 'drWeather') as Extract<
    GameEvent,
    { type: 'drWeather' }
  >
  eq('unavailable is reported without text', e?.status === 'unavailable' && e.text === '', true)
}
{
  resetParser()
  const bad = (raw: string): boolean => parseLine(raw).some(x => x.type === 'drWeather')
  eq('known with no text is dropped', bad('<drWeather room="0" status="known" text=""/>'), false)
  eq('an unknown status is dropped', bad('<drWeather room="0" status="maybe" text="Clear."/>'), false)
  eq('a garbled room is dropped', bad('<drWeather room="x1" status="known" text="Clear."/>'), false)
}

// ── INFO buffed attributes stay on one row ───────────────────────────────────
// DR wraps a buffed stat in <preset id="speech">; shapes taken from raw Lich .xml logs.
function textsOf(raw: string): string[] {
  resetParser()
  return parseLine(raw)
    .filter((e: GameEvent): e is Extract<GameEvent, { type: 'text' }> => e.type === 'text')
    .map(e => e.text)
}
eq(
  'right column buffed stays one row',
  textsOf('     Strength :  50   <preset id="speech">       Reflex :  80 +16</preset>').join('|'),
  'Strength : 50   Reflex : 80 +16',
)
eq(
  'left column buffed stays one row',
  textsOf('<preset id="speech">   Discipline : 136 +10</preset>          Wisdom : 136    ').join('|'),
  'Discipline : 136 +10   Wisdom : 136',
)
eq(
  'both columns buffed stay one row',
  textsOf('<preset id="speech">   Discipline : 136 +12</preset>   <preset id="speech">       Wisdom : 136 +23</preset>').join('|'),
  'Discipline : 136 +12   Wisdom : 136 +23',
)
eq(
  'unbuffed row untouched',
  textsOf('      Agility :  70            Charisma :  10    ').join('|'),
  'Agility :  70            Charisma :  10',
)

// ── Report ───────────────────────────────────────────────────────────────────
if (failures.length) {
  console.error(`\n✗ sge-parser: ${failures.length} failed, ${passed} passed`)
  for (const f of failures) console.error(`   ${f}`)
  process.exit(1)
}
console.log(`✓ sge-parser: ${passed} passed`)
