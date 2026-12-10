# listas de tudo

Listas simples (mercado, eventos, o que você quiser) que você controla pelo app **e** pela Alexa.

- **App:** site estático (HTML, CSS e JavaScript puro, sem build), no mesmo estilo do [jardim](https://github.com/henribon/jardim). Roda no GitHub Pages.
- **Dados e login:** [Supabase](https://supabase.com). Por padrão usa **o mesmo projeto do jardim** (mesmo email e código de acesso), só com tabelas novas.
- **Skill da Alexa:** em português, nome de invocação **minhas listas**, hospedada de graça pela própria Amazon (Alexa-hosted).

## O que dá para falar

| você diz | a Alexa faz |
| --- | --- |
| "Alexa, pede para minhas listas adicionar leite no mercado" | coloca *Leite* na lista *Mercado* |
| "Alexa, pede para minhas listas colocar pão, ovos e café no mercado" | coloca os três |
| "Alexa, pergunta para minhas listas o que tem no mercado" | lê os itens que faltam |
| "Alexa, pede para minhas listas tirar leite do mercado" | marca *Leite* como feito |
| "Alexa, pergunta para minhas listas quais listas eu tenho" | lê as listas e quantos itens cada uma tem |
| "Alexa, abre minhas listas" | abre uma conversa: dá para pedir várias coisas seguidas |

- A Alexa acha a lista **pelo nome da categoria** que você deu no app:
  - maiúsculas, acentos e plural não importam (*mercado*, *Mercados* e *mércado* são a mesma lista);
  - frases mais longas funcionam ("na lista do mercado da semana" acha *Mercado*);
  - se ela ouvir um pouco errado ("mercada"), ainda acha *Mercado*;
  - quando você abre a conversa ("Alexa, abre minhas listas"), a skill ensina para a Alexa os nomes de todas as suas listas, e ela passa a reconhecer melhor até nomes incomuns.
- Só se não achar nada parecido a Alexa **cria** a lista e avisa ("Criei a lista Eventos").
- Pedir um item que já está na lista não duplica. Pedir um item que estava em **feitos** traz ele de volta.

## Como usar o app

- A página inicial mostra cada lista como um bloco na cor dela, com ícone, quantos itens faltam e os primeiros itens.
- **+ lista** cria uma lista: escreva o nome e aperte Enter, e já dá para digitar o primeiro item.
- Dentro da lista, o **+** embaixo abre uma linha nova pronta para digitar. Enter salva e abre a próxima; Esc ou tocar fora fecha. Uma lista vazia já abre com a linha pronta. Vírgula separa vários itens de uma vez (`pão, ovos, café`).
- O círculo marca o item como feito; ele vai para **feitos**. **limpar** apaga os feitos.
- Toque no texto de um item para editar. Apagar todo o texto apaga o item.
- **⋯** ao lado do nome: ícone, cor e **apagar lista**. Toda lista nova ganha uma cor, e o ícone é escolhido pelo nome (carrinho para *Mercado*, ingresso para *Eventos*, remédio para *Farmácia*…) até você escolher outro.
- O app se atualiza sozinho (a cada 15 segundos e sempre que você volta para ele), então o que você pede para a Alexa aparece logo.
- O botão do **microfone** mostra as frases e o **código da skill**.

Sem o Supabase configurado, o app roda em **modo local** (selo "local" no topo): os dados ficam só no navegador e a Alexa não alcança.

## Configurar (uma vez)

### 1. Banco de dados

O `js/config.js` já aponta para o Supabase do jardim. Então:

1. No Supabase, abra **SQL Editor** e rode o conteúdo de [`supabase/schema.sql`](supabase/schema.sql).
   Ele cria as tabelas `lists`, `list_items` e `alexa_tokens`, as regras de acesso (cada pessoa só vê o que é seu) e as funções que a skill usa. Pode rodar de novo sem problema.
2. Pronto: entre no app com o mesmo email e código do jardim.

> Prefere um projeto separado? Crie um projeto no Supabase, siga os passos de login do README do jardim e troque a URL e a chave em `js/config.js` e em `lambda/config.js`.

### 2. Publicar o app no GitHub Pages

Em **Settings → Pages** deste repositório: **Deploy from a branch**, branch `main`, pasta `/ (root)`.
O app fica em `https://henribon.github.io/alexa-list-everything-skill/`. No celular, use "Adicionar à tela de início" para abrir como app.

### 3. Criar a skill da Alexa

Use a mesma conta Amazon do seu Echo. A skill fica em modo de desenvolvimento, só para você, sem precisar publicar.

1. Entre em [developer.amazon.com/alexa/console/ask](https://developer.amazon.com/alexa/console/ask) e clique em **Create Skill**.
2. Nome: **Minhas Listas**. Idioma: **Portuguese (BR)**.
3. Tipo: **Other → Custom**. Hospedagem: **Alexa-hosted (Node.js)**. Template: **Start from Scratch**.
4. **Modelo de voz:** em **Build → Interaction Model → JSON Editor**, apague tudo, cole o conteúdo de [`skill-package/interactionModels/custom/pt-BR.json`](skill-package/interactionModels/custom/pt-BR.json), clique em **Save** e depois em **Build skill**.
5. **Código:** na aba **Code**:
   - substitua o conteúdo de `index.js` pelo de [`lambda/index.js`](lambda/index.js);
   - crie o arquivo `config.js` (ícone de novo arquivo, dentro da pasta `lambda`) com o conteúdo de [`lambda/config.js`](lambda/config.js);
   - no app, toque no **microfone → gerar código**, copie o código e cole no lugar de `COLE-AQUI-O-CODIGO-DO-APP` em `config.js`;
   - clique em **Save** e depois em **Deploy**.
6. **Testar:** na aba **Test**, mude de *Off* para **Development** e escreva "abre minhas listas". Se funcionar ali, já funciona no seu Echo e no app Alexa do celular.

> **Sobre o código da skill:** é ele que deixa a Alexa mexer nas suas listas. Ele fica só no console da Alexa, **não** coloque no GitHub. Se vazar, gere outro no app (o antigo para de funcionar) e cole o novo no `config.js` da skill.

> **Trocar o nome de invocação:** em **Build → Invocation**, ou no campo `invocationName` do JSON. Precisa ter pelo menos duas palavras.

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
lambda/index.js                 código da skill
lambda/config.js                endereço do Supabase e código da skill
```

Como a skill fala com o banco: ela chama as funções `alexa_add`, `alexa_read`, `alexa_remove` e `alexa_lists` do Supabase passando o código da skill. As funções descobrem de quem é o código e só mexem nas listas dessa pessoa. Sem um código válido, nada acontece.

## Atualizando uma instalação antiga

Se você já tinha configurado antes:

1. Rode o `supabase/schema.sql` de novo no SQL Editor (ele adiciona o ícone das listas e o reconhecimento de nomes parecidos, sem apagar nada).
2. Na aba **Code** da skill, troque o `index.js` pelo novo [`lambda/index.js`](lambda/index.js) e clique em **Deploy**. O `config.js` com o seu código continua igual.

## Rodar localmente

```bash
python3 -m http.server 8000
```

Depois abra `http://localhost:8000`.
