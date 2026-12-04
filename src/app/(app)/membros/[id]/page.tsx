import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { Avatar } from "@/components/avatar";
import { Chip, Painel, diaBR } from "@/components/gg/ui";
import { temPapelMinimo } from "@/lib/auth/papeis";
import { exigirUsuario } from "@/lib/auth/atual";
import { cargosDe, ROTULO_AREA, ROTULO_AREA_ENTRADA } from "@/lib/auth/areas";
import { areaDeEntrada } from "@/lib/auth/visibilidade";
import { etiquetasDaConta } from "@/lib/auth/situacao-conta";
import { ocupacoesPorConta, opcoesDePosicao } from "@/lib/auth/cadastro";
import { contaParaGestao } from "@/lib/auth/usuarios";
import { db } from "@/lib/db";
import { contaDaDerivacao, contaDifere, descreverConta, LIMITE_DEMANDA, type Derivado, ROTULO_CATEGORIA, ROTULO_FUNCAO, ROTULO_STATUS_MEMBRO, semestreDe, vigente } from "@/lib/gg/modelo";
import { carregarBase, derivadoDe, ehEditorGG, historicoDe, lideresDe, type BaseOrg } from "@/lib/gg/organizacao";
import { HREF_MEMBROS, veFichaCompleta } from "@/lib/gg/membros";
import { listarAusencias, saldoDemandas } from "@/lib/gg/rotina";
import { diaEmFuso } from "@/lib/projetos/aging";
import { projetosDe } from "@/lib/projetos/equipe";
import { EditarMembro, PeriodoIj } from "./acoes-ficha";
import { PosicoesAtuais, podePosicoesDaConta } from "./posicoes-atuais";
import { ContaNoCrm, type VisaoConta } from "./conta-no-crm";

export const metadata = { title: "Ficha do membro" };
const TOM_STATUS = { ATIVO: "ok", AFASTADO: "aviso", INATIVO: "perigo", NAO_INFORMADO: "neutro" } as const;

/**
 * Ficha do membro (GAB-106: veio de `/gg/membros/[id]`). Todo usuário logado abre; a ficha inteira
 * (e-mail, conta do CRM, períodos, projetos, demandas, faltas, histórico) é de quem edita G&G, da
 * gestão e da própria pessoa (`veFichaCompleta`). Os demais veem nome, área, cargo e status.
 */

// Posição, área ou cargo desativados saem da base (`carregarBase`): a ficha mostra o que der, sem quebrar.
function nomeDaPosicao(base: BaseOrg, pid: string): string {
  return base.posicoes.find((x) => x.id === pid)?.nome ?? "Posição desativada";
}

/** "Área · Cargo · categoria", tolerante a posição/área/cargo fora da base. */
function rotuloDaPosicao(base: BaseOrg, pid: string): string {
  const p = base.posicoes.find((x) => x.id === pid);
  if (!p) return "Posição desativada";
  const c = base.cargos.find((x) => x.id === p.cargoId);
  const area = base.areas.find((a) => a.id === p.areaId)?.nome ?? "Área desativada";
  return c ? `${area} · ${c.nome} · ${ROTULO_CATEGORIA[c.categoria]}` : `${area} · ${p.nome}`;
}

/** O que o organograma sugere para a conta, em uma linha. */
function sugestaoDe(d: Derivado): { sugestao: string; contaSugerida: string } {
  const derivada = contaDaDerivacao(d);
  const contaSugerida = derivada ? descreverConta(derivada) : "";
  if (d.conflito) return { sugestao: `duas áreas (${d.conflito.map((a) => ROTULO_AREA[a]).join(" e ")}): marque a posição principal`, contaSugerida };
  return { sugestao: d.papel ? contaSugerida : "sem posição: nada a sugerir", contaSugerida };
}

export default async function FichaPage({ params }: { params: Promise<{ id: string }> }) {
  const ator = await exigirUsuario();
  const { id } = await params;
  const base = await carregarBase();
  const editor = await ehEditorGG(ator, base);
  const m = base.membros.find((x) => x.id === id);
  if (!m) notFound();
  const gestao = temPapelMinimo(ator.papel, "GESTOR");
  if (!veFichaCompleta(ator, m, editor)) return <FichaResumida base={base} membroId={id} />;
  // A conta completa (WhatsApp, pedido de senha, convite) só é lida para a gestão; os demais, só o resumo.
  const [conta, contaGestao, hist, projetos, saldo, faltas, responsavelDe] = await Promise.all([
    m.usuarioId && !gestao ? db.usuario.findUnique({ where: { id: m.usuarioId }, select: { papel: true, area: true, cargos: true, ativo: true, senhaHash: true, googleSub: true } }) : null,
    m.usuarioId && gestao ? contaParaGestao(m.usuarioId) : null,
    historicoDe(id),
    m.usuarioId ? projetosDe(m.usuarioId) : [],
    saldoDemandas(id),
    m.usuarioId === ator.id || editor || gestao ? listarAusencias(ator).then((as) => as.filter((a) => a.membroId === id)) : null,
    m.usuarioId && m.status === "INATIVO" ? Promise.all([db.projeto.count({ where: { responsavelId: m.usuarioId, deletadoEm: null } }), db.tarefa.count({ where: { responsavelId: m.usuarioId, deletadoEm: null, status: { notIn: ["FEITA", "CANCELADA"] } } })]) : null,
  ]);
  const ocs = base.ocupacoes.filter((o) => o.membroId === id);
  const atuais = ocs.filter((o) => vigente(o, base.hoje));
  const encerradas = ocs.filter((o) => !o.invalidadoEm && !vigente(o, base.hoje));
  const invalidas = ocs.filter((o) => o.invalidadoEm);
  const vincs = base.vinculos.filter((v) => v.membroId === id);
  const d = derivadoDe(base, id);
  const lideres = lideresDe(base, id);
  const nomePos = (pid: string) => nomeDaPosicao(base, pid);
  const rotuloPos = (pid: string) => rotuloDaPosicao(base, pid);
  const semestre = semestreDe(base.hoje);
  const { sugestao, contaSugerida } = sugestaoDe(d);
  const podeNaConta = podePosicoesDaConta(ator, contaGestao);
  const opcoes = podeNaConta ? opcoesDePosicao(base) : { areas: [], temAreaGG: false };
  const visaoConta: VisaoConta = gestao
    ? {
        nivel: "gestao",
        conta: contaGestao
          ? {
              id: contaGestao.id,
              nome: contaGestao.nome,
              papel: contaGestao.papel,
              area: contaGestao.area,
              cargos: contaGestao.cargos,
              telefoneWhatsapp: contaGestao.telefoneWhatsapp,
              ativo: contaGestao.ativo,
              convitePendente: contaGestao.convitePendente,
              entraComGoogle: contaGestao.entraComGoogle,
              semSenha: contaGestao.semSenha,
              etiquetas: etiquetasDaConta(contaGestao),
            }
          : null,
        ator: { id: ator.id, papel: ator.papel },
        membro: { id: m.id, nome: m.nome, temEmail: !!m.email, inativo: m.status === "INATIVO" },
        sugestao,
        difere: contaGestao ? contaDifere(contaGestao, d) : false,
        contaSugerida,
        entraEm: contaGestao ? ROTULO_AREA_ENTRADA[areaDeEntrada(contaGestao)] : null,
        desligado: m.status === "INATIVO" ? { cards: responsavelDe?.[0] ?? 0, tarefas: responsavelDe?.[1] ?? 0 } : null,
      }
    : {
        nivel: "resumo",
        temConta: !!conta,
        convitePendente: !!conta && !conta.senhaHash && !conta.googleSub,
        contaAtiva: !!conta?.ativo,
        sugestao,
        temEmail: !!m.email,
        // Só as strings e os sinais prontos: nada de WhatsApp, pedido de senha ou link chega ao cliente.
        contaAtual: conta ? descreverConta({ papel: conta.papel, area: conta.area, cargos: cargosDe(conta) }) : null,
        difere: conta ? contaDifere(conta, d) : false,
        desligado: m.status === "INATIVO" ? { cards: responsavelDe?.[0] ?? 0, tarefas: responsavelDe?.[1] ?? 0 } : null,
      };

  return (
    <div className="space-y-5">
      <Link href={HREF_MEMBROS} className="inline-flex items-center gap-1.5 font-mono text-xs text-fg-mute hover:text-foreground">
        <ArrowLeft className="size-3.5" /> Membros
      </Link>
      <header className="flex flex-wrap items-center gap-4">
        <Avatar nome={m.nome} usuarioId={m.usuarioId ?? m.id} fotoEm={null} className="size-12 text-sm" />
        <div className="min-w-0 flex-1">
          <p className="eyebrow mb-1">membros · ficha</p>
          <h1 className="text-2xl font-semibold tracking-tight">{m.nome}</h1>
          <p className="font-mono text-xs text-fg-faint">{m.email ?? "sem e-mail"}</p>
        </div>
        <Chip tom={TOM_STATUS[m.status]}>{ROTULO_STATUS_MEMBRO[m.status]}</Chip>
        {editor ? <EditarMembro membro={m} /> : null}
      </header>
      {lideres.length ? <p className="text-sm text-fg-mute">Liderança: {lideres.map((l) => l.nome).join(", ")}</p> : null}

      <ContaNoCrm visao={visaoConta} />

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <Painel titulo="Posições atuais" contagem={atuais.length}>
          <PosicoesAtuais
            linhas={atuais.map((o) => ({ ocupacaoId: o.id, posicaoId: o.posicaoId, nome: nomePos(o.posicaoId), rotulo: rotuloPos(o.posicaoId), principal: o.principal, inicio: o.inicio ? diaBR(o.inicio) : "início ?" }))}
            membroNome={m.nome}
            posicoes={base.posicoes.map((p) => ({ id: p.id, nome: p.nome }))}
            hoje={base.hoje}
            editor={editor}
            podeNaConta={podeNaConta}
            contaId={contaGestao?.id ?? null}
            ocupacoes={contaGestao ? (ocupacoesPorConta(base)[contaGestao.id] ?? []) : []}
            areas={opcoes.areas}
            temAreaGG={opcoes.temAreaGG}
          />
        </Painel>

        <Painel titulo="Projetos (equipe)" contagem={projetos.length}>
          <ul className="divide-y divide-border/60 text-sm">
            {projetos.map((p) => (
              <li key={`${p.projetoId}-${p.inicio}`} className="flex items-center gap-3 px-4 py-2.5">
                <Link href={`/projetos/${p.projetoId}/equipe`} className="min-w-0 flex-1 truncate hover:underline">
                  {p.titulo}
                </Link>
                <Chip tom={p.aberto ? "azul" : "neutro"}>{ROTULO_FUNCAO[p.funcao]}</Chip>
                <span className="font-mono text-xs text-fg-faint">
                  {diaBR(p.inicio)} → {p.fim ? diaBR(p.fim) : "hoje"}
                </span>
              </li>
            ))}
            {!projetos.length ? <li className="px-4 py-3 text-fg-faint">{m.usuarioId ? "Ainda não está na equipe de nenhum projeto." : "Sem conta no CRM: não entra em equipes."}</li> : null}
          </ul>
        </Painel>

        {encerradas.length || invalidas.length ? (
          <Painel titulo="Trajetória">
            <ul className="divide-y divide-border/60 text-sm">
              {encerradas.map((o) => (
                <li key={o.id} className="flex items-center gap-3 px-4 py-2.5">
                  <span className="min-w-0 flex-1">
                    {nomePos(o.posicaoId)}
                    <span className="block text-xs text-fg-faint">{rotuloPos(o.posicaoId)}</span>
                  </span>
                  <span className="font-mono text-xs text-fg-mute">
                    {o.inicio ? diaBR(o.inicio) : "?"} → {diaBR(o.fim)}
                  </span>
                </li>
              ))}
              {invalidas.map((o) => (
                <li key={o.id} className="flex items-center gap-3 px-4 py-2.5 opacity-70">
                  <span className="min-w-0 flex-1">
                    <span className="line-through">{nomePos(o.posicaoId)}</span> <Chip>retirada por erro</Chip>
                    <span className="block text-xs text-fg-faint">{o.motivoInvalidacao}</span>
                  </span>
                </li>
              ))}
            </ul>
          </Painel>
        ) : null}

        <Painel titulo="Períodos na IJ" acoes={editor ? <PeriodoIj membroId={id} aberto={vincs.some((v) => !v.saida)} hoje={base.hoje} /> : null}>
          <ul className="divide-y divide-border/60 text-sm">
            {vincs.map((v) => (
              <li key={v.id} className="flex items-center gap-3 px-4 py-2.5">
                <span className="flex-1">{v.saida ? "Período encerrado" : "Na IJ"}</span>
                <span className="font-mono text-xs text-fg-soft">
                  {v.entrada ? diaBR(v.entrada) : "entrada não informada"} → {v.saida ? diaBR(v.saida) : "hoje"}
                </span>
              </li>
            ))}
            {!vincs.length ? <li className="px-4 py-3 text-fg-faint">Nenhum período registrado.</li> : null}
          </ul>
          {m.status === "INATIVO" && atuais.length ? <p className="border-t border-border px-4 py-2.5 text-xs text-warn">Desligado com posição aberta: encerre as posições no menu ⋯ (o status não fecha nada sozinho).</p> : null}
        </Painel>

        <Painel titulo={`Demandas em ${semestre}`}>
          <div className="flex flex-wrap gap-6 px-4 py-3 text-sm">
            {(["ROSA", "AZUL"] as const).map((t) => (
              <span key={t} className="flex items-center gap-2">
                {t === "ROSA" ? "Rosas" : "Azuis"}
                <span className="flex gap-1" aria-label={`${saldo[t]} de ${LIMITE_DEMANDA[t]}`}>
                  {Array.from({ length: LIMITE_DEMANDA[t] }, (_, i) => (
                    <i key={i} className={`size-3 rounded-[3px] border ${i < saldo[t] ? (t === "ROSA" ? "border-pink-400 bg-pink-400" : "border-chart-4 bg-chart-4") : "border-border-strong"}`} />
                  ))}
                </span>
                <span className="font-mono text-xs text-fg-faint">
                  {saldo[t]}/{LIMITE_DEMANDA[t]}
                </span>
              </span>
            ))}
            <Link href="/gg/demandas" className="ml-auto text-xs text-fg-mute underline">
              ver demandas
            </Link>
          </div>
        </Painel>

        {faltas ? (
          <Painel titulo="Faltas registradas" contagem={faltas.length}>
            <ul className="divide-y divide-border/60 text-sm">
              {faltas.map((a) => (
                <li key={a.id} className="flex items-center gap-3 px-4 py-2.5">
                  <span className="flex-1">{a.evento}</span>
                  <Chip tom={a.justificada ? "ok" : "aviso"}>{a.justificada ? "justificada" : "não justificada"}</Chip>
                  <span className="font-mono text-xs text-fg-faint">{diaBR(a.data)}</span>
                </li>
              ))}
              {!faltas.length ? <li className="px-4 py-3 text-fg-faint">Nenhuma falta registrada.</li> : null}
            </ul>
          </Painel>
        ) : null}
      </div>

      <Painel titulo="Histórico" contagem={hist.length}>
        <ul className="divide-y divide-border/60 text-sm">
          {hist.map((h) => (
            <li key={h.id} className="grid grid-cols-[6.5rem_1fr] gap-3 px-4 py-2">
              <span className="font-mono text-xs text-fg-faint">{diaBR(diaEmFuso(new Date(h.em)))}</span>
              <span>
                {h.evento} {h.autor ? <span className="text-fg-faint">· {h.autor}</span> : null}
              </span>
            </li>
          ))}
          {!hist.length ? <li className="px-4 py-3 text-fg-faint">Sem eventos.</li> : null}
        </ul>
      </Painel>
    </div>
  );
}

/** Ficha para quem não edita G&G nem é da gestão: nome, posições (área e cargo), liderança e status. */
function FichaResumida({ base, membroId }: { base: Awaited<ReturnType<typeof carregarBase>>; membroId: string }) {
  const m = base.membros.find((x) => x.id === membroId)!;
  const atuais = base.ocupacoes.filter((o) => o.membroId === membroId && vigente(o, base.hoje));
  const lideres = lideresDe(base, membroId);
  return (
    <div className="space-y-5">
      <Link href={HREF_MEMBROS} className="inline-flex items-center gap-1.5 font-mono text-xs text-fg-mute hover:text-foreground">
        <ArrowLeft className="size-3.5" /> Membros
      </Link>
      <header className="flex flex-wrap items-center gap-4">
        <Avatar nome={m.nome} usuarioId={m.usuarioId ?? m.id} fotoEm={null} className="size-12 text-sm" />
        <div className="min-w-0 flex-1">
          <p className="eyebrow mb-1">membros · ficha</p>
          <h1 className="text-2xl font-semibold tracking-tight">{m.nome}</h1>
        </div>
        <Chip tom={TOM_STATUS[m.status]}>{ROTULO_STATUS_MEMBRO[m.status]}</Chip>
      </header>
      {lideres.length ? <p className="text-sm text-fg-mute">Liderança: {lideres.map((l) => l.nome).join(", ")}</p> : null}
      <Painel titulo="Posições atuais" contagem={atuais.length}>
        <ul className="divide-y divide-border/60">
          {atuais.map((o) => {
            return (
              <li key={o.id} className="px-4 py-3 text-sm">
                {nomeDaPosicao(base, o.posicaoId)} {o.principal ? <Chip tom="gg">principal</Chip> : null}
                <span className="block text-xs text-fg-faint">{rotuloDaPosicao(base, o.posicaoId)}</span>
              </li>
            );
          })}
          {!atuais.length ? <li className="px-4 py-3 text-sm text-fg-faint">Sem posição atual.</li> : null}
        </ul>
      </Painel>
      <p className="text-xs text-fg-faint">Contato, histórico e vínculos ficam com Gente &amp; Gestão e a gestão.</p>
    </div>
  );
}
