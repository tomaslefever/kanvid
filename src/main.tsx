import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App.tsx'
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

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <StoreProvider>
      <App />
    </StoreProvider>
  </StrictMode>,
)
