import { describe, expect, it } from "vitest";
import { atencaoDaConta, casaFiltro, etiquetasDaConta, lerFiltroConta, type ContaGestao } from "./situacao-conta";

function conta(p: Partial<ContaGestao> = {}): ContaGestao {
  return {
    id: "u1",
    nome: "Fulano",
    email: "f@ij.com",
    papel: "MEMBRO",
    area: null,
    cargos: [],
    areaEntrada: null,
    telefoneWhatsapp: null,
    ativo: true,
    conviteExpiraEm: null,
    criadoEm: new Date(),
    redefinicaoPedidaEm: null,
    redefinicaoExpiraEm: null,
    convitePendente: false,
    entraComGoogle: false,
    semSenha: false,
    redefinicaoLinkAtivo: false,
    fotoEm: null,
    ...p,
  } as ContaGestao;
}

describe("etiquetasDaConta", () => {
  it("conta ativa com senha", () => {
    expect(etiquetasDaConta(conta())).toEqual(["ativa"]);
  });
  it("convite pendente", () => {
    expect(etiquetasDaConta(conta({ convitePendente: true, semSenha: true }))).toEqual(["ativa", "pendente"]);
  });
  it("só Google", () => {
    expect(etiquetasDaConta(conta({ entraComGoogle: true, semSenha: true }))).toEqual(["ativa", "google"]);
  });
  it("admin desativado com pedido de senha", () => {
    expect(etiquetasDaConta(conta({ ativo: false, papel: "ADMIN", redefinicaoPedidaEm: new Date() }))).toEqual(["desativada", "admin", "senha_pedida"]);
  });
  it("link ativo sem pedido", () => {
    const e = etiquetasDaConta(conta({ redefinicaoLinkAtivo: true }));
    expect(e).toContain("senha_link");
    expect(e).not.toContain("senha_pedida");
  });
});

describe("atencaoDaConta", () => {
  it("sem conta", () => expect(atencaoDaConta(null)).toBe("sem"));
  it("desativada vence admin", () => expect(atencaoDaConta(conta({ ativo: false, papel: "ADMIN" }))).toBe("desativada"));
  it("pendente vence admin", () => expect(atencaoDaConta(conta({ convitePendente: true, papel: "ADMIN" }))).toBe("pendente"));
  it("admin", () => expect(atencaoDaConta(conta({ papel: "ADMIN" }))).toBe("admin"));
  it("ativa comum", () => expect(atencaoDaConta(conta())).toBeNull());
});

describe("casaFiltro", () => {
  it("sem", () => {
    expect(casaFiltro(null, "sem")).toBe(true);
    expect(casaFiltro(conta(), "sem")).toBe(false);
  });
  it("senha só com pedido aberto", () => {
    expect(casaFiltro(conta({ redefinicaoPedidaEm: new Date() }), "senha")).toBe(true);
    expect(casaFiltro(conta({ redefinicaoLinkAtivo: true }), "senha")).toBe(false);
    expect(casaFiltro(null, "senha")).toBe(false);
  });
  it("admin, pendente, desativada", () => {
    expect(casaFiltro(conta({ papel: "ADMIN", ativo: false }), "admin")).toBe(true);
    expect(casaFiltro(conta({ convitePendente: true }), "pendente")).toBe(true);
    expect(casaFiltro(conta({ ativo: false }), "desativada")).toBe(true);
    expect(casaFiltro(conta(), "desativada")).toBe(false);
  });
});

describe("lerFiltroConta", () => {
  it("inválido vira null", () => {
    expect(lerFiltroConta("xyz")).toBeNull();
    expect(lerFiltroConta(undefined)).toBeNull();
    expect(lerFiltroConta("sem")).toBe("sem");
  });
});
