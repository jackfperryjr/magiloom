import { useState, useRef, useCallback, useEffect, useLayoutEffect } from 'react'
import { createPortal } from 'react-dom'
import { useAtomValue } from 'jotai'
import { Tooltip } from '../ui/Tooltip'
import { PopoutButton } from '../ui/PopoutButton'
import { GlobalTooltip } from '../ui/GlobalTooltip'
import { useDetachedWindow } from '../../hooks/useDetachedWindow'
import {
  IconArrowDownTray,
  IconPanelRoom,
  IconPanelMap,
  IconPanelSky,
  IconPanelBody,
  IconPanelExperience,
  IconPanelSpells,
  IconPanelCombat,
  IconPanelAtmo,
  IconPanelConversation,
  IconPanelThoughts,
  IconPanelMessages,
  IconPanelInventory,
  IconPanelDeaths,
  IconPanelConnections,
  IconPanelScripts,
  IconPanelWealth,
} from '../ui/Icons'
import { convLinesAtom } from '../../store/game'
import { totalUnreadAtom, contactRequestsAtom, messagingAvailable } from '../../store/messaging'
import { useIsMobile } from '../../hooks/useIsMobile'
import { useEscapeKey } from '../../hooks/useEscapeKey'
import { onActivateKey } from '../../lib/a11y'

export type PanelId =
  | 'room'
  | 'map'
  | 'sky'
  | 'body'
  | 'experience'
  | 'spells'
  | 'conversation'
  | 'thoughts'
  | 'messages'
  | 'inventory'
  | 'wealth'
  | 'combat'
  | 'atmo'
  | 'deaths'
  | 'connections'
  | 'scripts'

export interface PanelConfig {
  id: PanelId
  label: string
  visible: boolean
}

const DEFAULT_PANELS: PanelConfig[] = [
  { id: 'room', label: 'Room', visible: true },
  { id: 'map', label: 'Map', visible: true },
  { id: 'sky', label: 'Calendar', visible: false },
  { id: 'body', label: 'Body', visible: false },
  { id: 'experience', label: 'Experience', visible: true },
  { id: 'spells', label: 'Active Spells', visible: false },
  { id: 'combat', label: 'Combat', visible: true },
  { id: 'atmo', label: 'Atmosphere', visible: false },
  { id: 'conversation', label: 'Conversation', visible: true },
  { id: 'thoughts', label: 'Thoughts', visible: false },
  // Character-to-character messaging — only where the client has a magiserver link
  // (web today). Omitted on desktop so it isn't a dead panel; reconcilePanels drops it
  // from any saved layout there too. See store/messaging.ts.
  ...(messagingAvailable ? [{ id: 'messages' as const, label: 'Chat', visible: true }] : []),
  { id: 'inventory', label: 'Inventory', visible: false },
  { id: 'wealth', label: 'Wealth', visible: false },
  { id: 'deaths', label: 'Deaths', visible: false },
  { id: 'connections', label: 'Connections', visible: false },
  { id: 'scripts', label: 'Scripts', visible: false },
]

/** A panel's display name, for places outside the sidebar (crash fallbacks). */
export function panelLabel(id: PanelId): string {
  return DEFAULT_PANELS.find(p => p.id === id)?.label ?? id
}

/**
 * What a panel pops out as when it isn't simply itself — the map's is the whole world
 * map, the body's the large figure. Because it's a different view, the panel stays
 * live in the sidebar beside it instead of leaving a placeholder.
 */
export interface PanelPopout {
  node: React.ReactNode
  width: number
  height: number
}

// Rail indicator for the Messages panel: an unread count, or a dot for a pending
// contact request when there's nothing unread. Mirrors the conversation unread dot.
function MessagesRailBadge() {
  const unread = useAtomValue(totalUnreadAtom)
  const requests = useAtomValue(contactRequestsAtom).length
  if (unread > 0) return <span className="panel-rail-badge">{unread > 99 ? '99+' : unread}</span>
  if (requests > 0) return <span className="panel-rail-dot" />
  return null
}

// Panel layout is per-character, stored in the shared settings.json under the
// character's `characters[name]` namespace (previously in localStorage — those
// legacy keys are migrated up on first load). A character with nothing saved
// falls back to DEFAULT_PANELS (app defaults).
const panelsKey = (name: string) => `magiloom-panels-v4:${name.trim().toLowerCase()}`
const heightsKey = (name: string) => `magiloom-panel-heights-v1:${name.trim().toLowerCase()}`

// Drop panels that no longer exist (e.g. vitals moved to the top bar) and append
// any newly-added defaults, preserving the user's order/visibility.
function reconcilePanels(saved: PanelConfig[] | undefined): PanelConfig[] {
  if (!saved || saved.length === 0) return DEFAULT_PANELS
  const valid = new Set(DEFAULT_PANELS.map(p => p.id))
  // Labels are display-only and keyed by id, so always refresh them from the source
  // list — that way a panel rename (e.g. Messages → Chat) reaches users who already
  // have the panel in their saved layout, instead of keeping the stale saved label.
  const labelById = new Map(DEFAULT_PANELS.map(p => [p.id, p.label]))
  const kept = saved.filter(p => valid.has(p.id)).map(p => ({ ...p, label: labelById.get(p.id) ?? p.label }))
  const have = new Set(kept.map(p => p.id))
  for (const d of DEFAULT_PANELS) if (!have.has(d.id)) kept.push(d)
  return kept
}

function readLegacy<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key)
    if (raw) return JSON.parse(raw) as T
  } catch {
    /* ignore */
  }
  return null
}

async function loadPanelLayout(name: string): Promise<{ panels: PanelConfig[]; heights: Record<string, number> }> {
  try {
    const c = await window.dr.settings.getChar(name)
    let panels = c.panels as PanelConfig[] | undefined
    let heights = c.panelHeights

    // One-time migration from the old localStorage keys.
    if (!panels) {
      const legacy = readLegacy<PanelConfig[]>(panelsKey(name))
      if (legacy) {
        panels = legacy
        void window.dr.settings.patchChar(name, { panels: legacy })
        try {
          localStorage.removeItem(panelsKey(name))
        } catch {
          /* ignore */
        }
      }
    }
    if (!heights) {
      const legacy = readLegacy<Record<string, number>>(heightsKey(name))
      if (legacy) {
        heights = legacy
        void window.dr.settings.patchChar(name, { panelHeights: legacy })
        try {
          localStorage.removeItem(heightsKey(name))
        } catch {
          /* ignore */
        }
      }
    }
    return { panels: reconcilePanels(panels), heights: heights ?? {} }
  } catch {
    return { panels: DEFAULT_PANELS, heights: {} }
  }
}

function savePanels(name: string, panels: PanelConfig[]) {
  void window.dr.settings.patchChar(name, { panels })
}

function saveHeights(name: string, heights: Record<string, number>) {
  void window.dr.settings.patchChar(name, { panelHeights: heights })
}

// ── Drag-to-reorder ────────────────────────────────────────────────────────────
// Panels are reordered by dragging a card's header. HTML5 drag-and-drop rather
// than a mousemove handler (which is what the resize grips use): the browser owns
// the drag ghost and the cancel/escape path, so a drag can't get wedged if the
// pointer leaves the window mid-gesture.
//
// The list does NOT shuffle live under the cursor. Panels are tall and
// user-resizable, so re-ordering on every dragover made the sidebar leap around
// and scroll out from under the drag. Instead a line marks the edge the card will
// land on, and the move is committed once on drop.
//
// A private MIME type identifies our own drags, so dragging text, a file, or a
// link over the sidebar doesn't light up drop indicators.
const REORDER_MIME = 'application/x-magiloom-panel'
const isReorderDrag = (e: React.DragEvent) => e.dataTransfer.types.includes(REORDER_MIME)

interface PanelDrag {
  dragging: boolean
  dropEdge: 'top' | 'bottom' | null
  /** clientY of the grab, so edge auto-scroll starts from a real position. */
  onStart: (clientY: number) => void
  onEnd: () => void
  onOver: (below: boolean, clientY: number) => void
  onDrop: () => void
}

// ── Single panel ───────────────────────────────────────────────────────────────
function Panel({
  config,
  children,
  onToggle,
  onClear,
  popped = false,
  leaves = false,
  onPopout,
  height,
  onResizeBottom,
  onResizeTop,
  drag,
}: {
  config: PanelConfig
  children: React.ReactNode
  onToggle: () => void
  onClear?: () => void
  /** Its pop-out window is open (flips the header icon to "put it back"). */
  popped?: boolean
  /** …and the panel itself went with it — the card stays as a placeholder so the
   *  layout keeps its slot. False for a pop-out that's a different, bigger view. */
  leaves?: boolean
  onPopout?: () => void
  height: number | null
  onResizeBottom: (h: number) => void
  onResizeTop?: (delta: number) => void
  drag?: PanelDrag
}) {
  const [collapsed, setCollapsed] = useState(false)
  const [ctxMenu, setCtxMenu] = useState<{ x: number; y: number } | null>(null)
  useEscapeKey(() => setCtxMenu(null), !!ctxMenu)
  const bodyRef = useRef<HTMLDivElement>(null)

  const dragMode = useRef<'top' | 'bottom' | null>(null)
  const startY = useRef(0)
  const startH = useRef(0)
  const onBottomCb = useRef(onResizeBottom)
  const onTopCb = useRef(onResizeTop)
  useEffect(() => {
    onBottomCb.current = onResizeBottom
  }, [onResizeBottom])
  useEffect(() => {
    onTopCb.current = onResizeTop
  }, [onResizeTop])

  const beginDrag = (mode: 'top' | 'bottom', e: React.MouseEvent) => {
    e.preventDefault()
    dragMode.current = mode
    startY.current = e.clientY
    startH.current = bodyRef.current?.clientHeight ?? 120
    document.body.style.cursor = 'ns-resize'
    document.body.style.userSelect = 'none'
  }

  useEffect(() => {
    const onMove = (e: MouseEvent) => {
      if (!dragMode.current) return
      if (dragMode.current === 'bottom') {
        const newH = Math.max(48, startH.current + (e.clientY - startY.current))
        onBottomCb.current(newH)
      } else {
        const delta = e.clientY - startY.current
        startY.current = e.clientY
        onTopCb.current?.(delta)
      }
    }
    const onUp = () => {
      if (!dragMode.current) return
      dragMode.current = null
      document.body.style.cursor = ''
      document.body.style.userSelect = ''
    }
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
    return () => {
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
    }
  }, [])

  return (
    <div
      className={'panel-card' + (drag?.dragging ? ' panel-card-dragging' : '')}
      data-panel-id={config.id}
      data-drop={drag?.dropEdge ?? undefined}
      onDragOver={
        drag &&
        (e => {
          if (!isReorderDrag(e)) return
          e.preventDefault()
          e.dataTransfer.dropEffect = 'move'
          // Which half of the card the cursor is in decides whether the dragged panel
          // lands above or below this one.
          const r = e.currentTarget.getBoundingClientRect()
          drag.onOver(e.clientY > r.top + r.height / 2, e.clientY)
        })
      }
      onDrop={
        drag &&
        (e => {
          if (!isReorderDrag(e)) return
          e.preventDefault()
          drag.onDrop()
        })
      }
    >
      {onResizeTop && (
        // A mouse-only affordance (the panel's height has no keyboard control), so
        // it's hidden from assistive tech rather than announced as something it isn't.
        <div
          className="panel-resize-handle panel-resize-handle-top"
          aria-hidden="true"
          onMouseDown={e => beginDrag('top', e)}
          data-tooltip="Drag to resize"
        />
      )}
      <div
        className="panel-header"
        // The header is the grab handle. Its own drag image (a title bar) is the
        // right ghost, so we don't override it with the whole — possibly very
        // tall — card.
        draggable={!!drag}
        onDragStart={
          drag &&
          (e => {
            e.dataTransfer.effectAllowed = 'move'
            e.dataTransfer.setData(REORDER_MIME, config.id)
            drag.onStart(e.clientY)
          })
        }
        onDragEnd={drag?.onEnd}
        onDoubleClick={() => setCollapsed(c => !c)}
        onContextMenu={
          onClear
            ? e => {
                e.preventDefault()
                setCtxMenu({ x: e.clientX, y: e.clientY })
              }
            : undefined
        }
      >
        <span className="panel-title" data-tooltip={drag ? 'Drag to reorder · double-click to collapse' : undefined}>
          {config.label}
        </span>
        <div className="panel-header-actions">
          {onPopout && (
            <PopoutButton
              className="panel-collapse-btn"
              popped={popped}
              onClick={onPopout}
              label={popped ? 'Put it back in the sidebar' : 'Open in its own window'}
            />
          )}
          <Tooltip text={collapsed ? 'Expand' : 'Collapse'}>
            <button className="panel-collapse-btn" onClick={() => setCollapsed(c => !c)}>
              {collapsed ? '▸' : '▾'}
            </button>
          </Tooltip>
          <Tooltip text="Hide panel">
            <button className="panel-collapse-btn panel-hide-btn" onClick={onToggle}>
              ×
            </button>
          </Tooltip>
        </div>
      </div>
      {ctxMenu && (
        <>
          <div className="panel-ctx-backdrop" role="presentation" onClick={() => setCtxMenu(null)} />
          <div className="panel-ctx-menu" role="menu" style={{ top: ctxMenu.y, left: ctxMenu.x }}>
            <div
              className="panel-ctx-item"
              role="menuitem"
              tabIndex={0}
              onClick={() => {
                onClear?.()
                setCtxMenu(null)
              }}
              onKeyDown={onActivateKey(() => {
                onClear?.()
                setCtxMenu(null)
              })}
            >
              Clear
            </div>
          </div>
        </>
      )}
      {!collapsed && leaves && (
        <div className="panel-content panel-popped-stub">
          <span>Open in its own window.</span>
          <button className="panel-btn" onClick={onPopout}>
            Bring it back
          </button>
        </div>
      )}
      {!collapsed && !leaves && (
        <>
          <div
            ref={bodyRef}
            className="panel-content panel-content-scroll"
            style={height !== null ? { height, maxHeight: 'none', overflowY: 'auto' } : { maxHeight: 220, overflowY: 'auto' }}
          >
            {children}
          </div>
          <div className="panel-resize-handle" aria-hidden="true" onMouseDown={e => beginDrag('bottom', e)} data-tooltip="Drag to resize" />
        </>
      )}
    </div>
  )
}

// ── Popped-out panel ───────────────────────────────────────────────────────────
// The same React subtree, portalled into a real window (see useDetachedWindow), so a
// popped panel reads the same atoms and stays live with no IPC. Closing the window
// puts the panel back in the sidebar.
function PanelWindow({
  label,
  onClose,
  popout,
  children,
}: {
  label: string
  onClose: () => void
  popout: PanelPopout | null
  children: React.ReactNode
}) {
  const host = useDetachedWindow(true, {
    title: `L4NT3RN — ${label}`,
    features: `popup=yes,width=${popout?.width ?? 440},height=${popout?.height ?? 620}`,
    onClose,
  })
  if (!host) return null
  return createPortal(
    <div className="panel-window">
      {popout ? (
        // A full view brings its own layout and scrolling.
        <div className="panel-window-full">{popout.node}</div>
      ) : (
        /* Same classes as the sidebar card's body: ScrollPanel scrolls its parent, and
           the sticky blocks (exp-rested) are offset against this padding. */
        <div className="panel-content panel-content-scroll panel-window-body">{children}</div>
      )}
      {/* data-tooltip is delegated off a document, and this is a different one. */}
      <GlobalTooltip doc={host.ownerDocument} />
    </div>,
    host,
  )
}

// ── Panel icon rail ─────────────────────────────────────────────────────────────
// A narrow full-height rail beside the sidebar with one icon per open panel.
// Clicking an icon scrolls that panel into view. The conversation icon shows an
// unread dot when new lines arrive while its panel is off-screen; the dot clears
// once the panel scrolls back into view (by click or manual scroll).
// Each panel button draws its glyph from Icons.tsx (see the "Panel rail glyphs"
// section there). These replaced per-panel JPEGs in public/panels: a full
// illustration cover-cropped into a 42px tile is unreadable, can't follow the
// theme, and the art we had carried a generator watermark. currentColor SVG fixes
// all three. A panel with no entry here falls back to its capital initial.
const RAIL_ICONS: Partial<Record<PanelId, (p: { size?: number }) => React.ReactElement>> = {
  room: IconPanelRoom,
  map: IconPanelMap,
  sky: IconPanelSky,
  body: IconPanelBody,
  experience: IconPanelExperience,
  spells: IconPanelSpells,
  combat: IconPanelCombat,
  atmo: IconPanelAtmo,
  conversation: IconPanelConversation,
  thoughts: IconPanelThoughts,
  messages: IconPanelMessages,
  inventory: IconPanelInventory,
  wealth: IconPanelWealth,
  deaths: IconPanelDeaths,
  connections: IconPanelConnections,
  scripts: IconPanelScripts,
}

function RailIcon({ id, label }: { id: PanelId; label: string }) {
  const Glyph = RAIL_ICONS[id]
  if (!Glyph) return <span className="panel-rail-icon">{label.charAt(0).toUpperCase()}</span>
  return <Glyph size={22} />
}

function PanelRail({
  panels,
  scrollRef,
  onSelect,
  openPanel,
  onManage,
  manageBtnRef,
}: {
  panels: PanelConfig[] // visible panels, in order
  scrollRef: React.RefObject<HTMLDivElement | null> // the .panel-sidebar-scroll container
  onSelect: (id: PanelId) => void // desktop: scroll to it; mobile: open overlay
  openPanel: PanelId | null // mobile: which panel overlay is open
  onManage: () => void // open the add/remove-panels manager
  manageBtnRef: React.RefObject<HTMLButtonElement | null> // anchors the manager popup
}) {
  const isMobile = useIsMobile()
  const convCount = useAtomValue(convLinesAtom).length
  const [convUnread, setConvUnread] = useState(false)
  const convVisibleRef = useRef(true)
  const prevCount = useRef(convCount)
  const ids = panels.map(p => p.id).join(',')

  // Desktop: track whether the conversation panel is on-screen within the scroll
  // area (re-attaches only when the panel set changes). Skipped on mobile, where
  // the sidebar is hidden and the observer can't fire.
  useEffect(() => {
    if (isMobile) return
    const root = scrollRef.current
    const target = root?.querySelector('[data-panel-id="conversation"]')
    if (!root || !target) {
      convVisibleRef.current = false
      return
    }
    const io = new IntersectionObserver(
      ([entry]) => {
        if (!entry) return
        convVisibleRef.current = entry.isIntersecting
        if (entry.isIntersecting) setConvUnread(false)
      },
      { root, threshold: 0.3 },
    )
    io.observe(target)
    return () => io.disconnect()
  }, [ids, scrollRef, isMobile])

  // Mobile: the conversation "panel" is an overlay — count it visible only while
  // open, so unread accrues when it's closed and clears when opened.
  useEffect(() => {
    if (!isMobile) return
    const open = openPanel === 'conversation'
    convVisibleRef.current = open
  }, [isMobile, openPanel])
  const [convSeen, setConvSeen] = useState({ isMobile, openPanel })
  if (convSeen.isMobile !== isMobile || convSeen.openPanel !== openPanel) {
    setConvSeen({ isMobile, openPanel })
    if (isMobile && openPanel === 'conversation') setConvUnread(false)
  }

  // A new conversation line while the panel is off-screen → show the dot.
  useEffect(() => {
    if (convCount > prevCount.current && !convVisibleRef.current) setConvUnread(true)
    prevCount.current = convCount
  }, [convCount])

  const select = (id: PanelId) => {
    if (id === 'conversation') setConvUnread(false)
    onSelect(id)
  }

  // "Update available" indicator for updates found WHILE RUNNING (a background poll,
  // or the web build's foreground version-check) — these land in the rail. An update
  // found by the desktop's initial launch check goes to the title bar instead (see
  // App's UpdateIcon), so it's filtered out here by `fromLaunch`. Click → apply.
  const [updateReady, setUpdateReady] = useState(false)
  useEffect(
    () =>
      window.dr.updater.onReady(info => {
        if (!info?.fromLaunch) setUpdateReady(true)
      }),
    [],
  )

  return (
    <nav className="panel-rail">
      {panels.map(p => (
        <Tooltip key={p.id} text={p.label} placement="left">
          <span className="panel-rail-slot">
            {/* data-panel drives the per-panel glyph hue in sidebar-panels.css. */}
            <button className="panel-rail-btn" data-panel={p.id} onClick={() => select(p.id)} aria-label={p.label}>
              <RailIcon id={p.id} label={p.label} />
            </button>
            {/* Outside the (overflow-hidden) button so it sits on top of the edge,
                like the character avatar's status dot. */}
            {p.id === 'conversation' && convUnread && <span className="panel-rail-dot" />}
            {p.id === 'messages' && <MessagesRailBadge />}
          </span>
        </Tooltip>
      ))}
      {/* The "add" button — opens the add/remove-panels manager. Always
          present, so panels can be re-added even when none are showing (and it works
          on mobile, where the sidebar header is hidden). */}
      <Tooltip text="Add or remove panels" placement="left">
        <span className="panel-rail-slot">
          <button ref={manageBtnRef} className="panel-rail-btn panel-rail-add" onClick={onManage} aria-label="Add or remove panels">
            <svg className="panel-rail-add-icon" viewBox="0 0 24 24" width="22" height="22" fill="currentColor" aria-hidden="true">
              <path
                fillRule="evenodd"
                clipRule="evenodd"
                d="M12 2.25c-5.385 0-9.75 4.365-9.75 9.75s4.365 9.75 9.75 9.75 9.75-4.365 9.75-9.75S17.385 2.25 12 2.25Zm.75 6.75a.75.75 0 0 0-1.5 0v2.25H9a.75.75 0 0 0 0 1.5h2.25V15a.75.75 0 0 0 1.5 0v-2.25H15a.75.75 0 0 0 0-1.5h-2.25V9Z"
              />
            </svg>
          </button>
        </span>
      </Tooltip>
      {/* Update available — pinned to the very bottom of the rail on every platform.
          Click to apply: reload (web/PWA) or restart-and-install (desktop). */}
      {updateReady && (
        <Tooltip text="Update available — click to apply" placement="left">
          <span className="panel-rail-slot panel-rail-update-slot">
            <button
              className="panel-rail-btn panel-rail-update"
              onClick={() => window.dr.updater.install()}
              aria-label="Update available — click to apply"
            >
              <IconArrowDownTray size={20} />
            </button>
          </span>
        </Tooltip>
      )}
    </nav>
  )
}

// ── Panel manager popup ────────────────────────────────────────────────────────
function PanelManager({
  panels,
  onToggle,
  onClose,
  anchorRef,
}: {
  panels: PanelConfig[]
  onToggle: (id: PanelId) => void
  onClose: () => void
  anchorRef: React.RefObject<HTMLButtonElement | null>
}) {
  const popupRef = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState<{ top: number; right: number } | null>(null)
  useEscapeKey(onClose)
  // Position it left of the add button, opening upward by default (the button sits at
  // the bottom of the rail). But the menu lists ALL panels at a fixed height, so with
  // a short rail the button is high and opening straight up would clip off the top —
  // measure the menu and clamp its top into the viewport so it's always fully visible,
  // anchored as close to the button as the space allows. useLayoutEffect positions it
  // before paint, so there's no flash at the wrong spot.
  useLayoutEffect(() => {
    const el = anchorRef.current,
      pop = popupRef.current
    if (!el || !pop) return
    const r = el.getBoundingClientRect()
    const margin = 8
    const h = pop.offsetHeight
    const right = window.innerWidth - r.left + 6
    // Preferred: popup bottom just above the button (open up); clamp within the screen.
    const top = Math.max(margin, Math.min(r.top - 6 - h, window.innerHeight - h - margin))
    setPos({ top, right })
  }, [anchorRef, panels.length])

  return (
    <>
      <div className="panel-manager-backdrop" role="presentation" onClick={onClose} />
      <div
        ref={popupRef}
        className="panel-manager-popup"
        style={{
          right: pos?.right ?? 0,
          top: pos?.top ?? 0,
          visibility: pos ? 'visible' : 'hidden', // hide until measured/placed
        }}
      >
        <div className="panel-manager-title">Panels</div>
        {/* Sorted by label so this menu reads the same for every character/client,
            regardless of each one's saved panel order (reconcilePanels appends newly
            added panels at the end). Toggling is by id, so ordering here is display-
            only — the rail and stacking order are unaffected. */}
        {[...panels]
          .sort((a, b) => a.label.localeCompare(b.label))
          .map(p => (
            <label key={p.id} className="panel-manager-item">
              <input type="checkbox" checked={p.visible} onChange={() => onToggle(p.id)} />
              {p.label}
            </label>
          ))}
      </div>
    </>
  )
}

// ── Main sidebar ───────────────────────────────────────────────────────────────
export function PanelSidebar({
  renderPanel,
  renderPopout,
  getClearFn,
  sidebarWidth,
  charName = '',
  footer,
}: {
  renderPanel: (id: PanelId) => React.ReactNode
  /** A panel's pop-out when it's a different view from the panel; null → the panel itself. */
  renderPopout?: (id: PanelId) => PanelPopout | null
  getClearFn?: (id: PanelId) => (() => void) | undefined
  sidebarWidth?: number | null
  charName?: string
  footer?: React.ReactNode // docked at the bottom of the sidebar (e.g. status bar)
}) {
  const [panels, setPanels] = useState<PanelConfig[]>(DEFAULT_PANELS)
  const [heights, setHeights] = useState<Record<string, number>>({})
  const [showManager, setShowManager] = useState(false)
  const managerBtnRef = useRef<HTMLButtonElement>(null)
  const scrollRef = useRef<HTMLDivElement>(null)

  // Load this character's layout (async, from settings.json) when the active
  // character changes. charRef tracks whose layout is loaded so the persist
  // effects always write to the right character (never the previous one's under
  // the new name). loadedRef gates persistence until the async load lands, so the
  // initial default state can't overwrite stored data.
  const charRef = useRef(charName)
  const loadedRef = useRef(false)
  useEffect(() => {
    charRef.current = charName
    loadedRef.current = false
    let cancelled = false
    void loadPanelLayout(charName).then(({ panels, heights }) => {
      if (cancelled) return
      setPanels(panels)
      setHeights(heights)
      loadedRef.current = true
    })
    return () => {
      cancelled = true
    }
  }, [charName])

  useEffect(() => {
    if (loadedRef.current) savePanels(charRef.current, panels)
  }, [panels])
  useEffect(() => {
    if (loadedRef.current) saveHeights(charRef.current, heights)
  }, [heights])

  const togglePanel = useCallback((id: PanelId) => {
    setPanels(prev => prev.map(p => (p.id === id ? { ...p, visible: !p.visible } : p)))
  }, [])

  // Which panels are in their own window. Session-only on purpose: reopening windows
  // at launch would trip the browser's popup blocker on the web build.
  const [popped, setPopped] = useState<ReadonlySet<PanelId>>(new Set())
  const togglePopped = useCallback((id: PanelId) => {
    setPopped(prev => {
      const next = new Set(prev)
      if (!next.delete(id)) next.add(id)
      return next
    })
  }, [])
  // Not a toggle: a closed window can be reported twice (beforeunload and the poll in
  // useDetachedWindow), and toggling on the second report would pop it straight back.
  const unpop = useCallback((id: PanelId) => {
    setPopped(prev => {
      if (!prev.has(id)) return prev
      const next = new Set(prev)
      next.delete(id)
      return next
    })
  }, [])

  const setHeight = useCallback((id: string, h: number) => {
    setHeights(prev => ({ ...prev, [id]: h }))
  }, [])

  // ── Reorder ──────────────────────────────────────────────────────────────────
  // `dragId` is the panel being dragged; `dropAt` is the card it's hovering and
  // which of that card's edges it will land on. Both clear on drop or on a
  // cancelled drag. The new order persists through the same setPanels → savePanels
  // effect as a show/hide, so it lands in the character's settings.json.
  const [dragId, setDragId] = useState<PanelId | null>(null)
  const [dropAt, setDropAt] = useState<{ id: PanelId; below: boolean } | null>(null)
  const dragY = useRef(0)

  // Move `from` to the near side of `to` within the FULL panel list — not within
  // the visible subset — so a hidden panel keeps its place in the saved layout
  // instead of being dragged to the end of it.
  const movePanel = useCallback((from: PanelId, to: PanelId, below: boolean) => {
    setPanels(prev => {
      const i = prev.findIndex(p => p.id === from)
      if (i < 0 || from === to) return prev
      const next = prev.slice()
      const moved = next.splice(i, 1)[0]!
      // Re-find the target AFTER the removal: its index shifts by one whenever the
      // dragged panel was above it.
      const at = next.findIndex(p => p.id === to)
      if (at < 0) return prev
      next.splice(at + (below ? 1 : 0), 0, moved)
      return next
    })
  }, [])

  const endDrag = useCallback(() => {
    setDragId(null)
    setDropAt(null)
  }, [])
  const commitDrop = useCallback(() => {
    if (dragId && dropAt) movePanel(dragId, dropAt.id, dropAt.below)
    endDrag()
  }, [dragId, dropAt, movePanel, endDrag])

  // Auto-scroll when the drag nears either end of the sidebar. Chromium doesn't
  // scroll a nested container for an HTML5 drag, and dragover stops firing when the
  // pointer holds still — so this runs off rAF for as long as a drag is live, using
  // the last position the cards or the scroller reported.
  //
  // Two things keep it from running away with the list, which is what made reorder
  // look broken: dragY is SEEDED from the grab (it used to start at 0, i.e. above
  // the viewport, so every drag opened by flinging the sidebar to the top at full
  // speed — and the card you were holding slid under the cursor, which reads as its
  // own no-op drop target), and the speed ramps with how far into the edge zone the
  // pointer actually is instead of being a flat jump per frame.
  useEffect(() => {
    if (!dragId) return
    const EDGE = 48,
      SPEED = 10
    let raf = 0
    const step = () => {
      const el = scrollRef.current
      if (el) {
        const r = el.getBoundingClientRect()
        const up = EDGE - (dragY.current - r.top) // >0 once inside the top zone
        const dn = EDGE - (r.bottom - dragY.current) // >0 once inside the bottom zone
        // Only while the pointer is actually over the scroller vertically — off
        // either end it's on its way out of the sidebar, not asking to scroll.
        if (up > 0 && up <= EDGE) el.scrollTop -= SPEED * (up / EDGE)
        else if (dn > 0 && dn <= EDGE) el.scrollTop += SPEED * (dn / EDGE)
      }
      raf = requestAnimationFrame(step)
    }
    raf = requestAnimationFrame(step)
    return () => cancelAnimationFrame(raf)
  }, [dragId])

  const panelDrag = useCallback(
    (id: PanelId): PanelDrag => ({
      dragging: dragId === id,
      dropEdge: dropAt?.id === id ? (dropAt.below ? 'bottom' : 'top') : null,
      onStart: (clientY: number) => {
        dragY.current = clientY
        setDragId(id)
      },
      onEnd: endDrag,
      onOver: (below, clientY) => {
        dragY.current = clientY
        // Hovering the card being dragged isn't a target — dropping there is a no-op,
        // so clear the indicator rather than leave one pointing at the last card.
        if (dragId === id) {
          setDropAt(null)
          return
        }
        // Same edge as last frame → return the previous object so the (very frequent)
        // dragover events don't each cost a re-render.
        setDropAt(prev => (prev && prev.id === id && prev.below === below ? prev : { id, below }))
      },
      onDrop: commitDrop,
    }),
    [dragId, dropAt, endDrag, commitDrop],
  )

  const visible = panels.filter(p => p.visible)

  // On mobile the panel list is hidden and a rail tap opens the panel as an
  // overlay; on desktop it scrolls the panel into view within the sidebar.
  const isMobile = useIsMobile()
  const [mobilePanel, setMobilePanel] = useState<PanelId | null>(null)
  const selectPanel = useCallback(
    (id: PanelId) => {
      if (isMobile) {
        setMobilePanel(id)
        return
      }
      scrollRef.current?.querySelector(`[data-panel-id="${id}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    },
    [isMobile],
  )
  const mobileCfg = mobilePanel ? visible.find(p => p.id === mobilePanel) : undefined
  useEscapeKey(() => setMobilePanel(null), !!mobileCfg)

  return (
    <div className="panel-sidebar-wrap" style={sidebarWidth && !isMobile ? { width: sidebarWidth, flex: 'none' } : {}}>
      <aside className="panel-sidebar">
        <div
          className="panel-sidebar-scroll"
          ref={scrollRef}
          // Keeps the auto-scroll fed while the cursor is over the gaps between
          // cards (or past the last one), where no card's own dragover fires.
          onDragOver={e => {
            if (!isReorderDrag(e)) return
            e.preventDefault()
            dragY.current = e.clientY
          }}
          onDrop={e => {
            if (!isReorderDrag(e)) return
            e.preventDefault()
            commitDrop()
          }}
        >
          {/* Mobile hides this whole column (see mobile.css) and opens panels as sheets
            instead — but `display: none` only stops PAINT, so every panel stayed
            mounted and live behind it. That meant a phone ran two copies of whatever
            panel was open (the hidden card and the sheet), and each copy ran its own
            background work: two Scripts panels asking Lich `;list` on the same tick is
            exactly why the second reply ended up in the game output. Don't build them. */}
          {!isMobile &&
            visible.map((panel, i) => {
              // Only a panel that pops out as ITSELF leaves the sidebar while it's out.
              const isOut = popped.has(panel.id)
              const leaves = isOut && !renderPopout?.(panel.id)
              return (
                <Panel
                  key={panel.id}
                  config={panel}
                  height={heights[panel.id] ?? null}
                  onResizeBottom={h => setHeight(panel.id, h)}
                  onResizeTop={
                    i > 0
                      ? delta => {
                          const prevId = visible[i - 1]!.id
                          setHeights(prev => ({
                            ...prev,
                            [prevId]: Math.max(48, (prev[prevId] ?? 220) + delta),
                          }))
                        }
                      : undefined
                  }
                  onToggle={() => togglePanel(panel.id)}
                  onClear={getClearFn?.(panel.id)}
                  popped={isOut}
                  leaves={leaves}
                  onPopout={() => togglePopped(panel.id)}
                  drag={isMobile ? undefined : panelDrag(panel.id)}
                >
                  {leaves ? null : renderPanel(panel.id)}
                </Panel>
              )
            })}
          {visible.length === 0 && (
            <div className="panel-sidebar-empty">
              No panels — click the <strong>+</strong> in the rail to add some.
            </div>
          )}
        </div>
        {footer && <div className="panel-sidebar-footer">{footer}</div>}
      </aside>
      <PanelRail
        panels={visible}
        scrollRef={scrollRef}
        onSelect={selectPanel}
        openPanel={mobilePanel}
        onManage={() => setShowManager(v => !v)}
        manageBtnRef={managerBtnRef}
      />
      {/* Rendered at the wrap level (not inside the aside, which is display:none on
          mobile) so the manager popup works on mobile too. */}
      {showManager && (
        <PanelManager panels={panels} onToggle={togglePanel} onClose={() => setShowManager(false)} anchorRef={managerBtnRef} />
      )}
      {/* Hiding a panel closes its window too: it's filtered out of `visible`. */}
      {!isMobile &&
        visible
          .filter(p => popped.has(p.id))
          .map(p => (
            <PanelWindow key={p.id} label={p.label} onClose={() => unpop(p.id)} popout={renderPopout?.(p.id) ?? null}>
              {renderPanel(p.id)}
            </PanelWindow>
          ))}
      {mobileCfg && (
        <div className="panel-mobile-overlay" role="presentation" onClick={e => e.target === e.currentTarget && setMobilePanel(null)}>
          <div className="panel-mobile-sheet">
            <div className="panel-mobile-head">
              <span className="panel-title">{mobileCfg.label}</span>
              <button className="modal-close" aria-label="Close" onClick={() => setMobilePanel(null)}>
                ×
              </button>
            </div>
            <div className="panel-mobile-body">{renderPanel(mobileCfg.id)}</div>
          </div>
        </div>
      )}
    </div>
  )
}
