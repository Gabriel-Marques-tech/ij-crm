"use client";

import type { ReactNode } from "react";
import { Plus, Trash2 } from "lucide-react";
import { CAMPO } from "@/components/gg/ui";
import { Button } from "@/components/ui/button";
import { METODOS, ROTULO_METODO, type DadosContrato, type Metodo } from "@/lib/contratos/estruturado";

/** Campos de texto que recebem "Usar no contrato" (seleção no leitor de documentos). */
export const CAMPOS_USAR: { k: string; rotulo: string }[] = [
  { k: "objeto", rotulo: "Objeto (cláusula 1ª)" },
  { k: "artefato.novo", rotulo: "Novo artefato (título)" },
  { k: "artefato.item", rotulo: "Item do último artefato" },
  { k: "contratante.razaoSocial", rotulo: "Razão social" },
  { k: "contratante.formaJuridica", rotulo: "Forma jurídica" },
  { k: "contratante.cnpj", rotulo: "CNPJ" },
  { k: "contratante.endereco", rotulo: "Endereço" },
  { k: "contratante.cep", rotulo: "CEP" },
  { k: "contratante.cidade", rotulo: "Cidade" },
  { k: "contratante.repNome", rotulo: "Representante: nome" },
  { k: "contratante.repCargo", rotulo: "Representante: cargo" },
  { k: "contratante.repCpf", rotulo: "Representante: CPF" },
  { k: "contratante.repRg", rotulo: "Representante: RG" },
  { k: "pagamento.valorTotal", rotulo: "Valor total" },
];

/** Aplica um texto num campo de `CAMPOS_USAR`. Puro. */
export function usarEm(d: DadosContrato, k: string, texto: string): DadosContrato {
  const t = texto.replace(/\s+/g, " ").trim();
  if (k === "artefato.novo") return { ...d, artefatos: [...d.artefatos, { titulo: t.slice(0, 200), itens: [], semanas: "", valor: "" }] };
  if (k === "artefato.item") {
    if (!d.artefatos.length) return { ...d, artefatos: [{ titulo: "", itens: [t], semanas: "", valor: "" }] };
    const ult = d.artefatos[d.artefatos.length - 1];
    return { ...d, artefatos: [...d.artefatos.slice(0, -1), { ...ult, itens: [...ult.itens, t.slice(0, 500)] }] };
  }
  if (k === "objeto") return { ...d, objeto: t.slice(0, 3000) };
  const [g, c] = k.split(".") as [keyof DadosContrato, string];
  return { ...d, [g]: { ...(d[g] as object), [c]: t.slice(0, 300) } };
}

function Campo({ rotulo, children, largo }: { rotulo: string; children: ReactNode; largo?: boolean }) {
  return (
    <label className={largo ? "col-span-2 grid gap-1" : "grid min-w-0 gap-1"}>
      <span className="font-mono text-[10.5px] tracking-eyebrow text-fg-mute uppercase">{rotulo}</span>
      {children}
    </label>
  );
}

function Grupo({ titulo, children, aberto }: { titulo: string; children: ReactNode; aberto?: boolean }) {
  return (
    <details open={aberto} className="border-t border-border py-2 first:border-t-0">
      <summary className="cursor-pointer text-[13px] font-medium">{titulo}</summary>
      <div className="mt-2 grid grid-cols-2 gap-2">{children}</div>
    </details>
  );
}

/** Formulário de "Dados do contrato" (só Adm Fin, só no rascunho). */
export function DadosForm({ d, mudar }: { d: DadosContrato; mudar: (d: DadosContrato) => void }) {
  const txt = <G extends "contratante" | "contratada" | "testemunha">(g: G, c: keyof DadosContrato[G], rotulo: string, largo = false) => (
    <Campo rotulo={rotulo} largo={largo}>
      <input className={CAMPO} value={String(d[g][c])} onChange={(e) => mudar({ ...d, [g]: { ...d[g], [c]: e.target.value } })} />
    </Campo>
  );
  const raiz = (c: "prazoSemanas" | "multaAtrasoPct" | "jurosPct" | "suspendeDias" | "rodadasAjuste" | "diasValidacao" | "multaRescisoriaPct" | "suporteMeses" | "local", rotulo: string) => (
    <Campo rotulo={rotulo}>
      <input className={CAMPO} inputMode={c === "local" ? undefined : "decimal"} value={d[c]} onChange={(e) => mudar({ ...d, [c]: e.target.value })} />
    </Campo>
  );
  const art = d.artefatos;
  const setArt = (i: number, a: Partial<(typeof art)[number]>) => mudar({ ...d, artefatos: art.map((x, j) => (j === i ? { ...x, ...a } : x)) });
  const parc = d.pagamento.parcelas;
  const setParc = (lista: typeof parc) => mudar({ ...d, pagamento: { ...d.pagamento, parcelas: lista } });

  return (
    <div className="text-sm">
      <Grupo titulo="Contratante" aberto>
        {txt("contratante", "razaoSocial", "Razão social", true)}
        {txt("contratante", "formaJuridica", "Forma jurídica", true)}
        {txt("contratante", "cnpj", "CNPJ")}
        {txt("contratante", "cep", "CEP")}
        {txt("contratante", "endereco", "Endereço com número", true)}
        {txt("contratante", "cidade", "Cidade")}
        {txt("contratante", "uf", "UF")}
      </Grupo>
      <Grupo titulo="Representante da contratante">
        {txt("contratante", "repNome", "Nome completo", true)}
        {txt("contratante", "repNacionalidade", "Nacionalidade")}
        {txt("contratante", "repEstadoCivil", "Estado civil")}
        {txt("contratante", "repCargo", "Cargo", true)}
        {txt("contratante", "repCpf", "CPF")}
        {txt("contratante", "repRg", "RG")}
      </Grupo>
      <Grupo titulo="Representante da IJ (Presidência)">
        {txt("contratada", "repNome", "Nome", true)}
        {txt("contratada", "repNacionalidade", "Nacionalidade")}
        {txt("contratada", "repEstadoCivil", "Estado civil")}
        {txt("contratada", "repCpf", "CPF")}
        {txt("contratada", "repRg", "RG")}
        {txt("contratada", "repResidencia", "Residência (opcional)", true)}
      </Grupo>
      <Grupo titulo="Objeto e artefatos" aberto>
        <Campo rotulo="Objeto (cláusula 1ª)" largo>
          <textarea className={`${CAMPO} h-20 py-1.5`} value={d.objeto} onChange={(e) => mudar({ ...d, objeto: e.target.value })} />
        </Campo>
        {art.map((a, i) => (
          <div key={i} className="col-span-2 grid grid-cols-[1fr_4rem_6.5rem_auto] items-end gap-1.5 rounded-lg border border-border p-2">
            <Campo rotulo={`Artefato ${i + 1}`}>
              <input className={CAMPO} value={a.titulo} onChange={(e) => setArt(i, { titulo: e.target.value })} />
            </Campo>
            <Campo rotulo="Sem.">
              <input className={CAMPO} inputMode="numeric" value={a.semanas} onChange={(e) => setArt(i, { semanas: e.target.value })} />
            </Campo>
            <Campo rotulo="Valor">
              <input className={CAMPO} inputMode="decimal" value={a.valor} onChange={(e) => setArt(i, { valor: e.target.value })} placeholder="opcional" />
            </Campo>
            <Button type="button" size="icon-sm" variant="ghost" aria-label={`Remover artefato ${i + 1}`} onClick={() => mudar({ ...d, artefatos: art.filter((_, j) => j !== i) })}>
              <Trash2 />
            </Button>
            <div className="col-span-4">
              <Campo rotulo="Tópicos (um por linha)">
                <textarea className={`${CAMPO} h-16 py-1.5`} value={a.itens.join("\n")} onChange={(e) => setArt(i, { itens: e.target.value.split("\n") })} />
              </Campo>
            </div>
          </div>
        ))}
        <Button type="button" size="sm" variant="outline" className="col-span-2" onClick={() => mudar({ ...d, artefatos: [...art, { titulo: "", itens: [], semanas: "", valor: "" }] })}>
          <Plus /> Artefato
        </Button>
        {raiz("prazoSemanas", "Prazo total (semanas)")}
        {raiz("diasValidacao", "Validação (dias úteis)")}
      </Grupo>
      <Grupo titulo="Pagamento" aberto>
        <Campo rotulo="Valor total (R$)">
          <input className={CAMPO} inputMode="decimal" value={d.pagamento.valorTotal} onChange={(e) => mudar({ ...d, pagamento: { ...d.pagamento, valorTotal: e.target.value } })} />
        </Campo>
        <Campo rotulo="Método">
          <select className={CAMPO} value={d.pagamento.metodo} onChange={(e) => mudar({ ...d, pagamento: { ...d.pagamento, metodo: e.target.value as Metodo } })}>
            {METODOS.map((m) => (
              <option key={m} value={m}>
                {ROTULO_METODO[m]}
              </option>
            ))}
          </select>
        </Campo>
        {parc.map((p, i) => (
          <div key={i} className="col-span-2 grid grid-cols-[6.5rem_1fr_auto] items-end gap-1.5 rounded-lg border border-border p-2">
            <Campo rotulo={`${i + 1}ª parcela`}>
              <input className={CAMPO} inputMode="decimal" value={p.valor} onChange={(e) => setParc(parc.map((x, j) => (j === i ? { ...x, valor: e.target.value } : x)))} />
            </Campo>
            <Campo rotulo="Quando (marco)">
              <input className={CAMPO} value={p.marco} placeholder="na assinatura do contrato" onChange={(e) => setParc(parc.map((x, j) => (j === i ? { ...x, marco: e.target.value } : x)))} />
            </Campo>
            <Button type="button" size="icon-sm" variant="ghost" aria-label={`Remover parcela ${i + 1}`} onClick={() => setParc(parc.filter((_, j) => j !== i))}>
              <Trash2 />
            </Button>
            <div className="col-span-3">
              <Campo rotulo="ou data de vencimento">
                <input type="date" className={CAMPO} value={p.data} onChange={(e) => setParc(parc.map((x, j) => (j === i ? { ...x, data: e.target.value } : x)))} />
              </Campo>
            </div>
          </div>
        ))}
        <Button type="button" size="sm" variant="outline" className="col-span-2" onClick={() => setParc([...parc, { valor: "", marco: "", data: "" }])}>
          <Plus /> Parcela
        </Button>
        {raiz("multaAtrasoPct", "Multa atraso (%)")}
        {raiz("jurosPct", "Juros (% a.m.)")}
        {raiz("suspendeDias", "Suspende após (dias)")}
      </Grupo>
      <Grupo titulo="Condições">
        {raiz("rodadasAjuste", "Rodadas de ajuste")}
        {raiz("multaRescisoriaPct", "Multa rescisória (%)")}
        {raiz("suporteMeses", "Suporte (meses)")}
        <label className="flex items-center gap-2 self-end pb-1.5 text-[13px]">
          <input type="checkbox" checked={d.usoImagem} onChange={(e) => mudar({ ...d, usoImagem: e.target.checked })} /> Uso de imagem (portfólio)
        </label>
      </Grupo>
      <Grupo titulo="Testemunha, local e data">
        {txt("testemunha", "nome", "Testemunha", true)}
        {txt("testemunha", "cpf", "CPF")}
        {txt("testemunha", "rg", "RG")}
        {raiz("local", "Local")}
        <Campo rotulo="Data de assinatura">
          <input type="date" className={CAMPO} value={d.data} onChange={(e) => mudar({ ...d, data: e.target.value })} />
        </Campo>
      </Grupo>
    </div>
  );
}
