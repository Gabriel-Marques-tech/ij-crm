"use client";

import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { MensagemErro } from "@/components/erros/mensagem-erro";
import { CAMPO } from "@/components/gg/ui";
import { useAcao } from "@/components/gg/use-acao";
import { Button } from "@/components/ui/button";
import type { Formato, LinhaMeta } from "@/lib/admfin/metas-mej";
import { criarMetasPadraoAction, excluirMetaMejAction, salvarMetaMejAction } from "@/app/(app)/adm-fin/acoes-financeiro";

type Fonte = { chave: string; rotulo: string; formato: Formato };
const FORMATOS: { v: Formato; r: string }[] = [
  { v: "BRL", r: "R$" },
  { v: "NUMERO", r: "Número" },
  { v: "PERCENTUAL", r: "%" },
];
const MANUAL = "";
/** "61.560,50" / "61560.5" / "" → número ou null. */
function lerNumero(s: string): number | null | undefined {
  const t = s.trim();
  if (!t) return null;
  // pt-BR: vírgula é decimal e ponto é milhar ("300.000" = trezentos mil, "1.234,5").
  const n = Number(t.includes(",") || /^\d{1,3}(\.\d{3})+$/.test(t) ? t.replace(/\./g, "").replace(",", ".") : t);
  return Number.isFinite(n) && n >= 0 ? n : undefined;
}
const mostrar = (n: number | null) => (n === null ? "" : String(n).replace(".", ","));

export function ComecarPadrao({ ano }: { ano: number }) {
  const { pendente, erro, rodar } = useAcao();
  return (
    <div className="mt-4 flex flex-col items-center gap-2">
      <Button onClick={() => rodar(() => criarMetasPadraoAction(ano), "criar as metas padrão")} disabled={pendente}>
        Começar com as metas padrão
      </Button>
      <MensagemErro falha={erro} />
    </div>
  );
}

/** Uma linha por meta, cada uma com o próprio Salvar; a última linha cria uma meta nova. */
export function EditorMetas({ ano, metas, fontes }: { ano: number; metas: LinhaMeta[]; fontes: Fonte[] }) {
  return (
    <div className="overflow-x-auto rounded-xl border border-border bg-surface">
      <div className="min-w-[56rem]">
        <div className="grid grid-cols-[minmax(0,1.4fr)_6.5rem_minmax(0,1.6fr)_8rem_8rem_auto] gap-2 border-b border-border px-3 py-2 font-mono text-[11px] uppercase tracking-eyebrow text-fg-mute">
          <span>Meta</span>
          <span>Formato</span>
          <span>Quem mede</span>
          <span>Alvo</span>
          <span>Valor atual</span>
          <span className="w-[8.5rem]" />
        </div>
        {metas.map((m) => (
          <LinhaEditor key={m.id} ano={ano} meta={m} fontes={fontes} />
        ))}
        <LinhaEditor key={`nova-${metas.length}`} ano={ano} fontes={fontes} />
      </div>
    </div>
  );
}

function LinhaEditor({ ano, meta, fontes }: { ano: number; meta?: LinhaMeta; fontes: Fonte[] }) {
  const { pendente, erro, setErro, rodar } = useAcao();
  const [formato, setFormato] = useState<Formato>(meta?.formato ?? "NUMERO");
  const [fonte, setFonte] = useState<string>(meta?.fonte ?? MANUAL);
  const nova = !meta;
  return (
    <form
      className="grid grid-cols-[minmax(0,1.4fr)_6.5rem_minmax(0,1.6fr)_8rem_8rem_auto] items-start gap-2 border-b border-border px-3 py-2.5 last:border-0"
      onSubmit={(e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        const alvo = lerNumero(String(f.get("alvo") ?? ""));
        const atualManual = lerNumero(String(f.get("atual") ?? ""));
        if (alvo === undefined || atualManual === undefined) return setErro({ texto: "Use só números (ex.: 120000 ou 120.000,00)." });
        const form = e.currentTarget;
        rodar(
          () => salvarMetaMejAction(meta?.id ?? null, { ano, nome: String(f.get("nome") ?? ""), formato, alvo, fonte: fonte || null, atualManual }),
          nova ? "adicionar a meta" : "salvar a meta",
          () => {
            if (nova) {
              form.reset();
              setFonte(MANUAL);
            }
          },
        );
      }}
    >
      <input name="nome" required maxLength={80} defaultValue={meta?.nome ?? ""} placeholder={nova ? "Nova meta (ex.: NPS dos clientes)" : undefined} aria-label="Nome da meta" className={CAMPO} />
      <select
        aria-label="Formato"
        value={formato}
        onChange={(e) => {
          const f = e.target.value as Formato;
          setFormato(f);
          // A fonte do CRM tem formato próprio: trocar o formato desliga a fonte que não serve mais.
          if (fonte && fontes.find((x) => x.chave === fonte)?.formato !== f) setFonte(MANUAL);
        }}
        className={CAMPO}
      >
        {FORMATOS.map((x) => (
          <option key={x.v} value={x.v}>
            {x.r}
          </option>
        ))}
      </select>
      <select
        aria-label="Quem mede"
        value={fonte}
        onChange={(e) => {
          setFonte(e.target.value);
          const f = fontes.find((x) => x.chave === e.target.value);
          if (f) setFormato(f.formato);
        }}
        className={CAMPO}
      >
        <option value={MANUAL}>Digitado aqui</option>
        {fontes.map((x) => (
          <option key={x.chave} value={x.chave}>
            CRM · {x.rotulo}
          </option>
        ))}
      </select>
      <input name="alvo" inputMode="decimal" defaultValue={mostrar(meta?.alvo ?? null)} placeholder="sem alvo" aria-label="Alvo" className={`${CAMPO} font-mono`} />
      {fonte ? (
        <span className="flex h-8 items-center px-1 text-xs text-fg-faint">{meta?.fonte === fonte ? "medido pelo CRM" : "o CRM mede ao salvar"}</span>
      ) : (
        <input name="atual" inputMode="decimal" defaultValue={mostrar(meta?.atualManual ?? null)} placeholder="0" aria-label="Valor atual" className={`${CAMPO} font-mono`} />
      )}
      <div className="flex w-[8.5rem] items-center justify-end gap-1">
        <Button type="submit" size="sm" variant={nova ? "default" : "outline"} disabled={pendente}>
          {nova ? (
            <>
              <Plus className="size-3.5" />
              Adicionar
            </>
          ) : (
            "Salvar"
          )}
        </Button>
        {meta ? (
          <Button type="button" size="sm" variant="ghost" aria-label={`Excluir ${meta.nome}`} disabled={pendente} onClick={() => rodar(() => excluirMetaMejAction(meta.id), "excluir a meta")}>
            <Trash2 className="size-3.5" />
          </Button>
        ) : null}
      </div>
      {erro ? (
        <div className="col-span-full">
          <MensagemErro falha={erro} />
        </div>
      ) : null}
    </form>
  );
}
