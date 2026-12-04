/**
 * POST /api/projetos/[id]/contrato/assinado — "Contrato assinado" na tela do contrato (Adm Fin).
 * Corpo = o PDF cru, nome em `X-Nome-Arquivo` (como /contrato-assinado e /anexos). Passa pela porta
 * única `marcarContratoAssinado` (dentro de `concluirAssinatura`) e cria as parcelas do contrato.
 */
import { NextResponse } from "next/server";
import { ANEXO_MAX_BYTES, MENSAGEM_ERRO_ANEXO } from "@/lib/anexos/tipos";
import { usuarioAtual } from "@/lib/auth/atual";
import { concluirAssinatura } from "@/lib/contratos/contratos";
import { registrarErro } from "@/lib/erros/registrar";
import { lerCorpo, mesmoSite } from "@/lib/http/upload";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const falha = (status: number, erro: string, ref?: string) => NextResponse.json(ref ? { ok: false, erro, ref } : { ok: false, erro }, { status });

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const u = await usuarioAtual();
    if (!u) return falha(401, "Sessão expirada. Entre de novo.");
    if (!mesmoSite(req)) return falha(403, "Origem não permitida.");
    const { id } = await params;
    if (id.length > 64) return falha(404, "Projeto não encontrado.");
    let nome = "";
    try {
      nome = decodeURIComponent(req.headers.get("x-nome-arquivo") ?? "").slice(0, 1000);
    } catch {
      return falha(400, "Dados inválidos.");
    }
    if (!nome.trim()) return falha(400, "Escolha o PDF assinado.");
    const declarado = Number(req.headers.get("content-length") ?? "");
    if (Number.isFinite(declarado) && declarado > ANEXO_MAX_BYTES) return falha(413, MENSAGEM_ERRO_ANEXO.GRANDE_DEMAIS);
    const bytes = await lerCorpo(req, ANEXO_MAX_BYTES);
    if (bytes === null) return falha(413, MENSAGEM_ERRO_ANEXO.GRANDE_DEMAIS);
    const r = await concluirAssinatura(id, { nome, bytes }, u);
    if (!r.ok) return falha(422, r.erro);
    return NextResponse.json({ ok: true, parcelas: r.parcelas });
  } catch (e) {
    return falha(500, "INESPERADO", registrarErro("api.contrato.assinado", e));
  }
}
