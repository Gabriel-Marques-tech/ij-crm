import { redirect } from "next/navigation";

export const metadata = { title: "Usuários" };

// A conta do CRM agora é gerida em Membros; a rota antiga só redireciona.
export default function UsuariosPage() {
  redirect("/membros?visao=lista");
}
