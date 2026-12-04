import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  redirect: vi.fn((p: string) => {
    throw new Error(`REDIRECT:${p}`);
  }),
}));

describe("/gestao/usuarios", () => {
  it("leva para a lista de Membros", async () => {
    const { default: Page } = await import("./page");
    expect(() => Page()).toThrow("REDIRECT:/membros?visao=lista");
  });
});
