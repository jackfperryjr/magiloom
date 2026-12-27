/**
 * Action prompt detection tests.
 *
 *   1. Lines that ask for a specific reply are recognized, and the reply comes out
 *      ready to send (quoted phrases verbatim, capitalised commands lowercased,
 *      "say" phrases as a say command).
 *   2. The routine instruction-shaped lines real logs are full of — help hints,
 *      shop text, offers, login banners, speech — never open the modal.
 *   3. Repeats escalate, a reply that didn't satisfy the prompt is flagged, and a
 *      line marked Not a prompt never comes back, however fast it repeats.
 *
 * Run: npm run test:tools
 */

import { extractCommand, matchPrompt, promptKey, isEscalating, isSolicited, PromptTracker, type BlockLine } from './actionPrompt'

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
  check(
    'a creature speaking a prompt still counts',
    matchPrompt(`A small sprite flutters before you and says, "Please type 'blue lantern' now!"`)?.command === 'blue lantern',
  )
  check('"A voice" is narration, not a player', matchPrompt(`A voice whispers, "type RESPOND"`)?.command === 'respond')
  eq('caps after say', extractCommand(`You feel you should SAY HELLO.`), 'say hello')
  eq('no cue, no command', extractCommand(`The KING of the realm is here.`), null)
  eq('plain prose', extractCommand(`You are standing in a field.`), null)
  eq('a lone short word is not a command', extractCommand(`Then I left.`), null)
}

// ── 1b. Nudges in plain prose ────────────────────────────────────────────────
{
  const bee = `A silly little bee is flying around your head.`
  eq('suggested action, "it" is what the line is about', extractCommand(`${bee} Maybe you should swat it.`), 'swat bee')
  eq(
    'say … to it → say … <thing>',
    extractCommand(`A silly little bee is buzzing near your hand. Maybe you should say hi to it.`),
    'say hi bee',
  )
  eq('"it" taken from the line before', extractCommand(`Maybe you should swat it.`, bee), 'swat bee')
  eq('"it" left alone when nothing says what it is', extractCommand(`Maybe you should swat it.`), 'swat it')
  eq('capitalised verb, lower-case object', extractCommand(`${bee} Maybe you should SWAT it.`), 'swat bee')
  eq('verb + at → verb + thing', extractCommand(`A tiny moth flutters near your face.  Perhaps you should wave at it.`), 'wave moth')
  eq(
    'the action stops where the sentence turns',
    extractCommand(`A glowing wisp drifts in front of you.  You might want to touch it before it fades.`),
    'touch wisp',
  )
  eq('why not …?', extractCommand(`A small frog hops onto your foot.  Why not pet it?`), 'pet frog')
  eq(
    'adverb between you and should',
    extractCommand(`A ghostly kitten rubs against your leg. You really should pick it up.`),
    'pick kitten up',
  )
  eq('the thing named outright loses its article', extractCommand(`Maybe you should swat the bee.`), 'swat bee')
  eq('your → my', extractCommand(`Something itches.  Perhaps you should scratch your nose.`), 'scratch my nose')
  check(
    'a tracker remembers the line before',
    (() => {
      const t = new PromptTracker()
      t.observe(bee, 0)
      return t.observe(`Maybe you should swat it.`, 5000)?.command === 'swat bee'
    })(),
  )

  // Real lines from the log survey that are states, musings, speech or ordinary text.
  const notNudges = [
    `Gazing into it, you see that part of the wall has collapsed, and you should be able to climb down the rockslide there.`,
    `Perhaps you should be holding that first.`,
    `You aren't learning very much right now.  Maybe you should consider a few more skills so the drain is more effective?`,
    `You should wait at least 5 roisaen for the heat to die down.`,
    `You aren't sure whether you should laugh or not as the journeyman seems to fall asleep standing up.`,
    `Taking stock of its defensive abilities, you are certain that the moth is something you could wipe the floor with.`,
    `You need to open the guidebook to read it.`,
    `A golden-haired woman peruses the wares before a young lad grabs her by the hand while insisting, "You must come see, Mum!"`,
    `Pausing from his work, the Elven gardener says, "You should make a point of visiting the herbalist in town."`,
    `Have something breakable you need to gently set down?  LOWER is the answer!`,
  ]
  for (const l of notNudges) eq(`not a nudge: ${l.slice(0, 50)}`, extractCommand(l), null)
}

// ── 1c. Requests, speech aimed at the character, staff messages ─────────────
{
  const cmd = (t: string, self = 'Refia') => matchPrompt(t, '', self)?.command ?? null
  eq('tells you to X', cmd(`A fluffy white rabbit looks at you and tells you to JUMP.`), 'jump')
  eq('seems to want you to X', cmd(`A fluffy white rabbit thumps its foot at you.  It seems to want you to jump.`), 'jump')
  eq('beckoning you to X', cmd(`A grinning leprechaun dances a jig around you, beckoning you to join in.`), 'join in')
  eq("a creature's order to you", cmd(`A fluffy white rabbit hops up to you and says, "Jump!"`), 'jump')
  eq('order by name, "for me" dropped', cmd(`A rabbit tells you, "Refia, jump for me!"`), 'jump')
  eq('"me" is the speaker', cmd(`A leprechaun dances in front of you.  "Wave to me, Refia!" he cries.`), 'wave leprechaun')
  eq('advice inside speech aimed at you', cmd(`A small sprite flits near you and says, "You should nod if you can hear me."`), 'nod')
  eq('a question by name opens with an empty reply', cmd(`A small rabbit hops up to you and asks, "Are you there, Refia?"`), '')
  eq("…and without the name, it isn't aimed at anyone", cmd(`A small rabbit hops about and asks, "Are you there?"`), null)
  eq('a player speaking to you is left out', cmd(`Bob smiles at you and says, "Jump, Refia!"`), null)
  eq('a player named after the quote is left out', cmd(`"Congratulations Refia!"  Saishla exclaims, "You are ready to train."`), null)
  eq('a question is not an order', cmd(`A burly Gor'Tog taps you on the shoulder and says, "Bob Smith, roight?"`), '')
  eq(
    'a spell chant, then combat "at you", is not speech to you',
    cmd(
      `An emerald claw troll harshly chants, "Marlu Iyxatis kort.  Thro dyar K'mur."  A blue-tinged shadow envelops its left hand briefly before the troll howls savagely and rips the limb from its arm.  Icy shards fall as the troll hurls the severed, frozen appendage at you!`,
    ),
    null,
  )
  eq('"at you" in a later sentence doesn\'t aim earlier speech', cmd(`A goblin shouts, "Charge!"  It swings a club at you.`), null)
  eq('a greeting is not an order', cmd(`The wandering minstrel winks at you, "Now that is music for the eyes!"`), '')

  const send = matchPrompt(`[SEND] Refia, are you there?  Please respond.`, '', 'Refia')
  check('a SEND is urgent', send?.urgent === true && send.command === '')
  check('SEND[Name] form too', matchPrompt(`SEND[Kodius] Hello, are you with us?`)?.urgent === true)
  eq('"send" in ordinary text is not', matchPrompt(`You send a ripple through the water.`), null)

  // A SEND gets through everything that holds other lines back.
  const t = new PromptTracker(new Set([promptKey(`[SEND] Are you there?`)]))
  const ev = t.observe(`[SEND] Are you there?`, 0, true, true)
  check('SEND: shown despite Not a prompt, login window and a recent command', ev?.urgent === true && ev.level === 3)
  const r = new PromptTracker()
  r.setSelf('Refia')
  check("the tracker uses the character's name", r.observe(`A rabbit tells you, "Refia, jump for me!"`, 0)?.command === 'jump')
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

  // Player's Not a prompt list: final. Never shown, however often or fast it repeats.
  const key = promptKey(prompt)
  const ig = new PromptTracker(new Set([key]))
  let igShown = 0
  for (const t of [0, 60_000, 100_000, 125_000, 135_000, 140_000, 142_000, 143_000]) if (ig.observe(prompt, t)) igShown++
  check('marked Not a prompt: never shown, even clearly speeding up', igShown === 0)
  let flood = 0
  for (let i = 0; i < 200; i++) if (ig.observe(prompt, 200_000 + i * 1500)) flood++
  check('marked Not a prompt: never shown, even repeated hundreds of times', flood === 0)

  // The bug Jack hit: a script loop repeats on a steady beat. Ignored stays ignored.
  const loop = new PromptTracker(new Set([key]))
  let loud = 0
  for (let t = 0; t < 20; t++) if (loop.observe(prompt, t * 30_000 + (t % 3) * 900)) loud++
  check('ignored line on a steady (jittery) beat never resurfaces', loud === 0)

  const resp = new PromptTracker(new Set([key]))
  let shown = 0
  for (const t of [0, 60_000, 100_000, 125_000, 140_000]) if (resp.observe(prompt, t, false, true)) shown++
  check('an ignored response to a command never resurfaces, even speeding up', shown === 0)

  // Built-in families never surface, even unsolicited and speeding up: a script
  // retrying STOW whose echo lands in an earlier block looks exactly like that.
  const stow = `Stow what?  Type 'STOW HELP' for details.`
  const st = new PromptTracker()
  let stowShown = 0
  for (const t of [0, 60_000, 100_000, 125_000, 140_000, 150_000]) if (st.observe(stow, t)) stowShown++
  check('a built-in family never surfaces, even unsolicited and speeding up', stowShown === 0)

  // A response to a command (not ignored) waits for escalation.
  const sol = new PromptTracker()
  check('a response is quiet on first sighting', sol.observe(prompt, 0, false, true) === null)
  sol.observe(prompt, 60_000, false, true)
  sol.observe(prompt, 100_000, false, true)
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
    const dup = t.observe(line, 100_000)
    const dup2 = t.observe(line, 100_400)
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
    {
      lines: [
        { text: '', separator: true },
        { text: '[custom/hunting-buddy2]>stow feet' },
        { text: "Stow what?  Type 'STOW HELP' for details." },
      ],
      at: [0, 40_000, 80_000, 120_000, 160_000],
    },
    {
      lines: [
        { text: '', separator: true },
        { text: '[custom/pick2]>appraise my lockpick ring quick' },
        { text: 'Appraise what?  Type APPRAISE HELP for more information.' },
      ],
      at: [0, 30_000, 60_000],
    },
    // The same stow response with room traffic landing between echo and reply.
    {
      lines: [
        { text: '', separator: true },
        { text: '[custom/hunting-buddy2]>stow feet' },
        { text: 'Qincyne climbed up a steep cliff.' },
        { text: 'Qincyne runs northwest.' },
        { text: "Stow what?  Type 'STOW HELP' for details." },
      ],
      at: [0, 50_000, 90_000, 115_000, 130_000],
    },
  ]
  for (const [n, c] of captures.entries()) {
    const idx = c.lines.length - 1
    check(`capture ${n + 1}: seen as a response`, isSolicited(c.lines, idx, v))
    const t = new PromptTracker()
    const surfaced = c.at.filter(at => t.observe(c.lines[idx]!.text, at, false, isSolicited(c.lines, idx, v))).length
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
