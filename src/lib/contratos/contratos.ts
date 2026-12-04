/**
 * Contratos do Adm Fin: um por card, escrito só por quem `edita` no Adm Fin (`acessoAdmFin`),
 * revisado por Vendas e/ou Projetos quando o Adm Fin pede.
 *
 * Fluxo: RASCUNHO → (pedir revisão: congela a versão `versao` em ContratoVersao + uma
 * ContratoRevisao PENDENTE por lado) EM_REVISAO → (todos APROVADO) PRONTO_PARA_ASSINATURA →
 * ENVIADO → ASSINADO. "Pedir ajuste" (ou "Voltar a rascunho") devolve a RASCUNHO com
 * `versao + 1`: o próximo pedido de revisão congela a versão nova.
 *
 * Revisor: lado Vendas = GP de vendas ou o responsável do card; lado Projetos = PM ou o GP
 * designado do projeto. Avisos (tipo CONTRATO) depois do commit, nunca dentro da transação.
 */
import type { Area, Prisma, StatusProposta } from "@prisma/client";
import { acessoAdmFin } from "@/lib/admfin/acesso";
import { listarAnexos } from "@/lib/anexos/anexos";
import { ROTULO_AREA, ehGpDoLado } from "@/lib/auth/areas";
import { podeEscrever } from "@/lib/auth/papeis";
import type { PessoaComId } from "@/lib/auth/visibilidade";
import { emitirAvisos } from "@/lib/avisos/avisos";
import { db } from "@/lib/db";
import { vigente } from "@/lib/gg/modelo";
import { carregarBase } from "@/lib/gg/organizacao";
import { gerarPdf } from "@/lib/pdf/gerador";
import { TEMPLATE_CONTRATO } from "@/lib/pdf/templates/contrato";
import { anexarPdfDoContrato } from "@/lib/projetos/contrato-anexo";
import { marcarContratoAssinado, MENSAGEM_ERRO_CONTRATO } from "@/lib/projetos/contrato-assinado";
import { levarParaMontandoContrato } from "@/lib/projetos/projetos";
import { lerDinheiro } from "@/lib/projetos/terminal-regras";
import { alemDoContrato, faseMontandoContrato } from "@/lib/projetos/trava-contrato";
import { podeVerPropostaDoProjeto } from "@/lib/propostas/acesso";
import { lerEstruturadoGravado, type Estruturado } from "@/lib/propostas/estruturado";
import { versaoFinalDaProposta } from "@/lib/propostas/propostas";
import { ROTULO_STATUS_PROPOSTA } from "@/lib/propostas/regras";
import { SELECAO_NOME_EXIBIDO } from "@/lib/entidades/vinculo";
import { dadosContratoSchema, lerDados, prontoParaRevisao } from "./estruturado";
import { documentoPdfDoContrato, nomeArquivoContrato } from "./pdf";
import { dadosIniciais } from "./prefill";

type Ator = PessoaComId & { nome?: string };
type R<T = object> = ({ ok: true } & T) | { ok: false; erro: string };

const LADOS: Area[] = ["VENDAS", "PROJETOS"];
const SEM_EDICAO = "Só o Adm Fin escreve o contrato.";

// ---------------------------------------------------------------- acesso

export type AcessoContrato = { le: boolean; edita: boolean; revisa: Record<Area, boolean> };

async function cardDoContrato(projetoId: string) {
  return db.projeto.findFirst({ where: { id: projetoId, deletadoEm: null }, select: { id: true, titulo: true, responsavelId: true, handoff: { select: { gpProjetoId: true } } } });
}

/** Revisor do lado no card: GP de vendas ou responsável; PM ou GP designado do projeto. */
export function revisaLado(u: PessoaComId, lado: Area, card: { responsavelId: string; gpProjetoId: string | null }): boolean {
  if (!podeEscrever(u.papel)) return false;
  return ehGpDoLado(u, lado) || (lado === "VENDAS" ? card.responsavelId === u.id : card.gpProjetoId === u.id);
}

export async function acessoAoContrato(u: PessoaComId, projetoId: string): Promise<AcessoContrato | null> {
  const card = await cardDoContrato(projetoId);
  if (!card) return null;
  const adm = await acessoAdmFin(u);
  const c = { responsavelId: card.responsavelId, gpProjetoId: card.handoff?.gpProjetoId ?? null };
  const revisa = { VENDAS: revisaLado(u, "VENDAS", c), PROJETOS: revisaLado(u, "PROJETOS", c) };
  const le = adm.le || revisa.VENDAS || revisa.PROJETOS || (await podeVerPropostaDoProjeto(u, projetoId));
  return { le, edita: adm.edita, revisa };
}

/** Quem é revisor do lado neste card (para o aviso). */
async function revisoresDoLado(lado: Area, card: { responsavelId: string; gpProjetoId: string | null }): Promise<string[]> {
  const us = await db.usuario.findMany({ where: { ativo: true }, select: { id: true, papel: true, area: true, cargos: true } });
  return us.filter((u) => revisaLado(u, lado, card)).map((u) => u.id);
}

// ---------------------------------------------------------------- organograma

const norm = (t: string) => t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();

/** Nome de quem ocupa hoje a posição (por nome: "Presidência", "Gerência de Contratos"). */
export async function ocupantes(...nomes: string[]): Promise<(string | null)[]> {
  const base = await carregarBase();
  return nomes.map((nome) => {
    const pos = base.posicoes.filter((p) => norm(p.nome) === norm(nome)).map((p) => p.id);
    const o = base.ocupacoes.find((x) => pos.includes(x.posicaoId) && vigente(x, base.hoje));
    return o ? (base.membros.find((m) => m.id === o.membroId)?.nome ?? null) : null;
  });
}

// ---------------------------------------------------------------- leitura

/** A proposta que vale para o contrato: a versão final (enviada ou a última salva); sem versão, o rascunho. */
export async function propostaDoContrato(projetoId: string): Promise<{ numero: number | null; status: StatusProposta; estruturado: Estruturado } | null> {
  const p = await db.proposta.findUnique({ where: { projetoId }, select: { status: true, estruturado: true, versaoEnviada: true, versoes: { orderBy: { numero: "desc" }, select: { numero: true, estruturado: true } } } });
  if (!p) return null;
  const v = p.versoes.find((x) => x.numero === p.versaoEnviada) ?? p.versoes[0];
  return { numero: v?.numero ?? null, status: p.status, estruturado: lerEstruturadoGravado(v ? v.estruturado : p.estruturado) };
}

export async function obterContrato(projetoId: string) {
  return db.contrato.findUnique({
    where: { projetoId },
    include: {
      caneta: { select: { id: true, nome: true } },
      criadoPor: { select: { id: true, nome: true } },
      versoes: { orderBy: { numero: "desc" }, select: { numero: true, nota: true, criadoEm: true, autor: { select: { nome: true } } } },
      revisoes: { orderBy: { pedidoEm: "desc" }, include: { pedidoPor: { select: { nome: true } }, respondidoPor: { select: { nome: true } } } },
    },
  });
}

export type ContratoCompleto = NonNullable<Awaited<ReturnType<typeof obterContrato>>>;

/** Revisões da versão atual (as que contam para o status). */
export const revisoesAtuais = (c: Pick<ContratoCompleto, "versao" | "revisoes">) => c.revisoes.filter((r) => r.versao === c.versao);

// ---------------------------------------------------------------- escrita

export async function criarContrato(projetoId: string, ator: Ator): Promise<R> {
  if (!(await acessoAdmFin(ator)).edita) return { ok: false, erro: SEM_EDICAO };
  const p = await db.projeto.findFirst({
    where: { id: projetoId, deletadoEm: null },
    select: { titulo: true, cidade: true, estado: true, valorFechado: true, empresa: { select: { nome: true, cnpj: true, cidade: true, estado: true } }, contato: { select: { nome: true, cargo: true } }, contrato: { select: { id: true } } },
  });
  if (!p) return { ok: false, erro: "Projeto não encontrado." };
  if (p.contrato) return { ok: true };
  const [presidente, gerenteContratos] = await ocupantes("Presidência", "Gerência de Contratos");
  const proposta = await propostaDoContrato(projetoId);
  const dados = dadosIniciais({ ...p, valorFechado: p.valorFechado?.toFixed(2) ?? null, proposta: proposta?.estruturado ?? null, presidente, gerenteContratos });
  try {
    await db.contrato.create({ data: { projetoId, estruturado: dados, canetaId: ator.id, criadoPorId: ator.id } });
  } catch (e) {
    // Dois cliques: o único por projeto já existe.
    if ((e as { code?: string }).code !== "P2002") throw e;
  }
  // O card acompanha o contrato: em Vendas, vai para Montando contrato. Se a trava (proposta
  // aceita) segurar, o contrato existe do mesmo jeito e o card fica onde está.
  await levarParaMontandoContrato(projetoId, ator);
  return { ok: true };
}

export async function salvarDados(projetoId: string, bruto: unknown, ator: Ator): Promise<R> {
  if (!(await acessoAdmFin(ator)).edita) return { ok: false, erro: SEM_EDICAO };
  const p = dadosContratoSchema.safeParse(bruto);
  if (!p.success) return { ok: false, erro: "Dados do contrato inválidos." };
  const r = await db.contrato.updateMany({ where: { projetoId, status: "RASCUNHO" }, data: { estruturado: p.data, canetaId: ator.id } });
  return r.count ? { ok: true } : { ok: false, erro: "O contrato não está em rascunho: volte a rascunho para editar." };
}

export async function pedirRevisao(projetoId: string, lados: Area[], mensagem: string, ator: Ator): Promise<R> {
  if (!(await acessoAdmFin(ator)).edita) return { ok: false, erro: SEM_EDICAO };
  const pedidos = LADOS.filter((l) => lados.includes(l));
  if (pedidos.length === 0) return { ok: false, erro: "Escolha Vendas, Projetos ou os dois." };
  const card = await cardDoContrato(projetoId);
  const c = await db.contrato.findUnique({ where: { projetoId } });
  if (!card || !c) return { ok: false, erro: "Contrato não encontrado." };
  if (c.status !== "RASCUNHO") return { ok: false, erro: "Só se pede revisão de um rascunho." };
  if (!prontoParaRevisao(lerDados(c.estruturado))) return { ok: false, erro: "Ainda há pendências em “Para ir à assinatura”." };
  const nota = mensagem.trim().slice(0, 1000) || null;
  await db.$transaction(async (tx) => {
    const mudou = await tx.contrato.updateMany({ where: { id: c.id, status: "RASCUNHO", versao: c.versao }, data: { status: "EM_REVISAO", canetaId: null } });
    if (!mudou.count) throw new Error("contrato mudou durante o pedido");
    await tx.contratoVersao.upsert({ where: { contratoId_numero: { contratoId: c.id, numero: c.versao } }, create: { contratoId: c.id, numero: c.versao, estruturado: c.estruturado as Prisma.InputJsonValue, nota, autorId: ator.id }, update: { estruturado: c.estruturado as Prisma.InputJsonValue, nota } });
    await tx.contratoRevisao.createMany({ data: pedidos.map((lado) => ({ contratoId: c.id, versao: c.versao, lado, pedido: nota, pedidoPorId: ator.id })) });
  });
  const cc = { responsavelId: card.responsavelId, gpProjetoId: card.handoff?.gpProjetoId ?? null };
  const ids = (await Promise.all(pedidos.map((l) => revisoresDoLado(l, cc)))).flat().filter((id) => id !== ator.id);
  await emitirAvisos(ids.map((usuarioId) => ({ usuarioId, tipo: "CONTRATO" as const, titulo: `Contrato: revisão pedida em "${card.titulo}" (v${c.versao}).`, projetoId })));
  return { ok: true };
}

export async function responderRevisao(projetoId: string, lado: Area, aprovar: boolean, comentario: string, ator: Ator): Promise<R> {
  const card = await cardDoContrato(projetoId);
  const c = await db.contrato.findUnique({ where: { projetoId } });
  if (!card || !c) return { ok: false, erro: "Contrato não encontrado." };
  if (!revisaLado(ator, lado, { responsavelId: card.responsavelId, gpProjetoId: card.handoff?.gpProjetoId ?? null })) return { ok: false, erro: `Você não revisa pelo lado ${ROTULO_AREA[lado]}.` };
  if (c.status !== "EM_REVISAO") return { ok: false, erro: "O contrato não está em revisão." };
  const texto = comentario.trim().slice(0, 2000);
  if (!aprovar && !texto) return { ok: false, erro: "Diga o que ajustar." };
  const rev = await db.contratoRevisao.findFirst({ where: { contratoId: c.id, versao: c.versao, lado, parecer: "PENDENTE" } });
  if (!rev) return { ok: false, erro: "Não há revisão pendente desse lado." };
  const status = await db.$transaction(async (tx) => {
    // Condicional: se o Adm Fin voltou a rascunho no meio, o parecer da versão antiga não vale mais.
    const marcou = await tx.contratoRevisao.updateMany({ where: { id: rev.id, parecer: "PENDENTE" }, data: { parecer: aprovar ? "APROVADO" : "AJUSTE", comentario: texto || null, respondidoPorId: ator.id, respondidoEm: new Date() } });
    const mesmo = { id: c.id, status: "EM_REVISAO" as const, versao: c.versao };
    if (!marcou.count || !(await tx.contrato.count({ where: mesmo }))) return null;
    if (!aprovar) {
      await tx.contrato.updateMany({ where: mesmo, data: { status: "RASCUNHO", versao: c.versao + 1, canetaId: rev.pedidoPorId } });
      return "RASCUNHO";
    }
    const pendentes = await tx.contratoRevisao.count({ where: { contratoId: c.id, versao: c.versao, parecer: { not: "APROVADO" } } });
    if (pendentes) return "EM_REVISAO";
    await tx.contrato.updateMany({ where: mesmo, data: { status: "PRONTO_PARA_ASSINATURA" } });
    return "PRONTO_PARA_ASSINATURA";
  });
  if (!status) return { ok: false, erro: "O contrato mudou enquanto você revisava. Recarregue a página." };
  const resumo = aprovar ? (status === "PRONTO_PARA_ASSINATURA" ? "aprovou; pronto para assinatura" : "aprovou") : "pediu ajuste";
  await emitirAvisos([{ usuarioId: rev.pedidoPorId, tipo: "CONTRATO" as const, titulo: `Contrato: ${ROTULO_AREA[lado]} ${resumo} em "${card.titulo}".`, projetoId }].filter((a) => a.usuarioId !== ator.id));
  return { ok: true };
}

/** Volta a rascunho (nova versão): de EM_REVISAO, PRONTO ou ENVIADO. */
export async function voltarARascunho(projetoId: string, ator: Ator): Promise<R> {
  if (!(await acessoAdmFin(ator)).edita) return { ok: false, erro: SEM_EDICAO };
  const c = await db.contrato.findUnique({ where: { projetoId } });
  if (!c || !["EM_REVISAO", "PRONTO_PARA_ASSINATURA", "ENVIADO"].includes(c.status)) return { ok: false, erro: "Não dá para voltar este contrato a rascunho." };
  await db.contrato.updateMany({ where: { id: c.id, status: c.status }, data: { status: "RASCUNHO", versao: c.versao + 1, canetaId: ator.id, enviadoEm: null, enviadoPara: null } });
  return { ok: true };
}

export async function marcarEnviado(projetoId: string, para: string, ator: Ator): Promise<R> {
  if (!(await acessoAdmFin(ator)).edita) return { ok: false, erro: SEM_EDICAO };
  const r = await db.contrato.updateMany({ where: { projetoId, status: "PRONTO_PARA_ASSINATURA" }, data: { status: "ENVIADO", enviadoEm: new Date(), enviadoPara: para.trim().slice(0, 300) || null } });
  return r.count ? { ok: true } : { ok: false, erro: "Só o contrato pronto para assinatura é marcado como enviado." };
}

/**
 * "Contrato assinado": pela porta única (`marcarContratoAssinado`: anexa o PDF marcado e leva o card a
 * Ganho com o valor do contrato). Card que já saiu de Vendas por outro caminho só ganha o PDF.
 * Depois: contrato ASSINADO e, se o projeto ainda não tem plano de pagamento, as parcelas do contrato.
 */
const dataOk = (d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(`${d}T00:00:00Z`));

export async function concluirAssinatura(projetoId: string, arquivo: { nome: string; bytes: Uint8Array }, ator: Ator): Promise<R<{ parcelas: number }>> {
  if (!(await acessoAdmFin(ator)).edita) return { ok: false, erro: SEM_EDICAO };
  const c = await db.contrato.findUnique({ where: { projetoId } });
  if (!c || !["PRONTO_PARA_ASSINATURA", "ENVIADO"].includes(c.status)) return { ok: false, erro: "O contrato precisa estar pronto para assinatura (ou enviado)." };
  const d = lerDados(c.estruturado);
  // Trava antes do efeito colateral: só uma conclusão passa (duas submissões não anexam o PDF duas vezes).
  const trava = await db.contrato.updateMany({ where: { id: c.id, status: c.status }, data: { status: "ASSINADO", assinadoEm: new Date(), canetaId: null } });
  if (!trava.count) return { ok: false, erro: "O contrato mudou. Recarregue a página." };
  const desfazer = () => db.contrato.update({ where: { id: c.id }, data: { status: c.status, assinadoEm: null, canetaId: c.canetaId } });
  const r = await marcarContratoAssinado(projetoId, { valorFechado: d.pagamento.valorTotal, arquivo }, ator);
  if (!r.ok) {
    if (r.erro !== "PROJETO_FORA_DE_VENDAS") {
      await desfazer();
      return { ok: false, erro: MENSAGEM_ERRO_CONTRATO[r.erro] };
    }
    const a = await anexarPdfDoContrato(projetoId, arquivo, ator);
    if (!a.ok) {
      await desfazer();
      return { ok: false, erro: MENSAGEM_ERRO_CONTRATO[a.erro] };
    }
  }
  const parcelas = await db.$transaction(async (tx) => {
    if (await tx.parcela.count({ where: { projetoId } })) return 0;
    const linhas = d.pagamento.parcelas.map((p, i) => {
      const v = lerDinheiro(p.valor);
      return { projetoId, numero: i + 1, valor: v.ok && v.valor ? v.valor : "0", vencimento: dataOk(p.data) ? new Date(`${p.data}T00:00:00Z`) : null, marco: dataOk(p.data) ? null : p.marco.trim() || null, metodo: d.pagamento.metodo };
    });
    await tx.parcela.createMany({ data: linhas, skipDuplicates: true });
    return linhas.length;
  });
  return { ok: true, parcelas };
}

// ---------------------------------------------------------------- PDF

export async function pdfDoContrato(projetoId: string): Promise<{ bytes: Uint8Array; nomeArquivo: string; final: boolean } | null> {
  const c = await db.contrato.findUnique({ where: { projetoId }, select: { status: true, versao: true, estruturado: true, projeto: { select: { titulo: true } } } });
  if (!c) return null;
  const final = c.status !== "RASCUNHO" && c.status !== "EM_REVISAO";
  const doc = documentoPdfDoContrato(lerDados(c.estruturado), { projeto: c.projeto.titulo, versao: c.versao, final, hoje: new Date() });
  // ponytail: sem fila de geração como a da proposta; contratos são poucos e curtos (~8 páginas).
  const bytes = await gerarPdf(doc, TEMPLATE_CONTRATO);
  return { bytes, nomeArquivo: nomeArquivoContrato(c.projeto.titulo, c.versao, final), final };
}

// ---------------------------------------------------------------- lista do Adm Fin

export async function listarContratos() {
  const mc = await faseMontandoContrato(db);
  const fases = mc ? await db.fase.findMany({ where: { pipelineId: mc.pipelineId, isTerminal: false } }) : [];
  const alem = fases.filter((f) => mc && alemDoContrato(f, mc)).map((f) => f.id);
  return db.projeto.findMany({
    where: { deletadoEm: null, OR: [{ faseId: { in: alem } }, { contrato: { isNot: null } }] },
    orderBy: { atualizadoEm: "desc" },
    select: {
      id: true,
      titulo: true,
      valorFechado: true,
      atualizadoEm: true,
      empresa: { select: SELECAO_NOME_EXIBIDO },
      fase: { select: { nome: true } },
      contrato: { select: { status: true, versao: true, estruturado: true, atualizadoEm: true, caneta: { select: { nome: true } }, revisoes: { select: { versao: true, lado: true, parecer: true } } } },
    },
  });
}


// ---------------------------------------------------------------- documentos do card

export type DocumentoDoCard = { id: string; nome: string; tipo: string; url: string; textoUrl: string | null; legenda: string; grupo: string; semTexto: boolean };

/** Anexos (com a fase em que o card estava no upload) e o PDF da proposta. */
export async function documentosDoCard(projetoId: string): Promise<{ grupo: string; docs: DocumentoDoCard[] }[]> {
  const [anexos, transicoes, proposta, final, card] = await Promise.all([
    listarAnexos(projetoId),
    db.transicaoFase.findMany({ where: { projetoId }, orderBy: [{ em: "asc" }, { id: "asc" }], select: { em: true, paraFase: { select: { nome: true, pipeline: { select: { nome: true } } } }, deFase: { select: { nome: true, pipeline: { select: { nome: true } } } } } }),
    propostaDoContrato(projetoId),
    versaoFinalDaProposta(projetoId),
    db.projeto.findUnique({ where: { id: projetoId }, select: { fase: { select: { nome: true, pipeline: { select: { nome: true } } } } } }),
  ]);
  const rotulo = (f: { nome: string; pipeline: { nome: string } }) => `${f.nome} · ${f.pipeline.nome}`;
  const faseEm = (em: Date): string => {
    const antes = transicoes.filter((t) => t.em <= em);
    const t = antes[antes.length - 1];
    if (t) return rotulo(t.paraFase);
    const primeira = transicoes[0];
    // Sem histórico (card importado/criado direto na fase): a fase atual.
    return primeira?.deFase ? rotulo(primeira.deFase) : primeira ? rotulo(primeira.paraFase) : card ? rotulo(card.fase) : "Sem fase";
  };
  const dia = (d: Date) => new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", timeZone: "America/Sao_Paulo" }).format(d);
  const docs: (DocumentoDoCard & { em?: Date })[] = anexos.map((a) => ({
    id: a.id,
    nome: a.nome,
    tipo: a.tipo,
    url: `/api/anexos/${a.id}`,
    textoUrl: a.semTexto ? null : `/api/anexos/${a.id}/texto`,
    legenda: `${a.autor.nome} · ${dia(a.criadoEm)}${a.contratoAssinado ? " · contrato assinado" : ""}`,
    grupo: faseEm(a.criadoEm),
    semTexto: a.semTexto,
    em: a.criadoEm,
  }));
  const grupos = new Map<string, DocumentoDoCard[]>();
  if (proposta) {
    grupos.set(`Proposta · ${ROTULO_STATUS_PROPOSTA[proposta.status].toLowerCase()}`, [
      { id: "proposta", nome: final.ok ? `Proposta v${final.numero} · versão final` : "Proposta · rascunho atual", tipo: "PDF", url: `/api/projetos/${projetoId}/contrato/proposta-pdf`, textoUrl: null, legenda: "gerada pelo CRM", grupo: "", semTexto: true },
    ]);
  }
  for (const d of docs.sort((a, b) => a.em!.getTime() - b.em!.getTime())) {
    const { em, ...doc } = d;
    void em;
    grupos.set(d.grupo, [...(grupos.get(d.grupo) ?? []), doc]);
  }
  return [...grupos].map(([grupo, docs]) => ({ grupo, docs }));
}

// ---------------------------------------------------------------- lembrete (cron)

/** `n` dias úteis (seg–sex) depois de `d`. ponytail: sem feriados. */
export function somarDiasUteis(d: Date, n: number): Date {
  const r = new Date(d);
  while (n > 0) {
    r.setUTCDate(r.getUTCDate() + 1);
    const dow = r.getUTCDay();
    if (dow !== 0 && dow !== 6) n--;
  }
  return r;
}

export const TITULO_LEMBRETE = "Lembrete";

/**
 * Revisões pendentes há 2 dias úteis: um lembrete por revisor e por revisão. Idempotente pelo próprio
 * aviso: já existe um "Lembrete" do contrato para a pessoa depois do pedido → não repete.
 */
export async function lembrarRevisoesPendentes(agora = new Date()): Promise<{ lembretes: number; refs: string[] }> {
  const refs: string[] = [];
  const pendentes = await db.contratoRevisao.findMany({
    where: { parecer: "PENDENTE", contrato: { status: "EM_REVISAO", projeto: { deletadoEm: null } } },
    select: { id: true, lado: true, versao: true, pedidoEm: true, contrato: { select: { versao: true, projetoId: true, projeto: { select: { titulo: true, responsavelId: true, handoff: { select: { gpProjetoId: true } } } } } } },
  });
  let lembretes = 0;
  for (const r of pendentes) {
    if (r.versao !== r.contrato.versao || somarDiasUteis(r.pedidoEm, 2) > agora) continue;
    const p = r.contrato.projeto;
    const ids = await revisoresDoLado(r.lado, { responsavelId: p.responsavelId, gpProjetoId: p.handoff?.gpProjetoId ?? null });
    const ja = new Set(
      (await db.aviso.findMany({ where: { tipo: "CONTRATO", projetoId: r.contrato.projetoId, usuarioId: { in: ids }, criadoEm: { gte: r.pedidoEm }, titulo: { startsWith: TITULO_LEMBRETE } }, select: { usuarioId: true } })).map((a) => a.usuarioId),
    );
    const novos = ids.filter((id) => !ja.has(id)).map((usuarioId) => ({ usuarioId, tipo: "CONTRATO" as const, titulo: `${TITULO_LEMBRETE}: revisão do contrato de "${p.titulo}" (${ROTULO_AREA[r.lado]}) pendente há 2 dias úteis.`, projetoId: r.contrato.projetoId }));
    if (!novos.length) continue;
    const e = await emitirAvisos(novos);
    if (e.ok) lembretes += novos.length;
    else refs.push(e.ref);
  }
  return { lembretes, refs };
}
