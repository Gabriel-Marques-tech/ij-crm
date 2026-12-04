import type { ReactNode } from "react";
import { notFound } from "next/navigation";
import { exigirUsuario } from "@/lib/auth/atual";
import { acessoAdmFin } from "@/lib/admfin/acesso";

/** Adm Fin só existe para quem lê (organograma); para os outros, a rota não existe. */
export default async function AdmFinLayout({ children }: { children: ReactNode }) {
  const usuario = await exigirUsuario();
  if (!(await acessoAdmFin(usuario)).le) notFound();
  return children;
}
