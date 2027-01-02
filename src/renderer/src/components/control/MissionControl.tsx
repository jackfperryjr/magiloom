import { useEffect, useState } from 'react'
import { useIsMobile } from '../../hooks/useIsMobile'
import { useEscapeKey } from '../../hooks/useEscapeKey'
import { useMissionControl } from '../../hooks/useMissionControl'
import { attention, elapsed, eventFeed, modeSummary } from '../../lib/missionControl'
import { AccountSignInModal } from '../ui/AccountSignInModal'
import { IconExclamationTriangle } from '../ui/Icons'
import { CharCard, CharRow } from './CharCard'
import styles from './MissionControl.module.css'

/** Wall clock, for roundtimes and "for 4 min". */
function useNow(everyMs: number): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), everyMs)
    return () => window.clearInterval(t)
  }, [everyMs])
  return now
}

/**
 * Every live character on the signed-in account on one page: what each is doing,
 * where, how they are, and what needs the player. Read-only.
 *
 * Shown two ways. In a browser tab of its own (ControlApp, `?control=1`), and with
 * `onClose` as a full-screen layer over the game on a phone, where leaving the page
 * would drop the game's connection.
 */
export function MissionControl({ onClose }: { onClose?: () => void }) {
  const { state, pictures, reconnect } = useMissionControl()
  const now = useNow(1000) + state.skew // the server's clock, which every time here uses
  const isMobile = useIsMobile()
  const [signingIn, setSigningIn] = useState(false)
  const [updateReady, setUpdateReady] = useState(false)
  // Phone: which card is open. Undefined until the player picks one themselves, so
  // whoever needs them opens on their own; null is "all folded".
  const [picked, setPicked] = useState<string | null | undefined>(undefined)
  useEscapeKey(() => onClose?.(), !!onClose && !signingIn)
  useEffect(() => (onClose ? undefined : window.dr.updater.onReady(() => setUpdateReady(true))), [onClose])

  const { chars, link } = state
  const needy = chars.flatMap(c => {
    const e = attention(c, now)
    return e ? [{ c, e }] : []
  })
  const open = picked === undefined ? (needy[0]?.c.conn ?? chars[0]?.conn) : picked
  const events = eventFeed(state)

  const summary =
    link === 'signed-out'
      ? 'Sign in to see your characters'
      : link === 'connecting'
        ? 'Connecting…'
        : link === 'lost'
          ? 'Connection lost. Trying again…'
          : [
              `${chars.length} ${chars.length === 1 ? 'character' : 'characters'} online`,
              needy.length ? `${needy.length} ${needy.length === 1 ? 'needs' : 'need'} you` : modeSummary(chars),
            ]
              .filter(Boolean)
              .join(' · ')

  return (
    <div
      className={`${styles.page} ${onClose ? styles.overlay : ''}`}
      role={onClose ? 'dialog' : undefined}
      aria-modal={onClose ? true : undefined}
      aria-label="Mission control"
    >
      <div className={styles.inner}>
        <header className={styles.top}>
          <div>
            <h1 className={styles.title}>Mission control</h1>
            <div className={link === 'lost' ? styles.warnText : styles.muted} role="status">
              {summary}
            </div>
          </div>
          <div className={styles.topActions}>
            {updateReady && (
              <button className={styles.button} onClick={() => void window.dr.updater.install()}>
                Update ready: reload
              </button>
            )}
            {onClose ? (
              <button className={styles.button} onClick={onClose}>
                Back to game
              </button>
            ) : (
              <a className={styles.button} href="./">
                Open L4NT3RN
              </a>
            )}
          </div>
        </header>

        {link === 'signed-out' && (
          <div className={styles.empty}>
            <p>Mission control follows the characters on your L4NT3RN account.</p>
            <button className={`${styles.button} ${styles.primary}`} onClick={() => setSigningIn(true)}>
              Sign in
            </button>
          </div>
        )}

        {link === 'live' && chars.length === 0 && (
          <div className={styles.empty}>
            <p>None of your characters are online.</p>
            <p className={styles.muted}>
              Anyone you log in through the web client shows up here on their own. Characters played from the desktop app don&apos;t.
            </p>
          </div>
        )}

        {needy.map(({ c, e }) => (
          <div key={c.conn} className={`${styles.alert} ${styles[e.level]}`} role="alert">
            <IconExclamationTriangle size={18} />
            <div>
              <strong>{c.name}:</strong> {e.text} <span className={styles.muted}>{elapsed(now - e.at)} ago</span>
            </div>
          </div>
        ))}

        <div className={`${styles.cards} ${link === 'live' ? '' : styles.stale}`}>
          {chars.map(c =>
            !isMobile ? (
              <CharCard key={c.conn} c={c} picture={pictures[c.name]} now={now} />
            ) : c.conn === open ? (
              <CharCard key={c.conn} c={c} picture={pictures[c.name]} now={now} onCollapse={() => setPicked(null)} />
            ) : (
              <CharRow key={c.conn} c={c} picture={pictures[c.name]} now={now} onOpen={() => setPicked(c.conn)} />
            ),
          )}
        </div>

        {events.length > 0 && (
          <section className={styles.feed}>
            <h2 className={styles.feedTitle}>Across your characters</h2>
            {events.map(e => (
              <div key={e.key} className={styles.event}>
                <span className={styles.muted}>{elapsed(now - e.at)}</span>
                <span className={styles.eventWho}>{e.name}</span>
                <span className={e.level === 'info' ? undefined : styles.warnText}>{e.text}</span>
              </div>
            ))}
          </section>
        )}
      </div>
      {signingIn && (
        <AccountSignInModal
          onClose={() => setSigningIn(false)}
          onSignedIn={() => {
            setSigningIn(false)
            reconnect()
          }}
        />
      )}
    </div>
  )
}
