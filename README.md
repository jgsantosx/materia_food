# Food Commerce

Plataforma SaaS multi-tenant de pedidos online para estabelecimentos de alimentação
(hamburguerias, pizzarias, açaiterias, restaurantes, cafeterias, docerias…).
Cada estabelecimento tem loja virtual, cardápio, clientes, pedidos, entregas e
configurações próprios, **isolados** dos demais.

- **Arquitetura, decisões e modelo de dados:** [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md)
- **O que falta (fases 6 e 7 e pendências):** [`docs/PENDENCIAS.md`](docs/PENDENCIAS.md)
- **Backend:** API REST em Next.js (Route Handlers) + Prisma 7 + PostgreSQL 17 + Redis 8 (opcional)
- **Frontend:** Next.js 16 + Tailwind CSS 4, consome exclusivamente a API

## Status das fases

> **Projeto encerrado em 08/12/2026, depois da Fase 5.** As fases 6 e 7 não foram feitas e o sistema
> **não está pronto para produção** (sem HTTPS, proxy de borda, backup nem firewall). O que falta
> está em [`docs/PENDENCIAS.md`](docs/PENDENCIAS.md).

| Fase | Escopo | Status |
|---|---|---|
| 1. Fundação | Estrutura, Docker, Postgres (papéis owner/app), Prisma + schema completo v1, env validado, erros/respostas padronizados, health, OpenAPI, frontend com design tokens | ✅ validada |
| 2. Multi-tenant + Auth | RLS, contexto de tenant, cadastro/login/sessões/senha, RBAC, CSRF, rate limit, empresas/lojas/equipe, auditoria, painel SaaS via API, telas de conta | ✅ validada |
| 3. Catálogo | Categorias, produtos, fotos, adicionais reutilizáveis, disponibilidade, logo/banner, cardápio público com cache, painel de cardápio e página da loja | ✅ validada |
| 4. Clientes e pedidos | Compra sem cadastro (sessão de visitante), carrinho, checkout em 4 passos idempotente, cálculo no servidor, máquina de estados, acompanhamento por link, pagamento presencial, zonas de entrega, quadro de pedidos, clientes | ✅ validada |
| 5. Operação | Tema e horários da loja, KDS e quadro em tempo real (SSE), entregadores e despacho, cupons, LGPD (exportar/anonimizar) | ✅ validada |
| 6. Pagamentos | Gateways, Mercado Pago, webhooks | ⛔ não iniciada |
| 7. Produção | Hardening, Caddy, backups, deploy em VPS | ⛔ não iniciada |

## Estrutura

```text
├── backend/                 API REST (Next.js Route Handlers)
│   ├── prisma/              schema.prisma + migrations versionadas
│   ├── src/app/api/v1/      camada HTTP (fina)
│   ├── src/modules/         domínios de negócio
│   ├── src/shared/          erros, http, database, security, validators
│   └── tests/{unit,integration}/
├── frontend/                Next.js (loja em /loja/{slug}: cardápio, carrinho, checkout, acompanhamento;
│                            painel: pedidos, cardápio, entrega, clientes; telas de conta)
├── docker/postgres/init/    bootstrap dos papéis e bancos do PostgreSQL
├── scripts/setup-dev-env.sh gera os arquivos .env de desenvolvimento
├── docker-compose.yml       stack completa (imagens de produção)
├── docker-compose.dev.yml   override de desenvolvimento
├── docs/ARCHITECTURE.md
└── docs/PENDENCIAS.md      o que falta (fases 6 e 7)
```

## Pré-requisitos

- Docker 24+ com Docker Compose v2
- Node.js **20.19+** (24 LTS recomendado) e npm, para desenvolvimento local
- `openssl` (geração de segredos)

---

## Início rápido: stack completa no Docker

```bash
./scripts/setup-dev-env.sh                # cria .env (raiz) com segredos aleatórios + COMPOSE_FILE de dev
docker compose up -d --build              # postgres, redis, mailpit, migrate (+ seed), backend, frontend
docker compose ps                         # todos "healthy"; "migrate" termina com Exited (0)
```

> O `.env` gerado pelo script define `COMPOSE_FILE=docker-compose.yml:docker-compose.dev.yml`,
> então todo `docker compose …` usa o override de desenvolvimento (portas em `127.0.0.1`, Mailpit).
> Em produção, o `.env` não tem essa linha.

| URL | O que é |
|---|---|
| http://localhost:3000 | Página de status da plataforma (frontend consumindo a API) |
| http://localhost:3000/cadastro · `/entrar` · `/painel` | Cadastro do negócio, login e painel inicial (Fase 2) |
| http://localhost:8025 | **Mailpit**: caixa de entrada com todos os e-mails enviados em dev (nada sai para a internet) |
| http://localhost:4000/api/v1/health | Liveness do backend |
| http://localhost:4000/api/v1/health/ready | Readiness (PostgreSQL + Redis) |
| http://localhost:4000/api/v1/docs | Swagger UI (só com `API_DOCS_ENABLED=true`) |

Sem o override de dev, Postgres e Redis **não publicam portas**: só backend e migrate os alcançam.

### Primeiro administrador da plataforma (SUPER_ADMIN)

Não existe cadastro público de administrador: o comando exige acesso ao servidor.

```bash
docker compose run --rm migrate npm run admin:create -- --email voce@empresa.com.br --name "Seu Nome"
# pede a senha sem eco (mínimo 10 caracteres). Sem terminal interativo (CI):
echo "$SENHA" | docker compose run --rm -T migrate npm run admin:create -- --email … --name "…" --password-stdin
```

É idempotente; se a conta já existir, só recebe o papel (a senha não muda). Fora do Docker:
`cd backend && npm run admin:create -- --email … --name "…"`.

## Desenvolvimento local (hot reload)

Postgres e Redis rodam no Docker; backend e frontend rodam no host.

```bash
# 1. Ambiente e infraestrutura
./scripts/setup-dev-env.sh
docker compose up -d postgres redis mailpit

# 2. Backend  →  http://localhost:4000
cd backend
npm ci
npm run db:generate        # gera o Prisma Client
npm run db:deploy          # aplica as migrations no banco de desenvolvimento
npm run db:seed            # papéis e permissões (RBAC); idempotente
npm run dev

# 3. Frontend  →  http://localhost:3000   (outro terminal)
cd frontend
npm ci
npm run dev
```

> O override de dev publica o Postgres em `127.0.0.1:5433` (a 5432 costuma estar ocupada)
> e o Redis em `127.0.0.1:6379`, e cria também o banco `food_commerce_test`.
> Portas configuráveis em `.env` (`POSTGRES_HOST_PORT`, `REDIS_HOST_PORT`, `MAILPIT_UI_HOST_PORT`,
> `MAILPIT_SMTP_HOST_PORT`). O `backend/.env` gerado já aponta o SMTP para o Mailpit (`localhost:1025`).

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
| `npm run db:seed` | Sincroniza papéis/permissões com `src/modules/access/permissions.ts` (idempotente; remove concessões que saíram do código) |
| `npm run admin:create -- --email … --name "…"` | Cria ou promove um administrador da plataforma |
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
  - **Row-Level Security** (`database/row-level-security.test.ts`): sem contexto, zero linhas
    (inclusive para o dono do schema); no contexto de A, só A; gravação com `tenant_id` de B é
    recusada; `update`/`delete` em dados de B não afetam nada; o contexto não vaza entre
    transações do pool; e **toda tabela com `tenant_id` tem RLS ativo e forçado**.
  - **Seed RBAC** (`database/access-seed.test.ts`): banco = código, idempotente, remove sobras.
  - **Isolamento pela API** (`api/tenant-isolation.test.ts`): o OWNER de A tenta ler, criar,
    alterar e remover empresa, lojas, membros e auditoria de B trocando IDs na URL e no corpo
    → 404/422 e nenhuma alteração; membro restrito a uma unidade não acessa a outra.
  - **Autorização** (`api/authorization.test.ts`): matriz papel × rota (OWNER, MANAGER,
    ATTENDANT, KITCHEN, DELIVERY), 401 sem sessão, SUPER_ADMIN sem acesso implícito às lojas,
    empresa suspensa (`TENANT_INACTIVE`), loja desativada pela plataforma.
  - **Autenticação** (`api/auth.test.ts`): cadastro sem senha → link → senha; anti-enumeração;
    link de uso único e expirado; limites por conta e por IP (429 + `Retry-After`); logout;
    sessão expirada/usuário desativado/cookie forjado; listar e encerrar sessões; recuperação e
    troca de senha encerrando sessões.
  - **Equipe** (`api/members.test.ts`): convite de pessoa sem conta (INVITED → aceite pelo link)
    e com conta (ACTIVE), duplicidade, reenvio invalida o link anterior, último proprietário,
    **duas remoções simultâneas**, remoção com efeito imediato, reconvite.
  - **Empresas e plataforma** (`api/tenants-platform.test.ts`): onboarding auditado, validações
    (slug, CPF/CNPJ), conflitos `SLUG_TAKEN`/`DOCUMENT_TAKEN` sem dados parciais, limite diário,
    endereço da loja, criação de empresa pelo SUPER_ADMIN com convite ao proprietário.
- **Unitários da Fase 2:** CSRF, IP do cliente, rate limit, tokens/HMAC, validadores (CPF, CNPJ,
  slug, CEP, telefone, domínio, coordenadas), Argon2id e cookie de sessão, novas variáveis de ambiente.
- **Catálogo — Fase 3** (`api/catalog*.test.ts`):
  - **CRUD e regras** (`catalog.test.ts`): preço como string decimal (número JSON recusado),
    promocional < preço também na edição parcial, estoque exige quantidade, SKU único por loja e
    liberado ao excluir, categoria só sai vazia, reordenação exige a lista completa, mínimo ≤ máximo
    nos adicionais, vínculo produto ↔ grupo com ordem, auditoria de preço (de/para);
  - **isolamento:** IDs de outra empresa na própria loja e a loja de outra empresa → 404/422 sem
    alterar nada; gerente de outra unidade não vê a loja;
  - **autorização:** só OWNER/MANAGER gerenciam; ATTENDANT/KITCHEN esgotam e ajustam estoque mas
    não editam; DELIVERY não esgota; 401 sem sessão;
  - **cardápio público** (`catalog-public.test.ts`): 404 para rascunho, loja inexistente e empresa
    suspensa; ordem; categoria inativa/vazia e grupo inativo omitidos; disponibilidade calculada
    (estoque zerado, grupo obrigatório sem opções suficientes); nada interno vaza (SKU, estoque);
    **prova de que o cache é usado** e invalidado na hora; ETag/304;
  - **imagens** (`catalog-media.test.ts`): conversão para WebP 1280/480 px **sem EXIF**; recusa de
    texto renomeado para .jpg, SVG, GIF, imagem pequena, arquivo truncado, acima de 8 MB e sem
    multipart, sem deixar arquivo em disco; limite de 10 fotos; troca/remoção apaga o arquivo;
    logo/banner; rota de mídia recusa `../` e chaves fora do formato.
- **Unitários da Fase 3:** regras de disponibilidade, dinheiro sem float, processamento de imagem
  (orientação EXIF, redimensionamento), chaves de mídia, cache em memória e versão, armazenamento
  local (recusa caminhos fora da raiz) e **cobertura do OpenAPI** (toda rota implementada está
  documentada).
- **Pedidos — Fase 4** (`api/cart.test.ts`, `api/checkout.test.ts`, `api/orders.test.ts`):
  - **carrinho:** ler não cria sessão; o 1º item cria o cookie HttpOnly; grupo obrigatório, máximo
    do grupo/opção, adicional de outro produto e produto de outra loja recusados; estoque somando
    linhas; preço alterado e produto esgotado apontados por item; um carrinho por loja; cookie
    forjado ignorado;
  - **checkout:** revisão com taxa por bairro (sem acento/caixa), frete grátis e impedimentos; pedido
    com snapshot, cliente pelo telefone, endereço, pagamento presencial e histórico; **total
    divergente → 409 `TOTAL_CHANGED`**; **idempotência** (mesma chave = mesmo pedido e mesmo token;
    chave com outro corpo → 409; sem chave → 400); **envios simultâneos do mesmo carrinho geram um
    pedido**; **dois visitantes disputando a última unidade → um pedido**; taxa por distância e
    aceite automático; token de outra loja → 404; cancelamento pelo cliente devolve o estoque;
    sessão expirada; produto esgotado entre a revisão e o envio → 422 com o carrinho atualizado;
  - **operação:** entrega do início ao fim com cada etapa pela função certa e o pagamento recebido
    na conclusão; retirada; recusa/cancelamento exigem motivo e devolvem o estoque; cozinha não vê
    telefone/endereço; entregador só vê pedidos atribuídos; outra empresa → 404; filtros e paginação;
    clientes (só quem pediu na loja, busca, detalhe); configurações e zonas (bairro repetido → 409).
- **Operação — Fase 5** (`api/store-management.test.ts`, `api/coupons.test.ts`, `api/deliveries.test.ts`,
  `api/customer-privacy.test.ts`):
  - **horários:** fora do horário o cardápio mostra "Abre … às 18:00" e revisão/pedido respondem
    `STORE_CLOSED`; 24 h e lista vazia voltam a vender; sobreposição (inclusive sábado→domingo),
    abertura = fechamento e formato inválido recusados; só quem gerencia a loja altera;
  - **tema:** cores normalizadas, hover e cor do texto calculados, tema no cardápio público; fundo
    escuro, CSS injetado e estilo inexistente recusados; cozinha não altera;
  - **cupons:** percentual com teto e mínimo; **total adulterado → `TOTAL_CHANGED`**; uso contado e
    devolvido no cancelamento e na recusa; valor fixo limitado ao subtotal elegível; escopo por produto e
    categoria; inexistente/outra loja/inativo/vencido/futuro/abaixo do mínimo; **limite por cliente
    pelo telefone** (com máscara diferente); **dois pedidos simultâneos pelo último uso → um só**;
    código único, regras entre campos, alvo de outra loja, limite abaixo do uso, exclusão arquiva o
    usado e apaga o não usado;
  - **entregas:** sair sem entregador → `409 COURIER_REQUIRED`; **fluxo completo** com entregador
    vinculado: ele vê só o pedido dele (com endereço e telefone), sai, não entrega (motivo
    obrigatório), o pedido volta para a loja, é reatribuído e entregue, histórico completo; vínculo só
    com papel Entregador e uma vez; retirada não recebe entregador; inativo e de outra empresa
    recusados; entregador ocupado não é removido; cozinha não vê a equipe;
  - **SSE:** a equipe recebe `order.created`/`order.updated` sem dados do cliente; o entregador só
    recebe depois da atribuição; sem sessão → 401; outra empresa → 404;
  - **LGPD:** exportação completa; anonimização exige confirmação, é recusada com pedido em
    andamento, mantém valores e bairro, apaga endereços e observações, não repete, audita sem dados
    pessoais e libera o telefone para um cadastro novo; só o proprietário.
- **Unitários da Fase 5:** horários (madrugada, meia-noite, 24 h, sobreposição entre dias, próxima
  abertura, mensagens) e tema (contraste em toda a faixa de cinzas, hover, fallback).
- **Unitários da Fase 4:** cálculo do item (promoção, adicionais, todos os problemas de uma vez,
  Decimal exato), máquina de estados (caminhos, modalidade, terminais, botões por papel), taxa de
  entrega (bairro/cidade, menor raio, localização exigida, frete grátis, haversine), UUID v7
  monotônico e telefone do checkout normalizado para E.164.

Os e-mails nos testes vão para uma caixa em memória (`TestMailbox`); os testes extraem o link
do e-mail como uma pessoa faria.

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

## Como validar a Fase 2 manualmente

**No navegador** (stack de dev no ar):

1. http://localhost:3000/cadastro → nome e e-mail (qualquer endereço: o Mailpit captura tudo).
2. http://localhost:8025 → abra o e-mail "Confirme seu e-mail" e clique no link.
3. Crie a senha → você cai no `/painel` já logado → cadastre a empresa e a primeira loja.
4. "Sair" → http://localhost:3000/entrar → entre de novo. Teste também "Esqueci minha senha".
5. Tente usar o mesmo link de e-mail duas vezes: "Este link é inválido ou expirou".

**Pela API** (no terminal, simulando o navegador na origem do frontend):

```bash
H=(-H "Origin: http://localhost:3000" -H "Sec-Fetch-Site: same-origin" -H "Content-Type: application/json")
EMAIL="teste.$(date +%s)@exemplo.com.br"

# 1. Cadastro → 202 (mesma resposta para e-mail novo ou já cadastrado)
curl -s -w "\n" "${H[@]}" -d "{\"name\":\"Pessoa Teste\",\"email\":\"$EMAIL\"}" http://localhost:3000/api/v1/auth/signup

# 2. Token do link, lido do Mailpit
TOKEN=$(curl -s "http://localhost:8025/api/v1/search?query=to:$EMAIL" \
  | python3 -c 'import json,sys,re,urllib.request; m=json.load(sys.stdin)["messages"][0]; t=json.load(urllib.request.urlopen("http://localhost:8025/api/v1/message/"+m["ID"]))["Text"]; print(re.search(r"#token=([\w-]{43})", t).group(1))')

# 3. Definir a senha → 200 + Set-Cookie: fc_session=…; HttpOnly; SameSite=Lax
curl -s -w "\n" -c /tmp/fc.cookies "${H[@]}" -d "{\"token\":\"$TOKEN\",\"password\":\"uma frase longa de teste\"}" http://localhost:3000/api/v1/auth/password/set

# 4. Quem sou eu, criar empresa, ver a empresa
curl -s -w "\n" -b /tmp/fc.cookies http://localhost:3000/api/v1/me
curl -s -w "\n" -b /tmp/fc.cookies "${H[@]}" -d '{"name":"Minha Empresa","store":{"name":"Minha Loja","slug":"minha-loja-'$(date +%s)'"}}' http://localhost:3000/api/v1/tenants

# 5. CSRF: mesma requisição vinda de outra origem → 403 CSRF_REJECTED
curl -s -w "\n" -b /tmp/fc.cookies -H "Origin: https://evil.example" -H "Sec-Fetch-Site: cross-site" -X POST http://localhost:3000/api/v1/auth/logout

# 6. Força bruta: a 11ª tentativa errada para a mesma conta em 15 min → 429 com Retry-After
#    (repetindo o roteiro várias vezes, o limite por IP — 30 tentativas/15 min — aparece antes)
for i in $(seq 1 11); do curl -s -o /dev/null -w "%{http_code} " "${H[@]}" -d "{\"email\":\"$EMAIL\",\"password\":\"errada-$i-xyz\"}" http://localhost:3000/api/v1/auth/login; done; echo

# 7. Logout → 204; depois disso /me → 401
curl -s -o /dev/null -w "%{http_code}\n" -b /tmp/fc.cookies "${H[@]}" -X POST http://localhost:3000/api/v1/auth/logout
curl -s -w "\n" -b /tmp/fc.cookies http://localhost:3000/api/v1/me
```

Todas as rotas, com exemplos e códigos de erro: http://localhost:4000/api/v1/docs.
**Isolamento e autorização** são verificados pela suíte automatizada: `cd backend && npm test`.

## Como validar a Fase 3 manualmente

**No navegador** (stack no ar, logado como proprietário de uma loja):

1. http://localhost:3000/painel → botão **Cardápio** na loja.
2. **Produtos:** crie categorias (Lanches, Bebidas), produtos com preço "29,90" e promocional, envie
   fotos (a primeira é a capa; ★ troca a capa), mude a ordem com ↑ ↓, esgote/reative com o interruptor.
   Tente um promocional maior que o preço ou excluir uma categoria com produtos: o erro aparece no campo.
3. **Adicionais:** crie "Ponto da carne" (obrigatório, escolher 1) com opções e "Adicionais"
   (opcional, até 5) com "Bacon +4,50, até 2×"; vincule os dois a um produto na edição do produto.
   Esgote todas as opções do grupo obrigatório: o aviso amarelo explica que o produto ficará esgotado.
4. **Loja:** envie logo e banner e marque **Aberta** → abra o link `/loja/{slug}` no celular
   (ou no modo responsivo do navegador): banner, categorias em faixa horizontal, destaques, cards,
   detalhes do produto com os adicionais (o carrinho chegou na Fase 4).
5. Volte para **Em configuração**: a página da loja passa a responder 404.

**Pela API** (continua do roteiro da Fase 2, com o cookie em `/tmp/fc.cookies`):

```bash
H=(-H "Origin: http://localhost:3000" -H "Content-Type: application/json")
STORE=$(curl -s -b /tmp/fc.cookies http://localhost:3000/api/v1/me | python3 -c 'import json,sys; print(json.load(sys.stdin)["data"]["memberships"][0]["stores"][0]["id"])')
SLUG=$(curl -s -b /tmp/fc.cookies http://localhost:3000/api/v1/stores/$STORE | python3 -c 'import json,sys; print(json.load(sys.stdin)["data"]["slug"])')
B=http://localhost:3000/api/v1/stores/$STORE
id() { python3 -c 'import json,sys; print(json.load(sys.stdin)["data"]["id"])'; }

# 1. Categoria, produto (preço sempre como string) e regra do promocional
CAT=$(curl -s -b /tmp/fc.cookies "${H[@]}" -d '{"name":"Lanches"}' $B/categories | id)
PROD=$(curl -s -b /tmp/fc.cookies "${H[@]}" -d "{\"categoryId\":\"$CAT\",\"name\":\"X-Burger\",\"price\":\"29.90\"}" $B/products | id)
curl -s -w "\n" -b /tmp/fc.cookies "${H[@]}" -X PATCH -d '{"promotionalPrice":"35.00"}' $B/products/$PROD   # 400

# 2. Foto (qualquer JPEG/PNG/WebP ≥ 200 px): volta WebP, sem EXIF, em 2 tamanhos
curl -s -w "\n" -b /tmp/fc.cookies -H "Origin: http://localhost:3000" -F "file=@/caminho/da/foto.jpg" $B/products/$PROD/images

# 3. Grupo obrigatório sem opções → produto indisponível no cardápio público
GRP=$(curl -s -b /tmp/fc.cookies "${H[@]}" -d '{"name":"Ponto da carne","minSelections":1,"maxSelections":1}' $B/option-groups | id)
curl -s -o /dev/null -b /tmp/fc.cookies "${H[@]}" -X PUT -d "{\"optionGroupIds\":[\"$GRP\"]}" $B/products/$PROD/option-groups
curl -s -o /dev/null -b /tmp/fc.cookies "${H[@]}" -X PATCH -d '{"status":"ACTIVE"}' $B
disponivel() { curl -s http://localhost:3000/api/v1/public/stores/$SLUG/menu | python3 -c "import json,sys; print([p['isAvailable'] for c in json.load(sys.stdin)['data']['categories'] for p in c['products'] if p['id']=='$PROD'])"; }
disponivel   # [False]
curl -s -o /dev/null -b /tmp/fc.cookies "${H[@]}" -d '{"name":"Ao ponto"}' $B/option-groups/$GRP/options
disponivel   # [True] (cache invalidado na hora)

# 4. Arquivo que não é imagem → 422 INVALID_IMAGE
echo '<script>alert(1)</script>' > /tmp/falsa.jpg
curl -s -w "\n" -b /tmp/fc.cookies -H "Origin: http://localhost:3000" -F "file=@/tmp/falsa.jpg;type=image/jpeg" $B/products/$PROD/images
```

## Como validar a Fase 4 manualmente

**No navegador** (stack no ar, logado como proprietário de uma loja **Aberta** com produtos):

1. `/painel` → **Entrega** na loja: ligue *Receber pedidos*, *Entrega* e *Retirada*, escolha as formas
   de pagamento e um pedido mínimo, e **Salve**. Crie uma zona por bairro (ex.: "Zona Sul": Laranjeiras,
   Flamengo; taxa 7,00; grátis a partir de 150,00). O aviso vermelho some quando há zona ativa.
2. Abra `/loja/{slug}` numa **janela anônima** (é o cliente, sem conta), de preferência no modo
   responsivo do celular. Toque num produto: escolha os adicionais (o obrigatório fica vermelho se
   faltar), quantidade e observação → **Adicionar**. A barra fixa "Ver carrinho" aparece com o total.
3. **Ver carrinho** → mude quantidades, remova → **Fechar pedido**. Siga os 4 passos: dados (nome e
   telefone), entrega (tente um bairro fora da zona: "A loja não entrega neste endereço"), pagamento
   (dinheiro com troco) e revisão (valores calculados pelo servidor) → **Confirmar pedido**.
4. Você cai na página **Acompanhar pedido** (`/loja/{slug}/pedido#token=…`): situação, itens, total e
   botão de WhatsApp da loja. Ela se atualiza sozinha a cada 15 s.
5. Na janela do painel, abra **Pedidos**: o pedido aparece em **Novos** (destacado, com o número no
   título da aba). Use os botões **Aceitar → Iniciar preparo → Pronto → Saiu para entrega → Entregue**
   (ou abra o pedido para ver telefone, endereço e histórico) e acompanhe a mudança na janela do cliente.
6. Faça outro pedido e **cancele pelo cliente** antes de aceitar (botão na página do pedido); faça mais um
   e **recuse pelo painel** (o motivo aparece para o cliente).
7. Em **Clientes**: o cliente aparece uma vez (mesmo telefone digitado de formas diferentes), com
   endereços usados e últimos pedidos.
8. Altere o preço de um produto com um item dele no carrinho: o carrinho avisa "Preço atualizado".
   Esgote o produto: o item fica vermelho e o pedido não fecha até você removê-lo.

**Pela API** (continua do roteiro da Fase 3: cookie em `/tmp/fc.cookies`, variáveis `H`, `B`, `SLUG`,
`CAT` e a função `id`, loja **Aberta**):

```bash
P=http://localhost:3000/api/v1/public/stores/$SLUG
G=(-b /tmp/fc.guest -c /tmp/fc.guest)   # cookie do VISITANTE (outro arquivo)
j() { python3 -c "import json,sys; d=json.load(sys.stdin); print($1)"; }

# 1. Configuração: entrega + retirada, pagamento presencial e uma zona por bairro
curl -s -b /tmp/fc.cookies "${H[@]}" -X PATCH -d '{"isOrderingEnabled":true,"acceptsDelivery":true,"acceptsPickup":true,"deliveryFeeMode":"NEIGHBORHOOD","acceptedPaymentMethods":["CASH","PIX_IN_PERSON"]}' $B/settings | j 'd["data"]["warnings"]'
curl -s -o /dev/null -w "zona %{http_code}\n" -b /tmp/fc.cookies "${H[@]}" -d '{"type":"NEIGHBORHOOD","name":"Zona Sul","neighborhoods":["Laranjeiras"],"city":"Rio de Janeiro","fee":"7.00","estimatedMinMinutes":30,"estimatedMaxMinutes":45}' $B/delivery-zones

# 2. Visitante: o 1º item cria a sessão (Set-Cookie fc_guest HttpOnly); o preço vem do servidor
COMBO=$(curl -s -b /tmp/fc.cookies "${H[@]}" -d "{\"categoryId\":\"$CAT\",\"name\":\"Combo\",\"price\":\"25.00\"}" $B/products | id)
curl -s "${G[@]}" "${H[@]}" -d "{\"productId\":\"$COMBO\",\"quantity\":2}" $P/cart/items | j 'd["data"]["subtotal"]'

# 3. Revisão → total calculado no servidor (bairro sem acento/caixa casa com a zona)
ADDR='{"street":"Rua das Laranjeiras","number":"120","district":"laranjeiras","city":"Rio de Janeiro","state":"RJ"}'
TOTAL=$(curl -s "${G[@]}" "${H[@]}" -d "{\"fulfillmentType\":\"DELIVERY\",\"address\":$ADDR,\"paymentMethod\":\"CASH\"}" $P/checkout/preview | j 'd["data"]["total"]'); echo $TOTAL

# 4. Pedido com total adulterado → 409 TOTAL_CHANGED (nada é criado)
BODY="{\"customer\":{\"name\":\"Maria Souza\",\"phone\":\"(21) 99999-8888\"},\"fulfillmentType\":\"DELIVERY\",\"address\":$ADDR,\"paymentMethod\":\"CASH\",\"expectedTotal\":\"0.01\"}"
curl -s "${G[@]}" "${H[@]}" -H "Idempotency-Key: teste-adulterado-$RANDOM$RANDOM" -d "$BODY" $P/orders | j 'd["error"]["code"]'

# 5. Pedido de verdade enviado DUAS vezes com a mesma chave → 201 e depois 200 + Idempotent-Replayed, um pedido só
BODY=${BODY/0.01/$TOTAL}; KEY="pedido-$(date +%s)-$RANDOM"
curl -s -o /tmp/fc.order.json -w "%{http_code}\n" "${G[@]}" "${H[@]}" -H "Idempotency-Key: $KEY" -d "$BODY" $P/orders
curl -s -D - -o /dev/null "${G[@]}" "${H[@]}" -H "Idempotency-Key: $KEY" -d "$BODY" $P/orders | grep -iE "^HTTP|idempotent"
TOKEN=$(j 'd["data"]["trackingToken"]' < /tmp/fc.order.json)

# 6. Acompanhamento público: primeiro nome e bairro, sem telefone nem endereço
curl -s "${H[@]}" -d "{\"token\":\"$TOKEN\"}" $P/orders/track | j 'd["data"]["status"], d["data"]["customerFirstName"], d["data"]["deliveryArea"]'

# 7. Equipe: pular etapa → 409; caminho completo com a versão exibida; pagamento recebido na conclusão
ORDER=$(curl -s -b /tmp/fc.cookies "$B/orders?status=active" | j 'd["data"][0]["id"]')
curl -s -b /tmp/fc.cookies "${H[@]}" -d '{"status":"DELIVERED"}' $B/orders/$ORDER/status | j 'd["error"]["code"]'
# (Fase 5: sair para entrega exige entregador — cadastre e atribua antes do loop)
COURIER=$(curl -s -b /tmp/fc.cookies "${H[@]}" -d '{"name":"Carlos","phone":"(21) 98888-7777"}' $B/couriers | id)
curl -s -o /dev/null -w "entregador %{http_code}\n" -b /tmp/fc.cookies "${H[@]}" -X PUT -d "{\"courierId\":\"$COURIER\"}" $B/orders/$ORDER/courier
V=$(curl -s -b /tmp/fc.cookies $B/orders/$ORDER | j 'd["data"]["version"]')
for S in CONFIRMED PREPARING READY OUT_FOR_DELIVERY DELIVERED; do
  V=$(curl -s -b /tmp/fc.cookies "${H[@]}" -d "{\"status\":\"$S\",\"expectedVersion\":$V}" $B/orders/$ORDER/status | j 'd["data"]["version"]'); echo "$S v$V"; done
curl -s -b /tmp/fc.cookies $B/orders/$ORDER | j 'd["data"]["paymentStatus"], [h["toStatus"]+" por "+h["actorName"] for h in d["data"]["history"]]'

# 8. Clientes da loja
curl -s -b /tmp/fc.cookies $B/customers | j '[(c["name"], c["phone"], c["ordersCount"]) for c in d["data"]]'
```

---

## Como validar a Fase 5 manualmente

**No navegador** (stack no ar, logado como proprietário; use duas janelas — painel e cliente anônimo):

1. **Loja** (nova seção do painel): confira *Situação* e imagens (saíram do Cardápio). Em **Horários**,
   abra só **daqui a dois dias** (ex.: 18:00–23:00) → **Salvar**: aparece "Fechada agora. Abre … às 18:00".
   No cliente, `/loja/{slug}` mostra "Fechada agora", o aviso com a próxima abertura e a grade de
   horários; o carrinho funciona, mas "Fechar pedido" não. Depois use **Copiar para todos os dias**
   com 00:00–00:00 (24 h) ou **Limpar tudo** para voltar a vender.
2. **Tema** (mesma página): escolha uma cor principal e um fundo claro, veja a prévia → **Salvar**.
   Recarregue a loja do cliente: botões e fundo mudam; o painel continua âmbar. Tente um fundo escuro:
   o botão fica bloqueado e a mensagem explica.
3. **Cupons**: crie `BEMVINDO10` (10%, máximo R$ 5,00, mínimo R$ 30,00, 1 uso por cliente). No cliente,
   feche um pedido acima do mínimo e, na **revisão**, aplique o cupom: aparece a linha *Desconto* e o
   total diminui. Tente `NAOEXISTE` (mensagem ao lado do campo). Confirme o pedido; repita com o
   **mesmo telefone**: a revisão aceita o cupom, mas ao confirmar ele é retirado com o aviso de limite
   por cliente (o pedido sai sem desconto se você confirmar de novo).
4. **Entregas → Entregadores**: cadastre "Carlos" (celular). Opcional: convide um membro com papel
   **Entregador** (Equipe) e vincule-o no campo *Acesso ao painel*.
5. **Cozinha** (KDS): com um pedido aceito, ele aparece em *A preparar* em letra grande, com o tempo
   desde o aceite. **Ligar som** e faça outro pedido no cliente: o pedido entra sozinho (indicador
   *Ao vivo*) e toca o aviso. **Iniciar preparo → Pronto**; **Imprimir** abre a comanda de 80 mm.
6. **Pedidos**: o pedido pronto mostra *Sem entregador — atribuir em Entregas*. Em **Entregas →
   Despacho**, escolha o entregador e **Saiu para entrega**. No cliente, a etapa muda sem recarregar.
7. Teste o "não entregue": **Não entregue** → motivo → o pedido volta para *Sem entregador/Aguardando
   saída* com o motivo em vermelho; o cliente vê "A entrega não foi concluída…". Saia de novo → **Entregue**.
8. Entre como o membro **Entregador** (celular): só a seção **Entregas** aparece, com *Minhas entregas*:
   endereço, **Abrir no mapa**, **Ligar**/**WhatsApp**, valor a cobrar e troco; **Saí para entrega →
   Entregue**. Pedidos de outros entregadores não aparecem.
9. **Clientes** → abra um cliente sem pedido em andamento → **Baixar dados (JSON)**; depois **Anonimizar
   cliente** → digite `ANONIMIZAR`. O nome vira "Cliente anonimizado", telefone e endereços somem, os
   pedidos continuam com valores. Com um pedido em andamento, a anonimização é recusada.

**Pela API** (continua os roteiros anteriores: `/tmp/fc.cookies`, `H`, `B`, `P`, `G`, `ADDR`, `j`, `id`):

```bash
# 1. Horários: fechada agora (dia de daqui a 3 dias) → checkout recusa com a próxima abertura
D=$(( ($(TZ=America/Sao_Paulo date +%w) + 3) % 7 ))
curl -s -b /tmp/fc.cookies "${H[@]}" -X PUT -d "{\"intervals\":[{\"dayOfWeek\":$D,\"opensAt\":\"18:00\",\"closesAt\":\"23:00\"}]}" $B/opening-hours | j 'd["data"]["schedule"]'
curl -s $P/menu | j 'd["data"]["store"]["isAcceptingOrders"], d["data"]["store"]["closedMessage"]'
curl -s -b /tmp/fc.cookies "${H[@]}" -X PUT -d '{"intervals":[]}' $B/opening-hours | j 'd["data"]["schedule"]["isOpenNow"]'

# 2. Tema: hex validado, contraste calculado; CSS livre → 400
curl -s -b /tmp/fc.cookies "${H[@]}" -X PUT -d '{"primaryColor":"#1d4ed8","backgroundColor":"#F8FAFC","cornerStyle":"soft"}' $B/theme | j 'd["data"]'
curl -s -o /dev/null -w "css livre %{http_code}\n" -b /tmp/fc.cookies "${H[@]}" -X PUT -d '{"primaryColor":"red;}body{","backgroundColor":null,"cornerStyle":"rounded"}' $B/theme

# 3. Cupom: o desconto é calculado no servidor; total adulterado continua 409
curl -s -b /tmp/fc.cookies "${H[@]}" -d '{"code":"bemvindo10","discountType":"PERCENTAGE","discountValue":"10","maxDiscountAmount":"5.00"}' $B/coupons | j 'd["data"]["code"], d["data"]["state"]'
curl -s "${G[@]}" "${H[@]}" -d "{\"productId\":\"$COMBO\",\"quantity\":2}" $P/cart/items > /dev/null
curl -s "${G[@]}" "${H[@]}" -d "{\"fulfillmentType\":\"DELIVERY\",\"address\":$ADDR,\"paymentMethod\":\"CASH\",\"couponCode\":\"BEMVINDO10\"}" $P/checkout/preview | j 'd["data"]["subtotal"], d["data"]["discountTotal"], d["data"]["total"], d["data"]["coupon"]'
curl -s "${G[@]}" "${H[@]}" -d "{\"fulfillmentType\":\"DELIVERY\",\"address\":$ADDR,\"paymentMethod\":\"CASH\",\"couponCode\":\"NAOEXISTE\"}" $P/checkout/preview | j '[i["code"] for i in d["data"]["issues"]]'

# 4. Entrega: sem entregador → 409 COURIER_REQUIRED; atribuído → sai; não entregue exige motivo
ORDER=$(curl -s -b /tmp/fc.cookies "$B/orders?status=active" | j 'd["data"][0]["id"]')
for S in CONFIRMED PREPARING READY; do curl -s -o /dev/null -b /tmp/fc.cookies "${H[@]}" -d "{\"status\":\"$S\"}" $B/orders/$ORDER/status; done
curl -s -b /tmp/fc.cookies "${H[@]}" -X PUT -d '{"courierId":null}' $B/orders/$ORDER/courier > /dev/null
curl -s -b /tmp/fc.cookies "${H[@]}" -d '{"status":"OUT_FOR_DELIVERY"}' $B/orders/$ORDER/status | j 'd["error"]["code"]'
curl -s -b /tmp/fc.cookies "${H[@]}" -X PUT -d "{\"courierId\":\"$COURIER\"}" $B/orders/$ORDER/courier | j 'd["data"]["delivery"]["status"], d["data"]["delivery"]["courier"]["name"]'
curl -s -b /tmp/fc.cookies "${H[@]}" -d '{"status":"OUT_FOR_DELIVERY"}' $B/orders/$ORDER/status | j 'd["data"]["allowedTransitions"]'
curl -s -b /tmp/fc.cookies "${H[@]}" -d '{"status":"READY","reason":"Cliente não atendeu"}' $B/orders/$ORDER/status | j 'd["data"]["status"], d["data"]["delivery"]["status"], d["data"]["delivery"]["failureReason"]'

# 5. Tempo real: deixe aberto num terminal e mude um pedido em outro (Ctrl+C para sair)
curl -sN -b /tmp/fc.cookies http://localhost:3000/api/v1/stores/$STORE/events

# 6. LGPD (proprietário): exportar e anonimizar um cliente sem pedido em andamento
CUST=$(curl -s -b /tmp/fc.cookies $B/customers | j 'd["data"][0]["id"]')
curl -s -b /tmp/fc.cookies -D - -o /tmp/fc.cliente.json $B/customers/$CUST/export | grep -i content-disposition
curl -s -b /tmp/fc.cookies "${H[@]}" -d '{"confirmation":"ANONIMIZAR"}' $B/customers/$CUST/anonymize | j 'd'
```

`$STORE` vem do roteiro da Fase 3 (id da loja usado em `$B`). No passo 6, se o cliente tiver pedido em andamento a
resposta é `409 CUSTOMER_HAS_ACTIVE_ORDERS`: conclua ou cancele o pedido antes.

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
| `backend/.env.example` | Backend local: `DATABASE_URL`, `DATABASE_MIGRATION_URL`, `REDIS_URL`, `FRONTEND_URL`, `BACKEND_URL`, `CORS_ORIGINS`, `AUTH_SECRET`, `TRUSTED_PROXY_HOPS`, `SMTP_URL`, `MAIL_FROM`, `STORAGE_DIR`, `LOG_LEVEL`, `API_DOCS_ENABLED`, Mercado Pago (Fase 6) |
| `backend/.env.test.example` | Banco exclusivo dos testes de integração |
| `frontend/.env.example` | `BACKEND_INTERNAL_URL` (lida em runtime) |

Fase 2:

| Variável | Padrão | Uso |
|---|---|---|
| `SMTP_URL` | vazio (e-mails desligados, log `mail.disabled`) | `smtp://` ou `smtps://usuario:senha@host:porta`. Cadastro, convite e recuperação **dependem** de e-mail |
| `MAIL_FROM` | — (obrigatório com `SMTP_URL`) | `Nome <email@dominio>` |
| `TRUSTED_PROXY_HOPS` | `1` | Proxies confiáveis que adicionam `X-Forwarded-For` (0–5). Define o IP usado no rate limit e na auditoria |
| `AUTH_SECRET` | — | Também é a chave HMAC de sessões e links: **trocá-lo encerra todas as sessões e invalida links pendentes** |

Fase 3:

| Variável | Padrão | Uso |
|---|---|---|
| `STORAGE_DIR` | `./storage` (no Docker: `/app/storage`, volume `media_data`) | Onde ficam as imagens enviadas (fotos, logo, banner). Fora do git; **inclua no backup** junto com o banco |

Fase 5: nenhuma variável nova. Com `REDIS_URL`, os eventos de tempo real (SSE) passam pelo
Redis Pub/Sub e chegam a todas as instâncias; sem ele, valem só dentro do processo (suficiente para
uma instância).

Fase 4: nenhuma variável nova. O `AUTH_SECRET` passa a assinar também a sessão do visitante
(carrinho) e os links de acompanhamento de pedido: trocá-lo esvazia os carrinhos abertos e
invalida os links de acompanhamento já enviados (os pedidos continuam no painel).

O backend valida tudo no boot (`src/config/env.ts`). Use senhas hexadecimais
(`openssl rand -hex 32`): elas entram em URLs de conexão sem precisar de escape.

## Solução de problemas

| Sintoma | Causa / solução |
|---|---|
| Banco `food_commerce_test` não existe | O bootstrap só roda quando o volume é criado. Se o volume nasceu sem o override de dev, crie o banco manualmente (mesmos comandos de `docker/postgres/init`) ou, **apagando todos os dados locais**, recrie com `docker compose down -v` e suba com `-f docker-compose.dev.yml`. |
| Alterou senhas no `.env` e o Postgres recusa login | As senhas dos papéis são definidas só na criação do volume. Altere com `ALTER ROLE ... PASSWORD` ou recrie o volume. |
| Depois de reiniciar a máquina, readiness responde `unavailable` e o frontend mostra "API inacessível" | Com `ufw` ativo, as regras de firewall podem ser carregadas depois das do Docker e bloquear o tráfego entre containers. `docker compose down && docker compose up -d` recria as redes e restaura as regras. A configuração definitiva do firewall está prevista na Fase 7. |
| Após um `docker compose run`, os testes não acham o banco em `localhost:5433` | O comando rodou sem o override de dev e recriou o Postgres sem a porta publicada. Confirme `COMPOSE_FILE=docker-compose.yml:docker-compose.dev.yml` no `.env` da raiz (o `setup-dev-env.sh` adiciona) e rode `docker compose up -d`. |
| O e-mail de cadastro/recuperação não chega | Em dev, abra http://localhost:8025. Se o log do backend mostra `mail.skipped`/`mail.disabled`, falta `SMTP_URL` (no `backend/.env` ao rodar no host, ou no `.env` da raiz na stack). Falhas de SMTP aparecem como `job.failed`. Lembre do limite de 3 e-mails por endereço por hora. |
| `429 RATE_LIMITED` durante testes manuais | Os limites estão na ARCHITECTURE §14. Com Redis, os contadores sobrevivem a reinícios do backend; para zerar em dev: `docker compose exec redis sh -c 'redis-cli --scan --pattern "fc:rl:*" \| xargs -r redis-cli del'`. |
| Envio de foto responde `422 INVALID_IMAGE` | O arquivo não é JPEG, PNG ou WebP de verdade (o nome/extensão não importam), está corrompido ou tem menos de 200×200 px. HEIC do iPhone: exporte como JPEG. |
| Envio de foto responde 500 e o log mostra `EACCES` | O diretório de `STORAGE_DIR` não é gravável pelo usuário do processo. No Docker o volume `media_data` herda o dono `node` da imagem; se ele foi criado antes por outra imagem, ajuste com `docker compose run --rm --user root --entrypoint chown backend -R node:node /app/storage`. |
| A loja em `/loja/{slug}` responde "não encontrada" | Só lojas **Abertas** ou **Pausadas** de empresas ativas aparecem. Mude a situação em **Loja** no painel. |
| "Fechar pedido" fica cinza / revisão diz que a loja não está aceitando pedidos | A loja precisa estar **Aberta** (seção Loja), com *Receber pedidos* ligado em **Regras e zonas** e dentro do horário de funcionamento. |
| Revisão diz "A loja não entrega neste endereço" | O bairro digitado não está em nenhuma zona **ativa** do modo de cobrança atual (por bairro × por raio), ou a cidade da zona é outra. Confira os avisos no topo da página **Entrega**. |
| No celular pelo IP da rede (`http://192.168…:3000`), "Usar minha localização" falha | Navegadores só liberam a localização em HTTPS ou `localhost`. Teste a taxa por raio no computador (`localhost`) ou atrás de HTTPS (Fase 7). O resto do checkout funciona pelo IP. |
| `409 TOTAL_CHANGED` ao confirmar | Preço, taxa ou disponibilidade mudou entre a revisão e o envio. A tela recalcula sozinha; pela API, chame `checkout/preview` de novo e envie o novo `expectedTotal`. |
| `409 IDEMPOTENCY_KEY_REUSED` | A mesma `Idempotency-Key` foi usada com outro corpo (ou por outro visitante). Gere uma chave nova para cada pedido diferente. |
| `409 ORDER_VERSION_CONFLICT` no painel | Outra pessoa mudou o pedido antes. O quadro recarrega; repita a ação se ainda fizer sentido. |
| Painel mostra "Atualizando a cada 10 s" em vez de "Ao vivo" | O fluxo SSE não abriu: sessão expirada (entre de novo), mais de 8 abas abertas com o painel do mesmo usuário, ou um proxy que não repassa `text/event-stream`. A tela continua funcionando por polling e tenta reabrir o fluxo a cada 30 s. Teste com `curl -sN -b cookies …/events` (deve aparecer `event: ready`). |
| "Atribua um entregador antes de despachar o pedido" (`409 COURIER_REQUIRED`) | Pedidos de entrega só saem com entregador. Cadastre em **Entregas → Entregadores** e escolha no **Despacho**. |
| Cupom recusado na confirmação, mas aceito na revisão | O limite por cliente é conferido pelo telefone **só na criação do pedido** (a revisão não consulta histórico por telefone), ou o último uso foi para outro pedido. A tela retira o cupom e mostra o novo total. |
| A loja aparece "Fechada agora" fora do esperado | Os horários valem no fuso da loja (**Loja → Dados → Fuso horário**). Turno que passa da meia-noite (18:00–02:00) é um turno só. Sem horários cadastrados, não há restrição. |
| Anonimizar responde `409 CUSTOMER_HAS_ACTIVE_ORDERS` | Conclua, cancele ou recuse os pedidos em andamento do cliente antes. |
| Porta 5432/3000/4000 ocupada | Ajuste `POSTGRES_HOST_PORT`, `FRONTEND_HOST_PORT`, `BACKEND_HOST_PORT` no `.env`. |
| `AGENTS.md` aparece em `backend/`/`frontend/` | Gerado automaticamente pelo `next dev` 16.5 (orientação para agentes de IA). Pode ser versionado ou desativado com `agentRules: false` no `next.config.ts`. |
