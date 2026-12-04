"use client";

import { useActionState, useState, useTransition } from "react";
import type { Area, AreaEntrada, Cargo, Papel } from "@prisma/client";
import { KeyRound, Pencil, RefreshCw, Unlink } from "lucide-react";
import { Avatar } from "@/components/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { descreverLado, ROTULO_AREA_ENTRADA } from "@/lib/auth/areas";
import { descreverConta } from "@/lib/gg/modelo";
import { areaDeEntrada } from "@/lib/auth/visibilidade";
import { ROTULO_PAPEL, podeAtribuirPapel, podeGerarRedefinicao } from "@/lib/auth/papeis";
import { alternarAtivoAction, desligarGoogleAction, editarUsuarioAction, gerarLinkRedefinicaoAction, reemitirConviteAction, type EstadoConvite } from "./actions";
import { ConviteEnviado, LinkGerado } from "./convidar-dialog";
import { ConfirmarConta } from "./confirmar-conta";
import { PosicoesUsuario } from "./posicoes-usuario";
import type { AreaPosicoes, OcupacaoDaConta } from "@/lib/auth/cadastro";

type Usuario = {
  id: string;
  nome: string;
  email: string;
  papel: Papel;
  area: Area | null;
  cargos: Cargo[];
  areaEntrada: AreaEntrada | null;
  telefoneWhatsapp: string | null;
  ativo: boolean;
  convitePendente: boolean;
  entraComGoogle: boolean;
  semSenha: boolean;
  conviteExpiraEm: Date | null;
  redefinicaoPedidaEm: Date | null;
  redefinicaoLinkAtivo: boolean;
  fotoEm: number | null;
};

type Ator = { id: string; papel: Papel };
type Posicoes = { areas: readonly AreaPosicoes[]; temAreaGG: boolean };
const SEM_POSICOES: Posicoes = { areas: [], temAreaGG: false };

export function TabelaUsuarios({
  usuarios,
  ator,
  googleAtivo = false,
  posicoes = SEM_POSICOES,
  ocupacoes = {},
}: {
  usuarios: Usuario[];
  ator: Ator;
  googleAtivo?: boolean;
  posicoes?: Posicoes;
  ocupacoes?: Record<string, readonly OcupacaoDaConta[]>;
}) {
  // Pelo id: depois de atribuir/encerrar posição a página revalida e o diálogo mostra os dados novos.
  const [editandoId, setEditandoId] = useState<string | null>(null);
  const editando = editandoId ? (usuarios.find((u) => u.id === editandoId) ?? null) : null;
  const setEditando = (u: Usuario | null) => setEditandoId(u?.id ?? null);
  const [reemitido, setReemitido] = useState<EstadoConvite>(undefined);
  const [redefinicao, setRedefinicao] = useState<(EstadoConvite & { nome?: string }) | undefined>(undefined);
  const [erroLinha, setErroLinha] = useState<string | null>(null);
  const [pendente, startTransition] = useTransition();

  function podeMexer(u: Usuario) {
    return podeAtribuirPapel(ator.papel, u.papel);
  }

  function alternar(u: Usuario, ativo: boolean) {
    setErroLinha(null);
    startTransition(async () => {
      const r = await alternarAtivoAction(u.id, ativo);
      if (r?.erro) setErroLinha(r.erro);
    });
  }

  function reemitir(u: Usuario) {
    setErroLinha(null);
    startTransition(async () => {
      const r = await reemitirConviteAction(u.id);
      if (r?.erro) setErroLinha(r.erro);
      else setReemitido(r);
    });
  }

  function gerarRedefinicao(u: Usuario) {
    setErroLinha(null);
    startTransition(async () => {
      const r = await gerarLinkRedefinicaoAction(u.id);
      if (r?.erro) setErroLinha(r.erro);
      else setRedefinicao({ ...r, nome: u.nome });
    });
  }

  // Gestor só para vendedor; admin para qualquer um; ninguém para si (usa Meu perfil); só conta ativa com senha
  // (o servidor recusa sem senha: aí o caminho é o link de convite, que define a senha).
  function podeRedefinir(u: Usuario) {
    return podeGerarRedefinicao(ator.papel, u.papel) && u.id !== ator.id && u.ativo && !u.semSenha;
  }

  // Mesma regra do servidor (`desligarGoogle`): é tomada de conta, como a redefinição.
  function podeDesligarGoogle(u: Usuario) {
    return u.entraComGoogle && podeGerarRedefinicao(ator.papel, u.papel) && u.id !== ator.id;
  }

  function desligar(u: Usuario) {
    if (!window.confirm(`Desligar a conta Google de ${u.nome}? Isso encerra todas as sessões abertas dela. O próximo login com Google (com o mesmo email) liga a conta de novo.`)) return;
    setErroLinha(null);
    startTransition(async () => {
      const r = await desligarGoogleAction(u.id);
      if (r?.erro) setErroLinha(r.erro);
    });
  }

  return (
    <>
      {erroLinha ? (
        <p role="alert" className="mb-3 text-sm text-danger">
          {erroLinha}
        </p>
      ) : null}
      <div className="overflow-hidden rounded-xl border border-border bg-surface">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-border text-left">
              <th className="eyebrow px-4 py-3 font-normal">nome</th>
              <th className="eyebrow hidden px-4 py-3 font-normal md:table-cell">email</th>
              <th className="eyebrow hidden px-4 py-3 font-normal sm:table-cell">whatsapp</th>
              <th className="eyebrow px-4 py-3 font-normal">papel</th>
              <th className="eyebrow hidden px-4 py-3 font-normal sm:table-cell">área</th>
              <th className="eyebrow px-4 py-3 font-normal">ativo</th>
              <th className="px-4 py-3" />
            </tr>
          </thead>
          <tbody>
            {usuarios.map((u) => (
              <tr key={u.id} className={`border-b border-border last:border-0 ${u.ativo ? "" : "opacity-50"}`}>
                <td className="px-4 py-3">
                  <div className="flex items-center gap-3">
                    <Avatar nome={u.nome} usuarioId={u.id} fotoEm={u.fotoEm} tamanho="sm" />
                    <div className="min-w-0">
                      <div className="font-medium">{u.nome}</div>
                      <div className="text-xs text-fg-faint md:hidden">{u.email}</div>
                      {u.convitePendente ? (
                        <Badge variant="outline" className="mt-1 border-warn/50 text-warn" title={googleAtivo ? "Ainda não entrou. Pode entrar com Google usando este email ou pelo link de convite." : undefined}>
                          {googleAtivo ? "ainda não entrou" : "convite pendente"}
                        </Badge>
                      ) : null}
                      {u.entraComGoogle ? (
                        <Badge variant="outline" className="mt-1 text-fg-soft" title="Conta Google ligada no primeiro login com Google">
                          Google
                        </Badge>
                      ) : null}
                      {u.redefinicaoPedidaEm ? (
                        <Badge variant="outline" className="mt-1 border-danger/50 text-danger">
                          pediu nova senha
                        </Badge>
                      ) : u.redefinicaoLinkAtivo ? (
                        <Badge variant="outline" className="mt-1 text-fg-soft">
                          link de senha ativo
                        </Badge>
                      ) : null}
                    </div>
                  </div>
                </td>
                <td className="hidden px-4 py-3 font-mono text-xs text-fg-soft md:table-cell">{u.email}</td>
                <td className="hidden px-4 py-3 font-mono text-xs text-fg-soft sm:table-cell">
                  {u.telefoneWhatsapp ?? <span className="text-fg-faint">—</span>}
                </td>
                <td className="px-4 py-3">{ROTULO_PAPEL[u.papel]}</td>
                <td className="hidden px-4 py-3 text-fg-soft sm:table-cell">
                  {descreverLado(u)}
                  <div className="text-xs text-fg-faint">entra em {ROTULO_AREA_ENTRADA[areaDeEntrada(u)]}</div>
                </td>
                <td className="px-4 py-3">
                  <Switch
                    checked={u.ativo}
                    disabled={pendente || !podeMexer(u) || u.id === ator.id}
                    onCheckedChange={(v) => alternar(u, v)}
                    aria-label={u.ativo ? "Desativar" : "Ativar"}
                  />
                </td>
                <td className="px-4 py-3 text-right">
                  <div className="flex justify-end gap-1">
                    {u.semSenha && podeMexer(u) ? (
                      <Button
                        variant="ghost"
                        size="icon"
                        title={u.entraComGoogle ? "Gerar link para definir senha" : "Reemitir convite"}
                        aria-label={u.entraComGoogle ? "Gerar link para definir senha" : "Reemitir convite"}
                        disabled={pendente}
                        onClick={() => reemitir(u)}
                      >
                        <RefreshCw className="h-4 w-4" />
                      </Button>
                    ) : null}
                    {podeDesligarGoogle(u) ? (
                      <Button variant="ghost" size="icon" title="Desligar Google" aria-label="Desligar Google" disabled={pendente} onClick={() => desligar(u)}>
                        <Unlink className="h-4 w-4" />
                      </Button>
                    ) : null}
                    {podeRedefinir(u) ? (
                      <Button
                        variant="ghost"
                        size="icon"
                        title="Gerar link de redefinição"
                        aria-label="Gerar link de redefinição"
                        disabled={pendente}
                        onClick={() => gerarRedefinicao(u)}
                      >
                        <KeyRound className="h-4 w-4" />
                      </Button>
                    ) : null}
                    {podeMexer(u) ? (
                      <Button variant="ghost" size="icon" title="Editar" aria-label="Editar" onClick={() => setEditando(u)}>
                        <Pencil className="h-4 w-4" />
                      </Button>
                    ) : null}
                  </div>
                </td>
              </tr>
            ))}
            {usuarios.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-4 py-10 text-center text-sm text-fg-faint">
                  Nenhum usuário ainda.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>

      <Dialog open={reemitido?.link !== undefined} onOpenChange={(o) => !o && setReemitido(undefined)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Convite reemitido</DialogTitle>
          </DialogHeader>
          {reemitido?.link && reemitido.emailEnviado !== undefined ? (
            <ConviteEnviado enviado={reemitido.emailEnviado} email={reemitido.email} link={reemitido.link} expiraEm={reemitido.expiraEm} onFechar={() => setReemitido(undefined)} />
          ) : reemitido?.link ? (
            <LinkGerado link={reemitido.link} expiraEm={reemitido.expiraEm} onFechar={() => setReemitido(undefined)} />
          ) : null}
        </DialogContent>
      </Dialog>

      <Dialog open={redefinicao?.link !== undefined} onOpenChange={(o) => !o && setRedefinicao(undefined)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Link de redefinição de senha{redefinicao?.nome ? ` · ${redefinicao.nome}` : ""}</DialogTitle>
          </DialogHeader>
          {redefinicao?.link ? (
            <LinkGerado
              link={redefinicao.link}
              expiraEm={redefinicao.expiraEm}
              rotulo="link de redefinição"
              aviso="Vale 1 hora e uma única vez; mostrado só agora — se perder, gere outro (o anterior deixa de valer)."
              onFechar={() => setRedefinicao(undefined)}
            />
          ) : null}
        </DialogContent>
      </Dialog>

      <Dialog open={editando !== null} onOpenChange={(o) => !o && setEditando(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Editar {editando?.nome}</DialogTitle>
          </DialogHeader>
          {editando ? <EditarForm usuario={editando} ator={ator} posicoes={posicoes} ocupacoes={ocupacoes[editando.id] ?? []} onSalvo={() => setEditando(null)} /> : null}
        </DialogContent>
      </Dialog>
    </>
  );
}

function EditarForm({
  usuario,
  ator,
  posicoes,
  ocupacoes,
  onSalvo,
}: {
  usuario: Usuario;
  ator: Ator;
  posicoes: Posicoes;
  ocupacoes: readonly OcupacaoDaConta[];
  onSalvo: () => void;
}) {
  const [estado, action, pendente] = useActionState(async (prev: Parameters<typeof editarUsuarioAction>[0], form: FormData) => {
    const r = await editarUsuarioAction(prev, form);
    if (r?.ok) onSalvo();
    return r;
  }, undefined);
  const souEu = usuario.id === ator.id;
  // Controlado: o React limpa campos não controlados depois da action, e a confirmação reenvia este valor.
  const [administrador, setAdministrador] = useState(usuario.papel === "ADMIN");

  return (
    <form action={action} className="space-y-4">
      <input type="hidden" name="usuarioId" value={usuario.id} />
      <div className="space-y-1.5">
        <Label htmlFor="nome">Nome</Label>
        <Input id="nome" name="nome" defaultValue={usuario.nome} required />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="telefone">WhatsApp (DDD + número)</Label>
        <Input id="telefone" name="telefone" defaultValue={usuario.telefoneWhatsapp ?? ""} placeholder="11 99999-8888" inputMode="tel" />
        <p className="text-xs text-fg-faint">Deixe vazio para remover. É este número que liga a pessoa às mensagens do grupo.</p>
      </div>
      {/* Posição dá poder como o cargo: na própria conta, só o admin (o servidor reaplica). */}
      {!souEu || ator.papel === "ADMIN" ? <PosicoesUsuario usuarioId={usuario.id} ocupacoes={ocupacoes} areas={posicoes.areas} temAreaGG={posicoes.temAreaGG} /> : null}
      {/* GAB-107: papel, área e cargos vêm das posições (recalculados ao atribuir/encerrar); não há edição à mão. */}
      <p className="text-sm text-fg-soft">
        Conta no CRM: <strong>{descreverConta(usuario)}</strong>
        <span className="block text-xs text-fg-faint">Vem da posição na IJ.</span>
      </p>
      {/* Só o admin vê e o servidor só lê do admin. Na própria conta não muda (ninguém se rebaixa). */}
      {ator.papel === "ADMIN" && !souEu ? <input type="hidden" name="adminNoForm" value="1" /> : null}
      {ator.papel === "ADMIN" ? (
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" name="administrador" value="1" checked={administrador} onChange={(e) => setAdministrador(e.currentTarget.checked)} disabled={souEu} />
          Administrador
          {souEu ? <span className="text-xs text-fg-faint">(não muda na própria conta)</span> : null}
        </label>
      ) : null}
      {estado?.confirmarConta ? (
        <ConfirmarConta pedido={estado.confirmarConta} pendente={pendente} rotuloAtual="Hoje a conta é" nomeCampo="confirmarConta" />
      ) : estado?.erro ? (
        <p role="alert" className="text-sm text-danger">
          {estado.erro}
        </p>
      ) : null}
      <Button type="submit" className="w-full" disabled={pendente}>
        {pendente ? "Salvando…" : "Salvar"}
      </Button>
    </form>
  );
}
