import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Papel } from "@prisma/client";

const acoes = vi.hoisted(() => ({
  desligarGoogleAction: vi.fn(async () => ({ ok: true as const })),
  reemitirConviteAction: vi.fn(async () => ({ link: "https://crm/convite/x", expiraEm: new Date().toISOString() })),
  gerarLinkRedefinicaoAction: vi.fn(),
  alternarAtivoAction: vi.fn(),
  editarUsuarioAction: vi.fn(),
  criarConviteAction: vi.fn(),
  adicionarPosicaoUsuarioAction: vi.fn(),
  encerrarOcupacaoUsuarioAction: vi.fn(),
}));
vi.mock("./actions", () => acoes);
vi.mock("@/components/avatar", () => ({ Avatar: () => null }));

const { TabelaUsuarios } = await import("./tabela-usuarios");

function usuario(p: Partial<Parameters<typeof TabelaUsuarios>[0]["usuarios"][number]> & { id: string; papel: Papel }) {
  return {
    nome: `Pessoa ${p.id}`,
    email: `${p.id}@sou.inteli.edu.br`,
    area: null,
    cargos: [],
    areaEntrada: null,
    telefoneWhatsapp: null,
    ativo: true,
    convitePendente: false,
    entraComGoogle: false,
    semSenha: false,
    conviteExpiraEm: null,
    redefinicaoPedidaEm: null,
    redefinicaoLinkAtivo: false,
    fotoEm: null,
    ...p,
  };
}

afterEach(() => vi.clearAllMocks());

describe("tabela de usuários × Google", () => {
  it("só Google (sem senha): link para definir senha e Desligar Google; sem botão de redefinição que o servidor recusaria", () => {
    render(<TabelaUsuarios ator={{ id: "g", papel: "GESTOR" }} googleAtivo usuarios={[usuario({ id: "v", papel: "VENDEDOR", entraComGoogle: true, semSenha: true })]} />);
    expect(screen.getByRole("button", { name: "Gerar link para definir senha" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Desligar Google" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Gerar link de redefinição" })).toBeNull();
    expect(screen.getByText("Google")).toBeInTheDocument();
  });

  it("Desligar Google pede confirmação e chama a action", async () => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
    render(<TabelaUsuarios ator={{ id: "g", papel: "GESTOR" }} googleAtivo usuarios={[usuario({ id: "v", papel: "VENDEDOR", entraComGoogle: true })]} />);
    fireEvent.click(screen.getByRole("button", { name: "Desligar Google" }));
    await waitFor(() => expect(acoes.desligarGoogleAction).toHaveBeenCalledWith("v"));
  });

  it("gestor não vê Desligar Google em outro gestor, nem em si mesmo; admin vê", () => {
    const lista = [usuario({ id: "g2", papel: "GESTOR", entraComGoogle: true }), usuario({ id: "g", papel: "GESTOR", entraComGoogle: true })];
    const { unmount } = render(<TabelaUsuarios ator={{ id: "g", papel: "GESTOR" }} googleAtivo usuarios={lista} />);
    expect(screen.queryByRole("button", { name: "Desligar Google" })).toBeNull();
    unmount();
    render(<TabelaUsuarios ator={{ id: "a", papel: "ADMIN" }} googleAtivo usuarios={lista} />);
    expect(screen.getAllByRole("button", { name: "Desligar Google" })).toHaveLength(2);
  });

  it("com senha e Google: redefinição disponível, sem link de convite", () => {
    render(<TabelaUsuarios ator={{ id: "g", papel: "GESTOR" }} googleAtivo usuarios={[usuario({ id: "v", papel: "VENDEDOR", entraComGoogle: true })]} />);
    expect(screen.getByRole("button", { name: "Gerar link de redefinição" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Reemitir convite|definir senha/ })).toBeNull();
  });
});

describe("editar usuário (GAB-107)", () => {
  it("sem papel/área/cargo à mão: o admin vê só o checkbox Administrador e a conta em leitura; o gestor nem o checkbox", () => {
    const v = usuario({ id: "v", papel: "VENDEDOR", area: "VENDAS", cargos: ["GP"] });
    const { unmount } = render(<TabelaUsuarios ator={{ id: "a", papel: "ADMIN" }} usuarios={[v]} />);
    fireEvent.click(screen.getByRole("button", { name: "Editar" }));
    expect(screen.queryByLabelText("Papel")).toBeNull();
    expect(screen.queryByLabelText("Área")).toBeNull();
    expect(screen.queryByLabelText("Área de entrada")).toBeNull();
    expect((screen.getByLabelText("Administrador") as HTMLInputElement).checked).toBe(false);
    expect(screen.getByText("Membro de Vendas · GP")).toBeInTheDocument();
    unmount();
    render(<TabelaUsuarios ator={{ id: "g", papel: "GESTOR" }} usuarios={[v]} />);
    fireEvent.click(screen.getByRole("button", { name: "Editar" }));
    expect(screen.queryByLabelText("Administrador")).toBeNull();
    expect(screen.queryByLabelText("Papel")).toBeNull();
  });
});


describe("reemitir convite com email", () => {
  const pendente = usuario({ id: "v", papel: "VENDEDOR", convitePendente: true, semSenha: true });
  const montar = () => render(<TabelaUsuarios ator={{ id: "g", papel: "GESTOR" }} googleAtivo={false} usuarios={[pendente]} />);

  it("email enviado: avisa para quem foi e deixa o link atrás de 'Mostrar link'", async () => {
    acoes.reemitirConviteAction.mockResolvedValueOnce({ link: "https://crm/convite/x", expiraEm: new Date().toISOString(), email: "v@sou.inteli.edu.br", emailEnviado: true } as never);
    montar();
    fireEvent.click(screen.getByRole("button", { name: "Reemitir convite" }));
    expect(await screen.findByText(/Convite enviado para/)).toBeInTheDocument();
    expect(screen.queryByDisplayValue("https://crm/convite/x")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Mostrar link" }));
    expect(screen.getByDisplayValue("https://crm/convite/x")).toBeInTheDocument();
  });

  it("email falhou: aviso e link à vista", async () => {
    acoes.reemitirConviteAction.mockResolvedValueOnce({ link: "https://crm/convite/x", expiraEm: new Date().toISOString(), email: "v@sou.inteli.edu.br", emailEnviado: false } as never);
    montar();
    fireEvent.click(screen.getByRole("button", { name: "Reemitir convite" }));
    expect((await screen.findByRole("alert")).textContent).toContain("Não deu para enviar o email");
    expect(screen.getByDisplayValue("https://crm/convite/x")).toBeInTheDocument();
  });

  it("email desligado: só o link, como antes", async () => {
    montar();
    fireEvent.click(screen.getByRole("button", { name: "Reemitir convite" }));
    expect(await screen.findByDisplayValue("https://crm/convite/x")).toBeInTheDocument();
    expect(screen.queryByText(/Convite enviado/)).toBeNull();
  });
});
