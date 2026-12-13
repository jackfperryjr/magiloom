/**
 * Action prompt detection tests.
 *
 *   1. Lines that ask for a specific reply are recognized, and the reply comes out
 *      ready to send (quoted phrases verbatim, capitalised commands lowercased,
 *      "say" phrases as a say command).
 *   2. The routine instruction-shaped lines real logs are full of — help hints,
 *      shop text, offers, login banners, speech — never open the modal.
 *   3. Repeats escalate, a reply that didn't satisfy the prompt is flagged, and an
 *      ignored line that starts speeding up is shown anyway.
 *
 * Run: npm run test:tools
 */

import {
  extractCommand, matchPrompt, promptKey, isEscalating, isSolicited, PromptTracker, type BlockLine,
} from './actionPrompt'

let passed = 0
const failures: string[] = []
function check(name: string, cond: boolean, detail = ''): void {
  if (cond) passed++
  else failures.push(name + (detail ? ` — ${detail}` : ''))
}
const eq = (name: string, got: unknown, want: unknown): void =>
  check(name, got === want, `got ${JSON.stringify(got)}, wanted ${JSON.stringify(want)}`)

// ── 1. Extraction ────────────────────────────────────────────────────────────
{
  eq('quoted phrase after type', extractCommand(`A voice asks you to type 'blue lantern' to continue.`), 'blue lantern')
  eq('double-quoted after enter', extractCommand(`Please enter "I am here" now.`), 'I am here')
  eq('quoted after say → say command', extractCommand(`Something wants you to say "apples" aloud.`), 'say apples')
  eq('caps after type', extractCommand(`To continue, type RESPOND now.`), 'respond')
  eq('multi-word caps after please', extractCommand(`Please TOUCH STONE to show you are listening.`), 'touch stone')
  check('a creature speaking a prompt still counts',
    matchPrompt(`A small sprite flutters before you and says, "Please type 'blue lantern' now!"`)?.command === 'blue lantern')
  check('"A voice" is narration, not a player',
    matchPrompt(`A voice whispers, "type RESPOND"`)?.command === 'respond')
  eq('caps after say', extractCommand(`You feel you should SAY HELLO.`), 'say hello')
  eq('no cue, no command', extractCommand(`The KING of the realm is here.`), null)
  eq('plain prose', extractCommand(`You are standing in a field.`), null)
  eq('a lone short word is not a command', extractCommand(`Then I left.`), null)
}

// ── 2. Routine lines (from a survey of real logs) never match ──────────────────
{
  const routine = [
    `Stow what?  Type 'STOW HELP' for details.`,
    `[Use INVENTORY HELP for more options.]`,
    `EXP HELP for more information`,
    `You are relaxed and your mind has entered a deep state of rest.  To wake up and start learning again, type: AWAKEN.`,
    `For more in-depth information on the MAIL system, please review MAIL INFO.`,
    `[Type SHOP [GOOD] or click an item to see some details about it.]`,
    `[To use this customization, PUT voucher ON {HOME}.]`,
    `To use the book cover, simply PUT it on the appropriate book.`,
    `You can PULL the stampbook to produce an adorable puppy stamp.`,
    `Catheroine offers you a glaes nose hoop.  Enter ACCEPT to accept the offer or DECLINE to decline it.  The offer will expire in 30 seconds.`,
    `You offer your cookie tin to Penello, who has 30 seconds to accept the offer.  Type CANCEL to prematurely cancel the offer.`,
    `[Catheroine is summoning the janitor to this room.  It will arrive shortly.  To stop the janitor type DUMP REJECT now.]`,
    `To learn from her, you must LISTEN TO Gnarta.`,
    `          your character from the game!  Type QUIT or EXIT!`,
    `*** Please check NEWS NEXT for unread NEWS items. ***`,
    `[You can type BOOST HELP for additional information.]`,
    `If you'd like to pick up one of your parcels, you can MAIL COLLECT it now.`,
    `Kvofe's fingers lands a good strike that shoves the fingers clean through the mouth and out the back of the head (Say 'ah'!).`,
    `You are currently set to display full cast messaging.  (Use SPELL BRIEFMSG ON to change this.)`,
    `[If you're sure you want to use the translocation orb, RAISE it again.]`,
    `Type RPA to get more information on the PIRP system.`,
    `     PUSH: let the skirt down to full length`,
    `Mahtra says, "Type HELLO if you can hear me."`,
    `You whisper to Penello, "type 'hey' when back"`,
    `[combat-trainer]>DUMP JUNK`,
    `You overhear a few people speaking as they pass by.  One adventurer says, "Didn't you hear?  Say "Hi" to Penrhyn."`,
    `To set flags, type 'set' then the name of the flag.`,
    `DRC: Pausing ["sanowret-crystal"] to run almanac`,
  ]
  const t = new PromptTracker()
  for (const line of routine) {
    const ev = t.observe(line, 1000)
    check(`routine line stays quiet: ${line.slice(0, 50)}`, ev === null, JSON.stringify(ev))
  }
}

// ── 3. Tracker: open, repeat, escalate, still-repeating, ignore override ────────
{
  const prompt = `To continue, type RESPOND now.`
  const t = new PromptTracker()
  const e1 = t.observe(prompt, 0)
  check('first sighting opens', !!e1 && e1.level === 1 && e1.seen === 1 && e1.command === 'respond')
  const e2 = t.observe(prompt, 60_000)
  check('second sighting is level 2', !!e2 && e2.level === 2 && e2.seen === 2 && e2.firstAt === 0)
  const e3 = t.observe(prompt, 90_000)
  check('third sighting is level 3', !!e3 && e3.level === 3)

  t.markSent(promptKey(prompt), 100_000)
  const e4 = t.observe(prompt, 110_000)
  check('a repeat soon after sending is flagged', !!e4 && e4.stillRepeating)
  const e5 = t.observe(prompt, 200_000)
  check('…but not once the watch window has passed', !!e5 && !e5.stillRepeating)

  // Numbers and spacing don't make a different prompt.
  eq('key ignores numbers', promptKey('Type GO in 30 seconds'), promptKey('Type  GO in 12 seconds'))

  // Player ignore list: quiet until it genuinely speeds up, and never for a response.
  const key = promptKey(prompt)
  const ig = new PromptTracker(new Set([key]))
  check('ignored: first sighting quiet', ig.observe(prompt, 0) === null)
  check('ignored: second sighting quiet', ig.observe(prompt, 60_000) === null)
  check('ignored: third sighting quiet', ig.observe(prompt, 100_000) === null)
  const o = ig.observe(prompt, 125_000)   // gaps 60s → 40s → 25s
  check('ignored but clearly speeding up → shown anyway', !!o && o.overrode)

  // The bug Jack hit: a script loop repeats on a steady beat. Ignored stays ignored.
  const loop = new PromptTracker(new Set([key]))
  let loud = 0
  for (let t = 0; t < 20; t++) if (loop.observe(prompt, t * 30_000 + (t % 3) * 900)) loud++
  check('ignored line on a steady (jittery) beat never resurfaces', loud === 0)

  const resp = new PromptTracker(new Set([key]))
  let shown = 0
  for (const t of [0, 60_000, 100_000, 125_000, 140_000]) if (resp.observe(prompt, t, false, true)) shown++
  check('an ignored response to a command never resurfaces, even speeding up', shown === 0)

  // A response to a command (not ignored) waits for escalation.
  const sol = new PromptTracker()
  check('a response is quiet on first sighting', sol.observe(prompt, 0, false, true) === null)
  sol.observe(prompt, 60_000, false, true); sol.observe(prompt, 100_000, false, true)
  check('…and shows once it clearly speeds up', !!sol.observe(prompt, 125_000, false, true))

  // Quiet window (login): only escalating prompts surface.
  const q = new PromptTracker()
  check('quiet window hides a first sighting', q.observe(prompt, 0, true) === null)

  check('isEscalating needs four sightings', !isEscalating([0, 10, 15]))
  check('isEscalating: shrinking gaps', isEscalating([0, 60, 100, 125]))
  check('isEscalating: steady does not count', !isEscalating([0, 10, 20, 30]))
  check('isEscalating: a small shrink is jitter', !isEscalating([0, 100, 195, 285]))
  {
    // Two copies of a line in one burst are one sighting, so a burst can't fake
    // "faster every time" with zero gaps.
    const t = new PromptTracker()
    const line = 'A voice whispers, "Please type RESPOND now."'
    const first = t.observe(line, 100_000)
    const dup   = t.observe(line, 100_000)
    const dup2  = t.observe(line, 100_400)
    check('a copy in the same burst is not a new sighting', first?.seen === 1 && dup === null && dup2 === null)
    const next = t.observe(line, 105_000)
    check('a sighting a few seconds later counts', next?.seen === 2)
    const burst = new PromptTracker(new Set([promptKey(line)]))
    let shown = 0
    for (let i = 0; i < 8; i++) if (burst.observe(line, 200_000)) shown++
    check('an ignored line repeated in one burst stays ignored', shown === 0)
    check('escalation is reported on the event', t.observe(line, 106_100)?.escalating === false)
  }
  check('isEscalating: slowing does not', !isEscalating([0, 10, 40, 100]))

  // isSolicited: does the line's block (since the last separator) hold a command echo?
  const v = (l: BlockLine): BlockLine => l
  const block = (...ls: BlockLine[]): BlockLine[] => ls
  const typed = block({ text: 'x', separator: true }, { text: 'look', preset: 'echo' }, { text: 'A room.' }, { text: 'type GO now' })
  check('after a typed command → solicited', isSolicited(typed, 3, v))
  const scripted = block({ text: '', separator: true }, { text: '[combat-trainer]>DUMP JUNK' }, { text: 'type GO now' })
  check('after a script command → solicited', isSolicited(scripted, 2, v))
  const native = block({ text: '', separator: true }, { text: '.hunt', preset: 'echo-script' }, { text: 'type GO now' })
  check('after a native script echo → solicited', isSolicited(native, 2, v))
  const alone = block({ text: 'look', preset: 'echo' }, { text: 'A room.' }, { text: '', separator: true }, { text: 'type GO now' })
  check('its own block, after the prompt → unsolicited', !isSolicited(alone, 3, v))
  check('first line of the buffer → unsolicited', !isSolicited(block({ text: 'type GO now' }), 0, v))

  // Real captures (2026-12-13): script responses that kept reopening after "Not a prompt".
  // Both are seed-ignored hints; the old rule let a steady script beat override that.
  const captures: { lines: BlockLine[]; at: number[] }[] = [
    { lines: [{ text: '', separator: true }, { text: '[custom/hunting-buddy2]>stow feet' },
              { text: "Stow what?  Type 'STOW HELP' for details." }], at: [0, 40_000, 80_000, 120_000, 160_000] },
    { lines: [{ text: '', separator: true }, { text: '[custom/pick2]>appraise my lockpick ring quick' },
              { text: 'Appraise what?  Type APPRAISE HELP for more information.' }], at: [0, 30_000, 60_000] },
    // The same stow response with room traffic landing between echo and reply.
    { lines: [{ text: '', separator: true }, { text: '[custom/hunting-buddy2]>stow feet' },
              { text: 'Qincyne climbed up a steep cliff.' }, { text: 'Qincyne runs northwest.' },
              { text: "Stow what?  Type 'STOW HELP' for details." }], at: [0, 50_000, 90_000, 115_000, 130_000] },
  ]
  for (const [n, c] of captures.entries()) {
    const idx = c.lines.length - 1
    check(`capture ${n + 1}: seen as a response`, isSolicited(c.lines, idx, v))
    const t = new PromptTracker()
    const surfaced = c.at.filter(at => t.observe(c.lines[idx].text, at, false, isSolicited(c.lines, idx, v))).length
    check(`capture ${n + 1}: never surfaces, even speeding up`, surfaced === 0)
  }

  check('matchPrompt skips overlong lines', matchPrompt('type GO ' + 'x'.repeat(500)) === null)
}

// ── Report ───────────────────────────────────────────────────────────────────
if (failures.length) {
  console.error(`\n✗ actionPrompt: ${failures.length} failed, ${passed} passed`)
  for (const f of failures) console.error(`   ${f}`)
  process.exit(1)
}
console.log(`✓ actionPrompt: ${passed} passed`)
