import Link from "next/link";
import { ChevronLeft, ChevronRight, Pencil } from "lucide-react";
import { cn } from "cn";
import { ErroCarregamento } from "@/components/erro-carregamento";
import { PageHeader } from "@/components/shell/page-header";
import { acessoAdmFin } from "@/lib/admfin/acesso";
import { FONTES_MEJ, carregarMetasMej, type LinhaMeta, type SituacaoMeta } from "@/lib/admfin/metas-mej";
import { exigirUsuario } from "@/lib/auth/atual";
import { comTratamento, ehInesperado } from "@/lib/erros/registrar";
import { diaEmFuso } from "@/lib/projetos/aging";
import { ComecarPadrao, EditorMetas } from "./editor";
import { fmtMeta } from "./formato";

export const metadata = { title: "Metas do MEJ" };

const SITUACAO: Record<SituacaoMeta, { ponto: string; texto: string }> = {
  batida: { ponto: "bg-success", texto: "Meta batida" },
  no_ritmo: { ponto: "bg-success", texto: "No ritmo" },
  atras: { ponto: "bg-warn", texto: "Atrás do ritmo" },
  sem_alvo: { ponto: "bg-fg-faint", texto: "Sem alvo definido" },
};

const BOTAO = "inline-flex h-8 items-center gap-1.5 rounded-lg border border-border px-2.5 text-sm font-medium hover:bg-surface-hover";
const DIA = 24 * 60 * 60 * 1000;

/**
 * Metas do MEJ do ano, da IJ inteira: todo membro vê; quem é do Adm Fin cria e edita.
 * Cada meta é um alvo: o anel é o quanto já foi feito; a marca no anel, onde deveríamos estar hoje.
 */
export default async function MetasMejPage({ searchParams }: { searchParams: Promise<{ ano?: string; editar?: string }> }) {
  const usuario = await exigirUsuario();
  const q = await searchParams;
  const hoje = diaEmFuso(new Date());
  const anoAtual = Number(hoje.slice(0, 4));
  const ano = /^\d{4}$/.test(q.ano ?? "") ? Math.min(2100, Math.max(2000, Number(q.ano))) : anoAtual;
  const dados = await comTratamento("pagina.metasmej", async () => ({ metas: await carregarMetasMej(ano), acesso: await acessoAdmFin(usuario) }));
  if (ehInesperado(dados)) return <ErroCarregamento codigo={dados.ref} />;
  const { metas, acesso } = dados;
  const editando = acesso.edita && q.editar === "1";
  const link = (a: number, editar = editando) => `/metas-mej?ano=${a}${editar ? "&editar=1" : ""}`;

  return (
    <>
      <PageHeader
        eyebrow="Inteli Júnior · Movimento Empresa Júnior"
        title={`Metas do MEJ ${ano}`}
        description="Onde a IJ quer chegar no ano. O CRM mede sozinho o que sabe (faturamento, projetos, membros executando); o resto o Adm Fin atualiza."
        actions={
          <>
            <Link href={link(ano - 1)} aria-label="Ano anterior" className={BOTAO}>
              <ChevronLeft className="size-4" />
            </Link>
            <Link href={link(ano + 1)} aria-label="Próximo ano" className={BOTAO}>
              <ChevronRight className="size-4" />
            </Link>
            {acesso.edita && metas.length > 0 ? (
              <Link href={link(ano, !editando)} className={BOTAO}>
                <Pencil className="size-3.5" />
                {editando ? "Concluir edição" : "Editar metas"}
              </Link>
            ) : null}
          </>
        }
      />

      {metas.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border p-10 text-center">
          <Alvo fracao={null} esperado={null} situacao="sem_alvo" tamanho={88} />
          <p className="mt-4 font-medium">Nenhuma meta do MEJ em {ano}.</p>
          {acesso.edita ? (
            <>
              <p className="mt-1 text-sm text-fg-mute">Comece pelas quatro de sempre (faturamento, projetos vendidos, projetos executados e membros executando) e ajuste os alvos.</p>
              <ComecarPadrao ano={ano} />
            </>
          ) : (
            <p className="mt-1 text-sm text-fg-mute">O Adm Fin ainda não cadastrou as metas deste ano.</p>
          )}
        </div>
      ) : editando ? (
        <EditorMetas ano={ano} metas={metas} fontes={Object.entries(FONTES_MEJ).map(([k, v]) => ({ chave: k, rotulo: v.rotulo, formato: v.formato }))} />
      ) : (
        <div className="space-y-6">
          <Ano ano={ano} hoje={hoje} metas={metas} />
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
            {metas.map((m) => (
              <Meta key={m.id} m={m} />
            ))}
          </div>
          <p className="text-xs text-fg-faint">A marca no anel é onde a meta deveria estar hoje: o alvo vezes a parte do ano que já passou (metas em % valem o alvo inteiro o ano todo). Até 5% abaixo dela ainda conta como no ritmo.</p>
        </div>
      )}
    </>
  );
}

/** A régua do ano: quanto já passou e o placar das metas. */
function Ano({ ano, hoje, metas }: { ano: number; hoje: string; metas: LinhaMeta[] }) {
  const de = Date.parse(`${ano}-01-01`);
  const ate = Date.parse(`${ano + 1}-01-01`);
  const agora = Date.parse(hoje);
  const fracao = Math.min(1, Math.max(0, (agora - de) / (ate - de)));
  const faltam = Math.max(0, Math.round((ate - agora) / DIA));
  const comAlvo = metas.filter((m) => m.situacao !== "sem_alvo");
  const bem = comAlvo.filter((m) => m.situacao === "batida" || m.situacao === "no_ritmo").length;
  const batidas = comAlvo.filter((m) => m.situacao === "batida").length;
  return (
    <section aria-label={`Ano de ${ano}`} className="rounded-xl border border-border bg-surface px-5 py-4">
      <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
        <p className="text-lg font-medium">
          {comAlvo.length === 0 ? "Nenhuma meta com alvo ainda" : `${bem} de ${comAlvo.length} ${comAlvo.length === 1 ? "meta no ritmo" : "metas no ritmo"}`}
          {batidas ? <span className="text-fg-mute"> · {batidas} {batidas === 1 ? "batida" : "batidas"}</span> : null}
        </p>
        <p className="font-mono text-xs uppercase tracking-eyebrow text-fg-mute">
          {fracao >= 1 ? `${ano} encerrado` : fracao <= 0 ? `${ano} ainda não começou` : `${Math.round(fracao * 100)}% do ano · faltam ${faltam} dias`}
        </p>
      </div>
      <div className="relative mt-3 h-1.5 rounded-full bg-surface-strong">
        <div className="h-full rounded-full bg-fg-faint" style={{ width: `${fracao * 100}%` }} />
        {fracao > 0 && fracao < 1 ? <span aria-hidden className="absolute top-1/2 size-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-surface bg-foreground" style={{ left: `${fracao * 100}%` }} /> : null}
      </div>
      <div className="mt-1.5 flex justify-between font-mono text-[11px] text-fg-faint">
        <span>jan</span>
        <span>dez</span>
      </div>
    </section>
  );
}

function Meta({ m }: { m: LinhaMeta }) {
  const s = SITUACAO[m.situacao];
  const fracao = m.alvo ? m.atual / m.alvo : null;
  const falta = m.alvo ? m.alvo - m.atual : null;
  return (
    <article className={cn("flex min-w-0 items-center gap-4 rounded-xl border bg-surface p-4 sm:gap-5 sm:p-5", m.situacao === "batida" ? "border-success/40" : "border-border")}>
      <Alvo fracao={fracao} esperado={m.alvo ? (m.esperado ?? 0) / m.alvo : null} situacao={m.situacao} tamanho={112} />
      <div className="min-w-0 flex-1">
        <h2 className="truncate text-base font-semibold" title={m.nome}>
          {m.nome}
        </h2>
        <p className="mt-2 truncate font-mono text-2xl font-semibold tabular" title={fmtMeta(m.atual, m.formato)}>
          {fmtMeta(m.atual, m.formato)}
        </p>
        <p className="truncate text-sm text-fg-mute">{m.alvo === null ? "sem alvo" : `de ${fmtMeta(m.alvo, m.formato)}`}</p>
        <p className="mt-3 flex items-center gap-1.5 text-sm">
          <span aria-hidden className={cn("size-2 shrink-0 rounded-full", s.ponto)} />
          {s.texto}
        </p>
        <p className="mt-0.5 truncate text-xs text-fg-faint">
          {falta !== null && falta > 0 ? `faltam ${fmtMeta(falta, m.formato)}` : m.alvo ? "alvo alcançado" : "o Adm Fin define o alvo"}
          {m.alvo && m.esperado !== null && m.situacao !== "batida" ? ` · hoje: ${fmtMeta(m.esperado, m.formato)}` : null}
        </p>
        <p className="mt-2 truncate font-mono text-[10.5px] uppercase tracking-eyebrow text-fg-faint" title={m.fonte ? FONTES_MEJ[m.fonte].rotulo : undefined}>
          {m.fonte ? "medido pelo CRM" : "atualizado pelo Adm Fin"}
        </p>
      </div>
    </article>
  );
}

/**
 * O alvo: círculos concêntricos (o símbolo da meta) com o anel de progresso por fora e,
 * nele, a marca de onde deveria estar hoje. Batida = anel inteiro em verde.
 */
function Alvo({ fracao, esperado, situacao, tamanho }: { fracao: number | null; esperado: number | null; situacao: SituacaoMeta; tamanho: number }) {
  const r = 44;
  const c = 2 * Math.PI * r;
  const p = fracao === null ? 0 : Math.min(1, Math.max(0, fracao));
  const cor = situacao === "batida" ? "var(--success)" : "var(--primary)";
  const ang = esperado === null ? null : Math.min(1, Math.max(0, esperado)) * 2 * Math.PI - Math.PI / 2;
  const pct = fracao === null ? "—" : `${Math.round(fracao * 100)}%`;
  return (
    <svg width={tamanho} height={tamanho} viewBox="0 0 100 100" role="img" aria-label={fracao === null ? "Sem alvo" : `${pct} do alvo`} className="mx-auto shrink-0">
      <circle cx="50" cy="50" r={r} fill="none" stroke="var(--surface-strong)" strokeWidth="7" strokeDasharray={fracao === null ? "3 4" : undefined} />
      {/* miolo do alvo */}
      <circle cx="50" cy="50" r="31" fill="none" stroke="var(--border-strong)" strokeWidth="1.25" />
      <circle cx="50" cy="50" r="20" fill="none" stroke="var(--border-strong)" strokeWidth="1.25" />
      <circle cx="50" cy="50" r="9" fill={situacao === "batida" ? "var(--success)" : "var(--surface-strong)"} />
      {p > 0 ? <circle cx="50" cy="50" r={r} fill="none" stroke={cor} strokeWidth="7" strokeLinecap="round" strokeDasharray={`${c * p} ${c}`} transform="rotate(-90 50 50)" /> : null}
      {ang !== null && situacao !== "batida" ? <circle cx={50 + r * Math.cos(ang)} cy={50 + r * Math.sin(ang)} r="4.5" fill="var(--foreground)" stroke="var(--surface)" strokeWidth="2" /> : null}
      <text x="50" y="54" textAnchor="middle" className="fill-foreground font-mono" fontSize="13" fontWeight="600">
        {situacao === "batida" ? "" : pct}
      </text>
    </svg>
  );
}
