import { CircleAvatar } from '../ui/CircleAvatar'
import { letterAvatarDataUrl } from '../../lib/letterAvatar'
import {
  attention,
  doingNow,
  elapsed,
  isClimbing,
  isLocked,
  MODE_LABEL,
  roomParts,
  type ControlEntry,
  type ControlSkill,
} from '../../lib/missionControl'
import type { ControlPicture } from '../../hooks/useMissionControl'
import { MiniMap } from './MiniMap'
import styles from './MissionControl.module.css'

const VITALS = [
  ['health', 'Health'],
  ['mana', 'Mana'],
  ['stamina', 'Stamina'],
  ['spirit', 'Spirit'],
] as const

const pct = (v: number): string => `${Math.min(100, Math.max(0, v))}%`

/** Roundtime and posture, shortest thing that says it. */
function bodyState(c: ControlEntry, now: number): { posture: string; timer: string } {
  const rt = c.rtUntil !== null ? Math.ceil((c.rtUntil - now) / 1000) : 0
  const cast = c.castUntil !== null ? Math.ceil((c.castUntil - now) / 1000) : 0
  return {
    posture: [c.hidden ? 'Hidden' : c.posture, c.invisible && 'Invisible'].filter(Boolean).join(' · '),
    timer: rt > 0 ? `RT ${rt}s` : cast > 0 ? `Preparing ${cast}s` : '',
  }
}

function Skill({ s }: { s: ControlSkill }) {
  const locked = isLocked(s.mind)
  return (
    <div className={styles.skill}>
      <span className={styles.skillName}>{s.name}</span>
      <span className={`${styles.bar} ${styles.skillBar} ${isClimbing(s.mind) ? styles.climbing : ''}`}>
        <span className={locked ? styles.fillLocked : styles.fill} style={{ width: pct((s.mind / 34) * 100) }} />
      </span>
      <span className={locked ? styles.locked : styles.muted} data-tooltip={`Rank ${s.rank}, +${s.gained.toFixed(2)} this session`}>
        {locked ? 'locked' : `${s.mind}/34`}
      </span>
    </div>
  )
}

function Who({ c, picture, size }: { c: ControlEntry; picture?: ControlPicture; size: 'small' | 'large' }) {
  return (
    <CircleAvatar
      className={`${size === 'large' ? styles.avatar : styles.avatarSmall} ${styles[c.mode]}`}
      src={picture?.src ?? letterAvatarDataUrl(c.name)}
      crop={picture?.crop}
    />
  )
}

/** One character in full. `onCollapse` (phone) makes the header fold it away. */
export function CharCard({
  c,
  picture,
  now,
  onCollapse,
}: {
  c: ControlEntry
  picture?: ControlPicture
  now: number
  onCollapse?: () => void
}) {
  const alert = attention(c, now)
  const doing = doingNow(c)
  const body = bodyState(c, now)
  const room = c.room?.name ? roomParts(c.room.name) : null
  const head = (
    <>
      <Who c={c} picture={picture} size="large" />
      <span className={styles.who}>
        <span className={styles.name}>{c.name}</span>
        <span className={`${styles.mode} ${styles[c.mode]}`}>{MODE_LABEL[c.mode]}</span>
      </span>
      <span className={styles.body}>
        <span>{body.posture}</span>
        <span className={styles.timer}>{body.timer}</span>
      </span>
    </>
  )
  return (
    <article className={`${styles.card} ${alert ? styles[alert.level] : ''}`} aria-label={c.name}>
      {onCollapse ? (
        <button className={`${styles.head} ${styles.headButton}`} aria-expanded onClick={onCollapse}>
          {head}
        </button>
      ) : (
        <div className={styles.head}>{head}</div>
      )}

      <div className={styles.box}>
        <div className={styles.label}>Doing now</div>
        <div className={styles.doing}>{doing.text}</div>
        <div className={styles.detail}>
          {[doing.detail, doing.since !== null && `for ${elapsed(now - doing.since)}`].filter(Boolean).join(' · ') || ' '}
        </div>
      </div>

      <div className={styles.place}>
        <MiniMap roomId={c.room?.id ?? null} />
        <div className={styles.placeText}>
          <div className={styles.room}>{room?.room ?? 'Somewhere unknown'}</div>
          {room?.area && <div className={styles.muted}>{room.area}</div>}
        </div>
      </div>

      <div className={styles.vitals}>
        {VITALS.map(([id, label]) => {
          const v = c.vitals[id]
          if (v === undefined) return null
          return (
            <div key={id}>
              <div className={styles.vitalLabel}>
                <span>{label}</span>
                <span className={styles.vitalValue}>{v}%</span>
              </div>
              <div className={styles.bar}>
                <span className={styles.fill} style={{ width: pct(v), background: `var(--${id}-color)` }} />
              </div>
            </div>
          )
        })}
      </div>

      <div className={styles.section}>
        <div className={styles.label}>Learning this session</div>
        {c.skills.length ? c.skills.map(s => <Skill key={s.name} s={s} />) : <div className={styles.muted}>No ranks gained yet.</div>}
      </div>

      <div className={styles.lines} aria-label={`${c.name}'s last lines`}>
        {c.lines.length === 0 && <div className={styles.muted}>Nothing seen yet.</div>}
        {c.lines.map((l, i) => (
          <div key={i}>{l}</div>
        ))}
      </div>
    </article>
  )
}

/** The same character folded to one line (phone). */
export function CharRow({ c, picture, now, onOpen }: { c: ControlEntry; picture?: ControlPicture; now: number; onOpen: () => void }) {
  const alert = attention(c, now)
  const where = c.room?.name ? roomParts(c.room.name).room : ''
  return (
    <button className={`${styles.card} ${styles.row} ${alert ? styles[alert.level] : ''}`} aria-expanded={false} onClick={onOpen}>
      <Who c={c} picture={picture} size="small" />
      <span className={styles.rowMain}>
        <span className={styles.rowTop}>
          <span className={styles.name}>{c.name}</span>
          <span className={`${styles.modeText} ${styles[c.mode]}`}>{MODE_LABEL[c.mode]}</span>
        </span>
        <span className={styles.rowDoing}>{[doingNow(c).text, where].filter(Boolean).join(' · ')}</span>
        <span className={styles.rowBars}>
          {VITALS.map(([id]) => (
            <span key={id} className={styles.bar}>
              <span className={styles.fill} style={{ width: pct(c.vitals[id] ?? 0), background: `var(--${id}-color)` }} />
            </span>
          ))}
        </span>
      </span>
    </button>
  )
}
