/**
 * Financeiro do Adm Fin, parte pura (sem banco). Dinheiro em CENTAVOS inteiros: somas exatas,
 * nada de float acumulando. Dias são `YYYY-MM-DD` civis de São Paulo; meses, `YYYY-MM`.
 *
 * - Saldo = saldo inicial (na data dele) + lançamentos REALIZADOS daquele dia em diante.
 * - Previstos são calculados, não gravados: parcelas não pagas com vencimento + ocorrências das
 *   recorrências ativas no horizonte (menos as que já viraram lançamento no mês).
 * - Recorrência guarda o valor POSITIVO e é sempre saída (gasto fixo).
 */
import type { FrequenciaRecorrencia, MetodoPagamento } from "@prisma/client";

export type Centavos = number;

/** Decimal(14,2) do Prisma (ou string/number) → centavos. `Math.round` absorve o erro do float. */
export const paraCentavos = (v: { toString(): string } | string | number): Centavos => Math.round(Number(String(v)) * 100);
/** Centavos → string com 2 casas (para gravar em Decimal). */
export const deCentavos = (c: Centavos): string => (c / 100).toFixed(2);

/** "−1.234,56", "R$ 450", "-450.5" → centavos com sinal. null se não for número. */
export function lerValor(t: string): Centavos | null {
  const s = t.replace(/[R$\s]/g, "").replace(/[−–]/g, "-");
  if (!/^[+-]?[\d.,]+$/.test(s)) return null;
  // Vírgula é o decimal (pt-BR); sem vírgula, ponto com 1–2 casas no fim também é decimal.
  const norm = s.includes(",") ? s.replace(/\./g, "").replace(",", ".") : /\.\d{1,2}$/.test(s) ? s : s.replace(/\./g, "");
  const n = Number(norm);
  return Number.isFinite(n) ? Math.round(n * 100) : null;
}

// ---------------------------------------------------------------- datas

const MES_MS = (a: number, m: number) => new Date(Date.UTC(a, m, 1));
export const mesDe = (dia: string) => dia.slice(0, 7);
export function somarMeses(mes: string, n: number): string {
  const d = MES_MS(Number(mes.slice(0, 4)), Number(mes.slice(5, 7)) - 1 + n);
  return d.toISOString().slice(0, 7);
}
/** Meses de `de` até `ate`, inclusivos. */
export function mesesEntre(de: string, ate: string): string[] {
  const r: string[] = [];
  for (let m = de; m <= ate; m = somarMeses(m, 1)) r.push(m);
  return r;
}
export function ultimoDiaDoMes(mes: string): number {
  return new Date(Date.UTC(Number(mes.slice(0, 4)), Number(mes.slice(5, 7)), 0)).getUTCDate();
}
const diaNoMes = (mes: string, dia: number) => `${mes}-${String(Math.min(dia, ultimoDiaDoMes(mes))).padStart(2, "0")}`;
export function diasEntreDatas(de: string, ate: string): number {
  return Math.round((Date.parse(`${ate}T00:00:00Z`) - Date.parse(`${de}T00:00:00Z`)) / 86_400_000);
}
export function somarDiasData(dia: string, n: number): string {
  return new Date(Date.parse(`${dia}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
}
const NOME_MES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
/** `2026-12` → `dez`; com `ano`: `dez/26`. */
export const rotuloMes = (mes: string, ano = false) => `${NOME_MES[Number(mes.slice(5, 7)) - 1]}${ano ? `/${mes.slice(2, 4)}` : ""}`;

// ---------------------------------------------------------------- caixa

export type LancamentoCalc = {
  dia: string;
  valor: Centavos;
  categoria: string;
  realizado: boolean;
  /** É estorno de outro lançamento: corrige o lado do original (estorno de saída reduz as saídas). */
  estorno: boolean;
  projetoId?: string | null;
};

export type ConfigCalc = { saldoInicial: Centavos; saldoInicialEm: string };

const conta = (c: ConfigCalc, l: LancamentoCalc) => l.realizado && l.dia >= c.saldoInicialEm;

/** Saldo no fim do dia `ate`. */
export function saldoEm(c: ConfigCalc, lancs: readonly LancamentoCalc[], ate: string): Centavos {
  let s = c.saldoInicial;
  for (const l of lancs) if (conta(c, l) && l.dia <= ate) s += l.valor;
  return s;
}

/** Lado de um lançamento: entrada ou saída (estorno fica no lado do que ele desfaz, com o sinal trocado). */
function lado(l: LancamentoCalc): { entrada: Centavos; saida: Centavos } {
  if (l.estorno) return l.valor > 0 ? { entrada: 0, saida: -l.valor } : { entrada: l.valor, saida: 0 };
  return l.valor >= 0 ? { entrada: l.valor, saida: 0 } : { entrada: 0, saida: -l.valor };
}

export type FluxoMes = { mes: string; entradas: Centavos; saidas: Centavos };

/** Entradas e saídas realizadas por mês (saídas positivas). */
export function fluxoMensal(lancs: readonly LancamentoCalc[], meses: readonly string[]): FluxoMes[] {
  const por = new Map(meses.map((m) => [m, { mes: m, entradas: 0, saidas: 0 }]));
  for (const l of lancs) {
    const f = l.realizado ? por.get(mesDe(l.dia)) : undefined;
    if (!f) continue;
    const x = lado(l);
    f.entradas += x.entrada;
    f.saidas += x.saida;
  }
  return [...por.values()];
}

export function totalFluxo(lancs: readonly LancamentoCalc[], de: string, ate: string): { entradas: Centavos; saidas: Centavos } {
  const t = { entradas: 0, saidas: 0 };
  for (const l of lancs) {
    if (!l.realizado || l.dia < de || l.dia > ate) continue;
    const x = lado(l);
    t.entradas += x.entrada;
    t.saidas += x.saida;
  }
  return t;
}

/** Saídas realizadas por categoria em [de, ate] (positivas, maiores primeiro; estornos já descontados). */
export function saidasPorCategoria(lancs: readonly LancamentoCalc[], de: string, ate: string): { categoria: string; total: Centavos }[] {
  const por = new Map<string, number>();
  for (const l of lancs) {
    if (!l.realizado || l.dia < de || l.dia > ate) continue;
    const s = lado(l).saida;
    if (s !== 0) por.set(l.categoria, (por.get(l.categoria) ?? 0) + s);
  }
  return [...por].map(([categoria, total]) => ({ categoria, total })).filter((c) => c.total > 0).sort((a, b) => b.total - a.total);
}

// ---------------------------------------------------------------- recorrências e previstos

export type RecorrenciaCalc = {
  id: string;
  nome: string;
  valor: Centavos;
  frequencia: FrequenciaRecorrencia;
  dia: number;
  mes: number | null;
  inicio: string;
  fim: string | null;
  ativo: boolean;
  categoria: string;
  metodo: MetodoPagamento;
};

/** Dias das ocorrências de uma recorrência em [de, ate]. */
export function ocorrencias(r: RecorrenciaCalc, de: string, ate: string): string[] {
  if (!r.ativo) return [];
  const ref = r.mes ?? Number(r.inicio.slice(5, 7));
  const out: string[] = [];
  for (const mes of mesesEntre(mesDe(de), mesDe(ate))) {
    const m = Number(mes.slice(5, 7));
    if (r.frequencia === "ANUAL" && m !== ref) continue;
    if (r.frequencia === "TRIMESTRAL" && (((m - ref) % 3) + 3) % 3 !== 0) continue;
    const dia = diaNoMes(mes, r.dia);
    if (dia < de || dia > ate || dia < r.inicio || (r.fim && dia > r.fim)) continue;
    out.push(dia);
  }
  return out;
}

/** Custo mensal equivalente das recorrências ativas (trimestral ÷ 3, anual ÷ 12). */
export function gastoRecorrenteMensal(rs: readonly RecorrenciaCalc[]): Centavos {
  let s = 0;
  for (const r of rs) if (r.ativo) s += r.frequencia === "MENSAL" ? r.valor : r.frequencia === "TRIMESTRAL" ? r.valor / 3 : r.valor / 12;
  return Math.round(s);
}

/** Meses de fôlego: saldo ÷ gasto recorrente mensal (null sem gasto). */
export const folego = (saldo: Centavos, mensal: Centavos): number | null => (mensal > 0 ? saldo / mensal : null);

/** Próxima ocorrência a partir de `hoje` (procura até 13 meses). */
export function proximaOcorrencia(r: RecorrenciaCalc, hoje: string): string | null {
  return ocorrencias(r, hoje, `${somarMeses(mesDe(hoje), 13)}-01`)[0] ?? null;
}

export type ParcelaCalc = {
  id: string;
  projetoId: string;
  projeto: string;
  numero: number;
  /** Quantas parcelas o projeto tem (para "2/3"). */
  de: number;
  valor: Centavos;
  vencimento: string | null;
  marco: string | null;
  metodo: MetodoPagamento;
  pagoEm: string | null;
};

export type Previsto = {
  dia: string;
  /** Com sinal: parcela > 0, recorrência < 0. */
  valor: Centavos;
  descricao: string;
  tipo: "parcela" | "recorrencia";
  refId: string;
  projetoId: string | null;
  /** Título do projeto (parcela) e "n/N". */
  projeto: string | null;
  parcela: string | null;
  categoria: string;
  metodo: MetodoPagamento;
  /** Parcela vencida e não paga. */
  atrasada: boolean;
};

/**
 * Previstos em [de, ate]: parcelas não pagas com vencimento até `ate` (as atrasadas entram no dia `de`,
 * marcadas) e ocorrências das recorrências. `jaLancadas`: "recorrenciaId|YYYY-MM" que já têm lançamento.
 */
export function previstos(parcelas: readonly ParcelaCalc[], recorrencias: readonly RecorrenciaCalc[], de: string, ate: string, jaLancadas: ReadonlySet<string> = new Set()): Previsto[] {
  const out: Previsto[] = [];
  for (const p of parcelas) {
    if (p.pagoEm || !p.vencimento || p.vencimento > ate) continue;
    const atrasada = p.vencimento < de;
    out.push({ dia: atrasada ? de : p.vencimento, valor: p.valor, descricao: `${p.projeto} ${p.numero}/${p.de}`, tipo: "parcela", refId: p.id, projetoId: p.projetoId, projeto: p.projeto, parcela: `${p.numero}/${p.de}`, categoria: "Receita de projeto", metodo: p.metodo, atrasada });
  }
  for (const r of recorrencias)
    for (const dia of ocorrencias(r, de, ate))
      if (!jaLancadas.has(`${r.id}|${mesDe(dia)}`)) out.push({ dia, valor: -r.valor, descricao: r.nome, tipo: "recorrencia", refId: r.id, projetoId: null, projeto: null, parcela: null, categoria: r.categoria, metodo: r.metodo, atrasada: false });
  return out.sort((a, b) => a.dia.localeCompare(b.dia) || b.valor - a.valor);
}

/** Saldo no fim de cada mês somando os previstos ao saldo de partida. */
export function projetarSaldo(partida: Centavos, prev: readonly Previsto[], meses: readonly string[]): Centavos[] {
  let s = partida;
  return meses.map((m) => {
    for (const p of prev) if (mesDe(p.dia) === m) s += p.valor;
    return s;
  });
}

/** Situação de uma parcela para o ponto colorido e o texto. */
export function situacaoParcela(p: Pick<ParcelaCalc, "pagoEm" | "vencimento" | "marco">, hoje: string): { tom: "ok" | "warn" | "danger" | "mute"; texto: string } {
  const ddmm = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;
  if (p.pagoEm) {
    const atraso = p.vencimento ? diasEntreDatas(p.vencimento, p.pagoEm) : 0;
    return { tom: "ok", texto: `paga ${ddmm(p.pagoEm)}${atraso > 0 ? ` · ${atraso} ${atraso === 1 ? "dia" : "dias"} depois` : ""}` };
  }
  if (!p.vencimento) return { tom: "mute", texto: p.marco ? `aguarda ${p.marco}` : "sem data" };
  const d = diasEntreDatas(hoje, p.vencimento);
  if (d < 0) return { tom: "danger", texto: `atrasada ${-d} ${d === -1 ? "dia" : "dias"}` };
  if (d === 0) return { tom: "warn", texto: "vence hoje" };
  if (d <= 7) return { tom: "warn", texto: `vence em ${d} ${d === 1 ? "dia" : "dias"}` };
  return { tom: "mute", texto: `vence ${ddmm(p.vencimento)}` };
}

/** Cláusula de atraso do contrato: multa de 2% + juros de 1% ao mês ou fração. */
export function encargosAtraso(valor: Centavos, diasAtraso: number): { multa: Centavos; juros: Centavos; total: Centavos } {
  if (diasAtraso <= 0) return { multa: 0, juros: 0, total: valor };
  const multa = Math.round(valor * 0.02);
  const juros = Math.round(valor * 0.01 * Math.ceil(diasAtraso / 30));
  return { multa, juros, total: valor + multa + juros };
}

// ---------------------------------------------------------------- simulador

export const PLANOS = {
  a_vista: { rotulo: "À vista", parcelas: [[0, 1]] },
  "50_50": { rotulo: "50/50", parcelas: [[0, 1], [2, 1]] },
  "40_60": { rotulo: "40/60", parcelas: [[0, 2], [4, 3]] },
  "3x": { rotulo: "3× mensal", parcelas: [[0, 1], [1, 1], [2, 1]] },
  "30_60_90": { rotulo: "30/60/90", parcelas: [[1, 1], [2, 1], [3, 1]] },
} as const satisfies Record<string, { rotulo: string; parcelas: readonly (readonly [number, number])[] }>;
export type Plano = keyof typeof PLANOS;

/** Divide `total` pelos pesos do plano em centavos exatos: o resto do arredondamento vai na última. */
export function dividir(total: Centavos, plano: Plano): { mes: number; valor: Centavos }[] {
  const ps = PLANOS[plano].parcelas;
  const soma = ps.reduce((a, [, w]) => a + w, 0);
  let usado = 0;
  return ps.map(([mes, w], i) => {
    const valor = i === ps.length - 1 ? total - usado : Math.floor((total * w) / soma);
    usado += valor;
    return { mes, valor };
  });
}

export type ParametrosSim = { impostoPct: number; taxaBoleto: Centavos; taxaCartaoPct: number };

/** Líquido de uma parcela: bruto − imposto − taxa do método (boleto: fixo por parcela; cartão: %). */
export function liquido(bruto: Centavos, metodo: MetodoPagamento, p: ParametrosSim): Centavos {
  const imposto = Math.round((bruto * p.impostoPct) / 100);
  const taxa = metodo === "BOLETO" ? p.taxaBoleto : metodo === "CARTAO" ? Math.round((bruto * p.taxaCartaoPct) / 100) : 0;
  return bruto - imposto - taxa;
}

export type ModoLead = "auto" | "sim" | "nao";
export type LeadSim = { id: string; orcamento: Centavos; chance: number; modo: ModoLead; /** Índice do mês (0 = primeiro do horizonte) em que fecha. */ mesFecha: number; plano: Plano; metodo: MetodoPagamento };

export type ResultadoSim = {
  certo: Centavos[];
  esperado: Centavos[];
  otimista: Centavos[];
  /** Líquido que entra no cenário esperado (soma no horizonte). */
  entraEsperado: Centavos;
  /** Líquido esperado por lead (todas as parcelas, mesmo fora do horizonte). */
  porLead: Record<string, Centavos>;
  /** Primeiro mês (índice) em que "Só o certo" fica negativo. */
  negativoEm: number | null;
};

/**
 * Cenários mês a mês (saldo acumulado a partir de `saldo`):
 * - Só o certo: `certos[k]` (fluxo já líquido: parcelas a receber − recorrências);
 * - Esperado: + cada lead × chance (Fecha = 100%, Não fecha = 0%);
 * - Otimista: + todo lead que não está em Não fecha, a 100%.
 */
export function simular(saldo: Centavos, certos: readonly Centavos[], leads: readonly LeadSim[], p: ParametrosSim): ResultadoSim {
  const H = certos.length;
  const esp = new Array<number>(H).fill(0);
  const oti = new Array<number>(H).fill(0);
  const porLead: Record<string, Centavos> = {};
  let entraEsperado = 0;
  for (const l of leads) {
    const peso = l.modo === "sim" ? 1 : l.modo === "nao" ? 0 : Math.max(0, Math.min(100, l.chance)) / 100;
    let tot = 0;
    for (const parte of dividir(l.orcamento, l.plano)) {
      const liq = liquido(parte.valor, l.metodo, p);
      const e = Math.round(liq * peso);
      tot += e;
      const k = l.mesFecha + parte.mes;
      if (k < 0 || k >= H) continue;
      esp[k] += e;
      entraEsperado += e;
      if (l.modo !== "nao") oti[k] += liq;
    }
    porLead[l.id] = tot;
  }
  const acumular = (f: (k: number) => number) => {
    let s = saldo;
    return certos.map((_, k) => (s += f(k)));
  };
  const certo = acumular((k) => certos[k]);
  const negativo = certo.findIndex((v) => v < 0);
  return { certo, esperado: acumular((k) => certos[k] + esp[k]), otimista: acumular((k) => certos[k] + oti[k]), entraEsperado, porLead, negativoEm: negativo >= 0 ? negativo : null };
}

/** Fluxo "certo" por mês do horizonte: previstos com parcelas líquidas de imposto e taxa. */
export function fluxoCerto(prev: readonly Previsto[], meses: readonly string[], p: ParametrosSim): Centavos[] {
  return meses.map((m) => prev.filter((x) => mesDe(x.dia) === m).reduce((a, x) => a + (x.tipo === "parcela" ? liquido(x.valor, x.metodo, p) : x.valor), 0));
}
