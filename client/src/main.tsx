import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './app/App'
import '@/shared/styles/globals.css'
import { initTheme } from '@/shared/lib/theme'
import { initLocale } from '@/shared/lib/i18n'

initTheme()
initLocale()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
