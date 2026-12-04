import type { Formato } from "@/lib/admfin/metas-mej";

const BRL = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });
const NUM = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 1 });

export const fmtMeta = (v: number, f: Formato) => (f === "BRL" ? BRL.format(v) : f === "PERCENTUAL" ? `${NUM.format(v)}%` : NUM.format(v));
