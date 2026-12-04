/**
 * GET /api/projetos/[id]/contrato/proposta-pdf — o PDF da proposta (versão final; sem versão, o
 * rascunho) para o leitor da tela do contrato. Pelo acesso ao CONTRATO: o Adm Fin e os revisores
 * leem a proposta aprovada ao lado da folha, mesmo sem acesso à tela da proposta.
 */
import { erroInesperado, respostaTexto, semSessao } from "@/lib/anexos/resposta";
import { usuarioAtual } from "@/lib/auth/atual";
import { acessoAoContrato } from "@/lib/contratos/contratos";
import { mensagemDaFalha, pdfDaProposta, pdfDoRascunho } from "@/lib/propostas/propostas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const eu = await usuarioAtual();
    if (!eu) return semSessao();
    const { id } = await params;
    if (id.length > 64) return respostaTexto(400, "Link inválido.");
    if (!(await acessoAoContrato(eu, id))?.le) return respostaTexto(403, "Você não tem acesso a este contrato.");
    const final = await pdfDaProposta(id);
    const r = !final.ok && final.erro === "PDF_INDISPONIVEL" ? await pdfDoRascunho(id) : final;
    if (!r.ok) return respostaTexto(r.erro === "PDF_OCUPADO" ? 503 : 404, mensagemDaFalha(r));
    return new Response(new Uint8Array(r.bytes), {
      headers: { "content-type": "application/pdf", "content-length": String(r.bytes.length), "content-disposition": "inline", "x-content-type-options": "nosniff", "cache-control": "private, no-store" },
    });
  } catch (e) {
    return erroInesperado("api.contrato.propostaPdf", e);
  }
}
