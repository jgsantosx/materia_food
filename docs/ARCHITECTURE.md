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
| D4 | **Sessões** | JWT stateless | **Token opaco aleatório (256 bits) em cookie HttpOnly/Secure/SameSite=Lax; no banco guardamos só o HMAC-SHA256 do token (chave: `AUTH_SECRET`).** Permite logout real, revogação, listagem de sessões e expiração deslizante. O JWT exigiria uma lista de bloqueio para fazer o mesmo. Com HMAC, uma cópia do banco não permite fabricar nem usar tokens sem o segredo. |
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
| D17 | **Cadastro de conta** (Fase 2) | Cadastro com senha + e-mail de confirmação depois | **Cadastro sem senha: nome + e-mail → link → a pessoa cria a senha.** Quem cadastra o e-mail de outra pessoa não consegue definir a senha dela (ataque de *pre-account takeover*), e a conta só autentica com o e-mail comprovado. O mesmo link serve para convite de equipe e recuperação de senha (`/definir-senha#token=…`). |
| D18 | **E-mail transacional** (Fase 2) | API HTTP de um provedor específico (SES, Resend…) | **SMTP via `nodemailer`.** Cadastro, convites e recuperação de senha precisam de e-mail; SMTP funciona com qualquer provedor sem SDK proprietário. O `nodemailer` é a biblioteca SMTP de referência do Node, sem dependências nativas. Sem `SMTP_URL` o envio fica desligado e o boot avisa (`mail.disabled`). |
| D19 | **E-mail em desenvolvimento** (Fase 2) | Enviar de verdade; logar o link no console | **Mailpit** só no `docker-compose.dev.yml`: captura todo e-mail (nada sai para a internet) e mostra a caixa de entrada em `http://localhost:8025`. Logar links no console vazaria tokens nos logs, o que a regra de logs proíbe. |
| D20 | **Processamento de imagens** (Fase 3) | Guardar o arquivo enviado como veio; otimizador do Next na hora de exibir; serviço externo (Cloudinary, imgix) | **`sharp` 0.35 no backend: toda imagem é decodificada e regravada como WebP** (grande + miniatura `.sm.webp`), com rotação do EXIF aplicada e **todos os metadados removidos**. Motivos: o arquivo original pode trazer GPS/aparelho (LGPD) ou ser um "poliglota" imagem+HTML; WebP reduz muito o peso no celular; o formato é decidido pelos bytes, não pela extensão. O `sharp` já vinha instalado como dependência opcional do Next (mesmo binário pré-compilado, sem node-gyp); agora está declarado com versão exata. Serviço externo adicionaria custo e outro operador de dados. Verificado na imagem Alpine standalone. |
| D21 | **Armazenamento de arquivos** (Fase 3) | S3/MinIO desde já; imagens no banco | **Disco local atrás da interface `StorageDriver`** (`src/lib/storage.ts`), volume Docker `media_data`, servido por `GET /api/v1/public/media/{chave}` com `Cache-Control: immutable` (cada imagem nova recebe chave nova). Uma VPS com uma instância não precisa de object storage; com várias instâncias ou CDN, entra um adaptador S3 sem mudar os módulos. Imagens no banco incham backups e o pool de conexões. |
| D22 | **Cache do cardápio público** (Fase 3) | Sem cache; apagar a chave após cada escrita | **Cache do agregado do cardápio com invalidação por versão** (Redis; memória local sem Redis). O leitor lê a versão antes do banco e grava na chave daquela versão; cada escrita no catálogo incrementa a versão após o commit. Isso elimina a corrida "apaga e o leitor atrasado regrava o dado velho". Status da loja e pausa de pedidos ficam **fora** do cache (lidos a cada requisição). |
| D23 | **Sessão do visitante** (Fase 4) | Carrinho no `localStorage`; exigir conta para comprar | **Sessão anônima no servidor** (`guest_sessions`): cookie `fc_guest` HttpOnly (`__Host-fc_guest` em HTTPS) com token de 256 bits guardado como HMAC, validade deslizante de 30 dias, criada **só na primeira gravação** no carrinho (ler o cardápio não cria nada). O carrinho é único por `(loja, sessão)`, então nunca mistura lojas, e o preço é sempre recalculado no servidor. Carrinho no navegador permitiria adulterar itens e não sobreviveria à troca de dispositivo do mesmo cookie; exigir conta contraria o requisito de compra sem cadastro. |
| D24 | **Criação do pedido** (Fase 4) | Frontend envia os itens no checkout; idempotência só por chave | **O pedido nasce do carrinho do servidor** (o corpo traz só cliente, modalidade, endereço, pagamento e `expectedTotal`). `Idempotency-Key` única por loja + `request_hash` (SHA-256 do corpo canônico): mesma chave e mesmo corpo **da mesma sessão** devolvem o pedido original (`200` + `Idempotent-Replayed: true`); qualquer outra combinação → `409 IDEMPOTENCY_KEY_REUSED`. A linha do carrinho é travada (`SELECT … FOR UPDATE`) e a chave é conferida de novo depois do lock, o que serializa dois envios simultâneos. Se o total recalculado diferir do `expectedTotal` que o cliente viu, `409 TOTAL_CHANGED` e nada é criado. |
| D25 | **Token de acompanhamento** (Fase 4) | Token aleatório devolvido uma única vez | **Token derivado:** `HMAC(AUTH_SECRET, "order-tracking:v1:" + orderId)` (256 bits, base64url); o banco guarda só o HMAC do token. Assim a **repetição idempotente devolve o mesmo link** (a primeira resposta pode ter se perdido na rede) sem guardar o token em claro. É imprevisível sem o segredo. Consequência: trocar o `AUTH_SECRET` invalida os links de acompanhamento, como já acontece com sessões e links por e-mail. A consulta é `POST` com o token no corpo, no escopo do slug da loja (o RLS exige o tenant), e a página o recebe no fragmento (`#token=`). |
| D26 | **Zonas de entrega antecipadas** (Fase 4) | Taxa fixa até a Fase 5 | **Zonas por bairro e por raio já na Fase 4**, porque o checkout precisa calcular a taxa e recusar endereço fora da área. Entregadores, atribuição e status da entrega continuam na Fase 5. Bairros são comparados normalizados (sem acento, minúsculas) e guardados como o lojista digitou. Raio: haversine até as coordenadas da loja, vale a **menor** faixa que cobre o endereço; sem geocodificação, o modo por raio pede a localização do aparelho. |
| D27 | **Pagamento presencial** (Fase 4) | Só o status no pedido | **Registro em `payments` desde já** (provedor `MANUAL`, chave idempotente `order:{id}`), com cada mudança gravada em `payment_events`: criado `PENDING` com o pedido, `APPROVED` quando o pedido é concluído (a equipe recebeu na entrega/retirada) e `CANCELED` se o pedido for cancelado/recusado. A Fase 6 acrescenta os gateways online na mesma estrutura. Pedido com total zero não gera pagamento. |
| D28 | **Atualização das telas** (Fase 4) | WebSocket/SSE já na Fase 4 | **Polling** (painel a cada 10 s, acompanhamento do cliente a cada 15 s, só com a aba visível). É suficiente para o volume de uma loja e não exige infraestrutura nova; o SSE da Fase 5 (D13) substitui o polling no KDS e no quadro de pedidos. |
| D29 | **Tempo real** (Fase 5, concretiza D13) | WebSocket; evento com o pedido completo | **SSE em `GET /api/v1/stores/{id}/events` com eventos só de aviso** (`order.created`/`order.updated`: id, número, status, versão, horário). A tela relê pela API normal, então permissões e mascaramento de dados continuam num único lugar e nenhum dado de cliente trafega no canal. Publicação **depois do commit** (um rollback nunca anuncia nada). Barramento: `EventEmitter` local ou, com `REDIS_URL`, `PUBLISH` + uma única conexão `PSUBSCRIBE fc:events:store:*` por instância. O papel `DELIVERY` só recebe eventos dos pedidos atribuídos a ele. Limites: 8 conexões por usuário, 120 conexões a cada 15 min, heartbeat de 25 s, conexão encerrada após 15 min (o navegador reconecta sozinho). O cliente mantém uma releitura de segurança a cada 60 s e volta ao polling de 10 s se o fluxo cair. |
| D30 | **Cupons** (Fase 5) | Validar no frontend; contar usos com `count(*)` | **Regra pura (`coupon-rules.ts`) usada pela revisão e pelo pedido; uso registrado com `UPDATE coupons SET usage_count = usage_count + 1 WHERE … AND (usage_limit IS NULL OR usage_count < usage_limit)`** na transação do pedido: dois pedidos disputando o último uso nunca passam juntos (testado). O limite por cliente é conferido **só na criação do pedido**, pelo telefone: a revisão não consulta histórico por telefone, para não virar um oráculo de "este número já comprou aqui". Cancelamento/recusa devolve o uso. Cupom já usado não é apagado: é arquivado (o código fica reservado e os pedidos mantêm `coupon_code`). |
| D31 | **Entregadores e despacho** (Fase 5) | Entregador = usuário obrigatório; atribuição livre | **Entregador é da empresa** (vale para todas as lojas), com nome e telefone; **opcionalmente vinculado** a um membro de papel Entregador, que passa a ver no painel só as entregas dele. Atribuir é possível até o pedido sair; `READY → OUT_FOR_DELIVERY` exige entregador (`409 COURIER_REQUIRED`, conferido **depois** da permissão: quem não pode despachar recebe 403). Nova transição `OUT_FOR_DELIVERY → READY` ("não entregue", motivo obrigatório): a entrega fica `FAILED` com o motivo e o pedido pode ser reatribuído. Entregador com entrega em andamento não pode ser removido (`409 COURIER_BUSY`). |
| D32 | **Horários de funcionamento** (Fase 5) | Abrir/fechar manualmente; horários no fuso UTC | **Grade semanal em minutos no fuso da loja** (`stores.timezone`), até 3 turnos por dia; fechar antes de abrir = turno que vira a madrugada; sem horários = sem restrição. O backend calcula "aberta agora", o horário de fechamento e a próxima abertura (`schedule`), recusa sobreposição (inclusive sábado→domingo) e usa a mesma regra no checkout (`STORE_CLOSED` com a mensagem "Abre amanhã às 18:00"). O botão de pausa continua existindo e prevalece. |
| D33 | **Tema da loja** (Fase 5) | Tema livre com 7 tokens; CSS customizado | **Só cor principal, cor de fundo e estilo de cantos**, em `#RRGGBB`. A cor do texto sobre a cor principal e o tom de hover são **calculados** (grafite, branco ou preto, o que passar de 4,5:1). Fundo escuro é recusado porque o texto da loja é grafite. Menos liberdade, mas nenhuma loja consegue publicar um cardápio ilegível nem injetar CSS. Aplicado por variáveis `--store-*` só no wrapper `[data-scope="storefront"]`. |
| D34 | **LGPD: direitos do titular** (Fase 5) | Apagar o cliente e os pedidos | **Exportação em JSON e anonimização irreversível, só para o proprietário** (`customers.manage`). Anonimizar troca nome por "Cliente anonimizado", remove telefone, e-mail, vínculo de conta, endereços salvos, carrinhos, observações e o endereço exato das entregas; **mantém** valores, itens, datas e bairro/cidade (obrigação fiscal e relatórios). Exige digitar `ANONIMIZAR`, é recusada com pedido em andamento e fica na auditoria sem dados pessoais. |

### Versões fixadas (dez/2026)

Node 24 LTS (imagens Docker; mínimo 20.19 no desenvolvimento) · Next.js 16.5 · React 19 · TypeScript 6.0 · Prisma 7.10 (client sem engine Rust, driver adapter `pg` 8.23) · PostgreSQL 17 · Redis 8 · Zod 4 · Vitest 4 · Tailwind CSS 4 · `@node-rs/argon2` 2.2 · `nodemailer` 10.6 · `sharp` 0.35 · Mailpit 1.34 (só dev).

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
│   │   │   ├── catalog/  categories/  products/  option-groups/  media/
│   │   │   ├── customers/  carts/  orders/  payments/
│   │   │   ├── delivery/  kitchen/  coupons/  notifications/  reports/
│   │   ├── shared/
│   │   │   ├── cache/              # cache opcional (Redis ou memória), invalidação por versão
│   │   │   ├── database/           # Prisma client, contexto de tenant, transações
│   │   │   ├── errors/             # AppError + mapeamento (Zod, Prisma, desconhecido)
│   │   │   ├── http/               # envelope de resposta, wrapper de rota, parsing, paginação, OpenAPI
│   │   │   ├── middleware/         # pipeline de contexto por requisição (auth, tenant, rate limit)
│   │   │   ├── security/           # CORS, cabeçalhos, tokens, CSRF
│   │   │   ├── validators/         # schemas Zod reutilizáveis (uuid, telefone, CEP, dinheiro)
│   │   │   └── utils/
│   │   ├── config/                 # env (validado), registro do OpenAPI
│   │   ├── lib/                    # clientes de infraestrutura (logger, redis, mailer, storage)
│   │   ├── generated/prisma/       # client gerado (gitignored)
│   │   ├── instrumentation.ts      # hook de boot do Next (delegação por runtime)
│   │   ├── instrumentation-node.ts # validação de env no boot (runtime Node.js)
│   │   └── proxy.ts                # CORS, request-id, cabeçalhos (borda do Next 16)
│   ├── tests/{unit,integration}/
│   ├── Dockerfile  .env.example  prisma.config.ts  next.config.ts
├── frontend/
│   ├── src/app/                    # rotas: /loja/[slug] (cardápio público), /painel (+ /painel/lojas/[storeId]/cardapio), contas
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
      ├─ contexto: requireSession → requireTenantAccess/requireStoreAccess (membership + permissão)
      │            ou slug → store ativa → tenant ativo                  (rotas públicas)
      ├─ service.metodo(access, dto)      → regras de negócio
      │    └─ withTenant(tenantId, db => …) → transação com app.tenant_id (RLS) + filtro explícito
      └─ ok()/created()/paginated()       → { data, meta }
```

Regras:

1. **Route Handlers não contêm regra de negócio.** Eles fazem parse, montam o contexto, chamam o service e devolvem a resposta.
2. **Services** orquestram regras e transações e não conhecem `Request`/`Response`.
3. **Acesso a dados de tenant** acontece dentro de `withTenant(tenantId, (db) => …)` (`shared/database/tenant-context.ts`): uma transação que primeiro executa `set_config('app.tenant_id', …, true)`. O `db` recebido tem o tipo marcado `TenantDb`; funções auxiliares que gravam dados de tenant exigem `TenantDb` na assinatura, então não compilam com um client sem contexto. Os services usam o Prisma diretamente (ele já é o *data mapper*); uma camada de repositories só seria criada onde houver consulta reaproveitada por vários services. O filtro explícito por `tenantId`/`storeId` continua obrigatório mesmo com o RLS: são camadas independentes.
4. **DTOs de saída** são montados explicitamente (whitelist de campos) e nunca devolvem a entidade do Prisma inteira. Isso evita vazar `passwordHash`, `trackingTokenHash` ou dados de outros clientes.
5. **Erros** são lançados como `AppError` (ou subclasses) e convertidos num único ponto.

---

## 5. Módulos e responsabilidades

| Módulo | Responsabilidade | Fase |
|---|---|---|
| `health` | Liveness (`/health`) e readiness (`/health/ready`: banco + Redis) | 1 |
| `auth` | Cadastro sem senha, definição de senha por link (cadastro/convite/recuperação), login, logout, sessões (listar/encerrar), troca de senha, limpeza periódica de sessões e links expirados | 2 |
| `access` | Matriz RBAC no código (`permissions.ts`) + seed idempotente; `requireTenantAccess`, `requireStoreAccess`, `requirePlatformAccess` | 2 |
| `users` | `GET/PATCH /me`: perfil e vínculos ativos (empresas, papéis, permissões, lojas visíveis) | 2 |
| `tenants` | Onboarding (empresa + primeira loja + vínculo OWNER), leitura e edição da empresa | 2 |
| `stores` | Criação de unidades, leitura e edição da loja (dados, slug, domínio, endereço, coordenadas, status); logo e banner (Fase 3). Tema, horários e pagamentos na Fase 5 | 2 / 3 / 5 |
| `members` | Equipe: convite (conta nova ou existente), papel/loja, remoção, reenvio de convite, regra do último proprietário | 2 |
| `audit` | Registro de operações sensíveis na mesma transação da operação; consulta por empresa e da plataforma | 2 |
| `platform` | SUPER_ADMIN: listar/criar/suspender empresas, status de lojas, auditoria da plataforma | 2 |
| `catalog` | Cardápio público (agregado categorias → produtos → adicionais, ETag), **regras de disponibilidade** (`availability.ts`, funções puras reutilizadas na Fase 4), limites por loja, ordenação por lista completa, cache versionado | 3 |
| `categories` | CRUD, ordenação, ativação, imagem; exclusão só de categoria vazia | 3 |
| `products` | CRUD, preço/promoção (Decimal), SKU único por loja, disponibilidade e estoque (equipe operacional), destaque/mais vendido, fotos (até 10, capa = primeira), vínculo com grupos de adicionais | 3 |
| `option-groups` | Grupos de adicionais reutilizáveis (mínimo/máximo de escolhas), opções com preço adicional e quantidade máxima, esgotar/reativar opção | 3 |
| `media` | Validação e conversão de imagens (`sharp`), chaves geradas pelo servidor, leitura pública | 3 |
| `guest` | Sessão anônima do visitante (cookie HttpOnly), criação preguiçosa, limpeza de sessões expiradas | 4 |
| `customers` | Clientes do tenant (find-or-create pelo telefone no checkout), endereços lembrados, consulta pela equipe. Exportação/anonimização (LGPD) na Fase 5 | 4 / 5 |
| `carts` | Carrinho por loja + sessão de visitante, revalidação de preço/disponibilidade/estoque a cada leitura, aviso de preço alterado | 4 |
| `orders` | Revisão (`preview`), criação idempotente, cálculo no servidor (`pricing.ts`, funções puras), snapshot, máquina de estados (`order-state.ts`), histórico, acompanhamento e cancelamento por token, quadro da equipe | 4 |
| `delivery` | Zonas (bairro/raio) e cálculo de taxa (`delivery-fee.ts`, funções puras) na Fase 4; entregadores, atribuição e status da entrega na Fase 5 | 4 / 5 |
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
- **Order.tracking_token_hash**: o token (256 bits, base64url) é derivado do ID do pedido com HMAC (D25) e o banco guarda só o HMAC dele; a repetição idempotente devolve o mesmo token.
- **Order.idempotency_key + request_hash**: repetir a mesma chave com o mesmo payload, na mesma sessão de visitante, devolve o pedido original; a mesma chave com payload diferente (ou de outra sessão) → `409`.
- **delivery_zones.neighborhoods** guarda os bairros como o lojista digitou; a comparação com o endereço é feita na aplicação, normalizada (sem acento, minúsculas). O volume (até 100 zonas por loja) não justifica índice.

---

## 7. Isolamento multi-tenant: como é garantido

Defesa em camadas: uma falha em qualquer camada é contida pelas seguintes.

| Camada | Mecanismo | Protege contra |
|---|---|---|
| 1. Resolução no servidor | Slug/storeId da URL → `stores` (status ativo, tenant ativo). Para gestão: a sessão precisa ter **membership ativa** no tenant (e na loja, se restrita) com a **permissão** exigida. `tenantId` nunca vem do cliente. | Acesso a uma loja alheia trocando IDs na URL |
| 2. Escopo obrigatório nos repositories | Todo método recebe `TenantScope` e aplica `where: { tenantId, storeId, ... }` (chaves únicas compostas `storeId_id`). Updates/deletes usam `updateMany/deleteMany` com escopo ou `where` único composto: um ID de outra loja resulta em **404**, nunca em alteração. | Bug de lógica em service |
| 3. FKs compostas | Seção 6.3: referências cruzadas entre lojas são rejeitadas pelo banco. | Injeção de IDs de outra loja em payloads (ex.: `productId` alheio no carrinho) |
| 4. Row-Level Security (Fase 2) | `ENABLE` + `FORCE ROW LEVEL SECURITY` em **todas** as tabelas com `tenant_id` (26 tabelas operacionais + `audit_logs`), política `tenant_isolation`: `tenant_id = app_current_tenant_id()`. A aplicação conecta com o papel **`food_app`** (sem `BYPASSRLS`, sem DDL). Cada operação de tenant roda em `withTenant`, que executa `set_config('app.tenant_id', $1, true)` (escopo de transação, seguro com pool). Sem contexto, as consultas a essas tabelas devolvem **zero linhas** e as gravações falham. | Consulta que "esqueceu" o filtro de tenant |
| 5. Testes automatizados | `tests/integration/api/tenant-isolation.test.ts`: o OWNER de A, com todas as permissões, tenta ler/criar/alterar/excluir empresa, lojas, membros e auditoria de B trocando IDs na URL e no corpo → 404/422 e nenhuma alteração. `authorization.test.ts`: matriz papel × rota. `row-level-security.test.ts`: RLS no banco, incluindo um teste que **falha se alguma tabela com `tenant_id` ficar sem política**. | Regressões |

**Exceções ao RLS (tabelas de diretório):** `stores` e `memberships` são consultadas *antes* de existir um tenant em contexto (resolver slug/domínio → loja; descobrir as empresas do usuário logado) e por isso não têm RLS. São protegidas pelas camadas 1–3: todo acesso passa por `requireTenantAccess`/`requireStoreAccess` e filtra por `tenantId` explicitamente. `audit_logs` tem RLS com `tenant_id IS NOT DISTINCT FROM app_current_tenant_id()`: sem contexto, só registros de plataforma (`tenant_id` nulo); no contexto de uma empresa, só os dela. `users`, `sessions`, `user_tokens`, `roles` e `permissions` não pertencem a tenant.

**Ordem das verificações de acesso (`modules/access/access.service.ts`):** sem sessão → 401; sem vínculo ativo com a empresa (ou com a loja, se o vínculo for restrito a uma unidade) → **404**, para não revelar que o recurso existe; empresa suspensa/cancelada → 403 `TENANT_INACTIVE`; vínculo sem a permissão exigida → 403. O vínculo é relido do banco a cada requisição, então remover um membro ou suspender uma empresa tem efeito imediato.

Papéis do PostgreSQL:

- `postgres`: superusuário, usado só para bootstrap.
- `food_owner`: dono do schema, roda migrations (`DATABASE_MIGRATION_URL`).
- `food_app`: apenas `SELECT/INSERT/UPDATE/DELETE`, sem `CREATE`, sem `BYPASSRLS` (`DATABASE_URL`).

Domínios personalizados: `stores.custom_domain` (único). O frontend chama `GET /api/v1/public/stores/resolve?host=` para mapear host → slug, e o Caddy consulta `GET /api/v1/public/domains/verify?domain=` antes de emitir certificado.

---

## 8. RBAC

| Permissão | OWNER | MANAGER | ATTENDANT | KITCHEN | DELIVERY |
|---|:-:|:-:|:-:|:-:|:-:|
| `tenant.manage` (dados cadastrais da empresa; ver CPF/CNPJ) | ✓ | | | | |
| `stores.create` (novas unidades) | ✓ | | | | |
| `audit.read` (auditoria da empresa) | ✓ | | | | |
| `store.read` (dados da loja) | ✓ | ✓ | ✓ | ✓ | ✓ |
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

O `SUPER_ADMIN` tem `platform.tenants.manage`, `platform.stores.manage` e `platform.audit.read`, e **não** recebe acesso implícito aos dados operacionais das lojas (testado: `GET /stores/{id}` responde 404 para ele); o suporte exige ação auditada. `CUSTOMER` existe como papel, mas não vira vínculo de equipe (o checkout é sem login). A matriz fica no banco (`roles`, `permissions`, `role_permissions`), sincronizada pelo seed a partir de `backend/src/modules/access/permissions.ts`: o seed também **remove** concessões que não estão no código, e um teste compara banco × código.

Regras de vínculo:

- Uma pessoa pode ter vínculos com várias empresas, com papéis diferentes (`GET /me` lista todos).
- Um vínculo pode valer para a empresa inteira ou ficar restrito a uma loja (`storeId`). OWNER é sempre da empresa inteira (CHECK no banco).
- Operações que exigem a empresa inteira (criar loja, administrar equipe, auditoria) negam vínculos restritos a uma loja.
- A empresa nunca fica sem OWNER ativo: rebaixar ou remover o último é recusado (`LAST_OWNER`). Duas remoções simultâneas são serializadas com `SELECT … FOR UPDATE` na linha do tenant (testado com requisições concorrentes).

---

## 9. Máquina de estados do pedido

```text
                      ┌──────────────► PAYMENT_FAILED ──(nova tentativa)──┐
                      │                       │                           │
 checkout online → PENDING_PAYMENT ◄──────────┼───────────────────────────┘
                      │ webhook aprovado      │
 checkout presencial  ▼                       ▼
 ───────────────► PLACED ──aceite──► CONFIRMED ─► PREPARING ─► READY ─┬─► OUT_FOR_DELIVERY ─► DELIVERED
                      │ (auto-aceite: SYSTEM aceita na hora)           └─(retirada)────────────► DELIVERED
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
| `READY → OUT_FOR_DELIVERY` | `orders.dispatch` | só `DELIVERY`; exige entregador atribuído (`409 COURIER_REQUIRED`); entrega → `PICKED_UP` |
| `READY → DELIVERED` | `orders.dispatch` | só `PICKUP` (retirado no balcão) |
| `OUT_FOR_DELIVERY → DELIVERED` | `orders.dispatch` | entrega → `DELIVERED` |
| `OUT_FOR_DELIVERY → READY` | `orders.dispatch` | "não entregue" (Fase 5): motivo obrigatório; entrega → `FAILED` com o motivo; pode ser reatribuída e sair de novo |
| `* → CANCELED` | cliente (só `PENDING_PAYMENT`/`PLACED`), staff `orders.cancel` | motivo obrigatório para staff; devolve o estoque baixado; estorno automático se pago online (Fase 6); libera uso de cupom (Fase 5) |

Toda transição: (1) valida a tabela acima (`409 INVALID_STATUS_TRANSITION`); (2) `UPDATE ... WHERE id = ? AND status = ? AND version = ?`, com a versão que a tela mostrava quando enviada (`409 ORDER_VERSION_CONFLICT`); (3) grava `order_status_history` (de, para, ator, usuário, motivo) na **mesma transação**, junto com os carimbos de tempo, o status da entrega e os registros de pagamento; (4) publica o evento `order.updated` (ou `order.created`, no checkout) **após o commit** (D29). Com auto-aceite, o histórico registra `PLACED` (cliente) e, em seguida, `CONFIRMED` (sistema, "Aceite automático").

O papel `DELIVERY` só vê os pedidos atribuídos a ele (lista, detalhe, transições e eventos SSE). Telefone e endereço completo do cliente aparecem só para quem tem `customers.read` ou `orders.dispatch`; a cozinha vê nome, bairro e itens.

---

## 10. Cálculo de valores (sempre no servidor)

1. Carregar produtos **da loja** (não excluídos, disponíveis, categoria ativa, estoque se controlado).
2. Para cada item: `base = promotional_price ?? price`. Validar adicionais: cada opção pertence a um grupo vinculado ao produto, está disponível, respeita `max_quantity`; por grupo, a soma das quantidades fica em `[min_selections, max_selections]`; grupos obrigatórios (`min ≥ 1`) presentes.
3. `unitário = base + Σ(adicional × qtd)` → `linha = unitário × quantidade`; `subtotal = Σ linhas`.
4. Pedido mínimo da loja e da zona de entrega.
5. Cupom: elegível (vigência, ativo, limite global e por cliente, valor mínimo, escopo de produtos/categorias). Percentual → arredondamento *half-up* em centavos, teto `max_discount_amount`; valor fixo → `min(valor, subtotal elegível)`.
6. Taxa de entrega pela zona (bairro ou raio), com frete grátis acima de `free_delivery_from`.
7. `total = subtotal − desconto + taxa` (também garantido por CHECK no banco).

Valores enviados pelo cliente são ignorados. O frontend envia ao carrinho apenas `productId`, `quantity`, `options[{optionId, quantity}]` e `notes`; no checkout, cliente, modalidade, endereço, forma de pagamento, código do cupom e o `expectedTotal` que ele viu na revisão, usado só para detectar mudança (`409 TOTAL_CHANGED`), nunca como valor. O mesmo cálculo serve a revisão (`POST /checkout/preview`) e a criação do pedido, e o estoque é baixado na transação do pedido com `UPDATE … WHERE stock_quantity >= qtd` (duas compras do último item não passam juntas). O mesmo vale para o último uso de um cupom (D30). Ordem de avaliação do cupom: ativo → vigência → limite total → limite por cliente (só no pedido) → valor mínimo (subtotal dos itens, sem entrega) → itens elegíveis → desconto maior que zero; cada falha tem um código (`COUPON_EXPIRED`, `COUPON_MINIMUM_NOT_MET`…) e mensagem em português.

---

## 11. Pagamentos e webhooks (Fases 4 e 6)

- `PaymentGateway` (porta): `createPayment`, `getPayment`, `refund`, `parseWebhook`/`verifySignature`. Adaptadores: `ManualGateway` (dinheiro, maquininha e Pix na entrega/retirada) e `MercadoPagoGateway` (Pix, cartão). Stripe e Pagar.me entram como novos adaptadores sem alterar os services.
- Credenciais do gateway **por loja** (cada estabelecimento recebe na própria conta), armazenadas criptografadas (AES-256-GCM com chave em variável de ambiente). O modelo entra na Fase 6.
- Webhook: `POST /api/v1/webhooks/mercado-pago/{storeId}` → validação da assinatura (`x-signature` HMAC) → gravação em `payment_events` (único por evento) → **consulta do pagamento na API do gateway** → transição do pedido em transação → resposta `200` rápida. Evento repetido é reconhecido e ignorado.
- Nunca se marca pagamento como aprovado por informação do frontend.
- **Fase 4 (presencial):** dinheiro (com troco), cartão e Pix na entrega/retirada; a loja escolhe quais aceita. O registro `MANUAL` e seus eventos seguem D27; só a equipe, ao concluir o pedido, faz o pagamento virar `APPROVED`.

---

## 12. Entrega

- `store_settings.delivery_fee_mode`: `NEIGHBORHOOD` ou `DISTANCE`.
- **Por bairro:** `delivery_zones.neighborhoods text[]`, comparado normalizado (minúsculas, sem acento) com o bairro e, se informada, a cidade da zona. Um mesmo bairro não pode estar em duas zonas ativas da mesma cidade, ou quando uma delas não define cidade (`409 NEIGHBORHOOD_CONFLICT`).
- **Por raio:** faixas com `max_distance_km`; a distância (haversine) vai das coordenadas da loja às do endereço. Sem geocodificação configurada, o modo por raio exige coordenadas do dispositivo. A interface `Geocoder` fica pronta para um provedor de mapas futuro.
- Retirada: sem `deliveries`; instruções em `store_settings.pickup_instructions`.
- Pedido mínimo efetivo = o maior entre o da loja e o da zona. Frete grátis quando o subtotal atinge `free_delivery_from`. Previsão = preparo da loja + tempo máximo da zona.
- As configurações avisam (`warnings`) quando a entrega está ligada sem zona ativa do modo escolhido, ou no modo por distância sem coordenadas da loja.
- **Entregadores (Fase 5, D31):** cadastro por empresa (até 200), com vínculo opcional a um membro de papel Entregador (`GET /couriers/candidates` lista quem pode ser vinculado). `PUT /stores/{id}/orders/{orderId}/courier` atribui, troca ou remove (`courierId: null`) enquanto o pedido está entre Recebido e Pronto e a entrega está pendente, atribuída ou falhou. Status da entrega: `PENDING → ASSIGNED → PICKED_UP → DELIVERED`, ou `FAILED` (não entregue) → reatribuível.
- **Telas:** despacho (pedidos de entrega por situação, atribuição, saída, entregue, não entregue com motivo) e "Minhas entregas" no celular do entregador (endereço, link para o mapa, ligar/WhatsApp, valor a cobrar e troco).

---

## 13. Convenções da API

| Item | Convenção |
|---|---|
| Versão | Prefixo `/api/v1`. Mudança incompatível → `/api/v2` convivendo |
| Sucesso | `{ "data": ..., "meta"?: {...} }` |
| Erro | `{ "error": { "code", "message", "details"?, "requestId" } }` |
| Status | 200, 201 (+`Location`), 204, 400 validação, 401, 403, 404, 409 conflito/idempotência, 413, 415, 422 regra de negócio, 429 (+`Retry-After`), 500, 503 |
| Paginação | `?page=1&pageSize=20` (máx. 100) → `meta: { page, pageSize, total, totalPages }`. Pedidos também usam páginas (o quadro lê só os ativos); cursor fica para o histórico de alto volume, se a medição pedir |
| Filtros/ordenação | Query params validados por whitelist; `sort=-createdAt` |
| Dinheiro | String decimal com 2 casas: `"29.90"` |
| Datas | ISO-8601 UTC |
| Idempotência | Header `Idempotency-Key` (16–100 caracteres `[A-Za-z0-9_-]`; obrigatório em `POST /orders` e na criação de pagamentos). Repetição → `200` + `Idempotent-Replayed: true` |
| Rastreamento | Header `x-request-id` (aceito do cliente se válido, ou gerado) em toda resposta e log |
| Uploads | `multipart/form-data` com um arquivo no campo `file` (+ campos de texto); 415 se não for multipart, 413 acima de 8 MB, 422 `INVALID_IMAGE` se o conteúdo não for JPEG/PNG/WebP válido |
| Reordenação | `PUT .../order` com a **lista completa** de IDs na nova ordem (422 `ORDER_MISMATCH` se faltar, sobrar ou repetir) |
| Cache HTTP | Padrão `no-store`. Cardápio público: `ETag` + `no-cache` (304 sem corpo). Imagens: `public, max-age=31536000, immutable` |
| Documentação | `GET /api/v1/openapi.json` (OpenAPI 3.1), `GET /api/v1/docs` (Swagger UI, desligável em produção). Um teste garante que **toda rota implementada está documentada** e vice-versa |

---

## 14. Segurança e LGPD

- **Entrada:** Zod em params/query/body; tamanho máximo de body; `Content-Type` exigido.
- **SQL injection:** só Prisma parametrizado; SQL bruto apenas com template tags parametrizadas.
- **Sessão:** cookie `__Host-fc_session` em HTTPS (`fc_session` em `http://localhost`), HttpOnly, Secure (HTTPS), SameSite=Lax, Path=/, sem Domain. Inatividade máxima de 7 dias (renovada a cada 15 min de uso), limite absoluto de 30 dias, no máximo 20 sessões ativas por usuário (as mais antigas são encerradas). Login cria uma sessão nova; logout revoga no servidor; troca de senha encerra as outras sessões; redefinição por link encerra todas.
- **Senhas:** Argon2id (m=19 MiB, t=2, p=1), mínimo 10 / máximo 128 caracteres, diferente do e-mail. Hashes com parâmetros antigos são refeitos no próximo login.
- **Links por e-mail:** token de 256 bits, guardado como HMAC, uso único, validade de 24 h (cadastro), 7 dias (convite) ou 1 h (recuperação); um link novo invalida o anterior do mesmo tipo. O token vai no **fragmento** da URL (`#token=`), que o navegador não envia ao servidor, a proxies nem no `Referer`, e a página o remove da barra de endereço ao ler.
- **Anti-enumeração:** cadastro e recuperação respondem sempre 202 com a mesma mensagem; o e-mail é enviado em segundo plano (o tempo de resposta não depende de a conta existir). Login com e-mail inexistente executa uma verificação Argon2 descartável e devolve o mesmo `INVALID_CREDENTIALS`.
- **CSRF:** verificado na borda (`src/proxy.ts` → `shared/security/csrf.ts`) para métodos não seguros: `Sec-Fetch-Site: same-origin`/`none` passa; com `Origin`, só origens confiáveis (CORS + `BACKEND_URL`) ou, em navegador sem `Sec-Fetch-Site`, o mesmo host; `Origin: null` é bloqueada; cliente sem `Origin` nem `Sec-Fetch-Site` (curl, servidor-servidor) passa, porque não carrega cookies de vítima. Rejeição: 403 `CSRF_REJECTED`. `/api/v1/webhooks/*` é isento (autenticado por assinatura na Fase 6). Somam-se o SameSite=Lax e a exigência de `application/json`.
- **Rate limit** (janela fixa; Redis com fallback automático para memória; chaves pseudonimizadas com HMAC, sem e-mail/IP em claro):

  | Regra | Limite |
  |---|---|
  | Login por IP / por e-mail | 30 / 10 a cada 15 min (o contador do e-mail zera após login correto) |
  | Cadastro por IP · recuperação por IP | 10 por hora cada |
  | E-mails por endereço (cadastro, recuperação) | 3 por hora (a resposta não muda) |
  | Links (inspecionar/definir senha) por IP | 30 a cada 15 min |
  | Troca de senha por usuário | 10 a cada 15 min |
  | Novas empresas por usuário · convites por empresa | 5 por dia · 50 por hora |
  | Envio de imagens por loja | 200 por hora |
  | Novas sessões de visitante por IP | 60 por hora |
  | Escritas no carrinho por sessão | 300 por hora |
  | Revisão do checkout por sessão | 120 por hora |
  | Pedidos por sessão · por IP | 10 · 30 por hora |
  | Acompanhamento por IP · cancelamento pelo cliente por IP | 120 a cada 15 min · 20 por hora |

- **IP do cliente:** `TRUSTED_PROXY_HOPS` (padrão 1) define quantos proxies confiáveis adicionam `X-Forwarded-For`; vale o N-ésimo IP a partir da direita. **Limitação conhecida até a Fase 7:** o Next só preenche o cabeçalho quando ele não vem, e o rewrite `/api/*` do frontend o repassa como recebido. Sem um proxy de borda que reescreva o `X-Forwarded-For` (o Caddy da Fase 7), um cliente com acesso direto às portas consegue forjar o IP e contornar os limites **por IP**. Os limites por conta/e-mail continuam valendo. Por isso o compose publica as portas só em `127.0.0.1`, e o backend não deve ser exposto diretamente.
- **Uploads (Fase 3):** limite real de bytes no fluxo (não só no `Content-Length`); formato pela assinatura dos bytes **e** pelo decodificador; teto de 40 megapixels decodificados (bomba de descompressão); mínimo 200×200 px; imagem sempre regravada em WebP sem metadados; nome e `Content-Type` enviados são ignorados; a chave do arquivo é um UUID gerado pelo servidor e a rota pública só aceita chaves no formato exato (`stores/{uuid}/{products|categories|branding}/{uuid}(.sm).webp`), servidas com `Content-Security-Policy: default-src 'none'; sandbox`. O arquivo é gravado antes da transação e apagado se ela falhar; a imagem anterior só é apagada depois do commit. CSRF vale para multipart (mesma checagem de origem).
- **Loja virtual (Fase 4):** sessão de visitante em cookie HttpOnly/SameSite=Lax (`__Host-` e Secure em HTTPS), token guardado como HMAC; carrinho e pedidos presos à loja do slug e à sessão; o acompanhamento só mostra primeiro nome, bairro/cidade, itens e valores (nada de telefone ou endereço completo); um token inválido responde 404 sem distinguir "não existe" de "outra loja". Nenhum endpoint público procura cliente pelo telefone.
- **Cardápio público:** o tenant vem do slug resolvido no servidor; lojas em rascunho, desativadas ou de empresa suspensa respondem 404; SKU, estoque, posições e itens excluídos nunca saem na resposta. Os preços exibidos são informativos: o pedido (Fase 4) recalcula tudo no servidor.
- **Cabeçalhos:** `nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`, CSP restritiva nas respostas da API, HSTS em produção.
- **Logs:** JSON estruturado, redação automática (`password`, `token`, `authorization`, `cookie`, `secret`, `cpf`, `card`...), sem corpo de requisição. Telefone e endereço não são logados.
- **Segredos:** só em variáveis de ambiente, validadas no boot (o processo não sobe com configuração inválida).
- **Tempo real (Fase 5):** o SSE exige sessão e `orders.read` na loja; os eventos não carregam dados de cliente (D29). Conexões: 8 abertas por usuário, 120 a cada 15 min.
- **Cupons:** códigos normalizados (maiúsculas, `[A-Z0-9_-]`, 3–40); cupom de outra loja responde como inexistente; a revisão não revela uso por telefone (D30).
- **Tema:** só `#RRGGBB` validado no backend e de novo no frontend antes de virar variável CSS (D33).
- **LGPD:** minimização (o checkout pede só nome, telefone e endereço; os dados lembrados para o próximo pedido ficam **só no aparelho**, por escolha do cliente), exportação dos dados do titular em JSON (`GET /customers/{id}/export`) e anonimização irreversível (`POST /customers/{id}/anonymize`), só para o proprietário (D34), `audit_logs` para operações sensíveis, retenção configurável (sessões e eventos de webhook expirados são removidos por job).

---

## 15. Infraestrutura

- `docker-compose.yml`: `postgres` (volume `postgres_data`), `redis` (AOF, volume `redis_data`), volume `media_data` (imagens enviadas, montado no backend em `/app/storage`; **entra no backup junto com o banco**), `migrate` (job one-shot: `prisma migrate deploy` + `prisma db seed`; também executa `npm run admin:create`), `backend`, `frontend`. Health checks em todos; o backend só sobe depois que a migration termina com sucesso. Banco e Redis **não publicam portas** na stack completa.
- `docker-compose.dev.yml`: publica Postgres (`127.0.0.1:5433`) e Redis (`127.0.0.1:6379`) para rodar backend/frontend com hot reload no host, cria o banco `_test` e adiciona o **Mailpit** (caixa de entrada em `127.0.0.1:8025`, SMTP em `127.0.0.1:1025`). O `scripts/setup-dev-env.sh` grava `COMPOSE_FILE=docker-compose.yml:docker-compose.dev.yml` no `.env` de dev, para que qualquer `docker compose …` aplique o override. Sem ele, um `docker compose run` recriaria o Postgres sem a porta publicada.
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

**Tema por loja (Fase 5, D33):** a loja escolhe cor principal, cor de fundo e cantos (arredondados, suaves ou retos) em `store_settings.theme`. O backend devolve o tema resolvido (cor de hover e cor do texto sobre a principal calculadas para contraste ≥ 4,5:1) e recusa fundo escuro. O frontend injeta `--store-*` **só no wrapper da loja virtual** (`[data-scope="storefront"]`: cardápio, checkout e acompanhamento); os painéis usam sempre a identidade institucional. O editor mostra uma prévia com o mesmo cálculo.

**Imagens no frontend:** o backend já entrega WebP em dois tamanhos, então a loja usa `<img srcset>` (miniatura 480w / grande 1280w, `loading="lazy"`, `fetchpriority="high"` só na primeira dobra) em vez do otimizador do Next, que processaria tudo de novo.

**Experiências:** (1) loja virtual mobile-first; (2) painel do estabelecimento; (3) painel SaaS; (4) KDS operacional (`/painel/lojas/{id}/cozinha`: tela cheia, fonte grande, tempo desde o aceite, aviso sonoro opcional, comanda de 80 mm pela impressão do navegador); (5) tela do entregador no celular.

**Seções do painel por papel:** cada papel vê as seções do seu trabalho (`storeSections`): atendimento → Pedidos; cozinha → Cozinha; entregador → Entregas ("Minhas entregas"); gerente/proprietário → todas, inclusive Cupons e Loja (dados, situação, imagens, horários e tema).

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

## 17.1 Notas de implementação (Fase 2)

- **Relações em paralelo dentro de transação.** Um `findFirst`/`create` com 3+ relações aninhadas (`select: { role, store, user }`) dentro de `$transaction` faz o Prisma 7 disparar as consultas das relações em paralelo na mesma conexão. O `pg` 8 as enfileira (resultado correto), mas emite `DeprecationWarning: Calling client.query() when the client is already executing a query`; no `pg` 9 isso vira erro. A alternativa (`relationJoins`, uma consulta com JOIN) ainda é *preview* no Prisma 7.10. **Decisão:** `pg` fixado em 8.23.1; **não atualizar para o `pg` 9** antes de o `@prisma/adapter-pg` suportá-lo. No nosso código, consultas dentro de transação são sempre sequenciais (nunca `Promise.all` com o client da transação).
- **`prisma migrate reset` bloqueado para agentes de IA.** O Prisma 7 recusa comandos destrutivos invocados por um agente sem consentimento explícito do usuário. Por isso os nomes das constraints da migration da Fase 2 ficaram com o sufixo `_check` original, em vez de reescrever a migration já aplicada.
- **Campos desconhecidos no corpo são descartados** (comportamento padrão do Zod): um `tenantId` ou `id` enviado no corpo nunca chega ao service (testado). O endereço da loja vai aninhado em `address`; latitude/longitude ficam na raiz e são strings decimais.
- **E-mail após o commit.** Convites e avisos são enviados só depois que a transação confirma (o service devolve uma função `notify`), em segundo plano (`runInBackground`). Uma falha de SMTP é logada (`job.failed`) e não desfaz a operação; o convite pode ser reenviado.
- **Telas de conta do frontend** chamam a API na mesma origem (`/api/v1/...`) a partir do navegador, e não por Server Actions: assim o cookie é first-party, a checagem CSRF reconhece a origem e o rate limit vê o IP do usuário, não o do servidor do frontend. O `/painel` é renderizado no servidor repassando o cookie para `GET /me`; a autorização de cada ação continua no backend.

## 17.2 Notas de implementação (Fase 3)

- **Disponibilidade calculada no servidor** (`modules/catalog/availability.ts`): produto pedível = marcado disponível **e** com estoque (quando controlado) **e** todos os grupos obrigatórios ativos atendíveis (soma de `maxQuantity` das opções disponíveis ≥ mínimo). Grupo desativado não é oferecido e não bloqueia. O painel mostra `isSatisfiable` no grupo para explicar por que um produto aparece esgotado. A Fase 4 deve usar as mesmas funções ao validar o carrinho.
- **Semântica de `maxSelections`:** limite da **soma das quantidades** escolhidas no grupo; `maxQuantity` da opção é quantas vezes a mesma opção pode entrar (ex.: 2× bacon).
- **Exclusão lógica** em categorias, produtos, grupos e opções (pedidos antigos referenciam esses IDs). Produto excluído libera o SKU, perde as fotos (arquivos apagados) e os vínculos com grupos. Grupo excluído é desvinculado de todos os produtos. Categoria só é excluída vazia (409 `CATEGORY_NOT_EMPTY`).
- **Invalidação do cache:** toda escrita do catálogo (inclusive esgotar/reativar) sobe a versão **depois** do commit. **A Fase 4 precisa invalidar também ao baixar estoque num pedido.** Sem Redis, o cache é por processo (TTL máximo de 60 s): com mais de uma instância sem Redis, outra instância pode mostrar o cardápio anterior por até 60 s; com Redis, a invalidação vale para todas.
- **Arquivos órfãos:** se o processo cair entre gravar a imagem e confirmar a transação, sobra um arquivo sem referência (inofensivo: chave aleatória, nunca listada). Uma rotina de limpeza entra junto com os jobs da Fase 5.
- **Dimensões das imagens** não são guardadas no banco (o schema v1 não tem colunas para isso); a loja usa caixas com proporção fixa (`aspect-ratio`) para não haver salto de layout.
- **Logo e banner** foram antecipados para esta fase (usam o mesmo pipeline de imagens e aparecem no cardápio). A edição do **tema** (cores) continua na Fase 5; até lá a loja usa a identidade padrão.
- **Endpoint público sem rate limit próprio:** o cache e o ETag absorvem leituras repetidas; limites por IP na borda entram com o Caddy (Fase 7), quando o IP do cliente passa a ser confiável.

## 17.3 Notas de implementação (Fase 4)

- **UUID v7 monotônico.** Itens do pedido criados no mesmo milissegundo saíam fora de ordem com UUID v7 puramente aleatório. `shared/database/ids.ts` usa um contador de 12 bits dentro do milissegundo (RFC 9562, método 1), então a ordem por `id` é a ordem de criação no processo.
- **Acompanhamento e RLS.** `orders` tem RLS; uma busca global pelo hash do token exigiria uma função `SECURITY DEFINER`. Em vez disso, a rota é escopada pela loja (`/public/stores/{slug}/orders/track`): o slug resolve o tenant e a busca roda dentro de `withTenant`.
- **Estoque e cache.** Baixar estoque num pedido (ou devolvê-lo num cancelamento) invalida o cache do cardápio **depois do commit**, como pedia a nota da Fase 3.
- **Carrinho revalidado a cada leitura.** Cada item volta com `issues` (esgotado, opção removida, mínimo/máximo do grupo, estoque) e `previousUnitPrice` quando o preço mudou desde que entrou. Itens idênticos (produto + adicionais + observação) somam quantidade. Limites: 30 linhas, 99 unidades por linha. Carrinho expirado (30 dias) é apagado na leitura.
- **Cliente pelo telefone.** O telefone é normalizado para E.164 (`(21) 99999-8888`, `21999998888` e `+55 21 99999-8888` são o mesmo cliente). O nome do cadastro não é sobrescrito por um pedido posterior; o pedido guarda o nome digitado (snapshot). Até 20 endereços lembrados por cliente.
- **Frontend sem cálculo.** A loja mostra uma prévia do preço no detalhe do produto (centavos inteiros, sem float), mas carrinho, revisão e pedido exibem só valores devolvidos pela API. A `Idempotency-Key` é gerada no navegador e reaproveitada enquanto o corpo do pedido não muda (duplo clique ou nova tentativa após falha de rede não duplicam o pedido).
- **Horários no fuso da loja.** As páginas do painel renderizadas no servidor rodam no fuso do container (UTC); por isso todo horário do painel é formatado com `stores.timezone`. A página de acompanhamento do cliente usa o fuso do aparelho.
- **Dados do cliente no aparelho.** Nome, telefone e endereço podem ser lembrados no `localStorage` (caixa "Lembrar meus dados", marcada por padrão e desmarcável), e os últimos 5 links de acompanhamento também. Nada disso é buscado no servidor.

## 17.4 Notas de implementação (Fase 5)

- **SSE atrás do rewrite do frontend.** O fluxo passa pelo `src/proxy.ts` (`NextResponse.rewrite`) como qualquer `/api/*`; a rota responde com `Cache-Control: no-cache, no-transform` e `X-Accel-Buffering: no` para nenhum proxy acumular o fluxo. Se um proxy cortar o SSE, a tela cai para o polling de 10 s e tenta reabrir a cada 30 s.
- **Ordem das checagens numa transição:** a transição existe? → o membro tem a permissão? → regras que dependem do estado (entregador atribuído). Assim a mensagem de regra de negócio nunca vaza para quem não pode agir.
- **Consultas sequenciais na transação** (nota da Fase 2) valem também para os cupons: a conferência de produtos e categorias do escopo é feita uma após a outra.
- **Fuso da loja no painel:** "finalizados hoje" e as datas de vigência dos cupons usam `stores.timezone`, com conversão feita por `Intl` (inclusive virada de horário de verão), sem biblioteca de datas.
- **Comanda:** página própria (`/cozinha/comanda/{id}`) com `@page { size: 80mm auto }`; mostra o que a API devolve para quem está logado (para a cozinha, sem telefone nem endereço completo).
- **Rotina de limpeza de imagens órfãs e jobs** (nota da Fase 3) continuam pendentes: não eram necessárias para o fluxo de operação e ficam para a Fase 7, com a infraestrutura de jobs.

---

## 18. Roadmap por fases

| Fase | Entregas | Critério de validação |
|---|---|---|
| **1. Fundação** | Estrutura, Docker, Postgres com papéis owner/app, Prisma 7 + **schema completo v1** + migration inicial com CHECKs, env validado, logger, erros padronizados, envelope HTTP, paginação, CORS/request-id/cabeçalhos, health/readiness, OpenAPI, frontend com tokens + página de status consumindo a API | `docker compose up` saudável; testes unitários e de integração (FKs compostas, CHECKs, privilégios do `food_app`) verdes; `typecheck` e `lint` limpos |
| **2. Multi-tenant + Auth** | Seed de papéis/permissões, RLS, `TenantScope`, cadastro/login/logout/sessões/recuperação de senha, rate limit, CSRF, RBAC, CRUD de tenants/lojas/membros, auditoria | Suíte de isolamento + autorização verde |
| **3. Catálogo** | Categorias, produtos, imagens (WebP, sem metadados), grupos de adicionais reutilizáveis, disponibilidade calculada no servidor, logo/banner, cardápio público com cache versionado e ETag, painel de cardápio e página pública da loja | CRUD + regras min/max + isolamento + autorização + cache + uploads hostis |
| **4. Clientes e pedidos** | Guest session, clientes/endereços, carrinho, checkout em 4 passos idempotente, cálculo, snapshot, máquina de estados, acompanhamento e cancelamento por token, pagamento presencial, zonas de entrega e taxa, configurações de pedido, quadro de pedidos, clientes | Cálculo, idempotência e concorrência testados |
| **5. Operação** | Tema e horários da loja, KDS (SSE), entregadores e atribuição, cupons, exportação/anonimização de clientes (LGPD) | Fluxo completo de pedido até a entrega |
| **6. Pagamentos** | Gateways, Mercado Pago (Pix/cartão), webhooks idempotentes, reembolso | Webhooks assinados, repetidos e fora de ordem testados |
| **7. Produção** | Hardening, Caddy, backups, observabilidade, carga, deploy em VPS | Checklist de produção |

O projeto foi encerrado em 08/12/2026 com as fases 1 a 5 validadas. As fases 6 e 7 não foram iniciadas; o que falta está em [`PENDENCIAS.md`](PENDENCIAS.md).
