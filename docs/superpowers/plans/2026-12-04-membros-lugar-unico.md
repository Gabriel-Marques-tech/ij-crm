# Membros como lugar único: plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Tudo sobre uma pessoa, inclusive a conta dela no CRM, é administrado em Membros; Gestão → Usuários deixa de existir.

**Architecture:** Os componentes e actions de `gestao/usuarios` mudam para `membros/_conta/` sem mudar de régua. A ficha ganha um bloco cliente `ContaNoCrm` alimentado por uma leitura única da conta; lista, organograma e página leem a mesma "situação da conta" de uma função pura. Nenhum serviço de permissão muda; só dois pontos novos de escrita (nome nos dois sentidos, ficha para conta sem ficha).

**Tech Stack:** Next.js App Router (server actions, `useActionState`), React 19, Prisma 6, zod, vitest (`*.int.test.ts` batem no Postgres local).

**Spec:** `docs/superpowers/specs/2026-12-04-membros-lugar-unico-design.md`

## Global Constraints

- Quem pode fazer o quê não muda: `podeAtribuirPapel`, `podeGerarRedefinicao`, `definirAdministrador`, `alvoDaGestao`, `podeCadastrarPessoa` continuam decidindo, no servidor.
- Dado de conta (situação, WhatsApp, pedido de senha) só para gestor/admin. Editor de G&G que não é gestor e a própria pessoa veem o resumo de hoje ("conta ligada" / "sem conta" + o que o organograma sugere).
- Token e link de convite/redefinição nunca em log; email em log só mascarado (`mascararEmail`).
- Sem migration nova.
- `/gestao/usuarios` nunca dá erro: redireciona para `/membros?visao=lista`.
- Textos em português, no tom dos atuais. Sem travessão em texto novo de tela.
- Comandos de teste: `rtk proxy pnpm exec vitest run <arquivos>`; antes de cada commit `git checkout -q .vitest/json/output.json`. Um comando pesado por vez.
- Commits sem nenhuma atribuição ao Claude/Anthropic. Sem push.

## Review Focus

1. Gestor abrindo a ficha de um admin: nenhum botão de conta aparece e, forjando a action, o servidor recusa.
2. Editor de G&G que não é gestor: o bloco não mostra WhatsApp, etiquetas de convite/senha nem botões, e as props do componente cliente não carregam esses dados.
3. "Criar conta" na ficha de membro com duas áreas sem principal: mostra o erro `CONFLITO_DE_LADO`, não cria conta pela metade.
4. Nome editado na ficha de quem tem conta de admin, por editor de G&G: o nome muda na conta, e nada além do nome.
5. `?conta=` na lista vindo de quem não é gestor: ignorado (não filtra, não vaza contagem).

---

### Task 1: Mover a conta para Membros e aposentar a rota

**Files:**
- Move (`git mv`): `src/app/(app)/gestao/usuarios/{actions.ts,actions.int.test.ts,campo-posicao.tsx,confirmar-conta.tsx,convidar-dialog.tsx,convidar-dialog.test.tsx,posicoes-usuario.tsx,posicoes-usuario.test.tsx}` → `src/app/(app)/membros/_conta/`
- Delete: `src/app/(app)/gestao/usuarios/tabela-usuarios.tsx`, `tabela-usuarios.test.tsx` (o conteúdo útil renasce na Task 3; apagar só no fim desta task, depois de a Task 3 não depender dele: se preferir, apagar na Task 3)
- Modify: `src/app/(app)/gestao/usuarios/page.tsx` (vira redirect), `src/app/(app)/gestao/page.tsx` (tira o cartão), `src/app/(app)/membros/cadastrar-pessoa.tsx` (import), `src/app/(app)/gestao/whatsapp/actions.ts` + teste (`revalidatePath`)
- Test: `src/app/(app)/gestao/usuarios/page.test.ts`

**Interfaces:**
- Produces: `@/app/(app)/membros/_conta/actions` exporta, sem mudança de assinatura, `criarConviteAction`, `reemitirConviteAction`, `gerarLinkRedefinicaoAction`, `editarUsuarioAction`, `alternarAtivoAction`, `desligarGoogleAction`, as actions de posição e os tipos `EstadoConvite`, `EstadoEdicao`. `@/app/(app)/membros/_conta/convidar-dialog` exporta `ConvidarDialog`, `ConviteEnviado`, `LinkGerado`.

- [ ] **Step 1: Teste do redirect**

```ts
// page.test.ts
vi.mock("next/navigation", () => ({ redirect: vi.fn((p: string) => { throw new Error(`REDIRECT:${p}`); }) }));
it("leva para a lista de Membros", async () => {
  const { default: Page } = await import("./page");
  expect(() => Page()).toThrow("REDIRECT:/membros?visao=lista");
});
```

- [ ] **Step 2: Rodar e ver falhar** — `rtk proxy pnpm exec vitest run "src/app/(app)/gestao/usuarios/page.test.ts"`. Expected: FAIL (a página ainda renderiza a tabela).
- [ ] **Step 3: Mover os arquivos, trocar os imports** (`./actions` etc. continuam relativos; ajustar os que apontam para `@/app/(app)/gestao/usuarios/...`), `page.tsx` = `export default function UsuariosPage() { redirect("/membros?visao=lista"); }` com `metadata` mantido.
- [ ] **Step 4: Nas actions movidas, todo `revalidatePath("/gestao/usuarios")` vira `revalidatePath("/membros", "layout")`** (sem duplicar onde já existe). Os contextos de erro (`"gestao.usuarios.*"`) ficam como estão: são chaves de log. Em `gestao/whatsapp/actions.ts` idem, e o teste dele passa a esperar `("/membros", "layout")`.
- [ ] **Step 5: Tirar o cartão "Usuários" de `gestao/page.tsx`.**
- [ ] **Step 6: Rodar** — `rtk proxy pnpm exec vitest run "src/app/(app)/gestao" "src/app/(app)/membros"` e `rtk proxy pnpm exec tsc --noEmit`. Expected: PASS, sem erro de tipo.
- [ ] **Step 7: Commit** — `refactor(membros): conta do CRM sai de Gestão → Usuários para Membros`

---

### Task 2: Situação da conta (leitura única, função pura)

**Files:**
- Create: `src/lib/auth/situacao-conta.ts`, `src/lib/auth/situacao-conta.test.ts`
- Modify: `src/lib/auth/usuarios.ts` (extrair o `select`/mapeamento de `listarUsuarios` para reuso)

**Interfaces:**
- Produces:

```ts
export type ContaGestao = Awaited<ReturnType<typeof listarUsuarios>>[number]; // já tem convitePendente, entraComGoogle, semSenha, redefinicaoLinkAtivo
export type EtiquetaConta = "ativa" | "desativada" | "admin" | "pendente" | "google" | "senha_pedida" | "senha_link";
export type FiltroConta = "admin" | "pendente" | "sem" | "desativada" | "senha";
export const FILTROS_CONTA: readonly FiltroConta[];
export const ROTULO_ETIQUETA: Record<EtiquetaConta, string>; // "conta ativa", "conta desativada", "admin", "convite pendente", "entra com Google", "pediu nova senha", "link de senha ativo"
export const ROTULO_FILTRO: Record<FiltroConta, string>;     // "Admins", "Convite pendente", "Sem conta", "Desativadas", "Pediu nova senha"
export function etiquetasDaConta(c: ContaGestao): EtiquetaConta[]; // ordem fixa: ativa|desativada, pendente, google, admin, senha_pedida|senha_link
export function atencaoDaConta(c: ContaGestao | null): "admin" | "sem" | "pendente" | "desativada" | null; // para o organograma: null quando é só "ativa"
export function casaFiltro(c: ContaGestao | null, f: FiltroConta): boolean; // c null = sem conta
export function lerFiltroConta(v: string | undefined): FiltroConta | null;
export async function contaParaGestao(usuarioId: string): Promise<ContaGestao | null>; // em usuarios.ts
export async function contasPorId(): Promise<Map<string, ContaGestao>>;               // em usuarios.ts, uma consulta
```

- [ ] **Step 1: Testes** — casos: conta ativa com senha → `["ativa"]`; convite pendente → `["ativa","pendente"]`; só Google → `["ativa","google"]`; admin desativado com pedido de senha → `["desativada","admin","senha_pedida"]`; link ativo sem pedido → inclui `"senha_link"` e não `"senha_pedida"`. `atencaoDaConta`: null → `"sem"`; desativada vence admin; pendente vence admin; ativa comum → `null`. `casaFiltro(null,"sem")` true, `casaFiltro(conta,"sem")` false, `"senha"` casa só com pedido aberto. `lerFiltroConta("xyz")` → null.
- [ ] **Step 2: Ver falhar.** `rtk proxy pnpm exec vitest run src/lib/auth/situacao-conta.test.ts` → FAIL (módulo não existe).
- [ ] **Step 3: Implementar.**
- [ ] **Step 4: Ver passar.** + `rtk proxy pnpm exec vitest run src/lib/auth/usuarios.int.test.ts`.
- [ ] **Step 5: Commit** — `feat(membros): situação da conta para ficha, lista e organograma`

---

### Task 3: Bloco "Conta no CRM" na ficha

**Files:**
- Create: `src/app/(app)/membros/[id]/conta-no-crm.tsx`, `conta-no-crm.test.tsx`
- Modify: `src/app/(app)/membros/[id]/page.tsx`, `acoes-ficha.tsx` (sai `PonteCrm`), `src/app/(app)/membros/_conta/actions.ts`
- Test: `src/app/(app)/membros/_conta/actions.int.test.ts`
- Delete: `tabela-usuarios.tsx` e teste (se ainda existirem)

**Interfaces:**
- Consumes: Task 1 (actions, `ConviteEnviado`, `LinkGerado`, `ConfirmarConta`, `PosicoesUsuario`), Task 2 (`ContaGestao`, `etiquetasDaConta`, `contaParaGestao`).
- Produces:

```ts
// _conta/actions.ts
export async function criarContaDoMembroAction(membroId: string, opcoes: { administrador: boolean; confirmarConta?: string | null }): Promise<EstadoConvite>;
// exigirPapel("GESTOR"); membro tem de existir, ter email, não ter conta e não estar INATIVO
// (erros: "Membro sem e-mail.", "Este membro já tem conta.", "Registre o reingresso antes de criar a conta.");
// chama cadastrarPessoa({ nome, email, administrador, previa: <conta derivada das posições vigentes> }, ator, { ligarMembroId: membroId, confirmarConta });
// depois enviarConvite, igual a criarConviteAction. Devolve link, expiraEm, email, emailEnviado?, conta.

// conta-no-crm.tsx ("use client")
export type VisaoConta =
  | { nivel: "gestao"; conta: ContaGestaoTela | null; ator: { id: string; papel: Papel }; membro: { id: string; nome: string; temEmail: boolean; inativo: boolean }; sugestao: string; difere: boolean; contaSugerida: string; desligado: { cards: number; tarefas: number } | null }
  | { nivel: "resumo"; temConta: boolean; convitePendente: boolean; contaAtiva: boolean; sugestao: string; temEmail: boolean };
export function ContaNoCrm(props: { visao: VisaoConta }): JSX.Element;
```

`ContaGestaoTela` = os campos de `ContaGestao` que a tela usa, com datas serializadas. A página monta `nivel: "gestao"` só para gestor/admin; para os demais, `nivel: "resumo"` (nenhum WhatsApp, pedido de senha ou etiqueta de link nas props).

Comportamento do bloco de gestão (réguas iguais às da antiga `TabelaUsuarios`, copiadas, não reinventadas):
- `podeMexer = podeAtribuirPapel(ator.papel, conta.papel)`; sem isso, mostra etiquetas e descrição e a linha "Só um admin altera esta conta.", sem botões.
- Reenviar convite: `conta.semSenha && podeMexer`; rótulo "Gerar link para definir senha" se `entraComGoogle`.
- Redefinir senha: `podeGerarRedefinicao && conta.id !== ator.id && conta.ativo && !conta.semSenha`.
- Desligar Google: `conta.entraComGoogle && podeGerarRedefinicao && conta.id !== ator.id`, com o mesmo `window.confirm`.
- Desativar/Reativar: `podeMexer && conta.id !== ator.id`.
- Administrador: só `ator.papel === "ADMIN"`; desabilitada com "(não muda na própria conta)" se for a própria. Marcar/desmarcar envia `editarUsuarioAction` com `adminNoForm=1` e, se voltar `confirmarConta`, mostra `ConfirmarConta` e reenvia.
- "Editar" (nome + WhatsApp): `podeMexer`; mesmo formulário e action de hoje.
- Sem conta: botão "Criar conta e enviar convite" + "Já criar como Administrador" (só admin); `temEmail` falso → "Ponha o email da pessoa em Editar dados para criar a conta."; `inativo` → "Registre o reingresso antes de criar a conta."
- `difere` → aviso + "Aplicar o que o organograma diz" (`aplicarNoCrmAction`, como hoje).
- `desligado` com conta ativa → o aviso de hoje, terminando em "Desative a conta aqui embaixo."

- [ ] **Step 1: Testes da action (int)** — (a) membro com email e posição de Vendas: cria conta ligada ao mesmo membro (`membro.usuarioId` preenchido, nenhum membro novo), papel derivado, `perfilConfirmadoEm` null; (b) `administrador: true` por gestor → erro, nenhuma conta criada; por admin → papel ADMIN; (c) membro INATIVO → erro e status continua INATIVO; (d) membro sem email → erro; (e) membro que já tem conta → erro; (f) duas áreas sem principal → mensagem de `CONFLITO_DE_LADO`, nenhuma conta; (g) ator VENDEDOR → recusa de `exigirPapel`.
- [ ] **Step 2: Ver falhar.**
- [ ] **Step 3: Implementar `criarContaDoMembroAction`.**
- [ ] **Step 4: Ver passar.**
- [ ] **Step 5: Testes do componente** — para cada situação, quais botões existem (`getByRole("button", { name })`) e quais não: conta ativa com senha vista por admin; convite pendente; só Google; desativada; própria conta do admin (Administrador desabilitado, sem Desativar, sem Redefinir); conta de admin vista por gestor (nenhum botão, texto "Só um admin altera esta conta."); sem conta (com email / sem email / inativo; a caixinha de admin só para admin); `nivel: "resumo"` (nenhum botão, sem WhatsApp no texto).
- [ ] **Step 6: Ver falhar, implementar `ContaNoCrm`, ver passar.**
- [ ] **Step 7: Ligar na página** — `page.tsx` troca `PonteCrm` por `ContaNoCrm`, lê `contaParaGestao(m.usuarioId)` só quando `gestao`; remove `PonteCrm` de `acoes-ficha.tsx`. Rodar `rtk proxy pnpm exec vitest run "src/app/(app)/membros"` + `tsc --noEmit`.
- [ ] **Step 8: Commit** — `feat(membros): bloco Conta no CRM na ficha`

---

### Task 4: Um nome só, e posições pela ficha

**Files:**
- Modify: `src/lib/gg/organizacao.ts` (`editarMembro`), `src/lib/auth/usuarios.ts` (`atualizarUsuario`), `src/app/(app)/membros/[id]/page.tsx`
- Test: `src/lib/gg/organizacao.int.test.ts` (ou o arquivo int que já cobre `editarMembro`), `src/lib/auth/usuarios.int.test.ts`

**Interfaces:**
- Consumes: `PosicoesUsuario` (Task 1), `ocupacoesPorConta`, `opcoesDePosicao`.
- Produces: nenhuma assinatura nova. `editarMembro` grava `usuario.nome` da conta ligada na mesma transação (qualquer papel) e loga `[auditoria] usuario.nome_pela_ficha usuario=<id> por=<id>`. `atualizarUsuario`, quando recebe `nome`, grava também `membro.nome` do membro ligado, na mesma transação.

- [ ] **Step 1: Testes** — (a) `editarMembro` com nome novo num membro com conta de ADMIN, por editor não gestor: `usuario.nome` muda; `papel`, `area`, `cargos`, `ativo`, `email`, `telefoneWhatsapp` da conta ficam iguais; (b) membro sem conta: comportamento de hoje; (c) `atualizarUsuario(id, { nome })`: `membro.nome` muda; (d) `atualizarUsuario(id, { telefone })` sem nome: `membro.nome` não muda.
- [ ] **Step 2: Ver falhar. Step 3: Implementar. Step 4: Ver passar.**
- [ ] **Step 5: Posições na ficha** — no painel "Posições atuais": se `gestao`, há conta e o ator pode mexer nela (`podeAtribuirPapel(ator.papel, conta.papel)` e, na própria conta, só admin), renderiza `PosicoesUsuario` (atribuir e encerrar, recalculando a conta) no lugar da lista simples; nessas linhas o `MenuOcupacao` não aparece. Senão, mantém a lista de hoje com `MenuOcupacao` para o editor. Teste de página/componente: admin vê um único controle de encerrar por linha.
- [ ] **Step 6: Rodar** os testes de `membros` e `lib/gg`, `lib/auth`. **Step 7: Commit** — `feat(membros): nome único entre ficha e conta; posições pela ficha`

---

### Task 5: Lista, faixas da página e conta sem ficha

**Files:**
- Modify: `src/app/(app)/membros/lista.tsx`, `src/app/(app)/membros/page.tsx`, `src/lib/gg/membros.ts` (`FiltrosMembros`, `hrefMembros`), `src/app/(app)/membros/_conta/actions.ts`
- Create: `src/app/(app)/membros/faixas-gestao.tsx` (+ teste)
- Test: `src/app/(app)/membros/lista.test.tsx` (criar se não existir), `_conta/actions.int.test.ts`

**Interfaces:**
- Consumes: Task 2 (`contasPorId`, `etiquetasDaConta`, `casaFiltro`, `lerFiltroConta`, `FILTROS_CONTA`, rótulos).
- Produces:

```ts
export async function criarFichaDaContaAction(usuarioId: string): Promise<{ erro?: string; membroId?: string }>;
// exigirPapel("GESTOR"); a conta existe e não tem membro; cria o membro ligado com membroDaContaTx({ usuarioId, nome, email }, ator, { criarNovo: true }).
export function FaixasGestao(props: { pedidos: { membroId: string | null; nome: string; email: string; pedidoEm: string; soAdmin: boolean }[]; semFicha: { usuarioId: string; nome: string; email: string }[] }): JSX.Element | null;
```

- [ ] **Step 1: Testes da lista** — gestor: coluna "Conta no CRM" com as etiquetas certas por linha; `?conta=admin` mostra só admins; `?conta=sem` só quem não tem conta; cada opção do filtro com a contagem. Editor não gestor: coluna "No CRM" de hoje (conta / sem conta), sem as etiquetas novas, sem o seletor de conta. Usuário comum com `?conta=admin` na URL: lista inteira.
- [ ] **Step 2: Ver falhar. Step 3: Implementar** — `ListaMembros` ganha `filtros.conta`; lê `contasPorId()` uma vez quando o ator é gestor (substitui a consulta de contas de hoje para ele; o editor não gestor mantém a consulta enxuta atual). O filtro entra no formulário como `<select name="conta">` com "Todas" + `FILTROS_CONTA` e contagem.
- [ ] **Step 4: Faixas** — teste de `FaixasGestao`: sem pedidos e sem contas sem ficha → `null`; com pedido → nome com link para `/membros/<membroId>` e "só um admin pode gerar o link" quando `soAdmin`; com conta sem ficha → botão "Criar ficha". Teste int de `criarFichaDaContaAction`: cria membro ligado; segunda chamada → erro "Esta conta já tem ficha."; vendedor → recusado.
- [ ] **Step 5: Implementar e ligar em `page.tsx`** (só `gestao`; as duas visões). Descrição da página: "Toda pessoa da IJ, o lugar dela no organograma e o acesso dela ao CRM."
- [ ] **Step 6: Rodar** `"src/app/(app)/membros"`. **Step 7: Commit** — `feat(membros): situação da conta na lista, pedidos de senha e contas sem ficha`

---

### Task 6: Organograma, "Abrir ficha" e textos

**Files:**
- Modify: `src/app/(app)/membros/organograma.tsx` (+ `organograma.test.tsx`), `src/app/(app)/membros/_conta/convidar-dialog.tsx` (+ teste), `_conta/actions.ts` (`criarConviteAction` devolve `membroId`), `src/app/(app)/membros/acoes-membros.tsx`, `README.md`, `docs/coolify.md` e qualquer doc que cite "Gestão → Usuários"

**Interfaces:**
- Consumes: Task 2 (`atencaoDaConta`, `contasPorId`).
- Produces: `Organograma` ganha prop opcional `contas?: Map<string, ContaGestao>` (a página passa só para gestor/admin). `EstadoConvite` ganha `membroId?: string`.

- [ ] **Step 1: Testes do organograma** — com `contas`: pessoa admin mostra a marca "admin"; pessoa sem conta, "sem conta"; convite pendente, "convite pendente"; conta ativa comum, nenhuma marca. Sem `contas` (não gestor): nenhuma marca. A vaga continua com o link `?cadastrar=<posição>` e a pessoa continua levando à ficha (asserções existentes mantidas).
- [ ] **Step 2: Ver falhar. Step 3: Implementar. Step 4: Ver passar.**
- [ ] **Step 5: "Abrir ficha"** — teste em `convidar-dialog.test.tsx`: depois do sucesso com `membroId`, existe o link "Abrir ficha" para `/membros/<membroId>` nas três telas de sucesso (email enviado, email falhou, email desligado). Implementar.
- [ ] **Step 6: Textos** — `grep -rn "Gestão → Usuários\|gestao/usuarios" src docs README.md` não pode sobrar nada além do redirect e do teste dele. Atualizar comentários de código que descrevem o fluxo antigo.
- [ ] **Step 7: Verificação final** — `rtk proxy pnpm exec tsc --noEmit`; `rtk proxy pnpm lint`; suíte completa em segundo plano: `rtk proxy pnpm exec vitest run`. Expected: tudo verde.
- [ ] **Step 8: Commit** — `feat(membros): marcas de conta no organograma, Abrir ficha e textos`

---

## Depois do código (com o Gabriel)

- Conferir no navegador: ficha de alguém com conta, sem conta, convite pendente; dar e tirar admin; filtro da lista; vaga do organograma → cadastro → Abrir ficha; `/gestao/usuarios` redireciona.
- Push e PR só com autorização. Redeploy no Coolify (sem migration).
