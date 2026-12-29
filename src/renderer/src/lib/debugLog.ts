/**
 * The Settings → General "Debug logging" switch, as a module-level flag.
 *
 * Diagnostic chatter (each automapper decision, for one) goes to the developer
 * console only while this is on. It's off by default: those lines help track a
 * problem down and are just noise the rest of the time. Real problems (console.warn
 * and console.error) are always logged, whatever this says.
 *
 * It's a plain variable, not an atom, because the callers are effects and helpers
 * that read it at the moment they log, not components that re-render when it changes.
 * GameLayout seeds it from settings on mount; SettingsModal sets it on save.
 */
let enabled = false

export function setDebugLogging(on: boolean): void {
  enabled = on
}

export function debugLogging(): boolean {
  return enabled
}
