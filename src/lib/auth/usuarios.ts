import type { Area, AreaEntrada, Cargo, Papel, Prisma, Usuario } from "@prisma/client";
import { db } from "@/lib/db";
import { normalizarEmail, normalizarTelefoneBr } from "@/lib/normalizacao";
import { mesmaAreaEntrada, regraDeArea, resolverAreaCargos, resolverAreaEntrada } from "./areas";
import { conviteEstaValido, gerarConvite, hashToken } from "./convite";
import { liberarCanetasDe } from "@/lib/propostas/caneta-banco";
import { podeAtribuirPapel } from "./papeis";
import { gerarHashSenha, senhaAtendeRegras, verificarSenha } from "./senha";

export type ErroUsuario =
  | "PAPEL_NAO_PERMITIDO"
  | "EMAIL_INVALIDO"
  | "EMAIL_EM_USO"
  | "TELEFONE_INVALIDO"
  | "TELEFONE_EM_USO"
  | "CONVITE_INVALIDO"
  | "SENHA_FRACA"
  | "CREDENCIAIS_INVALIDAS"
  | "NAO_PODE_ALTERAR_A_SI"
  | "USUARIO_NAO_ENCONTRADO"
  | "ULTIMO_ADMIN";

export type Resultado<T = object> = ({ ok: true } & T) | { ok: false; erro: ErroUsuario };

type Ator = Pick<Usuario, "id" | "papel">;

class ErroConcorrencia extends Error {}

/** Recusa das travas de admin (abaixo): desfaz a transação levando o erro. */
export class RecusaAdmin extends Error {
  constructor(readonly erro: "PAPEL_NAO_PERMITIDO" | "ULTIMO_ADMIN") {
    super(erro);
  }
}

/**
 * Mexer em admin (tirar o papel, desativar) disputa com outro admin fazendo o mesmo: trava as linhas
 * de quem age e do alvo (sempre na ordem do id, para dois pedidos cruzados não se travarem) e confere,
 * já com a trava, que quem age ainda é admin ativo.
 */
export async function travarEntreAdminsTx(tx: Prisma.TransactionClient, atorId: string, alvoId: string): Promise<void> {
  const ids = [...new Set([atorId, alvoId])].sort();
  await tx.$queryRaw`SELECT id FROM usuario WHERE id = ANY(${ids}) ORDER BY id FOR UPDATE`;
  if ((await tx.usuario.count({ where: { id: atorId, papel: "ADMIN", ativo: true } })) === 0) throw new RecusaAdmin("PAPEL_NAO_PERMITIDO");
}

/** Pós-condição: o CRM nunca fica sem admin ativo. Chamada depois da mudança, dentro da mesma transação. */
export async function garantirAdminAtivoTx(tx: Prisma.TransactionClient): Promise<void> {
  if ((await tx.usuario.count({ where: { papel: "ADMIN", ativo: true } })) === 0) throw new RecusaAdmin("ULTIMO_ADMIN");
}

function resolverTelefone(entrada: string | null | undefined): Resultado<{ telefone: string | null }> {
  if (entrada === undefined || entrada === null || entrada.trim() === "") return { ok: true, telefone: null };
  const t = normalizarTelefoneBr(entrada);
  if (!t) return { ok: false, erro: "TELEFONE_INVALIDO" };
  return { ok: true, telefone: t };
}

type Lado = { area: Area | null; cargos: readonly Cargo[] };

export function formatarLado(l: Lado): string {
  return `${l.area ?? "nenhuma"}[${l.cargos.join(",")}]`;
}

function mesmoLado(a: Lado, b: Lado): boolean {
  return a.area === b.area && a.cargos.length === b.cargos.length && a.cargos.every((c) => b.cargos.includes(c));
}

function ehViolacaoDeUnique(e: unknown, coluna: string): boolean {
  const err = e as { code?: string; meta?: { target?: string[] | string } };
  if (err?.code !== "P2002") return false;
  const alvo = err.meta?.target;
  return Array.isArray(alvo) ? alvo.includes(coluna) : typeof alvo === "string" && alvo.includes(coluna);
}

export type DadosConvite = { nome: string; email: string; papel: Papel; telefone?: string | null; area?: Area | null; cargos?: readonly Cargo[]; areaEntrada?: AreaEntrada | null };

/**
 * Cria o usuário já com o convite pendente (sem senha) e devolve o token em
 * claro UMA vez — ele não é persistido, só o hash.
 *
 * `tx`: grava dentro da transação de quem chama (cadastro único, `./cadastro`). Aí um
 * `{ ok: false }` deixa a transação abortada (o Postgres não segue depois do erro):
 * quem chama tem de desfazer. A auditoria também fica com quem chama, depois do commit.
 */
export async function criarConvite(
  dados: DadosConvite,
  por: Ator,
  tx?: Prisma.TransactionClient,
): Promise<Resultado<{ usuarioId: string; token: string; expiraEm: Date; papel: Papel; area: Area | null; cargos: Cargo[]; areaEntrada: AreaEntrada | null }>> {
  if (!podeAtribuirPapel(por.papel, dados.papel)) return { ok: false, erro: "PAPEL_NAO_PERMITIDO" };
  const email = normalizarEmail(dados.email);
  if (!email) return { ok: false, erro: "EMAIL_INVALIDO" };
  const tel = resolverTelefone(dados.telefone);
  if (!tel.ok) return tel;

  // GAB-82: lado coerente com o papel (vendedor → vendas etc.; ver ./areas).
  const lado = resolverAreaCargos(dados.papel, dados.area ?? null, dados.cargos ?? []);

  const areaEntrada = resolverAreaEntrada(dados.papel, lado.area, dados.areaEntrada ?? null);

  const convite = gerarConvite();
  try {
    const u = await (tx ?? db).usuario.create({
      data: {
        nome: dados.nome.trim(),
        email,
        papel: dados.papel,
        area: lado.area,
        cargos: lado.cargos,
        areaEntrada,
        telefoneWhatsapp: tel.telefone,
        senhaHash: null,
        perfilConfirmadoEm: null, // passa pela tela de primeiro acesso
        conviteTokenHash: convite.hash,
        conviteExpiraEm: convite.expiraEm,
      },
      select: { id: true },
    });
    if (!tx) console.info(`[auditoria] usuario.convidado usuario=${u.id} por=${por.id} papel=${dados.papel} lado=${formatarLado(lado)} entrada=${areaEntrada ?? "nenhuma"}`);
    return { ok: true, usuarioId: u.id, token: convite.token, expiraEm: convite.expiraEm, papel: dados.papel, area: lado.area, cargos: lado.cargos, areaEntrada };
  } catch (e) {
    if (ehViolacaoDeUnique(e, "email")) return { ok: false, erro: "EMAIL_EM_USO" };
    if (ehViolacaoDeUnique(e, "telefone_whatsapp")) return { ok: false, erro: "TELEFONE_EM_USO" };
    throw e;
  }
}

/** Reemite o convite de um usuário que ainda não definiu senha (token antigo morre). */
export async function reemitirConvite(usuarioId: string, por: Ator): Promise<Resultado<{ token: string; expiraEm: Date }>> {
  const u = await db.usuario.findUnique({ where: { id: usuarioId }, select: { papel: true, senhaHash: true } });
  if (!u) return { ok: false, erro: "USUARIO_NAO_ENCONTRADO" };
  if (!podeAtribuirPapel(por.papel, u.papel)) return { ok: false, erro: "PAPEL_NAO_PERMITIDO" };
  if (u.senhaHash !== null) return { ok: false, erro: "CONVITE_INVALIDO" };
  const convite = gerarConvite();
  // `senhaHash: null` no where: se um aceite correu no meio, não reabre a conta.
  const r = await db.usuario.updateMany({
    where: { id: usuarioId, senhaHash: null },
    data: { conviteTokenHash: convite.hash, conviteExpiraEm: convite.expiraEm },
  });
  if (r.count === 0) return { ok: false, erro: "CONVITE_INVALIDO" };
  return { ok: true, token: convite.token, expiraEm: convite.expiraEm };
}

export async function buscarConvite(token: string) {
  if (!/^[0-9a-f]{64}$/.test(token)) return null;
  const u = await db.usuario.findUnique({
    where: { conviteTokenHash: hashToken(token) },
    select: { id: true, nome: true, email: true, conviteExpiraEm: true, ativo: true },
  });
  if (!u || !u.ativo || !conviteEstaValido(u)) return null;
  return u;
}

export async function aceitarConvite(token: string, senha: string): Promise<Resultado<{ usuarioId: string }>> {
  const u = await buscarConvite(token);
  if (!u) return { ok: false, erro: "CONVITE_INVALIDO" };
  if (!senhaAtendeRegras(senha)) return { ok: false, erro: "SENHA_FRACA" };
  const senhaHash = await gerarHashSenha(senha);
  // updateMany com o hash no where: se dois aceites correrem, só um consome o token.
  const r = await db.usuario.updateMany({
    where: { id: u.id, conviteTokenHash: hashToken(token) },
    data: { senhaHash, conviteTokenHash: null, conviteExpiraEm: null },
  });
  if (r.count === 0) return { ok: false, erro: "CONVITE_INVALIDO" };
  return { ok: true, usuarioId: u.id };
}

export async function autenticar(email: string, senha: string): Promise<Resultado<{ usuarioId: string }>> {
  const e = normalizarEmail(email);
  const u = e ? await db.usuario.findUnique({ where: { email: e }, select: { id: true, senhaHash: true, ativo: true } }) : null;
  // Sempre roda a verificação (mesmo com usuário inexistente) para não vazar
  // existência de email pelo tempo de resposta.
  const confere = await verificarSenha(u?.senhaHash ?? null, senha);
  if (!u || !u.ativo || !confere) return { ok: false, erro: "CREDENCIAIS_INVALIDAS" };
  return { ok: true, usuarioId: u.id };
}

export async function atualizarUsuario(
  usuarioId: string,
  dados: { nome?: string; telefone?: string | null; papel?: Papel; ativo?: boolean; area?: Area | null; cargos?: readonly Cargo[]; areaEntrada?: AreaEntrada | null },
  por: Ator,
): Promise<Resultado> {
  const alvo = await db.usuario.findUnique({ where: { id: usuarioId }, select: { id: true, papel: true, ativo: true, area: true, cargos: true, areaEntrada: true } });
  if (!alvo) return { ok: false, erro: "USUARIO_NAO_ENCONTRADO" };
  const ehEu = alvo.id === por.id;

  // GAB-82: lado/cargos se recalculam quando papel, área ou cargos vêm no pedido.
  // Área omitida = mantém a atual, EXCETO quando o papel muda para gestor/admin:
  // aí o lado só existe se vier explícito (nunca herda a área/GP de vendedor).
  // Cargos omitidos = mantém, a não ser que o lado mude (GP de um lado não vira
  // GP do outro sem a gestão dizer) ou o papel vire gestor/admin (GP também só
  // explícito: VENDEDOR(VENDAS,[GP]) → GESTOR com área VENDAS e sem cargos = VENDAS[]).
  const papelFinal = dados.papel ?? alvo.papel;
  const mexeLado = dados.papel !== undefined || dados.area !== undefined || dados.cargos !== undefined;
  const viraLivre = dados.papel !== undefined && dados.papel !== alvo.papel && regraDeArea(dados.papel).tipo === "livre";
  let lado: Lado = { area: alvo.area, cargos: alvo.cargos };
  if (mexeLado) {
    const areaPedida = dados.area !== undefined ? dados.area : viraLivre ? null : alvo.area;
    const cargosPedidos = dados.cargos ?? (viraLivre ? [] : alvo.cargos);
    const tentativa = resolverAreaCargos(papelFinal, areaPedida, cargosPedidos);
    lado = dados.cargos === undefined && tentativa.area !== alvo.area ? { area: tentativa.area, cargos: [] } : tentativa;
  }
  const ladoMudou = !mesmoLado(lado, { area: alvo.area, cargos: alvo.cargos });

  // GAB-97: a área de entrada é da gestão, e quem entra pela própria área não guarda valor.
  const mexeEntrada = mexeLado || dados.areaEntrada !== undefined;
  const entrada = mexeEntrada ? resolverAreaEntrada(papelFinal, lado.area, dados.areaEntrada !== undefined ? dados.areaEntrada : alvo.areaEntrada) : alvo.areaEntrada;
  // O form mostra Geral quando não há valor: editar só o nome reenvia GERAL e não é mudança.
  const entradaMudou = !mesmaAreaEntrada(entrada, alvo.areaEntrada);
  // Quem deixou de usar a coluna fica sem valor, mesmo que ela guardasse GERAL.
  const gravaEntrada = entradaMudou || (entrada === null && alvo.areaEntrada !== null);

  // Exceção (review do PR #47): ADMIN define o próprio lado/cargo — senão o
  // único admin que atua em vendas fica travado (gestor não edita admin).
  // A mudança vai para a auditoria com `por` = o próprio usuário. Papel/ativo
  // reenviados IGUAIS ao atual contam como ausentes; diferentes seguem bloqueados.
  const papelMantido = dados.papel === undefined || dados.papel === alvo.papel;
  const ativoMantido = dados.ativo === undefined || dados.ativo === alvo.ativo;
  const adminNoProprioLado = ehEu && alvo.papel === "ADMIN" && por.papel === "ADMIN" && papelMantido && ativoMantido;
  const soPerfil = (dados.papel === undefined && dados.ativo === undefined && !ladoMudou && !entradaMudou) || adminNoProprioLado;
  // Qualquer um edita o próprio nome/telefone. Fora isso: mexer em alguém exige
  // poder atribuir o papel ATUAL dele (gestor não toca admin) e, se houver
  // mudança de papel, o papel NOVO também; e ninguém se rebaixa/desativa.
  if (!(ehEu && soPerfil)) {
    if (!podeAtribuirPapel(por.papel, alvo.papel)) return { ok: false, erro: "PAPEL_NAO_PERMITIDO" };
    if (dados.papel !== undefined && !podeAtribuirPapel(por.papel, dados.papel)) return { ok: false, erro: "PAPEL_NAO_PERMITIDO" };
    // Cargo dá poder (GP age pelo lado): fora o admin (acima), ninguém mexe no próprio lado/cargo.
    if (ehEu && (dados.ativo === false || (dados.papel !== undefined && dados.papel !== por.papel) || ladoMudou || entradaMudou)) {
      return { ok: false, erro: "NAO_PODE_ALTERAR_A_SI" };
    }
  }

  const tel = dados.telefone !== undefined ? resolverTelefone(dados.telefone) : null;
  if (tel && !tel.ok) return tel;

  try {
    // Tirar o papel de admin ou desativar um admin: trava contra outro admin fazendo o mesmo ao mesmo tempo.
    const tiraAdmin = alvo.papel === "ADMIN" && (dados.ativo === false || (dados.papel !== undefined && dados.papel !== "ADMIN"));
    await db.$transaction(async (tx) => {
      if (tiraAdmin) await travarEntreAdminsTx(tx, por.id, usuarioId);
      // `papel: alvo.papel` no where: se o alvo foi promovido entre a leitura e
      // a escrita, a atualização não acontece (gestor nunca edita admin).
      const r = await tx.usuario.updateMany({
        where: { id: usuarioId, papel: alvo.papel },
        data: {
          ...(dados.nome !== undefined ? { nome: dados.nome.trim() } : {}),
          ...(tel ? { telefoneWhatsapp: tel.telefone } : {}),
          ...(dados.papel !== undefined ? { papel: dados.papel } : {}),
          ...(dados.ativo !== undefined ? { ativo: dados.ativo } : {}),
          ...(ladoMudou ? { area: lado.area, cargos: [...lado.cargos] } : {}),
          ...(gravaEntrada ? { areaEntrada: entrada } : {}),
        },
      });
      if (r.count === 0) throw new ErroConcorrencia();
      // Um nome só: o membro ligado à conta leva o mesmo nome.
      if (dados.nome !== undefined) await tx.membro.updateMany({ where: { usuarioId }, data: { nome: dados.nome.trim() } });
      if (tiraAdmin) await garantirAdminAtivoTx(tx);
      // GAB-87: quem não pode mais segurar a caneta (desativado, mudou de lado, perdeu escrita) a solta.
      if (dados.ativo === false || ladoMudou || (dados.papel !== undefined && dados.papel !== alvo.papel)) await liberarCanetasDe(tx, usuarioId, por.id);
      if (dados.ativo === false) {
        await tx.sessao.deleteMany({ where: { usuarioId } });
        await tx.mcpConexao.deleteMany({ where: { usuarioId } }); // conector MCP (GAB-83)
      }
    });
  } catch (e) {
    if (e instanceof ErroConcorrencia) return { ok: false, erro: "PAPEL_NAO_PERMITIDO" };
    if (e instanceof RecusaAdmin) return { ok: false, erro: e.erro };
    if (ehViolacaoDeUnique(e, "telefone_whatsapp")) return { ok: false, erro: "TELEFONE_EM_USO" };
    throw e;
  }
  if (dados.papel !== undefined && dados.papel !== alvo.papel) {
    console.info(`[auditoria] usuario.papel_alterado usuario=${usuarioId} por=${por.id} de=${alvo.papel} para=${dados.papel}`);
  }
  if (ladoMudou) {
    console.info(
      `[auditoria] usuario.lado_alterado usuario=${usuarioId} por=${por.id}${ehEu ? " proprio=1" : ""} de=${formatarLado({ area: alvo.area, cargos: alvo.cargos })} para=${formatarLado(lado)}`,
    );
  }
  if (entradaMudou) {
    console.info(`[auditoria] usuario.area_entrada_alterada usuario=${usuarioId} por=${por.id}${ehEu ? " proprio=1" : ""} de=${alvo.areaEntrada ?? "nenhuma"} para=${entrada ?? "nenhuma"}`);
  }
  return { ok: true };
}

const SELECT_CONTA_GESTAO = {
  id: true,
  nome: true,
  email: true,
  papel: true,
  area: true,
  cargos: true,
  areaEntrada: true,
  telefoneWhatsapp: true,
  ativo: true,
  senhaHash: true,
  googleSub: true,
  conviteExpiraEm: true,
  criadoEm: true,
  redefinicaoPedidaEm: true,
  redefinicaoExpiraEm: true,
  foto: { select: { atualizadoEm: true } },
} satisfies Prisma.UsuarioSelect;

function paraContaGestao({ senhaHash, googleSub, foto, ...u }: Prisma.UsuarioGetPayload<{ select: typeof SELECT_CONTA_GESTAO }>) {
  return {
    ...u,
    // Quem já entrou com Google não tem convite pendente, mesmo sem senha.
    convitePendente: senhaHash === null && googleSub === null,
    entraComGoogle: googleSub !== null,
    // Sem senha (convite pendente ou só Google): a gestão pode gerar o link para definir senha.
    semSenha: senhaHash === null,
    redefinicaoLinkAtivo: u.redefinicaoExpiraEm !== null && u.redefinicaoExpiraEm.getTime() > Date.now(),
    fotoEm: foto?.atualizadoEm.getTime() ?? null,
  };
}

export async function listarUsuarios() {
  const lista = await db.usuario.findMany({
    orderBy: [{ ativo: "desc" }, { nome: "asc" }],
    select: SELECT_CONTA_GESTAO,
  });
  return lista.map(paraContaGestao);
}

/** A conta de um usuário no mesmo formato da gestão (ficha do membro); null se não existe. */
export async function contaParaGestao(usuarioId: string) {
  const u = await db.usuario.findUnique({ where: { id: usuarioId }, select: SELECT_CONTA_GESTAO });
  return u ? paraContaGestao(u) : null;
}

/** Todas as contas por id, numa consulta só (lista de membros e organograma). */
export async function contasPorId() {
  return new Map((await listarUsuarios()).map((c) => [c.id, c]));
}
