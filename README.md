# listas de tudo

Listas simples (mercado, eventos, o que você quiser) que você controla pelo app **e** pela Alexa.

- **App:** site estático (HTML, CSS e JavaScript puro, sem build), no mesmo estilo do [jardim](https://github.com/henribon/jardim). Roda no GitHub Pages.
- **Dados e login:** [Supabase](https://supabase.com). Por padrão usa **o mesmo projeto do jardim** (mesmo email e código de acesso), só com tabelas novas.
- **Skill da Alexa:** em português, nome de invocação **nota**, com o código rodando de graça numa **Edge Function** do mesmo Supabase. (A Amazon encerrou as skills Alexa-hosted em dezembro de 2026.)

## O que dá para falar

| você diz | a Alexa faz |
| --- | --- |
| "Alexa, pede para nota adicionar leite no mercado" | coloca *Leite* na lista *Mercado* |
| "Alexa, pede para nota adicionar pão e ovos e café no mercado" | coloca os três (diga "e" entre cada item: a Alexa não escuta vírgulas) |
| "Alexa, pergunta para nota o que tem no mercado" | lê os itens que faltam |
| "Alexa, pede para nota tirar leite do mercado" | marca *Leite* como feito (numa lista simples, apaga) |
| "Alexa, pergunta para nota quais listas eu tenho" | lê as listas e quantos itens cada uma tem |
| "Alexa, abre nota" | abre uma conversa: dá para pedir várias coisas seguidas |

- A Alexa acha a lista **pelo nome da categoria** que você deu no app:
  - maiúsculas, acentos e plural não importam (*mercado*, *Mercados* e *mércado* são a mesma lista);
  - frases mais longas funcionam ("na lista do mercado da semana" acha *Mercado*);
  - se ela ouvir um pouco errado ("mercada"), ainda acha *Mercado*;
  - quando você abre a conversa ("Alexa, abre nota"), a skill ensina para a Alexa os nomes de todas as suas listas, e ela passa a reconhecer melhor até nomes incomuns.
- Só se não achar nada parecido a Alexa **cria** a lista e avisa ("Criei a lista Eventos").
- Pedir um item que já está na lista não duplica. Pedir um item que estava em **feitos** traz ele de volta.

## Como usar o app

- A página inicial mostra cada lista como um bloco na cor dela, com ícone, quantos itens faltam e os primeiros itens.
- **+ lista** cria uma lista: escreva o nome e aperte Enter, e já dá para digitar o primeiro item.
- Dentro da lista, o **+** embaixo abre uma linha nova pronta para digitar. Enter salva e abre a próxima; Esc ou tocar fora fecha. Uma lista vazia já abre com a linha pronta. Vírgula separa vários itens de uma vez (`pão, ovos, café`).
- O círculo marca o item como feito; ele vai para **feitos**. **limpar** apaga os feitos.
- Cada lista é **riscável** (a padrão, com o círculo) ou **simples** (só os itens, sem nada para marcar). Escolha embaixo do nome enquanto a lista está vazia, ou depois em **⋯**.
- Toque no texto de um item para editar. Apagar todo o texto apaga o item.
- **⋯** ao lado do nome: ícone, cor, tipo da lista e **apagar lista**. Toda lista nova ganha uma cor, e o ícone é escolhido pelo nome (carrinho para *Mercado*, ingresso para *Eventos*, remédio para *Farmácia*…) até você escolher outro.
- O app se atualiza sozinho (a cada 15 segundos e sempre que você volta para ele), então o que você pede para a Alexa aparece logo.
- O botão do **microfone** mostra as frases e o **endereço da skill**.

Sem o Supabase configurado, o app roda em **modo local** (selo "local" no topo): os dados ficam só no navegador e a Alexa não alcança.

## Configurar (uma vez)

### 1. Banco de dados

O `js/config.js` já aponta para o Supabase do jardim. Então:

1. No Supabase, abra **SQL Editor** e rode o conteúdo de [`supabase/schema.sql`](supabase/schema.sql).
   Ele cria as tabelas `lists`, `list_items` e `alexa_tokens`, as regras de acesso (cada pessoa só vê o que é seu) e as funções que a skill usa. Pode rodar de novo sem problema.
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

### 4. Guardar os segredos da função

1. No app, toque em **alexa → gerar código** e copie o **código secreto**.
2. No Supabase, abra **Edge Functions → Secrets** e adicione:

| nome | valor |
| --- | --- |
| `LISTAS_CODIGO` | o código secreto do app |
| `ALEXA_SKILL_ID` | o ID da skill, no console da Alexa (começa com `amzn1.ask.skill.`; aparece na lista de skills, em **Copy Skill ID**) |

A função só aceita pedidos vindos da skill com esse ID e só mexe nas listas do dono desse código. Ela também recusa pedidos com mais de 150 segundos (para ninguém reenviar um pedido antigo).

3. Confira abrindo no navegador `https://fmcrrwkwgyuzttzzmytj.supabase.co/functions/v1/alexa`. Tudo tem que aparecer como `ok`, e a leitura das listas como `ok (N listas)`.

> Se o código vazar, gere outro no app (o antigo para de funcionar na hora) e troque o segredo `LISTAS_CODIGO`.

### 5. Criar a skill da Alexa

Use a mesma conta Amazon do seu Echo. A skill fica em modo de desenvolvimento, só para você, sem precisar publicar.

1. Entre em [developer.amazon.com/alexa/console/ask](https://developer.amazon.com/alexa/console/ask) e clique em **Create Skill**.
2. Nome: **Nota**. Idioma: **Portuguese (BR)**.
3. Experiência: **Other**. Modelo: **Custom**. Hospedagem: **Provision your own** (seu próprio servidor). Template: **Start from Scratch** (se ele perguntar).
4. **Modelo de voz:** em **Build → Interaction Model → JSON Editor**, apague tudo, cole o conteúdo de [`skill-package/interactionModels/custom/pt-BR.json`](skill-package/interactionModels/custom/pt-BR.json), clique em **Save** e depois em **Build skill**.
5. **Endereço:** em **Build → Endpoint**, escolha **HTTPS**. Em **Default Region**, cole `https://fmcrrwkwgyuzttzzmytj.supabase.co/functions/v1/alexa` (o app também mostra esse endereço). No tipo de certificado, escolha **My development endpoint is a sub-domain of a domain that has a wildcard certificate from a certificate authority** (o Supabase usa um certificado curinga, `*.supabase.co`; com a outra opção a Alexa nem chega a chamar a função). Clique em **Save**.
6. **Testar:** na aba **Test**, mude de *Off* para **Development** e escreva "abre nota". Se funcionar ali, já funciona no seu Echo e no app Alexa do celular.

> **Nome de invocação:** é **nota** ("Alexa, pede para nota…"). Fica em **Build → Invocation**, ou no campo `invocationName` do JSON. A Amazon só aceita nome de uma palavra para skills publicadas se for marca registrada; para uso pessoal, em desenvolvimento, costuma passar. Se o console recusar, use duas palavras, como **nota rápida**.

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

Como a skill fala com o banco: ela chama as funções `alexa_add`, `alexa_read`, `alexa_remove` e `alexa_lists` do Supabase passando o código secreto guardado nos segredos da função. As funções descobrem de quem é o código e só mexem nas listas dessa pessoa. Sem um código válido, nada acontece. A Edge Function só aceita pedidos da sua skill (pelo ID) e recusa pedidos com mais de 150 segundos.

## Rodar localmente

```bash
python3 -m http.server 8000
```

Depois abra `http://localhost:8000`.
