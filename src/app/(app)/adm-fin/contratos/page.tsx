import Link from "next/link";
import { cn } from "cn";
import { Tabela, TD, TDN } from "@/components/painel/secoes";
import { PageHeader } from "@/components/shell/page-header";
import { listarContratos } from "@/lib/contratos/contratos";
import { lerDados, reais } from "@/lib/contratos/estruturado";
import { nomeExibido } from "@/lib/entidades/vinculo";
import { StatusContratoBadge } from "../../projetos/[id]/contrato/status-contrato";

export const metadata = { title: "Contratos" };

const FILTROS = [
  { k: "andamento", rotulo: "Em andamento" },
  { k: "assinados", rotulo: "Assinados" },
  { k: "todos", rotulo: "Todos" },
] as const;

const BRL = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const HORA = new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" });
const DIA = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", timeZone: "America/Sao_Paulo" });

function quando(d: Date, agora: Date): string {
  const chave = (x: Date) => DIA.format(x);
  if (chave(d) === chave(agora)) return `hoje ${HORA.format(d)}`;
  if (chave(d) === chave(new Date(agora.getTime() - 86_400_000))) return "ontem";
  return DIA.format(d);
}

/** Contratos do Adm Fin: todo card em Montando contrato (ou além, em Vendas) e todo card com contrato. O acesso vem do layout. */
export default async function ContratosPage({ searchParams }: { searchParams: Promise<{ f?: string }> }) {
  const pedido = (await searchParams).f;
  const f = FILTROS.some((x) => x.k === pedido) ? pedido! : "andamento";
  const agora = new Date();
  const todos = await listarContratos();
  const linhas = todos.filter((p) => (f === "todos" ? true : f === "assinados" ? p.contrato?.status === "ASSINADO" : p.contrato?.status !== "ASSINADO"));
  return (
    <>
      <PageHeader
        eyebrow="Adm Fin · Contratos"
        title="Contratos"
        description="Todo card que chegou em Montando contrato. Só o Adm Fin escreve; Vendas e Projetos revisam quando o Adm Fin pede."
        actions={
          <nav className="flex rounded-[10px] border border-border bg-surface p-1 text-sm" aria-label="Filtro">
            {FILTROS.map((x) => (
              <Link key={x.k} href={`/adm-fin/contratos?f=${x.k}`} aria-current={f === x.k ? "page" : undefined} className={cn("rounded-md px-3 py-1", f === x.k ? "bg-muted text-foreground" : "text-fg-mute hover:text-foreground")}>
                {x.rotulo}
              </Link>
            ))}
          </nav>
        }
      />
      <Tabela minimo="52rem" cabecalho={[{ rotulo: "Projeto" }, { rotulo: "Status" }, { rotulo: "Revisão" }, { rotulo: "Com a caneta" }, { rotulo: "Valor", numerica: true }, { rotulo: "Atualizado" }]}>
        {linhas.map((p) => {
          const c = p.contrato;
          const revs = c ? c.revisoes.filter((r) => r.versao === c.versao) : [];
          const valor = (c && reais(lerDados(c.estruturado).pagamento.valorTotal)) ?? (p.valorFechado ? Number(p.valorFechado) : null);
          return (
            <tr key={p.id} className="relative cursor-pointer border-b border-border/60 last:border-0 hover:bg-surface-hover">
              <td className={TD}>
                {/* Como na Tabela: o link do nome cobre a linha inteira. */}
                <Link href={`/projetos/${p.id}/contrato`} className="outline-none after:absolute after:inset-0 hover:underline focus-visible:underline">
                  {p.titulo}
                </Link>
                {p.empresa ? <small className="block text-xs text-fg-faint">{nomeExibido(p.empresa)}</small> : null}
              </td>
              <td className={TD}>{c ? <StatusContratoBadge status={c.status} /> : <span className="text-xs text-fg-faint">sem contrato · {p.fase.nome}</span>}</td>
              <td className={TD}>
                <span className="flex flex-wrap gap-3">
                  {revs.map((r) => (
                    <span key={r.lado} className="inline-flex items-center gap-1.5">
                      <span aria-hidden className={cn("size-2 rounded-full", r.parecer === "APROVADO" ? "bg-success" : r.parecer === "AJUSTE" ? "bg-danger" : "bg-warn")} />
                      {r.lado === "VENDAS" ? "Vendas" : "Projetos"}
                    </span>
                  ))}
                  {revs.length === 0 ? <span className="text-fg-faint">—</span> : null}
                </span>
              </td>
              <td className={cn(TD, "text-fg-mute")}>{c?.caneta?.nome ?? "—"}</td>
              <td className={TDN}>{valor === null ? "—" : BRL.format(valor)}</td>
              <td className={cn(TD, "font-mono text-xs text-fg-mute")}>{quando(c?.atualizadoEm ?? p.atualizadoEm, agora)}</td>
            </tr>
          );
        })}
      </Tabela>
      {linhas.length === 0 ? <p className="mt-3 text-sm text-fg-faint">Nenhum contrato neste filtro.</p> : null}
    </>
  );
}
