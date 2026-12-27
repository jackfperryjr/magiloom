import { describe, expect, it } from 'vitest'
import { gameHarness, PROMPT } from './gameHarness'

// The game-event dispatcher end to end: raw stream XML in, panels and the main
// output out. What these pin down is mostly WHERE a line ends up (main, a side
// panel, nowhere) and that each silent capture hides exactly its own reply.

describe('routing', () => {
  it('plain game text lands in main, and a prompt spaces responses apart', async () => {
    const g = await gameHarness()
    g.feed('The street is quiet.', PROMPT, 'A breeze picks up.', PROMPT)
    expect(g.main()).toEqual(['The street is quiet.', 'A breeze picks up.'])
    expect(g.get(g.game.outputLinesAtom).filter(l => l.separator)).toHaveLength(2)
    expect(g.get(g.game.promptCountAtom)).toBe(2)
  })

  it('combat stays in the Combat panel', async () => {
    const g = await gameHarness()
    g.feed("<pushStream id='combat'/>You swing a sword at a goblin.<popStream/>", PROMPT)
    expect(g.texts(g.game.combatLinesAtom)).toEqual(['You swing a sword at a goblin.'])
    expect(g.main()).toEqual([])
  })

  it('death broadcasts go to Deaths and logons to Connections, not main', async () => {
    const g = await gameHarness()
    g.feed('* Refia was just struck down at the Crossing!', '* Melete joins the adventure.', PROMPT)
    expect(g.texts(g.game.deathsAtom)).toEqual(['* Refia was just struck down at the Crossing!'])
    expect(g.get(g.game.logonLinesAtom).map(e => [e.text, e.kind])).toEqual([['Melete joins the adventure.', 'on']])
    expect(g.main()).toEqual([])
  })

  it('quoted speech goes to Conversation; a speech-stream line without a quote stays in main', async () => {
    const g = await gameHarness()
    g.feed(`<pushStream id='talk'/>Melete says, "Hello there."<popStream/>`, PROMPT)
    expect(g.texts(g.game.convLinesAtom)).toEqual(['Melete says, "Hello there."'])
    expect(g.get(g.game.convLinesAtom)[0]?.speaker).toBe('Melete')
    expect(g.main()).toEqual([])
  })

  it('a hand update fills the hands and an "Empty" hand reads as empty', async () => {
    const g = await gameHarness()
    g.feed("<left exist='1'>broadsword</left><right>Empty</right>")
    expect(g.get(g.game.handsAtom)).toEqual({ left: 'broadsword', right: '' })
  })
})

describe('gags and subs', () => {
  it('a gag drops the line everywhere; a sub rewrites it before routing', async () => {
    const g = await gameHarness()
    g.game.setGagSubRules([
      { pattern: 'buzzing fly', isRegex: false, action: 'gag', enabled: true },
      { pattern: 'goblin', isRegex: false, action: 'sub', replace: 'GOBLIN', enabled: true },
    ])
    g.feed('A buzzing fly circles your head.', 'A goblin snarls.', PROMPT)
    expect(g.main()).toEqual(['A GOBLIN snarls.'])
  })

  it('a silent capture sees its lines before gags do', async () => {
    const g = await gameHarness()
    g.game.setGagSubRules([{ pattern: 'accept', isRegex: false, action: 'gag', enabled: true }])
    g.game.beginVerbCapture()
    g.feed('accept (info)', PROMPT)
    expect(g.get(g.game.verbRawAtom)).toEqual(['accept (info)'])
  })
})

describe('silent captures', () => {
  it('the poller’s EXP report is hidden but still fills the panel; a typed one shows', async () => {
    const g = await gameHarness()
    // Reports arrive as one monospaced block; that's how the reply is told apart.
    const REPORT = ['<output class="mono"/>', 'Circle: 30', '     Athletics:    120 45% thoughtful   (12/34)', '<output class=""/>', PROMPT]
    g.run(g.game.beginSilentExpAtom)
    g.feed(...REPORT)
    expect(g.main()).toEqual([])
    expect(g.get(g.game.expAtom).circle).toBe(30)
    expect(g.get(g.game.expAtom).skills.map(s => s.name)).toEqual(['Athletics'])

    g.type('exp')
    g.feed(...REPORT)
    expect(g.main()).toEqual(['exp', 'Circle: 30', '     Athletics:    120 45% thoughtful   (12/34)'])
  })

  it('a silent INFO hides its mono block and reads the wealth in it', async () => {
    const g = await gameHarness()
    g.run(g.game.beginSilentInfoAtom)
    g.feed(
      '<output class="mono"/>',
      'Name: Penello Highwind   Race: Human   Guild: Ranger',
      'Wealth:',
      '  5 gold and 2 copper Kronars (5002 copper Kronars).',
      '<output class=""/>',
      PROMPT,
      'The street is quiet.',
    )
    expect(g.main()).toEqual(['The street is quiet.'])
    expect(g.get(g.game.wealthAtom)?.currencies.Kronars?.copper).toBe(5002)
  })

  it('a silent ;list hides the reply; a typed one shows it; both refresh the Scripts panel', async () => {
    const g = await gameHarness()
    g.run(g.game.beginLichListAtom, true)
    g.feed('--- Lich: afk2, almanac', PROMPT)
    expect(g.main()).toEqual([])
    expect(g.get(g.game.lichScriptsAtom).map(s => s.name)).toEqual(['afk2', 'almanac'])

    g.type(';list')
    g.feed('--- Lich: afk2', PROMPT)
    expect(g.main()).toEqual([';list', '--- Lich: afk2'])
    expect(g.get(g.game.lichScriptsAtom).map(s => s.name)).toEqual(['afk2'])
  })

  it('a ;list reply nobody here asked for is read but never shown', async () => {
    const g = await gameHarness()
    g.feed('--- Lich: hunting-buddy2', PROMPT)
    expect(g.main()).toEqual([])
    expect(g.get(g.game.lichScriptsAtom).map(s => s.name)).toEqual(['hunting-buddy2'])
  })

  it('a silent sky poll hides the weather reply but still sets the weather', async () => {
    const g = await gameHarness()
    g.run(g.game.beginSilentSkySeedAtom, 1)
    g.feed('You glance up at the sky.', 'A light rain patters silently down from dark skies above.', PROMPT, 'The street is quiet.')
    expect(g.main()).toEqual(['The street is quiet.'])
    expect(g.get(g.game.weatherAtom).kind).toBe('rain')
  })

  it('a VERB LIST sweep is captured and committed at the prompt', async () => {
    const g = await gameHarness()
    g.game.beginVerbCapture()
    g.feed('verb list a', 'accept (info)', 'advance', 'You also see a dog.', PROMPT)
    expect(g.main()).toEqual(['You also see a dog.'])
    expect(g.get(g.game.verbsAtom)).toEqual(['accept', 'advance'])
    expect(g.get(g.game.verbsWithInfoAtom)).toEqual({ accept: true })
  })

  it('a VERB INFO fetch is captured under the verb the reply names', async () => {
    const g = await gameHarness()
    g.game.beginVerbInfoCapture('LOOK')
    g.feed(PROMPT) // an unrelated prompt before the reply must not commit an empty entry
    g.feed('verb info look', 'Verb information for verb "look":', 'Syntax:', 'LOOK [target]', '  Looks at something.', PROMPT)
    expect(g.main()).toEqual([])
    expect(g.get(g.game.verbInfoAtom)).toEqual({ look: [{ syntax: 'LOOK [target]', desc: 'Looks at something.' }] })
  })

  it('a silent PROFILE fetch fills the menu summary and hides the block', async () => {
    const g = await gameHarness()
    g.run(g.game.beginProfileCaptureAtom, 'Penello')
    g.feed('profile penello', '<output class="mono"/>', '      Name: Penello Highwind', 'PvP Stance: Closed', '<output class=""/>')
    g.run(g.game.endProfileCaptureAtom)
    expect(g.main()).toEqual([])
    expect(g.get(g.game.profilesAtom)).toEqual({ penello: { name: 'Penello Highwind', pvp: 'Closed' } })
  })
})

describe('cards and panels read off main', () => {
  it('a typed PROFILE renders as one card', async () => {
    const g = await gameHarness()
    g.feed('      Name: Penello Highwind', '      Race: Human        Spouse: Uninterested', PROMPT)
    const lines = g.get(g.game.outputLinesAtom).filter(l => !l.separator)
    expect(lines).toHaveLength(1)
    expect(lines[0]?.look).toEqual({
      name: 'Penello',
      lines: ['Name: Penello Highwind', 'Race: Human', 'Spouse: Uninterested'],
      profile: true,
    })
  })

  it('a LOOK at a player becomes one portrait card at the prompt', async () => {
    const g = await gameHarness()
    g.type('look refia')
    g.feed('You see Refia Stormwind, a Human.', 'Refia has short brown hair.', PROMPT)
    const card = g.get(g.game.outputLinesAtom).find(l => l.look)
    expect(card?.look).toEqual({ name: 'Refia', lines: ['You see Refia Stormwind, a Human.', 'Refia has short brown hair.'], self: false })
    expect(g.main()).toEqual(['look refia', 'You see Refia Stormwind, a Human.\nRefia has short brown hair.'])
  })

  it('the active-spell list goes to the Spells panel only, committed at the prompt', async () => {
    const g = await gameHarness()
    g.feed('Shadows  (5 roisaen)', 'Shadows  (4 roisaen)', 'Ease Burden  (Fading)')
    expect(g.get(g.game.activeSpellsAtom)).toEqual([])
    g.feed(PROMPT)
    expect(g.get(g.game.activeSpellsAtom).map(s => [s.name, s.kind, s.roisaen])).toEqual([
      ['Shadows', 'timed', 4],
      ['Ease Burden', 'fading', 0],
    ])
    expect(g.main()).toEqual([])
  })

  it('a TOUCH reply is read into the patient and still shows', async () => {
    const g = await gameHarness()
    g.run(g.game.beginTouchCaptureAtom, 'Melete')
    g.feed(PROMPT) // a prompt before the reply doesn't close the capture
    g.feed('You see a deep gash on her right arm.', PROMPT)
    expect(g.get(g.game.patientBodyAtom)?.injuries.rightArm?.wound).toBe(2)
    expect(g.main()).toEqual(['You see a deep gash on her right arm.'])
  })
})

describe('vitals', () => {
  it('the first health reading is a baseline, not a hit', async () => {
    const g = await gameHarness()
    g.feed("<progressBar id='health' value='60' text='health 60%' />")
    expect(g.get(g.game.vitalsSeenAtom)).toBe(true)
    expect(g.get(g.game.combatHeatRawAtom).level).toBe(0)
    g.feed("<progressBar id='health' value='40' text='health 40%' />")
    expect(g.get(g.game.combatHeatRawAtom).level).toBeGreaterThan(0)
  })
})

describe('session reset', () => {
  it('drops a capture in flight, so the next character’s text shows', async () => {
    const g = await gameHarness()
    g.game.beginVerbCapture()
    g.run(g.game.beginSilentSkySeedAtom, 1)
    g.run(g.game.resetSessionAtom)
    g.feed('advance', 'You glance up at the sky.', PROMPT)
    expect(g.main()).toEqual(['advance', 'You glance up at the sky.'])
    expect(g.get(g.game.verbRawAtom)).toEqual([])
  })

  it('makes the next health reading a baseline again', async () => {
    const g = await gameHarness()
    g.feed("<progressBar id='health' value='90' text='health 90%' />")
    g.run(g.game.resetSessionAtom)
    g.feed("<progressBar id='health' value='50' text='health 50%' />")
    expect(g.get(g.game.combatHeatRawAtom).level).toBe(0)
  })
})
