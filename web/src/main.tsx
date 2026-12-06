import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import { setWorkerUrl } from 'maplibre-gl'
// MapLibre finds its worker with `new URL('./maplibre-gl-worker.mjs', import.meta.url)` built at run time, which Vite's
// build can't see, so the release build shipped without it: "Worker failed to load", and every map source that needs
// the worker (the card stacks) stayed empty while the globe itself drew (developer, 2026-12-03: "none of them appear on
// the map" on the live game). Importing the file with ?url makes Vite copy it and gives its address.
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url'
setWorkerUrl(workerUrl)
import App from './App.tsx'
import { LegalRoot } from './Legal.tsx'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
    <LegalRoot />
  </StrictMode>,
)
