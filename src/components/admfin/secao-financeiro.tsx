import type { Papel } from "@prisma/client";
import { Barra } from "@/components/painel/secoes";
import { acessoAdmFin } from "@/lib/admfin/acesso";
import { liquido, situacaoParcela } from "@/lib/admfin/financeiro";
import { ROTULO_METODO, carregarConfig, financeiroDoProjeto } from "@/lib/admfin/servico";
import { diaEmFuso } from "@/lib/projetos/aging";
import { DialogoParcela, Desmarcar, ExcluirParcela, MarcarPaga } from "./parcelas";
import { Ponto, R, ddmm } from "./ui";

/**
 * Seção "Financeiro" do card do projeto (mesmo painel da "Proposta"). Adm Fin que edita: valores,
 * parcelas, marcar paga e editar. Quem lê o Adm Fin (Presidência, VP): os mesmos números, sem
 * botões. Os demais: só a situação de cada parcela, sem valores. Sem parcela e sem quem edite,
 * a seção não aparece.
 */
export async function SecaoFinanceiro({ projetoId, usuario }: { projetoId: string; usuario: { id: string; papel: Papel } }) {
  const [acesso, fin] = await Promise.all([acessoAdmFin(usuario), financeiroDoProjeto(projetoId)]);
  if (!fin || (fin.parcelas.length === 0 && !acesso.edita)) return null;
  const hoje = diaEmFuso(new Date());
  const { parcelas, valorFechado } = fin;
  const soma = parcelas.reduce((a, p) => a + p.valor, 0);
  const pago = parcelas.filter((p) => p.pagoEm).reduce((a, p) => a + p.valor, 0);
  const base = valorFechado ?? soma;
  const fr = base > 0 ? pago / base : 0;
  const metodos = [...new Set(parcelas.map((p) => ROTULO_METODO[p.metodo]))].join(", ");
  const config = acesso.le ? await carregarConfig() : null;
  const liq = config ? parcelas.reduce((a, p) => a + liquido(p.valor, p.metodo, config), 0) : 0;

  return (
    <section className="rounded-xl border border-border bg-surface p-4">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-sm font-medium">Financeiro</h2>
        <span className="flex-1" />
        {parcelas.length ? (
          <span className="font-mono text-xs text-fg-faint">
            {parcelas.length}× · {metodos}
          </span>
        ) : null}
        {acesso.edita ? <DialogoParcela projetoId={projetoId} sugestao={valorFechado !== null ? valorFechado - soma : undefined} /> : null}
      </div>

      {acesso.le ? (
        <>
          <dl className="mt-3 grid grid-cols-2 gap-4">
            <div>
              <dt className="eyebrow">Recebido</dt>
              <dd className="mt-1 font-mono text-sm tabular">{R(pago)}</dd>
            </div>
            <div>
              <dt className="eyebrow">Em aberto</dt>
              <dd className="mt-1 font-mono text-sm tabular">{R(base - pago)}</dd>
            </div>
          </dl>
          <div className="mt-3">
            <Barra fracao={fr} rotulo={`${Math.round(fr * 100)}% recebido`} />
          </div>
        </>
      ) : null}

      {parcelas.length === 0 ? (
        <p className="mt-3 text-xs text-fg-mute">Sem parcelas ainda. {valorFechado !== null ? `Valor fechado: ${R(valorFechado)}.` : "Preencha o Valor fechado para conferir a soma."}</p>
      ) : (
        <ul className="mt-3 divide-y divide-border">
          {parcelas.map((p) => {
            const s = situacaoParcela(p, hoje);
            const rotulo = `${p.numero}/${p.de}`;
            return (
              <li key={p.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-2.5">
                <span className="w-8 font-mono text-xs text-fg-mute tabular">{rotulo}</span>
                <span className="min-w-0 flex-1">
                  <Ponto tom={s.tom}>{s.texto}</Ponto>
                  <span className="block text-xs text-fg-faint">{p.vencimento ? `venc. ${ddmm(p.vencimento)}` : `na ${p.marco ?? "—"}`}</span>
                </span>
                {acesso.le ? <span className="font-mono text-sm whitespace-nowrap tabular">{R(p.valor)}</span> : null}
                {acesso.edita ? (
                  <span className="flex items-center gap-1">
                    {p.pagoEm ? (
                      <Desmarcar parcelaId={p.id} rotulo={rotulo} />
                    ) : (
                      <>
                        <DialogoParcela projetoId={projetoId} atual={p} />
                        <ExcluirParcela parcelaId={p.id} rotulo={rotulo} />
                        <MarcarPaga parcelaId={p.id} rotulo={rotulo} hoje={hoje} />
                      </>
                    )}
                  </span>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}

      {acesso.le && parcelas.length ? (
        valorFechado !== null && soma !== valorFechado ? (
          <p className="mt-3 flex items-center gap-1.5 text-xs text-warn">
            <span aria-hidden className="size-2 shrink-0 rounded-full bg-warn" />
            Parcelas somam {R(soma)}, diferente do Valor fechado ({R(valorFechado)}).
          </p>
        ) : (
          <p className="mt-3 text-xs text-fg-faint">
            {valorFechado === null ? "Sem Valor fechado para conferir a soma." : "Parcelas somam o Valor fechado."} Líquido previsto: {R(liq)} (imposto de {config!.impostoPct.toLocaleString("pt-BR")}% e taxas).
          </p>
        )
      ) : null}
      {acesso.edita ? <p className="mt-2 text-xs text-fg-faint">Quem não é do Adm Fin vê só a situação das parcelas.</p> : null}
    </section>
  );
}
