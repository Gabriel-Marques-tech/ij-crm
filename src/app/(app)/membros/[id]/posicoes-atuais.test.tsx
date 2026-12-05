import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("@/app/(app)/gg/actions", () => ({
  adicionarOcupanteAction: vi.fn(),
  encerrarOcupacaoAction: vi.fn(),
  retirarPorErroAction: vi.fn(),
  tornarPrincipalAction: vi.fn(),
  trocarCargoAction: vi.fn(),
}));
vi.mock("../_conta/actions", () => ({ adicionarPosicaoUsuarioAction: vi.fn(), encerrarOcupacaoUsuarioAction: vi.fn() }));

const { PosicoesAtuais, podePosicoesDaConta } = await import("./posicoes-atuais");

const linhas = [
  { ocupacaoId: "o1", posicaoId: "p1", nome: "PM", rotulo: "Projetos · PM", principal: true, inicio: "01/03/2026" },
  { ocupacaoId: "o2", posicaoId: "p2", nome: "PO", rotulo: "Projetos · PO", principal: false, inicio: "01/04/2026" },
];
const base = { linhas, membroNome: "Ana", posicoes: [{ id: "p1", nome: "PM" }], hoje: "2026-12-04", contaId: "u1", ocupacoes: [], areas: [], temAreaGG: false };
// Um controle de encerrar por linha: o "Encerrar vínculo" do menu ou o botão "Encerrar" da conta.
const encerrares = () => screen.queryAllByText("Encerrar vínculo").length + screen.queryAllByRole("button", { name: "Encerrar" }).length;
afterEach(() => vi.clearAllMocks());

describe("podePosicoesDaConta", () => {
  const admin = { id: "a", papel: "ADMIN" as const };
  const gestor = { id: "g", papel: "GESTOR" as const };
  it("admin em outra pessoa e na própria: sim", () => {
    expect(podePosicoesDaConta(admin, { id: "u1", papel: "VENDEDOR" })).toBe(true);
    expect(podePosicoesDaConta(admin, { id: "a", papel: "ADMIN" })).toBe(true);
  });
  it("gestor em admin ou na própria conta: não; em vendedor: sim", () => {
    expect(podePosicoesDaConta(gestor, { id: "a", papel: "ADMIN" })).toBe(false);
    expect(podePosicoesDaConta(gestor, { id: "g", papel: "GESTOR" })).toBe(false);
    expect(podePosicoesDaConta(gestor, { id: "u1", papel: "VENDEDOR" })).toBe(true);
  });
  it("não gestor ou sem conta: não", () => {
    expect(podePosicoesDaConta({ id: "p", papel: "PROJETOS" }, { id: "u1", papel: "VENDEDOR" })).toBe(false);
    expect(podePosicoesDaConta(admin, null)).toBe(false);
  });
});

describe("Posições atuais da ficha", () => {
  it("admin vendo outra pessoa: um encerrar por linha (o do menu some) e o menu mantém as outras ações", () => {
    render(<PosicoesAtuais {...base} editor podeNaConta />);
    expect(screen.getByRole("region", { name: "Posição na IJ" })).toBeTruthy();
    expect(screen.getByText("Atribuir ou encerrar posição (a conta no CRM é recalculada)")).toBeTruthy();
    expect(screen.queryByText("Encerrar vínculo")).toBeNull();
    expect(screen.getAllByText("Trocar cargo")).toHaveLength(2);
  });
  it("PosicoesUsuario lista as ocupações da conta: encerrar uma por linha", () => {
    const ocupacoes = [
      { ocupacaoId: "o1", rotulo: "Projetos · PM", principal: true, inicio: "2026-03-01" },
      { ocupacaoId: "o2", rotulo: "Projetos · PO", principal: false, inicio: "2026-04-01" },
    ];
    render(<PosicoesAtuais {...base} ocupacoes={ocupacoes} editor podeNaConta />);
    expect(encerrares()).toBe(2);
  });
  it("editor sem poder na conta: só o menu, com encerrar", () => {
    render(<PosicoesAtuais {...base} editor podeNaConta={false} />);
    expect(screen.queryByRole("region", { name: "Posição na IJ" })).toBeNull();
    expect(screen.getAllByText("Encerrar vínculo")).toHaveLength(2);
  });
  it("gestor não editor: só PosicoesUsuario, sem menu", () => {
    render(<PosicoesAtuais {...base} editor={false} podeNaConta />);
    expect(screen.getByRole("region", { name: "Posição na IJ" })).toBeTruthy();
    expect(screen.queryByText("Trocar cargo")).toBeNull();
  });
  it("sem poder na conta e sem edição: lista simples", () => {
    render(<PosicoesAtuais {...base} editor={false} podeNaConta={false} />);
    expect(screen.queryByRole("region", { name: "Posição na IJ" })).toBeNull();
    expect(screen.queryByLabelText(/Ações de/)).toBeNull();
    expect(screen.getByText("PM")).toBeTruthy();
  });
});
