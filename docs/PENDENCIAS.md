# O que falta

O desenvolvimento foi **encerrado em 08/12/2026, depois da Fase 5**. As fases 1 a 5 foram
validadas; as fases 6 e 7 não foram iniciadas. Este documento lista o que ficou de fora,
para quem retomar o projeto.

## Estado em que o projeto parou

- **Funciona de ponta a ponta em desenvolvimento:** cadastro e equipe, catálogo, loja virtual,
  carrinho e checkout sem cadastro, pedidos com pagamento presencial, cozinha (KDS) e quadros
  em tempo real, entregadores e despacho, cupons, horários, tema e LGPD.
- **Testes:** 45 arquivos e 324 testes no backend (unitários e de integração), todos passando
  no commit da Fase 5. Typecheck e lint limpos no backend e no frontend.
- **Como subir e validar:** [`README.md`](../README.md) (seções "Início rápido" e
  "Como validar a Fase N manualmente"). Decisões e modelo de dados:
  [`ARCHITECTURE.md`](ARCHITECTURE.md).
- **Logo e banner:** o envio de imagens funciona (Fase 3), mas as lojas de demonstração ficaram
  sem imagem. Sem logo, a loja mostra a inicial do nome; sem banner, um fundo liso.

> **Não coloque este sistema em produção antes da Fase 7.** Sem o proxy de borda, o IP do
> cliente pode ser forjado e os limites por IP não valem; não há HTTPS, backup nem firewall
> configurados. As portas do Docker estão publicadas só em `127.0.0.1` por esse motivo.

## Fase 6 — Pagamentos online (não iniciada)

Critério de validação previsto: webhooks assinados, repetidos e fora de ordem testados.

- [ ] Modelo de **credenciais do gateway por loja**, criptografadas com AES-256-GCM (chave em
      variável de ambiente). Precisa de migration nova.
- [ ] Adaptador `MercadoPagoGateway` (Pix e cartão) atrás da porta `PaymentGateway`
      (`createPayment`, `getPayment`, `refund`, `verifySignature`/`parseWebhook`).
- [ ] Rota `POST /api/v1/webhooks/mercado-pago/{storeId}`: valida a assinatura `x-signature`,
      grava em `payment_events` (único por evento), **consulta o pagamento na API do gateway**
      e só então muda o pedido, em transação. Evento repetido é ignorado. A isenção de CSRF
      para `/api/v1/webhooks/*` já existe.
- [ ] Pedido em `PENDING_PAYMENT` até a confirmação pelo gateway (o status já existe na máquina
      de estados) e expiração de pagamento não concluído.
- [ ] **Estorno automático** ao cancelar um pedido pago online.
- [ ] Telas: configuração do gateway no painel; Pix (QR code e copia e cola) e cartão no checkout;
      situação do pagamento no acompanhamento e no quadro de pedidos.
- [ ] Rotina de retenção dos eventos de webhook antigos (prevista na política de LGPD).
- [ ] Opcional: outros gateways (Stripe, Pagar.me) como novos adaptadores da mesma porta.

Regra que continua valendo: **nunca considerar um pagamento aprovado porque o frontend disse.**

## Fase 7 — Produção (não iniciada)

Critério de validação previsto: checklist de produção.

- [ ] `docker-compose.prod.yml` com **Caddy** na frente (HTTPS automático), limites de recursos
      e `restart: unless-stopped`.
- [ ] Caddy reescrevendo o `X-Forwarded-For` na borda. Só depois disso os limites por IP
      (login, cadastro, cardápio público) passam a ser confiáveis.
- [ ] **Domínios personalizados:** endpoints `GET /api/v1/public/stores/resolve?host=` (host →
      loja) e `GET /api/v1/public/domains/verify?domain=` (o *ask* do on-demand TLS do Caddy),
      e resolução de domínio no `proxy.ts` do frontend. O campo `stores.custom_domain` já existe
      e é editável.
- [ ] **Backups:** `pg_dump` agendado e o volume `media_data` (imagens) juntos, guardados fora
      do servidor, com teste de restauração.
- [ ] Firewall da VPS (`ufw` + Docker). Hoje, com `ufw` ativo, um reboot pode bloquear o tráfego
      entre containers até as redes serem recriadas.
- [ ] Observabilidade: métricas, alertas e logs centralizados (os logs já são estruturados e sem
      dados sensíveis).
- [ ] Teste de carga (checkout, cardápio público, SSE com várias telas abertas). Com mais de uma
      instância do backend, o Redis passa a ser obrigatório (cache do cardápio e eventos SSE).
- [ ] Rotina de limpeza de **imagens órfãs** (arquivo gravado sem a transação confirmar;
      inofensivo, mas ocupa disco).
- [ ] Reduzir a imagem `migrate` (~1 GB, leva todas as dependências de build).
- [ ] Deploy na VPS e roteiro de atualização.

## Pendências menores

- [ ] **Favicon:** o frontend não tem `favicon.ico` (o navegador registra um 404 no console).
- [ ] **Geocodificação:** não há provedor de geocodificação (endereço → coordenadas). A taxa por
      raio depende da localização do aparelho, que o navegador só libera em HTTPS ou
      `localhost`. A interface `Geocoder` está descrita na arquitetura, mas não foi criada.
- [ ] **Dependências travadas de propósito:** `pg` fica na 8.x até o `@prisma/adapter-pg`
      suportar a 9; o frontend fica no ESLint 9 até os plugins do `eslint-config-next`
      suportarem o 10.

## Previsto na arquitetura, sem fase definida

- Notificações ao cliente e à loja (e-mail/WhatsApp) a partir dos eventos de pedido.
- Relatórios operacionais (vendas, ticket médio, mais vendidos).
- App mobile consumindo a mesma API (`/api/v1`).
