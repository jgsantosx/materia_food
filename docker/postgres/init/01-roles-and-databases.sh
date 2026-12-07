#!/bin/sh
# -----------------------------------------------------------------------------
# Bootstrap do PostgreSQL — executado UMA vez, quando o volume de dados é criado.
#
# Papéis:
#   $POSTGRES_USER       superusuário (somente bootstrap/administração)
#   $APP_DB_OWNER_USER   dono do schema; roda as migrations (DDL)
#   $APP_DB_APP_USER     usado pela aplicação: apenas DML, sem DDL, sem BYPASSRLS
#
# APP_DB_DEV_MODE=true também cria o banco <APP_DB_NAME>_test e concede CREATEDB
# ao dono (necessário para o shadow database do `prisma migrate dev`).
# -----------------------------------------------------------------------------
set -eu

: "${APP_DB_NAME:?APP_DB_NAME não definido}"
: "${APP_DB_OWNER_USER:?APP_DB_OWNER_USER não definido}"
: "${APP_DB_OWNER_PASSWORD:?APP_DB_OWNER_PASSWORD não definido}"
: "${APP_DB_APP_USER:?APP_DB_APP_USER não definido}"
: "${APP_DB_APP_PASSWORD:?APP_DB_APP_PASSWORD não definido}"
DEV_MODE="${APP_DB_DEV_MODE:-false}"

OWNER_CREATEDB="NOCREATEDB"
if [ "$DEV_MODE" = "true" ]; then
  OWNER_CREATEDB="CREATEDB"
fi

psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname postgres \
  -v owner_user="$APP_DB_OWNER_USER" -v owner_pw="$APP_DB_OWNER_PASSWORD" \
  -v app_user="$APP_DB_APP_USER" -v app_pw="$APP_DB_APP_PASSWORD" <<SQL
CREATE ROLE :"owner_user" WITH LOGIN PASSWORD :'owner_pw' NOSUPERUSER $OWNER_CREATEDB NOCREATEROLE NOBYPASSRLS;
CREATE ROLE :"app_user"   WITH LOGIN PASSWORD :'app_pw'   NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
SQL

create_database() {
  db="$1"
  echo "==> criando banco $db"
  psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname postgres \
    -v db="$db" -v owner_user="$APP_DB_OWNER_USER" -v app_user="$APP_DB_APP_USER" <<'SQL'
CREATE DATABASE :"db" OWNER :"owner_user" ENCODING 'UTF8' TEMPLATE template0;
REVOKE ALL ON DATABASE :"db" FROM PUBLIC;
GRANT CONNECT, TEMPORARY ON DATABASE :"db" TO :"owner_user";
GRANT CONNECT ON DATABASE :"db" TO :"app_user";
SQL

  psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$db" \
    -v owner_user="$APP_DB_OWNER_USER" -v app_user="$APP_DB_APP_USER" <<'SQL'
ALTER SCHEMA public OWNER TO :"owner_user";
REVOKE ALL ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO :"app_user";
-- Tudo que o dono criar via migration fica acessível (somente DML) ao papel da aplicação.
ALTER DEFAULT PRIVILEGES FOR ROLE :"owner_user" IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO :"app_user";
ALTER DEFAULT PRIVILEGES FOR ROLE :"owner_user" IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO :"app_user";
ALTER DEFAULT PRIVILEGES FOR ROLE :"owner_user" IN SCHEMA public
  GRANT EXECUTE ON FUNCTIONS TO :"app_user";
SQL
}

create_database "$APP_DB_NAME"
if [ "$DEV_MODE" = "true" ]; then
  create_database "${APP_DB_NAME}_test"
fi

echo "==> bootstrap concluído (dev_mode=$DEV_MODE)"
