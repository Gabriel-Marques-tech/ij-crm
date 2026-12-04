import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ContaGestao } from "@/lib/auth/situacao-conta";
import type { BaseOrg } from "@/lib/gg/organizacao";

const mocks = vi.hoisted(() => ({
  contasPorId: vi.fn<() => Promise<Map<string, unknown>>>(),
  findMany: vi.fn(async () => [] as unknown[]),
}));
vi.mock("@/lib/auth/usuarios", () => ({ contasPorId: mocks.contasPorId }));
vi.mock("@/lib/db", () => ({ db: { usuario: { findMany: mocks.findMany } } }));
vi.mock("@/lib/projetos/equipe", () => ({ cargaPorPessoa: async () => new Map() }));

const { ListaMembros } = await import("./lista");

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const conta = (id: string, p: Partial<ContaGestao>): ContaGestao =>
  ({
    id,
    nome: id,
    email: `${id}@ij.test`,
    papel: "VENDEDOR",
    area: null,
    cargos: [],
    areaEntrada: null,
    telefoneWhatsapp: null,
    ativo: true,
    criadoEm: new Date(),
    redefinicaoPedidaEm: null,
    redefinicaoExpiraEm: null,
    convitePendente: false,
    entraComGoogle: false,
    semSenha: false,
    redefinicaoLinkAtivo: false,
    fotoEm: null,
    ...p,
  }) as ContaGestao;

const CONTAS = new Map([
  ["u_ana", conta("u_ana", { papel: "ADMIN" })],
  ["u_bia", conta("u_bia", { convitePendente: true })],
  ["u_dan", conta("u_dan", { ativo: false })],
]);

const membro = (id: string, nome: string, usuarioId: string | null) => ({ id, nome, email: `${id}@ij.test`, status: "ATIVO" as const, usuarioId });
const base: BaseOrg = {
  hoje: "2026-12-01",
  areas: [],
  cargos: [],
  posicoes: [],
  ocupacoes: [],
  vinculos: [],
  membros: [membro("m_ana", "Ana", "u_ana"), membro("m_bia", "Bia", "u_bia"), membro("m_caio", "Caio", null), membro("m_dan", "Dan", "u_dan")],
};

const linhas = () => screen.getAllByRole("row").slice(1);
const nomesNaLista = () => linhas().map((l) => l.querySelector("a span.grid > span")?.textContent);

async function renderizar(papel: "ADMIN" | "GESTOR" | "VENDEDOR", filtros: { conta?: string } = {}, editor = false) {
  mocks.contasPorId.mockResolvedValue(CONTAS);
  mocks.findMany.mockResolvedValue([...CONTAS.values()]);
  render(await ListaMembros({ ator: { id: "ator", papel }, base, editor, filtros }));
}

describe("ListaMembros: situação da conta (gestão)", () => {
  it("gestor: coluna Conta no CRM com as etiquetas de cada linha", async () => {
    await renderizar("GESTOR");
    expect(screen.getByRole("columnheader", { name: "Conta no CRM" })).toBeTruthy();
    const [ana, bia, caio, dan] = linhas();
    expect(within(ana).getByText("admin")).toBeTruthy();
    expect(within(ana).getByText("conta ativa")).toBeTruthy();
    expect(within(bia).getByText("convite pendente")).toBeTruthy();
    expect(within(caio).getByText("sem conta")).toBeTruthy();
    expect(within(dan).getByText("conta desativada")).toBeTruthy();
  });

  it("?conta=admin mostra só admins; ?conta=sem só quem não tem conta", async () => {
    await renderizar("ADMIN", { conta: "admin" });
    expect(nomesNaLista()).toEqual(["Ana"]);
    cleanup();
    await renderizar("GESTOR", { conta: "sem" });
    expect(nomesNaLista()).toEqual(["Caio"]);
  });

  it("o seletor de conta traz Todas e cada filtro com a contagem sobre todos os membros", async () => {
    await renderizar("GESTOR", { conta: "admin" });
    const sel = screen.getByRole("combobox", { name: /^Conta/ }) as HTMLSelectElement;
    expect(sel.value).toBe("admin");
    expect([...sel.options].map((o) => o.textContent)).toEqual(["Todas", "Admins (1)", "Convite pendente (1)", "Sem conta (1)", "Desativadas (1)", "Pediu nova senha (0)"]);
  });
});

describe("ListaMembros: quem não é da gestão", () => {
  it("editor de G&G (não gestor): coluna No CRM de hoje, sem etiquetas novas nem seletor; ?conta ignorado", async () => {
    await renderizar("VENDEDOR", { conta: "admin" }, true);
    expect(screen.getByRole("columnheader", { name: "No CRM" })).toBeTruthy();
    expect(screen.queryByRole("columnheader", { name: "Conta no CRM" })).toBeNull();
    expect(screen.queryByRole("combobox", { name: /^Conta/ })).toBeNull();
    expect(nomesNaLista()).toEqual(["Ana", "Bia", "Caio", "Dan"]);
    expect(screen.getAllByText("conta")).toHaveLength(3);
    expect(screen.getAllByText("sem conta")).toHaveLength(1);
    expect(screen.queryByText("admin")).toBeNull();
    expect(mocks.contasPorId).not.toHaveBeenCalled();
  });

  it("usuário comum com ?conta=admin na URL: lista inteira, sem coluna de conta, sem consulta de contas", async () => {
    await renderizar("VENDEDOR", { conta: "admin" });
    expect(nomesNaLista()).toEqual(["Ana", "Bia", "Caio", "Dan"]);
    expect(screen.queryByRole("combobox", { name: /^Conta/ })).toBeNull();
    expect(screen.queryByText(/Admins/)).toBeNull();
    expect(mocks.contasPorId).not.toHaveBeenCalled();
    expect(mocks.findMany).not.toHaveBeenCalled();
  });
});
