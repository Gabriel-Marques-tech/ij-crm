import { notFound } from "next/navigation";
import { ErroCarregamento } from "@/components/erro-carregamento";
import { PageHeader } from "@/components/shell/page-header";
import { acessoAdmFin } from "@/lib/admfin/acesso";
import { carregarConfig, fasesDeVendas } from "@/lib/admfin/servico";
import { exigirUsuario } from "@/lib/auth/atual";
import { comTratamento, ehInesperado } from "@/lib/erros/registrar";
import { FormConfig } from "./form";

export const metadata = { title: "Configurações · Adm Fin" };

/** Configurações do Financeiro (só quem edita): saldo de partida, imposto, taxas e chance por fase. */
export default async function ConfiguracoesPage() {
  const usuario = await exigirUsuario();
  if (!(await acessoAdmFin(usuario)).edita) notFound();
  const dados = await comTratamento("pagina.admfin.config", async () => ({ config: await carregarConfig(), fases: await fasesDeVendas() }));
  if (ehInesperado(dados)) return <ErroCarregamento codigo={dados.ref} />;
  return (
    <>
      <PageHeader eyebrow="Adm Fin · Configurações" title="Configurações do financeiro" description="O saldo de partida do caixa e os padrões do simulador. A chance por fase vale para os leads abertos de Vendas." />
      <FormConfig config={dados.config} fases={dados.fases} />
    </>
  );
}
