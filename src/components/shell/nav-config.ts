import type { Area } from "@prisma/client";
import {
  Building2,
  FileSignature,
  ReceiptText,
  Repeat,
  ChartLine,
  Wallet,
  CalendarRange,
  ClipboardList,
  Target,
  Upload,
  Users,
  CalendarCheck,
  CalendarDays,
  ChartColumn,
  Contact,
  FileText,
  FolderKanban,
  KanbanSquare,
  Settings2,
  Table2,
  Trophy,
  UserRound,
  type LucideIcon,
} from "lucide-react";
import { ehDaArea, itensDaArea, itensGerais, kanbanDaArea, type ItemDeArea, type ItemGeral, type PessoaComEntrada } from "@/lib/auth/visibilidade";
import { ladoDe, type PessoaComLado } from "@/lib/auth/areas";

export type NavItem = {
  href: string;
  label: string;
  icon: LucideIcon;
  /** Item de um quadro do Kanban: ativo pelo quadro da página. */
  quadro?: string;
};

/** Quadro que `/kanban` mostra sem `?quadro=` (ver `kanban/page.tsx`). */
export const QUADRO_PADRAO = "vendas";

// Map, não objeto: o quadro vem da URL, e `?quadro=constructor` acharia um membro herdado do protótipo.
const AREA_DO_QUADRO: ReadonlyMap<string, Area> = new Map([
  ["vendas", "VENDAS"],
  ["projetos", "PROJETOS"],
]);

const KANBAN: Record<Area, NavItem> = {
  VENDAS: { href: kanbanDaArea("VENDAS"), label: "Kanban de vendas", icon: KanbanSquare, quadro: "vendas" },
  PROJETOS: { href: kanbanDaArea("PROJETOS"), label: "Kanban de projetos", icon: FolderKanban, quadro: "projetos" },
};

const ITENS: Record<Exclude<ItemDeArea, "kanban">, NavItem> = {
  semana: { href: "/semana", label: "Minha Semana", icon: CalendarCheck },
  // GAB-86: todas as propostas (uma por projeto); a edição fica dentro do projeto.
  propostas: { href: "/propostas", label: "Propostas", icon: FileText },
  tabela: { href: "/tabela", label: "Tabela", icon: Table2 },
  ranking: { href: "/ranking", label: "Ranking", icon: Trophy },
  contatos: { href: "/contatos", label: "Contatos", icon: Contact },
  empresas: { href: "/empresas", label: "Empresas", icon: Building2 },
  calendario: { href: "/calendario", label: "Calendário", icon: CalendarDays },
};

const ITENS_GERAIS: Record<ItemGeral, NavItem> = {
  painel: { href: "/painel", label: "Painel", icon: ChartColumn },
  // Metas do MEJ: da IJ inteira, todos leem; quem edita é o Adm Fin.
  metas: { href: "/metas-mej", label: "Metas do MEJ", icon: Target },
  // GAB-106: o mesmo `HREF_MEMBROS` de lib/gg/membros (que é do servidor; aqui o literal).
  membros: { href: "/membros", label: "Membros", icon: Users },
  gestao: { href: "/gestao", label: "Gestão", icon: Settings2 },
  perfil: { href: "/perfil", label: "Meu perfil", icon: UserRound },
};

/** Menu lateral (e barra inferior) desta pessoa nesta área. */
export function itensDoMenu(p: PessoaComLado, area: Area): NavItem[] {
  return itensDaArea(p, area).map((item) => (item === "kanban" ? KANBAN[area] : ITENS[item]));
}

/**
 * Área Gente & Gestão (fatia A + fase B). Não é um `Area` do CRM (lado de vendas/projetos,
 * que decide caneta e cards): é uma área do hub com menu próprio nas rotas `/gg`.
 * Todo usuário ativo lê; quem edita é decidido pelo organograma (`lib/gg/organizacao`).
 */
/**
 * GAB-106: membros, organograma e estrutura (áreas e cargos) são da IJ inteira e foram para
 * `/membros` (bloco Geral da gaveta); as rotas antigas redirecionam. G&G fica com o que é dela.
 */
export const HREF_GG = "/gg/demandas";
export const ITENS_GG: NavItem[] = [
  { href: "/gg/demandas", label: "Demandas", icon: ClipboardList },
  { href: "/gg/agenda", label: "Agenda", icon: CalendarRange },
  { href: "/gg/metas", label: "Metas", icon: Target },
  { href: "/gg/processos", label: "Papéis e processos", icon: Settings2 },
  { href: "/gg/importar", label: "Importar", icon: Upload },
];
export const ehRotaGG = (pathname: string) => isActive(pathname, "/gg");

/**
 * Área Adm Fin (financeiro e contratos). Como o G&G: área do hub com menu próprio nas rotas
 * `/adm-fin`, sem lado no CRM. Quem vê e quem edita vem do organograma (`lib/admfin/acesso`).
 */
export const HREF_ADMFIN = "/adm-fin";
export const ITENS_ADMFIN: NavItem[] = [
  { href: "/adm-fin", label: "Caixa", icon: Wallet },
  { href: "/adm-fin/lancamentos", label: "Lançamentos", icon: ReceiptText },
  { href: "/adm-fin/recorrencias", label: "Recorrências", icon: Repeat },
  { href: "/adm-fin/calendario", label: "Calendário", icon: CalendarDays },
  { href: "/adm-fin/simulador", label: "Simulador", icon: ChartLine },
  { href: "/adm-fin/contratos", label: "Contratos", icon: FileSignature },
];
/** Tela do contrato de um card (`/projetos/[id]/contrato`). */
const ehTelaDoContrato = (pathname: string) => /^\/projetos\/[^/]+\/contrato(\/|$)/.test(pathname);
/**
 * Menu Adm Fin: as rotas `/adm-fin` e, para quem é do Adm Fin (`veAdmFin`), também a tela do
 * contrato do card. Revisor de Vendas/Projetos abre a mesma tela com o menu da área dele.
 */
export const ehRotaAdmFin = (pathname: string, veAdmFin = false) => isActive(pathname, HREF_ADMFIN) || (veAdmFin && ehTelaDoContrato(pathname));
/** "Caixa" é a raiz: só acende na própria raiz; "Contratos" acende também na tela do contrato. */
export const itemAdmFinAtivo = (item: NavItem, pathname: string) =>
  item.href === HREF_ADMFIN ? pathname === HREF_ADMFIN : isActive(pathname, item.href) || (item.href === "/adm-fin/contratos" && ehTelaDoContrato(pathname));

/** Bloco Geral da gaveta. */
export function itensDaGaveta(p: Pick<PessoaComLado, "papel">): NavItem[] {
  return itensGerais(p).map((item) => ITENS_GERAIS[item]);
}

/**
 * Área que a rota define, ou null se não define (§4.7). `/kanban` pelo quadro;
 * `/projetos/[id]` pelo quadro do card; Tabela e Ranking só existem em Vendas;
 * Minha Semana é da área da própria pessoa; de quem é das duas, vale a `areaIndicada`
 * pelo redirect de `/` (`?area=`, já validada), senão a rota não define.
 */
export function areaDaRota(pathname: string, quadro: string | null, p: PessoaComEntrada, areaIndicada: Area | null = null): Area | null {
  if (isActive(pathname, "/kanban")) return AREA_DO_QUADRO.get(quadro ?? QUADRO_PADRAO) ?? null;
  if (pathname.startsWith("/projetos/")) return quadro ? (AREA_DO_QUADRO.get(quadro) ?? null) : null;
  if (isActive(pathname, "/tabela") || isActive(pathname, "/ranking")) return "VENDAS";
  if (isActive(pathname, "/semana")) {
    const lado = ladoDe(p);
    return lado !== null && !(ehDaArea(p, "VENDAS") && ehDaArea(p, "PROJETOS")) ? lado : areaIndicada;
  }
  return null;
}

/** Item ativo: "/" só em match exato; demais por prefixo. */
export function isActive(pathname: string, href: string): boolean {
  if (href === "/") return pathname === "/";
  return pathname === href || pathname.startsWith(`${href}/`);
}

/**
 * Item ativo considerando o quadro do Kanban. `quadro` = o declarado pela página
 * (detalhe do card, ver `quadro-ativo.tsx`) ou o `?quadro=` da lista. Na lista
 * sem `?quadro=` vale o padrão; no detalhe (`/projetos/[id]`) sem quadro
 * declarado nenhum acende.
 */
export function itemAtivo(item: NavItem, pathname: string, quadro: string | null): boolean {
  if (!item.quadro) return isActive(pathname, item.href);
  if (!isActive(pathname, "/kanban") && !pathname.startsWith("/projetos/")) return false;
  return (quadro ?? (pathname === "/kanban" ? QUADRO_PADRAO : null)) === item.quadro;
}
