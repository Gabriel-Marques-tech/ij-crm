import type { listarUsuarios } from "./usuarios";

export type ContaGestao = Awaited<ReturnType<typeof listarUsuarios>>[number];

export type EtiquetaConta = "ativa" | "desativada" | "admin" | "pendente" | "google" | "senha_pedida" | "senha_link";
export type FiltroConta = "admin" | "pendente" | "sem" | "desativada" | "senha";

export const FILTROS_CONTA: readonly FiltroConta[] = ["admin", "pendente", "sem", "desativada", "senha"];

export const ROTULO_ETIQUETA: Record<EtiquetaConta, string> = {
  ativa: "conta ativa",
  desativada: "conta desativada",
  admin: "admin",
  pendente: "convite pendente",
  google: "entra com Google",
  senha_pedida: "pediu nova senha",
  senha_link: "link de senha ativo",
};

export const ROTULO_FILTRO: Record<FiltroConta, string> = {
  admin: "Admins",
  pendente: "Convite pendente",
  sem: "Sem conta",
  desativada: "Desativadas",
  senha: "Pediu nova senha",
};

export function etiquetasDaConta(c: ContaGestao): EtiquetaConta[] {
  const e: EtiquetaConta[] = [c.ativo ? "ativa" : "desativada"];
  if (c.convitePendente) e.push("pendente");
  if (c.entraComGoogle) e.push("google");
  if (c.papel === "ADMIN") e.push("admin");
  if (c.redefinicaoPedidaEm !== null) e.push("senha_pedida");
  else if (c.redefinicaoLinkAtivo) e.push("senha_link");
  return e;
}

/** Marca do organograma: null quando a conta é só "ativa". */
export function atencaoDaConta(c: ContaGestao | null): "admin" | "sem" | "pendente" | "desativada" | null {
  if (!c) return "sem";
  if (!c.ativo) return "desativada";
  if (c.convitePendente) return "pendente";
  if (c.papel === "ADMIN") return "admin";
  return null;
}

export function casaFiltro(c: ContaGestao | null, f: FiltroConta): boolean {
  switch (f) {
    case "sem":
      return c === null;
    case "admin":
      return c?.papel === "ADMIN";
    case "pendente":
      return c?.convitePendente === true;
    case "desativada":
      return c !== null && !c.ativo;
    case "senha":
      return c !== null && c.redefinicaoPedidaEm !== null;
  }
}

export function lerFiltroConta(v: string | undefined): FiltroConta | null {
  return FILTROS_CONTA.find((f) => f === v) ?? null;
}
