"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";

import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { TextAreaField } from "@/components/ui/fields";
import { TextField } from "@/components/ui/text-field";
import { apiFetch, fieldErrors } from "@/lib/api/browser";
import type { ApiErrorPayload, CheckoutPreview, FulfillmentType, PaymentMethod, PlacedOrder, PublicMenu } from "@/lib/api/types";
import { formatMoney, normalizeMoneyInput, PAYMENT_METHOD_LABELS } from "@/lib/format";

import { rememberOrder } from "../storefront-cart";

/**
 * Checkout em 4 passos (identificação → entrega/retirada → pagamento → revisão).
 *
 *  • Nada é calculado aqui: a revisão chama /checkout/preview e mostra o que o
 *    servidor calculou; o envio manda esse total como `expectedTotal`.
 *  • Idempotency-Key gerada no navegador e reaproveitada enquanto o pedido não
 *    mudar: um duplo clique ou uma nova tentativa após falha de rede não
 *    duplicam o pedido.
 *  • Nome, telefone e endereço podem ficar salvos SÓ neste aparelho
 *    (localStorage), para o próximo pedido — nada é buscado no servidor pelo telefone.
 */

type Store = PublicMenu["store"];
type Step = 1 | 2 | 3 | 4;

interface Address {
  street: string;
  number: string;
  complement: string;
  district: string;
  city: string;
  state: string;
  postalCode: string;
  reference: string;
}

const EMPTY_ADDRESS: Address = { street: "", number: "", complement: "", district: "", city: "", state: "", postalCode: "", reference: "" };
const PROFILE_KEY = "fc:checkout:perfil";

interface SavedProfile {
  name: string;
  phone: string;
  address: Address;
}

function readProfileRaw(): string | null {
  try {
    return localStorage.getItem(PROFILE_KEY);
  } catch {
    return null;
  }
}

function parseProfile(raw: string | null): SavedProfile | null {
  try {
    const parsed = JSON.parse(raw ?? "null") as SavedProfile | null;
    return parsed && typeof parsed.name === "string" && typeof parsed.phone === "string" ? { ...parsed, address: { ...EMPTY_ADDRESS, ...parsed.address } } : null;
  } catch {
    return null;
  }
}

const noSubscription = () => () => {};

/**
 * 128 bits aleatórios em hex. `crypto.randomUUID` só existe em contexto seguro
 * (HTTPS/localhost); `getRandomValues` funciona também ao testar pelo IP da rede local.
 */
function newIdempotencyKey(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

const STEPS: Array<{ step: Step; label: string }> = [
  { step: 1, label: "Seus dados" },
  { step: 2, label: "Entrega" },
  { step: 3, label: "Pagamento" },
  { step: 4, label: "Revisão" },
];

export function CheckoutFlow({ store }: { store: Store }) {
  // Dados salvos só existem no navegador: no servidor (undefined) renderiza o esqueleto.
  const raw = useSyncExternalStore(noSubscription, readProfileRaw, () => undefined);
  if (raw === undefined) {
    return <p className="py-16 text-center text-muted-foreground">Carregando…</p>;
  }
  return <CheckoutSteps store={store} saved={parseProfile(raw)} />;
}

function CheckoutSteps({ store, saved }: { store: Store; saved: SavedProfile | null }) {
  const router = useRouter();
  const base = `/api/v1/public/stores/${encodeURIComponent(store.slug)}`;
  const [step, setStep] = useState<Step>(1);
  const [name, setName] = useState(saved?.name ?? "");
  const [phone, setPhone] = useState(saved?.phone ?? "");
  const [remember, setRemember] = useState(true);
  const [fulfillment, setFulfillment] = useState<FulfillmentType>(store.acceptsDelivery ? "DELIVERY" : "PICKUP");
  const [address, setAddress] = useState<Address>(saved?.address ?? EMPTY_ADDRESS);
  const [coordinates, setCoordinates] = useState<{ latitude: string; longitude: string } | null>(null);
  const [locating, setLocating] = useState(false);
  const [payment, setPayment] = useState<PaymentMethod | "">(store.acceptedPaymentMethods[0] ?? "");
  const [needsChange, setNeedsChange] = useState(false);
  const [changeFor, setChangeFor] = useState("");
  const [notes, setNotes] = useState("");
  const [couponInput, setCouponInput] = useState("");
  const [coupon, setCoupon] = useState("");
  const [couponError, setCouponError] = useState<string | null>(null);
  const [preview, setPreview] = useState<CheckoutPreview | null>(null);
  const [error, setError] = useState<ApiErrorPayload | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const idempotency = useRef<{ key: string; payload: string } | null>(null);
  const messageRef = useRef<HTMLDivElement>(null);

  // Erro ou aviso novo: traz a mensagem para a tela (o botão costuma estar no fim do formulário).
  useEffect(() => {
    if (error || notice) messageRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [error, notice]);

  const errors = error ? fieldErrors(error) : {};
  const addressBody = () => ({
    street: address.street,
    number: address.number,
    complement: address.complement,
    district: address.district,
    city: address.city,
    state: address.state,
    ...(address.postalCode.trim() ? { postalCode: address.postalCode } : {}),
    reference: address.reference,
    ...(coordinates ?? {}),
  });
  const orderBase = (couponCode = coupon) => ({
    ...(couponCode ? { couponCode } : {}),
    fulfillmentType: fulfillment,
    ...(fulfillment === "DELIVERY" ? { address: addressBody() } : {}),
    ...(payment ? { paymentMethod: payment } : {}),
    ...(payment === "CASH" && needsChange && changeFor.trim() ? { changeFor: normalizeMoneyInput(changeFor) } : {}),
  });

  async function runPreview(body: Record<string, unknown>): Promise<CheckoutPreview | null> {
    setBusy(true);
    setError(null);
    try {
      const result = await apiFetch<CheckoutPreview>(`${base}/checkout/preview`, { method: "POST", body });
      if (!result.ok) {
        setError(result.error);
        return null;
      }
      setPreview(result.data);
      return result.data;
    } finally {
      setBusy(false);
    }
  }

  function goIdentity() {
    setError(null);
    if (name.trim().length < 2 || phone.replace(/\D/g, "").length < 10) {
      setError({ code: "VALIDATION_ERROR", message: "Informe seu nome e um telefone com DDD.", requestId: "", details: [] });
      return;
    }
    setStep(2);
  }

  async function goDelivery() {
    const result = await runPreview({ fulfillmentType: fulfillment, ...(fulfillment === "DELIVERY" ? { address: addressBody() } : {}) });
    if (!result) return;
    const blocking = result.issues.find((issue) => ["OUT_OF_DELIVERY_AREA", "LOCATION_REQUIRED", "FULFILLMENT_UNAVAILABLE"].includes(issue.code));
    if (blocking) {
      setError({ code: blocking.code, message: blocking.message, requestId: "" });
      return;
    }
    setStep(3);
  }

  async function goReview() {
    if (!payment) return;
    const result = await runPreview(orderBase());
    if (result) setStep(4);
  }

  function locate() {
    if (!("geolocation" in navigator)) {
      setError({ code: "LOCATION_REQUIRED", message: "Seu navegador não informa a localização.", requestId: "" });
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setCoordinates({ latitude: position.coords.latitude.toFixed(6), longitude: position.coords.longitude.toFixed(6) });
        setLocating(false);
        setError(null);
      },
      () => {
        setLocating(false);
        setError({ code: "LOCATION_REQUIRED", message: "Não conseguimos sua localização. Autorize o acesso e tente de novo.", requestId: "" });
      },
      { enableHighAccuracy: true, timeout: 15_000 },
    );
  }

  /** O cupom é conferido na revisão do servidor; inválido, sai do pedido e o motivo fica ao lado do campo. */
  async function applyCoupon(code: string) {
    const trimmed = code.trim().toUpperCase();
    setCouponError(null);
    if (!trimmed) return;
    const result = await runPreview(orderBase(trimmed));
    if (!result) return;
    const issue = result.issues.find((entry) => entry.code.startsWith("COUPON_"));
    if (issue || !result.coupon) {
      setCouponError(issue?.message ?? "Cupom não aplicado.");
      await runPreview(orderBase(""));
      return;
    }
    setCoupon(result.coupon.code);
    setCouponInput(result.coupon.code);
  }

  async function removeCoupon() {
    setCoupon("");
    setCouponInput("");
    setCouponError(null);
    await runPreview(orderBase(""));
  }

  async function placeOrder() {
    if (!preview || !payment) return;
    const body = { ...orderBase(), customer: { name: name.trim(), phone }, notes, expectedTotal: preview.total };
    const payload = JSON.stringify(body);
    // Mesma chave enquanto o pedido for o mesmo (repetição segura); pedido diferente → chave nova.
    if (!idempotency.current || idempotency.current.payload !== payload) {
      idempotency.current = { key: newIdempotencyKey(), payload };
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const result = await apiFetch<PlacedOrder>(`${base}/orders`, { method: "POST", body, headers: { "Idempotency-Key": idempotency.current.key } });
      if (result.ok) {
        rememberOrder(store.slug, { token: result.data.trackingToken, number: result.data.order.number, placedAt: new Date().toISOString() });
        try {
          if (remember) localStorage.setItem(PROFILE_KEY, JSON.stringify({ name: name.trim(), phone, address } satisfies SavedProfile));
          else localStorage.removeItem(PROFILE_KEY);
        } catch {
          // armazenamento indisponível: segue sem lembrar os dados
        }
        router.replace(`/loja/${store.slug}/pedido#token=${result.data.trackingToken}`);
        return;
      }
      if (result.error.code === "TOTAL_CHANGED") {
        idempotency.current = null;
        await runPreview(orderBase());
        setNotice("Os valores mudaram desde a revisão. Confira o novo total antes de confirmar.");
        return;
      }
      if (result.status === 0) {
        setError({ ...result.error, message: "Sem conexão. Tente de novo: o mesmo pedido não será duplicado." });
        return;
      }
      if (result.error.code.startsWith("COUPON_")) {
        // Ex.: o último uso foi para outro pedido, ou o limite por cliente (conferido pelo telefone).
        idempotency.current = null;
        setCoupon("");
        setCouponError(result.error.message);
        await runPreview(orderBase(""));
        setNotice("O cupom não pôde ser usado neste pedido. Confira o novo total antes de confirmar.");
        return;
      }
      const fields = Object.keys(fieldErrors(result.error));
      // Volta para a etapa do campo recusado pelo servidor.
      if (fields.some((field) => field.startsWith("customer."))) setStep(1);
      else if (fields.some((field) => field.startsWith("address"))) setStep(2);
      else if (fields.includes("changeFor") || fields.includes("paymentMethod")) setStep(3);
      else if (result.status === 422) {
        idempotency.current = null;
        await runPreview(orderBase()); // mostra os problemas atuais (item esgotado, loja fechou…)
      }
      setError(result.error);
    } finally {
      setBusy(false);
    }
  }

  const methods = store.acceptedPaymentMethods;

  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-xl flex-col gap-5 px-4 pb-10 pt-[max(1rem,env(safe-area-inset-top))]">
      <header className="flex items-center justify-between gap-3">
        <Link href={`/loja/${store.slug}`} className="inline-flex min-h-11 items-center rounded-control px-2 text-sm font-semibold hover:bg-surface-muted">
          ← Cardápio
        </Link>
        <p className="truncate text-sm font-semibold">{store.name}</p>
      </header>

      <ol className="grid grid-cols-4 gap-2" aria-label="Etapas do pedido">
        {STEPS.map((item) => (
          <li key={item.step} aria-current={item.step === step ? "step" : undefined} className="flex flex-col gap-1">
            <span className={`h-1.5 rounded-full ${item.step <= step ? "bg-primary" : "bg-surface-muted"}`} />
            <span className={`text-xs ${item.step === step ? "font-semibold" : "text-muted-foreground"}`}>{item.label}</span>
          </li>
        ))}
      </ol>

      {!store.isAcceptingOrders ? <Alert tone="danger">{store.closedMessage ?? "A loja não está aceitando pedidos agora."}</Alert> : null}
      <div ref={messageRef} className="flex flex-col gap-3 empty:hidden">
        {notice ? <Alert tone="info">{notice}</Alert> : null}
        {error ? (
          <Alert tone="danger" title="Não foi possível continuar">
            {Object.keys(errors).length > 0 ? "Confira os campos destacados." : error.message}
          </Alert>
        ) : null}
      </div>

      {step === 1 ? (
        <Card title="Seus dados" subtitle="Sem cadastro e sem senha: só o necessário para a loja falar com você.">
          <TextField label="Nome" autoComplete="name" value={name} onChange={(event) => setName(event.target.value)} error={errors["customer.name"]} />
          <TextField
            label="Telefone (WhatsApp)"
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            placeholder="(21) 99999-8888"
            value={phone}
            onChange={(event) => setPhone(event.target.value)}
            error={errors["customer.phone"]}
          />
          <label className="flex min-h-11 items-center gap-3 text-sm">
            <input type="checkbox" className="size-5 accent-foreground" checked={remember} onChange={(event) => setRemember(event.target.checked)} />
            Lembrar meus dados neste aparelho
          </label>
          <Button onClick={goIdentity}>Continuar</Button>
        </Card>
      ) : null}

      {step === 2 ? (
        <Card title="Como você quer receber?">
          <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Modalidade">
            {store.acceptsDelivery ? <Choice selected={fulfillment === "DELIVERY"} onSelect={() => setFulfillment("DELIVERY")} title="Entrega" subtitle="No seu endereço" /> : null}
            {store.acceptsPickup ? <Choice selected={fulfillment === "PICKUP"} onSelect={() => setFulfillment("PICKUP")} title="Retirada" subtitle="Na loja" /> : null}
          </div>
          {fulfillment === "DELIVERY" ? (
            <div className="grid grid-cols-6 gap-3">
              <AddressInput className="col-span-6" label="Rua" field="street" address={address} setAddress={setAddress} errors={errors} autoComplete="address-line1" />
              <AddressInput className="col-span-2" label="Número" field="number" address={address} setAddress={setAddress} errors={errors} />
              <AddressInput className="col-span-4" label="Complemento (opcional)" field="complement" address={address} setAddress={setAddress} errors={errors} autoComplete="address-line2" />
              <AddressInput className="col-span-6" label="Bairro" field="district" address={address} setAddress={setAddress} errors={errors} />
              <AddressInput className="col-span-4" label="Cidade" field="city" address={address} setAddress={setAddress} errors={errors} autoComplete="address-level2" />
              <AddressInput className="col-span-2" label="UF" field="state" address={address} setAddress={setAddress} errors={errors} maxLength={2} autoComplete="address-level1" />
              <AddressInput className="col-span-6" label="CEP (opcional)" field="postalCode" address={address} setAddress={setAddress} errors={errors} inputMode="numeric" autoComplete="postal-code" />
              <AddressInput className="col-span-6" label="Ponto de referência (opcional)" field="reference" address={address} setAddress={setAddress} errors={errors} />
              {store.deliveryFeeMode === "DISTANCE" ? (
                <div className="col-span-6 flex flex-col gap-2 rounded-xl bg-surface-muted p-3 text-sm">
                  <p>A taxa desta loja depende da distância. Compartilhe sua localização para calcularmos.</p>
                  <Button type="button" variant="ghost" loading={locating} onClick={locate}>
                    {coordinates ? "✓ Localização capturada — atualizar" : "Usar minha localização"}
                  </Button>
                </div>
              ) : null}
            </div>
          ) : (
            <div className="rounded-xl bg-surface-muted p-4 text-sm">
              <p className="font-semibold">Retirar em</p>
              <p>{[store.address.street, store.address.number, store.address.complement].filter(Boolean).join(", ") || store.name}</p>
              <p className="text-muted-foreground">{[store.address.district, store.address.city, store.address.state].filter(Boolean).join(" · ")}</p>
              {store.pickupInstructions ? <p className="mt-2">{store.pickupInstructions}</p> : null}
            </div>
          )}
          <StepButtons onBack={() => setStep(1)} onNext={goDelivery} busy={busy} />
        </Card>
      ) : null}

      {step === 3 ? (
        <Card title="Pagamento" subtitle="Você paga na entrega ou na retirada.">
          {methods.length === 0 ? <Alert tone="danger">A loja não configurou formas de pagamento.</Alert> : null}
          <div className="flex flex-col gap-2" role="radiogroup" aria-label="Forma de pagamento">
            {methods.map((method) => (
              <Choice key={method} selected={payment === method} onSelect={() => setPayment(method)} title={PAYMENT_METHOD_LABELS[method] ?? method} />
            ))}
          </div>
          {payment === "CASH" ? (
            <div className="flex flex-col gap-3">
              <label className="flex min-h-11 items-center gap-3 text-sm">
                <input type="checkbox" className="size-5 accent-foreground" checked={needsChange} onChange={(event) => setNeedsChange(event.target.checked)} />
                Preciso de troco
              </label>
              {needsChange ? (
                <TextField label="Troco para quanto?" inputMode="decimal" placeholder="100,00" value={changeFor} onChange={(event) => setChangeFor(event.target.value)} error={errors.changeFor} />
              ) : null}
            </div>
          ) : null}
          <StepButtons onBack={() => setStep(2)} onNext={goReview} busy={busy} disabled={!payment} />
        </Card>
      ) : null}

      {step === 4 && preview ? (
        <Card title="Revise seu pedido">
          <ul className="divide-y divide-border text-sm">
            {preview.cart.items.map((item) => (
              <li key={item.id} className="flex justify-between gap-3 py-2">
                <span>
                  <strong>{item.quantity}×</strong> {item.productName}
                  {item.options.length > 0 ? <span className="block text-muted-foreground">{item.options.map((option) => `${option.quantity > 1 ? `${option.quantity}× ` : ""}${option.name}`).join(", ")}</span> : null}
                  {item.notes ? <span className="block text-muted-foreground">Obs.: {item.notes}</span> : null}
                  {item.issues.map((issue) => (
                    <span key={issue.code} className="block font-semibold text-danger-text">
                      {issue.message}
                    </span>
                  ))}
                </span>
                <span className="shrink-0">{item.totalPrice ? formatMoney(item.totalPrice) : "—"}</span>
              </li>
            ))}
          </ul>
          <dl className="flex flex-col gap-1 border-t border-border pt-3 text-sm">
            <Row label="Subtotal" value={formatMoney(preview.subtotal)} />
            {preview.discountTotal !== "0.00" ? <Row label={`Desconto${preview.coupon ? ` · ${preview.coupon.code}` : ""}`} value={`− ${formatMoney(preview.discountTotal)}`} /> : null}
            {fulfillment === "DELIVERY" ? <Row label={`Entrega${preview.deliveryZone ? ` · ${preview.deliveryZone.name}` : ""}`} value={preview.deliveryFee === "0.00" ? "Grátis" : formatMoney(preview.deliveryFee)} /> : null}
            <Row label="Total" value={formatMoney(preview.total)} strong />
          </dl>
          <form
            className="flex flex-col gap-1.5"
            onSubmit={(event) => {
              event.preventDefault();
              void applyCoupon(couponInput);
            }}
          >
            {coupon ? (
              <div className="flex items-center justify-between gap-3 rounded-xl bg-success-soft px-3 py-2 text-sm text-success-text">
                <span>
                  Cupom <strong className="font-mono">{coupon}</strong> aplicado
                </span>
                <button type="button" className="min-h-11 font-semibold underline" onClick={() => void removeCoupon()} disabled={busy}>
                  Remover
                </button>
              </div>
            ) : (
              <div className="flex items-end gap-2">
                <TextField
                  className="flex-1"
                  label="Cupom de desconto"
                  value={couponInput}
                  maxLength={40}
                  autoCapitalize="characters"
                  autoComplete="off"
                  onChange={(event) => setCouponInput(event.target.value)}
                  error={couponError ?? undefined}
                />
                <Button type="submit" variant="ghost" disabled={busy || couponInput.trim().length === 0} className={couponError ? "mb-7" : ""}>
                  Aplicar
                </Button>
              </div>
            )}
          </form>
          <div className="rounded-xl bg-surface-muted p-3 text-sm">
            <p>
              <strong>{name}</strong> · {phone}
            </p>
            <p>{fulfillment === "DELIVERY" ? `${address.street}, ${address.number}${address.complement ? `, ${address.complement}` : ""} — ${address.district}` : "Retirada na loja"}</p>
            <p>
              {PAYMENT_METHOD_LABELS[payment] ?? payment}
              {payment === "CASH" && needsChange && changeFor.trim() ? ` · troco para ${formatMoney(normalizeMoneyInput(changeFor))}` : ""}
            </p>
            <p className="text-muted-foreground">Previsão: cerca de {preview.estimatedMinutes} min</p>
          </div>
          {preview.issues.some((issue) => !issue.code.startsWith("COUPON_")) ? (
            <Alert tone="danger" title="Ainda não dá para fechar o pedido">
              <ul className="list-disc pl-4">
                {preview.issues.filter((issue) => !issue.code.startsWith("COUPON_")).map((issue) => (
                  <li key={issue.code}>{issue.message}</li>
                ))}
              </ul>
              {preview.issues.some((issue) => issue.code === "CART_INVALID" || issue.code === "CART_EMPTY") ? (
                <Link href={`/loja/${store.slug}`} className="mt-2 inline-block font-semibold underline">
                  Voltar ao cardápio e ajustar o carrinho
                </Link>
              ) : null}
            </Alert>
          ) : null}
          <TextAreaField label="Observações para a loja (opcional)" maxLength={500} rows={2} value={notes} onChange={(event) => setNotes(event.target.value)} error={errors.notes} />
          <div className="flex flex-col gap-2">
            <Button onClick={placeOrder} loading={busy} disabled={!preview.canPlaceOrder}>
              Confirmar pedido · {formatMoney(preview.total)}
            </Button>
            <Button variant="ghost" onClick={() => setStep(3)} disabled={busy}>
              Voltar
            </Button>
          </div>
        </Card>
      ) : null}
    </div>
  );
}

function Card({ title, subtitle, children }: { title: string; subtitle?: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-4 rounded-card bg-surface p-5 shadow-card">
      <div>
        <h1 className="text-xl font-bold tracking-tight">{title}</h1>
        {subtitle ? <p className="text-sm text-muted-foreground">{subtitle}</p> : null}
      </div>
      {children}
    </section>
  );
}

function Choice({ selected, onSelect, title, subtitle }: { selected: boolean; onSelect: () => void; title: string; subtitle?: string }) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      onClick={onSelect}
      className={`flex min-h-14 flex-col justify-center rounded-xl border-2 px-4 py-2 text-left ${selected ? "border-foreground bg-surface" : "border-border bg-surface"}`}
    >
      <span className="font-semibold">{title}</span>
      {subtitle ? <span className="text-xs text-muted-foreground">{subtitle}</span> : null}
    </button>
  );
}

function StepButtons({ onBack, onNext, busy, disabled }: { onBack: () => void; onNext: () => void; busy: boolean; disabled?: boolean }) {
  return (
    <div className="flex gap-2">
      <Button variant="ghost" onClick={onBack} disabled={busy}>
        Voltar
      </Button>
      <Button className="flex-1" onClick={onNext} loading={busy} disabled={disabled}>
        Continuar
      </Button>
    </div>
  );
}

function Row({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className={`flex justify-between gap-3 ${strong ? "text-base font-bold" : ""}`}>
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}

function AddressInput({
  label,
  field,
  address,
  setAddress,
  errors,
  className,
  ...props
}: {
  label: string;
  field: keyof Address;
  address: Address;
  setAddress: (updater: (current: Address) => Address) => void;
  errors: Record<string, string>;
  className?: string;
  maxLength?: number;
  autoComplete?: string;
  inputMode?: "numeric";
}) {
  return (
    <TextField
      {...props}
      className={className}
      label={label}
      value={address[field]}
      onChange={(event) => {
        const value = event.target.value;
        setAddress((current) => ({ ...current, [field]: value }));
      }}
      error={errors[`address.${field}`]}
    />
  );
}
