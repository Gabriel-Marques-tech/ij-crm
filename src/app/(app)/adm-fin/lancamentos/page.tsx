import Link from "next/link";
import { Download } from "lucide-react";
import { cn } from "cn";
import { Ponto, R, ddmm } from "@/components/admfin/ui";
import { ErroCarregamento } from "@/components/erro-carregamento";
import { CAMPO } from "@/components/gg/ui";
import { TD, TDN, Tabela } from "@/components/painel/secoes";
import { PageHeader } from "@/components/shell/page-header";
import { Button, buttonVariants } from "@/components/ui/button";
import { acessoAdmFin } from "@/lib/admfin/acesso";
import { mesDe, previstos, rotuloMes, somarDiasData, somarMeses, ultimoDiaDoMes } from "@/lib/admfin/financeiro";
import { CATEGORIAS_PADRAO, METODOS, ROTULO_METODO, carregarBase, projetosFinanceiro } from "@/lib/admfin/servico";
import { exigirUsuario } from "@/lib/auth/atual";
import { comTratamento, ehInesperado } from "@/lib/erros/registrar";
import { BotaoEstornar, NovoLancamento } from "./formulario";
import { filtroDaBusca, type BuscaLancamentos } from "./filtro";

export const metadata = { title: "Lançamentos · Adm Fin" };

const MESES = ["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"];
const nomeMes = (m: string) => MESES[Number(m.slice(5, 7)) - 1];

type Linha = { chave: string; dia: string; descricao: string; projeto: { id: string; titulo: string } | null; categoria: string; metodo: string; previsto: boolean; valor: number; saldo: number; estornavel: string | null; estorno: boolean };

/** Livro caixa: cada lançamento com o saldo depois dele; os previstos do mês corrente e do próximo no fim. */
export default async function LancamentosPage({ searchParams }: { searchParams: Promise<BuscaLancamentos> }) {
  const usuario = await exigirUsuario();
  const dados = await comTratamento("pagina.admfin.lancamentos", async () => ({ base: await carregarBase(), projetos: await projetosFinanceiro(), acesso: await acessoAdmFin(usuario) }));
  if (ehInesperado(dados)) return <ErroCarregamento codigo={dados.ref} />;
  const { base, projetos, acesso } = dados;
  const { hoje, config, lancamentos } = base;
  const f = filtroDaBusca(await searchParams, hoje);
  const de = `${f.de}-01`;
  const ate = `${f.ate}-${ultimoDiaDoMes(f.ate)}`;

  // Saldo corrido sobre o livro inteiro (o filtro só esconde linhas).
  let saldo = config.saldoInicial;
  const linhas: Linha[] = [];
  for (const l of lancamentos) {
    const conta = l.realizado && l.dia >= config.saldoInicialEm;
    if (conta) saldo += l.valor;
    if (l.dia < de || l.dia > ate || (f.categoria && l.categoria !== f.categoria)) continue;
    linhas.push({ chave: l.id, dia: l.dia, descricao: l.descricao, projeto: l.projeto, categoria: l.categoria, metodo: ROTULO_METODO[l.metodo], previsto: !l.realizado, valor: l.valor, saldo, estornavel: !l.estorno && !l.estornado ? l.id : null, estorno: l.estorno });
  }
  const mesHoje = mesDe(hoje);
  const fimPrev = somarMeses(mesHoje, 1);
  if (f.ate >= mesHoje) {
    const prev = previstos(base.parcelas, base.recorrencias, somarDiasData(hoje, 1), `${fimPrev}-${ultimoDiaDoMes(fimPrev)}`, base.jaLancadas).filter((p) => p.dia <= ate && (!f.categoria || p.categoria === f.categoria));
    for (const p of prev) {
      saldo += p.valor;
      linhas.push({ chave: `${p.tipo}-${p.refId}-${p.dia}`, dia: p.dia, descricao: p.parcela ? `Parcela ${p.parcela}` : p.descricao, projeto: p.projetoId ? { id: p.projetoId, titulo: p.projeto ?? "" } : null, categoria: p.categoria, metodo: ROTULO_METODO[p.metodo], previsto: true, valor: p.valor, saldo, estornavel: null, estorno: false });
    }
  }
  const categorias = [...new Set([...CATEGORIAS_PADRAO, ...lancamentos.map((l) => l.categoria)])].sort((a, b) => a.localeCompare(b, "pt-BR"));
  const csv = `/adm-fin/lancamentos/csv?${new URLSearchParams({ de: f.de, ate: f.ate, ...(f.categoria ? { categoria: f.categoria } : {}) })}`;
  const reais = linhas.filter((l) => !l.previsto).length;

  let grupo = "";
  return (
    <>
      <PageHeader
        eyebrow="Adm Fin · Lançamentos"
        title="Lançamentos"
        description="Livro caixa: cada entrada e saída com o saldo depois dela. Lançamento não se apaga; o estorno vira um lançamento contrário."
        actions={
          <a href={csv} className={buttonVariants({ variant: "outline" })}>
            <Download />
            Exportar CSV
          </a>
        }
      />
      <div className="space-y-6">
        {acesso.edita ? <NovoLancamento hoje={hoje} categorias={categorias} metodos={METODOS.map((m) => ({ valor: m, rotulo: ROTULO_METODO[m] }))} projetos={projetos.map((p) => ({ id: p.id, titulo: p.titulo }))} /> : null}

        <form className="flex flex-wrap items-end gap-3" action="/adm-fin/lancamentos">
          <label className="grid gap-1 text-xs text-fg-mute">
            De
            <input type="month" name="de" defaultValue={f.de} className={cn(CAMPO, "w-40")} />
          </label>
          <label className="grid gap-1 text-xs text-fg-mute">
            Até
            <input type="month" name="ate" defaultValue={f.ate} className={cn(CAMPO, "w-40")} />
          </label>
          <label className="grid gap-1 text-xs text-fg-mute">
            Categoria
            <select name="categoria" defaultValue={f.categoria ?? ""} className={cn(CAMPO, "w-48")}>
              <option value="">Todas</option>
              {categorias.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </label>
          <Button type="submit" variant="outline">
            Filtrar
          </Button>
          <Link href="/adm-fin/lancamentos" className="pb-1.5 text-xs text-fg-mute hover:text-foreground">
            Limpar
          </Link>
          <span className="pb-1.5 font-mono text-xs text-fg-faint">
            {reais} {reais === 1 ? "lançamento" : "lançamentos"} · {f.de === f.ate ? rotuloMes(f.de) : `${rotuloMes(f.de)}–${rotuloMes(f.ate)}`}
          </span>
        </form>

        <Tabela
          minimo="56rem"
          cabecalho={[{ rotulo: "Data" }, { rotulo: "Descrição" }, { rotulo: "Categoria" }, { rotulo: "Método" }, { rotulo: "Status" }, { rotulo: "Valor", numerica: true }, { rotulo: "Saldo", numerica: true }, ...(acesso.edita ? [{ rotulo: " " }] : [])]}
        >
          {linhas.length === 0 ? (
            <tr>
              <td colSpan={8} className={cn(TD, "text-fg-mute")}>
                Nenhum lançamento no período.
              </td>
            </tr>
          ) : (
            linhas.flatMap((l) => {
              const g = `${mesDe(l.dia)}${l.previsto ? "p" : ""}`;
              const cab =
                g !== grupo ? (
                  <tr key={`g-${g}`} className="border-b border-border bg-background/40">
                    <td colSpan={8} className="px-3 py-1.5 font-mono text-[11px] uppercase tracking-eyebrow text-fg-mute">
                      {nomeMes(l.dia)}
                      {l.previsto ? " · previstos" : ""}
                    </td>
                  </tr>
                ) : null;
              grupo = g;
              return [
                cab,
                <tr key={l.chave} className="border-b border-border last:border-0">
                  <td className={cn(TD, "font-mono text-xs tabular")}>{ddmm(l.dia)}</td>
                  <td className={TD}>
                    {l.descricao}
                    {l.projeto ? (
                      <Link href={`/projetos/${l.projeto.id}`} className="block text-xs text-fg-mute hover:underline">
                        {l.projeto.titulo}
                      </Link>
                    ) : null}
                  </td>
                  <td className={cn(TD, "text-fg-mute")}>{l.categoria}</td>
                  <td className={cn(TD, "text-fg-mute")}>{l.metodo}</td>
                  <td className={TD}>{l.previsto ? <Ponto tom="info">previsto</Ponto> : <Ponto tom={l.estorno ? "mute" : "ok"}>{l.estorno ? "estorno" : "realizado"}</Ponto>}</td>
                  <td className={cn(TDN, "whitespace-nowrap", l.previsto && "text-fg-mute")}>{R(l.valor, true)}</td>
                  <td className={cn(TDN, "whitespace-nowrap text-fg-mute")}>{R(l.saldo)}</td>
                  {acesso.edita ? <td className="px-2 py-1 text-right">{l.estornavel ? <BotaoEstornar id={l.estornavel} descricao={l.descricao} /> : null}</td> : null}
                </tr>,
              ];
            })
          )}
        </Tabela>
      </div>
    </>
  );
}
