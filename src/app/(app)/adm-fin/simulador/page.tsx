import { ErroCarregamento } from "@/components/erro-carregamento";
import { PageHeader } from "@/components/shell/page-header";
import { mesDe, mesesEntre, previstos, saldoEm, somarMeses, ultimoDiaDoMes } from "@/lib/admfin/financeiro";
import { carregarBase, leadsAbertos } from "@/lib/admfin/servico";
import { comTratamento, ehInesperado } from "@/lib/erros/registrar";
import { Simulador } from "./simulador";

export const metadata = { title: "Simulador · Adm Fin" };

const HORIZONTE_MAX = 12;

/** Simulador de caixa: leads abertos de Vendas × chance da fase, sobre o caixa certo. Nada grava. */
export default async function SimuladorPage() {
  const dados = await comTratamento("pagina.admfin.simulador", async () => ({ base: await carregarBase(), leads: await leadsAbertos() }));
  if (ehInesperado(dados)) return <ErroCarregamento codigo={dados.ref} />;
  const { base, leads } = dados;
  const { hoje, config } = base;
  const meses = mesesEntre(mesDe(hoje), somarMeses(mesDe(hoje), HORIZONTE_MAX - 1));
  const fim = meses.at(-1)!;
  const prev = previstos(base.parcelas, base.recorrencias, hoje, `${fim}-${ultimoDiaDoMes(fim)}`, base.jaLancadas);
  const chance = (chave: string) => config.chancePorFase[chave] ?? 0;

  return (
    <>
      <PageHeader
        eyebrow="Adm Fin · Simulador"
        title="Simulador de caixa"
        description="E se esses leads fecharem? Usa o Orçamento previsto de cada lead aberto em Vendas e a chance de fechar da fase. Nada aqui grava no card."
      />
      <Simulador
        saldo={saldoEm(config, base.lancamentos, hoje)}
        meses={meses}
        previstos={prev}
        padrao={{ impostoPct: config.impostoPct, taxaBoleto: config.taxaBoleto, taxaCartaoPct: config.taxaCartaoPct }}
        leads={leads.map((l) => ({ id: l.id, titulo: l.titulo, fase: l.faseNome, orcamento: l.orcamento, chance: chance(l.faseChave), mesFecha: l.faseOrdem >= 6 ? 0 : l.faseOrdem >= 4 ? 1 : 2 }))}
      />
    </>
  );
}
