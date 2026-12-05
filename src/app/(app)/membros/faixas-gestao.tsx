import Link from "next/link";
import { CriaFicha } from "./cria-ficha";

export type PedidoSenha = { membroId: string | null; nome: string; email: string; pedidoEm: string; soAdmin: boolean };
export type ContaSemFicha = { usuarioId: string; nome: string; email: string };

/** Só conta ATIVA entra na faixa: criar ficha para conta desativada não faz sentido (ela não entra no CRM). */
export function contasSemFicha(contas: { id: string; nome: string; email: string; ativo: boolean }[], membros: { usuarioId: string | null }[]): ContaSemFicha[] {
  const comFicha = new Set(membros.flatMap((m) => (m.usuarioId ? [m.usuarioId] : [])));
  return contas.filter((c) => c.ativo && !comFicha.has(c.id)).map((c) => ({ usuarioId: c.id, nome: c.nome, email: c.email }));
}

const fmt = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", year: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "America/Sao_Paulo" });
const quando = (iso: string) => fmt.format(new Date(iso)).replace(", ", " ");

/**
 * Faixas da página Membros, só para a gestão (quem chama decide; os dados só são carregados para ela):
 * pedidos de nova senha (GAB-43) e contas do CRM que ainda não têm ficha. Sem nada a mostrar, não ocupa lugar.
 */
export function FaixasGestao({ pedidos, semFicha }: { pedidos: PedidoSenha[]; semFicha: ContaSemFicha[] }) {
  if (!pedidos.length && !semFicha.length) return null;
  return (
    <>
      {pedidos.length > 0 ? (
        <section className="rounded-xl border border-l-2 border-border border-l-danger bg-surface p-4">
          <p className="eyebrow mb-2">
            pedidos de nova senha · <span className="font-mono">{pedidos.length}</span>
          </p>
          <ul className="space-y-1 text-sm">
            {pedidos.map((p, i) => (
              <li key={`${p.email}-${i}`} className="flex flex-wrap items-baseline gap-x-2">
                {p.membroId ? (
                  <Link href={`/membros/${p.membroId}`} className="font-medium hover:underline">
                    {p.nome}
                  </Link>
                ) : (
                  <span className="font-medium">{p.nome}</span>
                )}
                <span className="font-mono text-xs text-fg-mute">{p.email}</span>
                <span className="font-mono text-xs text-fg-faint">{quando(p.pedidoEm)}</span>
                {p.soAdmin ? <span className="text-xs text-fg-faint">· só um admin pode gerar o link</span> : null}
              </li>
            ))}
          </ul>
          <p className="mt-2 text-xs text-fg-faint">Confirme com a pessoa por outro canal e gere o link em Redefinir senha, na ficha dela (vale 1 h, uso único).</p>
        </section>
      ) : null}
      {semFicha.length > 0 ? (
        <section className="rounded-xl border border-l-2 border-border border-l-warn bg-surface p-4">
          <p className="eyebrow mb-2">
            contas sem ficha · <span className="font-mono">{semFicha.length}</span>
          </p>
          <ul className="space-y-1.5 text-sm">
            {semFicha.map((c) => (
              <li key={c.usuarioId} className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <span className="font-medium">{c.nome}</span>
                <span className="font-mono text-xs text-fg-mute">{c.email}</span>
                <CriaFicha usuarioId={c.usuarioId} />
              </li>
            ))}
          </ul>
          <p className="mt-2 text-xs text-fg-faint">Estas contas entram no CRM, mas a pessoa não está no organograma. Criar a ficha a liga à conta; depois dá para dar posição a ela.</p>
        </section>
      ) : null}
    </>
  );
}
