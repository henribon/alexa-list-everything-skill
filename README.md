# listas de tudo

Listas simples (mercado, eventos, o que você quiser) que você controla pelo app **e** pela Alexa. Pela Alexa, a **APA** (Assistente Pessoal Amigável) também lê suas **receitas do Notion**, passo a passo.

- **App:** site estático (HTML, CSS e JavaScript puro, sem build), no mesmo estilo do [jardim](https://github.com/henribon/jardim). Roda no GitHub Pages.
- **Dados e login:** [Supabase](https://supabase.com). Por padrão usa **o mesmo projeto do jardim** (mesmo email e código de acesso), só com tabelas novas.
- **Skill da Alexa:** a **APA**, em português, nome de invocação **apa**, com o código rodando de graça numa **Edge Function** do mesmo Supabase. (A Amazon encerrou as skills Alexa-hosted em dezembro de 2026.)

## O que dá para falar

| você diz | a Alexa faz |
| --- | --- |
### Listas

| você diz | a Alexa faz |
| --- | --- |
| "Alexa, pede para APA adicionar leite no mercado" | coloca *Leite* na lista *Mercado* |
| "Alexa, pede para APA adicionar pão e ovos e café no mercado" | coloca os três (diga "e" entre cada item: a Alexa não escuta vírgulas) |
| "Alexa, pergunta para APA o que tem no mercado" | lê os itens que faltam |
| "Alexa, pede para APA tirar leite do mercado" | marca *Leite* como feito |
| "Alexa, pergunta para APA quais listas eu tenho" | lê as listas e quantos itens cada uma tem |
| "Alexa, abre APA" | abre uma conversa: dá para pedir várias coisas seguidas |

- A Alexa acha a lista **pelo nome da categoria** que você deu no app:
  - maiúsculas, acentos e plural não importam (*mercado*, *Mercados* e *mércado* são a mesma lista);
  - frases mais longas funcionam ("na lista do mercado da semana" acha *Mercado*);
  - se ela ouvir um pouco errado ("mercada"), ainda acha *Mercado*;
  - quando você abre a conversa ("Alexa, abre APA"), a skill ensina para a Alexa os nomes de todas as suas listas, e ela passa a reconhecer melhor até nomes incomuns.
- Só se não achar nada parecido a Alexa **cria** a lista e avisa ("Criei a lista Eventos").
- Pedir um item que já está na lista não duplica. Pedir um item que estava em **feitos** traz ele de volta.

### Receitas (do Notion)

| você diz | a Alexa faz |
| --- | --- |
| "Alexa, pergunta para APA quais receitas eu tenho" | diz quantas receitas tem em cada categoria (*Doces*, *Pratos Completos*…) |
| "Alexa, pergunta para APA quais receitas de doces eu tenho" | lê os nomes das receitas da categoria |
| "Alexa, pede para APA a receita de tiramisu" | diz quanto rende, quantos ingredientes e passos tem, e pergunta por onde começar |
| "ingredientes" | lê os ingredientes, separados pelas partes da receita (*massa*, *recheio*…) |
| "começa" / "sim" | lê o passo 1 |
| "próximo" / "pronto" / "e agora?" | lê o passo seguinte |
| "repete" / "volta" | repete o passo, ou volta um |
| "vai para o passo 5" | pula para o passo 5 |
| "tem alguma dica?" | lê a seção *Dicas* da receita |
| "Alexa, pede para APA o próximo passo" | continua de onde você parou, mesmo depois que a conversa fechou |

- A APA lê as receitas que ficam dentro da página **Carbonero Chef**: cada subpágina é uma categoria (*Doces*, *Pães e Massas*…) e cada subpágina de uma categoria é uma receita. Receita nova no Notion aparece na Alexa em até 10 minutos.
- As páginas **Técnicas e Referências**, **Chefs** e **Receitas que eu fiz** ficam de fora (não são receitas). Dá para mudar isso no segredo `NOTION_IGNORAR`.
- A receita é achada **pelo nome**, mesmo falado pela metade ou um pouco errado: "tiramisu" acha *Tiramisu Clássico*, "ragu" acha *Ragu Definitivo Estilo do Chef*, "guioza" acha *Gyoza (Guioza) Caseiro*.
- A APA se guia pelos **títulos da página**: *Ingredientes*, *Modo de preparo* (ou *Passo a passo*) e *Dicas*. Eles podem ser títulos, parágrafos curtos, estar em colunas, ou até no meio de um parágrafo comprido. Seções como *Notas e variações*, *Conservação* e *Informações nutricionais* ficam de fora da leitura.
- Cada subtítulo do preparo ("1. Soltar o mascarpone") e cada item de lista vira um passo. Medidas são lidas por extenso: "280 g" vira "280 gramas", "~35 min" vira "cerca de 35 minutos", "70 °C" vira "70 graus".
- Em que receita e em que passo você está fica guardado no Supabase. Então dá para fechar a conversa, mexer na panela e depois pedir "Alexa, pede para APA o próximo passo".
- A Alexa só espera uns 16 segundos por uma resposta depois de cada passo e depois fecha a conversa. Para continuar, é só chamar a APA de novo.

## Como usar o app

- A página inicial mostra cada lista como um bloco na cor dela, com ícone, quantos itens faltam e os primeiros itens.
- **+ lista** cria uma lista: escreva o nome e aperte Enter, e já dá para digitar o primeiro item.
- Dentro da lista, o **+** embaixo abre uma linha nova pronta para digitar. Enter salva e abre a próxima; Esc ou tocar fora fecha. Uma lista vazia já abre com a linha pronta. Vírgula separa vários itens de uma vez (`pão, ovos, café`).
- O círculo marca o item como feito; ele vai para **feitos**. **limpar** apaga os feitos.
- Toque no texto de um item para editar. Apagar todo o texto apaga o item.
- **⋯** ao lado do nome: ícone, cor e **apagar lista**. Toda lista nova ganha uma cor, e o ícone é escolhido pelo nome (carrinho para *Mercado*, ingresso para *Eventos*, remédio para *Farmácia*…) até você escolher outro.
- O app se atualiza sozinho (a cada 15 segundos e sempre que você volta para ele), então o que você pede para a Alexa aparece logo.
- O botão do **microfone** mostra as frases e o **endereço da skill**.

Sem o Supabase configurado, o app roda em **modo local** (selo "local" no topo): os dados ficam só no navegador e a Alexa não alcança.

## Configurar (uma vez)

### 1. Banco de dados

O `js/config.js` já aponta para o Supabase do jardim. Então:

1. No Supabase, abra **SQL Editor** e rode o conteúdo de [`supabase/schema.sql`](supabase/schema.sql).
   Ele cria as tabelas `lists`, `list_items`, `alexa_tokens` e `alexa_receita` (a receita em andamento), as regras de acesso (cada pessoa só vê o que é seu) e as funções que a skill usa. Pode rodar de novo sem problema.
   **Já usava a skill antes das receitas?** Rode o arquivo de novo: ele só acrescenta o que falta.
2. Pronto: entre no app com o mesmo email e código do jardim.

> Prefere um projeto separado? Crie um projeto no Supabase, siga os passos de login do README do jardim e troque a URL e a chave em `js/config.js`.

### 2. Publicar o app no GitHub Pages

Em **Settings → Pages** deste repositório: **Deploy from a branch**, branch `main`, pasta `/ (root)`.
O app fica em `https://henribon.github.io/alexa-list-everything-skill/`. No celular, use "Adicionar à tela de início" para abrir como app.

### 3. Publicar o código da skill no Supabase

O código da skill é o arquivo [`supabase/functions/alexa/index.ts`](supabase/functions/alexa/index.ts). Ele roda como uma Edge Function no mesmo projeto do jardim (grátis até 500 mil chamadas por mês).

1. No Supabase, abra **Edge Functions** e clique em **Deploy a new function → Via Editor**.
2. Troque o nome sugerido para **`alexa`** antes de tudo (o nome vira o endereço e não muda depois).
3. Deixe um único arquivo, `index.ts`. Apague o exemplo, cole o conteúdo de `supabase/functions/alexa/index.ts` e clique em **Deploy function**.
4. Abra a função **alexa** → **Details** e **desligue "Verify JWT"**. Salve. A Alexa não manda login do Supabase; quem protege a função são os segredos abaixo.

### 4. Ligar o Notion (para as receitas)

A APA lê o Notion por uma **integração**: uma chave que só enxerga as páginas que você liberar.

1. Entre em [notion.so/profile/integrations](https://www.notion.so/profile/integrations) e clique em **New integration** (ou **Nova integração**).
2. Nome: **APA**. Workspace: o das receitas. Tipo: **Internal**. Salve.
3. Em **Capabilities**, deixe marcado só **Read content** (a APA só lê). Salve.
4. Copie o **Internal Integration Secret** (começa com `ntn_`). É o segredo `NOTION_TOKEN` do próximo passo.
5. No Notion, abra a página **Carbonero Chef**, clique em **⋯** (canto de cima) → **Connections** → procure **APA** e confirme. Todas as subpáginas (categorias e receitas) ficam liberadas junto.
6. Copie o endereço da página Carbonero Chef (**⋯ → Copy link**). É o segredo `NOTION_RECEITAS`.

### 5. Guardar os segredos da função

1. No app, toque em **alexa → gerar código** e copie o **código secreto**.
2. No Supabase, abra **Edge Functions → Secrets** e adicione:

| nome | valor |
| --- | --- |
| `LISTAS_CODIGO` | o código secreto do app |
| `ALEXA_SKILL_ID` | o ID da skill, no console da Alexa (começa com `amzn1.ask.skill.`; aparece na lista de skills, em **Copy Skill ID**) |
| `NOTION_TOKEN` | o segredo da integração do Notion (passo 4) |
| `NOTION_RECEITAS` | o endereço da página Carbonero Chef (pode colar o link inteiro) |
| `NOTION_IGNORAR` | opcional: subpáginas que não são de receitas, separadas por vírgula. Sem ele, ficam de fora `Técnicas e Referências, Chefs, Receitas que eu fiz` |

A função só aceita pedidos vindos da skill com esse ID e só mexe nas listas do dono desse código. Ela também recusa pedidos com mais de 150 segundos (para ninguém reenviar um pedido antigo).

3. Confira abrindo no navegador `https://fmcrrwkwgyuzttzzmytj.supabase.co/functions/v1/alexa`. Tudo tem que aparecer como `ok`, a leitura das listas como `ok (N listas)` e a das receitas como `ok (N receitas em M categorias)`.
   - `receita_em_andamento` com erro: rode o `supabase/schema.sql` de novo.
   - `leitura_das_receitas` com erro de página não encontrada: faltou ligar a integração na página (passo 4.5).

> Se o código vazar, gere outro no app (o antigo para de funcionar na hora) e troque o segredo `LISTAS_CODIGO`.

### 6. Criar a skill da Alexa

Use a mesma conta Amazon do seu Echo. A skill fica em modo de desenvolvimento, só para você, sem precisar publicar.

1. Entre em [developer.amazon.com/alexa/console/ask](https://developer.amazon.com/alexa/console/ask) e clique em **Create Skill**.
2. Nome: **APA**. Idioma: **Portuguese (BR)**.
3. Experiência: **Other**. Modelo: **Custom**. Hospedagem: **Provision your own** (seu próprio servidor). Template: **Start from Scratch** (se ele perguntar).
4. **Modelo de voz:** em **Build → Interaction Model → JSON Editor**, apague tudo, cole o conteúdo de [`skill-package/interactionModels/custom/pt-BR.json`](skill-package/interactionModels/custom/pt-BR.json), clique em **Save** e depois em **Build skill**.
5. **Endereço:** em **Build → Endpoint**, escolha **HTTPS**. Em **Default Region**, cole `https://fmcrrwkwgyuzttzzmytj.supabase.co/functions/v1/alexa` (o app também mostra esse endereço). No tipo de certificado, escolha **My development endpoint is a sub-domain of a domain that has a wildcard certificate from a certificate authority** (o Supabase usa um certificado curinga, `*.supabase.co`; com a outra opção a Alexa nem chega a chamar a função). Clique em **Save**.
6. **Testar:** na aba **Test**, mude de *Off* para **Development** e escreva "abre apa". Depois experimente "pede para apa a receita de tiramisu". Se funcionar ali, já funciona no seu Echo e no app Alexa do celular.

> **Nome de invocação:** é **apa** ("Alexa, pede para APA…"). Fica em **Build → Invocation**, ou no campo `invocationName` do JSON. A Amazon só aceita nome de uma palavra para skills publicadas se for marca registrada; para uso pessoal, em desenvolvimento, costuma passar. Se o console recusar, ou se a Alexa confundir "apa" com outra palavra, use duas palavras, como **assistente apa**, e troque também nas frases.

### Já tinha a skill "Nota"? Para virar APA

1. **Banco:** rode o `supabase/schema.sql` de novo (passo 1).
2. **Código:** abra a função **alexa** no Supabase → **Code**, troque todo o conteúdo pelo novo `supabase/functions/alexa/index.ts` e clique em **Deploy**. O endereço continua o mesmo.
3. **Notion e segredos:** passos 4 e 5 (só os três segredos novos, `NOTION_…`).
4. **Alexa:** no console, abra a skill → **Build → Interaction Model → JSON Editor**, cole o novo `pt-BR.json`, **Save** e **Build skill**. Isso já troca o nome de invocação para **apa**.
5. Opcional: o nome que aparece no app Alexa muda em **Distribution → Skill Preview → Public Name** (troque para APA).
6. Abra a página da função no navegador (passo 5.3) e confira se tudo está `ok`.

## Estrutura

```
index.html                      app
css/app.css                     estilos (mesmas cores e fontes do jardim)
js/main.js                      inicialização, rotas e atualização automática
js/lists.js                     modelo das listas e itens
js/views.js                     telas: listas, itens e painel da Alexa
js/icons.js                     ícones (Lucide) e o palpite de ícone pelo nome
js/palette.js                   cores das listas
js/auth.js                      login no Supabase
js/stores/supabase-store.js     armazenamento no Supabase
js/stores/local-store.js        armazenamento no navegador (modo local)
supabase/schema.sql             tabelas, regras de acesso e funções da Alexa
skill-package/                  manifesto e modelo de voz (pt-BR) da skill
supabase/functions/alexa/       código da skill (Edge Function do Supabase)
```

Como a skill fala com o banco: ela chama as funções `alexa_add`, `alexa_read`, `alexa_remove`, `alexa_lists`, `alexa_receita_get` e `alexa_receita_set` do Supabase passando o código secreto guardado nos segredos da função. As funções descobrem de quem é o código e só mexem nas listas dessa pessoa. Sem um código válido, nada acontece. A Edge Function só aceita pedidos da sua skill (pelo ID) e recusa pedidos com mais de 150 segundos.

Como a skill lê as receitas: com o `NOTION_TOKEN`, ela lista as subpáginas da página de receitas (as categorias) e as subpáginas de cada categoria (as receitas), e guarda essa lista por 10 minutos. Ao abrir uma receita, lê os blocos da página e separa ingredientes, passos e dicas pelos títulos. A integração só tem permissão de leitura, e só nas páginas ligadas a ela.

## Rodar localmente

```bash
python3 -m http.server 8000
```

Depois abra `http://localhost:8000`.
