import { z } from "zod";
import { db } from "@/lib/db";
import { acessoAdmFin } from "./acesso";
import { CATEGORIA_RECEITA, type Ator, type Resultado } from "./servico";

/**
 * Metas do MEJ do ano. Cada meta é personalizável (nome, formato, alvo) e tem o valor atual
 * medido pelo CRM (`fonte`) ou digitado à mão (`atualManual`). Quem edita: Adm Fin (`edita`).
 */

export const FORMATOS = { BRL: "R$", NUMERO: "Número", PERCENTUAL: "%" } as const;
export type Formato = keyof typeof FORMATOS;

/** O que o CRM sabe medir sozinho, no ano da meta. */
export const FONTES_MEJ = {
  faturamento_ano: { rotulo: "Faturamento (valor fechado dos ganhos)", formato: "BRL" },
  recebido_ano: { rotulo: "Recebido de projetos (livro caixa)", formato: "BRL" },
  projetos_vendidos_ano: { rotulo: "Projetos vendidos (ganhos)", formato: "NUMERO" },
  projetos_executados_ano: { rotulo: "Projetos executados (chegaram em Finalizado)", formato: "NUMERO" },
  membros_executando: { rotulo: "Membros executando projeto (% dos ativos)", formato: "PERCENTUAL" },
} as const satisfies Record<string, { rotulo: string; formato: Formato }>;
export type FonteMej = keyof typeof FONTES_MEJ;
export const ehFonteMej = (f: string | null | undefined): f is FonteMej => !!f && Object.hasOwn(FONTES_MEJ, f);

/** Ponto de partida de um ano novo: os indicadores clássicos do MEJ, sem alvo (cada EJ define o seu). */
export const METAS_PADRAO: { nome: string; formato: Formato; fonte: FonteMej }[] = [
  { nome: "Faturamento", formato: "BRL", fonte: "faturamento_ano" },
  { nome: "Projetos vendidos", formato: "NUMERO", fonte: "projetos_vendidos_ano" },
  { nome: "Projetos executados", formato: "NUMERO", fonte: "projetos_executados_ano" },
  { nome: "Membros executando", formato: "PERCENTUAL", fonte: "membros_executando" },
];

/** Início do ano no fuso de São Paulo (UTC−3, sem horário de verão). */
const inicioDoAno = (ano: number) => new Date(`${ano}-01-01T03:00:00Z`);

export async function medirFonteMej(f: FonteMej, ano: number, agora = new Date()): Promise<number> {
  const de = inicioDoAno(ano);
  const ate = inicioDoAno(ano + 1);
  if (f === "faturamento_ano") {
    const s = await db.projeto.aggregate({ where: { deletadoEm: null, dataGanho: { gte: de, lt: ate } }, _sum: { valorFechado: true } });
    return Number(s._sum.valorFechado ?? 0);
  }
  if (f === "recebido_ano") {
    // Estornos de receita são lançamentos negativos da mesma categoria: entram e se anulam.
    const s = await db.lancamento.aggregate({ where: { status: "REALIZADO", categoria: CATEGORIA_RECEITA, data: { gte: de, lt: ate } }, _sum: { valor: true } });
    return Number(s._sum.valor ?? 0);
  }
  if (f === "projetos_vendidos_ano") return db.projeto.count({ where: { deletadoEm: null, dataGanho: { gte: de, lt: ate } } });
  if (f === "projetos_executados_ano") {
    // Conta cada projeto uma vez, no ano em que chegou em Finalizado pela 1ª vez, e só se ainda está lá.
    const t = await db.transicaoFase.findMany({
      where: { em: { lt: ate }, paraFase: { marco: "FINALIZADO" }, projeto: { deletadoEm: null, fase: { marco: "FINALIZADO" } } },
      orderBy: { em: "asc" },
      distinct: ["projetoId"],
      select: { em: true },
    });
    return t.filter((x) => x.em >= de).length;
  }
  // membros_executando: foto em `agora` (ou no fim do ano, se já passou); membro ATIVO com conta numa equipe vigente.
  const em = new Date(Math.min(agora.getTime(), ate.getTime() - 1));
  if (em < de) return 0;
  agora = em;
  const ativos = await db.membro.findMany({ where: { status: "ATIVO", usuarioId: { not: null }, usuario: { ativo: true } }, select: { usuarioId: true } });
  if (ativos.length === 0) return 0;
  const contas = ativos.map((m) => m.usuarioId!);
  const executando = await db.projetoMembro.findMany({
    where: { usuarioId: { in: contas }, inicio: { lte: agora }, OR: [{ fim: null }, { fim: { gte: agora } }], projeto: { deletadoEm: null } },
    distinct: ["usuarioId"],
    select: { usuarioId: true },
  });
  return Math.round((executando.length / ativos.length) * 1000) / 10;
}

/**
 * Onde deveria estar hoje: fração do ano já passada (metas acumuladas). Meta em % é um estado,
 * não acumula: o esperado é o próprio alvo.
 */
export function esperadoHoje(alvo: number, formato: Formato, ano: number, agora = new Date()): number {
  if (formato === "PERCENTUAL") return alvo;
  const de = inicioDoAno(ano).getTime();
  const ate = inicioDoAno(ano + 1).getTime();
  const fracao = Math.min(1, Math.max(0, (agora.getTime() - de) / (ate - de)));
  return alvo * fracao;
}

export type SituacaoMeta = "sem_alvo" | "batida" | "no_ritmo" | "atras";

/** Tolerância de 5% abaixo do esperado ainda é "no ritmo". */
export function situacao(atual: number, alvo: number | null, formato: Formato, ano: number, agora = new Date()): SituacaoMeta {
  if (alvo === null || alvo <= 0) return "sem_alvo";
  if (atual >= alvo) return "batida";
  return atual >= esperadoHoje(alvo, formato, ano, agora) * 0.95 ? "no_ritmo" : "atras";
}

export type LinhaMeta = { id: string; nome: string; formato: Formato; alvo: number | null; fonte: FonteMej | null; atualManual: number | null; atual: number; situacao: SituacaoMeta; esperado: number | null };

export async function carregarMetasMej(ano: number, agora = new Date()): Promise<LinhaMeta[]> {
  const metas = await db.metaMej.findMany({ where: { ano }, orderBy: [{ ordem: "asc" }, { criadoEm: "asc" }] });
  const cache = new Map<FonteMej, number>();
  const linhas: LinhaMeta[] = [];
  for (const m of metas) {
    const formato = (m.formato in FORMATOS ? m.formato : "NUMERO") as Formato;
    const fonte = ehFonteMej(m.fonte) ? m.fonte : null;
    let atual = m.atualManual === null ? 0 : Number(m.atualManual);
    if (fonte) {
      if (!cache.has(fonte)) cache.set(fonte, await medirFonteMej(fonte, ano, agora));
      atual = cache.get(fonte)!;
    }
    const alvo = m.alvo === null ? null : Number(m.alvo);
    linhas.push({ id: m.id, nome: m.nome, formato, alvo, fonte, atualManual: m.atualManual === null ? null : Number(m.atualManual), atual, situacao: situacao(atual, alvo, formato, ano, agora), esperado: alvo === null ? null : esperadoHoje(alvo, formato, ano, agora) });
  }
  return linhas;
}

// ---------------------------------------------------------------- escrita

const numero = z.number().finite().min(0).max(999_999_999_999.99).nullable();
const metaSchema = z.object({
  ano: z.number().int().min(2000).max(2100),
  nome: z.string().trim().min(1, "Dê um nome à meta.").max(80),
  formato: z.enum(["BRL", "NUMERO", "PERCENTUAL"]),
  alvo: numero,
  fonte: z.string().nullable().refine((f) => f === null || ehFonteMej(f), "Fonte desconhecida."),
  atualManual: numero,
});

async function exigirEdicao(ator: Ator): Promise<string | null> {
  return (await acessoAdmFin(ator)).edita ? null : "Só o Adm Fin edita as metas do MEJ.";
}

export async function salvarMetaMej(ator: Ator, id: string | null, bruto: unknown): Promise<Resultado> {
  const negado = await exigirEdicao(ator);
  if (negado) return { ok: false, erro: negado };
  const p = metaSchema.safeParse(bruto);
  if (!p.success) return { ok: false, erro: p.error.issues[0]?.message ?? "Dados inválidos." };
  const { ano, ...d } = p.data;
  // Medida pelo CRM: o valor manual não vale; não guardar para não confundir depois.
  // e o formato é o da fonte (o editor já faz isso; aqui vale para qualquer chamada).
  const dados = { ...d, formato: d.fonte ? FONTES_MEJ[d.fonte as FonteMej].formato : d.formato, atualManual: d.fonte ? null : d.atualManual };
  if (id) {
    const r = await db.metaMej.updateMany({ where: { id, ano }, data: dados });
    return r.count ? { ok: true, id } : { ok: false, erro: "Meta não encontrada." };
  }
  const ordem = (await db.metaMej.aggregate({ where: { ano }, _max: { ordem: true } }))._max.ordem ?? -1;
  const nova = await db.metaMej.create({ data: { ano, ...dados, ordem: ordem + 1 } });
  return { ok: true, id: nova.id };
}

export async function excluirMetaMej(ator: Ator, id: unknown): Promise<Resultado> {
  const negado = await exigirEdicao(ator);
  if (negado) return { ok: false, erro: negado };
  if (typeof id !== "string") return { ok: false, erro: "Meta não encontrada." };
  const r = await db.metaMej.deleteMany({ where: { id } });
  return r.count ? { ok: true } : { ok: false, erro: "Meta não encontrada." };
}

/** Começa o ano com as metas padrão (só se o ano ainda não tem nenhuma). */
export async function criarMetasPadrao(ator: Ator, ano: unknown): Promise<Resultado> {
  const negado = await exigirEdicao(ator);
  if (negado) return { ok: false, erro: negado };
  const a = z.number().int().min(2000).max(2100).safeParse(ano);
  if (!a.success) return { ok: false, erro: "Ano inválido." };
  return db.$transaction(async (tx) => {
    if (await tx.metaMej.count({ where: { ano: a.data } })) return { ok: true as const };
    await tx.metaMej.createMany({ data: METAS_PADRAO.map((m, i) => ({ ano: a.data, ...m, ordem: i })) });
    return { ok: true as const };
  }, { isolationLevel: "Serializable" }); // dois cliques ao mesmo tempo não duplicam as metas
}
