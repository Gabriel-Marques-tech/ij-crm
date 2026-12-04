/**
 * Lembretes do Financeiro (cron a cada 10 min, `cron/manutencao.ts`). Tipo de aviso FINANCEIRO:
 * sino + WhatsApp privado (`avisos/regras.ts`).
 *
 * - Parcela não paga: 3 dias antes, no dia, e atrasada (1 dia depois e a cada 3 dias), com multa
 *   de 2% + juros de 1% ao mês ou fração no texto.
 * - Gasto recorrente ativo: 2 dias antes da ocorrência (se ainda não foi lançado no mês).
 * - Para quem está em área Adm Fin do organograma (`acessoNaBase(...).edita`); sem ninguém lá, os admins.
 * - Idempotente: o título traz a parcela/gasto e a situação do dia; aviso FINANCEIRO com o mesmo título,
 *   para a mesma pessoa, criado hoje (SP) não se repete. Só a partir das 8h de São Paulo.
 */
import { emitirAvisos } from "@/lib/avisos/avisos";
import { db } from "@/lib/db";
import { carregarBase as carregarOrg } from "@/lib/gg/organizacao";
import { FUSO_NEGOCIO, diaEmFuso } from "@/lib/projetos/aging";
import { inicioDoDia } from "@/lib/projetos/campos";
import { fmtDinheiro } from "@/lib/ranking/formatar";
import { acessoNaBase } from "./acesso";
import { diasEntreDatas, encargosAtraso, mesDe, ocorrencias, somarDiasData } from "./financeiro";
import { ROTULO_METODO, carregarBase } from "./servico";

export const HORA_LEMBRETE = 8;
const R = (c: number) => fmtDinheiro(c / 100);
const ddmm = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;

type Lembrete = { titulo: string; projetoId: string | null };

/** Quem recebe: membros das áreas Adm Fin; sem nenhum, os admins ativos. */
async function destinatarios(): Promise<string[]> {
  const [org, usuarios] = await Promise.all([carregarOrg(), db.usuario.findMany({ where: { ativo: true }, select: { id: true, papel: true } })]);
  const admfin = usuarios.filter((u) => acessoNaBase(org, u.id).edita).map((u) => u.id);
  return admfin.length ? admfin : usuarios.filter((u) => u.papel === "ADMIN").map((u) => u.id);
}

/** Os lembretes de hoje (puro sobre a base carregada). */
export function lembretesDoDia(base: Awaited<ReturnType<typeof carregarBase>>, hoje: string): Lembrete[] {
  const out: Lembrete[] = [];
  for (const p of base.parcelas) {
    if (p.pagoEm || !p.vencimento) continue;
    const d = diasEntreDatas(hoje, p.vencimento);
    const nome = `${p.projeto} ${p.numero}/${p.de}`;
    const via = `${R(p.valor)} via ${ROTULO_METODO[p.metodo]}`;
    if (d === 3) out.push({ projetoId: p.projetoId, titulo: `Parcela ${nome} vence em 3 dias (${ddmm(p.vencimento)}): ${via}.` });
    else if (d === 0) out.push({ projetoId: p.projetoId, titulo: `Parcela ${nome} vence hoje: ${via}. Marque como paga quando cair.` });
    else if (d < 0 && (-d - 1) % 3 === 0) {
      const e = encargosAtraso(p.valor, -d);
      out.push({ projetoId: p.projetoId, titulo: `Parcela ${nome} atrasada há ${-d} ${d === -1 ? "dia" : "dias"} (venc. ${ddmm(p.vencimento)}): ${R(p.valor)} + multa 2% (${R(e.multa)}) + juros 1% a.m. (${R(e.juros)}) = ${R(e.total)}.` });
    }
  }
  const alvo = somarDiasData(hoje, 2);
  for (const r of base.recorrencias)
    if (ocorrencias(r, alvo, alvo).length && !base.jaLancadas.has(`${r.id}|${mesDe(alvo)}`)) out.push({ projetoId: null, titulo: `${r.nome} vence em 2 dias (${ddmm(alvo)}): ${R(r.valor)} via ${ROTULO_METODO[r.metodo]}.` });
  return out;
}

export async function lembretesFinanceiros(agora = new Date()): Promise<{ lembretes: number; refs: string[] }> {
  const hora = Number(new Intl.DateTimeFormat("en-US", { timeZone: FUSO_NEGOCIO, hour: "2-digit", hourCycle: "h23" }).format(agora));
  if (hora < HORA_LEMBRETE) return { lembretes: 0, refs: [] };
  const hoje = diaEmFuso(agora);
  const todos = lembretesDoDia(await carregarBase(), hoje);
  if (!todos.length) return { lembretes: 0, refs: [] };
  const para = await destinatarios();
  const ja = await db.aviso.findMany({ where: { tipo: "FINANCEIRO", usuarioId: { in: para }, criadoEm: { gte: inicioDoDia(hoje)! } }, select: { usuarioId: true, titulo: true } });
  const dados = new Set(ja.map((a) => `${a.usuarioId}|${a.titulo}`));
  let lembretes = 0;
  const refs: string[] = [];
  for (const l of todos) {
    const novos = para.filter((u) => !dados.has(`${u}|${l.titulo}`)).map((usuarioId) => ({ usuarioId, tipo: "FINANCEIRO" as const, titulo: l.titulo, projetoId: l.projetoId }));
    if (!novos.length) continue;
    // Um lembrete por chamada: `emitirAvisos` junta por pessoa+tipo+projeto, e dois lembretes do mesmo projeto se fundiriam.
    const r = await emitirAvisos(novos);
    if (r.ok) lembretes += novos.length;
    else refs.push(r.ref);
  }
  return { lembretes, refs };
}
