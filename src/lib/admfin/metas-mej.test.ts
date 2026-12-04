import { describe, expect, it } from "vitest";
import { ehFonteMej, esperadoHoje, situacao } from "./metas-mej";

// 2 de julho de 2026 ao meio-dia em SP ≈ metade do ano.
const meioDoAno = new Date("2026-07-02T15:00:00Z");

describe("metas do MEJ", () => {
  it("meta acumulada espera a fração do ano; meta em % espera o próprio alvo", () => {
    expect(Math.round(esperadoHoje(100, "NUMERO", 2026, meioDoAno))).toBe(50);
    expect(esperadoHoje(80, "PERCENTUAL", 2026, meioDoAno)).toBe(80);
    expect(esperadoHoje(100, "BRL", 2025, meioDoAno)).toBe(100);
    expect(esperadoHoje(100, "BRL", 2027, meioDoAno)).toBe(0);
  });
  it("fonte só aceita as chaves do CRM, não as herdadas de Object", () => {
    expect(ehFonteMej("faturamento_ano")).toBe(true);
    expect(ehFonteMej("constructor")).toBe(false);
    expect(ehFonteMej("__proto__")).toBe(false);
  });
  it("situação: sem alvo, batida, no ritmo (5% de folga) e atrás", () => {
    expect(situacao(10, null, "NUMERO", 2026, meioDoAno)).toBe("sem_alvo");
    expect(situacao(100, 100, "NUMERO", 2026, meioDoAno)).toBe("batida");
    expect(situacao(48, 100, "NUMERO", 2026, meioDoAno)).toBe("no_ritmo");
    expect(situacao(40, 100, "NUMERO", 2026, meioDoAno)).toBe("atras");
    expect(situacao(70, 80, "PERCENTUAL", 2026, meioDoAno)).toBe("atras");
  });
});
