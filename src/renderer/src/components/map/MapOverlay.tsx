import { useEffect, useMemo, useRef, useState } from 'react'
import { useAtom, useAtomValue } from 'jotai'
import { mapDbAtom, currentNodeIdAtom, walkStateAtom, autoRecordAtom } from '../../store/map'
import { nodeZoneId, areaLayout, listAreas } from '../../lib/mapper'
import { emptyDb, type MapNode, type Zone } from '../../lib/mapModel'
import { reseed, hasSeed, recordedZone } from '../../lib/mapSeed'
import { MapView } from './MapView'
import { onActivateKey } from '../../lib/a11y'
import { useEscapeKey } from '../../hooks/useEscapeKey'

const NODE_COLORS = ['', '#e0b050', '#6bc5a0', '#5fbcd4', '#7b8fe8', '#e06060', '#c78bd8']

/**
 * The full world map — search, browse, annotate. It's the Map panel's pop-out, so it
 * renders as the whole of its own window (PanelSidebar's PanelWindow does the
 * portalling) and has no close button of its own: the window's is the way out.
 */
/** One row of the room context menu: a menu item that Enter and Space pick too. */
function MenuItem({ onPick, danger, children }: { onPick: () => void; danger?: boolean; children: React.ReactNode }) {
  return (
    <div
      className={'map-ctx-item' + (danger ? ' map-ctx-danger' : '')}
      role="menuitem"
      tabIndex={0}
      onClick={onPick}
      onKeyDown={onActivateKey(onPick)}
    >
      {children}
    </div>
  )
}

export function MapFull({ onWalkTo, onStopWalk }: { onWalkTo: (id: string) => void; onStopWalk: () => void }) {
  const [db, setDb] = useAtom(mapDbAtom)
  const currentNodeId = useAtomValue(currentNodeIdAtom)
  const walk = useAtomValue(walkStateAtom)
  // Web uses the shared server map; desktop uses a local per-user one. A few
  // destructive affordances differ between the two (see "Clear all" below).
  const isWeb = window.dr.app.platform === 'web'
  const [autoRecord, setAutoRecord] = useAtom(autoRecordAtom)

  // The "browse maps" list: one entry per walkable area, largest first. This is not
  // the same as db.zones — DR's title-derived zones are far finer-grained (a single
  // shop is its own zone), so listing them made a 200-entry dropdown of mostly
  // one-room stubs. An area merges the zones a town's streets are split across.
  const areas = useMemo(() => listAreas(db), [db])

  const [query, setQuery] = useState('')
  // Browsing pins the view. `focusId` is set by the area picker, the search results,
  // and by clicking a room or an edge portal — anything that means "show me somewhere
  // else". While it is set the map stays where you put it instead of following the
  // character, which is what makes browsing usable at all; the Follow control below
  // is the way back, and without it the map silently stopped tracking you the moment
  // you looked anything up.
  const [focusId, setFocusId] = useState<string | null>(null)
  const browsing = focusId !== null && focusId !== currentNodeId
  // One area at a time, rooted on the focused/searched room, else the current one.
  const rootId = focusId ?? currentNodeId ?? null
  const area = useMemo(() => areaLayout(db, rootId), [db, rootId])
  const zone: Zone = area.zone
  const zoneId = nodeZoneId(db, rootId ?? '') ?? null
  // Which area entry is showing — matched by membership, since any of its rooms
  // roots the same layout.
  const areaKey = useMemo(() => areas.find(a => zone.nodes[a.id])?.id ?? '', [areas, zone])
  const [ctx, setCtx] = useState<{ id: string; x: number; y: number } | null>(null)
  useEscapeKey(() => {
    setCtx(null)
  }, !!ctx)
  // Custom (non-native) replacements for prompt()/confirm()/alert():
  const [status, setStatus] = useState('') // transient header notice
  const [confirmState, setConfirmState] = useState<{ kind: 'zone' | 'all'; label: string } | null>(null)
  const [edit, setEdit] = useState<{ id: string; field: 'tag' | 'note'; value: string } | null>(null)

  // Auto-clear the transient status notice.
  const statusTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const flash = (msg: string) => {
    setStatus(msg)
    if (statusTimer.current) clearTimeout(statusTimer.current)
    statusTimer.current = setTimeout(() => setStatus(''), 4000)
  }
  useEffect(
    () => () => {
      if (statusTimer.current) clearTimeout(statusTimer.current)
    },
    [],
  )

  const results = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return []
    const out: { id: string; title: string; zoneId: string; zoneName: string }[] = []
    for (const z of Object.values(db.zones)) {
      for (const n of Object.values(z.nodes)) {
        // Region and forageables are searchable too, which is what turns the box
        // into "where can I pick jadice flowers" rather than only room-name lookup.
        const hit =
          n.title.toLowerCase().includes(q) ||
          (n.note ?? '').toLowerCase().includes(q) ||
          (n.tag ?? '').toLowerCase().includes(q) ||
          (n.region ?? '').toLowerCase().includes(q) ||
          (n.forage ?? []).some(f => f.toLowerCase().includes(q))
        if (hit) {
          out.push({ id: n.id, title: n.title, zoneId: z.id, zoneName: n.region || z.name })
          if (out.length >= 40) return out
        }
      }
    }
    return out
  }, [query, db.zones])

  // ── DB mutation helpers (persist the touched zone) ──────────────────────────
  // recordedZone keeps the shipped rooms out of the player's store; a shipped room
  // they annotated counts as theirs and is kept, so notes and labels survive.
  const persist = (z: Zone) => window.dr.map.saveZone(recordedZone(z)).catch(() => {})

  const patchNode = (nodeId: string, patch: Partial<MapNode>) => {
    const zid = nodeZoneId(db, nodeId)
    if (!zid) return
    setDb(prev => {
      const z = prev.zones[zid]
      const node = z?.nodes[nodeId]
      if (!z || !node) return prev
      const z2: Zone = { ...z, nodes: { ...z.nodes, [nodeId]: { ...node, ...patch } } }
      void persist(z2)
      return { ...prev, zones: { ...prev.zones, [zid]: z2 } }
    })
  }

  const deleteNode = (nodeId: string) => {
    const zid = nodeZoneId(db, nodeId)
    if (!zid) return
    setDb(prev => {
      const z = prev.zones[zid]
      if (!z) return prev
      const nodes = { ...z.nodes }
      delete nodes[nodeId]
      const z2: Zone = { ...z, nodes, arcs: z.arcs.filter(a => a.from !== nodeId && a.to !== nodeId) }
      void persist(z2)
      return { ...prev, zones: { ...prev.zones, [zid]: z2 } }
    })
  }

  // ── Clear ───────────────────────────────────────────────────────────────────
  /**
   * Clear one zone: drop the player's file for it, then re-merge the shipped rooms.
   *
   * The re-merge is what makes this "only clears what you recorded", and it cannot
   * be replaced by filtering on the `seed` flag. Walking into a shipped room clears
   * that flag (observeRoom does `delete n.seed`, so the room can be written to the
   * player's own store), which means an area they have actually travelled has no
   * seed-flagged rooms left in it at all. Keeping "just the seed rooms" there keeps
   * nothing — it deletes the town. Removing the zone and re-seeding is what restores
   * those rooms, because once they are out of the recorded map the dataset supplies
   * them again.
   */
  const clearRecordedInZone = (zid: string) => {
    window.dr.map.deleteZone(zid).catch(() => {})
    setDb(prev => {
      const zones = { ...prev.zones }
      delete zones[zid]
      return reseed({ ...prev, zones }).db
    })
    setFocusId(null)
  }

  // Destructive actions go through an inline confirm bar (no native confirm()).
  const runConfirm = () => {
    if (confirmState?.kind === 'zone' && zoneId) {
      clearRecordedInZone(zoneId)
      flash(hasSeed() ? 'Cleared the rooms you recorded in this zone.' : 'Zone map cleared.')
    } else if (confirmState?.kind === 'all') {
      // "Clear all" still goes through the whole-db path: the shipped rooms are not
      // the player's to delete, so they are put straight back, and the map after a
      // clear is the map you get on restart rather than an empty view that silently
      // repopulates later.
      window.dr.map.clear().catch(() => {})
      setDb(reseed(emptyDb()).db)
      flash(hasSeed() ? 'Your recorded mapping was cleared.' : 'World map cleared.')
    }
    setConfirmState(null)
  }

  const focusResult = (r: { id: string; zoneId: string }) => {
    setFocusId(r.id) // re-roots the component view around the searched room
    setQuery('')
  }

  return (
    <div className="map-overlay">
      <div className="map-overlay-head">
        <span className="map-overlay-title">World Map</span>
        <select className="map-zone-select" value={areaKey} onChange={e => setFocusId(e.target.value || null)}>
          {areas.length === 0 && <option value="">No maps yet</option>}
          {areas.map(a => (
            <option key={a.id} value={a.id}>
              {a.name} ({a.rooms})
            </option>
          ))}
        </select>
        <input className="map-search" placeholder="Search rooms…" value={query} onChange={e => setQuery(e.target.value)} />
        <div className="map-overlay-spacer" />
        {/* Only offered while the view is pinned somewhere else — when it is already
            following, the button would do nothing and its absence says so. */}
        {browsing && (
          <button
            className="map-tb-btn map-text-btn map-follow-btn"
            data-tooltip="Jump back to your character and follow as you move"
            onClick={() => {
              setFocusId(null)
              setQuery('')
            }}
          >
            ◎ Follow
          </button>
        )}
        <label className="map-autorec" data-tooltip="Record new rooms as you walk">
          <input type="checkbox" checked={autoRecord} onChange={e => setAutoRecord(e.target.checked)} />
          Auto-record
        </label>
        {/* Both clears are desktop-only, for the same reason: on the web client the
            map is the shared server DB. A zone file there is the accumulated work of
            everyone who has walked that area — nothing records who contributed what,
            so there is no "your own" zone to clear, and deleting one erased geography
            for every other player. The server now refuses both remotely, so these
            would only ever raise an error. Desktop's map is the user's own local DB,
            where clearing is legitimate. */}
        {!isWeb && (
          <button
            className="map-tb-btn map-text-btn"
            onClick={() =>
              zoneId &&
              setConfirmState({
                kind: 'zone',
                label: `Clear the rooms you recorded in "${db.zones[zoneId]?.name ?? 'this zone'}"? Rooms from the shipped map are kept.`,
              })
            }
            disabled={!zoneId}
          >
            Clear zone
          </button>
        )}
        {!isWeb && (
          <button
            className="map-tb-btn map-text-btn"
            onClick={() => setConfirmState({ kind: 'all', label: 'Delete the ENTIRE recorded world map? This cannot be undone.' })}
            disabled={areas.length === 0}
          >
            Clear all
          </button>
        )}
      </div>

      {status && <div className="map-status-bar">{status}</div>}
      {confirmState && (
        <div className="map-confirm-bar">
          <span className="map-confirm-text">{confirmState.label}</span>
          <button className="map-tb-btn map-text-btn map-confirm-yes" onClick={runConfirm}>
            {confirmState.kind === 'zone' ? 'Clear' : 'Delete'}
          </button>
          <button className="map-tb-btn map-text-btn" onClick={() => setConfirmState(null)}>
            Cancel
          </button>
        </div>
      )}

      {results.length > 0 && (
        <div className="map-search-results">
          {results.map(r => (
            <div key={r.id} className="map-search-item">
              <button type="button" className="map-search-main" onClick={() => focusResult(r)}>
                <span className="map-search-room">{r.title || '(unnamed)'}</span>
                <span className="map-search-zone">{r.zoneName}</span>
              </button>
              <button
                className="map-search-walk"
                data-tooltip="Walk here"
                onClick={() => {
                  onWalkTo(r.id)
                  setQuery('')
                }}
              >
                ▸ walk
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Same honesty as the docked panel: with no position and nothing chosen to
          browse, areaLayout would root on an arbitrary first room and present it as
          where you are. The picker above still works, so browsing is unaffected. */}
      {!rootId && (
        <div className="map-overlay-body map-nopos">
          <div className="map-nopos-title">Locating you…</div>
          <div className="map-nopos-hint">
            The map is watching for a room it recognises and will pick you up on its own. If it stays lost, this room isn't on the map yet —
            walk to a known one, or turn on auto-record to add it. You can still pick an area above to browse.
          </div>
        </div>
      )}

      {rootId && (
        <div className="map-overlay-body" role="presentation" onClick={() => setCtx(null)}>
          <MapView
            db={db}
            zone={zone}
            exits={area.exits}
            labels={area.labels}
            onExitClick={id => setFocusId(id)} // step through to the next area
            currentNodeId={currentNodeId}
            selectedId={focusId ?? (walk.active ? walk.targetId : null)}
            focusId={focusId}
            onNodeClick={id => {
              setFocusId(id)
              setCtx(null)
            }}
            onNodeContext={(id, e) => setCtx({ id, x: e.clientX, y: e.clientY })}
            onNodeDrag={(id, x, y) => patchNode(id, { pin: { x: Math.round(x), y: Math.round(y) } })}
            walkActive={walk.active}
            onStopWalk={onStopWalk}
            className="map-view-large"
          />
        </div>
      )}

      {ctx &&
        (() => {
          const node = zone?.nodes[ctx.id]
          const editing = edit && edit.id === ctx.id
          const commitEdit = () => {
            if (!edit) return
            const v = edit.value.trim() || undefined
            patchNode(edit.id, edit.field === 'tag' ? { tag: v } : { note: v })
            setEdit(null)
            setCtx(null)
          }
          return (
            <div className="map-ctx-menu" role="menu" style={{ left: ctx.x, top: ctx.y }}>
              <div className="map-ctx-title">{node?.title || 'Room'}</div>
              {editing ? (
                (() => {
                  const hasValue = edit.field === 'tag' ? !!node?.tag : !!node?.note
                  const removeField = () => {
                    patchNode(edit.id, edit.field === 'tag' ? { tag: undefined } : { note: undefined })
                    setEdit(null)
                    setCtx(null)
                  }
                  return (
                    <div className="map-ctx-edit">
                      <input
                        autoFocus
                        className="map-ctx-input"
                        placeholder={edit.field === 'tag' ? 'Label — shown in the legend (first 3 chars on the node)' : 'Note'}
                        value={edit.value}
                        onChange={e => setEdit({ ...edit, value: e.target.value })}
                        onKeyDown={e => {
                          if (e.key === 'Enter') commitEdit()
                          if (e.key === 'Escape') {
                            e.preventDefault()
                            setEdit(null)
                          }
                        }}
                      />
                      <div className="map-ctx-edit-actions">
                        <button className="map-tb-btn map-text-btn" onClick={commitEdit}>
                          Save
                        </button>
                        {hasValue && (
                          <button className="map-tb-btn map-text-btn map-ctx-danger" onClick={removeField}>
                            Remove
                          </button>
                        )}
                        <button className="map-tb-btn map-text-btn" onClick={() => setEdit(null)}>
                          Cancel
                        </button>
                      </div>
                    </div>
                  )
                })()
              ) : (
                <>
                  <MenuItem
                    onPick={() => {
                      onWalkTo(ctx.id)
                      setCtx(null)
                    }}
                  >
                    Walk here
                  </MenuItem>
                  <MenuItem onPick={() => setEdit({ id: ctx.id, field: 'tag', value: node?.tag ?? '' })}>
                    {node?.tag ? 'Edit label…' : 'Set label…'}
                  </MenuItem>
                  <MenuItem onPick={() => setEdit({ id: ctx.id, field: 'note', value: node?.note ?? '' })}>
                    {node?.note ? 'Edit note…' : 'Add note…'}
                  </MenuItem>
                  {/* Dragging a room stores a manual `pin`; this is the way back. Only
                    offered on a room that actually carries one, so the menu doesn't
                    advertise an action that would do nothing. Dropping the pin is all
                    that's needed — the layout is recomputed from the grid on every
                    render, so the room snaps back as soon as the override is gone. */}
                  {node?.pin && (
                    <MenuItem
                      onPick={() => {
                        patchNode(ctx.id, { pin: undefined })
                        setCtx(null)
                      }}
                    >
                      Reset position
                    </MenuItem>
                  )}
                  <div className="map-ctx-colors">
                    {NODE_COLORS.map(c => (
                      <button
                        key={c || 'none'}
                        className="map-ctx-swatch"
                        aria-label={`Colour: ${c || 'default (plain)'}`}
                        data-tooltip={c || 'default (plain)'}
                        style={{ background: c || 'var(--panel-border, #444)' }}
                        onClick={() => patchNode(ctx.id, { color: c || 'none' })}
                      />
                    ))}
                    <input
                      type="color"
                      className="map-ctx-colorpick"
                      data-tooltip="Custom colour"
                      value={node?.color && node.color !== 'none' ? node.color : '#9a95ff'}
                      onChange={e => patchNode(ctx.id, { color: e.target.value })}
                    />
                  </div>
                  <div className="map-ctx-hint">
                    Give a room a colour + a label to add your own category to the legend. The first swatch resets to plain (no colour, even
                    if auto-classified).
                  </div>
                  <MenuItem
                    danger
                    onPick={() => {
                      deleteNode(ctx.id)
                      setCtx(null)
                    }}
                  >
                    Delete room
                  </MenuItem>
                </>
              )}
            </div>
          )
        })()}
    </div>
  )
}
