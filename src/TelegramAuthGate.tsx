import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { AppIdentityContext, type AppIdentity } from './AppIdentity'
import { isSupabaseConfigured, supabase } from './lib/supabase'
import { initializeTelegramWebApp } from './lib/telegram'
import { activityRepository } from './repositories/activity.repository'
import { DEFAULT_CURRENCY, type Currency } from './types/currency'

type VerifiedTelegramUser = {
  id: string
  telegramUserId: number
  username?: string
  firstName?: string
  lastName?: string
  displayName?: string | null
  currency?: Currency
}

type AuthMode = 'telegram' | 'browser-dev'

type AuthState =
  | { status: 'loading' }
  | { status: 'verified'; mode: AuthMode; user: VerifiedTelegramUser; authUserId: string }
  | { status: 'error' }

type VerificationResponse = { ok: true; user: VerifiedTelegramUser }

let appOpenTracked = false

function TelegramAuthGate({ children }: { children: ReactNode }) {
  const [authState, setAuthState] = useState<AuthState>({ status: 'loading' })
  const [attempt, setAttempt] = useState(0)
  const [profileName, setProfileName] = useState('')
  const [profileError, setProfileError] = useState<string | null>(null)
  const [isSavingProfile, setIsSavingProfile] = useState(false)

  useEffect(() => {
    if (!isSupabaseConfigured) return
    let active = true
    const webApp = initializeTelegramWebApp()

    const verify = async () => {
      setAuthState({ status: 'loading' })
      const { data: sessionData, error: sessionError } = await supabase.auth.getSession()
      if (sessionError) {
        if (active) setAuthState({ status: 'error' })
        return
      }

      let session = sessionData.session
      if (!session) {
        const { data: anonymousData, error: anonymousError } = await supabase.auth.signInAnonymously()
        if (anonymousError || !anonymousData.session) {
          if (active) setAuthState({ status: 'error' })
          return
        }
        session = anonymousData.session
      }

      const mode: AuthMode = webApp?.initData ? 'telegram' : 'browser-dev'
      if (mode === 'browser-dev' && !import.meta.env.DEV) {
        if (active) setAuthState({ status: 'error' })
        return
      }

      const { data, error } = await supabase.functions.invoke<VerificationResponse>('verify-telegram', {
        body: mode === 'telegram' ? { initData: webApp?.initData } : { devBootstrap: true },
        headers: { Authorization: `Bearer ${session.access_token}` },
      })
      if (!active) return
      if (error || !data?.ok) {
        if (import.meta.env.DEV) console.warn('Telegram launch verification failed')
        setAuthState({ status: 'error' })
        return
      }
      setProfileName(data.user.displayName ?? data.user.firstName ?? '')
      setAuthState({ status: 'verified', mode, user: data.user, authUserId: session.user.id })
      if (!appOpenTracked) {
        appOpenTracked = true
        void activityRepository.track('app_open')
      }
    }

    void verify()
    return () => { active = false }
  }, [attempt])

  const saveProfile = async (event: FormEvent) => {
    event.preventDefault()
    if (authState.status !== 'verified' || isSavingProfile) return
    const name = profileName.trim()
    if (!name || name.length > 100) {
      setProfileError('Введите имя не длиннее 100 символов')
      return
    }

    setIsSavingProfile(true)
    setProfileError(null)
    try {
      const webApp = initializeTelegramWebApp()
      const { data: sessionData, error: sessionError } = await supabase.auth.getSession()
      if (sessionError || !sessionData.session) throw new Error('Missing Supabase session')

      const { data, error } = await supabase.functions.invoke<VerificationResponse>('verify-telegram', {
        body: authState.mode === 'telegram'
          ? { initData: webApp?.initData, profileName: name }
          : { devBootstrap: true, profileName: name },
        headers: { Authorization: `Bearer ${sessionData.session.access_token}` },
      })
      if (error || !data?.ok || !data.user.displayName) throw new Error('Profile update failed')

      setProfileName(data.user.displayName)
      setAuthState({ ...authState, user: data.user })
    } catch {
      setProfileError('Не удалось сохранить имя')
    } finally {
      setIsSavingProfile(false)
    }
  }

  const setCurrency = async (currency: Currency) => {
    if (authState.status !== 'verified') throw new Error('App identity is unavailable')
    const { data, error } = await supabase
      .from('app_users')
      .update({ currency })
      .eq('id', authState.user.id)
      .select('currency')
      .single()
    if (error || !data) throw error ?? new Error('Currency update failed')
    setAuthState((current) => current.status === 'verified'
      ? { ...current, user: { ...current.user, currency: data.currency as Currency } }
      : current)
  }

  if (!isSupabaseConfigured) {
    return (
      <main className="telegram-auth-state" role="alert">
        <strong>Supabase не настроен</strong>
        <p>Заполните VITE_SUPABASE_URL и VITE_SUPABASE_ANON_KEY в .env по инструкции в README и перезапустите приложение.</p>
      </main>
    )
  }

  if (authState.status === 'loading') {
    return <main className="telegram-auth-state" aria-live="polite"><span className="auth-loading-indicator" aria-hidden="true" /><strong>Открываем RaspberryPay</strong><p>Безопасно подтверждаем вход…</p></main>
  }

  if (authState.status === 'error') {
    return <main className="telegram-auth-state"><p>Не удалось подтвердить запуск через Telegram.</p><button type="button" onClick={() => setAttempt((value) => value + 1)}>Повторить</button></main>
  }

  if (!authState.user.displayName) {
    return (
      <main className="onboarding-page">
        <form className="onboarding-card" onSubmit={(event) => void saveProfile(event)}>
          <span className="onboarding-mark" aria-hidden="true">R</span>
          <div><h1>Как к вам обращаться?</h1><p>Это имя будет видно в RaspberryPay.</p></div>
          <label>Имя<input autoFocus maxLength={100} value={profileName} onChange={(event) => { setProfileName(event.target.value); setProfileError(null) }} autoComplete="name" /></label>
          {profileError && <p role="alert">{profileError}</p>}
          <button type="submit" disabled={isSavingProfile || !profileName.trim()}>{isSavingProfile ? 'Сохранение…' : 'Продолжить'}</button>
        </form>
      </main>
    )
  }

  const identity: AppIdentity = {
    appUserId: authState.user.id,
    authUserId: authState.authUserId,
    displayName: authState.user.displayName,
    telegramUsername: authState.user.username,
    mode: authState.mode,
    currency: authState.user.currency ?? DEFAULT_CURRENCY,
    setCurrency,
  }

  return <AppIdentityContext.Provider value={identity}>{children}</AppIdentityContext.Provider>
}

export default TelegramAuthGate
