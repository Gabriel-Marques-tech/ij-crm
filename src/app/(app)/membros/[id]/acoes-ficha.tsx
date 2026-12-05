"use client";

import { useState } from "react";
import type { StatusMembro } from "@prisma/client";
import { MensagemErro } from "@/components/erros/mensagem-erro";
import { CAMPO } from "@/components/gg/ui";
import { useAcao } from "@/components/gg/use-acao";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ROTULO_STATUS_MEMBRO, STATUS_MEMBRO } from "@/lib/gg/modelo";
import { editarMembroAction, registrarEntradaAction, registrarSaidaAction } from "@/app/(app)/gg/actions";

export function EditarMembro({ membro }: { membro: { id: string; nome: string; email: string | null; status: StatusMembro } }) {
  const [aberto, setAberto] = useState(false);
  const { pendente, erro, rodar } = useAcao();
  return (
    <>
      <Button variant="outline" size="sm" onClick={() => setAberto(true)}>
        Editar dados
      </Button>
      <Dialog open={aberto} onOpenChange={setAberto}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Editar {membro.nome}</DialogTitle>
          </DialogHeader>
          <form
            className="grid gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              rodar(() => editarMembroAction(membro.id, { nome: String(f.get("nome")), email: String(f.get("email") || "") || null, status: String(f.get("status")) }), "salvar o membro", () => setAberto(false));
            }}
          >
            <label className="grid gap-1.5 text-xs text-fg-mute">
              Nome
              <input name="nome" required defaultValue={membro.nome} maxLength={200} className={CAMPO} />
            </label>
            <label className="grid gap-1.5 text-xs text-fg-mute">
              E-mail
              <input name="email" type="email" defaultValue={membro.email ?? ""} className={CAMPO} />
            </label>
            <label className="grid gap-1.5 text-xs text-fg-mute">
              Status (não encerra posições nem o período na IJ)
              <select name="status" defaultValue={membro.status} className={CAMPO}>
                {STATUS_MEMBRO.map((s) => (
                  <option key={s} value={s}>
                    {ROTULO_STATUS_MEMBRO[s]}
                  </option>
                ))}
              </select>
            </label>
            <MensagemErro falha={erro} className="text-sm" />
            <Button type="submit" disabled={pendente}>
              Salvar
            </Button>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}

export function PeriodoIj({ membroId, aberto, hoje }: { membroId: string; aberto: boolean; hoje: string }) {
  const [data, setData] = useState(hoje);
  const [confirmar, setConfirmar] = useState(false);
  const { pendente, erro, rodar } = useAcao();
  return (
    <span className="flex flex-wrap items-center gap-2">
      {confirmar ? (
        <>
          <input type="date" aria-label={aberto ? "Data da saída" : "Data do reingresso"} value={data} max={hoje} onChange={(e) => setData(e.target.value)} className={`${CAMPO} w-36`} />
          <Button size="sm" variant={aberto ? "destructive" : "default"} disabled={pendente} onClick={() => rodar(() => (aberto ? registrarSaidaAction(membroId, data) : registrarEntradaAction(membroId, data)), aberto ? "registrar a saída" : "registrar o reingresso", () => setConfirmar(false))}>
            Confirmar
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setConfirmar(false)}>
            Cancelar
          </Button>
        </>
      ) : (
        <Button size="sm" variant="ghost" onClick={() => setConfirmar(true)}>
          {aberto ? "Registrar saída" : "Registrar reingresso"}
        </Button>
      )}
      <MensagemErro falha={erro} className="text-xs" />
    </span>
  );
}
