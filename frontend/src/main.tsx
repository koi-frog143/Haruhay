import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './shared/styles/base.css'
import App from './app/App.tsx'
import './shared/styles/HaruhayUI.css'
import './shared/styles/WebMotion.css'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
