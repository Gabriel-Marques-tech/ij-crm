import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("@/app/(app)/gg/actions", () => ({
  adicionarOcupanteAction: vi.fn(),
  encerrarOcupacaoAction: vi.fn(),
  retirarPorErroAction: vi.fn(),
  tornarPrincipalAction: vi.fn(),
  trocarCargoAction: vi.fn(),
}));

const { MenuOcupacao } = await import("./acoes-ocupacao");

const props = {
  posicao: { id: "p1", nome: "PM" },
  ocupantes: [{ ocupacaoId: "o1", nome: "Ana", principal: false }],
  posicoes: [{ id: "p1", nome: "PM" }],
  hoje: "2026-12-04",
};

describe("MenuOcupacao", () => {
  it("mostra todas as ações por padrão", () => {
    render(<MenuOcupacao {...props} />);
    for (const t of ["Trocar cargo", "Encerrar vínculo", "Tornar posição principal", "Retirar por erro"]) expect(screen.getByText(t)).toBeTruthy();
  });

  it("semEncerrar esconde só o encerrar", () => {
    render(<MenuOcupacao {...props} semEncerrar />);
    expect(screen.queryByText("Encerrar vínculo")).toBeNull();
    for (const t of ["Trocar cargo", "Tornar posição principal", "Retirar por erro"]) expect(screen.getByText(t)).toBeTruthy();
  });
});
