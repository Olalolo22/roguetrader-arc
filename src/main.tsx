import { lazy, StrictMode, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import type { Hex } from 'viem'
import './index.css'
// The original Sui app is big, so it only loads when someone opens /total-recall.
const App = lazy(() => import('./App.tsx'))
import { CheckPage } from './arc/CheckPage.tsx'
import { HowPage } from './arc/HowPage.tsx'
import { RecordPage } from './arc/RecordPage.tsx'
import { ReplayPage } from './arc/ReplayPage.tsx'
import { VerifyPage } from './arc/VerifyPage.tsx'

function Route() {
  const path = window.location.pathname.replace(/\/+$/, '') || '/'
  const verify = path.match(/^\/verify\/(0x[0-9a-fA-F]{64})$/)
  if (verify) return <VerifyPage requestId={verify[1].toLowerCase() as Hex} />
  if (path === '/record') return <RecordPage />
  if (path === '/how') return <HowPage />
  if (path === '/replay') return <ReplayPage />
  if (path === '/total-recall')
    return (
      <Suspense fallback={null}>
        <App />
      </Suspense>
    ) // the original Sui/x402 version
  return <CheckPage />
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Route />
  </StrictMode>,
)
