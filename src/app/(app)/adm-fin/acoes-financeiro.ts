"use server";

import { revalidatePath } from "next/cache";
import { exigirUsuario } from "@/lib/auth/atual";
import * as fin from "@/lib/admfin/servico";
import * as mej from "@/lib/admfin/metas-mej";
import { comTratamento, type Inesperado } from "@/lib/erros/registrar";

/**
 * Actions do Financeiro. Sessão → serviço, que valida a entrada (zod) e confere
 * `acessoAdmFin(...).edita`. Erro de regra volta como `{ erro }` com a mensagem pronta.
 */
export type EstadoFin = { ok: true; id?: string } | { erro: string } | Inesperado;

async function rodar(contexto: string, corpo: (ator: fin.Ator) => Promise<fin.Resultado>): Promise<EstadoFin> {
  return comTratamento(contexto, async (): Promise<EstadoFin> => {
    // Quem escreve é decidido pelo organograma (`acessoAdmFin().edita`, no serviço), não pelo papel:
    // Adm Fin costuma ser VISUALIZADOR no CRM (como nos contratos).
    const u = await exigirUsuario();
    const r = await corpo({ id: u.id, papel: u.papel });
    if (!r.ok) return { erro: r.erro };
    revalidatePath("/adm-fin", "layout");
    revalidatePath("/projetos", "layout");
    revalidatePath("/metas-mej");
    return r;
  });
}

export const criarLancamentoAction = async (dados: unknown) => rodar("admfin.lancamento.criar", (a) => fin.criarLancamento(a, dados));
export const estornarLancamentoAction = async (id: unknown) => rodar("admfin.lancamento.estornar", (a) => fin.estornarLancamento(a, id));
export const salvarRecorrenciaAction = async (id: string | null, dados: unknown) => rodar("admfin.recorrencia.salvar", (a) => fin.salvarRecorrencia(a, typeof id === "string" ? id : null, dados));
export const alternarRecorrenciaAction = async (id: unknown, ativo: boolean) => rodar("admfin.recorrencia.alternar", (a) => fin.alternarRecorrencia(a, id, ativo === true));
export const criarParcelaAction = async (projetoId: unknown, dados: unknown) => rodar("admfin.parcela.criar", (a) => fin.criarParcela(a, projetoId, dados));
export const editarParcelaAction = async (id: unknown, dados: unknown) => rodar("admfin.parcela.editar", (a) => fin.editarParcela(a, id, dados));
export const excluirParcelaAction = async (id: unknown) => rodar("admfin.parcela.excluir", (a) => fin.excluirParcela(a, id));
export const marcarParcelaPagaAction = async (id: unknown, pagoEm: unknown) => rodar("admfin.parcela.pagar", (a) => fin.marcarParcelaPaga(a, id, pagoEm));
export const desmarcarParcelaAction = async (id: unknown) => rodar("admfin.parcela.desmarcar", (a) => fin.desmarcarParcela(a, id));
export const salvarConfigAction = async (dados: unknown) => rodar("admfin.config.salvar", (a) => fin.salvarConfig(a, dados));

// Metas do MEJ
export const salvarMetaMejAction = async (id: string | null, dados: unknown) => rodar("admfin.mej.salvar", (a) => mej.salvarMetaMej(a, typeof id === "string" ? id : null, dados));
export const excluirMetaMejAction = async (id: unknown) => rodar("admfin.mej.excluir", (a) => mej.excluirMetaMej(a, id));
export const criarMetasPadraoAction = async (ano: unknown) => rodar("admfin.mej.padrao", (a) => mej.criarMetasPadrao(a, ano));
