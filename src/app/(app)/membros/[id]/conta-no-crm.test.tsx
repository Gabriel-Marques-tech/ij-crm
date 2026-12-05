import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Papel } from "@prisma/client";

const acoes = vi.hoisted(() => ({
  criarContaDoMembroAction: vi.fn<(...a: unknown[]) => Promise<unknown>>(async () => undefined),
  reemitirConviteAction: vi.fn<(...a: unknown[]) => Promise<unknown>>(async () => ({ link: "https://crm/convite/x", expiraEm: new Date().toISOString() })),
  gerarLinkRedefinicaoAction: vi.fn<(...a: unknown[]) => Promise<unknown>>(async () => undefined),
  alternarAtivoAction: vi.fn<(...a: unknown[]) => Promise<unknown>>(async () => ({ ok: true })),
  editarUsuarioAction: vi.fn<(...a: unknown[]) => Promise<unknown>>(async () => ({ ok: true })),
  desligarGoogleAction: vi.fn<(...a: unknown[]) => Promise<unknown>>(async () => ({ ok: true })),
}));
const gg = vi.hoisted(() => ({ aplicarNoCrmAction: vi.fn(async () => ({ ok: true })) }));
vi.mock("../_conta/actions", () => acoes);
vi.mock("@/app/(app)/gg/actions", () => gg);
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

const { ContaNoCrm } = await import("./conta-no-crm");
type VisaoConta = import("./conta-no-crm").VisaoConta;
type Gestao = Extract<VisaoConta, { nivel: "gestao" }>;
type Conta = NonNullable<Gestao["conta"]>;

afterEach(() => vi.clearAllMocks());

function conta(p: Partial<Conta> & { papel: Papel }): Conta {
  return {
    id: "v",
    nome: "Vera",
    area: null,
    cargos: [],
    telefoneWhatsapp: "+5511999998888",
    ativo: true,
    convitePendente: false,
    entraComGoogle: false,
    semSenha: false,
    etiquetas: ["ativa"],
    ...p,
  };
}

function gestao(p: Partial<Gestao> & { ator: Gestao["ator"] }): Gestao {
  return {
    nivel: "gestao",
    conta: null,
    membro: { id: "m1", nome: "Vera", temEmail: true, inativo: false },
    sugestao: "Membro de Vendas",
    difere: false,
    contaSugerida: "Membro de Vendas",
    entraEm: null,
    desligado: null,
    ...p,
  };
}

const ADMIN = { id: "a", papel: "ADMIN" as const };
const GESTOR = { id: "g", papel: "GESTOR" as const };
const temBotao = (name: string) => screen.queryByRole("button", { name }) !== null;

describe("Conta no CRM: botões por situação (mesmas réguas da antiga tabela de usuários)", () => {
  it("conta ativa com senha vista por admin: Redefinir, Desativar, Editar e Administrador; sem Reenviar nem Desligar Google", () => {
    render(<ContaNoCrm visao={gestao({ ator: ADMIN, conta: conta({ papel: "VENDEDOR", area: "VENDAS" }) })} />);
    expect(screen.getByRole("button", { name: "Redefinir senha" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Desativar" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Editar" })).toBeInTheDocument();
    expect(screen.getByLabelText("Administrador")).not.toBeDisabled();
    expect(temBotao("Reenviar convite")).toBe(false);
    expect(temBotao("Desligar Google")).toBe(false);
    expect(screen.getByText("Membro de Vendas", { selector: "b" })).toBeInTheDocument();
    expect(screen.getByText(/\+5511999998888/)).toBeInTheDocument();
  });

  it("convite pendente: Reenviar convite, sem Redefinir senha", () => {
    render(<ContaNoCrm visao={gestao({ ator: GESTOR, conta: conta({ papel: "VENDEDOR", convitePendente: true, semSenha: true, etiquetas: ["ativa", "pendente"] }) })} />);
    expect(screen.getByRole("button", { name: "Reenviar convite" })).toBeInTheDocument();
    expect(temBotao("Redefinir senha")).toBe(false);
    expect(screen.getByText("convite pendente")).toBeInTheDocument();
    expect(screen.queryByLabelText("Administrador")).toBeNull();
  });

  it("só Google: Gerar link para definir senha e Desligar Google (com confirmação)", async () => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
    render(<ContaNoCrm visao={gestao({ ator: GESTOR, conta: conta({ papel: "VENDEDOR", entraComGoogle: true, semSenha: true, etiquetas: ["ativa", "google"] }) })} />);
    expect(screen.getByRole("button", { name: "Gerar link para definir senha" })).toBeInTheDocument();
    expect(temBotao("Reenviar convite")).toBe(false);
    expect(temBotao("Redefinir senha")).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Desligar Google" }));
    expect(window.confirm).toHaveBeenCalledWith(expect.stringContaining("Desligar a conta Google de Vera?"));
    await waitFor(() => expect(acoes.desligarGoogleAction).toHaveBeenCalledWith("v"));
  });

  it("desativada: Reativar, sem Desativar nem Redefinir senha", async () => {
    render(<ContaNoCrm visao={gestao({ ator: GESTOR, conta: conta({ papel: "VENDEDOR", ativo: false, etiquetas: ["desativada"] }) })} />);
    expect(temBotao("Desativar")).toBe(false);
    expect(temBotao("Redefinir senha")).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Reativar" }));
    await waitFor(() => expect(acoes.alternarAtivoAction).toHaveBeenCalledWith("v", true));
  });

  it("própria conta do admin: Administrador desabilitado, sem Desativar, sem Redefinir senha", () => {
    render(<ContaNoCrm visao={gestao({ ator: ADMIN, conta: conta({ id: "a", papel: "ADMIN", etiquetas: ["ativa", "admin"] }) })} />);
    expect(screen.getByLabelText("Administrador")).toBeDisabled();
    expect(screen.getByText("(não muda na própria conta)")).toBeInTheDocument();
    expect(temBotao("Desativar")).toBe(false);
    expect(temBotao("Redefinir senha")).toBe(false);
    expect(screen.getByRole("button", { name: "Editar" })).toBeInTheDocument();
  });

  it("conta de admin vista por gestor: nenhum botão e o aviso", () => {
    render(<ContaNoCrm visao={gestao({ ator: GESTOR, conta: conta({ papel: "ADMIN", entraComGoogle: true, etiquetas: ["ativa", "google", "admin"] }) })} />);
    expect(screen.queryAllByRole("button")).toHaveLength(0);
    expect(screen.queryByRole("checkbox")).toBeNull();
    expect(screen.getByText("Só um admin altera esta conta.")).toBeInTheDocument();
  });

  it("admin marca Administrador: manda adminNoForm=1 e, se pedir confirmação, mostra e reenvia com a conta confirmada", async () => {
    acoes.editarUsuarioAction.mockResolvedValueOnce({ erro: "x", confirmarConta: { atual: "Membro de Vendas", conta: "Administrador · Vendas", posicoes: [] } });
    render(<ContaNoCrm visao={gestao({ ator: ADMIN, conta: conta({ papel: "VENDEDOR", area: "VENDAS" }) })} />);
    fireEvent.click(screen.getByLabelText("Administrador"));
    await waitFor(() => expect(acoes.editarUsuarioAction).toHaveBeenCalledTimes(1));
    const f1 = acoes.editarUsuarioAction.mock.calls[0][1] as FormData;
    expect(f1.get("adminNoForm")).toBe("1");
    expect(f1.get("administrador")).toBe("1");
    expect(f1.get("usuarioId")).toBe("v");
    expect(f1.has("nome")).toBe(false); // o nome vem do servidor: props velhas não reescrevem conta nem ficha
    fireEvent.click(await screen.findByRole("button", { name: "Confirmar: Administrador · Vendas" }));
    await waitFor(() => expect(acoes.editarUsuarioAction).toHaveBeenCalledTimes(2));
    expect((acoes.editarUsuarioAction.mock.calls[1][1] as FormData).get("confirmarConta")).toBe("Administrador · Vendas");
  });

  it("mostra onde a conta entra ao lado da descrição", () => {
    render(<ContaNoCrm visao={gestao({ ator: GESTOR, entraEm: "Projetos", conta: conta({ papel: "PROJETOS", area: "PROJETOS" }) })} />);
    expect(screen.getByText(/Hoje no CRM: .* · entra em Projetos · WhatsApp:/)).toBeInTheDocument();
  });

  it("difere do organograma: aviso e Aplicar", async () => {
    render(<ContaNoCrm visao={gestao({ ator: GESTOR, difere: true, conta: conta({ papel: "VISUALIZADOR" }) })} />);
    fireEvent.click(screen.getByRole("button", { name: "Aplicar o que o organograma diz" }));
    await waitFor(() => expect(gg.aplicarNoCrmAction).toHaveBeenCalledWith("m1"));
  });

  it("desligado com conta ativa: aviso termina mandando desativar aqui", () => {
    render(<ContaNoCrm visao={gestao({ ator: GESTOR, desligado: { cards: 2, tarefas: 3 }, conta: conta({ papel: "VENDEDOR" }) })} />);
    expect(screen.getByText(/2 card\(s\) e 3 tarefa\(s\).*Desative a conta aqui embaixo\.$/)).toBeInTheDocument();
  });
});

describe("Conta no CRM: sem conta", () => {
  it("com e-mail, admin: Criar conta e a caixinha de Administrador; cria com a escolha", async () => {
    acoes.criarContaDoMembroAction.mockResolvedValueOnce({ link: "https://crm/convite/y", expiraEm: new Date().toISOString(), conta: "Administrador" });
    render(<ContaNoCrm visao={gestao({ ator: ADMIN })} />);
    fireEvent.click(screen.getByLabelText("Já criar como Administrador"));
    fireEvent.click(screen.getByRole("button", { name: "Criar conta e enviar convite" }));
    await waitFor(() => expect(acoes.criarContaDoMembroAction).toHaveBeenCalledWith("m1", { administrador: true, confirmarConta: null }));
    expect(await screen.findByDisplayValue("https://crm/convite/y")).toBeInTheDocument();
  });

  it("a linha 'A conta nasce como' acompanha a caixinha de Administrador", () => {
    render(<ContaNoCrm visao={gestao({ ator: ADMIN })} />);
    expect(screen.getByText("A conta nasce como Membro de Vendas.")).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText("Já criar como Administrador"));
    expect(screen.getByText("A conta nasce como Administrador.")).toBeInTheDocument();
    expect(screen.queryByText(/Membro de Vendas\./)).toBeNull();
    fireEvent.click(screen.getByLabelText("Já criar como Administrador"));
    expect(screen.getByText("A conta nasce como Membro de Vendas.")).toBeInTheDocument();
  });

  it("com e-mail, gestor: Criar conta, sem a caixinha de Administrador", () => {
    render(<ContaNoCrm visao={gestao({ ator: GESTOR })} />);
    expect(screen.getByRole("button", { name: "Criar conta e enviar convite" })).toBeInTheDocument();
    expect(screen.queryByLabelText("Já criar como Administrador")).toBeNull();
  });

  it("sem e-mail: sem botão, pede o e-mail em Editar dados", () => {
    render(<ContaNoCrm visao={gestao({ ator: ADMIN, membro: { id: "m1", nome: "Vera", temEmail: false, inativo: false } })} />);
    expect(temBotao("Criar conta e enviar convite")).toBe(false);
    expect(screen.getByText("Ponha o email da pessoa em Editar dados para criar a conta.")).toBeInTheDocument();
  });

  it("inativo: sem botão, pede o reingresso", () => {
    render(<ContaNoCrm visao={gestao({ ator: ADMIN, membro: { id: "m1", nome: "Vera", temEmail: true, inativo: true } })} />);
    expect(temBotao("Criar conta e enviar convite")).toBe(false);
    expect(screen.getByText("Registre o reingresso antes de criar a conta.")).toBeInTheDocument();
  });
});

describe("Conta no CRM: resumo (quem não é da gestão)", () => {
  const resumo = (p: Partial<Extract<VisaoConta, { nivel: "resumo" }>> = {}): VisaoConta => ({
    nivel: "resumo",
    temConta: true,
    convitePendente: false,
    contaAtiva: true,
    sugestao: "Membro de Vendas",
    temEmail: true,
    contaAtual: "Membro de Vendas",
    difere: false,
    desligado: null,
    ...p,
  });

  it("nenhum botão e nada de WhatsApp, e-mail, senha ou link", () => {
    const { container } = render(<ContaNoCrm visao={resumo({ convitePendente: true, difere: true, desligado: { cards: 1, tarefas: 1 } })} />);
    expect(screen.queryAllByRole("button")).toHaveLength(0);
    expect(container.textContent).not.toMatch(/whatsapp|e-mail|senha|link/i);
    expect(screen.getByText(/convite pendente/)).toBeInTheDocument();
  });

  it("mostra a conta de hoje", () => {
    render(<ContaNoCrm visao={resumo({ contaAtual: "Gestor de Projetos · Diretor" })} />);
    expect(screen.getByText("Hoje no CRM: Gestor de Projetos · Diretor")).toBeInTheDocument();
    expect(screen.queryByText("difere do organograma")).toBeNull();
    expect(screen.queryByText(/Desligado com conta ativa/)).toBeNull();
  });

  it("sem conta: não mostra 'Hoje no CRM'", () => {
    render(<ContaNoCrm visao={resumo({ temConta: false, contaAtiva: false, contaAtual: null })} />);
    expect(screen.queryByText(/Hoje no CRM/)).toBeNull();
  });

  it("difere do organograma: aviso e a nota de que a gestão aplica", () => {
    render(<ContaNoCrm visao={resumo({ difere: true })} />);
    expect(screen.getByText("difere do organograma")).toBeInTheDocument();
    expect(screen.getByText("Quem é da gestão aplica na conta.")).toBeInTheDocument();
  });

  it("desligado com conta ativa: aviso com as contagens e a gestão desativa; conta desativada não avisa", () => {
    const { rerender } = render(<ContaNoCrm visao={resumo({ desligado: { cards: 2, tarefas: 3 } })} />);
    expect(screen.getByText(/Desligado com conta ativa: responsável por 2 card\(s\) e 3 tarefa\(s\) abertas\..*gestão.*desativa a conta\./)).toBeInTheDocument();
    expect(screen.queryAllByRole("button")).toHaveLength(0);
    rerender(<ContaNoCrm visao={resumo({ desligado: { cards: 2, tarefas: 3 }, contaAtiva: false })} />);
    expect(screen.queryByText(/Desligado com conta ativa/)).toBeNull();
  });
});
