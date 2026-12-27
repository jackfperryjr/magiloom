import { vi } from 'vitest'
import { createStore, type Atom, type WritableAtom } from 'jotai'

// A real game store with nothing faked between the wire and the atoms: raw stream
// XML goes through the parser and the dispatcher exactly as it does in the app.
//
//   const g = await gameHarness()
//   g.type('exp')                         // what the player typed (echoCommandAtom)
//   g.feed('Circle: 30', PROMPT)          // raw lines off the socket
//   expect(g.main()).toEqual(['exp', 'Circle: 30'])
//
// Each call starts from FRESH modules: the dispatcher keeps its capture state in
// module-level variables, so reusing the modules would leak one test's half-read
// block into the next.

/** A prompt: the end of one server message, where captures commit. */
export const PROMPT = '<prompt time="1700000000">&gt;</prompt>'

export async function gameHarness() {
  vi.resetModules()
  const game = await import('../store/game')
  const parser = await import('../lib/sge-parser')
  parser.resetParser()
  const store = createStore()
  const get = <T>(a: Atom<T>): T => store.get(a)
  const run = <A extends unknown[]>(a: WritableAtom<unknown, A, unknown>, ...args: A) => store.set(a, ...args)
  return {
    game,
    store,
    get,
    run,
    /** Raw stream lines, each parsed and dispatched in order. */
    feed(...raw: string[]): void {
      for (const r of raw) for (const ev of parser.parseLine(r)) store.set(game.dispatchGameEventAtom, ev)
    },
    /** A command the player typed (echoed into the output, like the input box does). */
    type(command: string): void {
      store.set(game.echoCommandAtom, command)
    },
    /** The main output's text, without the blank separators between responses. */
    main(): string[] {
      return get(game.outputLinesAtom)
        .filter(l => !l.separator)
        .map(l => l.text)
    },
    /** The text of a side panel's lines. */
    texts(a: Atom<{ text: string }[]>): string[] {
      return get(a).map(l => l.text)
    },
  }
}
