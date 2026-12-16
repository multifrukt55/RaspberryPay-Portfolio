import { createContext, useContext } from 'react'
import type { Currency } from './types/currency'

export type AppIdentity = {
  appUserId: string
  authUserId: string
  displayName: string
  telegramUsername?: string
  mode: 'telegram' | 'browser-dev'
  currency: Currency
  setCurrency: (currency: Currency) => Promise<void>
}

export const AppIdentityContext = createContext<AppIdentity | null>(null)

export const useAppIdentity = () => {
  const identity = useContext(AppIdentityContext)
  if (!identity) throw new Error('App identity is unavailable')
  return identity
}
