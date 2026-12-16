import '@supabase/functions-js/edge-runtime.d.ts'
import { createClient } from 'npm:@supabase/supabase-js@2.112.0'
import {
  TelegramInitDataError,
  type VerifiedTelegramUser,
  verifyTelegramInitData,
} from '../_shared/telegram-init-data.ts'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

const json = (body: unknown, status = 200) => Response.json(body, { status, headers: corsHeaders })

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (request.method !== 'POST') return json({ ok: false, error: 'METHOD_NOT_ALLOWED' }, 405)

  const supabaseUrl = Deno.env.get('SUPABASE_URL')
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!supabaseUrl || !serviceRoleKey) {
    return json({ ok: false, error: 'SERVER_CONFIGURATION_ERROR' }, 500)
  }

  const authorization = request.headers.get('Authorization') ?? ''
  const accessToken = authorization.startsWith('Bearer ') ? authorization.slice(7) : ''
  if (!accessToken) return json({ ok: false, error: 'INVALID_SUPABASE_AUTH' }, 401)

  const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  })
  const { data: authData, error: authError } = await supabaseAdmin.auth.getUser(accessToken)
  if (authError || !authData.user || authData.user.is_anonymous !== true) {
    return json({ ok: false, error: 'INVALID_SUPABASE_AUTH' }, 401)
  }

  let body: { initData?: unknown; devBootstrap?: unknown; profileName?: unknown }
  try {
    body = await request.json()
  } catch {
    return json({ ok: false, error: 'INVALID_REQUEST' }, 400)
  }

  const profileName = body.profileName === undefined
    ? undefined
    : typeof body.profileName === 'string'
      ? body.profileName.trim()
      : ''
  if (profileName !== undefined && (!profileName || profileName.length > 100)) {
    return json({ ok: false, error: 'INVALID_PROFILE_NAME' }, 400)
  }

  if (body.devBootstrap === true) {
    const url = new URL(supabaseUrl)
    const isLocalSupabase = url.protocol === 'http:'
      && ['127.0.0.1', 'localhost', 'kong', 'host.docker.internal'].includes(url.hostname)
    if (!isLocalSupabase) return json({ ok: false, error: 'DEV_BOOTSTRAP_FORBIDDEN' }, 403)

    const uuidPrefix = authData.user.id.replaceAll('-', '').slice(0, 12)
    const telegramUserId = -(Number.parseInt(uuidPrefix, 16) || 1)
    const { data: appUser, error: persistenceError } = await supabaseAdmin
      .from('app_users')
      .upsert({
        telegram_user_id: telegramUserId,
        telegram_username: 'local-dev',
        telegram_first_name: 'Local',
        telegram_last_name: 'Development',
        auth_user_id: authData.user.id,
        updated_at: new Date().toISOString(),
        ...(profileName ? { display_name: profileName } : {}),
      }, { onConflict: 'auth_user_id' })
      .select('id, display_name, currency')
      .single()

    if (persistenceError || !appUser) {
      console.error('Local development user persistence failed')
      return json({ ok: false, error: 'USER_PERSISTENCE_ERROR' }, 500)
    }

    return json({
      ok: true,
      user: { id: appUser.id, telegramUserId, username: 'local-dev', firstName: 'Local', displayName: appUser.display_name, currency: appUser.currency },
    })
  }

  const botToken = Deno.env.get('TELEGRAM_BOT_TOKEN')
  if (!botToken) return json({ ok: false, error: 'SERVER_CONFIGURATION_ERROR' }, 500)

  let verifiedUser: VerifiedTelegramUser
  try {
    const initData = typeof body?.initData === 'string' ? body.initData : ''
    const configuredMaxAge = Number(Deno.env.get('TELEGRAM_INIT_DATA_MAX_AGE_SECONDS'))
    const maxAgeSeconds = Number.isFinite(configuredMaxAge) && configuredMaxAge > 0
      ? configuredMaxAge
      : 86_400
    verifiedUser = await verifyTelegramInitData(initData, botToken, maxAgeSeconds)
  } catch (error) {
    if (!(error instanceof TelegramInitDataError)) console.error('Telegram verification request failed')
    return json({ ok: false, error: 'INVALID_TELEGRAM_INIT_DATA' }, 401)
  }

  const { data: appUser, error: persistenceError } = await supabaseAdmin
    .from('app_users')
    .upsert({
      telegram_user_id: verifiedUser.telegramUserId,
      telegram_username: verifiedUser.username ?? null,
      telegram_first_name: verifiedUser.firstName ?? null,
      telegram_last_name: verifiedUser.lastName ?? null,
      auth_user_id: authData.user.id,
      updated_at: new Date().toISOString(),
      ...(profileName ? { display_name: profileName } : {}),
    }, { onConflict: 'telegram_user_id' })
    .select('id, display_name, currency')
    .single()

  if (persistenceError || !appUser) {
    console.error('Telegram user persistence failed')
    return json({ ok: false, error: persistenceError?.code === '23505' ? 'AUTH_IDENTITY_CONFLICT' : 'USER_PERSISTENCE_ERROR' }, persistenceError?.code === '23505' ? 409 : 500)
  }

  return json({ ok: true, user: { id: appUser.id, ...verifiedUser, displayName: appUser.display_name, currency: appUser.currency } })
})
