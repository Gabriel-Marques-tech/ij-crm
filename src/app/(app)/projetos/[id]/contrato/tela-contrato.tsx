"use client";

import { useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import type { Area, ParecerRevisao, StatusContrato } from "@prisma/client";
import { cn } from "cn";
import { MensagemErro } from "@/components/erros/mensagem-erro";
import { CAMPO } from "@/components/gg/ui";
import { useAcao } from "@/components/gg/use-acao";
import { Button, buttonVariants } from "@/components/ui/button";
import type { DocumentoDoCard } from "@/lib/contratos/contratos";
import { brl, checklist, reais, ROTULO_METODO, type DadosContrato } from "@/lib/contratos/estruturado";
import type { FalhaUI } from "@/lib/erros/cliente";
import { marcarEnviadoAction, pedirRevisaoAction, responderRevisaoAction, salvarDadosAction, voltarARascunhoAction } from "./actions";
import { CAMPOS_USAR, DadosForm, usarEm } from "./dados-form";
import { LeitorDocumento, ListaDocumentos, VoltarDaLeitura } from "./documentos";
import { FolhaContrato } from "./folha-contrato";

const ROTULO_LADO: Record<Area, string> = { VENDAS: "Vendas", PROJETOS: "Projetos" };

export type RevisaoTela = { lado: Area; parecer: ParecerRevisao; pedido: string | null; pedidoPor: string; pedidoEm: string; respondidoPor: string | null; respondidoEm: string | null; comentario: string | null };

type Props = {
  projetoId: string;
  projeto: string;
  status: StatusContrato;
  versao: number;
  dados: DadosContrato;
  edita: boolean;
  revisa: Record<Area, boolean>;
  revisoes: RevisaoTela[];
  ajuste: { lado: Area; por: string; comentario: string } | null;
  versoes: { numero: number; em: string; autor: string; nota: string | null }[];
  meta: { caneta: string; criadoEm: string; criadoPor: string; enviado: string | null; assinado: string | null };
  documentos: { grupo: string; docs: DocumentoDoCard[] }[];
  diferencas: { texto: string; detalhe: string; ok: boolean }[];
  propostaNumero: number | null;
};

const Ponto = ({ ok, tom }: { ok?: boolean; tom?: "ok" | "warn" | "danger" | "mute" }) => (
  <span aria-hidden className={cn("mt-[5px] size-2 shrink-0 rounded-full", (tom ?? (ok ? "ok" : "warn")) === "ok" ? "bg-success" : tom === "danger" ? "bg-danger" : tom === "mute" ? "bg-fg-faint" : "bg-warn")} />
);

function Caixa({ titulo, children, rotulo }: { titulo?: string; children: ReactNode; rotulo?: string }) {
  return (
    <section className="flex flex-col gap-2 rounded-xl border border-border bg-surface p-3" aria-label={rotulo ?? titulo}>
      {titulo ? <h2 className="eyebrow">{titulo}</h2> : null}
      {children}
    </section>
  );
}

const Linha = ({ k, v, mono }: { k: string; v: ReactNode; mono?: boolean }) => (
  <div className="flex items-baseline justify-between gap-3 text-[13px]">
    <span className="text-fg-mute">{k}</span>
    <b className={cn("min-w-0 truncate text-right font-normal", mono && "font-mono text-xs tabular")}>{v}</b>
  </div>
);

const Fld = ({ k, v, falta }: { k: string; v: string; falta?: boolean }) => (
  <div className="flex flex-col gap-0.5 border-t border-border py-1.5 first:border-t-0">
    <span className="font-mono text-[10.5px] tracking-eyebrow text-fg-mute uppercase">{k}</span>
    <span className={cn("text-[13px] break-words", falta && "text-warn")}>{falta ? "faltando" : v}</span>
  </div>
);

/** Resumo de leitura dos dados (quem não edita, ou fora do rascunho). */
function ResumoDados({ d }: { d: DadosContrato }) {
  const c = d.contratante;
  const total = reais(d.pagamento.valorTotal);
  return (
    <>
      <Fld k="Contratante" v={c.razaoSocial} falta={!c.razaoSocial} />
      <Fld k="CNPJ" v={c.cnpj} falta={!c.cnpj} />
      <Fld k="Representante" v={[c.repNome, c.repCargo].filter(Boolean).join(" · ")} falta={!c.repNome} />
      <Fld k="CPF e RG" v={`${c.repCpf} · ${c.repRg}`} falta={!c.repCpf || !c.repRg} />
      <Fld k="Artefatos" v={`${d.artefatos.length} · ${d.artefatos.map((a) => a.semanas || "?").join(" + ")} semanas`} falta={!d.artefatos.length} />
      <Fld k="Valor e parcelas" v={`${total === null ? "—" : brl(total)} · ${d.pagamento.parcelas.length}x · ${ROTULO_METODO[d.pagamento.metodo]}`} falta={total === null} />
      <Fld k="Multa · juros · suspende" v={`${d.multaAtrasoPct}% · ${d.jurosPct}% a.m. · ${d.suspendeDias} dias`} />
      <Fld k="Ajustes · validação · suporte" v={`${d.rodadasAjuste} por fase · ${d.diasValidacao} dias úteis · ${d.suporteMeses} meses`} />
      <Fld k="Multa rescisória · imagem" v={`${d.multaRescisoriaPct}% · portfólio ${d.usoImagem ? "sim" : "não"}`} />
      <Fld k="Testemunha" v={d.testemunha.nome} falta={!d.testemunha.nome} />
      <Fld k="Data de assinatura" v={d.data.split("-").reverse().join("/")} falta={!d.data} />
    </>
  );
}

/** Marca o contrato assinado com o PDF (rota própria: corpo grande, como o upload de anexos). */
async function enviarAssinado(projetoId: string, arquivo: File): Promise<{ ok?: boolean; erro?: string; ref?: string; parcelas?: number }> {
  try {
    const r = await fetch(`/api/projetos/${encodeURIComponent(projetoId)}/contrato/assinado`, { method: "POST", body: arquivo, headers: { "Content-Type": "application/octet-stream", "X-Nome-Arquivo": encodeURIComponent(arquivo.name) } });
    return (await r.json()) as { ok?: boolean; erro?: string };
  } catch {
    return { erro: "Sem conexão com o servidor. Verifique a rede e tente de novo." };
  }
}

export function TelaContrato(p: Props) {
  const router = useRouter();
  const { pendente, erro, rodar } = useAcao();
  const [dados, setDados] = useState(p.dados);
  const [salvo, setSalvo] = useState(JSON.stringify(p.dados));
  const [doc, setDoc] = useState<DocumentoDoCard | null>(null);
  const [pedindo, setPedindo] = useState(false);
  const [lados, setLados] = useState<Area[]>(["VENDAS", "PROJETOS"]);
  const [mensagem, setMensagem] = useState("");
  const [parecer, setParecer] = useState("");
  const [para, setPara] = useState("");
  const [usar, setUsar] = useState<{ texto: string; campo: string } | null>(null);
  const [assinando, setAssinando] = useState(false);
  const [erroAssinado, setErroAssinado] = useState<FalhaUI | null>(null);
  const arquivo = useRef<HTMLInputElement>(null);

  const rascunho = p.status === "RASCUNHO";
  const editavel = p.edita && rascunho;
  const sujo = JSON.stringify(dados) !== salvo;
  const itens = checklist(dados);
  const pronto = itens.every((i) => i.ok);
  const aprovadas = p.revisoes.filter((r) => r.parecer === "APROVADO").length;
  // Revisão que me cabe: pendente, da versão atual, de um lado que reviso.
  const minhas = p.status === "EM_REVISAO" ? p.revisoes.filter((r) => r.parecer === "PENDENTE" && p.revisa[r.lado]) : [];
  const pdf = `/api/projetos/${p.projetoId}/contrato/pdf`;

  const salvar = (depois?: () => void) =>
    rodar(() => salvarDadosAction(p.projetoId, dados), "salvar o contrato", () => {
      setSalvo(JSON.stringify(dados));
      depois?.();
    });

  async function assinado(f: File | undefined) {
    if (!f) return;
    setAssinando(true);
    const r = await enviarAssinado(p.projetoId, f);
    setAssinando(false);
    if (r.ok) {
      setErroAssinado(null);
      router.refresh();
    } else setErroAssinado(r.erro === "INESPERADO" ? { texto: "Não foi possível marcar o contrato assinado. Erro no servidor.", ref: r.ref } : { texto: r.erro ?? "Falha ao enviar." });
  }

  const statusTexto = editavel ? `editando · v${p.versao} rascunho${sujo ? " · não salvo" : ""}` : p.edita ? `v${p.versao} · ${p.status === "EM_REVISAO" ? "em revisão" : p.status === "ASSINADO" ? "assinado" : "somente leitura"}` : `somente leitura${p.status === "EM_REVISAO" ? " · revisão pedida pelo Adm Fin" : ""}`;

  const esquerda = doc ? (
    <div className="flex min-w-0 flex-col gap-3">
      <LeitorDocumento key={doc.id} doc={doc} fechar={() => setDoc(null)} usar={editavel && doc.tipo !== "PNG" && doc.tipo !== "JPEG" && doc.tipo !== "WEBP" ? (texto) => setUsar({ texto, campo: CAMPOS_USAR[0].k }) : undefined} />
      {usar ? (
        <Caixa titulo="Usar no contrato">
          <p className="line-clamp-3 text-xs text-fg-soft">“{usar.texto}”</p>
          <select className={CAMPO} value={usar.campo} onChange={(e) => setUsar({ ...usar, campo: e.target.value })} aria-label="Campo do contrato">
            {CAMPOS_USAR.map((c) => (
              <option key={c.k} value={c.k}>
                {c.rotulo}
              </option>
            ))}
          </select>
          <div className="flex gap-1.5">
            <Button
              type="button"
              size="sm"
              onClick={() => {
                setDados((d) => usarEm(d, usar.campo, usar.texto));
                setUsar(null);
              }}
            >
              Usar
            </Button>
            <Button type="button" size="sm" variant="outline" onClick={() => setUsar(null)}>
              Cancelar
            </Button>
          </div>
        </Caixa>
      ) : null}
    </div>
  ) : (
    <ListaDocumentos projetoId={p.projetoId} grupos={p.documentos} aberto={null} abrir={setDoc} envia={p.edita || p.revisa.VENDAS || p.revisa.PROJETOS} />
  );

  const direita = (
    <>
      <Caixa rotulo="Ações">
        <a href={pdf} target="_blank" rel="noopener" className={buttonVariants({ variant: "outline", size: "sm", className: "w-full" })}>
          Ver PDF
        </a>
        {editavel ? (
          <>
            {sujo ? (
              <Button type="button" size="sm" variant="outline" disabled={pendente} onClick={() => salvar()}>
                Salvar alterações
              </Button>
            ) : null}
            {!pedindo ? (
              <Button type="button" size="sm" disabled={!pronto || pendente} title={pronto ? undefined : "Resolva “Para ir à assinatura” primeiro."} onClick={() => setPedindo(true)}>
                Pedir revisão…
              </Button>
            ) : (
              <div className="grid gap-2 rounded-lg border border-border p-2 text-[13px]">
                <span className="text-fg-mute">Quem revisa</span>
                {(["VENDAS", "PROJETOS"] as Area[]).map((l) => (
                  <label key={l} className="flex items-center gap-2">
                    <input type="checkbox" checked={lados.includes(l)} onChange={(e) => setLados((x) => (e.target.checked ? [...x, l] : x.filter((y) => y !== l)))} />
                    {ROTULO_LADO[l]} <span className="text-xs text-fg-faint">{l === "VENDAS" ? "GP de vendas ou responsável" : "PM ou GP do projeto"}</span>
                  </label>
                ))}
                <textarea className={`${CAMPO} h-16 py-1.5`} placeholder="Mensagem (opcional)" value={mensagem} onChange={(e) => setMensagem(e.target.value)} />
                <div className="flex gap-1.5">
                  <Button
                    type="button"
                    size="sm"
                    disabled={pendente || lados.length === 0}
                    onClick={() => {
                      const pedir = () => rodar(() => pedirRevisaoAction(p.projetoId, lados, mensagem), "pedir a revisão", () => setPedindo(false));
                      if (sujo) salvar(pedir);
                      else pedir();
                    }}
                  >
                    Pedir revisão
                  </Button>
                  <Button type="button" size="sm" variant="outline" onClick={() => setPedindo(false)}>
                    Cancelar
                  </Button>
                </div>
              </div>
            )}
          </>
        ) : null}
        {p.edita && p.status === "PRONTO_PARA_ASSINATURA" ? (
          <>
            <a href={`${pdf}?baixar=1`} className={buttonVariants({ size: "sm", className: "w-full" })}>
              Baixar PDF final (v{p.versao})
            </a>
            <input className={CAMPO} placeholder="Enviado para (e-mail, canal…)" value={para} onChange={(e) => setPara(e.target.value)} />
            <Button type="button" size="sm" variant="outline" disabled={pendente} onClick={() => rodar(() => marcarEnviadoAction(p.projetoId, para), "marcar como enviado")}>
              Marcar como enviado
            </Button>
          </>
        ) : null}
        {p.edita && (p.status === "PRONTO_PARA_ASSINATURA" || p.status === "ENVIADO") ? (
          <>
            {p.status === "ENVIADO" ? (
              <a href={`${pdf}?baixar=1`} className={buttonVariants({ variant: "outline", size: "sm", className: "w-full" })}>
                Baixar PDF final (v{p.versao})
              </a>
            ) : null}
            <Button type="button" size="sm" disabled={assinando} onClick={() => arquivo.current?.click()}>
              {assinando ? "Enviando…" : "Contrato assinado…"}
            </Button>
            <input ref={arquivo} type="file" accept=".pdf,application/pdf" hidden onChange={(e) => void assinado(e.target.files?.[0])} />
            <p className="text-xs text-fg-faint">Escolha o PDF assinado: ele vira anexo do card, o card vai a Ganho e as parcelas entram no Financeiro.</p>
            <MensagemErro falha={erroAssinado} />
          </>
        ) : null}
        {p.edita && ["EM_REVISAO", "PRONTO_PARA_ASSINATURA", "ENVIADO"].includes(p.status) ? (
          <Button type="button" size="sm" variant="ghost" disabled={pendente} onClick={() => rodar(() => voltarARascunhoAction(p.projetoId), "voltar a rascunho")}>
            Voltar a rascunho (v{p.versao + 1})
          </Button>
        ) : null}
        <MensagemErro falha={erro} />
      </Caixa>

      {minhas.map((r) => (
        <Caixa key={r.lado} titulo={`Sua revisão · ${ROTULO_LADO[r.lado]}`}>
          <p className="text-xs text-fg-faint">
            Pedida por {r.pedidoPor} em {r.pedidoEm}
            {r.pedido ? `: “${r.pedido}”` : "."}
          </p>
          <textarea className={`${CAMPO} h-20 py-1.5`} aria-label="Parecer" placeholder="Comentário (obrigatório para pedir ajuste)" value={parecer} onChange={(e) => setParecer(e.target.value)} />
          <div className="flex gap-1.5">
            <Button type="button" size="sm" disabled={pendente} onClick={() => rodar(() => responderRevisaoAction(p.projetoId, r.lado, true, parecer), "aprovar o contrato", () => setParecer(""))}>
              Aprovar
            </Button>
            <Button type="button" size="sm" variant="outline" disabled={pendente || !parecer.trim()} onClick={() => rodar(() => responderRevisaoAction(p.projetoId, r.lado, false, parecer), "pedir ajuste", () => setParecer(""))}>
              Pedir ajuste
            </Button>
          </div>
        </Caixa>
      ))}

      {!p.edita && p.diferencas.length ? (
        <Caixa titulo={`Diferenças da proposta${p.propostaNumero ? ` v${p.propostaNumero}` : ""}`}>
          {p.diferencas.map((x) => (
            <div key={x.texto} className="flex gap-2 text-[13px]">
              <Ponto ok={x.ok} />
              <span>
                {x.texto}
                <small className="block font-mono text-[11.5px] text-fg-faint">{x.ok ? "igual à proposta" : x.detalhe}</small>
              </span>
            </div>
          ))}
        </Caixa>
      ) : null}

      <Caixa titulo="Contrato">
        <Linha k="Com a caneta" v={p.meta.caneta} />
        <Linha k="Lado" v="Adm Fin" />
        <Linha k="Modelo" v="Prestação de serviços v2026" />
        <Linha k="Criado em" v={p.meta.criadoEm} mono />
        {p.meta.enviado ? <Linha k="Enviado" v={p.meta.enviado} mono /> : null}
        {p.meta.assinado ? <Linha k="Assinado" v={p.meta.assinado} mono /> : null}
        <p className="text-xs text-fg-faint">Só o Adm Fin edita. Vendas e Projetos leem e aprovam quando a revisão é pedida.</p>
      </Caixa>

      {p.ajuste ? (
        <Caixa titulo="Ajuste pedido">
          <p className="text-[13px] break-words">
            {ROTULO_LADO[p.ajuste.lado]} ({p.ajuste.por}): “{p.ajuste.comentario}”
          </p>
        </Caixa>
      ) : null}

      <Caixa titulo="Dados do contrato">{editavel ? <DadosForm d={dados} mudar={setDados} /> : <ResumoDados d={dados} />}</Caixa>

      <Caixa titulo="Revisão">
        {p.revisoes.length === 0 ? <p className="text-xs text-fg-faint">Ainda não pedida nesta versão.</p> : null}
        {p.revisoes.map((r) => (
          <div key={r.lado} className="flex gap-2 border-t border-border pt-1.5 text-[13px] first-of-type:border-t-0 first-of-type:pt-0">
            <Ponto tom={r.parecer === "APROVADO" ? "ok" : r.parecer === "AJUSTE" ? "danger" : "warn"} />
            <span className="min-w-0">
              {ROTULO_LADO[r.lado]}
              {p.revisa[r.lado] && r.parecer === "PENDENTE" ? " · você" : ""}
              <small className="block text-xs break-words text-fg-faint">
                {r.parecer === "PENDENTE" ? `pendente · pedida em ${r.pedidoEm}` : `${r.parecer === "APROVADO" ? "aprovou" : "pediu ajuste"} · ${r.respondidoPor ?? ""} · ${r.respondidoEm ?? ""}`}
                {r.comentario ? ` · “${r.comentario}”` : ""}
              </small>
            </span>
          </div>
        ))}
      </Caixa>

      <Caixa titulo="Para ir à assinatura">
        {itens.map((i) => (
          <div key={i.chave} className="flex items-start gap-2 text-[13px]">
            <Ponto ok={i.ok} />
            <span className="min-w-0 flex-1">{i.texto}</span>
            {i.detalhe ? <span className="font-mono text-xs text-fg-mute">{i.detalhe}</span> : null}
          </div>
        ))}
        <div className="flex items-start gap-2 text-[13px]">
          <Ponto ok={p.revisoes.length > 0 && aprovadas === p.revisoes.length} />
          <span className="flex-1">Revisões aprovadas</span>
          <span className="font-mono text-xs text-fg-mute">
            {aprovadas} de {p.revisoes.length}
          </span>
        </div>
      </Caixa>

      <Caixa titulo="Versões">
        <Linha k={`v${p.versao} · ${rascunho ? "rascunho" : "atual"}`} v="" />
        {p.versoes
          .filter((v) => v.numero !== p.versao || rascunho)
          .map((v) => (
            <Linha key={v.numero} k={`v${v.numero} · enviada à revisão`} v={v.em} mono />
          ))}
        {p.versoes.length === 0 ? <p className="text-xs text-fg-faint">v1 gerada do card e da proposta.</p> : null}
      </Caixa>
    </>
  );

  return (
    <div className="space-y-3">
      {doc ? <VoltarDaLeitura fechar={() => setDoc(null)} /> : null}
      <div className={cn("grid grid-cols-1 gap-5", doc ? "lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_clamp(220px,21vw,290px)]" : "lg:grid-cols-[clamp(180px,18vw,250px)_minmax(0,700px)_clamp(220px,21vw,290px)] lg:justify-center")}>
        <div className="order-2 min-w-0 lg:order-1">{esquerda}</div>
        <div className="order-1 flex min-w-0 flex-col gap-2.5 lg:order-2">
          <div className="sticky top-14 z-[5] flex items-center gap-2 rounded-[10px] border border-border bg-surface p-1 pl-2">
            <span className="font-mono text-[11px] text-fg-faint">{statusTexto}</span>
          </div>
          <FolhaContrato dados={dados} projeto={p.projeto} />
        </div>
        <aside className="order-3 min-w-0 space-y-3 lg:sticky lg:top-[4.5rem] lg:max-h-[calc(100vh-5.5rem)] lg:self-start lg:overflow-y-auto">{direita}</aside>
      </div>
    </div>
  );
}
