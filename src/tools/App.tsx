import { Suspense, lazy, useEffect, useState } from 'react'
import { Analyzer } from './pages/Analyzer'
import { Planner } from './pages/Planner'

// The exp analyzer (circle checker) carries the per-guild requirement tables — every circle for every
// guild, which is most of the site's weight and useless to someone reading their logs.
// Lazily loaded so it's fetched only when that tab is opened.
const Circles = lazy(() => import('./pages/Circles').then(m => ({ default: m.Circles })))
// Same for the item cost analyzer: every microtrans event item ever listed, a couple of MB.
const ItemAnalyzer = lazy(() => import('./pages/ItemAnalyzer').then(m => ({ default: m.ItemAnalyzer })))

// Hash routing — GitHub Pages has no rewrite rules, so a real path would 404 on
// refresh or on a shared link. A handful of pages doesn't justify a router dependency.
const PAGES = [
  { id: 'log', label: 'Log Analyzer', el: () => <Analyzer /> },
  { id: 'tdp', label: 'TDP Analyzer', el: () => <Planner /> },
  { id: 'exp', label: 'Exp Analyzer', el: () => <Circles /> },
  { id: 'items', label: 'Item Cost Analyzer', el: () => <ItemAnalyzer /> },
] as const

type PageId = (typeof PAGES)[number]['id']

// Addresses from before the tabs were renamed (set 285). Bookmarks and shared links
// still use these, so they're rewritten in place to the new address, query included
// (#/analyzer?sample -> #/log?sample).
const LEGACY: Record<string, PageId> = {
  analyzer: 'log',
  planner: 'tdp',
  circles: 'exp',
}

function currentPage(): PageId {
  const [id, ...query] = location.hash.replace(/^#\/?/, '').split('?')
  const moved = id ? LEGACY[id] : undefined
  if (moved) {
    // replaceState doesn't fire hashchange and doesn't add a history entry.
    history.replaceState(null, '', `#/${[moved, ...query].join('?')}`)
    return moved
  }
  return PAGES.some(p => p.id === id) ? (id as PageId) : 'log'
}

export function App(): React.JSX.Element {
  const [page, setPage] = useState<PageId>(currentPage)

  useEffect(() => {
    const onHash = () => setPage(currentPage())
    addEventListener('hashchange', onHash)
    return () => removeEventListener('hashchange', onHash)
  }, [])

  // Keep the tab title honest — it's what a bookmark or a shared link shows.
  useEffect(() => {
    const label = PAGES.find(p => p.id === page)?.label ?? 'Tools'
    document.title = `${label} — L4NT3RN Tools`
  }, [page])

  const active = PAGES.find(p => p.id === page) ?? PAGES[0]

  return (
    <>
      <nav className="topbar">
        <div className="topbar-inner">
          <a className="brand" href="../">
            L4NT3RN
          </a>
          <div className="tabs">
            {PAGES.map(p => (
              <a key={p.id} className={`tab${p.id === page ? ' active' : ''}`} href={`#/${p.id}`}>
                {p.label}
              </a>
            ))}
          </div>
          <a className="tab" href="../play/?control=1">
            Mission control <small className="muted">(sign in)</small>
          </a>
          <a className="tab" href="../play/">
            Play →
          </a>
        </div>
      </nav>
      <div className="shell">
        <Suspense
          fallback={
            <p className="muted" style={{ padding: '40px 0' }}>
              Loading…
            </p>
          }
        >
          {active.el()}
        </Suspense>
      </div>
    </>
  )
}
