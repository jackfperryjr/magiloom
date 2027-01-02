import * as account from './auth'
import { openControl } from './control'
import { webUpdater } from './updater'

/** `window.dr` for the standalone mission control page: the account and the control
 *  feed, and deliberately no game transport, so opening the page starts no session. */
export function installControlDr(): void {
  const dr = {
    app: { platform: 'web' },
    updater: webUpdater,
    control: { open: openControl },
    account: {
      isSignedIn: () => account.isSignedIn(),
      inviteOnly: () => account.signupInviteOnly(),
      requestInvite: (email: string, note: string) => account.requestInvite(email, note),
      current: () => account.currentAccount(),
      signUp: (email: string, password: string) => account.register(email, password),
      signIn: (email: string, password: string) => account.login(email, password),
      signOut: () => account.logout(),
    },
  }
  ;(window as unknown as { dr: typeof dr }).dr = dr
}
