import Link from "next/link";
import { MenuOcupacao } from "@/components/gg/acoes-ocupacao";
import { Chip } from "@/components/gg/ui";
import type { AreaPosicoes, OcupacaoDaConta } from "@/lib/auth/cadastro";
import { podeAtribuirPapel } from "@/lib/auth/papeis";
import { HREF_MEMBROS } from "@/lib/gg/membros";
import type { Papel } from "@prisma/client";
import { PosicoesUsuario } from "../_conta/posicoes-usuario";

export type LinhaPosicao = { ocupacaoId: string; posicaoId: string; nome: string; rotulo: string; principal: boolean; inicio: string };

/**
 * Atribuir/encerrar posição recalculando a conta: gestor/admin, com a régua de papéis, e na própria
 * conta só o admin (como na edição de usuário). Quem decide de fato é o servidor; isto só mostra o controle.
 */
export function podePosicoesDaConta(ator: { id: string; papel: Papel }, conta: { id: string; papel: Papel } | null): boolean {
  return !!conta && podeAtribuirPapel(ator.papel, conta.papel) && (conta.id !== ator.id || ator.papel === "ADMIN");
}

/** Corpo do painel "Posições atuais" da ficha (a moldura Painel fica na página). */
export function PosicoesAtuais({
  linhas,
  membroNome,
  posicoes,
  hoje,
  editor,
  podeNaConta,
  contaId,
  ocupacoes,
  areas,
  temAreaGG,
}: {
  linhas: readonly LinhaPosicao[];
  membroNome: string;
  posicoes: { id: string; nome: string }[];
  hoje: string;
  editor: boolean;
  podeNaConta: boolean;
  contaId: string | null;
  ocupacoes: readonly OcupacaoDaConta[];
  areas: readonly AreaPosicoes[];
  temAreaGG: boolean;
}) {
  return (
    <>
      <ul className="divide-y divide-border/60">
        {linhas.map((o) => (
          <li key={o.ocupacaoId} className="flex items-center gap-3 px-4 py-3 text-sm">
            <span className="min-w-0 flex-1">
              {o.nome} {o.principal ? <Chip tom="gg">principal</Chip> : null}
              <span className="block text-xs text-fg-faint">{o.rotulo}</span>
            </span>
            <span className="font-mono text-xs text-fg-soft">{o.inicio} → hoje</span>
            {editor ? <MenuOcupacao posicao={{ id: o.posicaoId, nome: o.nome }} ocupantes={[{ ocupacaoId: o.ocupacaoId, nome: membroNome, principal: o.principal }]} posicoes={posicoes} hoje={hoje} semEncerrar={podeNaConta} /> : null}
          </li>
        ))}
        {!linhas.length ? (
          <li className="px-4 py-3 text-sm text-fg-faint">
            Sem posição atual. {editor ? <Link href={`${HREF_MEMBROS}?visao=organograma`} className="underline">Atribuir no organograma</Link> : null}
          </li>
        ) : null}
      </ul>
      {podeNaConta && contaId ? (
        <div className="space-y-2 border-t border-border px-4 py-3">
          <p className="text-xs text-fg-mute">Atribuir ou encerrar posição (a conta no CRM é recalculada)</p>
          <PosicoesUsuario usuarioId={contaId} ocupacoes={ocupacoes} areas={areas} temAreaGG={temAreaGG} />
        </div>
      ) : null}
    </>
  );
}
