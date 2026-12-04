/**
 * Manda o email de convite. Um lugar só para todo caminho que cria ou reemite convite (ficha do
 * membro, cadastro de pessoa, ponte do G&G), sempre DEPOIS de a conta estar gravada: o email não desfaz
 * cadastro. Nunca lança e nunca loga o token/link.
 */
import { montarEmailConvite } from "@/lib/email/convite";
import { emailConfigurado, enviarEmail, type Transporte } from "@/lib/email/enviar";
import { mascararEmail } from "./conta";
import { googleConfigurado, lerDominios } from "./google";
import { linkConvite, urlLogin } from "./link";

/**
 * O botão "Entrar com Google" só serve a quem o Google vai aceitar: login configurado e domínio
 * do email dentro de `GOOGLE_DOMINIOS_PERMITIDOS` (vazio ou `*` = qualquer). Email de fora
 * (ex.: Gmail pessoal) recebe só o link de criar senha.
 */
export function googleValePara(email: string, env: NodeJS.ProcessEnv = process.env): boolean {
  if (!googleConfigurado(env)) return false;
  const dominios = lerDominios(env.GOOGLE_DOMINIOS_PERMITIDOS);
  if (dominios.length === 0) return true;
  return dominios.includes(email.slice(email.lastIndexOf("@") + 1).trim().toLowerCase());
}

/** `null` = email desligado (nem tenta); `true` = enviado; `false` = não saiu (a tela mostra o link). */
export async function enviarConvite(
  p: { nome: string; email: string; token: string },
  opcoes: { transporte?: Transporte; env?: NodeJS.ProcessEnv } = {},
): Promise<boolean | null> {
  const env = opcoes.env ?? process.env;
  if (!emailConfigurado(env)) return null;
  const para = mascararEmail(p.email);
  let enviado = false;
  try {
    // `linkConvite` lança em produção sem APP_URL: aqui isso vira "não enviado", não erro do cadastro.
    const mensagem = montarEmailConvite({ nome: p.nome, email: p.email, link: linkConvite(p.token, "convite", env), urlLogin: urlLogin(env), google: googleValePara(p.email, env) });
    const r = await enviarEmail({ para: p.email, ...mensagem }, { transporte: opcoes.transporte, env });
    enviado = r.ok;
  } catch {
    console.error(`[email] convite não montado para=${para} (APP_URL configurada?)`);
  }
  console.info(`[auditoria] usuario.convite_email enviado=${enviado} para=${para}`);
  return enviado;
}
