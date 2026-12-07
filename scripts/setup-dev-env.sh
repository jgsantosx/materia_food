#!/usr/bin/env bash
# -----------------------------------------------------------------------------
# Prepara os arquivos de ambiente para desenvolvimento local:
#   .env (raiz, docker compose)  → gerado a partir de .env.example com segredos aleatórios
#   backend/.env, backend/.env.test, frontend/.env → derivados do .env da raiz
#
# Não sobrescreve arquivos existentes (use --force para regenerar os derivados).
# -----------------------------------------------------------------------------
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
FORCE="${1:-}"
cd "$ROOT"

write_if_absent() {
  local target="$1"
  if [[ -f "$target" && "$FORCE" != "--force" ]]; then
    echo "• $target já existe (mantido)"
    return 1
  fi
  return 0
}

if [[ ! -f .env ]]; then
  cp .env.example .env
  for var in POSTGRES_SUPERUSER_PASSWORD APP_DB_OWNER_PASSWORD APP_DB_APP_PASSWORD REDIS_PASSWORD AUTH_SECRET; do
    sed -i.bak "s/^${var}=$/${var}=$(openssl rand -hex 32)/" .env
  done
  rm -f .env.bak
  chmod 600 .env
  echo "✓ .env criado com segredos aleatórios"
else
  echo "• .env já existe (mantido)"
fi

# Em desenvolvimento, todo `docker compose` usa também o override de dev (portas em
# 127.0.0.1, Mailpit). Sem isso, um `docker compose run` recria o Postgres sem a porta.
if ! grep -q '^COMPOSE_FILE=' .env; then
  printf '\n# Desenvolvimento: aplica o override em todo comando docker compose.\nCOMPOSE_FILE=docker-compose.yml:docker-compose.dev.yml\n' >> .env
  echo "✓ COMPOSE_FILE de desenvolvimento adicionado ao .env"
fi

set -a
# shellcheck disable=SC1091
. ./.env
set +a

DB_PORT="${POSTGRES_HOST_PORT:-5433}"
REDIS_PORT="${REDIS_HOST_PORT:-6379}"

if write_if_absent backend/.env; then
  cat > backend/.env <<ENV
NODE_ENV=development
DATABASE_URL=postgresql://${APP_DB_APP_USER}:${APP_DB_APP_PASSWORD}@localhost:${DB_PORT}/${APP_DB_NAME}
DATABASE_MIGRATION_URL=postgresql://${APP_DB_OWNER_USER}:${APP_DB_OWNER_PASSWORD}@localhost:${DB_PORT}/${APP_DB_NAME}
DATABASE_POOL_MAX=10
REDIS_URL=redis://:${REDIS_PASSWORD}@localhost:${REDIS_PORT}/0
FRONTEND_URL=http://localhost:3000
BACKEND_URL=http://localhost:4000
CORS_ORIGINS=http://localhost:3000
AUTH_SECRET=${AUTH_SECRET}
TRUSTED_PROXY_HOPS=1
SMTP_URL=smtp://localhost:${MAILPIT_SMTP_HOST_PORT:-1025}
MAIL_FROM=Food Commerce <nao-responda@foodcommerce.local>
STORAGE_DIR=./storage
LOG_LEVEL=debug
API_DOCS_ENABLED=true
ENV
  chmod 600 backend/.env
  echo "✓ backend/.env criado"
fi

if write_if_absent backend/.env.test; then
  cat > backend/.env.test <<ENV
DATABASE_URL=postgresql://${APP_DB_APP_USER}:${APP_DB_APP_PASSWORD}@localhost:${DB_PORT}/${APP_DB_NAME}_test
DATABASE_MIGRATION_URL=postgresql://${APP_DB_OWNER_USER}:${APP_DB_OWNER_PASSWORD}@localhost:${DB_PORT}/${APP_DB_NAME}_test
REDIS_URL=
ENV
  chmod 600 backend/.env.test
  echo "✓ backend/.env.test criado"
fi

if write_if_absent frontend/.env; then
  echo "BACKEND_INTERNAL_URL=http://localhost:4000" > frontend/.env
  echo "✓ frontend/.env criado"
fi
