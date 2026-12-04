import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { EstadoVazio } from "@/components/estado-vazio";
import { MarcarQuadroAtivo } from "@/components/shell/quadro-ativo";
import { acessoAdmFin } from "@/lib/admfin/acesso";
import { exigirUsuario } from "@/lib/auth/atual";
import { acessoAoContrato, documentosDoCard, obterContrato, propostaDoContrato, revisoesAtuais } from "@/lib/contratos/contratos";
import { lerDados } from "@/lib/contratos/estruturado";
import { diferencasDaProposta } from "@/lib/contratos/prefill";
import { db } from "@/lib/db";
import { formatarDataHora } from "@/lib/projetos/formatar";
import { arimo, poppins } from "../proposta/fontes-folha";
import { CriarContrato } from "./criar-contrato";
import { StatusContratoBadge } from "./status-contrato";
import { TelaContrato } from "./tela-contrato";

export const metadata = { title: "Contrato" };

const DIA = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "America/Sao_Paulo" });

/**
 * Contrato do Projeto (Adm Fin): a tela da proposta em três colunas — documentos do card à
 * esquerda (com o leitor), a folha do modelo no centro e ações/dados à direita. Só o Adm Fin
 * edita; Vendas e Projetos leem e, quando a revisão é pedida, aprovam ou pedem ajuste.
 */
export default async function ContratoPage({ params }: { params: Promise<{ id: string }> }) {
  const eu = await exigirUsuario();
  const { id } = await params;
  const acesso = await acessoAoContrato(eu, id);
  if (!acesso) notFound();
  if (!acesso.le) redirect("/403");
  const projeto = await db.projeto.findFirst({ where: { id, deletadoEm: null }, select: { id: true, titulo: true, fase: { select: { nome: true } }, pipeline: { select: { chave: true, nome: true } } } });
  if (!projeto) notFound();
  const [contrato, adm] = await Promise.all([obterContrato(id), acessoAdmFin(eu)]);

  const voltar = adm.le ? { href: "/adm-fin/contratos", texto: "Contratos" } : { href: `/projetos/${id}`, texto: projeto.titulo };
  const cabecalho = (
    <>
      <MarcarQuadroAtivo quadro={projeto.pipeline.chave} />
      <Link href={voltar.href} className="mb-4 inline-flex items-center gap-1.5 font-mono text-xs text-fg-mute hover:text-foreground">
        <ArrowLeft className="size-3.5" /> {voltar.texto}
      </Link>
      <header className="mb-4 flex flex-wrap items-end gap-x-4 gap-y-2">
        <div className="min-w-0">
          <p className="eyebrow mb-1">
            contrato · {projeto.pipeline.nome} · {projeto.fase.nome}
          </p>
          <h1 className="text-2xl font-semibold tracking-tight break-words">{projeto.titulo}</h1>
        </div>
        {contrato ? <StatusContratoBadge status={contrato.status} className="mb-1 text-[11px]" /> : null}
      </header>
    </>
  );

  if (!contrato) {
    return (
      <>
        {cabecalho}
        <section className="rounded-xl border border-border bg-surface p-4">
          <EstadoVazio
            mascote="notebook"
            titulo="Este projeto ainda não tem contrato"
            texto={acesso.edita ? "Monte o contrato a partir do modelo: os dados da empresa, do contato e da proposta já entram preenchidos." : "O Adm Fin monta o contrato a partir do modelo; você vê aqui quando ele existir."}
            acao={acesso.edita ? <CriarContrato projetoId={id} /> : undefined}
          />
        </section>
      </>
    );
  }

  const [documentos, proposta] = await Promise.all([documentosDoCard(id), propostaDoContrato(id)]);
  const dados = lerDados(contrato.estruturado);
  const atuais = revisoesAtuais(contrato);
  const revisoes = atuais.map((r) => ({
    lado: r.lado,
    parecer: r.parecer,
    pedido: r.pedido,
    pedidoPor: r.pedidoPor.nome,
    pedidoEm: formatarDataHora(r.pedidoEm),
    respondidoPor: r.respondidoPor?.nome ?? null,
    respondidoEm: r.respondidoEm ? formatarDataHora(r.respondidoEm) : null,
    comentario: r.comentario,
  }));
  // O último parecer de ajuste (versão anterior), para quem volta a editar saber o que mudar.
  const ajuste = contrato.status === "RASCUNHO" ? contrato.revisoes.find((r) => r.versao === contrato.versao - 1 && r.parecer === "AJUSTE") : undefined;

  return (
    <>
      {cabecalho}
      <div className={`${arimo.variable} ${poppins.variable}`}>
        <TelaContrato
          key={`${contrato.status}:${contrato.versao}`}
          projetoId={id}
          projeto={projeto.titulo}
          status={contrato.status}
          versao={contrato.versao}
          dados={dados}
          edita={acesso.edita}
          revisa={acesso.revisa}
          revisoes={revisoes}
          ajuste={ajuste ? { lado: ajuste.lado, por: ajuste.respondidoPor?.nome ?? "—", comentario: ajuste.comentario ?? "" } : null}
          versoes={contrato.versoes.map((v) => ({ numero: v.numero, em: formatarDataHora(v.criadoEm), autor: v.autor.nome, nota: v.nota }))}
          meta={{
            caneta: contrato.caneta ? (contrato.caneta.id === eu.id ? "Você" : contrato.caneta.nome) : "—",
            criadoEm: DIA.format(contrato.criadoEm),
            criadoPor: contrato.criadoPor.nome,
            enviado: contrato.enviadoEm ? `${formatarDataHora(contrato.enviadoEm)}${contrato.enviadoPara ? ` para ${contrato.enviadoPara}` : ""}` : null,
            assinado: contrato.assinadoEm ? formatarDataHora(contrato.assinadoEm) : null,
          }}
          documentos={documentos}
          diferencas={diferencasDaProposta(dados, proposta?.estruturado ?? null)}
          propostaNumero={proposta?.numero ?? null}
        />
      </div>
    </>
  );
}
