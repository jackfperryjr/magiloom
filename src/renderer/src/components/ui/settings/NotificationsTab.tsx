import { useEffect, useState, type Dispatch, type SetStateAction } from 'react'
import type { NotifSettings, NotifRule, PushSettings } from '../Notifications'
import { alertMatches } from '../../../lib/rules'
import { RuleTester, RegexWarning, NoMatch } from '../RuleTester'
import { SettingRow, Toggle } from './Field'
import { useFlash } from '../../../hooks/useFlash'
import styles from './NotificationsTab.module.css'
import { loadCaptures, clearCaptures } from '../../../lib/promptCaptures'

// Settings → Notifications: alerts, TTS, push, and user-defined custom alert rules.
export function NotificationsTab({
  notif,
  setNotif,
  push,
  setPush,
  notifRules,
  setNotifRules,
  watchName,
  setWatchName,
  patchRule,
  addWatchName,
  actionPrompts,
  setActionPrompts,
}: {
  notif: NotifSettings
  setNotif: Dispatch<SetStateAction<NotifSettings>>
  push: PushSettings
  setPush: Dispatch<SetStateAction<PushSettings>>
  notifRules: NotifRule[]
  setNotifRules: Dispatch<SetStateAction<NotifRule[]>>
  watchName: string
  setWatchName: Dispatch<SetStateAction<string>>
  patchRule: (id: string, p: Partial<NotifRule>) => void
  addWatchName: () => void
  actionPrompts: { enabled: boolean; discord?: boolean }
  setActionPrompts: Dispatch<SetStateAction<{ enabled: boolean; discord?: boolean }>>
}) {
  return (
    <>
      <div className="settings-section">
        <div className="settings-section-label">Alerts</div>
        <SettingRow label="Play sound">
          <Toggle checked={notif.sound} onChange={v => setNotif(n => ({ ...n, sound: v }))} label="Play sound" />
        </SettingRow>
        <SettingRow label="Desktop popups" hint="Only appear when the window isn't focused. Do Not Disturb silences sound and popups.">
          <Toggle checked={notif.desktop} onChange={v => setNotif(n => ({ ...n, desktop: v }))} label="Desktop popups" />
        </SettingRow>
      </div>

      <div className="settings-section">
        <div className="settings-section-label">Notify me about</div>
        <SettingRow label="Mentions">
          <Toggle checked={notif.mention} onChange={v => setNotif(n => ({ ...n, mention: v }))} label="Mentions" />
        </SettingRow>
        <SettingRow label="Whispers">
          <Toggle checked={notif.whisper} onChange={v => setNotif(n => ({ ...n, whisper: v }))} label="Whispers" />
        </SettingRow>
        <SettingRow label="Chat">
          <Toggle checked={notif.message} onChange={v => setNotif(n => ({ ...n, message: v }))} label="Chat" />
        </SettingRow>
        <SettingRow label="Disconnects">
          <Toggle checked={notif.disconnect} onChange={v => setNotif(n => ({ ...n, disconnect: v }))} label="Disconnects" />
        </SettingRow>
      </div>

      <ActionPromptSection actionPrompts={actionPrompts} setActionPrompts={setActionPrompts} />

      <div className="settings-section">
        <div className="settings-section-label">Speak aloud (text-to-speech)</div>
        <SettingRow label="Speak mentions" hint="Reads the line aloud using your system voice.">
          <Toggle checked={!!notif.ttsMention} onChange={v => setNotif(n => ({ ...n, ttsMention: v }))} label="Speak mentions" />
        </SettingRow>
        <SettingRow label="Speak whispers" hint="Custom alerts have their own “Speak” switch, below.">
          <Toggle checked={!!notif.ttsWhisper} onChange={v => setNotif(n => ({ ...n, ttsWhisper: v }))} label="Speak whispers" />
        </SettingRow>
      </div>

      <div className="settings-section">
        <div className="settings-section-label">Push notifications</div>
        <SettingRow
          label="Notify me when the app is closed"
          hint="Sent by the Magiloom server to your phone or desktop even when the app is
                closed — like a messaging app. Web app only; on mobile, use Add to Home
                Screen and allow notifications first."
        >
          <Toggle checked={push.enabled} onChange={v => setPush(p => ({ ...p, enabled: v }))} label="Push notifications" />
        </SettingRow>
        <SettingRow label="Mentions of my name" disabled={!push.enabled}>
          <Toggle
            checked={push.mention}
            disabled={!push.enabled}
            label="Push mentions"
            onChange={v => setPush(p => ({ ...p, mention: v }))}
          />
        </SettingRow>
        <SettingRow label="Whispers" disabled={!push.enabled}>
          <Toggle
            checked={push.whisper}
            disabled={!push.enabled}
            label="Push whispers"
            onChange={v => setPush(p => ({ ...p, whisper: v }))}
          />
        </SettingRow>
        <SettingRow label="Room speech (says)" hint="Can be noisy in a crowded room." disabled={!push.enabled}>
          <Toggle
            checked={push.speech}
            disabled={!push.enabled}
            label="Push room speech"
            onChange={v => setPush(p => ({ ...p, speech: v }))}
          />
        </SettingRow>
        <SettingRow label="Thoughts (ESP)" disabled={!push.enabled}>
          <Toggle
            checked={push.thought}
            disabled={!push.enabled}
            label="Push thoughts"
            onChange={v => setPush(p => ({ ...p, thought: v }))}
          />
        </SettingRow>
        <SettingRow label="Direct Chat" disabled={!push.enabled}>
          <Toggle
            checked={push.message}
            disabled={!push.enabled}
            label="Push direct chat"
            onChange={v => setPush(p => ({ ...p, message: v }))}
          />
        </SettingRow>
        <SettingRow
          label="Game prompts asking for a reply"
          disabled={!push.enabled}
          hint="Sent while the app is closed, and whenever a prompt keeps coming back faster.
                Tap it to open the reply window."
        >
          <Toggle
            checked={push.actionPrompt}
            disabled={!push.enabled}
            label="Push game prompts"
            onChange={v => setPush(p => ({ ...p, actionPrompt: v }))}
          />
        </SettingRow>
        <PushTestRow push={push} actionPrompts={actionPrompts} />
      </div>

      {/* Wide: each rule is a pattern field plus five switches on one line. */}
      <div className="settings-section settings-section-wide">
        <div className="settings-section-label">Custom alerts</div>
        <div className="settings-hint settings-hint-lead">
          Watch for any incoming text — a character name, a phrase, or a <code>.*</code> regex — and fire the channels you switch on for
          each row.
        </div>
        <div className="alert-quickadd">
          <input
            className="settings-input"
            placeholder="Add an alert — text to watch (e.g. a name)…"
            value={watchName}
            spellCheck={false}
            onChange={e => setWatchName(e.target.value)}
            onKeyDown={e => {
              if (e.key === 'Enter') {
                e.preventDefault()
                addWatchName()
              }
            }}
          />
          <button className="login-btn-secondary rule-import-btn" onClick={addWatchName}>
            + Add
          </button>
        </div>

        <div className="rule-list">
          {notifRules.length === 0 && <p className="hl-empty-msg">No alerts yet. Type text to watch above and press + Add.</p>}
          {notifRules.map(r => (
            <div key={r.id} className={'rule-row' + (r.enabled ? '' : ' rule-row-off')}>
              <Toggle checked={r.enabled} size="sm" label="Enabled" onChange={v => patchRule(r.id, { enabled: v })} />
              <input
                className="settings-input settings-input-mono"
                placeholder={r.isRegex ? 'has died' : 'text to match'}
                value={r.pattern}
                spellCheck={false}
                onChange={e => patchRule(r.id, { pattern: e.target.value, label: r.label || e.target.value })}
              />
              <span className="rule-regex" data-tooltip="Regular expression">
                <span>.*</span>
                <Toggle checked={r.isRegex} size="sm" label="Regular expression" onChange={v => patchRule(r.id, { isRegex: v })} />
              </span>
              <span className="alert-ch" data-tooltip="App toast">
                <span>Toast</span>
                <Toggle checked={r.toast} size="sm" label="Toast" onChange={v => patchRule(r.id, { toast: v })} />
              </span>
              <span className="alert-ch" data-tooltip="Desktop popup (when window unfocused)">
                <span>Popup</span>
                <Toggle checked={r.desktop} size="sm" label="Popup" onChange={v => patchRule(r.id, { desktop: v })} />
              </span>
              <span className="alert-ch" data-tooltip="Sound">
                <span>Sound</span>
                <Toggle checked={r.sound} size="sm" label="Sound" onChange={v => patchRule(r.id, { sound: v })} />
              </span>
              <span className="alert-ch" data-tooltip="Speak the matched line aloud">
                <span>Speak</span>
                <Toggle checked={!!r.tts} size="sm" label="Speak" onChange={v => patchRule(r.id, { tts: v })} />
              </span>
              <button
                className="hl-btn-icon hl-btn-delete"
                aria-label="Delete alert"
                data-tooltip="Delete"
                onClick={() => setNotifRules(list => list.filter(x => x.id !== r.id))}
              >
                ×
              </button>
              <RegexWarning pattern={r.pattern} isRegex={r.isRegex} />
            </div>
          ))}
        </div>

        {/* Runs the real alert matcher — these are the channels that would fire. */}
        <RuleTester
          render={line => {
            const hits = notifRules.filter(r => r.enabled && alertMatches(r, line))
            if (hits.length === 0) return <NoMatch what="No alert fires on this line." />
            return (
              <div className="rule-tester-fired">
                {hits.map(r => {
                  const channels = [r.toast && 'Toast', r.desktop && 'Popup', r.sound && 'Sound', r.tts && 'Speak'].filter(
                    Boolean,
                  ) as string[]
                  return (
                    <div key={r.id} className="rule-tester-cmd">
                      <span className="rule-arrow">→</span>
                      <code>{r.label || r.pattern}</code>
                      <span className="rule-tester-channels">{channels.length ? channels.join(' · ') : 'no channels switched on'}</span>
                    </div>
                  )
                })}
              </div>
            )
          }}
        />
        <div className="settings-hint">
          Popups only show when the window isn't focused; Do Not Disturb silences sound, popups, and speech. Alerts are shared across all
          characters.
        </div>
      </div>
    </>
  )
}

// Action prompts: the switch saves with the rest of Settings; the "Not a prompt"
// list and the captures are written outside Settings (from the modal itself), so
// they're read and cleared here directly rather than through the save payload.
// Settings → Push → "Send a test": saves the switches as they stand, then has the
// server send a made-up prompt shortly, through the same path as a real one, to every
// device on the account. Web only. From a phone it waits long enough to lock it (an
// open window swallows its own push); from a computer, aimed at the phone, it needn't.
const onPhone = () => window.matchMedia?.('(pointer: coarse)').matches ?? false
function PushTestRow({ push, actionPrompts }: { push: PushSettings; actionPrompts: { enabled: boolean; discord?: boolean } }) {
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const bridge = window.dr.actionPrompts
  if (!bridge) return null

  const run = async () => {
    setBusy(true)
    try {
      await window.dr.settings.patch({ push, actionPrompts })
      const delay = onPhone() ? 10_000 : 2_000
      const r = await bridge.test(delay)
      const where = [
        r.pushOn && r.devices > 0 ? `push to ${r.devices} device${r.devices === 1 ? '' : 's'}` : '',
        r.discord ? 'Discord' : '',
      ]
        .filter(Boolean)
        .join(' and ')
      const problems = [
        !r.pushReady ? 'push isn’t set up on the server (VAPID keys)' : '',
        r.pushReady && r.devices === 0 ? 'no device has allowed notifications for this account yet' : '',
        !r.pushOn ? 'push or "Game prompts" is switched off above' : '',
      ].filter(Boolean)
      setNote(
        `Sending in ${delay / 1000}s${where ? ` by ${where}` : ''}.` +
          (onPhone() ? ' Lock your phone or switch apps now: an open window swallows the push.' : ' Keep Lantern closed on your phone.') +
          (problems.length ? ` Heads up: ${problems.join('; ')}.` : ''),
      )
    } catch {
      setNote('The server didn’t take the test. It may be running an older version.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <SettingRow
      label="Test game-prompt alerts"
      hint={note || 'Sends a made-up prompt to every device that allows notifications for this account. Nothing goes to the game.'}
    >
      <button className="login-btn-secondary rule-import-btn" disabled={busy} onClick={run}>
        Send a test
      </button>
    </SettingRow>
  )
}

function ActionPromptSection({
  actionPrompts,
  setActionPrompts,
}: {
  actionPrompts: { enabled: boolean; discord?: boolean }
  setActionPrompts: Dispatch<SetStateAction<{ enabled: boolean; discord?: boolean }>>
}) {
  const [ignored, setIgnored] = useState(0)
  // Discord is offered only when the server says this account may use it.
  const [discordOk, setDiscordOk] = useState(false)
  useEffect(() => {
    window.dr.actionPrompts
      ?.caps()
      .then(c => setDiscordOk(!!c?.discord))
      .catch(() => {})
  }, [])
  const [captures, setCaptures] = useState(() => loadCaptures().length)
  const [copied, flashCopied] = useFlash(false, 1500)
  useEffect(() => {
    void window.dr.settings.getAll().then(s => setIgnored((s.actionPromptIgnores ?? []).length))
  }, [])

  const copy = () => {
    navigator.clipboard
      .writeText(JSON.stringify(loadCaptures(), null, 2))
      .then(() => flashCopied(true))
      .catch(() => {})
  }

  return (
    <div className="settings-section">
      <div className="settings-section-label">Action prompts</div>
      <SettingRow
        label="Offer replies to game prompts"
        hint="When the game asks you to type or say something specific, a window opens with
              the reply filled in — Send, Dismiss, or mark it Not a prompt. Repeats of the
              same prompt get louder. Nothing is sent until you press Send."
      >
        <Toggle
          checked={actionPrompts.enabled}
          label="Offer replies to game prompts"
          onChange={v => setActionPrompts(a => ({ ...a, enabled: v }))}
        />
      </SettingRow>
      {discordOk && (
        <SettingRow
          label="Also post to Discord"
          disabled={!actionPrompts.enabled}
          hint="Sends the same alerts as push (app closed, or a prompt speeding up) to the
                server's Discord webhook, as a backup to phone notifications."
        >
          <Toggle
            checked={!!actionPrompts.discord}
            disabled={!actionPrompts.enabled}
            label="Post game prompts to Discord"
            onChange={v => setActionPrompts(a => ({ ...a, discord: v }))}
          />
        </SettingRow>
      )}
      <SettingRow
        label="Lines marked Not a prompt"
        hint="These never open the window again, however often they repeat. Clear to start over."
      >
        <span className={styles.countRow}>
          <span className="settings-hint">{ignored}</span>
          <button
            className="login-btn-secondary rule-import-btn"
            disabled={ignored === 0}
            onClick={() => {
              void window.dr.settings.patch({ actionPromptIgnores: [] }).then(() => setIgnored(0))
            }}
          >
            Clear
          </button>
        </span>
      </SettingRow>
      <SettingRow
        label="Saved prompts"
        hint="The last 50 prompts this browser surfaced, with the lines before each and what you did. Stays on this device."
      >
        <span className={styles.countRow}>
          <span className="settings-hint">{captures}</span>
          <button className="login-btn-secondary rule-import-btn" disabled={captures === 0} onClick={copy}>
            {copied ? 'Copied' : 'Copy'}
          </button>
          <button
            className="login-btn-secondary rule-import-btn"
            disabled={captures === 0}
            onClick={() => {
              clearCaptures()
              setCaptures(0)
            }}
          >
            Clear
          </button>
        </span>
      </SettingRow>
    </div>
  )
}
