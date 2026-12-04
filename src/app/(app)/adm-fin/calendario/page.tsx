import Link from "next/link";
import { cn } from "cn";
import { R, Rk, ddmm } from "@/components/admfin/ui";
import { ErroCarregamento } from "@/components/erro-carregamento";
import { previstos, saldoEm } from "@/lib/admfin/financeiro";
import { carregarBase } from "@/lib/admfin/servico";
import { paramsDoPeriodo, periodoDaBusca, type Periodo } from "@/lib/calendario/periodo";
import { rotuloDia } from "@/lib/calendario/rotulos";
import { comTratamento, ehInesperado } from "@/lib/erros/registrar";
import { NavPeriodo, SeletorPeriodo } from "../../_calendario/nav-periodo";

export const metadata = { title: "Calendário · Adm Fin" };

type Param = string | string[] | undefined;
type Busca = { periodo?: Param; data?: Param; tipo?: Param };
const um = (v: Param) => (typeof v === "string" ? v : undefined);
const SEMANA = ["SEG", "TER", "QUA", "QUI", "SEX", "SÁB", "DOM"];
const TIPOS = { tudo: "Tudo", entradas: "Entradas", saidas: "Saídas" } as const;
type Tipo = keyof typeof TIPOS;
const ABA = "rounded-md px-3 py-1 font-mono text-xs uppercase tracking-eyebrow transition-colors";

type Item = { chave: string; dia: string; titulo: string; valor: number; previsto: boolean; href: string | null };

/** Tick à esquerda como a legenda do Calendário do CRM: azul entra, coral sai; tracejado = previsto. */
function Tick({ entrada, previsto, className }: { entrada: boolean; previsto: boolean; className?: string }) {
  return <span aria-hidden className={cn("inline-block w-0 border-l-[3px]", entrada ? "border-chart-4" : "border-primary", previsto && "border-dashed", className)} />;
}

/** Calendário do Adm Fin: o que entrou e saiu (realizado) e o que vai entrar e sair (previsto), dia a dia. */
export default async function CalendarioFinPage({ searchParams }: { searchParams: Promise<Busca> }) {
  const busca = await searchParams;
  const periodo = periodoDaBusca({ periodo: um(busca.periodo), data: um(busca.data) }, new Date());
  const tipo: Tipo = (um(busca.tipo) ?? "") in TIPOS ? (um(busca.tipo) as Tipo) : "tudo";
  const base = await comTratamento("pagina.admfin.calendario", carregarBase);
  if (ehInesperado(base)) return <ErroCarregamento codigo={base.ref} />;
  const { hoje, primeiroDia, ultimoDia } = { ...periodo, hoje: base.hoje };

  const itens: Item[] = base.lancamentos
    .filter((l) => l.dia >= primeiroDia && l.dia <= ultimoDia)
    .map((l) => ({ chave: l.id, dia: l.dia, titulo: l.projeto ? `${l.projeto.titulo} · ${l.descricao}` : l.descricao, valor: l.valor, previsto: !l.realizado, href: l.projeto ? `/projetos/${l.projeto.id}` : null }));
  const dePrev = primeiroDia > hoje ? primeiroDia : hoje;
  if (ultimoDia >= hoje)
    for (const p of previstos(base.parcelas, base.recorrencias, dePrev, ultimoDia, base.jaLancadas))
      itens.push({ chave: `${p.tipo}-${p.refId}-${p.dia}`, dia: p.dia, titulo: `${p.descricao}${p.atrasada ? " (atrasada)" : ""}`, valor: p.valor, previsto: true, href: p.projetoId ? `/projetos/${p.projetoId}` : null });
  const visiveis = itens.filter((i) => tipo === "tudo" || (tipo === "entradas" ? i.valor > 0 : i.valor < 0)).sort((a, b) => a.dia.localeCompare(b.dia));
  const porDia = new Map<string, Item[]>();
  for (const i of visiveis) porDia.set(i.dia, [...(porDia.get(i.dia) ?? []), i]);

  const entra = itens.filter((i) => i.valor > 0).reduce((a, i) => a + i.valor, 0);
  const sai = itens.filter((i) => i.valor < 0).reduce((a, i) => a - i.valor, 0);
  const saldoFim = saldoEm(base.config, base.lancamentos, ultimoDia < hoje ? ultimoDia : hoje) + itens.filter((i) => i.previsto && i.dia >= hoje).reduce((a, i) => a + i.valor, 0);
  const agenda = visiveis.filter((i) => i.dia >= hoje || !i.previsto);

  const href = (p: Periodo, ref: string | null, t: Tipo = tipo) => {
    const q = new URLSearchParams(paramsDoPeriodo(p, ref));
    if (t !== "tudo") q.set("tipo", t);
    const s = q.toString();
    return s ? `/adm-fin/calendario?${s}` : "/adm-fin/calendario";
  };

  return (
    <div className="min-w-0 space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="eyebrow mb-2">Calendário · Adm Fin</p>
          <h1 className="font-mono text-2xl font-semibold tracking-tight tabular md:text-3xl">{periodo.rotulo}</h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <SeletorPeriodo atual={periodo.periodo} href={(p) => href(p, null)} />
          <nav aria-label="Tipo" className="flex items-center rounded-lg border border-border bg-surface p-0.5">
            {(Object.keys(TIPOS) as Tipo[]).map((t) => (
              <Link key={t} href={href(periodo.periodo, periodo.ref, t)} aria-current={t === tipo ? "page" : undefined} className={cn(ABA, t === tipo ? "bg-surface-strong text-foreground" : "text-fg-mute hover:text-foreground")}>
                {TIPOS[t]}
              </Link>
            ))}
          </nav>
          <NavPeriodo periodo={periodo} href={(ref) => href(periodo.periodo, ref)} />
        </div>
      </div>

      <div className="grid min-w-0 gap-5 lg:grid-cols-[220px_minmax(0,1fr)]">
        <aside className="space-y-4 border-b border-border pb-5 lg:border-r lg:border-b-0 lg:pr-5 lg:pb-0">
          <p className="eyebrow">
            {periodo.rotuloAgenda} · {visiveis.length} {visiveis.length === 1 ? "item" : "itens"}
          </p>
          <dl className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-1 border-b border-border pb-3 text-[13px]">
            <dt className="text-fg-mute">Entra</dt>
            <dd className="text-right font-mono tabular">{R(entra)}</dd>
            <dt className="text-fg-mute">Sai</dt>
            <dd className="text-right font-mono tabular">{R(sai)}</dd>
            <dt className="text-fg-mute">Saldo em {ddmm(ultimoDia)}</dt>
            <dd className="text-right font-mono tabular">{R(saldoFim)}</dd>
          </dl>
          {agenda.length === 0 ? (
            <p className="text-sm text-fg-mute">Nada neste período.</p>
          ) : (
            <ol className="space-y-3">
              {agenda.slice(0, 12).map((i) => (
                <li key={i.chave} className="flex gap-2 text-[13px]">
                  <Tick entrada={i.valor > 0} previsto={i.previsto} />
                  <div className="min-w-0">
                    <p className="font-mono text-[11px] text-fg-faint">
                      {ddmm(i.dia)} · {i.valor > 0 ? "entrada" : "saída"}
                      {i.previsto ? " prevista" : ""}
                    </p>
                    {i.href ? (
                      <Link href={i.href} className="block truncate hover:underline">
                        {i.titulo}
                      </Link>
                    ) : (
                      <p className="truncate">{i.titulo}</p>
                    )}
                    <p className="font-mono text-xs text-fg-mute tabular">{R(Math.abs(i.valor))}</p>
                  </div>
                </li>
              ))}
            </ol>
          )}
        </aside>

        <div className="min-w-0">
          <div className="overflow-hidden rounded-xl border border-border bg-surface">
            <div className="grid grid-cols-7 border-b border-border">
              {SEMANA.map((s) => (
                <div key={s} className="py-2 text-center font-mono text-[10px] tracking-eyebrow text-fg-mute uppercase md:text-[11px]">
                  {s}
                </div>
              ))}
            </div>
            <div className="grid grid-cols-7">
              {periodo.grade.map((dia, k) => {
                const r = rotuloDia(dia);
                const dentro = primeiroDia <= dia && dia <= ultimoDia;
                const lista = dentro ? (porDia.get(dia) ?? []) : [];
                const ehHoje = dia === hoje;
                return (
                  <section key={dia} aria-label={`${r.semana} ${r.ddmm}`} className={cn("flex min-h-14 min-w-0 flex-col gap-0.5 p-1 md:min-h-28", k % 7 > 0 && "border-l border-border", k >= 7 && "border-t border-border", ehHoje && "bg-primary-soft/10", !dentro && "bg-background/40")}>
                    <span aria-current={ehHoje ? "date" : undefined} className={cn("inline-flex size-6 items-center justify-center rounded-full font-mono text-[12px] tabular", ehHoje ? "bg-primary font-semibold text-primary-foreground" : dentro ? "text-foreground" : "text-fg-faint")}>
                      {r.numero}
                    </span>
                    {lista.map((i) => {
                      const corpo = (
                        <>
                          <Tick entrada={i.valor > 0} previsto={i.previsto} className="h-3.5 shrink-0" />
                          <span className={cn("min-w-0 flex-1 truncate", i.previsto ? "text-fg-mute" : "text-foreground")}>{i.titulo}</span>
                          <span className="hidden shrink-0 font-mono text-[10px] text-fg-mute tabular xl:inline">{Rk(Math.abs(i.valor))}</span>
                        </>
                      );
                      const cls = "flex min-w-0 items-center gap-1.5 rounded px-1 py-0.5 text-[11px] leading-tight hover:bg-surface-hover";
                      return i.href ? (
                        <Link key={i.chave} href={i.href} title={`${i.titulo} · ${R(i.valor, true)}`} className={cls}>
                          {corpo}
                        </Link>
                      ) : (
                        <span key={i.chave} title={`${i.titulo} · ${R(i.valor, true)}`} className={cls}>
                          {corpo}
                        </span>
                      );
                    })}
                  </section>
                );
              })}
            </div>
          </div>
          <div className="mt-4 border-t border-border pt-4 text-xs text-fg-mute">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
              <span className="font-semibold">Legenda</span>
              <span className="inline-flex items-center gap-1.5">
                <Tick entrada previsto={false} className="h-3" />
                Recebimento
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Tick entrada={false} previsto={false} className="h-3" />
                Pagamento
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Tick entrada={false} previsto className="h-3 border-fg-mute" />
                Previsto
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span aria-hidden className="inline-block size-2 rounded-full bg-primary" />
                Hoje
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
