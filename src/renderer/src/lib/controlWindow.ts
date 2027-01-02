import { DEFAULT_APPEARANCE, type CharAppearance } from './charSettings'

// Mission control as a browser tab. It has no game session to read settings from, so
// the game leaves it the look to open with.

const LOOK_KEY = 'l4nt3rn-control-appearance'

export function readControlAppearance(): CharAppearance {
  try {
    return { ...DEFAULT_APPEARANCE, ...(JSON.parse(localStorage.getItem(LOOK_KEY) ?? '{}') as Partial<CharAppearance>) }
  } catch {
    return DEFAULT_APPEARANCE
  }
}

export function openControlTab(look: CharAppearance): void {
  try {
    localStorage.setItem(LOOK_KEY, JSON.stringify(look))
  } catch {
    /* it opens in the default look */
  }
  // noopener matters: a tab opened without it starts with a COPY of this one's
  // sessionStorage, conn id included, and going on to play there would take over
  // this tab's game session (see connId in src/web/config.ts).
  window.open('./?control=1', '_blank', 'noopener')
}

/** Installed to a home screen: there are no tabs, and leaving the page ends its socket. */
export const isInstalledApp = (): boolean =>
  window.matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true
