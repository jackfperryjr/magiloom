import { useMemo } from 'react'
import { useAtomValue } from 'jotai'
import { mapDbAtom } from '../../store/map'
import { areaLayout } from '../../lib/mapper'
import { nodeFill } from '../../lib/roomType'
import type { MapDB, Zone } from '../../lib/mapModel'
import styles from './MissionControl.module.css'

const W = 132
const H = 84
const CELL = 22
const ROOM = 12

// Per map: the game's room number → node, and the areas laid out so far. Laying an
// area out walks the whole map, and these cards move a room a second, so an area is
// kept until the character leaves it (a handful is plenty for one account).
const MAX_AREAS = 12
const cache = new WeakMap<MapDB, { byUid: Map<string, string>; areas: Zone[] }>()

function areaAround(db: MapDB, uid: number): { zone: Zone; id: string } | null {
  let c = cache.get(db)
  if (!c) {
    const byUid = new Map<string, string>()
    for (const z of Object.values(db.zones)) for (const n of Object.values(z.nodes)) if (n.uid) byUid.set(n.uid, n.id)
    c = { byUid, areas: [] }
    cache.set(db, c)
  }
  const id = c.byUid.get(String(uid))
  if (!id) return null
  let zone = c.areas.find(z => z.nodes[id])
  if (!zone) {
    zone = areaLayout(db, id).zone
    c.areas = [zone, ...c.areas].slice(0, MAX_AREAS)
  }
  return zone.nodes[id] ? { zone, id } : null
}

/** The few rooms around a character, theirs pulsing. Nothing when the map doesn't know the room. */
export function MiniMap({ roomId }: { roomId: number | null }) {
  const db = useAtomValue(mapDbAtom)
  const view = useMemo(() => {
    const at = roomId ? areaAround(db, roomId) : null
    if (!at) return null
    const { zone, id } = at
    const me = zone.nodes[id]!
    const px = (x: number) => W / 2 + (x - me.x) * CELL
    const py = (y: number) => H / 2 + (y - me.y) * CELL
    const near = (x: number, y: number) => Math.abs(x - me.x) * CELL < W / 2 + CELL && Math.abs(y - me.y) * CELL < H / 2 + CELL
    const rooms = Object.values(zone.nodes)
      .filter(n => n.z === me.z && near(n.x, n.y))
      .map(n => ({ id: n.id, x: px(n.x), y: py(n.y), fill: nodeFill(n) }))
    const seen = new Set<string>()
    const links: { key: string; x1: number; y1: number; x2: number; y2: number }[] = []
    for (const a of zone.arcs) {
      const f = zone.nodes[a.from]
      const t = zone.nodes[a.to]
      if (!f || !t || f.z !== me.z || t.z !== me.z || (!near(f.x, f.y) && !near(t.x, t.y))) continue
      const key = a.from < a.to ? `${a.from}|${a.to}` : `${a.to}|${a.from}`
      if (seen.has(key)) continue
      seen.add(key)
      links.push({ key, x1: px(f.x), y1: py(f.y), x2: px(t.x), y2: py(t.y) })
    }
    return { rooms, links }
  }, [db, roomId])

  if (!view) return null
  const half = ROOM / 2
  return (
    <svg className={styles.map} width={W} height={H} viewBox={`0 0 ${W} ${H}`} aria-hidden>
      {view.links.map(l => (
        <line key={l.key} className={styles.mapLink} x1={l.x1} y1={l.y1} x2={l.x2} y2={l.y2} />
      ))}
      {view.rooms.map(r => (
        <rect
          key={r.id}
          className={styles.mapRoom}
          x={r.x - half}
          y={r.y - half}
          width={ROOM}
          height={ROOM}
          rx={2}
          style={r.fill ? { fill: r.fill } : undefined}
        />
      ))}
      <circle className={styles.mapPing} cx={W / 2} cy={H / 2} r={6} />
      <rect className={styles.mapHere} x={W / 2 - half} y={H / 2 - half} width={ROOM} height={ROOM} rx={2} />
    </svg>
  )
}
