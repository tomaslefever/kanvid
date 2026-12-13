import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App.tsx'
import { Review } from './components/Review.tsx'
import './index.css'
import { StoreProvider } from './store.tsx'

// Un archivo soltado fuera de una zona que lo acepte no debe abrirse en la pestaña
// (el navegador saldría del panel). Las zonas válidas ya llamaron a preventDefault.
window.addEventListener('dragover', (e) => {
  if (!e.dataTransfer?.types.includes('Files') || e.defaultPrevented) return
  e.preventDefault()
  e.dataTransfer.dropEffect = 'none'
})
window.addEventListener('drop', (e) => {
  if (e.dataTransfer?.types.includes('Files')) e.preventDefault()
})

// /r/<token>: revisión pública para el cliente, sin sesión ni datos del panel.
const reviewToken = window.location.pathname.match(/^\/r\/(rv_[A-Za-z0-9_-]{32})\/?$/)?.[1]

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {reviewToken ? (
      <Review token={reviewToken} />
    ) : (
      <StoreProvider>
        <App />
      </StoreProvider>
    )}
  </StrictMode>,
)
