import Link from "next/link";
import { ChevronLeft, ChevronRight, Plus, Settings } from "lucide-react";
import { cn } from "cn";
import { Faixa, GraficoBarras, HACHURA, ItemLegenda, Ponto, R, ddmm } from "@/components/admfin/ui";
import { ErroCarregamento } from "@/components/erro-carregamento";
import { Secao, TD, TDN, Tabela } from "@/components/painel/secoes";
import { PageHeader } from "@/components/shell/page-header";
import { buttonVariants } from "@/components/ui/button";
import { acessoAdmFin } from "@/lib/admfin/acesso";
import {
  fluxoMensal,
  folego,
  gastoRecorrenteMensal,
  mesDe,
  mesesEntre,
  previstos,
  projetarSaldo,
  rotuloMes,
  saidasPorCategoria,
  saldoEm,
  situacaoParcela,
  somarDiasData,
  somarMeses,
  totalFluxo,
  ultimoDiaDoMes,
} from "@/lib/admfin/financeiro";
import { carregarBase } from "@/lib/admfin/servico";
import { exigirUsuario } from "@/lib/auth/atual";
import { comTratamento, ehInesperado } from "@/lib/erros/registrar";

export const metadata = { title: "Caixa · Adm Fin" };

const PERIODOS = { mes: { rotulo: "Mês", meses: 1 }, trimestre: { rotulo: "Trimestre", meses: 3 }, semestre: { rotulo: "Semestre", meses: 6 } } as const;
type Periodo = keyof typeof PERIODOS;
type Busca = { periodo?: string | string[]; ref?: string | string[] };
const um = (v: string | string[] | undefined) => (typeof v === "string" ? v : undefined);
const ABA = "rounded-md px-3 py-1 font-mono text-xs uppercase tracking-eyebrow transition-colors";
const SETA = "inline-flex size-8 items-center justify-center rounded-lg border border-border text-fg-soft transition-colors hover:bg-surface-hover hover:text-foreground";

/** Caixa do Adm Fin: saldo, fluxo do período e o que entra nos próximos 30 dias. */
export default async function CaixaPage({ searchParams }: { searchParams: Promise<Busca> }) {
  const usuario = await exigirUsuario();
  const busca = await searchParams;
  const dados = await comTratamento("pagina.admfin.caixa", async () => ({ base: await carregarBase(), acesso: await acessoAdmFin(usuario) }));
  if (ehInesperado(dados)) return <ErroCarregamento codigo={dados.ref} />;
  const { base, acesso } = dados;
  const { hoje, config, lancamentos, parcelas, recorrencias } = base;

  const tipo: Periodo = (um(busca.periodo) ?? "") in PERIODOS ? (um(busca.periodo) as Periodo) : "mes";
  const mesHoje = mesDe(hoje);
  const ref = /^\d{4}-(0[1-9]|1[0-2])$/.test(um(busca.ref) ?? "") ? um(busca.ref)! : mesHoje;
  const n = PERIODOS[tipo].meses;
  const ultMes = ref;
  const priMes = somarMeses(ultMes, -(n - 1));
  const de = `${priMes}-01`;
  const ate = `${ultMes}-${ultimoDiaDoMes(ultMes)}`;
  const rotuloPer = n === 1 ? rotuloMes(ultMes) : `${rotuloMes(priMes)}–${rotuloMes(ultMes)}`;
  const href = (p: Periodo, r: string) => `/adm-fin?${new URLSearchParams({ periodo: p, ...(r === mesHoje ? {} : { ref: r }) })}`;

  // Saldo
  const saldo = saldoEm(config, lancamentos, hoje);
  const fimMesPassado = somarDiasData(`${mesHoje}-01`, -1);
  const variacao = saldo - saldoEm(config, lancamentos, fimMesPassado);
  const fixoMes = gastoRecorrenteMensal(recorrencias);
  const fol = folego(saldo, fixoMes);

  const per = totalFluxo(lancamentos, de, ate);
  const ant = totalFluxo(lancamentos, `${somarMeses(priMes, -n)}-01`, somarDiasData(de, -1));
  const parcPer = parcelas.filter((p) => p.vencimento && p.vencimento >= de && p.vencimento <= ate);
  const difSaidas = ant.saidas > 0 ? Math.round(((per.saidas - ant.saidas) / ant.saidas) * 100) : null;

  const em30 = somarDiasData(hoje, 30);
  const aReceber = parcelas.filter((p) => !p.pagoEm && p.vencimento && p.vencimento <= em30).sort((a, b) => a.vencimento!.localeCompare(b.vencimento!));
  const atrasadas = aReceber.filter((p) => p.vencimento! < hoje).length;
  const semData = parcelas.filter((p) => !p.pagoEm && !p.vencimento);

  // Gráfico de saldo: 6 meses fechados até o atual + 6 previstos.
  const passados = mesesEntre(somarMeses(mesHoje, -5), mesHoje);
  const futuros = mesesEntre(somarMeses(mesHoje, 1), somarMeses(mesHoje, 6));
  const saldosPassados = passados.map((m) => saldoEm(config, lancamentos, m === mesHoje ? hoje : `${m}-${ultimoDiaDoMes(m)}`));
  const prev = previstos(parcelas, recorrencias, somarDiasData(hoje, 1), `${futuros.at(-1)}-${ultimoDiaDoMes(futuros.at(-1)!)}`, base.jaLancadas);
  const prevDoMes = prev.filter((p) => mesDe(p.dia) === mesHoje).reduce((a, p) => a + p.valor, 0);
  const saldosFuturos = projetarSaldo(saldo + prevDoMes, prev.filter((p) => mesDe(p.dia) !== mesHoje), futuros);

  // Fluxo: 6 meses até o fim do período.
  const mesesFluxo = mesesEntre(somarMeses(ultMes, -5), ultMes);
  const fluxo = fluxoMensal(lancamentos, mesesFluxo);
  const deFluxo = `${mesesFluxo[0]}-01`;
  const cats = saidasPorCategoria(lancamentos, deFluxo, ate);
  const totalCats = cats.reduce((a, c) => a + c.total, 0);
  const rotuloFluxo = `${rotuloMes(mesesFluxo[0])}–${rotuloMes(ultMes)}`;
  const porProjeto = new Map<string, { id: string; titulo: string; recebido: number; aReceber: number }>();
  for (const p of parcelas) {
    const x = porProjeto.get(p.projetoId) ?? { id: p.projetoId, titulo: p.projeto, recebido: 0, aReceber: 0 };
    if (p.pagoEm) {
      if (p.pagoEm >= deFluxo && p.pagoEm <= ate) x.recebido += p.valor;
    } else x.aReceber += p.valor;
    porProjeto.set(p.projetoId, x);
  }
  const avulsas = lancamentos.filter((l) => l.realizado && l.valor > 0 && !l.parcelaId && !l.estorno && l.dia >= deFluxo && l.dia <= ate).reduce((a, l) => a + l.valor, 0);

  return (
    <>
      <PageHeader
        eyebrow="Adm Fin · Caixa"
        title="Caixa"
        description="Saldo, entradas e saídas a partir dos lançamentos. Sem integração com banco: o caixa é o que o Adm Fin registra."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <nav aria-label="Período" className="flex items-center rounded-lg border border-border bg-surface p-0.5">
              {(Object.keys(PERIODOS) as Periodo[]).map((p) => (
                <Link key={p} href={href(p, ref)} aria-current={p === tipo ? "page" : undefined} className={cn(ABA, p === tipo ? "bg-surface-strong text-foreground" : "text-fg-mute hover:text-foreground")}>
                  {PERIODOS[p].rotulo}
                </Link>
              ))}
            </nav>
            <Link href={href(tipo, somarMeses(ref, -n))} className={SETA} aria-label="Período anterior">
              <ChevronLeft className="size-4" />
            </Link>
            <Link href={href(tipo, somarMeses(ref, n))} className={SETA} aria-label="Próximo período">
              <ChevronRight className="size-4" />
            </Link>
            {acesso.edita ? (
              <Link href="/adm-fin/configuracoes" className={buttonVariants({ variant: "outline" })}>
                <Settings />
                Configurações
              </Link>
            ) : null}
            {acesso.edita ? (
              <Link href="/adm-fin/lancamentos" className={buttonVariants()}>
                <Plus />
                Lançamento
              </Link>
            ) : null}
          </div>
        }
      />
      <div className="space-y-12">
        <Secao
          titulo="saldo"
          pergunta="Quanto temos?"
          id="saldo"
          definicoes={[
            `Saldo = saldo inicial (${R(config.saldoInicial)} em ${ddmm(config.saldoInicialEm)}) + lançamentos realizados desde então. Muda nas Configurações.`,
            "Previsto: saldo de hoje + parcelas a receber (com vencimento) − gastos recorrentes, mês a mês. Parcela atrasada conta no mês atual.",
            "Fôlego = saldo ÷ custo mensal dos gastos recorrentes (trimestral ÷ 3, anual ÷ 12).",
          ]}
        >
          <Faixa
            itens={[
              { rotulo: "Saldo atual", valor: R(saldo), dica: `${R(variacao, true)} desde ${ddmm(fimMesPassado)}` },
              { rotulo: `Entradas · ${rotuloPer}`, valor: R(per.entradas), dica: parcPer.length ? `${parcPer.filter((p) => p.pagoEm).length} de ${parcPer.length} parcelas ${n === 1 ? "do mês" : "do período"}` : "nenhuma parcela no período" },
              { rotulo: `Saídas · ${rotuloPer}`, valor: R(per.saidas), dica: difSaidas === null ? "sem saídas no período anterior" : difSaidas === 0 ? "igual ao período anterior" : `${Math.abs(difSaidas)}% ${difSaidas < 0 ? "menos" : "mais"} que o anterior` },
              { rotulo: "A receber · 30 dias", valor: R(aReceber.reduce((a, p) => a + p.valor, 0)), dica: `${aReceber.length} ${aReceber.length === 1 ? "parcela" : "parcelas"} · ${atrasadas ? `${atrasadas} atrasada${atrasadas > 1 ? "s" : ""}` : "nenhuma atrasada"}`, ponto: atrasadas ? "danger" : undefined },
              { rotulo: "Fôlego", valor: fol === null ? "—" : `${fol.toLocaleString("pt-BR", { maximumFractionDigits: 1 })} meses`, dica: `com ${R(fixoMes)}/mês de fixos` },
            ]}
          />
          <GraficoBarras
            rotulos={[...passados, ...futuros].map((m) => rotuloMes(m))}
            series={[{ nome: "Saldo", classe: "bg-primary", valores: [...saldosPassados, ...saldosFuturos] }]}
            previstoDesde={passados.length}
            destaque={passados.length - 1}
            legenda={
              <>
                <ItemLegenda classe="bg-primary">Saldo no fim do mês</ItemLegenda>
                <ItemLegenda estilo={{ background: HACHURA }}>Previsto: parcelas a receber − gastos recorrentes</ItemLegenda>
              </>
            }
          />
        </Secao>

        <Secao titulo="fluxo" pergunta="Entrou mais do que saiu?" id="fluxo" definicoes={["Entradas e saídas realizadas por mês. Estorno desconta do lado do lançamento que ele desfaz.", "De onde vem: parcelas pagas no intervalo e o que ainda falta receber de cada projeto (todas as parcelas não pagas)."]}>
          <GraficoBarras
            rotulos={mesesFluxo.map((m) => rotuloMes(m))}
            series={[
              { nome: "Entradas", classe: "bg-chart-4", valores: fluxo.map((f) => f.entradas) },
              { nome: "Saídas", classe: "bg-primary", valores: fluxo.map((f) => f.saidas) },
            ]}
            destaque={mesesFluxo.indexOf(mesHoje)}
            legenda={
              <>
                <ItemLegenda classe="bg-chart-4">Entradas</ItemLegenda>
                <ItemLegenda classe="bg-primary">Saídas</ItemLegenda>
              </>
            }
          />
          <div className="grid gap-6 lg:grid-cols-2">
            <Tabela minimo="24rem" cabecalho={[{ rotulo: `Para onde vai · ${rotuloFluxo}` }, { rotulo: "%", numerica: true }, { rotulo: "Total", numerica: true }]}>
              {cats.length === 0 ? (
                <tr>
                  <td colSpan={3} className={cn(TD, "text-fg-mute")}>
                    Nenhuma saída no intervalo.
                  </td>
                </tr>
              ) : (
                cats.map((c) => (
                  <tr key={c.categoria} className="border-b border-border last:border-0">
                    <td className={TD}>{c.categoria}</td>
                    <td className={cn(TDN, "text-fg-mute")}>{Math.round((c.total / totalCats) * 100)}%</td>
                    <td className={TDN}>{R(c.total)}</td>
                  </tr>
                ))
              )}
            </Tabela>
            <Tabela minimo="24rem" cabecalho={[{ rotulo: `De onde vem · ${rotuloFluxo}` }, { rotulo: "Recebido", numerica: true }, { rotulo: "A receber", numerica: true }]}>
              {[...porProjeto.values()].map((p) => (
                <tr key={p.id} className="border-b border-border last:border-0">
                  <td className={TD}>
                    <Link href={`/projetos/${p.id}`} className="hover:underline">
                      {p.titulo}
                    </Link>
                  </td>
                  <td className={TDN}>{p.recebido ? R(p.recebido) : "—"}</td>
                  <td className={TDN}>{p.aReceber ? R(p.aReceber) : "—"}</td>
                </tr>
              ))}
              {avulsas ? (
                <tr className="border-b border-border last:border-0">
                  <td className={cn(TD, "text-fg-mute")}>Outras entradas</td>
                  <td className={TDN}>{R(avulsas)}</td>
                  <td className={TDN}>—</td>
                </tr>
              ) : null}
            </Tabela>
          </div>
        </Secao>

        <Secao titulo="a receber · próximos 30 dias" pergunta="O que entra e quando?" id="receber" definicoes={["Parcelas não pagas com vencimento até daqui a 30 dias, atrasadas primeiro. Parcela que vence num marco (sem data) aparece embaixo."]}>
          <Tabela minimo="36rem" cabecalho={[{ rotulo: "Vencimento" }, { rotulo: "Projeto" }, { rotulo: "Situação" }, { rotulo: "Valor", numerica: true }]}>
            {aReceber.length + semData.length === 0 ? (
              <tr>
                <td colSpan={4} className={cn(TD, "text-fg-mute")}>
                  Nada a receber nos próximos 30 dias.
                </td>
              </tr>
            ) : (
              [...aReceber, ...semData].map((p) => {
                const s = situacaoParcela(p, hoje);
                return (
                  <tr key={p.id} className="border-b border-border last:border-0">
                    <td className={cn(TD, "font-mono text-xs tabular")}>{p.vencimento ? ddmm(p.vencimento) : (p.marco ?? "—")}</td>
                    <td className={TD}>
                      <Link href={`/projetos/${p.projetoId}`} className="hover:underline">
                        {p.projeto}
                      </Link>
                      <span className="block text-xs text-fg-mute">
                        parcela {p.numero}/{p.de}
                      </span>
                    </td>
                    <td className={TD}>
                      <Ponto tom={s.tom}>{s.texto}</Ponto>
                    </td>
                    <td className={TDN}>{R(p.valor)}</td>
                  </tr>
                );
              })
            )}
          </Tabela>
        </Secao>
      </div>
    </>
  );
}
