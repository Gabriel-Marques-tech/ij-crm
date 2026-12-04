"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { criarFichaDaContaAction } from "./_conta/actions";

/** Botão "Criar ficha" de uma conta sem membro: cria a ficha ligada e recarrega a página. */
export function CriaFicha({ usuarioId }: { usuarioId: string }) {
  const router = useRouter();
  const [pendente, startTransition] = useTransition();
  const [erro, setErro] = useState<string | null>(null);
  return (
    <span className="inline-flex items-center gap-2">
      <Button
        type="button"
        size="sm"
        variant="outline"
        disabled={pendente}
        onClick={() =>
          startTransition(async () => {
            const r = await criarFichaDaContaAction(usuarioId);
            if (r.erro) setErro(r.erro);
            else router.refresh();
          })
        }
      >
        Criar ficha
      </Button>
      {erro ? (
        <span role="alert" className="text-xs text-danger">
          {erro}
        </span>
      ) : null}
    </span>
  );
}
