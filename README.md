# Food Commerce

Plataforma SaaS multi-tenant de pedidos online para estabelecimentos de alimentação
(hamburguerias, pizzarias, açaiterias, restaurantes, cafeterias, docerias…).
Cada estabelecimento tem loja virtual, cardápio, clientes, pedidos, entregas e
configurações próprios, **isolados** dos demais.

- **Arquitetura, decisões e modelo de dados:** [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md)
- **Backend:** API REST em Next.js (Route Handlers) + Prisma 7 + PostgreSQL 17 + Redis 8 (opcional)
- **Frontend:** Next.js 16 + Tailwind CSS 4, consome exclusivamente a API

## Status das fases

| Fase | Escopo | Status |
|---|---|---|
| 1. Fundação | Estrutura, Docker, Postgres (papéis owner/app), Prisma + schema completo v1, env validado, erros/respostas padronizados, health, OpenAPI, frontend com design tokens | ✅ concluída, aguardando validação |
| 2. Multi-tenant + Auth | RLS, escopo de tenant, sessões, RBAC, tenants/lojas/membros | ⏳ |
| 3. Catálogo | Categorias, produtos, adicionais | ⏳ |
| 4. Clientes e pedidos | Guest checkout, carrinho, pedidos, máquina de estados | ⏳ |
| 5. Operação | Loja, KDS, entregas, cupons | ⏳ |
| 6. Pagamentos | Gateways, Mercado Pago, webhooks | ⏳ |
| 7. Produção | Hardening, Caddy, backups, deploy em VPS | ⏳ |

## Estrutura

```text
├── backend/                 API REST (Next.js Route Handlers)
│   ├── prisma/              schema.prisma + migrations versionadas
│   ├── src/app/api/v1/      camada HTTP (fina)
│   ├── src/modules/         domínios de negócio
│   ├── src/shared/          erros, http, database, security, validators
│   └── tests/{unit,integration}/
├── frontend/                Next.js (loja, painéis, KDS — a partir da Fase 3)
├── docker/postgres/init/    bootstrap dos papéis e bancos do PostgreSQL
├── scripts/setup-dev-env.sh gera os arquivos .env de desenvolvimento
├── docker-compose.yml       stack completa (imagens de produção)
├── docker-compose.dev.yml   override de desenvolvimento
└── docs/ARCHITECTURE.md
```

## Pré-requisitos

- Docker 24+ com Docker Compose v2
- Node.js **20.19+** (24 LTS recomendado) e npm, para desenvolvimento local
- `openssl` (geração de segredos)

---

## Início rápido: stack completa no Docker

```bash
./scripts/setup-dev-env.sh                # cria .env (raiz) com segredos aleatórios
docker compose up -d --build              # postgres, redis, migrate, backend, frontend
docker compose ps                         # todos "healthy"; "migrate" termina com Exited (0)
```

| URL | O que é |
|---|---|
| http://localhost:3000 | Página de status da plataforma (frontend consumindo a API) |
| http://localhost:4000/api/v1/health | Liveness do backend |
| http://localhost:4000/api/v1/health/ready | Readiness (PostgreSQL + Redis) |
| http://localhost:4000/api/v1/docs | Swagger UI (só com `API_DOCS_ENABLED=true`) |

Na stack completa, Postgres e Redis **não publicam portas**: só backend e migrate os alcançam.

## Desenvolvimento local (hot reload)

Postgres e Redis rodam no Docker; backend e frontend rodam no host.

```bash
# 1. Ambiente e infraestrutura
./scripts/setup-dev-env.sh
docker compose -f docker-compose.yml -f docker-compose.dev.yml up -d postgres redis

# 2. Backend  →  http://localhost:4000
cd backend
npm ci
npm run db:generate        # gera o Prisma Client
npm run db:deploy          # aplica as migrations no banco de desenvolvimento
npm run dev

# 3. Frontend  →  http://localhost:3000   (outro terminal)
cd frontend
npm ci
npm run dev
```

> O override de dev publica o Postgres em `127.0.0.1:5433` (a 5432 costuma estar ocupada)
> e o Redis em `127.0.0.1:6379`, e cria também o banco `food_commerce_test`.
> Portas configuráveis em `.env` (`POSTGRES_HOST_PORT`, `REDIS_HOST_PORT`).

## Comandos

### Backend (`cd backend`)

| Comando | Descrição |
|---|---|
| `npm run dev` | Servidor de desenvolvimento (porta 4000) |
| `npm run build` / `npm start` | Build de produção (gera o Prisma Client) / servidor |
| `npm run typecheck` | `next typegen` + `tsc --noEmit` |
| `npm run lint` | ESLint com regras type-aware |
| `npm test` | Todos os testes (unitários + integração) |
| `npm run test:unit` | Somente unitários (não precisam de banco) |
| `npm run test:integration` | Integração contra o PostgreSQL de teste |
| `npm run db:generate` | Gera o Prisma Client em `src/generated/prisma` |
| `npm run db:migrate:create -- --name <nome>` | Cria uma migration **sem aplicar** (para revisar/editar o SQL) |
| `npm run db:migrate` | Aplica migrations pendentes em desenvolvimento |
| `npm run db:deploy` | Aplica migrations (produção/CI) |
| `npm run db:status` | Situação das migrations |
| `npm run db:studio` | Prisma Studio |

### Frontend (`cd frontend`)

| Comando | Descrição |
|---|---|
| `npm run dev` | Servidor de desenvolvimento (porta 3000) |
| `npm run build` / `npm start` | Build / servidor de produção |
| `npm run typecheck` / `npm run lint` | Verificações estáticas |

---

## Testes

```bash
cd backend
npm test
```

- **Unitários** (`tests/unit`): validação de env, logger com redação de dados sensíveis,
  mapeamento de erros (Zod/Prisma/desconhecido), parsing de body/query/params
  (415/413/400), paginação e ordenação por whitelist, wrapper de rotas, CORS/proxy,
  health service e geração do OpenAPI.
- **Integração** (`tests/integration`), contra PostgreSQL real e com o **papel da aplicação**:
  - **isolamento multi-tenant no banco:** produto com categoria de outra loja, linha com
    `tenant_id` divergente da loja, item de pedido com produto alheio, pedido com cliente
    de outro tenant, adicional alheio no carrinho, grupo de adicionais alheio, cupom
    restrito a produto alheio e membership com loja de outro tenant, todos **rejeitados**;
  - **regras de integridade:** slug, preço promocional, estoque, min/max de adicionais,
    total do pedido, desconto, taxa em retirada, idempotência, um pagamento liquidado
    por pedido, regras de membership e e-mail em minúsculas;
  - **privilégios:** o papel `food_app` não é superusuário, não tem `BYPASSRLS` e não pode
    `CREATE`/`DROP`/`ALTER`/`TRUNCATE`;
  - **rotas reais:** `/health` e `/health/ready` com o banco de verdade.

Segurança da suíte: os testes de integração **recusam rodar** se `DATABASE_URL` não apontar
para um banco cujo nome termina em `_test`, e limpam todas as tabelas entre os testes.

## Como validar a Fase 1 manualmente

Com a stack no ar (`docker compose up -d`):

```bash
# Liveness e readiness (envelope { data }, cabeçalho x-request-id, Cache-Control: no-store)
curl -i http://localhost:4000/api/v1/health
curl -s http://localhost:4000/api/v1/health/ready

# Mesma origem: o navegador chama /api no domínio do frontend
curl -s http://localhost:3000/api/v1/health/ready

# Rota inexistente → 404 no envelope de erro padronizado
curl -s -X POST http://localhost:4000/api/v1/nao-existe

# CORS: origem autorizada (204 com cabeçalhos) × origem desconhecida (403)
curl -i -X OPTIONS -H "Origin: http://localhost:3000" -H "Access-Control-Request-Method: POST" http://localhost:4000/api/v1/health
curl -i -X OPTIONS -H "Origin: https://evil.example" http://localhost:4000/api/v1/health

# Fail fast: o backend não sobe com variáveis inválidas (sai com código 1, sem mostrar valores)
docker run --rm -e DATABASE_URL=mysql://x -e AUTH_SECRET=curto food-commerce-backend

# Readiness com o banco fora → 503 "unavailable"; Redis fora → 200 "degraded"
docker compose stop redis    && curl -s http://localhost:4000/api/v1/health/ready; docker compose start redis
docker compose stop postgres && curl -s -o /dev/null -w "%{http_code}\n" http://localhost:4000/api/v1/health/ready; docker compose start postgres

# Isolamento entre lojas garantido pelo banco (ver testes de integração)
cd backend && npm run test:integration
```

Para a documentação interativa, defina `API_DOCS_ENABLED=true` no `.env` da raiz (ou suba
com o `docker-compose.dev.yml`) e acesse http://localhost:4000/api/v1/docs.

---

## Banco de dados

**Papéis** (criados por `docker/postgres/init` na primeira inicialização do volume):

| Papel | Uso | Privilégios |
|---|---|---|
| `postgres` | bootstrap/administração | superusuário (nunca usado pela aplicação) |
| `food_owner` | migrations (`DATABASE_MIGRATION_URL`) | dono do schema (DDL) |
| `food_app` | aplicação (`DATABASE_URL`) | somente `SELECT/INSERT/UPDATE/DELETE`, sem `BYPASSRLS` |

**Fluxo de migrations:**

1. altere `backend/prisma/schema.prisma`;
2. `npm run db:migrate:create -- --name descricao_curta`;
3. revise o SQL gerado em `prisma/migrations/<timestamp>_descricao_curta/` e acrescente o
   que o Prisma não modela (CHECK constraints, índices parciais, políticas de RLS);
4. `npm run db:migrate` (desenvolvimento) / `npm run db:deploy` (produção, feito pelo serviço `migrate`).

Postgres fora do Docker (ex.: banco gerenciado): crie os papéis e privilégios equivalentes aos
de `docker/postgres/init/01-roles-and-databases.sh` e informe as duas URLs.

## Variáveis de ambiente

| Arquivo | Uso |
|---|---|
| `.env.example` (raiz) | Docker Compose: senhas dos papéis, Redis, `AUTH_SECRET`, URLs públicas, portas |
| `backend/.env.example` | Backend local: `DATABASE_URL`, `DATABASE_MIGRATION_URL`, `REDIS_URL`, `FRONTEND_URL`, `BACKEND_URL`, `CORS_ORIGINS`, `AUTH_SECRET`, `LOG_LEVEL`, `API_DOCS_ENABLED`, Mercado Pago (Fase 6) |
| `backend/.env.test.example` | Banco exclusivo dos testes de integração |
| `frontend/.env.example` | `BACKEND_INTERNAL_URL` (lida em runtime) |

O backend valida tudo no boot (`src/config/env.ts`). Use senhas hexadecimais
(`openssl rand -hex 32`): elas entram em URLs de conexão sem precisar de escape.

## Solução de problemas

| Sintoma | Causa / solução |
|---|---|
| Banco `food_commerce_test` não existe | O bootstrap só roda quando o volume é criado. Se o volume nasceu sem o override de dev, crie o banco manualmente (mesmos comandos de `docker/postgres/init`) ou, **apagando todos os dados locais**, recrie com `docker compose down -v` e suba com `-f docker-compose.dev.yml`. |
| Alterou senhas no `.env` e o Postgres recusa login | As senhas dos papéis são definidas só na criação do volume. Altere com `ALTER ROLE ... PASSWORD` ou recrie o volume. |
| Depois de reiniciar a máquina, readiness responde `unavailable` e o frontend mostra "API inacessível" | Com `ufw` ativo, as regras de firewall podem ser carregadas depois das do Docker e bloquear o tráfego entre containers. `docker compose down && docker compose up -d` recria as redes e restaura as regras. A configuração definitiva do firewall está prevista na Fase 7. |
| Porta 5432/3000/4000 ocupada | Ajuste `POSTGRES_HOST_PORT`, `FRONTEND_HOST_PORT`, `BACKEND_HOST_PORT` no `.env`. |
| `AGENTS.md` aparece em `backend/`/`frontend/` | Gerado automaticamente pelo `next dev` 16.5 (orientação para agentes de IA). Pode ser versionado ou desativado com `agentRules: false` no `next.config.ts`. |
