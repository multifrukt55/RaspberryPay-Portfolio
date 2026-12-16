import { spawn, spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'

const phoneMode = process.argv.includes('--phone')
const apiUrl = 'http://127.0.0.1:56321'

const loadLocalEnv = () => {
  if (!existsSync('.env')) return
  for (const line of readFileSync('.env', 'utf8').split(/\r?\n/)) {
    const match = line.match(/^([A-Z0-9_]+)=(.*)$/)
    if (match && process.env[match[1]] === undefined) process.env[match[1]] = match[2]
  }
}

loadLocalEnv()

const anonKey = process.env.VITE_SUPABASE_ANON_KEY
if (!anonKey?.trim() || process.env.VITE_SUPABASE_URL !== apiUrl) {
  console.error(`Для локального запуска укажите VITE_SUPABASE_URL=${apiUrl} и локальный VITE_SUPABASE_ANON_KEY в .env. См. README.`)
  process.exit(1)
}

const supabaseApiIsReady = async () => {
  try {
    const response = await fetch(`${apiUrl}/auth/v1/health`, {
      headers: { apikey: anonKey },
      signal: AbortSignal.timeout(3000),
    })
    return response.ok
  } catch {
    return false
  }
}

const runSupabase = (args) => spawnSync('pnpm', ['exec', 'supabase', ...args], {
  cwd: process.cwd(),
  encoding: 'utf8',
})

let restoring = false

const ensureSupabase = async ({ applyMigrations = false } = {}) => {
  if (restoring) return false
  restoring = true
  try {
    if (!await supabaseApiIsReady()) {
      console.log('Запуск локального Supabase...')
      const start = runSupabase(['start'])
      if (start.status !== 0) {
        console.error('Не удалось запустить локальный Supabase. Проверьте Docker и порты проекта.')
        return false
      }
    }

    if (applyMigrations) {
      const migrations = runSupabase(['migration', 'up', '--local'])
      if (migrations.status !== 0) {
        console.error(migrations.stderr.trim() || migrations.stdout.trim() || 'Не удалось применить migrations')
        return false
      }
    }

    for (let attempt = 0; attempt < 15; attempt += 1) {
      if (await supabaseApiIsReady()) return true
      await new Promise((resolve) => setTimeout(resolve, 2000))
    }
    console.error('Supabase запущен, но API не готов')
    return false
  } finally {
    restoring = false
  }
}

if (!await ensureSupabase({ applyMigrations: true })) process.exit(1)
console.log('Локальный Supabase готов.')

const functions = spawn(
  'pnpm',
  ['exec', 'supabase', 'functions', 'serve', 'verify-telegram', '--no-verify-jwt'],
  { cwd: process.cwd(), stdio: 'inherit' },
)

const viteArgs = ['exec', 'vite', '--port', '5273', '--strictPort']
if (phoneMode) viteArgs.push('--host', '0.0.0.0', '--mode', 'phone')
const vite = spawn('pnpm', viteArgs, { cwd: process.cwd(), stdio: 'inherit' })

let failedChecks = 0
const monitor = setInterval(async () => {
  if (await supabaseApiIsReady()) {
    failedChecks = 0
    return
  }
  failedChecks += 1
  if (failedChecks < 2 || restoring) return
  console.warn('Локальный Supabase недоступен. Восстанавливаю...')
  if (await ensureSupabase()) {
    failedChecks = 0
    console.log('Локальный Supabase снова готов.')
  }
}, 5000)

const stop = (signal) => {
  clearInterval(monitor)
  if (!functions.killed) functions.kill(signal)
  if (!vite.killed) vite.kill(signal)
}

process.on('SIGINT', () => stop('SIGINT'))
process.on('SIGTERM', () => stop('SIGTERM'))
vite.on('exit', (code) => {
  clearInterval(monitor)
  if (!functions.killed) functions.kill('SIGTERM')
  process.exit(code ?? 0)
})
