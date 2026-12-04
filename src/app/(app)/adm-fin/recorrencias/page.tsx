import Link from "next/link";
import { cn } from "cn";
import { Ponto, R, ddmm } from "@/components/admfin/ui";
import { ErroCarregamento } from "@/components/erro-carregamento";
import { Barra, Secao, TD, TDN, Tabela } from "@/components/painel/secoes";
import { PageHeader } from "@/components/shell/page-header";
import { acessoAdmFin } from "@/lib/admfin/acesso";
import { gastoRecorrenteMensal, ocorrencias, proximaOcorrencia, ultimoDiaDoMes, situacaoParcela, type ParcelaCalc } from "@/lib/admfin/financeiro";
import { CATEGORIAS_PADRAO, METODOS, ROTULO_METODO, carregarBase, projetosFinanceiro, usuariosAtivos } from "@/lib/admfin/servico";
import { exigirUsuario } from "@/lib/auth/atual";
import { comTratamento, ehInesperado } from "@/lib/erros/registrar";
import { AlternarRecorrencia, DialogoRecorrencia, LancarRecorrencia } from "./dialogo";

export const metadata = { title: "Recorrências · Adm Fin" };

const FREQ = { MENSAL: "Mensal", TRIMESTRAL: "Trimestral", ANUAL: "Anual" } as const;
const MES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];

const LEMBRETES = [
  ["3 dias antes", "Parcela: “Trop Cargo 3/3 vence em 3 dias (R$ 6.200,00 via Pix).”"],
  ["No dia", "Parcela: “Vence hoje. Marque como paga quando cair.”"],
  ["1 dia depois, e a cada 3 dias", "Parcela atrasada, com multa de 2% e juros de 1% ao mês já calculados."],
  ["2 dias antes", "Gasto recorrente: “Contador vence em 2 dias (R$ 450,00 via boleto).”"],
];

/** O que se repete: parcelas por projeto (a receber) e gastos fixos da IJ (a pagar). */
export default async function RecorrenciasPage() {
  const usuario = await exigirUsuario();
  const dados = await comTratamento("pagina.admfin.recorrencias", async () => ({ base: await carregarBase(), projetos: await projetosFinanceiro(), pessoas: await usuariosAtivos(), acesso: await acessoAdmFin(usuario) }));
  if (ehInesperado(dados)) return <ErroCarregamento codigo={dados.ref} />;
  const { base, projetos, pessoas, acesso } = dados;
  const { hoje, parcelas, recorrencias } = base;

  const porProjeto = new Map<string, ParcelaCalc[]>();
  for (const p of parcelas) porProjeto.set(p.projetoId, [...(porProjeto.get(p.projetoId) ?? []), p]);
  const valorFechado = new Map(projetos.map((p) => [p.id, p.valorFechado]));
  const mensal = gastoRecorrenteMensal(recorrencias);
  const opcoes = { metodos: METODOS.map((m) => ({ valor: m, rotulo: ROTULO_METODO[m] })), pessoas, categorias: CATEGORIAS_PADRAO, hoje };

  return (
    <>
      <PageHeader
        eyebrow="Adm Fin · Recorrências"
        title="Recorrências"
        description="O que se repete: as parcelas de cada projeto, que saem do Valor fechado, e os gastos fixos da IJ. Daqui saem os lembretes."
        actions={acesso.edita ? <DialogoRecorrencia opcoes={opcoes} /> : null}
      />
      <div className="space-y-12">
        <Secao
          titulo="recebimentos · por projeto"
          pergunta="Quem ainda deve pagar?"
          id="recebimentos"
          definicoes={["As parcelas são criadas no card do projeto (seção Financeiro). A soma tem de bater com o Valor fechado; se não bate, o card avisa.", "Recebido = parcelas pagas ÷ Valor fechado (ou ÷ soma das parcelas, sem Valor fechado)."]}
        >
          <Tabela minimo="48rem" cabecalho={[{ rotulo: "Parcela" }, { rotulo: "Vencimento" }, { rotulo: "Situação" }, { rotulo: "Recebido" }, { rotulo: "Valor", numerica: true }]}>
            {porProjeto.size === 0 ? (
              <tr>
                <td colSpan={5} className={cn(TD, "text-fg-mute")}>
                  Nenhum projeto com parcelas. Crie as parcelas no card do projeto.
                </td>
              </tr>
            ) : (
              [...porProjeto.entries()].flatMap(([pid, ps]) => {
                const soma = ps.reduce((a, p) => a + p.valor, 0);
                const total = valorFechado.get(pid) ?? soma;
                const pago = ps.filter((p) => p.pagoEm).reduce((a, p) => a + p.valor, 0);
                const fr = total > 0 ? pago / total : 0;
                const metodos = [...new Set(ps.map((p) => ROTULO_METODO[p.metodo]))].join(", ");
                return [
                  <tr key={pid} className="border-b border-border bg-background/40">
                    <td colSpan={4} className="px-3 py-2">
                      <Link href={`/projetos/${pid}`} className="font-medium hover:underline">
                        {ps[0].projeto}
                      </Link>
                      <span className="ml-3 font-mono text-[11px] uppercase tracking-eyebrow text-fg-mute">
                        {ps.length}× · {metodos}
                        {soma !== total ? <span className="ml-2 text-warn">parcelas somam {R(soma)}</span> : null}
                      </span>
                    </td>
                    <td className={cn(TDN, "text-xs")}>{R(total)}</td>
                  </tr>,
                  ...ps.map((p) => {
                    const s = situacaoParcela(p, hoje);
                    return (
                      <tr key={p.id} className="border-b border-border last:border-0">
                        <td className={cn(TD, "pl-6 font-mono text-xs tabular")}>
                          {p.numero}/{p.de}
                        </td>
                        <td className={cn(TD, "font-mono text-xs tabular")}>{p.vencimento ? ddmm(p.vencimento) : `na ${p.marco ?? "—"}`}</td>
                        <td className={TD}>
                          <Ponto tom={s.tom}>{s.texto}</Ponto>
                        </td>
                        <td className={TD}>
                          <div className="flex items-center gap-3">
                            <div className="w-32">
                              <Barra fracao={fr} rotulo={`${Math.round(fr * 100)}% recebido`} />
                            </div>
                            <span className="text-xs whitespace-nowrap text-fg-mute">{Math.round(fr * 100)}% recebido</span>
                          </div>
                        </td>
                        <td className={TDN}>{R(p.valor)}</td>
                      </tr>
                    );
                  }),
                ];
              })
            )}
          </Tabela>
        </Secao>

        <Secao
          titulo="gastos recorrentes"
          pergunta={`Quanto custa manter a IJ? ≈ ${R(mensal)} por mês`}
          id="gastos"
          definicoes={["Custo mensal = mensais + trimestrais ÷ 3 + anuais ÷ 12, só as ativas.", "Cada ocorrência vira previsto no Caixa e no Calendário até ser lançada (lançamento com a recorrência no mesmo mês). Desativar não apaga nada."]}
        >
          <Tabela minimo="56rem" cabecalho={[{ rotulo: "Gasto" }, { rotulo: "Frequência" }, { rotulo: "Quando" }, { rotulo: "Próximo" }, { rotulo: "Método" }, { rotulo: "Responsável" }, { rotulo: "Valor", numerica: true }, ...(acesso.edita ? [{ rotulo: " " }] : [])]}>
            {recorrencias.length === 0 ? (
              <tr>
                <td colSpan={8} className={cn(TD, "text-fg-mute")}>
                  Nenhum gasto recorrente.
                </td>
              </tr>
            ) : (
              recorrencias.map((r) => {
                const prox = proximaOcorrencia(r, hoje);
                return (
                  <tr key={r.id} className={cn("border-b border-border last:border-0", !r.ativo && "text-fg-faint")}>
                    <td className={TD}>
                      {r.nome}
                      <span className="block text-xs text-fg-mute">{r.ativo ? r.categoria : "desativado"}</span>
                    </td>
                    <td className={cn(TD, "text-fg-mute")}>{FREQ[r.frequencia]}</td>
                    <td className={cn(TD, "text-fg-mute")}>{r.frequencia === "MENSAL" ? `dia ${r.dia}` : `${r.dia} ${MES[(r.mes ?? 1) - 1]}${r.frequencia === "TRIMESTRAL" ? " +3m" : ""}`}</td>
                    <td className={cn(TD, "font-mono text-xs tabular")}>{prox ? (prox.slice(0, 4) === hoje.slice(0, 4) ? ddmm(prox) : `${ddmm(prox)}/${prox.slice(2, 4)}`) : "—"}</td>
                    <td className={cn(TD, "text-fg-mute")}>{ROTULO_METODO[r.metodo]}</td>
                    <td className={TD}>{r.responsavel?.nome ?? "—"}</td>
                    <td className={TDN}>{R(r.valor)}</td>
                    {acesso.edita ? (
                      <td className="px-2 py-1 text-right whitespace-nowrap">
                        {ocorrencias(r, `${hoje.slice(0, 7)}-01`, `${hoje.slice(0, 7)}-${ultimoDiaDoMes(hoje.slice(0, 7))}`).length > 0 && !base.jaLancadas.has(`${r.id}|${hoje.slice(0, 7)}`) ? <LancarRecorrencia r={r} hoje={hoje} /> : null}
                        <DialogoRecorrencia atual={{ ...r, responsavelId: r.responsavel?.id ?? null }} opcoes={opcoes} />
                        <AlternarRecorrencia id={r.id} ativo={r.ativo} />
                      </td>
                    ) : null}
                  </tr>
                );
              })
            )}
          </Tabela>
        </Secao>

        <Secao titulo="lembretes" pergunta="Quem é avisado, e quando?" id="lembretes" definicoes={["Sino + WhatsApp privado para quem está na área Adm Fin do organograma (sem ninguém lá, os admins). Um aviso por pessoa por dia, a partir das 8h."]}>
          <Tabela minimo="40rem" cabecalho={[{ rotulo: "Quando" }, { rotulo: "Mensagem" }]}>
            {LEMBRETES.map(([q, m]) => (
              <tr key={q} className="border-b border-border last:border-0">
                <td className={cn(TD, "whitespace-nowrap")}>{q}</td>
                <td className={cn(TD, "text-fg-mute")}>{m}</td>
              </tr>
            ))}
          </Tabela>
        </Secao>
      </div>
    </>
  );
}
