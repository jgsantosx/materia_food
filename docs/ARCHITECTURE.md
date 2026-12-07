# Food Commerce — Arquitetura

> Documento vivo. Cada fase atualiza a seção correspondente.
> Última revisão: Fase 1 (Fundação) concluída, 2026-12-07.

---

## 1. Visão geral

```text
                       ┌──────────────────────────────────────────────┐
 Navegador / PWA ─────▶│ Reverse proxy (Caddy, Fase 7)               │
 App mobile (futuro)   │  • HTTPS automático + on-demand TLS          │
                       │  • loja1.foodcommerce.com.br, domínio próprio│
                       │  • /api/*  ─▶ backend      /* ─▶ frontend    │
                       └──────────────┬──────────────────┬────────────┘
                                      │                  │
                         ┌────────────▼─────┐   ┌────────▼───────────┐
 Webhooks de gateways ──▶│ backend (Next.js │   │ frontend (Next.js) │
 (Mercado Pago, etc.)    │ Route Handlers)  │◀──│ SSR / RSC chama a  │
                         │ API REST /api/v1 │   │ API via HTTP       │
                         └───┬──────────┬───┘   └────────────────────┘
                             │          │
                     ┌───────▼───┐  ┌───▼────────────┐
                     │PostgreSQL │  │ Redis (opcional)│
                     │ (RLS)     │  │ cache/filas/RL  │
                     └───────────┘  └────────────────┘
```

- **frontend/** e **backend/** são projetos independentes (dependências, build, imagem Docker e deploy próprios).
- O frontend **não acessa o banco**: toda regra de negócio passa pela API REST do backend.
- O navegador sempre chama a API **na mesma origem da loja** (`https://loja.../api/v1/...`). Em produção o Caddy encaminha `/api/*` direto ao backend; em desenvolvimento o `proxy.ts` do frontend reescreve `/api/*` para o backend. Isso mantém os cookies de sessão first-party mesmo em domínios personalizados (seção 2, D5).

---

## 2. Decisões arquiteturais

| # | Decisão | Alternativas avaliadas | Escolha e motivo |
|---|---|---|---|
| D1 | **Estratégia multi-tenant** | (a) banco por tenant; (b) schema por tenant; (c) banco e schema compartilhados com `tenant_id` | **(c) + FKs compostas + Row-Level Security.** (a) e (b) multiplicam migrations, conexões e custo de operação numa VPS; o Prisma não suporta bem schemas dinâmicos. (c) escala para milhares de lojas, e as três camadas de defesa (seção 7) compensam o risco de vazamento. |
| D2 | **Tenant × Store** | Tenant = loja (1:1) | **Tenant = empresa contratante** (fronteira de isolamento, cobrança). **Store = unidade/loja virtual** (slug, domínio, tema, cardápio, pedidos). A maioria dos tenants terá 1 loja, mas redes com várias unidades funcionam sem remodelagem. Clientes pertencem ao tenant (compartilhados entre as unidades da mesma marca). |
| D3 | **Identificação do tenant** | `tenantId` no body/header; subdomínio via header `Host` | **Rotas públicas: slug na URL** (`/api/v1/public/stores/{slug}/...`), resolvido no servidor para `store → tenant`, verificando status. **Rotas de gestão:** `storeId` na URL, **validado contra a membership** do usuário da sessão. **Domínios personalizados:** o frontend resolve `host → slug` via endpoint público. Nenhum `tenantId` vindo do cliente é usado para autorizar nada. |
| D4 | **Sessões** | JWT stateless | **Token opaco aleatório (256 bits) em cookie HttpOnly/Secure/SameSite=Lax; no banco guardamos só o hash SHA-256.** Permite logout real, revogação, listagem de sessões e expiração deslizante. O JWT exigiria uma lista de bloqueio para fazer o mesmo. |
| D5 | **Mesma origem para a API** | API em `api.foodcommerce.com.br` com CORS + cookies `SameSite=None` | **Mesma origem.** Cookies de terceiros são bloqueados no Safari/Firefox; em domínio personalizado (`pedidos.hamburgueriax.com.br`) o login quebraria. O CORS continua configurado (lista explícita) para outros clientes web. |
| D6 | **Hash de senha** | bcrypt, scrypt | **Argon2id** (`@node-rs/argon2`, binários pré-compilados, sem node-gyp), a recomendação atual da OWASP. |
| D7 | **Validação** | Yup, class-validator | **Zod 4**: inferência de tipos (DTOs sem duplicação) e geração de JSON Schema nativa (`z.toJSONSchema`) para o OpenAPI, sem outra biblioteca. |
| D8 | **Dinheiro** | float, inteiros em centavos | **`DECIMAL(12,2)` no banco, `Prisma.Decimal` (decimal.js) no código, string no JSON** (`"29.90"`). Nenhum cálculo monetário usa `number`. |
| D9 | **Identificadores** | UUID v4, serial | **UUID v7** (`@default(uuid(7))`, tipo nativo `uuid`): ordenável no tempo, o que é melhor para os índices B-tree, e não enumerável. Pedidos também têm um `number` sequencial por loja (#1024) para uso humano. |
| D10 | **Consistência de pedidos** | Locks pessimistas em tudo | **Máquina de estados explícita + locking otimista** (`version`) + `Idempotency-Key` única por loja + snapshot de preços/nomes. Locks pessimistas (`SELECT ... FOR UPDATE`) apenas em contadores (cupom, sequência do pedido). |
| D11 | **Pagamentos** | Integração direta com o Mercado Pago nos services | **Porta `PaymentGateway` + adaptadores** (Manual, Mercado Pago; Stripe/Pagar.me depois). Webhooks entram por uma caixa de entrada idempotente (`payment_events`, único por `provider + provider_event_id`), e o status é sempre confirmado consultando a API do gateway. |
| D12 | **Redis / assíncrono** | Redis obrigatório desde o início | **Opcional.** Interfaces `EventBus`/`JobQueue` com implementação in-process agora; BullMQ sobre Redis quando houver necessidade real (notificações, retentativas de webhook). O rate limiting usa o Redis quando configurado e memória local caso contrário (aceitável numa única instância). |
| D13 | **Tempo real (KDS)** | WebSocket server dedicado | **Server-Sent Events** sobre Route Handlers (Fase 5), alimentados pelo `EventBus` (Redis Pub/Sub quando houver mais de uma instância). O SSE atravessa proxies e reconecta sozinho, e o KDS só precisa do fluxo servidor → cliente. |
| D14 | **Logs** | pino | **Logger JSON próprio (~100 linhas) com redação de campos sensíveis.** O pino usa worker threads nos transports, que conflitam com o bundling do Next; não precisamos desses recursos. |
| D15 | **Testes** | Jest; mocks do Prisma | **Vitest** (TS/ESM nativo, rápido). Testes de integração rodam **contra PostgreSQL real** (banco `_test`), porque isolamento multi-tenant, constraints e transações não podem ser validados com mocks. |
| D16 | **Proxy de produção** | Nginx + certbot | **Caddy** (Fase 7): HTTPS automático e *on-demand TLS* com endpoint `ask`, que emite certificado só para domínios cadastrados. É exatamente o que os domínios personalizados exigem. |

### Versões fixadas (dez/2026)

Node 24 LTS (imagens Docker; mínimo 20.19 no desenvolvimento) · Next.js 16.5 · React 19 · TypeScript 6.0 · Prisma 7.10 (client sem engine Rust, driver adapter `pg`) · PostgreSQL 17 · Redis 8 · Zod 4 · Vitest 4 · Tailwind CSS 4.

> O tag `latest` do CLI `prisma` aponta para um release candidate 8.0; fixamos a 7.10.1 estável.

---

## 3. Estrutura de pastas

```text
food-commerce/
├── backend/
│   ├── prisma/
│   │   ├── schema.prisma           # modelo de dados completo (v1)
│   │   ├── migrations/             # migrations versionadas (SQL revisável)
│   │   └── seed.ts                 # dados de referência (papéis/permissões) — Fase 2
│   ├── src/
│   │   ├── app/api/v1/             # SOMENTE Route Handlers (camada HTTP fina)
│   │   │   ├── health/             # liveness / readiness
│   │   │   ├── openapi.json/       # especificação OpenAPI 3.1 gerada
│   │   │   ├── docs/               # Swagger UI (desligável)
│   │   │   ├── public/stores/[slug]/...   # loja virtual (Fases 3–4)
│   │   │   ├── stores/[storeId]/...       # gestão do estabelecimento (Fases 2–5)
│   │   │   ├── platform/...               # painel SaaS (SUPER_ADMIN)
│   │   │   ├── auth/...                   # Fase 2
│   │   │   ├── webhooks/[provider]/...    # Fase 6
│   │   │   └── [...path]/          # 404 padronizado para rotas inexistentes
│   │   ├── modules/                # domínios de negócio
│   │   │   ├── health/
│   │   │   ├── auth/  users/  tenants/  stores/
│   │   │   ├── catalog/  categories/  products/  product-options/
│   │   │   ├── customers/  carts/  orders/  payments/
│   │   │   ├── delivery/  kitchen/  coupons/  notifications/  reports/
│   │   ├── shared/
│   │   │   ├── database/           # Prisma client, contexto de tenant, transações
│   │   │   ├── errors/             # AppError + mapeamento (Zod, Prisma, desconhecido)
│   │   │   ├── http/               # envelope de resposta, wrapper de rota, parsing, paginação, OpenAPI
│   │   │   ├── middleware/         # pipeline de contexto por requisição (auth, tenant, rate limit)
│   │   │   ├── security/           # CORS, cabeçalhos, tokens, CSRF
│   │   │   ├── validators/         # schemas Zod reutilizáveis (uuid, telefone, CEP, dinheiro)
│   │   │   └── utils/
│   │   ├── config/                 # env (validado), registro do OpenAPI
│   │   ├── lib/                    # clientes de infraestrutura (logger, redis)
│   │   ├── generated/prisma/       # client gerado (gitignored)
│   │   ├── instrumentation.ts      # hook de boot do Next (delegação por runtime)
│   │   ├── instrumentation-node.ts # validação de env no boot (runtime Node.js)
│   │   └── proxy.ts                # CORS, request-id, cabeçalhos (borda do Next 16)
│   ├── tests/{unit,integration}/
│   ├── Dockerfile  .env.example  prisma.config.ts  next.config.ts
├── frontend/
│   ├── src/app/                    # rotas (loja, painel, plataforma, KDS)
│   ├── src/styles/tokens.css       # design tokens centralizados
│   ├── src/lib/api/                # cliente HTTP tipado da API
│   ├── src/proxy.ts                # /api/* → backend (dev) + resolução de domínio
│   ├── Dockerfile  .env.example
├── docker/postgres/init/           # papéis do banco (owner × app) e bancos
├── docker-compose.yml              # stack completa (imagens de produção)
├── docker-compose.dev.yml          # override de desenvolvimento
├── docs/ARCHITECTURE.md
└── README.md
```

As pastas de cada módulo só são criadas quando o módulo é implementado, para não deixar diretórios vazios nem endpoints sem implementação.

### Anatomia de um módulo

```text
modules/orders/
├── order.schemas.ts       # Zod: entrada (body/query/params) → DTOs inferidos
├── order.dto.ts           # mapeadores de saída (entidade → resposta pública)
├── order.types.ts         # tipos de domínio
├── order.repository.ts    # acesso a dados — SEMPRE recebe TenantScope
├── order.service.ts       # regras de negócio, transações, eventos
├── order-state-machine.ts # (quando aplicável) lógica pura e testável
└── order.openapi.ts       # documentação das rotas do módulo
```

---

## 4. Camadas e fluxo de uma requisição

```text
Route Handler (app/api/v1/...)
  └─ apiHandler(): request-id, try/catch, log, envelope de erro
      ├─ parse: params/query/body com Zod  → 400 com detalhes
      ├─ contexto: sessão → usuário → membership(storeId) → permissão   (Fase 2)
      │            ou slug → store ativa → tenant ativo                  (rotas públicas)
      ├─ service.metodo(scope, dto)       → regras de negócio
      │    └─ repository.metodo(scope, …) → Prisma (sempre filtrado por tenant/store)
      └─ ok()/created()/paginated()       → { data, meta }
```

Regras:

1. **Route Handlers não contêm regra de negócio.** Eles fazem parse, montam o contexto, chamam o service e devolvem a resposta.
2. **Services** orquestram regras e transações e não conhecem `Request`/`Response`.
3. **Repositories** recebem um `TenantScope { tenantId, storeId? }` obrigatório no primeiro parâmetro. Não existe método de repository de dados de tenant sem escopo.
4. **DTOs de saída** são montados explicitamente (whitelist de campos) e nunca devolvem a entidade do Prisma inteira. Isso evita vazar `passwordHash`, `trackingTokenHash` ou dados de outros clientes.
5. **Erros** são lançados como `AppError` (ou subclasses) e convertidos num único ponto.

---

## 5. Módulos e responsabilidades

| Módulo | Responsabilidade | Fase |
|---|---|---|
| `health` | Liveness (`/health`) e readiness (`/health/ready`: banco + Redis) | 1 |
| `auth` | Cadastro, login, logout, sessões, recuperação/alteração de senha, rate limit de login, CSRF | 2 |
| `users` | Perfil do usuário, listagem de vínculos (memberships) | 2 |
| `tenants` | CRUD de tenants pelo SUPER_ADMIN, status (ativo/suspenso) | 2 |
| `stores` | Loja: dados, slug, domínio personalizado, tema, configurações, horários, formas de pagamento, membros | 2 / 5 |
| `catalog` | Leitura pública do cardápio (agregado categorias + produtos + adicionais), cache | 3 |
| `categories` | CRUD, ordenação, ativação | 3 |
| `products` | CRUD, imagens, preço/promoção, disponibilidade, destaque, estoque opcional | 3 |
| `product-options` | Grupos de adicionais reutilizáveis, opções, vínculo produto ↔ grupo, regras min/max | 3 |
| `customers` | Clientes do tenant, endereços, identificação no guest checkout, anonimização (LGPD) | 4 |
| `carts` | Carrinho de visitante (sessão guest) ou cliente, revalidação de preço/disponibilidade | 4 |
| `orders` | Criação (idempotente), cálculo no servidor, snapshot, máquina de estados, histórico, acompanhamento por token | 4 |
| `delivery` | Zonas (bairro/raio), cálculo de taxa, entregadores, atribuição, status da entrega | 5 |
| `kitchen` | Fila do KDS, atualização de preparo, stream em tempo real, comanda para impressão | 5 |
| `coupons` | Cupons, validação, contabilização de uso com concorrência segura | 5 |
| `payments` | Porta de gateway, pagamento presencial, Mercado Pago (Pix/cartão), webhooks, reembolsos | 1ª parte: 4 · gateways: 6 |
| `notifications` | Eventos → notificações (e-mail/WhatsApp no futuro) via fila | 5+ |
| `reports` | Relatórios operacionais (vendas, ticket médio, mais vendidos) | 7+ |

---

## 6. Modelo de dados

O schema completo está em `backend/prisma/schema.prisma` e é criado pela migration inicial. Os services de cada domínio chegam nas suas fases; ajustes de modelo entram como novas migrations.

### 6.1 Convenções

- PK `uuid` v7; tabelas e colunas em `snake_case` (`@@map`/`@map`), legíveis para SQL puro, RLS e relatórios.
- `created_at`/`updated_at` em `timestamptz(3)` (o banco guarda UTC; o fuso de exibição vem de `stores.timezone`).
- Exclusão lógica (`deleted_at`) em entidades referenciadas por histórico: tenants, stores, users, customers, addresses, categories, products, option_groups, product_options, coupons, delivery_zones, couriers.
- Dinheiro: `DECIMAL(12,2)`. Coordenadas: `DECIMAL(9,6)`. Distâncias: `DECIMAL(8,3)` km.
- **CHECK constraints** no SQL da migration: preços ≥ 0, `promotional_price < price`, `min_selections ≤ max_selections`, `total = subtotal − desconto + taxa`, percentual ≤ 100, horários válidos etc.

### 6.2 Mapa de entidades

```text
PLATAFORMA (globais, sem RLS)
  Tenant 1─N Store
  User 1─N Session · 1─N PasswordResetToken · 1─N Membership
  Role 1─N RolePermission N─1 Permission
  Membership: User × Role × (Tenant | null=SUPER_ADMIN) × (Store opcional)
  GuestSession 1─N Cart · 1─N Order        (sessão anônima do visitante)

LOJA (tenant_id + store_id, com RLS)
  Store 1─1 StoreSettings · 1─N StoreOpeningHour
  Category 1─N Product 1─N ProductImage
  Product N─N OptionGroup   (via ProductOptionGroup → grupos reutilizáveis)
  OptionGroup 1─N ProductOption
  Cart 1─N CartItem 1─N CartItemOption → ProductOption
  Order 1─N OrderItem 1─N OrderItemOption        (snapshots)
  Order 1─N OrderStatusHistory · 1─N Payment 1─N PaymentEvent
  Order 1─0..1 Delivery N─0..1 Courier · N─0..1 DeliveryZone
  Coupon 1─N CouponProduct / CouponCategory / CouponUsage

TENANT (tenant_id, com RLS)
  Customer 1─N Address · 1─N Order · 0..1 User (conta opcional)
  Courier (0..1 User para o app do entregador)
  AuditLog (tenant_id opcional: ações da plataforma têm NULL)
```

### 6.3 Relacionamentos que garantem isolamento no próprio banco

Toda tabela de loja referencia `stores` por **FK composta `(tenant_id, store_id) → stores(tenant_id, id)`**, e as entidades da mesma loja se referenciam por **`(store_id, x_id) → x(store_id, id)`**. Consequências garantidas pelo PostgreSQL, mesmo com bug na aplicação:

- um produto não pode apontar para uma categoria de outra loja;
- um item de carrinho/pedido não pode referenciar produto ou adicional de outra loja;
- um pedido não pode usar cliente de outro tenant nem cupom de outra loja;
- a coluna `tenant_id` (usada pelo RLS) nunca diverge da loja da linha.

Esses invariantes são cobertos pelos testes de integração já na Fase 1.

### 6.4 Pedido: snapshot

`order_items` guarda `product_name`, `unit_price`, `options_total`, `total_price`, e `order_item_options` guarda `group_name`, `option_name`, `unit_price`, `quantity`. `orders` guarda `customer_name`/`customer_phone`, e `deliveries` guarda o endereço completo. Alterar ou desativar produtos, preços ou o cadastro do cliente não altera pedidos passados. As FKs para `products`/`product_options` são `RESTRICT`; o catálogo só faz exclusão lógica.

### 6.5 Decisões pontuais de modelagem

- **Membership** é única por `(user, tenant)`, com `store_id` opcional para restringir a uma unidade. `SUPER_ADMIN` é a única membership com `tenant_id NULL` (CHECK). Um usuário pode ser OWNER no tenant A e ATTENDANT no tenant B.
- **CUSTOMER** existe no catálogo de papéis, mas o vínculo do cliente com o tenant é o registro `customers` (com `user_id` opcional, porque o checkout não exige conta).
- **Customer** é único por `(tenant, phone)`. O guest checkout faz *find-or-create* pelo telefone, mas **nenhum endpoint público devolve dados já cadastrados** a partir de um telefone digitado.
- **Cart** é único por `(store, guest_session)` e por `(store, customer)`. Ao virar pedido, o carrinho é apagado na mesma transação (o pedido guarda o snapshot). Não há preço "de cobrança" no carrinho: `unit_price_snapshot` serve só para avisar "o preço mudou".
- **Order.number** é sequencial por loja, gerado com `UPDATE stores SET order_sequence = order_sequence + 1 RETURNING` dentro da transação do pedido.
- **Order.tracking_token_hash**: o token (256 bits, base64url) é devolvido uma única vez na criação; o banco guarda só o hash.
- **Order.idempotency_key + request_hash**: repetir a mesma chave com o mesmo payload devolve o pedido original; a mesma chave com payload diferente → `409`.

---

## 7. Isolamento multi-tenant: como é garantido

Defesa em camadas: uma falha em qualquer camada é contida pelas seguintes.

| Camada | Mecanismo | Protege contra |
|---|---|---|
| 1. Resolução no servidor | Slug/storeId da URL → `stores` (status ativo, tenant ativo). Para gestão: a sessão precisa ter **membership ativa** no tenant (e na loja, se restrita) com a **permissão** exigida. `tenantId` nunca vem do cliente. | Acesso a uma loja alheia trocando IDs na URL |
| 2. Escopo obrigatório nos repositories | Todo método recebe `TenantScope` e aplica `where: { tenantId, storeId, ... }` (chaves únicas compostas `storeId_id`). Updates/deletes usam `updateMany/deleteMany` com escopo ou `where` único composto: um ID de outra loja resulta em **404**, nunca em alteração. | Bug de lógica em service |
| 3. FKs compostas | Seção 6.3: referências cruzadas entre lojas são rejeitadas pelo banco. | Injeção de IDs de outra loja em payloads (ex.: `productId` alheio no carrinho) |
| 4. Row-Level Security (Fase 2) | `ENABLE` + `FORCE ROW LEVEL SECURITY` nas tabelas de tenant; política `tenant_id = current_setting('app.tenant_id')`. A aplicação conecta com o papel **`food_app`** (sem `BYPASSRLS`, sem DDL). Cada operação de tenant roda numa transação que executa `set_config('app.tenant_id', $1, true)` (escopo de transação, seguro com pool). Contextos de sistema (webhook, resolução de slug) usam um caminho explícito e auditável. | Consulta que "esqueceu" o filtro de tenant |
| 5. Testes automatizados | Suíte de isolamento: para cada recurso, o tenant B tenta listar/ler/alterar/excluir dados do tenant A, e o resultado esperado é 404/403 e nenhuma linha afetada. Testes diretos no banco das FKs compostas e do RLS. | Regressões |

Papéis do PostgreSQL:

- `postgres`: superusuário, usado só para bootstrap.
- `food_owner`: dono do schema, roda migrations (`DATABASE_MIGRATION_URL`).
- `food_app`: apenas `SELECT/INSERT/UPDATE/DELETE`, sem `CREATE`, sem `BYPASSRLS` (`DATABASE_URL`).

Domínios personalizados: `stores.custom_domain` (único). O frontend chama `GET /api/v1/public/stores/resolve?host=` para mapear host → slug, e o Caddy consulta `GET /api/v1/public/domains/verify?domain=` antes de emitir certificado.

---

## 8. RBAC

| Permissão | OWNER | MANAGER | ATTENDANT | KITCHEN | DELIVERY |
|---|:-:|:-:|:-:|:-:|:-:|
| `store.settings.manage` (dados, tema, horários, pagamentos) | ✓ | ✓ | | | |
| `store.members.manage` | ✓ | | | | |
| `catalog.manage` | ✓ | ✓ | | | |
| `catalog.availability.update` (esgotar/reativar) | ✓ | ✓ | ✓ | ✓ | |
| `orders.read` | ✓ | ✓ | ✓ | ✓ | atribuídos |
| `orders.accept` (aceitar/rejeitar) | ✓ | ✓ | ✓ | | |
| `orders.prepare` (preparo/pronto) | ✓ | ✓ | ✓ | ✓ | |
| `orders.dispatch` (saiu/entregue/retirado) | ✓ | ✓ | ✓ | | atribuídos |
| `orders.cancel` | ✓ | ✓ | ✓ | | |
| `customers.read` | ✓ | ✓ | ✓ | | |
| `customers.manage` (LGPD: exportar/anonimizar) | ✓ | | | | |
| `delivery.manage` (zonas, entregadores, atribuição) | ✓ | ✓ | ✓ | | |
| `coupons.manage` | ✓ | ✓ | | | |
| `payments.read` | ✓ | ✓ | ✓ | | |
| `payments.manage` (baixa manual, estorno) | ✓ | ✓ | | | |
| `reports.read` | ✓ | ✓ | | | |

O `SUPER_ADMIN` tem as permissões `platform.*` (tenants, lojas, usuários, auditoria) e **não** recebe acesso implícito aos dados operacionais das lojas; o suporte exige ação auditada. A matriz fica no banco (`roles`, `permissions`, `role_permissions`), semeada de forma idempotente a partir de uma definição versionada no código.

---

## 9. Máquina de estados do pedido

```text
                      ┌──────────────► PAYMENT_FAILED ──(nova tentativa)──┐
                      │                       │                           │
 checkout online → PENDING_PAYMENT ◄──────────┼───────────────────────────┘
                      │ webhook aprovado      │
 checkout presencial  ▼                       ▼
 ───────────────► PLACED ──aceite──► CONFIRMED ─► PREPARING ─► READY ─┬─► OUT_FOR_DELIVERY ─► DELIVERED
                      │ (auto-aceite pula PLACED)                      └─(retirada)────────────► DELIVERED
                      ├──► REJECTED
                      └──► CANCELED ◄── (de qualquer estado não terminal, com regras abaixo)
```

| De → Para | Ator / permissão | Regras |
|---|---|---|
| `PENDING_PAYMENT → PLACED/CONFIRMED` | SYSTEM (gateway) | só após confirmação consultada no gateway; `CONFIRMED` se `auto_accept_orders` |
| `PENDING_PAYMENT → PAYMENT_FAILED` | SYSTEM | recusado/expirado |
| `PAYMENT_FAILED → PENDING_PAYMENT` | cliente | nova tentativa de pagamento |
| `PLACED → CONFIRMED` | `orders.accept` | |
| `PLACED → REJECTED` | `orders.accept` | motivo obrigatório |
| `CONFIRMED → PREPARING → READY` | `orders.prepare` | |
| `READY → OUT_FOR_DELIVERY` | `orders.dispatch` | só `DELIVERY`; exige entregador atribuído |
| `READY → DELIVERED` | `orders.dispatch` | só `PICKUP` (retirado no balcão) |
| `OUT_FOR_DELIVERY → DELIVERED` | `orders.dispatch` | |
| `* → CANCELED` | cliente (só `PENDING_PAYMENT`/`PLACED`), staff `orders.cancel` | motivo obrigatório para staff; estorno automático se pago online (Fase 6); libera uso de cupom |

Toda transição: (1) valida a tabela acima; (2) `UPDATE ... WHERE id = ? AND status = ? AND version = ?` (o conflito vira `409`); (3) grava `order_status_history` (de, para, ator, usuário, motivo) na **mesma transação**; (4) publica o evento `order.status_changed` após o commit.

---

## 10. Cálculo de valores (sempre no servidor)

1. Carregar produtos **da loja** (não excluídos, disponíveis, categoria ativa, estoque se controlado).
2. Para cada item: `base = promotional_price ?? price`. Validar adicionais: cada opção pertence a um grupo vinculado ao produto, está disponível, respeita `max_quantity`; por grupo, a soma das quantidades fica em `[min_selections, max_selections]`; grupos obrigatórios (`min ≥ 1`) presentes.
3. `unitário = base + Σ(adicional × qtd)` → `linha = unitário × quantidade`; `subtotal = Σ linhas`.
4. Pedido mínimo da loja e da zona de entrega.
5. Cupom: elegível (vigência, ativo, limite global e por cliente, valor mínimo, escopo de produtos/categorias). Percentual → arredondamento *half-up* em centavos, teto `max_discount_amount`; valor fixo → `min(valor, subtotal elegível)`.
6. Taxa de entrega pela zona (bairro ou raio), com frete grátis acima de `free_delivery_from`.
7. `total = subtotal − desconto + taxa` (também garantido por CHECK no banco).

Valores enviados pelo cliente são ignorados. O frontend envia apenas `productId`, `quantity`, `options[{optionId, quantity}]`, `notes`, cupom, modalidade, endereço e forma de pagamento.

---

## 11. Pagamentos e webhooks (Fases 4 e 6)

- `PaymentGateway` (porta): `createPayment`, `getPayment`, `refund`, `parseWebhook`/`verifySignature`. Adaptadores: `ManualGateway` (dinheiro, maquininha e Pix na entrega/retirada) e `MercadoPagoGateway` (Pix, cartão). Stripe e Pagar.me entram como novos adaptadores sem alterar os services.
- Credenciais do gateway **por loja** (cada estabelecimento recebe na própria conta), armazenadas criptografadas (AES-256-GCM com chave em variável de ambiente). O modelo entra na Fase 6.
- Webhook: `POST /api/v1/webhooks/mercado-pago/{storeId}` → validação da assinatura (`x-signature` HMAC) → gravação em `payment_events` (único por evento) → **consulta do pagamento na API do gateway** → transição do pedido em transação → resposta `200` rápida. Evento repetido é reconhecido e ignorado.
- Nunca se marca pagamento como aprovado por informação do frontend.

---

## 12. Entrega

- `store_settings.delivery_fee_mode`: `NEIGHBORHOOD` ou `DISTANCE`.
- **Por bairro:** `delivery_zones.neighborhoods text[]` normalizado (minúsculas, sem acento), índice GIN.
- **Por raio:** faixas com `max_distance_km`; a distância (haversine) vai das coordenadas da loja às do endereço. Sem geocodificação configurada, o modo por raio exige coordenadas do dispositivo. A interface `Geocoder` fica pronta para um provedor de mapas futuro.
- Retirada: sem `deliveries`; instruções em `store_settings.pickup_instructions`.

---

## 13. Convenções da API

| Item | Convenção |
|---|---|
| Versão | Prefixo `/api/v1`. Mudança incompatível → `/api/v2` convivendo |
| Sucesso | `{ "data": ..., "meta"?: {...} }` |
| Erro | `{ "error": { "code", "message", "details"?, "requestId" } }` |
| Status | 200, 201 (+`Location`), 204, 400 validação, 401, 403, 404, 409 conflito/idempotência, 413, 415, 422 regra de negócio, 429 (+`Retry-After`), 500, 503 |
| Paginação | `?page=1&pageSize=20` (máx. 100) → `meta: { page, pageSize, total, totalPages }`; cursor em listas de alto volume (pedidos/KDS) |
| Filtros/ordenação | Query params validados por whitelist; `sort=-createdAt` |
| Dinheiro | String decimal com 2 casas: `"29.90"` |
| Datas | ISO-8601 UTC |
| Idempotência | Header `Idempotency-Key` (obrigatório em `POST /orders` e na criação de pagamentos) |
| Rastreamento | Header `x-request-id` (aceito do cliente se válido, ou gerado) em toda resposta e log |
| Documentação | `GET /api/v1/openapi.json` (OpenAPI 3.1), `GET /api/v1/docs` (Swagger UI, desligável em produção) |

---

## 14. Segurança e LGPD

- **Entrada:** Zod em params/query/body; tamanho máximo de body; `Content-Type` exigido.
- **SQL injection:** só Prisma parametrizado; SQL bruto apenas com template tags parametrizadas.
- **Sessão:** cookie `__Host-fc_session` (HttpOnly, Secure, SameSite=Lax, Path=/), expiração deslizante, rotação no login, revogação no logout e na troca de senha.
- **CSRF:** cookie SameSite=Lax + verificação de `Origin`/`Sec-Fetch-Site` em métodos não seguros + só aceitamos `application/json`.
- **Rate limit:** login, recuperação de senha, checkout e endpoints públicos.
- **Cabeçalhos:** `nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`, CSP restritiva nas respostas da API, HSTS em produção.
- **Logs:** JSON estruturado, redação automática (`password`, `token`, `authorization`, `cookie`, `secret`, `cpf`, `card`...), sem corpo de requisição. Telefone e endereço não são logados.
- **Segredos:** só em variáveis de ambiente, validadas no boot (o processo não sobe com configuração inválida).
- **LGPD:** minimização (o checkout pede só nome, telefone e endereço), `customers.anonymized_at` com rotina de anonimização (nome/telefone/e-mail substituídos; pedidos mantidos para fins fiscais), exportação de dados do titular, `audit_logs` para operações sensíveis, retenção configurável (sessões e eventos de webhook expirados são removidos por job).

---

## 15. Infraestrutura

- `docker-compose.yml`: `postgres` (volume `postgres_data`), `redis` (AOF, volume `redis_data`), `migrate` (job one-shot: `prisma migrate deploy`), `backend`, `frontend`. Health checks em todos; o backend só sobe depois que a migration termina com sucesso. Banco e Redis **não publicam portas** na stack completa.
- `docker-compose.dev.yml`: publica Postgres (`127.0.0.1:5433`) e Redis (`127.0.0.1:6379`) para rodar backend/frontend com hot reload no host, e cria o banco `_test`.
- Imagens: multi-stage, `output: "standalone"`, usuário não-root, `NODE_ENV=production`.
- Produção (Fase 7): `docker-compose.prod.yml` com Caddy, limites de recursos, `restart: unless-stopped`, backup do Postgres (`pg_dump` agendado, fora do container), monitoramento.

---

## 16. Frontend: identidade, temas e experiências

**Tokens institucionais (SaaS)** em `frontend/src/styles/tokens.css`:

| Token | Valor | Uso |
|---|---|---|
| Grafite | `#171717` | texto principal, superfícies escuras, botões secundários |
| Âmbar | `#F59E0B` | ação primária (fundo âmbar + **texto grafite**: contraste 8,3:1) |
| Creme | `#FFF8EE` | fundo de página |
| Verde | `#16A34A` | sucesso/status "aberto"; para **texto** sobre claro usar `#15803D` (contraste AA) |

> Texto âmbar sobre creme não passa no contraste AA; o âmbar é cor de **superfície**, não de texto.

**Tema por loja:** a loja define `primary`, `primaryForeground`, `accent`, `background`, `surface`, `foreground` e `radius` (`store_settings.theme`, validado por Zod). O frontend injeta essas variáveis CSS **só no wrapper da loja virtual** (`[data-scope="storefront"]`); os painéis usam sempre a identidade institucional. O tema é validado no backend (formato e contraste mínimo do par primary/primaryForeground).

**Experiências:** (1) loja virtual mobile-first; (2) painel do estabelecimento; (3) painel SaaS; (4) KDS operacional (tela cheia, fonte grande, alto contraste).

**Diretrizes visuais da loja (das referências):** busca no topo; categorias em *chips* horizontais roláveis; cards com foto grande, nome, preço (promocional com riscado) e botão "+" de toque grande; banner/promoção em destaque; barra inferior fixa com o carrinho sempre visível (quantidade + total); detalhe do produto com foto em destaque, grupos de adicionais e CTA "Adicionar" fixo; no desktop, carrinho em gaveta lateral. Checkout em 4 passos (identificação → entrega/retirada → pagamento → revisão). Nada de identidade fixa de hamburgueria: segmento, textos e cores vêm da loja.

---

## 17. Notas de implementação (Fase 1)

Fatos verificados na implementação que influenciam as próximas fases:

- **Erros do Prisma 7 com driver adapter.** Violação de CHECK chega como `P2039`, com o SQLSTATE `23514` em `meta.driverAdapterError.cause`. Violação de unicidade (`P2002`) informa o **índice** (`constraint.index`), e não os campos. O mapeamento central (`shared/errors/to-app-error.ts`) decide pelo SQLSTATE: CHECK → 422, unique → 409, FK → 409, deadlock/serialização → 409, `statement_timeout` → 503. O `cause.detail` do PostgreSQL contém a linha inteira (possíveis dados pessoais) e **nunca** é exposto nem logado. Os services devem traduzir conflitos esperados (ex.: slug em uso) em erros de domínio próprios.
- **CHECKs e índices parciais** escritos à mão nas migrations são preservados pelo `prisma migrate dev` (verificado: nenhum drift).
- **Overlapping composite FKs** funcionam no Prisma 7 desde que as gravações usem a forma *unchecked* (colunas escalares `tenantId`, `storeId`, `xId`), e não `connect` aninhado.
- **Next.js 16:** a borda da aplicação é `src/proxy.ts` (antigo `middleware.ts`, agora em runtime Node.js). O código exclusivo do Node fica em `instrumentation-node.ts`, importado condicionalmente.
- **ESLint:** o backend usa ESLint 10 (type-aware). O frontend fica no ESLint 9 porque os plugins do `eslint-config-next` 16.5 ainda não suportam o 10.
- **Imagem `migrate`** (~1 GB, contém todas as dependências de build). Por ser um job one-shot, otimizar fica para a Fase 7.
- **Firewall do host:** com `ufw` ativo, após reboot o tráfego entre containers pode ser bloqueado até as redes serem recriadas. A Fase 7 inclui a configuração `ufw` + Docker da VPS.

---

## 18. Roadmap por fases

| Fase | Entregas | Critério de validação |
|---|---|---|
| **1. Fundação** | Estrutura, Docker, Postgres com papéis owner/app, Prisma 7 + **schema completo v1** + migration inicial com CHECKs, env validado, logger, erros padronizados, envelope HTTP, paginação, CORS/request-id/cabeçalhos, health/readiness, OpenAPI, frontend com tokens + página de status consumindo a API | `docker compose up` saudável; testes unitários e de integração (FKs compostas, CHECKs, privilégios do `food_app`) verdes; `typecheck` e `lint` limpos |
| **2. Multi-tenant + Auth** | Seed de papéis/permissões, RLS, `TenantScope`, cadastro/login/logout/sessões/recuperação de senha, rate limit, CSRF, RBAC, CRUD de tenants/lojas/membros, auditoria | Suíte de isolamento + autorização verde |
| **3. Catálogo** | Categorias, produtos, imagens, grupos de adicionais reutilizáveis, disponibilidade, cardápio público com cache | CRUD + regras min/max + isolamento |
| **4. Clientes e pedidos** | Guest session, clientes/endereços, carrinho, checkout idempotente, cálculo, snapshot, máquina de estados, acompanhamento por token, pagamento presencial | Cálculo, idempotência e concorrência testados |
| **5. Operação** | Configuração da loja, horários, KDS (SSE), entregas (bairro/raio), entregadores, cupons | Fluxo completo de pedido até a entrega |
| **6. Pagamentos** | Gateways, Mercado Pago (Pix/cartão), webhooks idempotentes, reembolso | Webhooks assinados, repetidos e fora de ordem testados |
| **7. Produção** | Hardening, Caddy, backups, observabilidade, carga, deploy em VPS | Checklist de produção |
