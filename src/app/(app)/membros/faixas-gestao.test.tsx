import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const acao = vi.hoisted(() => ({ criarFichaDaContaAction: vi.fn<(id: string) => Promise<{ erro?: string; membroId?: string }>>(async () => ({ membroId: "m1" })) }));
vi.mock("./_conta/actions", () => acao);
const refresh = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));

const { FaixasGestao, contasSemFicha } = await import("./faixas-gestao");

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const pedido = { membroId: "m1", nome: "Vera", email: "vera@ij.test", pedidoEm: "2026-12-01T15:30:00.000Z", soAdmin: false };

describe("FaixasGestao", () => {
  it("sem pedidos e sem contas sem ficha: nada", () => {
    const { container } = render(<FaixasGestao pedidos={[]} semFicha={[]} />);
    expect(container.innerHTML).toBe("");
  });

  it("pedido de senha: nome com link para a ficha, e-mail, hora de São Paulo e a nota nova", () => {
    render(<FaixasGestao pedidos={[pedido]} semFicha={[]} />);
    expect(screen.getByText(/pedidos de nova senha/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Vera" }).getAttribute("href")).toBe("/membros/m1");
    expect(screen.getByText("vera@ij.test")).toBeTruthy();
    expect(screen.getByText("01/12/26 12:30")).toBeTruthy();
    expect(screen.getByText("Confirme com a pessoa por outro canal e gere o link em Redefinir senha, na ficha dela (vale 1 h, uso único).")).toBeTruthy();
    expect(screen.queryByText(/só um admin pode gerar o link/)).toBeNull();
  });

  it("soAdmin avisa; pedido de conta sem ficha mostra o nome sem link", () => {
    render(<FaixasGestao pedidos={[{ ...pedido, soAdmin: true }, { ...pedido, membroId: null, nome: "Sem Ficha" }]} semFicha={[]} />);
    expect(screen.getAllByText(/só um admin pode gerar o link/)).toHaveLength(1);
    expect(screen.getByText("Sem Ficha").closest("a")).toBeNull();
  });

  it("conta sem ficha: botão Criar ficha chama a action e atualiza a página", async () => {
    render(<FaixasGestao pedidos={[]} semFicha={[{ usuarioId: "u1", nome: "Zé", email: "ze@ij.test" }]} />);
    expect(screen.getByText(/contas sem ficha/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Criar ficha" }));
    await waitFor(() => expect(acao.criarFichaDaContaAction).toHaveBeenCalledWith("u1"));
    await waitFor(() => expect(refresh).toHaveBeenCalled());
  });

  it("erro da action aparece ao lado da conta", async () => {
    acao.criarFichaDaContaAction.mockResolvedValueOnce({ erro: "Esta conta já tem ficha." });
    render(<FaixasGestao pedidos={[]} semFicha={[{ usuarioId: "u1", nome: "Zé", email: "ze@ij.test" }]} />);
    fireEvent.click(screen.getByRole("button", { name: "Criar ficha" }));
    expect(await screen.findByText("Esta conta já tem ficha.")).toBeTruthy();
    expect(refresh).not.toHaveBeenCalled();
  });
});

describe("contasSemFicha", () => {
  it("lista só contas ativas sem ficha", () => {
    const contas = [
      { id: "a", nome: "Ativa sem ficha", email: "a@ij.test", ativo: true },
      { id: "b", nome: "Desativada sem ficha", email: "b@ij.test", ativo: false },
      { id: "c", nome: "Ativa com ficha", email: "c@ij.test", ativo: true },
    ];
    expect(contasSemFicha(contas, [{ usuarioId: "c" }, { usuarioId: null }])).toEqual([{ usuarioId: "a", nome: "Ativa sem ficha", email: "a@ij.test" }]);
  });
});
