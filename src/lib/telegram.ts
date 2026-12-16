export type TelegramWebAppUser = {
  id: number
  username?: string
  first_name?: string
  last_name?: string
}

export type TelegramInitDataUnsafe = {
  user?: TelegramWebAppUser
  auth_date?: number
  [key: string]: unknown
}

type TelegramWebApp = {
  initData: string
  initDataUnsafe: TelegramInitDataUnsafe
  ready: () => void
  expand: () => void
}

declare global {
  interface Window {
    Telegram?: { WebApp?: TelegramWebApp }
  }
}

export const getTelegramWebApp = () => window.Telegram?.WebApp ?? null

export const getTelegramInitData = () => getTelegramWebApp()?.initData ?? ''

// Display/debug only. Never use this value as an authenticated identity.
export const getTelegramInitDataUnsafe = () => getTelegramWebApp()?.initDataUnsafe ?? null

export const initializeTelegramWebApp = () => {
  const webApp = getTelegramWebApp()
  if (!webApp) return null
  try {
    webApp.ready()
    webApp.expand()
  } catch (error) {
    if (import.meta.env.DEV) console.warn('Telegram WebApp initialization failed', error)
  }
  return webApp
}
