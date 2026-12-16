import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import TelegramAuthGate from './TelegramAuthGate'
import './index.css'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <TelegramAuthGate>
      <App />
    </TelegramAuthGate>
  </StrictMode>,
)
