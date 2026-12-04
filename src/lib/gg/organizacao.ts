/**
 * G&G · fatia A: membros, estrutura (áreas, cargos, posições), ocupações, períodos
 * na IJ, importação e a ponte com a conta do CRM. Regras do automacao-GG
 * (ajustar_ocupacao, importar_membros) reescritas como serviço em transação, com o
 * histórico gravado na mesma transação. Spec: docs/superpowers/specs/2026-11-05-gg-no-crm-design.md
 *
 * Quem edita: admin e quem ocupa hoje uma posição na área G&G (ou nas frentes dela).
 * Quem lê: todo usuário ativo do CRM (decisão §3.1). Mudar a conta do CRM (convidar,
 * aplicar papel) segue as regras de Gestão (`auth/usuarios`): só gestor/admin.
 *
 * Cadastro único (GAB-105): Membros cria a conta, o membro e a ocupação numa
 * transação só (`auth/cadastro`), pelas variantes `*Tx` daqui, que NÃO conferem `ehEditorGG`.
 * Regra: gestor e admin atribuem e encerram posição pela Gestão (com a régua de
 * `podeAtribuirPapel` sobre a conta da pessoa), e só por lá; quem chama as `*Tx` é quem
 * confere isso. Editor de G&G que não é gestor segue editando pelo G&G, como antes.
 */
import type { Area, CategoriaCargo, Papel, Prisma, StatusMembro, TipoAreaOrg } from "@prisma/client";
import { diaDoPrazo, instanteDoPrazo } from "@/lib/calendario/semana";
import { db } from "@/lib/db";
import { normalizarEmail } from "@/lib/normalizacao";
import { diaEmFuso } from "@/lib/projetos/aging";
import { descendentes, derivarDoOrganograma, normalizar, temCiclo, vigente, type Derivado, type LinhaImportacao } from "./modelo";

export type AtorGG = { id: string; nome: string; papel: Papel };
type Tx = Prisma.TransactionClient;

export type ErroOrg =
  | "SEM_PERMISSAO"
  | "NAO_ENCONTRADO"
  | "DADOS_INVALIDOS"
  | "DATA_FUTURA"
  | "DATA_ANTES_DO_INICIO"
  | "JA_OCUPA"
  | "EMAIL_EM_USO"
  | "MOTIVO_OBRIGATORIO"
  | "CICLO"
  | "COM_HISTORICO"
  | "IMPORTACAO"
  | "MEMBRO_DE_OUTRA_CONTA"
  | "MEMBRO_AMBIGUO"
  | "MEMBRO_MESMO_NOME"
  | "MEMBRO_EMAIL_EM_USO";
export const MENSAGEM_ERRO_ORG: Record<ErroOrg, string> = {
  SEM_PERMISSAO: "Só a área de Gente & Gestão e a administração editam a estrutura.",
  NAO_ENCONTRADO: "Registro não encontrado.",
  DADOS_INVALIDOS: "Dados inválidos.",
  DATA_FUTURA: "Datas futuras não são aceitas.",
  DATA_ANTES_DO_INICIO: "A data não pode ser antes do início.",
  JA_OCUPA: "Essa pessoa já ocupa essa posição.",
  EMAIL_EM_USO: "Já existe um membro com esse e-mail.",
  MOTIVO_OBRIGATORIO: "O motivo é obrigatório.",
  CICLO: "Essa liderança criaria um ciclo no organograma.",
  COM_HISTORICO: "Posição com histórico não muda de área nem de cargo: crie outra posição.",
  IMPORTACAO: "Importação recusada.",
  MEMBRO_DE_OUTRA_CONTA: "Já existe um membro do G&G com esse e-mail ligado a outra conta do CRM. Confira o membro no G&G antes de cadastrar.",
  MEMBRO_AMBIGUO: "Há mais de um membro do G&G com esse e-mail. Resolva a duplicidade no G&G antes de cadastrar.",
  MEMBRO_MESMO_NOME: "Já existe um membro com esse nome e sem e-mail no G&G. Confirme se é a mesma pessoa.",
  MEMBRO_EMAIL_EM_USO: "Já existe um membro do G&G com esse e-mail (em outra grafia). Confira o membro no G&G antes de cadastrar.",
};
export type ResultadoOrg<T = object> = ({ ok: true } & T) | { ok: false; erro: ErroOrg; detalhe?: string };

export class Recusa extends Error {
  constructor(
    readonly erro: ErroOrg,
    readonly detalhe?: string,
  ) {
    super(erro);
  }
}
function traduzir(e: unknown): { ok: false; erro: ErroOrg; detalhe?: string } {
  if (e instanceof Recusa) return { ok: false, erro: e.erro, detalhe: e.detalhe };
  const code = (e as { code?: string; meta?: { target?: unknown } }).code;
  if (code === "P2002") {
    const alvo = String((e as { meta?: { target?: unknown } }).meta?.target ?? "");
    return { ok: false, erro: alvo.includes("email") ? "EMAIL_EM_USO" : "JA_OCUPA" };
  }
  throw e;
}

const hoje = () => diaEmFuso(new Date());
const dia = (d: Date | null) => (d ? diaDoPrazo(d) : null);
const DIA = /^\d{4}-\d{2}-\d{2}$/;
function data(d: string | null, { obrigatoria = false } = {}): Date | null {
  if (d === null || d === "") {
    if (obrigatoria) throw new Recusa("DADOS_INVALIDOS");
    return null;
  }
  if (!DIA.test(d) || diaDoPrazo(instanteDoPrazo(d)) !== d) throw new Recusa("DADOS_INVALIDOS");
  if (d > hoje()) throw new Recusa("DATA_FUTURA");
  return instanteDoPrazo(d);
}

async function historico(tx: Tx, membroId: string | null, evento: string, ator: AtorGG, dados: Prisma.InputJsonObject = {}) {
  await tx.historicoOrg.create({ data: { membroId, evento, autorId: ator.id, dados } });
}

// ---------------------------------------------------------------- base (leitura)

export type AreaB = { id: string; nome: string; tipo: TipoAreaOrg; superiorId: string | null; ladoCrm: Area | null; ehGG: boolean; ehAdmFin?: boolean };
export type CargoB = { id: string; nome: string; categoria: CategoriaCargo; ehGp: boolean };
export type PosicaoB = { id: string; nome: string; areaId: string; cargoId: string; liderancaId: string | null };
export type OcupacaoB = { id: string; membroId: string; posicaoId: string; inicio: string | null; fim: string | null; principal: boolean; invalidadoEm: string | null; motivoInvalidacao: string | null };
export type MembroB = { id: string; nome: string; email: string | null; status: StatusMembro; usuarioId: string | null };
export type VinculoB = { id: string; membroId: string; entrada: string | null; saida: string | null };
export type BaseOrg = { areas: AreaB[]; cargos: CargoB[]; posicoes: PosicaoB[]; ocupacoes: OcupacaoB[]; membros: MembroB[]; vinculos: VinculoB[]; hoje: string };

/**
 * Tudo da estrutura numa leitura (seis queries). A IJ tem dezenas de pessoas:
 * ponytail: carrega tudo; paginar quando passar de alguns milhares de ocupações.
 */
export async function carregarBase(): Promise<BaseOrg> {
  const [areas, cargos, posicoes, ocupacoes, membros, vinculos] = await Promise.all([
    db.areaOrg.findMany({ where: { ativo: true }, orderBy: { nome: "asc" } }),
    db.cargoOrg.findMany({ where: { ativo: true }, orderBy: { nome: "asc" } }),
    db.posicao.findMany({ where: { ativo: true }, orderBy: { nome: "asc" } }),
    db.ocupacao.findMany({ orderBy: [{ inicio: "asc" }, { criadoEm: "asc" }] }),
    db.membro.findMany({ orderBy: { nome: "asc" } }),
    db.vinculoIj.findMany({ orderBy: { entrada: "desc" } }),
  ]);
  return {
    areas: areas.map((a) => ({ id: a.id, nome: a.nome, tipo: a.tipo, superiorId: a.superiorId, ladoCrm: a.ladoCrm, ehGG: a.ehGG, ehAdmFin: a.ehAdmFin })),
    cargos: cargos.map((c) => ({ id: c.id, nome: c.nome, categoria: c.categoria, ehGp: c.ehGp })),
    posicoes: posicoes.map((p) => ({ id: p.id, nome: p.nome, areaId: p.areaId, cargoId: p.cargoId, liderancaId: p.liderancaId })),
    ocupacoes: ocupacoes.map((o) => ({ id: o.id, membroId: o.membroId, posicaoId: o.posicaoId, inicio: dia(o.inicio), fim: dia(o.fim), principal: o.principal, invalidadoEm: o.invalidadoEm?.toISOString() ?? null, motivoInvalidacao: o.motivoInvalidacao })),
    membros: membros.map((m) => ({ id: m.id, nome: m.nome, email: m.email, status: m.status, usuarioId: m.usuarioId })),
    vinculos: vinculos.map((v) => ({ id: v.id, membroId: v.membroId, entrada: dia(v.entrada), saida: dia(v.saida) })),
    hoje: hoje(),
  };
}

/** Área-raiz (a área de uma frente). */
export function raizDe(areas: AreaB[], areaId: string): AreaB | undefined {
  let a = areas.find((x) => x.id === areaId);
  while (a?.superiorId) a = areas.find((x) => x.id === a!.superiorId);
  return a;
}

/** Posições vigentes de um membro. */
export function postosDe(base: BaseOrg, membroId: string): (PosicaoB & { ocupacao: OcupacaoB })[] {
  return base.ocupacoes
    .filter((o) => o.membroId === membroId && vigente(o, base.hoje))
    .flatMap((o) => base.posicoes.filter((p) => p.id === o.posicaoId).map((p) => ({ ...p, ocupacao: o })));
}

/** Líderes atuais: quem ocupa a posição acima de alguma das posições do membro. */
export function lideresDe(base: BaseOrg, membroId: string): MembroB[] {
  const acima = new Set(postosDe(base, membroId).map((p) => p.liderancaId));
  const ids = new Set(base.ocupacoes.filter((o) => acima.has(o.posicaoId) && vigente(o, base.hoje)).map((o) => o.membroId));
  return base.membros.filter((m) => ids.has(m.id));
}

/** O que o organograma sugere para a conta do CRM deste membro. */
export function derivadoDe(base: BaseOrg, membroId: string): Derivado {
  return derivarDoOrganograma(
    postosDe(base, membroId).map((p) => {
      const cargo = base.cargos.find((c) => c.id === p.cargoId)!;
      // Lado vem da área-raiz; "institucional" é da área da própria posição (subárea da Presidência não é Presidência).
      return { ladoCrm: raizDe(base.areas, p.areaId)?.ladoCrm ?? null, institucional: base.areas.find((a) => a.id === p.areaId)?.tipo === "INSTITUCIONAL", categoria: cargo.categoria, ehGp: cargo.ehGp, ehPo: ehCargoPo(cargo), principal: p.ocupacao.principal };
    }),
  );
}

/**
 * O cargo PO do catálogo: o semeado (`cargo_po`) ou um importado com esse nome. Decisão de simplicidade:
 * sem coluna própria (como `eh_gp`), então um cargo renomeado ("Product Owner") deixa de sugerir PO; se
 * isso incomodar, a saída é uma coluna `eh_po` numa próxima migration de G&G, não mais heurística aqui.
 */
export function ehCargoPo(cargo: { id: string; nome: string }): boolean {
  return cargo.id === "cargo_po" || normalizar(cargo.nome) === "po";
}

/** Ids das áreas de G&G (a área marcada e as frentes). */
export function areasGG(areas: AreaB[]): Set<string> {
  const raiz = areas.find((a) => a.ehGG);
  return raiz ? descendentes(areas, raiz.id) : new Set();
}

// ---------------------------------------------------------------- acesso

/**
 * Edita a área G&G: admin, ou conta ligada a membro que ocupa hoje posição em G&G.
 * Vale pelo organograma, não pelo papel do CRM: quem é só de G&G deriva VISUALIZADOR
 * (G&G não é lado de vendas/projetos) e continua só lendo o comercial, mas edita G&G.
 */
export async function ehEditorGG(u: { id: string; papel: Papel }, baseCarregada?: BaseOrg): Promise<boolean> {
  if (u.papel === "ADMIN") return true;
  // Página que já leu a base (GAB-106) passa a mesma: decide sem ir ao banco de novo.
  if (baseCarregada) return editorNaBase(baseCarregada, u.id);
  // Quem saiu da IJ (INATIVO) perde a caneta já: a saída não fecha as ocupações.
  const m = await db.membro.findFirst({ where: { usuarioId: u.id, status: { not: "INATIVO" } }, select: { id: true } });
  if (!m) return false;
  return editorNaBase(await carregarBase(), u.id);
}

/** Na base: membro ativo (não INATIVO) desta conta ocupando hoje posição em G&G. */
function editorNaBase(base: BaseOrg, usuarioId: string): boolean {
  const m = base.membros.find((x) => x.usuarioId === usuarioId && x.status !== "INATIVO");
  if (!m) return false;
  const gg = areasGG(base.areas);
  return postosDe(base, m.id).some((p) => gg.has(p.areaId));
}

async function exigirEditor(ator: AtorGG) {
  if (!(await ehEditorGG(ator))) throw new Recusa("SEM_PERMISSAO");
}

// ---------------------------------------------------------------- membros

/**
 * Liga a conta do CRM pelo e-mail (sem diferenciar maiúsculas). Igualdade EXATA
 * com o email normalizado, que é como `usuario.email` é gravado: nada de
 * `mode: "insensitive"` (vira ILIKE, e `_`/`%` casariam outra conta).
 */
async function contaPorEmail(tx: Tx, email: string | null): Promise<string | null> {
  const e = email ? normalizarEmail(email) : null;
  if (!e) return null;
  const u = await tx.usuario.findFirst({ where: { email: e, membro: { is: null } }, select: { id: true } });
  return u?.id ?? null;
}

/** Chave de comparação de e-mail de membro (o membro guarda o e-mail como foi digitado). */
function chaveEmail(email: string): string {
  return normalizarEmail(email) ?? email.trim().toLowerCase();
}

export type DadosMembro = { nome: string; email: string | null; status: StatusMembro; entrada?: string | null };

function validarMembro(d: DadosMembro): { nome: string; email: string | null } {
  const nome = d.nome.trim();
  const email = d.email?.trim() || null;
  if (!nome || nome.length > 200) throw new Recusa("DADOS_INVALIDOS");
  if (email && (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) throw new Recusa("DADOS_INVALIDOS");
  return { nome, email };
}

export async function criarMembro(d: DadosMembro, ator: AtorGG): Promise<ResultadoOrg<{ id: string }>> {
  try {
    await exigirEditor(ator);
    const { nome, email } = validarMembro(d);
    const entrada = data(d.entrada ?? null);
    const id = await db.$transaction(async (tx) => {
      const m = await tx.membro.create({ data: { nome, email, status: d.status, usuarioId: await contaPorEmail(tx, email) } });
      await tx.vinculoIj.create({ data: { membroId: m.id, entrada } });
      await historico(tx, m.id, "Membro cadastrado", ator);
      return m.id;
    });
    return { ok: true, id };
  } catch (e) {
    return traduzir(e);
  }
}

export async function editarMembro(id: string, d: DadosMembro, ator: AtorGG): Promise<ResultadoOrg> {
  try {
    await exigirEditor(ator);
    const { nome, email } = validarMembro(d);
    let contaDoNome: string | null = null;
    await db.$transaction(async (tx) => {
      const atual = await tx.membro.findUnique({ where: { id } });
      if (!atual) throw new Recusa("NAO_ENCONTRADO");
      const usuarioId = atual.usuarioId ?? (await contaPorEmail(tx, email));
      await tx.membro.update({ where: { id }, data: { nome, email, status: d.status, usuarioId } });
      // Um nome só: a conta ligada (ou ligada agora, pelo e-mail) fica com o nome salvo, mesmo que já
      // estivesse diferente do da ficha. Só o nome, qualquer que seja o papel dela.
      if (usuarioId) {
        const conta = await tx.usuario.findUnique({ where: { id: usuarioId }, select: { nome: true } });
        if (conta && conta.nome !== nome) {
          await tx.usuario.update({ where: { id: usuarioId }, data: { nome } });
          contaDoNome = usuarioId;
        }
      }
      const mudou = [atual.nome !== nome && "nome", atual.email !== email && "e-mail", atual.status !== d.status && "status"].filter(Boolean);
      if (mudou.length) await historico(tx, id, `Dados alterados: ${mudou.join(", ")}`, ator);
    });
    if (contaDoNome) console.info(`[auditoria] usuario.nome_pela_ficha usuario=${contaDoNome} por=${ator.id}`);
    return { ok: true };
  } catch (e) {
    return traduzir(e);
  }
}

/** Membros sem e-mail e sem conta com o mesmo nome de quem está sendo cadastrado: a tela pergunta qual (ou nenhum). */
export class RecusaHomonimo extends Recusa {
  constructor(readonly membros: { id: string; nome: string }[]) {
    super("MEMBRO_MESMO_NOME");
  }
}

/** Chave de homônimo: sem acento e caixa, espaços juntados. */
const chaveNome = (nome: string) => normalizar(nome).replace(/\s+/g, " ");

/** Membros sem e-mail e sem conta com o mesmo nome (candidatos a "é a mesma pessoa"). */
async function homonimos(tx: Tx, nome: string) {
  const chave = chaveNome(nome);
  return (await tx.membro.findMany({ where: { email: null, usuarioId: null }, select: { id: true, nome: true }, orderBy: { nome: "asc" } })).filter((m) => chaveNome(m.nome) === chave);
}

/**
 * Quem saiu da IJ e volta pela Gestão: reingresso na mesma transação, como `registrarEntrada`
 * (novo período desde hoje, ATIVO). As ocupações que ficaram abertas e começaram antes da saída
 * são encerradas na data da saída (a saída não fecha nada sozinha, como no G&G), com histórico.
 */
async function reingressarSeInativo(tx: Tx, membroId: string, ator: AtorGG) {
  const m = await tx.membro.findUniqueOrThrow({ where: { id: membroId }, select: { status: true } });
  if (m.status !== "INATIVO") return;
  const dia = hoje();
  const d = instanteDoPrazo(dia);
  if (!(await tx.vinculoIj.findFirst({ where: { membroId, saida: null } }))) {
    const ultimo = await tx.vinculoIj.findFirst({ where: { membroId, saida: { not: null } }, orderBy: { saida: "desc" } });
    if (ultimo?.saida && d < ultimo.saida) throw new Recusa("DATA_ANTES_DO_INICIO");
    if (ultimo?.saida) {
      const saida = ultimo.saida;
      const presas = await tx.ocupacao.findMany({
        where: { membroId, fim: null, invalidadoEm: null, OR: [{ inicio: null }, { inicio: { lt: saida } }] },
        include: { posicao: { select: { nome: true } } },
      });
      for (const o of presas) {
        await tx.ocupacao.update({ where: { id: o.id }, data: { fim: saida, principal: false } });
        await historico(tx, membroId, `Vínculo encerrado na saída da IJ: ${o.posicao.nome}`, ator, { fim: diaDoPrazo(saida) });
      }
    }
    await tx.vinculoIj.create({ data: { membroId, entrada: d } });
  }
  await tx.membro.update({ where: { id: membroId }, data: { status: "ATIVO" } });
  await historico(tx, membroId, "Reingresso na IJ (cadastro na Gestão)", ator, { entrada: dia });
}

async function ligarConta(tx: Tx, membroId: string, usuarioId: string, ator: AtorGG, evento: string, email?: string) {
  // usuarioId: null no where: se outro cadastro ligou no meio, não rouba o membro. Com `email` (homônimo
  // escolhido na tela, que era sem e-mail), `email: null` também: se ganhou um e-mail no meio, recusa em vez
  // de sobrescrever (GAB-106, M2).
  const r = await tx.membro.updateMany({ where: { id: membroId, usuarioId: null, ...(email ? { email: null } : {}) }, data: { usuarioId, ...(email ? { email } : {}) } });
  if (r.count === 0) throw new Recusa("MEMBRO_DE_OUTRA_CONTA");
  await historico(tx, membroId, evento, ator);
  await reingressarSeInativo(tx, membroId, ator);
}

/**
 * Membro da conta `usuarioId` (cadastro e edição pela Gestão, GAB-105), na transação de quem
 * chama e SEM conferir quem edita. Só é chamada quando há posição a atribuir. Ordem:
 * 1. o membro já ligado a esta conta (INATIVO faz reingresso);
 * 2. o membro com o mesmo e-mail, por igualdade EXATA da forma normalizada (`normalizarEmail`,
 *    comparada em memória como em `importarMembros`, nada de ILIKE), que é ligado;
 * 3. `opcoes.ligarMembroId`: um dos homônimos (sem e-mail, sem conta, mesmo nome normalizado),
 *    conferido AQUI, que quem cadastra escolheu na tela (ganha o e-mail). Outro id: recusa;
 * 4. sem escolha, havendo homônimos: `RecusaHomonimo` com todos (a tela pergunta), a não ser que
 *    `opcoes.criarNovo` diga que é outra pessoa;
 * 5. cria um membro ATIVO com período aberto (entrada não informada).
 * Membro ligado (2 e 3) que estava INATIVO faz reingresso. Membro com o e-mail ligado a OUTRA
 * conta ou dois com o mesmo e-mail: `Recusa` (quem chama desfaz tudo).
 */
export async function membroDaContaTx(
  tx: Tx,
  conta: { usuarioId: string; nome: string; email: string },
  ator: AtorGG,
  opcoes: { ligarMembroId?: string | null; criarNovo?: boolean } = {},
): Promise<{ id: string; criado: boolean; ligado: boolean }> {
  const proprio = await tx.membro.findUnique({ where: { usuarioId: conta.usuarioId }, select: { id: true } });
  if (proprio) {
    await reingressarSeInativo(tx, proprio.id, ator);
    return { id: proprio.id, criado: false, ligado: false };
  }
  const email = normalizarEmail(conta.email);
  if (!email) throw new Recusa("DADOS_INVALIDOS");
  const comEmail = (await tx.membro.findMany({ where: { email: { not: null } }, select: { id: true, email: true, usuarioId: true } })).filter((m) => normalizarEmail(m.email!) === email);
  if (comEmail.length > 1) throw new Recusa("MEMBRO_AMBIGUO");
  const existente = comEmail[0];
  if (existente) {
    if (existente.usuarioId !== null) throw new Recusa("MEMBRO_DE_OUTRA_CONTA");
    await ligarConta(tx, existente.id, conta.usuarioId, ator, "Conta do CRM ligada pelo cadastro na Gestão");
    return { id: existente.id, criado: false, ligado: true };
  }
  const nome = conta.nome.trim();
  const candidatos = await homonimos(tx, nome);
  if (opcoes.ligarMembroId) {
    // Só um dos homônimos detectados: um id forjado não liga a ficha de outra pessoa.
    if (!candidatos.some((c) => c.id === opcoes.ligarMembroId)) throw new Recusa("NAO_ENCONTRADO", "Esse membro não é um homônimo sem e-mail e sem conta de quem está sendo cadastrado. Recarregue e tente de novo.");
    await ligarConta(tx, opcoes.ligarMembroId, conta.usuarioId, ator, `Conta do CRM ligada e e-mail gravado pelo cadastro na Gestão (${email})`, email);
    return { id: opcoes.ligarMembroId, criado: false, ligado: true };
  }
  if (candidatos.length && !opcoes.criarNovo) throw new RecusaHomonimo(candidatos);
  const m = await tx.membro.create({ data: { nome, email, status: "ATIVO", usuarioId: conta.usuarioId } });
  await tx.vinculoIj.create({ data: { membroId: m.id, entrada: null } });
  await historico(tx, m.id, "Membro cadastrado pela Gestão (com a conta do CRM)", ator);
  return { id: m.id, criado: true, ligado: false };
}

/** Liga, de uma vez, todo membro sem conta cujo e-mail bate com uma conta do CRM. */
export async function ligarContasPorEmail(ator: AtorGG): Promise<ResultadoOrg<{ ligados: number }>> {
  try {
    await exigirEditor(ator);
    const ligados = await db.$transaction(async (tx) => {
      const soltos = await tx.membro.findMany({ where: { usuarioId: null, email: { not: null } }, select: { id: true, email: true } });
      let n = 0;
      for (const m of soltos) {
        const u = await contaPorEmail(tx, m.email);
        if (!u) continue;
        await tx.membro.update({ where: { id: m.id }, data: { usuarioId: u } });
        await historico(tx, m.id, "Conta do CRM ligada pelo e-mail", ator);
        n++;
      }
      return n;
    });
    return { ok: true, ligados };
  } catch (e) {
    return traduzir(e);
  }
}

/** Saída da IJ: fecha o período aberto. Não mexe nas ocupações (a ficha pede revisão), como no G&G. */
export async function registrarSaida(membroId: string, saida: string, ator: AtorGG): Promise<ResultadoOrg> {
  try {
    await exigirEditor(ator);
    const d = data(saida, { obrigatoria: true })!;
    await db.$transaction(async (tx) => {
      const aberto = await tx.vinculoIj.findFirst({ where: { membroId, saida: null } });
      if (!aberto) throw new Recusa("NAO_ENCONTRADO");
      if (aberto.entrada && d < aberto.entrada) throw new Recusa("DATA_ANTES_DO_INICIO");
      await tx.vinculoIj.update({ where: { id: aberto.id }, data: { saida: d } });
      await tx.membro.update({ where: { id: membroId }, data: { status: "INATIVO" } });
      await historico(tx, membroId, "Saída da IJ registrada", ator, { saida });
    });
    return { ok: true };
  } catch (e) {
    return traduzir(e);
  }
}

/** Reingresso: novo período, sem sobrepor o anterior. */
export async function registrarEntrada(membroId: string, entrada: string, ator: AtorGG): Promise<ResultadoOrg> {
  try {
    await exigirEditor(ator);
    const d = data(entrada, { obrigatoria: true })!;
    await db.$transaction(async (tx) => {
      if (await tx.vinculoIj.findFirst({ where: { membroId, saida: null } })) throw new Recusa("DADOS_INVALIDOS", "Já existe um período aberto.");
      const ultimo = await tx.vinculoIj.findFirst({ where: { membroId }, orderBy: { saida: "desc" } });
      if (ultimo?.saida && d < ultimo.saida) throw new Recusa("DATA_ANTES_DO_INICIO");
      await tx.vinculoIj.create({ data: { membroId, entrada: d } });
      await tx.membro.update({ where: { id: membroId }, data: { status: "ATIVO" } });
      await historico(tx, membroId, "Reingresso na IJ", ator, { entrada });
    });
    return { ok: true };
  } catch (e) {
    return traduzir(e);
  }
}

// ---------------------------------------------------------------- organograma (ajustar_ocupacao)

async function travarMembro(tx: Tx, membroId: string) {
  await tx.$queryRaw`SELECT id FROM membro WHERE id = ${membroId} FOR UPDATE`;
}

/**
 * Abre ocupação; vira principal se a pessoa não tiver outra principal aberta. Recusa sobrepor
 * outro vínculo (não invalidado) da pessoa na mesma posição, como o trigger validar_periodo do G&G:
 * [inicio, ∞) cruza [a, b) se b é aberto, o início é vazio ou b > inicio.
 */
async function abrirOcupacao(tx: Tx, membroId: string, posicaoId: string, inicio: Date | null, principal?: boolean) {
  const sobrepoe = await tx.ocupacao.count({ where: { membroId, posicaoId, invalidadoEm: null, ...(inicio ? { OR: [{ fim: null }, { fim: { gt: inicio } }] } : {}) } });
  if (sobrepoe) throw new Recusa("JA_OCUPA", "O período se sobrepõe a um vínculo existente nessa posição.");
  const temPrincipal = await tx.ocupacao.count({ where: { membroId, fim: null, invalidadoEm: null, principal: true } });
  await tx.ocupacao.create({ data: { membroId, posicaoId, inicio, principal: principal ?? temPrincipal === 0 } });
}

/**
 * Corpo de `adicionarOcupante` dentro de uma transação de quem chama, SEM conferir quem edita
 * (quem chama confere: o G&G com `ehEditorGG`, a Gestão com a régua dela). Lança `Recusa`.
 * `principal: true` = vira a principal e tira a marca das outras abertas (cadastro pela Gestão).
 */
export async function atribuirPosicaoTx(tx: Tx, posicaoId: string, membroId: string, inicio: string | null, ator: AtorGG, opcoes: { principal?: boolean } = {}) {
  const d = data(inicio);
  await travarMembro(tx, membroId);
  // Área ou cargo desativado tira a posição do organograma (carregarBase): não se atribui.
  const p = await tx.posicao.findFirst({ where: { id: posicaoId, ativo: true, area: { ativo: true }, cargo: { ativo: true } } });
  const m = await tx.membro.findUnique({ where: { id: membroId } });
  if (!p || !m) throw new Recusa("NAO_ENCONTRADO");
  if (await tx.ocupacao.count({ where: { membroId, posicaoId, fim: null, invalidadoEm: null } })) throw new Recusa("JA_OCUPA");
  const antes = opcoes.principal ? await tx.ocupacao.findMany({ where: { membroId, fim: null, invalidadoEm: null, principal: true }, select: { id: true, posicao: { select: { nome: true } } } }) : [];
  if (antes.length) await tx.ocupacao.updateMany({ where: { id: { in: antes.map((o) => o.id) } }, data: { principal: false } });
  await abrirOcupacao(tx, membroId, posicaoId, d, opcoes.principal);
  await historico(tx, membroId, `Atribuído a ${p.nome}`, ator, { inicio });
  if (antes.length) await historico(tx, membroId, `Posição principal: ${p.nome} (antes: ${antes.map((o) => o.posicao.nome).join(", ")})`, ator);
}

export async function adicionarOcupante(posicaoId: string, membroId: string, inicio: string | null, ator: AtorGG): Promise<ResultadoOrg> {
  try {
    await exigirEditor(ator);
    await db.$transaction((tx) => atribuirPosicaoTx(tx, posicaoId, membroId, inicio, ator));
    return { ok: true };
  } catch (e) {
    return traduzir(e);
  }
}

async function ocupacaoAberta(tx: Tx, ocupacaoId: string) {
  const o = await tx.ocupacao.findFirst({ where: { id: ocupacaoId, fim: null, invalidadoEm: null }, include: { posicao: { select: { nome: true } } } });
  if (!o) throw new Recusa("NAO_ENCONTRADO");
  await travarMembro(tx, o.membroId);
  return o;
}

/**
 * Corpo de `encerrarOcupacao` na transação de quem chama, SEM conferir quem edita (ver
 * `atribuirPosicaoTx`). `doMembro`: recusa se a ocupação for de outro membro. Lança `Recusa`.
 */
export async function encerrarOcupacaoTx(tx: Tx, ocupacaoId: string, fim: string, ator: AtorGG, doMembro?: string) {
  const d = data(fim, { obrigatoria: true })!;
  const o = await ocupacaoAberta(tx, ocupacaoId);
  if (doMembro !== undefined && o.membroId !== doMembro) throw new Recusa("NAO_ENCONTRADO");
  if (o.inicio && d < o.inicio) throw new Recusa("DATA_ANTES_DO_INICIO");
  await tx.ocupacao.update({ where: { id: o.id }, data: { fim: d, principal: false } });
  await historico(tx, o.membroId, `Vínculo encerrado: ${o.posicao.nome}`, ator, { fim });
}

/** Fim = primeiro dia em que já não ocupa ([início, fim)). */
export async function encerrarOcupacao(ocupacaoId: string, fim: string, ator: AtorGG): Promise<ResultadoOrg> {
  try {
    await exigirEditor(ator);
    await db.$transaction((tx) => encerrarOcupacaoTx(tx, ocupacaoId, fim, ator));
    return { ok: true };
  } catch (e) {
    return traduzir(e);
  }
}

/** Atribuição que nunca aconteceu: sai do organograma e da trajetória, mas fica guardada com motivo. */
export async function retirarPorErro(ocupacaoId: string, motivo: string, ator: AtorGG): Promise<ResultadoOrg> {
  try {
    await exigirEditor(ator);
    const m = motivo.trim();
    if (!m) throw new Recusa("MOTIVO_OBRIGATORIO");
    if (m.length > 500) throw new Recusa("DADOS_INVALIDOS");
    await db.$transaction(async (tx) => {
      const o = await ocupacaoAberta(tx, ocupacaoId);
      await tx.ocupacao.update({ where: { id: o.id }, data: { invalidadoEm: new Date(), motivoInvalidacao: m, principal: false } });
      await historico(tx, o.membroId, `Retirada por erro: ${o.posicao.nome}`, ator, { motivo: m });
    });
    return { ok: true };
  } catch (e) {
    return traduzir(e);
  }
}

/**
 * Trocar cargo. Mudança real: encerra a atual na data e abre a nova (as duas ficam na
 * trajetória). Correção: a atual foi engano (sai da trajetória) e a nova herda o início.
 */
export async function trocarCargo(ocupacaoId: string, destinoId: string, tipo: "real" | "correcao", quando: string | null, ator: AtorGG): Promise<ResultadoOrg> {
  try {
    await exigirEditor(ator);
    const d = tipo === "real" ? data(quando, { obrigatoria: true })! : null;
    await db.$transaction(async (tx) => {
      const o = await ocupacaoAberta(tx, ocupacaoId);
      const destino = await tx.posicao.findFirst({ where: { id: destinoId, ativo: true } });
      if (!destino || destino.id === o.posicaoId) throw new Recusa("DADOS_INVALIDOS");
      if (await tx.ocupacao.count({ where: { membroId: o.membroId, posicaoId: destinoId, fim: null, invalidadoEm: null } })) throw new Recusa("JA_OCUPA");
      if (tipo === "real") {
        if (o.inicio && d! < o.inicio) throw new Recusa("DATA_ANTES_DO_INICIO");
        await tx.ocupacao.update({ where: { id: o.id }, data: { fim: d, principal: false } });
        await abrirOcupacao(tx, o.membroId, destinoId, d, o.principal || undefined);
        await historico(tx, o.membroId, `Troca real de cargo: ${o.posicao.nome} → ${destino.nome}`, ator, { data: quando });
      } else {
        await tx.ocupacao.update({ where: { id: o.id }, data: { invalidadoEm: new Date(), motivoInvalidacao: `Correção: era ${destino.nome}.`, principal: false } });
        await abrirOcupacao(tx, o.membroId, destinoId, o.inicio, o.principal || undefined);
        await historico(tx, o.membroId, `Correção de cadastro: ${o.posicao.nome} → ${destino.nome}`, ator);
      }
    });
    return { ok: true };
  } catch (e) {
    return traduzir(e);
  }
}

/** Marca a posição principal (uma aberta por pessoa). */
export async function tornarPrincipal(ocupacaoId: string, ator: AtorGG): Promise<ResultadoOrg> {
  try {
    await exigirEditor(ator);
    await db.$transaction(async (tx) => {
      const o = await ocupacaoAberta(tx, ocupacaoId);
      await tx.ocupacao.updateMany({ where: { membroId: o.membroId, fim: null, invalidadoEm: null, principal: true }, data: { principal: false } });
      await tx.ocupacao.update({ where: { id: o.id }, data: { principal: true } });
      await historico(tx, o.membroId, `Posição principal: ${o.posicao.nome}`, ator);
    });
    return { ok: true };
  } catch (e) {
    return traduzir(e);
  }
}

// ---------------------------------------------------------------- estrutura

export async function criarPosicao(d: { nome: string; areaId: string; cargoId: string; liderancaId: string | null }, ator: AtorGG): Promise<ResultadoOrg<{ id: string }>> {
  try {
    await exigirEditor(ator);
    const nome = d.nome.trim();
    if (!nome || nome.length > 200) throw new Recusa("DADOS_INVALIDOS");
    const p = await db.posicao.create({ data: { nome, areaId: d.areaId, cargoId: d.cargoId, liderancaId: d.liderancaId } });
    return { ok: true, id: p.id };
  } catch (e) {
    return traduzir(e);
  }
}

/** Renomear e mudar a liderança; área e cargo só sem histórico (regra do G&G). */
export async function editarPosicao(id: string, d: { nome: string; areaId: string; cargoId: string; liderancaId: string | null }, ator: AtorGG): Promise<ResultadoOrg> {
  try {
    await exigirEditor(ator);
    const nome = d.nome.trim();
    if (!nome || nome.length > 200) throw new Recusa("DADOS_INVALIDOS");
    await db.$transaction(async (tx) => {
      // Mesma trava do validar_hierarquia do G&G: duas edições simultâneas não fecham um ciclo.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(912001)`;
      const atual = await tx.posicao.findUnique({ where: { id } });
      if (!atual) throw new Recusa("NAO_ENCONTRADO");
      if ((atual.areaId !== d.areaId || atual.cargoId !== d.cargoId) && (await tx.ocupacao.count({ where: { posicaoId: id } }))) throw new Recusa("COM_HISTORICO");
      const todas = await tx.posicao.findMany({ select: { id: true, liderancaId: true } });
      if (temCiclo(todas.map((p) => ({ id: p.id, superior: p.liderancaId })), id, d.liderancaId)) throw new Recusa("CICLO");
      await tx.posicao.update({ where: { id }, data: { nome, areaId: d.areaId, cargoId: d.cargoId, liderancaId: d.liderancaId } });
    });
    return { ok: true };
  } catch (e) {
    return traduzir(e);
  }
}

// ---------------------------------------------------------------- importação (importar_membros)

/**
 * Lote atômico: uma linha ruim recusa tudo. Área e cargo precisam existir; reaproveita a posição
 * ativa inequívoca (área + cargo), cria se não houver nenhuma e recusa ambiguidade.
 * Chave repetida devolve a contagem anterior (idempotente).
 */
export async function importarMembros(linhas: LinhaImportacao[], chave: string, ator: AtorGG): Promise<ResultadoOrg<{ quantidade: number }>> {
  try {
    await exigirEditor(ator);
    const quantidade = await db.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(912012)`;
      const feita = await tx.importacaoMembros.findUnique({ where: { id: chave } });
      if (feita) return feita.quantidade;
      const [areas, cargos, posicoes] = await Promise.all([tx.areaOrg.findMany({ where: { ativo: true } }), tx.cargoOrg.findMany({ where: { ativo: true } }), tx.posicao.findMany({ where: { ativo: true } })]);
      // E-mails já cadastrados, comparados em memória pela forma normalizada (sem ILIKE: `_`/`%` são literais).
      const porEmail = new Map((await tx.membro.findMany({ where: { email: { not: null } }, select: { id: true, email: true, usuarioId: true } })).map((m) => [chaveEmail(m.email!), m]));
      const doLote = new Set<string>();
      // GAB-106 (M1): linha "inativo" não deixa período aberto. Fecha como `registrarSaida` (saída + histórico);
      // a planilha não traz a data de saída, então vale a da importação. Ocupações ficam, como na saída do G&G.
      // Linha inativa com área e cargo: a ocupação entra já encerrada na mesma data (histórico, não vaga ocupada).
      const ocuparDaLinha = (membroId: string, posicaoId: string, entrada: Date | null, status: StatusMembro) =>
        tx.ocupacao.create({ data: { membroId, posicaoId, inicio: entrada, ...(status === "INATIVO" ? { fim: instanteDoPrazo(hoje()), principal: false } : { principal: true }) } });
      const fecharSeInativo = async (membroId: string, status: StatusMembro) => {
        if (status !== "INATIVO") return;
        const saida = hoje();
        const r = await tx.vinculoIj.updateMany({ where: { membroId, saida: null }, data: { saida: instanteDoPrazo(saida) } });
        if (r.count) await historico(tx, membroId, "Saída da IJ registrada pela importação (data da importação)", ator, { saida });
      };
      // Membro "vazio", que a linha completa: sem ocupação e (status não informado, ou sem período nenhum, ou —
      // GAB-108 — ligado a uma conta só com períodos abertos sem data de entrada, como a migration das contas cria).
      const membroVazio = async (membroId: string) => {
        const ficha = await tx.membro.findUniqueOrThrow({
          where: { id: membroId },
          select: { status: true, usuarioId: true, _count: { select: { vinculos: true, ocupacoes: { where: { invalidadoEm: null } } } } },
        });
        if (ficha._count.ocupacoes > 0) return false;
        if (ficha.status === "NAO_INFORMADO" || ficha._count.vinculos === 0) return true;
        if (!ficha.usuarioId) return false;
        return (await tx.vinculoIj.count({ where: { membroId, OR: [{ saida: { not: null } }, { entrada: { not: null } }] } })) === 0;
      };
      for (const [i, l] of linhas.entries()) {
        const linha = `Linha ${i + 1}`;
        const area = l.area ? areas.find((a) => normalizar(a.nome) === normalizar(l.area!)) : null;
        const cargo = l.cargo ? cargos.find((c) => normalizar(c.nome) === normalizar(l.cargo!)) : null;
        if (l.area && !area) throw new Recusa("IMPORTACAO", `${linha}: área "${l.area}" não existe.`);
        if (l.cargo && !cargo) throw new Recusa("IMPORTACAO", `${linha}: cargo "${l.cargo}" não existe.`);
        if (!!area !== !!cargo) throw new Recusa("IMPORTACAO", `${linha}: informe área e cargo juntos.`);
        const posicaoDaLinha = async () => {
          if (!area || !cargo) return null;
          const candidatas = posicoes.filter((p) => p.areaId === area.id && p.cargoId === cargo.id);
          if (candidatas.length > 1) throw new Recusa("IMPORTACAO", `${linha}: mais de uma posição para ${area.nome} + ${cargo.nome}; atribua pelo organograma.`);
          let posicao = candidatas[0];
          if (!posicao) {
            posicao = await tx.posicao.create({ data: { nome: `${cargo.nome} de ${area.nome}`, areaId: area.id, cargoId: cargo.id } });
            posicoes.push(posicao);
          }
          return posicao;
        };
        const entrada = l.entrada ? instanteDoPrazo(l.entrada) : null;
        const chaveL = l.email ? chaveEmail(l.email) : null;
        if (chaveL && doLote.has(chaveL)) throw new Recusa("IMPORTACAO", `${linha}: membro repetido na importação.`);
        if (chaveL) doLote.add(chaveL);
        const existente = chaveL ? porEmail.get(chaveL) : undefined;
        if (existente) {
          // GAB-105: membro com o mesmo e-mail ainda sem nada (sem ocupação; status não informado ou sem período) é
          // completado pela linha (conta, status, período, posição), sem derrubar o lote.
          // Só o membro "vazio" (`membroVazio`). Os demais seguem a
          // regra do G&G: recusa o lote.
          if (!(await membroVazio(existente.id))) throw new Recusa("IMPORTACAO", `${linha}: membro já cadastrado.`);
          await tx.membro.update({
            where: { id: existente.id },
            data: { ...(l.status !== "NAO_INFORMADO" ? { status: l.status } : {}), ...(existente.usuarioId ? {} : { usuarioId: await contaPorEmail(tx, l.email) }) },
          });
          if (!(await tx.vinculoIj.count({ where: { membroId: existente.id } }))) await tx.vinculoIj.create({ data: { membroId: existente.id, entrada } });
          else if (entrada) await tx.vinculoIj.updateMany({ where: { membroId: existente.id, saida: null, entrada: null }, data: { entrada } });
          await fecharSeInativo(existente.id, l.status);
          const posicao = await posicaoDaLinha();
          if (posicao) await ocuparDaLinha(existente.id, posicao.id, entrada, l.status);
          await historico(tx, existente.id, "Atualizado pela importação em lote", ator);
          continue;
        }
        // Como no importar_membros do G&G: já existe pelo nome → recusa o lote. Comparação EXATA da chave do nome
        // (`chaveNome`, em memória; nada de ILIKE, onde `_`/`%` seriam curinga). Nome não basta para dizer que é a
        // mesma pessoa: linha sem e-mail com o nome de quem tem conta pede o e-mail (GAB-108).
        const chaveN = chaveNome(l.nome);
        const xaras = (await tx.membro.findMany({ select: { nome: true, usuarioId: true } })).filter((m) => chaveNome(m.nome) === chaveN);
        if (xaras.length) {
          if (!chaveL && xaras.some((m) => m.usuarioId)) throw new Recusa("IMPORTACAO", `${linha}: já existe membro com conta e esse nome; informe o e-mail na planilha.`);
          throw new Recusa("IMPORTACAO", `${linha}: membro já cadastrado.`);
        }
        const m = await tx.membro.create({ data: { nome: l.nome, email: l.email, status: l.status, usuarioId: await contaPorEmail(tx, l.email) } });
        await tx.vinculoIj.create({ data: { membroId: m.id, entrada } });
        await fecharSeInativo(m.id, l.status);
        const posicao = await posicaoDaLinha();
        if (posicao) await ocuparDaLinha(m.id, posicao.id, entrada, l.status);
        await historico(tx, m.id, "Importado em lote", ator);
      }
      await tx.importacaoMembros.create({ data: { id: chave, autorId: ator.id, quantidade: linhas.length } });
      return linhas.length;
    });
    return { ok: true, quantidade };
  } catch (e) {
    return traduzir(e);
  }
}

// ---------------------------------------------------------------- ficha

export async function historicoDe(membroId: string) {
  const hs = await db.historicoOrg.findMany({ where: { membroId }, orderBy: { criadoEm: "desc" }, take: 100, select: { id: true, evento: true, criadoEm: true, autor: { select: { nome: true } } } });
  return hs.map((h) => ({ id: h.id, evento: h.evento, em: h.criadoEm.toISOString(), autor: h.autor?.nome ?? null }));
}
