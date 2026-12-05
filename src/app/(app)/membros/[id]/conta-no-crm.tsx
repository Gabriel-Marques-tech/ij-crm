"use client";

import { useActionState, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { Area, Cargo, Papel } from "@prisma/client";
import { MensagemErro } from "@/components/erros/mensagem-erro";
import { Chip, type Tom } from "@/components/gg/ui";
import { useAcao } from "@/components/gg/use-acao";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { ContaAConfirmar } from "@/lib/auth/cadastro";
import { podeAtribuirPapel, podeGerarRedefinicao } from "@/lib/auth/papeis";
import { ROTULO_ETIQUETA, type EtiquetaConta } from "@/lib/auth/situacao-conta";
import { descreverConta } from "@/lib/gg/modelo";
import { aplicarNoCrmAction } from "@/app/(app)/gg/actions";
import {
  alternarAtivoAction,
  criarContaDoMembroAction,
  desligarGoogleAction,
  editarUsuarioAction,
  gerarLinkRedefinicaoAction,
  reemitirConviteAction,
  type EstadoConvite,
} from "../_conta/actions";
import { ConfirmarConta } from "../_conta/confirmar-conta";
import { ConviteEnviado, LinkGerado } from "../_conta/convidar-dialog";

/** Os campos de `ContaGestao` que o bloco usa (sem datas); `etiquetas` = `etiquetasDaConta`, feitas no servidor. */
export type ContaGestaoTela = {
  id: string;
  nome: string;
  papel: Papel;
  area: Area | null;
  cargos: Cargo[];
  telefoneWhatsapp: string | null;
  ativo: boolean;
  convitePendente: boolean;
  entraComGoogle: boolean;
  semSenha: boolean;
  etiquetas: EtiquetaConta[];
};

/**
 * `gestao`: só para gestor e admin (a página decide). `resumo`: para os demais, sem nenhum dado da conta
 * além do que aparece aqui (nada de WhatsApp, pedido de senha ou link).
 */
export type VisaoConta =
  | {
      nivel: "gestao";
      conta: ContaGestaoTela | null;
      ator: { id: string; papel: Papel };
      membro: { id: string; nome: string; temEmail: boolean; inativo: boolean };
      sugestao: string;
      difere: boolean;
      contaSugerida: string;
      /** "entra em <área>" (`areaDeEntrada`), calculado na página; só quando há conta. */
      entraEm: string | null;
      desligado: { cards: number; tarefas: number } | null;
    }
  | {
      nivel: "resumo";
      temConta: boolean;
      convitePendente: boolean;
      contaAtiva: boolean;
      sugestao: string;
      temEmail: boolean;
      /** A conta de hoje em uma linha (papel, lado, cargos), pronta; null sem conta. */
      contaAtual: string | null;
      difere: boolean;
      desligado: { cards: number; tarefas: number } | null;
    };

type Gestao = Extract<VisaoConta, { nivel: "gestao" }>;

const TOM_ETIQUETA: Record<EtiquetaConta, Tom> = { ativa: "ok", desativada: "perigo", admin: "coral", pendente: "aviso", google: "neutro", senha_pedida: "perigo", senha_link: "neutro" };

function Moldura({ chips, children }: { chips: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="grid gap-2 rounded-xl border border-primary/35 bg-primary-soft/30 p-4 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <span className="eyebrow text-primary">conta no crm</span>
        <span className="flex-1" />
        {chips}
      </div>
      {children}
    </section>
  );
}

export function ContaNoCrm({ visao }: { visao: VisaoConta }) {
  return visao.nivel === "gestao" ? <BlocoGestao v={visao} /> : <BlocoResumo v={visao} />;
}

function BlocoResumo({ v }: { v: Extract<VisaoConta, { nivel: "resumo" }> }) {
  return (
    <Moldura
      chips={
        v.temConta ? (
          <>
            <Chip tom={v.contaAtiva ? "ok" : "perigo"}>{v.contaAtiva ? "conta ativa" : "conta desativada"}</Chip>
            {v.convitePendente ? <Chip tom="aviso">convite pendente</Chip> : null}
          </>
        ) : (
          <Chip>{v.temEmail ? "sem conta" : "sem e-mail"}</Chip>
        )
      }
    >
      <p>
        O organograma sugere: <b>{v.sugestao}</b>
      </p>
      {v.contaAtual ? <p className="font-mono text-xs text-fg-mute">Hoje no CRM: {v.contaAtual}</p> : null}
      {v.difere ? (
        <div className="flex flex-wrap items-center gap-2">
          <Chip tom="aviso">difere do organograma</Chip>
          <span className="text-xs text-fg-faint">Quem é da gestão aplica na conta.</span>
        </div>
      ) : null}
      {v.desligado && v.contaAtiva ? (
        <p className="text-xs text-warn">
          Desligado com conta ativa: responsável por {v.desligado.cards} card(s) e {v.desligado.tarefas} tarefa(s) abertas. Alguém da gestão repassa o que for preciso e desativa a conta.
        </p>
      ) : null}
      <p className="text-xs text-fg-faint">A conta do CRM é cuidada pela gestão.</p>
    </Moldura>
  );
}

function BlocoGestao({ v }: { v: Gestao }) {
  const { conta, ator } = v;
  const aplicar = useAcao();
  // Fica aqui, não em `CriarConta`: depois de criar, a página revalida, o bloco passa a mostrar a conta
  // e o link (mostrado uma vez só) não pode sumir junto.
  const [criado, setCriado] = useState<EstadoConvite>(undefined);
  return (
    <Moldura
      chips={
        conta ? (
          conta.etiquetas.map((e) => (
            <Chip key={e} tom={TOM_ETIQUETA[e]}>
              {ROTULO_ETIQUETA[e]}
            </Chip>
          ))
        ) : (
          <Chip>{v.membro.temEmail ? "sem conta" : "sem e-mail"}</Chip>
        )
      }
    >
      <p>
        O organograma sugere: <b>{v.sugestao}</b>
      </p>
      {conta ? (
        <p className="font-mono text-xs text-fg-mute">
          Hoje no CRM: {descreverConta(conta)}{v.entraEm ? ` · entra em ${v.entraEm}` : ""} · WhatsApp: {conta.telefoneWhatsapp ?? "não informado"}
        </p>
      ) : null}
      {v.difere ? (
        <div className="flex flex-wrap items-center gap-2">
          <Chip tom="aviso">difere do organograma</Chip>
          <Button size="sm" disabled={aplicar.pendente} onClick={() => aplicar.rodar(() => aplicarNoCrmAction(v.membro.id), "aplicar no CRM")}>
            Aplicar o que o organograma diz
          </Button>
          <MensagemErro falha={aplicar.erro} className="text-xs" />
        </div>
      ) : null}
      {v.desligado && conta?.ativo ? (
        <p className="text-xs text-warn">
          Desligado com conta ativa: responsável por {v.desligado.cards} card(s) e {v.desligado.tarefas} tarefa(s) abertas. Repasse o que for preciso. Desative a conta aqui embaixo.
        </p>
      ) : null}
      {conta ? <ControlesDaConta conta={conta} ator={ator} /> : <CriarConta v={v} onCriado={setCriado} />}
      <Dialog open={criado?.link !== undefined} onOpenChange={(o) => !o && setCriado(undefined)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Conta criada{criado?.conta ? ` · ${criado.conta}` : ""}</DialogTitle>
          </DialogHeader>
          {criado?.link && criado.emailEnviado !== undefined ? (
            <ConviteEnviado enviado={criado.emailEnviado} email={criado.email} link={criado.link} expiraEm={criado.expiraEm} onFechar={() => setCriado(undefined)} />
          ) : criado?.link ? (
            <LinkGerado link={criado.link} expiraEm={criado.expiraEm} onFechar={() => setCriado(undefined)} />
          ) : null}
        </DialogContent>
      </Dialog>
    </Moldura>
  );
}

/** Mesmas réguas da antiga tabela de usuários (hoje a ficha em Membros); o servidor confere tudo de novo. */
function ControlesDaConta({ conta, ator }: { conta: ContaGestaoTela; ator: Gestao["ator"] }) {
  const router = useRouter();
  const [pendente, startTransition] = useTransition();
  const [erro, setErro] = useState<string | null>(null);
  const [reemitido, setReemitido] = useState<EstadoConvite>(undefined);
  const [redefinicao, setRedefinicao] = useState<EstadoConvite>(undefined);
  const [editando, setEditando] = useState(false);
  const [pedidoAdmin, setPedidoAdmin] = useState<{ administrador: boolean; pedido: ContaAConfirmar } | null>(null);

  const souEu = conta.id === ator.id;
  const podeMexer = podeAtribuirPapel(ator.papel, conta.papel);
  // Gestor só para papéis abaixo do seu; ninguém para si (usa Meu perfil); só conta ativa com senha
  // (sem senha, o caminho é o link de convite, que define a senha).
  const podeRedefinir = podeGerarRedefinicao(ator.papel, conta.papel) && !souEu && conta.ativo && !conta.semSenha;
  // Mesma regra do servidor (`desligarGoogle`): é tomada de conta, como a redefinição.
  const podeDesligarGoogle = conta.entraComGoogle && podeGerarRedefinicao(ator.papel, conta.papel) && !souEu;

  function rodar(chamar: () => Promise<{ erro?: string } | undefined>, depois?: (r: unknown) => void) {
    setErro(null);
    startTransition(async () => {
      const r = await chamar();
      if (r?.erro) setErro(r.erro);
      else {
        depois?.(r);
        router.refresh();
      }
    });
  }

  function desligar() {
    if (!window.confirm(`Desligar a conta Google de ${conta.nome}? Isso encerra todas as sessões abertas dela. O próximo login com Google (com o mesmo email) liga a conta de novo.`)) return;
    rodar(() => desligarGoogleAction(conta.id));
  }

  function definirAdmin(administrador: boolean, confirmarConta?: string) {
    const f = new FormData();
    f.set("usuarioId", conta.id);
    f.set("adminNoForm", "1");
    if (administrador) f.set("administrador", "1");
    if (confirmarConta) f.set("confirmarConta", confirmarConta);
    setErro(null);
    setPedidoAdmin(null);
    startTransition(async () => {
      const r = await editarUsuarioAction(undefined, f);
      if (r?.confirmarConta) setPedidoAdmin({ administrador, pedido: r.confirmarConta });
      else if (r?.erro) setErro(r.erro);
      else router.refresh();
    });
  }

  if (!podeMexer) return <p className="text-xs text-fg-faint">Só um admin altera esta conta.</p>;

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        {conta.semSenha ? (
          <Button size="sm" variant="outline" disabled={pendente} onClick={() => rodar(() => reemitirConviteAction(conta.id), (r) => setReemitido(r as EstadoConvite))}>
            {conta.entraComGoogle ? "Gerar link para definir senha" : "Reenviar convite"}
          </Button>
        ) : null}
        {podeRedefinir ? (
          <Button size="sm" variant="outline" disabled={pendente} onClick={() => rodar(() => gerarLinkRedefinicaoAction(conta.id), (r) => setRedefinicao(r as EstadoConvite))}>
            Redefinir senha
          </Button>
        ) : null}
        {podeDesligarGoogle ? (
          <Button size="sm" variant="outline" disabled={pendente} onClick={desligar}>
            Desligar Google
          </Button>
        ) : null}
        <Button size="sm" variant="outline" onClick={() => setEditando(true)}>
          Editar
        </Button>
        {!souEu ? (
          <Button size="sm" variant={conta.ativo ? "destructive" : "default"} disabled={pendente} onClick={() => rodar(() => alternarAtivoAction(conta.id, !conta.ativo))}>
            {conta.ativo ? "Desativar" : "Reativar"}
          </Button>
        ) : null}
        {/* Só o admin vê e o servidor só lê do admin. Na própria conta não muda (ninguém se rebaixa). */}
        {ator.papel === "ADMIN" ? (
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" aria-label="Administrador" checked={conta.papel === "ADMIN"} disabled={souEu || pendente} onChange={(e) => definirAdmin(e.currentTarget.checked)} />
            Administrador
            {souEu ? <span className="text-xs text-fg-faint">(não muda na própria conta)</span> : null}
          </label>
        ) : null}
      </div>
      {pedidoAdmin ? (
        <ConfirmarConta pedido={pedidoAdmin.pedido} pendente={pendente} rotuloAtual="Hoje a conta é" onConfirmar={() => definirAdmin(pedidoAdmin.administrador, pedidoAdmin.pedido.conta)} onCancelar={() => setPedidoAdmin(null)} />
      ) : null}
      {erro ? (
        <p role="alert" className="text-xs text-danger">
          {erro}
        </p>
      ) : null}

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
            <DialogTitle>Link de redefinição de senha · {conta.nome}</DialogTitle>
          </DialogHeader>
          {redefinicao?.link ? (
            <LinkGerado
              link={redefinicao.link}
              expiraEm={redefinicao.expiraEm}
              rotulo="link de redefinição"
              aviso="Vale 1 hora e uma única vez; mostrado só agora. Se perder, gere outro (o anterior deixa de valer)."
              onFechar={() => setRedefinicao(undefined)}
            />
          ) : null}
        </DialogContent>
      </Dialog>

      <Dialog open={editando} onOpenChange={setEditando}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Editar {conta.nome}</DialogTitle>
          </DialogHeader>
          {editando ? <EditarForm conta={conta} onSalvo={() => setEditando(false)} /> : null}
        </DialogContent>
      </Dialog>
    </>
  );
}

/** Nome e WhatsApp da conta (mesma action de sempre; "Administrador" fica no bloco). */
function EditarForm({ conta, onSalvo }: { conta: ContaGestaoTela; onSalvo: () => void }) {
  const [estado, action, pendente] = useActionState(async (prev: Parameters<typeof editarUsuarioAction>[0], form: FormData) => {
    const r = await editarUsuarioAction(prev, form);
    if (r?.ok) onSalvo();
    return r;
  }, undefined);
  return (
    <form action={action} className="space-y-4">
      <input type="hidden" name="usuarioId" value={conta.id} />
      <div className="space-y-1.5">
        <Label htmlFor="nome">Nome</Label>
        <Input id="nome" name="nome" defaultValue={conta.nome} required />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="telefone">WhatsApp (DDD + número)</Label>
        <Input id="telefone" name="telefone" defaultValue={conta.telefoneWhatsapp ?? ""} placeholder="11 99999-8888" inputMode="tel" />
        <p className="text-xs text-fg-faint">Deixe vazio para remover. É este número que liga a pessoa às mensagens do grupo.</p>
      </div>
      {estado?.erro ? (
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

function CriarConta({ v, onCriado }: { v: Gestao; onCriado: (r: EstadoConvite) => void }) {
  const router = useRouter();
  const [pendente, startTransition] = useTransition();
  const [administrador, setAdministrador] = useState(false);
  const [resultado, setResultado] = useState<EstadoConvite>(undefined);

  function criar(confirmarConta: string | null = null) {
    startTransition(async () => {
      const r = await criarContaDoMembroAction(v.membro.id, { administrador, confirmarConta });
      if (r?.link) {
        setResultado(undefined);
        onCriado(r);
        router.refresh();
      } else setResultado(r);
    });
  }

  const bloqueios = [!v.membro.temEmail ? "Ponha o email da pessoa em Editar dados para criar a conta." : null, v.membro.inativo ? "Registre o reingresso antes de criar a conta." : null].filter((x): x is string => x !== null);

  return (
    <>
      {bloqueios.length ? (
        bloqueios.map((b) => (
          <p key={b} className="text-xs text-fg-faint">
            {b}
          </p>
        ))
      ) : (
        <div className="flex flex-wrap items-center gap-3">
          {administrador ? (
            <span className="text-xs text-fg-mute">A conta nasce como Administrador.</span>
          ) : v.contaSugerida ? (
            <span className="text-xs text-fg-mute">A conta nasce como {v.contaSugerida}.</span>
          ) : null}
          {v.ator.papel === "ADMIN" ? (
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={administrador} disabled={pendente} onChange={(e) => setAdministrador(e.currentTarget.checked)} />
              Já criar como Administrador
            </label>
          ) : null}
          <Button size="sm" disabled={pendente} onClick={() => criar()}>
            Criar conta e enviar convite
          </Button>
        </div>
      )}
      {resultado?.confirmarConta ? (
        <ConfirmarConta pedido={resultado.confirmarConta} pendente={pendente} onConfirmar={() => criar(resultado.confirmarConta!.conta)} onCancelar={() => setResultado(undefined)} />
      ) : resultado?.erro ? (
        <p role="alert" className="text-xs text-danger">
          {resultado.erro}
        </p>
      ) : null}
    </>
  );
}
