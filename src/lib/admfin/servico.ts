/**
 * Financeiro do Adm Fin: leituras e escritas no banco. Toda escrita valida a entrada (zod) e
 * confere `acessoAdmFin(ator).edita` aqui dentro, então nenhuma action passa sem a checagem.
 * Lançamento nunca se apaga: o estorno é outro lançamento (`estornoDeId`). Recorrência se
 * desativa. Parcela só muda enquanto não paga; "marcar paga" grava `pagoEm` e o lançamento
 * REALIZADO ligado por `parcelaId`, e "desmarcar" é o estorno dele.
 */
import type { MetodoPagamento, Papel, Prisma } from "@prisma/client";
import { z } from "zod";
import { diaDoPrazo, instanteDoPrazo } from "@/lib/calendario/semana";
import { db } from "@/lib/db";
import { diaEmFuso } from "@/lib/projetos/aging";
import { PIPELINE_VENDAS } from "@/lib/projetos/terminal-regras";
import { acessoAdmFin } from "./acesso";

export { lerValor };
import { deCentavos, lerValor, mesDe, paraCentavos, type Centavos, type LancamentoCalc, type ParcelaCalc, type RecorrenciaCalc } from "./financeiro";

export type Ator = { id: string; papel: Papel };
export type Resultado = { ok: true; id?: string } | { ok: false; erro: string };

export const CATEGORIA_RECEITA = "Receita de projeto";
export const CATEGORIAS_PADRAO = [CATEGORIA_RECEITA, "Ferramentas", "Contabilidade", "Eventos", "Federação", "Brindes", "Taxas bancárias", "Impostos", "Outros"];
export const METODOS: MetodoPagamento[] = ["PIX", "BOLETO", "TRANSFERENCIA", "CARTAO", "DEBITO", "DINHEIRO"];
export const ROTULO_METODO: Record<MetodoPagamento, string> = { PIX: "Pix", BOLETO: "Boleto", TRANSFERENCIA: "Transferência", CARTAO: "Cartão", DEBITO: "Débito", DINHEIRO: "Dinheiro" };

const hoje = () => diaEmFuso(new Date());
const falha = (erro: string): Resultado => ({ ok: false, erro });
const SEM_PERMISSAO = falha("Só quem é do Adm Fin edita o financeiro.");

async function podeEditar(ator: Ator) {
  return (await acessoAdmFin(ator)).edita;
}

// ---------------------------------------------------------------- validação

const dia = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((d) => !Number.isNaN(Date.parse(`${d}T00:00:00Z`)) && d >= "2000-01-01" && d <= "2100-12-31", "data inválida");
const id = z.string().min(1).max(64);
/** Centavos (inteiro) com limite do Decimal(14,2). */
const centavos = z.number().int().refine((n) => Math.abs(n) < 1e14, "valor alto demais");
const metodo = z.enum(METODOS as [MetodoPagamento, ...MetodoPagamento[]]);
const texto = (max: number) => z.string().trim().min(1).max(max);

const lancamentoSchema = z.object({ data: dia, descricao: texto(200), valor: centavos.refine((n) => n !== 0, "valor zero"), categoria: texto(60), metodo, projetoId: id.nullable(), recorrenciaId: id.nullable().optional(), observacao: z.string().trim().max(500).nullable() });
const recorrenciaSchema = z
  .object({ nome: texto(120), valor: centavos.refine((n) => n > 0, "valor positivo"), frequencia: z.enum(["MENSAL", "TRIMESTRAL", "ANUAL"]), dia: z.number().int().min(1).max(31), mes: z.number().int().min(1).max(12).nullable(), metodo, categoria: texto(60), responsavelId: id.nullable(), inicio: dia, fim: dia.nullable() })
  .refine((r) => r.frequencia === "MENSAL" || r.mes !== null, "informe o mês")
  .refine((r) => !r.fim || r.fim >= r.inicio, "fim antes do início");
const parcelaSchema = z.object({ valor: centavos.refine((n) => n > 0, "valor positivo"), vencimento: dia.nullable(), marco: z.string().trim().max(60).nullable(), metodo }).refine((p) => p.vencimento || p.marco, "informe o vencimento ou o marco");
const configSchema = z.object({
  saldoInicial: centavos,
  saldoInicialEm: dia,
  impostoPct: z.number().min(0).max(100),
  taxaBoleto: centavos.refine((n) => n >= 0),
  taxaCartaoPct: z.number().min(0).max(100),
  chancePorFase: z.record(z.string().max(64), z.number().int().min(0).max(100)),
});

function validar<T>(s: z.ZodType<T>, v: unknown): { ok: true; d: T } | { ok: false; erro: string } {
  const r = s.safeParse(v);
  return r.success ? { ok: true, d: r.data } : { ok: false, erro: `Dados inválidos: ${r.error.issues[0]?.message ?? "confira os campos"}.` };
}

// ---------------------------------------------------------------- leituras

export type ConfigFin = { saldoInicial: Centavos; saldoInicialEm: string; impostoPct: number; taxaBoleto: Centavos; taxaCartaoPct: number; chancePorFase: Record<string, number> };

export async function carregarConfig(): Promise<ConfigFin> {
  const c = await db.configFinanceira.findUnique({ where: { id: "unica" } });
  const chance = c?.chancePorFase && typeof c.chancePorFase === "object" && !Array.isArray(c.chancePorFase) ? (c.chancePorFase as Record<string, unknown>) : {};
  return {
    saldoInicial: c ? paraCentavos(c.saldoInicial) : 0,
    saldoInicialEm: c ? diaDoPrazo(c.saldoInicialEm) : "2000-01-01",
    impostoPct: c ? Number(c.impostoPct) : 0,
    taxaBoleto: c ? paraCentavos(c.taxaBoleto) : 0,
    taxaCartaoPct: c ? Number(c.taxaCartaoPct) : 0,
    chancePorFase: Object.fromEntries(Object.entries(chance).filter(([, v]) => typeof v === "number")) as Record<string, number>,
  };
}

export type LancamentoLinha = LancamentoCalc & {
  id: string;
  descricao: string;
  metodo: MetodoPagamento;
  projeto: { id: string; titulo: string } | null;
  parcelaId: string | null;
  estornoDeId: string | null;
  /** Já tem estorno (não pode estornar de novo). */
  estornado: boolean;
  observacao: string | null;
};

export type RecorrenciaLinha = RecorrenciaCalc & { responsavel: { id: string; nome: string } | null };

export type BaseFinanceira = {
  config: ConfigFin;
  lancamentos: LancamentoLinha[];
  parcelas: ParcelaCalc[];
  recorrencias: RecorrenciaLinha[];
  /** "recorrenciaId|YYYY-MM" com lançamento feito: a ocorrência do mês não é mais prevista. */
  jaLancadas: Set<string>;
  hoje: string;
};

const selParcela = { id: true, projetoId: true, numero: true, valor: true, vencimento: true, marco: true, metodo: true, pagoEm: true, projeto: { select: { titulo: true, _count: { select: { parcelas: true } } } } } satisfies Prisma.ParcelaSelect;
type ParcelaDb = Prisma.ParcelaGetPayload<{ select: typeof selParcela }>;
const parcelaCalc = (p: ParcelaDb): ParcelaCalc => ({
  id: p.id,
  projetoId: p.projetoId,
  projeto: p.projeto.titulo,
  numero: p.numero,
  de: p.projeto._count.parcelas,
  valor: paraCentavos(p.valor),
  vencimento: p.vencimento ? diaDoPrazo(p.vencimento) : null,
  marco: p.marco,
  metodo: p.metodo,
  pagoEm: p.pagoEm ? diaDoPrazo(p.pagoEm) : null,
});

/**
 * Tudo que o financeiro calcula, de uma vez.
 * ponytail: carrega o livro inteiro (uma EJ tem centenas de lançamentos por ano); filtrar por data aqui quando passar de milhares.
 */
export async function carregarBase(): Promise<BaseFinanceira> {
  const [config, lancs, parcelas, recs] = await Promise.all([
    carregarConfig(),
    db.lancamento.findMany({
      orderBy: [{ data: "asc" }, { criadoEm: "asc" }],
      select: { id: true, data: true, descricao: true, valor: true, categoria: true, metodo: true, status: true, parcelaId: true, recorrenciaId: true, estornoDeId: true, observacao: true, projeto: { select: { id: true, titulo: true } }, estorno: { select: { id: true } } },
    }),
    db.parcela.findMany({ where: { projeto: { deletadoEm: null } }, orderBy: [{ projetoId: "asc" }, { numero: "asc" }], select: selParcela }),
    db.recorrencia.findMany({ orderBy: [{ ativo: "desc" }, { nome: "asc" }], include: { responsavel: { select: { id: true, nome: true } } } }),
  ]);
  const jaLancadas = new Set<string>();
  for (const l of lancs) if (l.recorrenciaId && !l.estornoDeId && !l.estorno) jaLancadas.add(`${l.recorrenciaId}|${mesDe(diaDoPrazo(l.data))}`);
  return {
    config,
    hoje: hoje(),
    jaLancadas,
    lancamentos: lancs.map((l) => ({
      id: l.id,
      dia: diaDoPrazo(l.data),
      valor: paraCentavos(l.valor),
      categoria: l.categoria,
      realizado: l.status === "REALIZADO",
      estorno: l.estornoDeId !== null,
      projetoId: l.projeto?.id ?? null,
      descricao: l.descricao,
      metodo: l.metodo,
      projeto: l.projeto,
      parcelaId: l.parcelaId,
      estornoDeId: l.estornoDeId,
      estornado: l.estorno !== null,
      observacao: l.observacao,
    })),
    parcelas: parcelas.map(parcelaCalc),
    recorrencias: recs.map((r) => ({
      id: r.id,
      nome: r.nome,
      valor: paraCentavos(r.valor),
      frequencia: r.frequencia,
      dia: r.dia,
      mes: r.mes,
      inicio: diaDoPrazo(r.inicio),
      fim: r.fim ? diaDoPrazo(r.fim) : null,
      ativo: r.ativo,
      categoria: r.categoria,
      metodo: r.metodo,
      responsavel: r.responsavel,
    })),
  };
}

/** Projetos que podem receber lançamento ou parcela (não apagados), com Valor fechado. */
export async function projetosFinanceiro(): Promise<{ id: string; titulo: string; valorFechado: Centavos | null; fase: string; pipeline: string }[]> {
  const ps = await db.projeto.findMany({
    where: { deletadoEm: null, absorvidoPorId: null, OR: [{ valorFechado: { not: null } }, { parcelas: { some: {} } }, { fase: { isTerminal: false } }] },
    orderBy: { titulo: "asc" },
    select: { id: true, titulo: true, valorFechado: true, fase: { select: { nome: true } }, pipeline: { select: { chave: true } } },
  });
  return ps.map((p) => ({ id: p.id, titulo: p.titulo, valorFechado: p.valorFechado === null ? null : paraCentavos(p.valorFechado), fase: p.fase.nome, pipeline: p.pipeline.chave }));
}

export type LeadAberto = { id: string; titulo: string; faseChave: string; faseNome: string; faseOrdem: number; orcamento: Centavos };

/** Leads abertos do simulador: cards de Vendas fora das fases terminais, com Orçamento previsto. */
export async function leadsAbertos(): Promise<LeadAberto[]> {
  const ps = await db.projeto.findMany({
    where: { deletadoEm: null, absorvidoPorId: null, pipeline: { chave: PIPELINE_VENDAS }, fase: { isTerminal: false }, orcamentoPrevisto: { not: null } },
    orderBy: [{ fase: { ordem: "desc" } }, { titulo: "asc" }],
    select: { id: true, titulo: true, orcamentoPrevisto: true, fase: { select: { chave: true, nome: true, ordem: true } } },
  });
  return ps.map((p) => ({ id: p.id, titulo: p.titulo, faseChave: p.fase.chave, faseNome: p.fase.nome, faseOrdem: p.fase.ordem, orcamento: paraCentavos(p.orcamentoPrevisto!) }));
}

/** Fases abertas de Vendas (para a chance por fase nas Configurações). */
export function fasesDeVendas() {
  return db.fase.findMany({ where: { pipeline: { chave: PIPELINE_VENDAS }, isTerminal: false, arquivadaEm: null }, orderBy: { ordem: "asc" }, select: { chave: true, nome: true } });
}

export async function financeiroDoProjeto(projetoId: string): Promise<{ valorFechado: Centavos | null; parcelas: ParcelaCalc[]; lancamentoPorParcela: Record<string, string> } | null> {
  const p = await db.projeto.findFirst({ where: { id: projetoId, deletadoEm: null }, select: { valorFechado: true, parcelas: { orderBy: { numero: "asc" }, select: { ...selParcela, lancamento: { select: { id: true } } } } } });
  if (!p) return null;
  return {
    valorFechado: p.valorFechado === null ? null : paraCentavos(p.valorFechado),
    parcelas: p.parcelas.map(parcelaCalc),
    lancamentoPorParcela: Object.fromEntries(p.parcelas.filter((x) => x.lancamento).map((x) => [x.id, x.lancamento!.id])),
  };
}

export function usuariosAtivos() {
  return db.usuario.findMany({ where: { ativo: true }, orderBy: { nome: "asc" }, select: { id: true, nome: true } });
}

// ---------------------------------------------------------------- escritas

export async function criarLancamento(ator: Ator, dados: unknown): Promise<Resultado> {
  if (!(await podeEditar(ator))) return SEM_PERMISSAO;
  const v = validar(lancamentoSchema, dados);
  if (!v.ok) return falha(v.erro);
  const d = v.d;
  if (d.projetoId && !(await db.projeto.findFirst({ where: { id: d.projetoId, deletadoEm: null }, select: { id: true } }))) return falha("Projeto não encontrado.");
  if (d.recorrenciaId && !(await db.recorrencia.findUnique({ where: { id: d.recorrenciaId }, select: { id: true } }))) return falha("Recorrência não encontrada.");
  const l = await db.lancamento.create({
    data: { data: instanteDoPrazo(d.data), descricao: d.descricao, valor: deCentavos(d.valor), categoria: d.categoria, metodo: d.metodo, status: "REALIZADO", projetoId: d.projetoId, recorrenciaId: d.recorrenciaId ?? null, observacao: d.observacao || null, criadoPorId: ator.id },
    select: { id: true },
  });
  return { ok: true, id: l.id };
}

/** Estorno: lançamento contrário, hoje. Se o original era o pagamento de uma parcela, a parcela volta a "não paga". */
export async function estornarLancamento(ator: Ator, lancamentoId: unknown): Promise<Resultado> {
  if (!(await podeEditar(ator))) return SEM_PERMISSAO;
  const lid = id.safeParse(lancamentoId);
  if (!lid.success) return falha("Dados inválidos.");
  return db.$transaction(async (tx) => {
    const o = await tx.lancamento.findUnique({ where: { id: lid.data }, include: { estorno: { select: { id: true } } } });
    if (!o) return falha("Lançamento não encontrado.");
    if (o.estornoDeId) return falha("Estorno não se estorna: registre um lançamento novo.");
    if (o.estorno) return falha("Este lançamento já foi estornado.");
    const e = await tx.lancamento.create({
      data: { data: instanteDoPrazo(hoje()), descricao: `Estorno · ${o.descricao}`.slice(0, 200), valor: o.valor.negated(), categoria: o.categoria, metodo: o.metodo, status: o.status, projetoId: o.projetoId, recorrenciaId: o.recorrenciaId, estornoDeId: o.id, criadoPorId: ator.id },
      select: { id: true },
    });
    if (o.parcelaId) {
      // Solta o vínculo (parcela_id é único) para a parcela poder ser paga de novo.
      await tx.lancamento.update({ where: { id: o.id }, data: { parcelaId: null } });
      await tx.parcela.update({ where: { id: o.parcelaId }, data: { pagoEm: null } });
    }
    return { ok: true, id: e.id } as const;
  });
}

export async function salvarRecorrencia(ator: Ator, recorrenciaId: string | null, dados: unknown): Promise<Resultado> {
  if (!(await podeEditar(ator))) return SEM_PERMISSAO;
  const v = validar(recorrenciaSchema, dados);
  if (!v.ok) return falha(v.erro);
  const d = v.d;
  const data = { nome: d.nome, valor: deCentavos(d.valor), frequencia: d.frequencia, dia: d.dia, mes: d.frequencia === "MENSAL" ? null : d.mes, metodo: d.metodo, categoria: d.categoria, responsavelId: d.responsavelId, inicio: instanteDoPrazo(d.inicio), fim: d.fim ? instanteDoPrazo(d.fim) : null };
  if (recorrenciaId === null) return { ok: true, id: (await db.recorrencia.create({ data, select: { id: true } })).id };
  if (!id.safeParse(recorrenciaId).success) return falha("Dados inválidos.");
  const r = await db.recorrencia.updateMany({ where: { id: recorrenciaId }, data });
  return r.count ? { ok: true, id: recorrenciaId } : falha("Recorrência não encontrada.");
}

/** Desativar (nunca apagar): some dos previstos e dos lembretes; os lançamentos ficam. */
export async function alternarRecorrencia(ator: Ator, recorrenciaId: unknown, ativo: boolean): Promise<Resultado> {
  if (!(await podeEditar(ator))) return SEM_PERMISSAO;
  const rid = id.safeParse(recorrenciaId);
  if (!rid.success) return falha("Dados inválidos.");
  const r = await db.recorrencia.updateMany({ where: { id: rid.data }, data: { ativo: Boolean(ativo) } });
  return r.count ? { ok: true } : falha("Recorrência não encontrada.");
}

export async function criarParcela(ator: Ator, projetoId: unknown, dados: unknown): Promise<Resultado> {
  if (!(await podeEditar(ator))) return SEM_PERMISSAO;
  const pid = id.safeParse(projetoId);
  const v = validar(parcelaSchema, dados);
  if (!pid.success || !v.ok) return falha(v.ok ? "Dados inválidos." : v.erro);
  const d = v.d;
  return db.$transaction(async (tx) => {
    const p = await tx.projeto.findFirst({ where: { id: pid.data, deletadoEm: null }, select: { id: true } });
    if (!p) return falha("Projeto não encontrado.");
    const ult = await tx.parcela.aggregate({ where: { projetoId: p.id }, _max: { numero: true } });
    const nova = await tx.parcela.create({ data: { projetoId: p.id, numero: (ult._max.numero ?? 0) + 1, valor: deCentavos(d.valor), vencimento: d.vencimento ? instanteDoPrazo(d.vencimento) : null, marco: d.marco || null, metodo: d.metodo }, select: { id: true } });
    return { ok: true, id: nova.id } as const;
  });
}

export async function editarParcela(ator: Ator, parcelaId: unknown, dados: unknown): Promise<Resultado> {
  if (!(await podeEditar(ator))) return SEM_PERMISSAO;
  const pid = id.safeParse(parcelaId);
  const v = validar(parcelaSchema, dados);
  if (!pid.success || !v.ok) return falha(v.ok ? "Dados inválidos." : v.erro);
  const d = v.d;
  const r = await db.parcela.updateMany({ where: { id: pid.data, pagoEm: null }, data: { valor: deCentavos(d.valor), vencimento: d.vencimento ? instanteDoPrazo(d.vencimento) : null, marco: d.marco || null, metodo: d.metodo } });
  return r.count ? { ok: true } : falha("Parcela paga não se edita: desmarque o pagamento antes.");
}

/** Apaga parcela não paga e renumera as seguintes (1/3, 2/3… continuam contínuas). */
export async function excluirParcela(ator: Ator, parcelaId: unknown): Promise<Resultado> {
  if (!(await podeEditar(ator))) return SEM_PERMISSAO;
  const pid = id.safeParse(parcelaId);
  if (!pid.success) return falha("Dados inválidos.");
  return db.$transaction(async (tx) => {
    const p = await tx.parcela.findUnique({ where: { id: pid.data }, select: { projetoId: true, numero: true, pagoEm: true } });
    if (!p) return falha("Parcela não encontrada.");
    if (p.pagoEm) return falha("Parcela paga não se apaga: desmarque o pagamento antes.");
    await tx.parcela.delete({ where: { id: pid.data } });
    const seguintes = await tx.parcela.findMany({ where: { projetoId: p.projetoId, numero: { gt: p.numero } }, orderBy: { numero: "asc" }, select: { id: true, numero: true } });
    for (const s of seguintes) await tx.parcela.update({ where: { id: s.id }, data: { numero: s.numero - 1 } });
    return { ok: true } as const;
  });
}

/** Pagou: grava `pagoEm` e o lançamento REALIZADO da parcela, na mesma transação. */
export async function marcarParcelaPaga(ator: Ator, parcelaId: unknown, pagoEm: unknown): Promise<Resultado> {
  if (!(await podeEditar(ator))) return SEM_PERMISSAO;
  const pid = id.safeParse(parcelaId);
  const d = dia.safeParse(pagoEm);
  if (!pid.success || !d.success) return falha("Dados inválidos.");
  if (d.data > hoje()) return falha("Pagamento no futuro: marque quando o dinheiro cair.");
  return db.$transaction(async (tx) => {
    const marcou = await tx.parcela.updateMany({ where: { id: pid.data, pagoEm: null }, data: { pagoEm: instanteDoPrazo(d.data) } });
    if (!marcou.count) return falha("Parcela não encontrada ou já paga.");
    const p = await tx.parcela.findUniqueOrThrow({ where: { id: pid.data }, select: { numero: true, valor: true, metodo: true, projetoId: true, projeto: { select: { _count: { select: { parcelas: true } } } } } });
    const l = await tx.lancamento.create({
      data: { data: instanteDoPrazo(d.data), descricao: `Parcela ${p.numero}/${p.projeto._count.parcelas}`, valor: p.valor, categoria: CATEGORIA_RECEITA, metodo: p.metodo, status: "REALIZADO", projetoId: p.projetoId, parcelaId: pid.data, criadoPorId: ator.id },
      select: { id: true },
    });
    return { ok: true, id: l.id } as const;
  });
}

/** Desmarcar = estornar o lançamento do pagamento. */
export async function desmarcarParcela(ator: Ator, parcelaId: unknown): Promise<Resultado> {
  if (!(await podeEditar(ator))) return SEM_PERMISSAO;
  const pid = id.safeParse(parcelaId);
  if (!pid.success) return falha("Dados inválidos.");
  const l = await db.lancamento.findUnique({ where: { parcelaId: pid.data }, select: { id: true } });
  if (!l) return falha("Esta parcela não está paga.");
  return estornarLancamento(ator, l.id);
}

export async function salvarConfig(ator: Ator, dados: unknown): Promise<Resultado> {
  if (!(await podeEditar(ator))) return SEM_PERMISSAO;
  const v = validar(configSchema, dados);
  if (!v.ok) return falha(v.erro);
  const d = v.d;
  const data = { saldoInicial: deCentavos(d.saldoInicial), saldoInicialEm: instanteDoPrazo(d.saldoInicialEm), impostoPct: d.impostoPct.toFixed(2), taxaBoleto: deCentavos(d.taxaBoleto), taxaCartaoPct: d.taxaCartaoPct.toFixed(2), chancePorFase: d.chancePorFase };
  await db.configFinanceira.upsert({ where: { id: "unica" }, create: { id: "unica", ...data }, update: data });
  return { ok: true };
}
