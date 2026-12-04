# Membros como lugar único de pessoa e conta

Data: 2026-12-04. Base: `main` em `c4f9ae5`.

## Intenção

Hoje a mesma pessoa é administrada em dois lugares:

- **Membros** (`/membros`): organograma, lista, ficha, posições, "Cadastrar pessoa".
- **Gestão → Usuários** (`/gestao/usuarios`): Administrador, ativar/desativar, reemitir convite, link de
  redefinição de senha, desligar Google, WhatsApp e, de novo, posições.

A ficha do membro manda a pessoa para Gestão → Usuários para criar ou mexer na conta. Resultado: o
Gabriel, admin, não achou onde dar admin a um membro existente.

Queremos **um lugar só**: tudo sobre uma pessoa, inclusive a conta dela no CRM, fica em Membros.

## Decisões do Gabriel (não reabrir)

- Membros vira o único lugar. Gestão → Usuários deixa de existir.
- O bloco da conta fica no topo da ficha; os botões aparecem só quando fazem sentido; a lista ganha
  filtro pela situação da conta (mockup aprovado: https://claude.ai/artifact/7TBukKf8akEpdYHtDE4ZWe).
- **O organograma é um dos principais caminhos de cadastro** e continua sendo: clicar numa vaga abre o
  cadastro já naquela posição; clicar numa pessoa abre a ficha.

## Objetivos

- Dar ou tirar admin, criar conta, reenviar convite, redefinir senha, desligar Google, ativar e
  desativar: tudo pela ficha da pessoa.
- Nenhuma função de Gestão → Usuários se perde.
- Quem pode fazer o quê **não muda**.

## Fora do escopo

- Painel de permissões por área/cargo (próximo projeto, separado).
- Mudar regras de acesso, papéis ou a derivação conta ← posição.
- "Meu perfil" e a tela de primeiro acesso.
- Mudar o formulário "Cadastrar pessoa" (nome, email, posição, Administrador).

## O que não pode acontecer

- Alguém ganhar um poder que não tinha (gestor mexendo em admin, editor de G&G mexendo em conta).
- Dado de conta (situação, WhatsApp, pedido de senha) aparecer para quem hoje não o vê.
- Link de convite ou de redefinição em log, ou visível fora do diálogo de quem o gerou.
- Link antigo para `/gestao/usuarios` dar erro.

## Abordagens consideradas

- **A. Tudo na ficha; a página Usuários some (escolhida).** Um lugar por pessoa. Custa mover os
  controles e os testes.
- **B. Manter Usuários e pôr atalhos na ficha.** Barato, mas continuam dois lugares.
- **C. Aba "Contas" dentro de Membros com a tabela antiga.** Junta no menu, mas ainda são duas telas
  para a mesma pessoa.

## Desenho

### Quem vê e quem age (sem mudança de regra)

| Ator | Vê do bloco da conta | Age |
|---|---|---|
| Admin, gestor | tudo | conforme as réguas de hoje (abaixo) |
| Editor de G&G que não é gestor | resumo de hoje (conta ligada / sem conta, o que o organograma sugere) | nada |
| A própria pessoa | o mesmo resumo | nada (usa Meu perfil) |
| Demais | ficha resumida, sem bloco | nada |

Réguas que continuam valendo, no servidor, exatamente como estão:

- mexer na conta (editar, ativar/desativar, reemitir convite): `podeAtribuirPapel(ator, alvo)`;
- link de redefinição e desligar Google: `podeGerarRedefinicao(ator, alvo)`, nunca em si mesmo;
- Administrador: só admin, nunca na própria conta (`definirAdministrador`);
- criar conta: `podeCadastrarPessoa` (gestor e admin).

A tela só esconde o que o servidor recusaria; quem decide é o servidor.

### 1. Ficha: bloco "Conta no CRM"

Substitui o bloco "No CRM" (`PonteCrm`). Fica no topo, logo abaixo do cabeçalho.

**Com conta** (para gestor/admin):

- etiquetas: `conta ativa` | `conta desativada`, `convite pendente`, `entra com Google`, `admin`,
  `pediu nova senha`, `link de senha ativo`;
- "O que ela acessa": descrição da conta (`descreverConta`) e "entra em <área de entrada>";
- quando a conta difere do que o organograma sugere: aviso + **Aplicar o que o organograma diz**
  (comportamento de hoje);
- **Administrador** (caixinha): só para admin, desabilitada na própria conta. Desmarcar pede a mesma
  confirmação de hoje (`ConfirmarConta`);
- **WhatsApp** da conta: mostrado, com "Editar" (o que hoje está em Editar usuário). O nome é editado
  em "Editar dados" da ficha; ver "Nome" abaixo;
- ações, cada uma só quando vale:
  - **Reenviar convite** (conta sem senha; rótulo "Gerar link para definir senha" se já entra com Google),
  - **Redefinir senha** (conta ativa com senha),
  - **Desligar Google** (conta com Google ligado; mantém a confirmação),
  - **Desativar conta** / **Reativar conta**;
- membro desligado com conta ativa: o aviso de hoje (cards e tarefas abertas), agora apontando para
  o botão Desativar do próprio bloco.

Os resultados (convite reenviado, link de redefinição) abrem nos mesmos diálogos de hoje
(`ConviteEnviado`, `LinkGerado`).

**Sem conta** (para gestor/admin):

- com email na ficha: "Ainda não entra no CRM. Pela posição, a conta nasce como <descrição>." +
  **Criar conta e enviar convite** + caixinha "Já criar como Administrador" (só admin). Usa o nome e o
  email da ficha e as posições vigentes, pelo serviço `cadastrarPessoa` (o mesmo do formulário, sem
  `posicaoId`: liga a ficha pelo email e deriva a conta das posições; `convidarParaCrmAction` não
  serve, não tem Administrador). Duas áreas sem posição principal: a tela mostra o erro de hoje
  ("marque a posição principal"). O resultado mostra `ConviteEnviado` / `LinkGerado`;
- sem email: "Ponha o email da pessoa em Editar dados para criar a conta.";
- membro desligado (INATIVO) (decisão do Claude): sem botão. Criar a conta readmitiria a pessoa em
  silêncio. A tela diz "Registre o reingresso antes de criar a conta."

**Nome** (decisão do Claude): com um lugar só, não pode haver dois nomes para a mesma pessoa. O nome
é dado de identidade, não poder de acesso, então anda junto nos dois sentidos, na mesma transação:

- "Editar dados" da ficha (editor de G&G, como hoje) grava o nome também na conta ligada, qualquer
  que seja o papel dela. É a única coisa que o editor de G&G escreve na conta; registra em auditoria.
- No bloco da conta, gestor/admin tem "Editar" com **nome e WhatsApp** (o `editarUsuarioAction` de
  hoje, com a régua de hoje). O nome gravado ali vai também para a ficha. Assim o gestor que não é
  editor de G&G não perde o que fazia em Editar usuário.

**Posições** (decisão do Claude): o painel "Posições atuais" da ficha ganha, para gestor/admin, os
mesmos controles que existiam em Editar usuário (atribuir posição, encerrar), reutilizando
`PosicoesUsuario`. Na própria conta, só admin (regra de hoje). Só aparecem quando há conta (o serviço
precisa dela) e o ator pode mexer nela. O editor de G&G mantém o menu ⋯ dele. Nunca dois "encerrar"
na mesma linha: quando o ator tem os dois (admin), vale o que recalcula a conta, e o menu ⋯ fica só
com o que só ele faz.

### 2. Lista de Membros

- Coluna **Conta no CRM** com etiquetas: `ativa`, `admin`, `convite pendente`, `sem conta`,
  `desativada`, `pediu nova senha`. Só para gestor/admin; os demais veem a lista como hoje.
- Filtro `?conta=admin|pendente|sem|desativada|senha`, com a contagem em cada opção. Só para
  gestor/admin; para os demais o parâmetro é ignorado.
- Clicar na pessoa abre a ficha (como hoje).

### 3. Página Membros (as duas visões)

- **Pedidos de nova senha**: a faixa que existia em Gestão → Usuários passa para o topo de Membros,
  só para gestor/admin, com link para a ficha de cada pessoa.
- Descrição da página: "Toda pessoa da IJ, o lugar dela no organograma e o acesso dela ao CRM."

### 4. Organograma (caminho principal de cadastro)

Continua a visão padrão e continua cadastrando:

- vaga → "cadastrar" abre o formulário já na posição (`?cadastrar=`), sem mudança;
- pessoa → ficha, sem mudança.

Acréscimos:

- no cartão, para gestor/admin, marca discreta ao lado do nome quando a situação pede atenção:
  `admin`, `sem conta`, `convite pendente`, `conta desativada` (decisão do Claude: nada quando é
  "conta ativa", para não poluir);
- depois de cadastrar pela vaga ou pelo botão, a tela de sucesso ganha **Abrir ficha** (decisão do
  Claude), para quem quer conferir ou ajustar a conta logo em seguida.

### 5. Conta sem ficha

Hoje em produção não há nenhuma (9 contas, 9 fichas). Mas o preenchimento antigo pulou contas de
visualizador e homônimos, então pode voltar a existir em outro ambiente. Decisão do Claude: se houver
conta sem ficha, Membros mostra a gestor/admin uma faixa "Contas sem ficha" com o nome, o email e o
botão **Criar ficha**, que cria o membro ligado à conta. Daí em diante ela é administrada pela ficha
como as outras. Sem migration.

### 6. Gestão → Usuários deixa de existir

- `/gestao/usuarios` redireciona para `/membros?visao=lista`.
- O cartão "Usuários" sai da página Gestão.
- Textos que mandam para "Gestão → Usuários" (ficha, ações de Membros, README, docs) passam a
  apontar para Membros.
- Os componentes e actions de `src/app/(app)/gestao/usuarios/` mudam para dentro de Membros. As
  actions mantêm nomes, validação e réguas; `revalidatePath` passa a `/membros`.

## Fica com quem constrói

- Onde ficam os arquivos movidos e como dividir o bloco em componentes.
- Como carregar os dados da conta na ficha e na lista sem consulta por linha.
- Forma exata das etiquetas e do filtro, seguindo os componentes que a lista já usa.
- Testes no padrão do repositório: os de `gestao/usuarios` acompanham os arquivos; novos cobrem o
  bloco em cada situação, quem vê o quê, o filtro da lista, o redirecionamento e a criação de conta
  pela ficha (com e sem Administrador, com email desligado).

## Fora do código (Gabriel)

- Redeploy depois do merge. Sem migration nova.
