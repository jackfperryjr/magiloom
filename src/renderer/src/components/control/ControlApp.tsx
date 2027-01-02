import { useEffect } from 'react'
import { Provider, useSetAtom } from 'jotai'
import { ErrorBoundary } from '../ui/ErrorBoundary'
import { GlobalTooltip } from '../ui/GlobalTooltip'
import { applyAppearance } from '../../lib/charSettings'
import { readControlAppearance } from '../../lib/controlWindow'
import { emptyDb } from '../../lib/mapModel'
import { seedFromDataset } from '../../lib/mapSeed'
import { mapDbAtom } from '../../store/map'
import { MissionControl } from './MissionControl'

import '../../styles/global.css'

function Standalone() {
  const setMap = useSetAtom(mapDbAtom)
  useEffect(() => {
    applyAppearance(readControlAppearance())
    document.title = 'Mission control · L4NT3RN'
    // The shipped map, for the cards' mini-maps. They simply aren't drawn until it's in.
    void seedFromDataset(emptyDb()).then(r => setMap(r.db))
  }, [setMap])
  return <MissionControl />
}

/** Mission control as a page of its own (src/web/main.tsx, `?control=1`): no game here. */
export default function ControlApp() {
  return (
    <ErrorBoundary name="Mission control" variant="app">
      <Provider>
        <Standalone />
        <GlobalTooltip />
      </Provider>
    </ErrorBoundary>
  )
}
