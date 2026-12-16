#!/bin/bash
# Запуск и заполнение только локальной копии RaspberryPay-Portfolio.
set -euo pipefail
cd "$(dirname "$0")/.."
fail() { printf '%s\n' "$1" >&2; exit 1; }
project=RaspberryPay-Portfolio
db="supabase_db_$project"
api=http://127.0.0.1:56321
grep -Fxq "project_id = \"$project\"" supabase/config.toml || fail 'Неверный локальный проект.'
[[ ! -e supabase/.temp/project-ref && ! -e supabase/.temp/linked-project.json ]] || fail 'Используйте копию без привязки к облаку.'
[[ -z "${DOCKER_HOST:-}" && -z "${DOCKER_CONTEXT:-}" ]] || fail 'Используйте локальный контекст Docker без переопределений.'
case "$(docker context inspect --format '{{.Endpoints.docker.Host}}')" in
  unix://*) ;;
  *) fail 'Нужен локальный Docker Desktop.' ;;
esac
docker info --format '{{.ServerVersion}}' >/dev/null || fail 'Нет доступа к локальному Docker. Проверьте Docker Desktop и права Терминала.'
export SUPABASE_TELEMETRY_DISABLED=1
case "${1:-start}" in
  start)
    [[ -x node_modules/.bin/supabase ]] || fail 'Сначала выполните pnpm install --frozen-lockfile'
    [[ ! -e supabase/functions/.env && ! -e .env.local && ! -e .env.development && ! -e .env.development.local ]] || fail 'Уберите сторонние настройки окружения из демокопии.'
    unset VITE_SUPABASE_URL VITE_SUPABASE_ANON_KEY TELEGRAM_BOT_TOKEN SUPABASE_ACCESS_TOKEN SUPABASE_SERVICE_ROLE_KEY SUPABASE_DB_PASSWORD SUPABASE_URL
    echo 'Запускаю локальный Supabase. Первая загрузка образов может занять несколько минут.'
    # Не печатать таблицу ключей, которую CLI возвращает при запуске.
    pnpm exec supabase start >/dev/null
    settings=$(pnpm exec supabase status -o env)
    value() { printf '%s\n' "$settings" | sed -n "s/^$1=\"\\([^\"]*\\)\"$/\\1/p"; }
    [[ "$(value API_URL)" = "$api" ]] || fail 'Адрес API не совпал с настройками Portfolio.'
    key=$(value ANON_KEY)
    [[ -n "$key" ]] || key=$(value PUBLISHABLE_KEY)
    [[ -n "$key" ]] || fail 'CLI не вернул локальный клиентский ключ.'
    if [[ -e .env ]]; then
      [[ ! -L .env ]] && grep -Fxq "VITE_SUPABASE_URL=$api" .env && grep -Fxq "VITE_SUPABASE_ANON_KEY=$key" .env || fail 'Существующий .env отличается. Файл оставлен без изменений.'
    else
      (umask 077; set -C; printf 'VITE_SUPABASE_URL=%s\nVITE_SUPABASE_ANON_KEY=%s\n' "$api" "$key" > .env)
    fi
    unset settings key
    # supabase start поднимает Edge Runtime и применяет миграции на чистой БД.
    exec pnpm dev
    ;;
  seed)
    [[ "$(docker inspect --format '{{.Name}}' "$db")" = "/$db" ]] || fail 'Контейнер Portfolio не запущен.'
    docker exec -i -e PGTZ="$(node -p 'Intl.DateTimeFormat().resolvedOptions().timeZone')" "$db" psql -X -q -U postgres -d postgres -v ON_ERROR_STOP=1 < scripts/demo.sql
    echo 'Данные демопрофиля готовы. Обновите вкладку приложения.'
    ;;
  *) fail 'Используйте bash scripts/portfolio.sh start или bash scripts/portfolio.sh seed' ;;
esac
