import type { Papel } from "@prisma/client";
import { db } from "@/lib/db";
import { descendentes } from "@/lib/gg/modelo";
import { carregarBase, postosDe, type BaseOrg } from "@/lib/gg/organizacao";

/**
 * Quem entra no Adm Fin. Vale pelo organograma, como o G&G (`ehEditorGG`):
 * - **edita** (Financeiro e Contratos): admin, ou conta ligada a membro ativo que ocupa hoje
 *   posição numa área marcada `eh_adm_fin` (ou subárea dela);
 * - **lê**: quem edita, mais quem ocupa posição institucional (Presidência, VP).
 */
export type AcessoAdmFin = { edita: boolean; le: boolean };

export const SEM_ACESSO: AcessoAdmFin = { edita: false, le: false };

export async function acessoAdmFin(u: { id: string; papel: Papel }, baseCarregada?: BaseOrg): Promise<AcessoAdmFin> {
  if (u.papel === "ADMIN") return { edita: true, le: true };
  if (!baseCarregada) {
    const m = await db.membro.findFirst({ where: { usuarioId: u.id, status: { not: "INATIVO" } }, select: { id: true } });
    if (!m) return SEM_ACESSO;
  }
  return acessoNaBase(baseCarregada ?? (await carregarBase()), u.id);
}

export function acessoNaBase(base: BaseOrg, usuarioId: string): AcessoAdmFin {
  const m = base.membros.find((x) => x.usuarioId === usuarioId && x.status !== "INATIVO");
  if (!m) return SEM_ACESSO;
  const admfin = new Set<string>();
  for (const a of base.areas) if (a.ehAdmFin) for (const id of descendentes(base.areas, a.id)) admfin.add(id);
  const postos = postosDe(base, m.id);
  const edita = postos.some((p) => admfin.has(p.areaId));
  const institucional = postos.some((p) => base.areas.find((a) => a.id === p.areaId)?.tipo === "INSTITUCIONAL");
  return { edita, le: edita || institucional };
}
