import { randomBytes, randomInt } from "node:crypto";

/**
 * UUID v7 (RFC 9562) gerado na aplicação — o mesmo formato que o Prisma usa em
 * `@default(uuid(7))`. Necessário quando o ID precisa existir ANTES do INSERT
 * (ex.: o token de acompanhamento do pedido é derivado do ID do pedido, e itens
 * e adicionais são inseridos em lote já apontando para o pai).
 *
 * Monotônico no processo (RFC 9562 §6.2, método 1): dentro do mesmo
 * milissegundo um contador de 12 bits garante a ordem de geração — os itens de
 * um pedido, ordenados por ID, saem na ordem do carrinho.
 */

let lastMs = 0;
let counter = 0;

export function uuidv7(now = Date.now()): string {
  let ms = now;
  if (ms <= lastMs) {
    ms = lastMs;
    counter += 1;
    if (counter > 0xfff) {
      ms = lastMs + 1; // contador esgotado: avança o relógio lógico
      counter = 0;
    }
  } else {
    counter = randomInt(0, 0x800); // começa na metade inferior para sobrar espaço
  }
  lastMs = ms;

  const bytes = randomBytes(16);
  const timestamp = BigInt(ms);
  for (let index = 0; index < 6; index += 1) {
    bytes[index] = Number((timestamp >> BigInt(8 * (5 - index))) & 0xffn);
  }
  bytes[6] = 0x70 | (counter >> 8); // versão 7 + 4 bits altos do contador
  bytes[7] = counter & 0xff;
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80; // variante RFC 9562
  const hex = bytes.toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
