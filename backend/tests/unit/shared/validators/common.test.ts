import { describe, expect, it } from "vitest";

import {
  brDocumentSchema,
  compareMoney,
  coordinateSchema,
  customerPhoneSchema,
  emailSchema,
  hostnameSchema,
  isValidCnpj,
  isValidCpf,
  moneySchema,
  optionalText,
  passwordSchema,
  phoneSchema,
  postalCodeSchema,
  slugSchema,
  stateSchema,
  timezoneSchema,
} from "@/shared/validators/common";

describe("documentos brasileiros", () => {
  it("valida dígitos verificadores de CPF e CNPJ", () => {
    expect(isValidCpf("52998224725")).toBe(true);
    expect(isValidCpf("52998224724")).toBe(false);
    expect(isValidCpf("11111111111")).toBe(false);
    expect(isValidCnpj("11222333000181")).toBe(true);
    expect(isValidCnpj("11222333000180")).toBe(false);
    expect(isValidCnpj("00000000000000")).toBe(false);
  });

  it("aceita com ou sem máscara e devolve só dígitos", () => {
    expect(brDocumentSchema.parse(" 529.982.247-25 ")).toBe("52998224725");
    expect(brDocumentSchema.parse("11.222.333/0001-81")).toBe("11222333000181");
    expect(brDocumentSchema.safeParse("123").success).toBe(false);
  });
});

describe("slug (subdomínio da loja)", () => {
  it("normaliza para minúsculas e valida o formato DNS", () => {
    expect(slugSchema.parse(" Hamburgueria-Do-Ze ")).toBe("hamburgueria-do-ze");
    for (const invalid of ["ab", "-loja", "loja-", "loja_da_ana", "loja da ana", "a".repeat(64)]) {
      expect(slugSchema.safeParse(invalid).success, invalid).toBe(false);
    }
  });

  it("recusa endereços reservados pela plataforma", () => {
    for (const reserved of ["api", "admin", "www", "painel"]) {
      expect(slugSchema.safeParse(reserved).success, reserved).toBe(false);
    }
  });
});

describe("campos de cadastro", () => {
  it("e-mail: trim + minúsculas", () => {
    expect(emailSchema.parse("  Ana.Souza@Exemplo.COM ")).toBe("ana.souza@exemplo.com");
    expect(emailSchema.safeParse("ana@").success).toBe(false);
  });

  it("senha: 10 a 128 caracteres e não só espaços", () => {
    expect(passwordSchema.safeParse("curta").success).toBe(false);
    expect(passwordSchema.safeParse(" ".repeat(12)).success).toBe(false);
    expect(passwordSchema.safeParse("a".repeat(129)).success).toBe(false);
    expect(passwordSchema.safeParse("frase longa e segura").success).toBe(true);
  });

  it("telefone E.164, UF, CEP e fuso horário", () => {
    expect(phoneSchema.safeParse("+5521988887777").success).toBe(true);
    expect(phoneSchema.safeParse("21988887777").success).toBe(false);
    expect(stateSchema.parse(" sp ")).toBe("SP");
    expect(stateSchema.safeParse("XX").success).toBe(false);
    expect(postalCodeSchema.parse("20040-002")).toBe("20040002");
    expect(postalCodeSchema.safeParse("2004-002").success).toBe(false);
    expect(timezoneSchema.safeParse("America/Sao_Paulo").success).toBe(true);
    expect(timezoneSchema.safeParse("Brasil/Rio").success).toBe(false);
  });

  it("domínio personalizado sem esquema, porta ou caminho", () => {
    expect(hostnameSchema.parse("Pedidos.MinhaLoja.com.br")).toBe("pedidos.minhaloja.com.br");
    for (const invalid of ["https://loja.com", "loja.com/menu", "loja.com:8080", "localhost"]) {
      expect(hostnameSchema.safeParse(invalid).success, invalid).toBe(false);
    }
  });

  it("coordenadas como texto decimal (sem float) dentro dos limites", () => {
    expect(coordinateSchema(90).parse("-22.906847")).toBe("-22.906847");
    expect(coordinateSchema(90).safeParse("91").success).toBe(false);
    expect(coordinateSchema(90).safeParse("-22.9068471").success).toBe(false);
    expect(coordinateSchema(180).safeParse("1e2").success).toBe(false);
  });

  it("texto opcional: string vazia limpa o campo", () => {
    const schema = optionalText(10);
    expect(schema.parse("   ")).toBeNull();
    expect(schema.parse(" ok ")).toBe("ok");
    expect(schema.parse(null)).toBeNull();
    expect(schema.safeParse("x".repeat(11)).success).toBe(false);
  });
});

describe("valores monetários (string decimal, nunca float)", () => {
  it("normaliza para 2 casas e aceita vírgula", () => {
    expect(moneySchema.parse("29.9")).toBe("29.90");
    expect(moneySchema.parse("29,90")).toBe("29.90");
    expect(moneySchema.parse(" 0 ")).toBe("0.00");
    expect(moneySchema.parse("007.5")).toBe("7.50");
    expect(moneySchema.parse("9999999999.99")).toBe("9999999999.99");
  });

  it("recusa números JSON, negativos, mais de 2 casas e formatos ambíguos", () => {
    for (const value of [29.9, "-1", "1.999", "1.000,00", "1e3", "", "abc", "12345678901"]) {
      expect(moneySchema.safeParse(value).success, String(value)).toBe(false);
    }
  });

  it("compara em centavos inteiros", () => {
    expect(compareMoney("0.10", "0.20")).toBe(-1);
    expect(compareMoney("10.00", "9.99")).toBe(1);
    expect(compareMoney("0.30", "0.30")).toBe(0);
  });
});

describe("telefone do checkout (normalizado para E.164)", () => {
  it("aceita os formatos comuns no Brasil e devolve o mesmo valor", () => {
    for (const input of ["(21) 99999-8888", "21999998888", "+55 21 99999-8888", "5521999998888", " 21 9 9999 8888 "]) {
      expect(customerPhoneSchema.parse(input)).toBe("+5521999998888");
    }
    expect(customerPhoneSchema.parse("(11) 3333-4444")).toBe("+551133334444"); // fixo
    expect(customerPhoneSchema.parse("+1 415 555 0100")).toBe("+14155550100"); // internacional com +
  });

  it("recusa número sem DDD, DDD inválido, celular sem o 9 e lixo", () => {
    for (const input of ["99999-8888", "(01) 99999-8888", "(21) 89999-888", "abc", "", "(21) 19999-8888"]) {
      expect(customerPhoneSchema.safeParse(input).success, input).toBe(false);
    }
  });
});
