import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.jsx'

import { clearLegacyCredentials } from './services/session'
import { wakeServer } from './services/api'

wakeServer()

clearLegacyCredentials()
createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
