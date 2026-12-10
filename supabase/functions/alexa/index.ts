// @ts-nocheck: código em JavaScript simples, sem tipos
// Skill "APA" (Assistente Pessoal Amigável) da Alexa, rodando como Edge Function do Supabase.
// Cuida das listas (no Supabase) e lê as receitas (no Notion).
//
// Configuração no Supabase (Edge Functions → Secrets), uma vez:
//   LISTAS_CODIGO    o "código da skill" gerado no app (botão alexa)
//   ALEXA_SKILL_ID   o ID da skill no console da Alexa (amzn1.ask.skill....)
//   NOTION_TOKEN     o token da integração do Notion (começa com ntn_ ou secret_)
//   NOTION_RECEITAS  o endereço (ou ID) da página do Notion onde ficam as receitas
//   NOTION_IGNORAR   opcional: subpáginas que não são de receitas, separadas por vírgula
// A função só aceita pedidos da skill com esse ID, e só mexe nas listas do dono do código.
//
// Endereço para colar no console da Alexa (Build → Endpoint → HTTPS):
//   https://SEU-PROJETO.supabase.co/functions/v1/alexa
//
// No Supabase, desligue "Verify JWT" desta função: a Alexa não manda login do Supabase.

const env = name => (globalThis.Deno?.env.get(name) ?? '').trim();
const SUPABASE_URL = env('SUPABASE_URL');
const SUPABASE_KEY = env('SUPABASE_ANON_KEY');
const LISTAS_CODIGO = env('LISTAS_CODIGO');
const ALEXA_SKILL_ID = env('ALEXA_SKILL_ID');
const NOTION_TOKEN = env('NOTION_TOKEN');
const NOTION_RECEITAS = notionId(env('NOTION_RECEITAS'));
const NOTION_IGNORAR = env('NOTION_IGNORAR') || 'Técnicas e Referências, Chefs, Receitas que eu fiz';
const MAX_AGE_MS = 150_000;
const REPROMPT = 'Quer fazer mais alguma coisa? Por exemplo: o que tem no mercado?';
const HELP = 'Você pode dizer: adiciona leite no mercado, o que tem no mercado, tira leite do mercado, quais listas eu tenho, quais receitas eu tenho, ou a receita de tiramisu. O que vai ser?';
const STEP_REPROMPT = 'Quando quiser, diga próximo. Ou repete, ou volta.';

export async function handleAlexa(event, rpc, cookbook = null) {
  const request = event.request;
  const conversation = event.session && event.session.new === false;
  const ctx = { rpc, cookbook, attributes: (event.session && event.session.attributes) || {}, state: undefined };
  try {
    if (request.type === 'LaunchRequest') {
      const response = reply('Oi, aqui é a APA! Posso cuidar das suas listas ou ler uma receita. O que vai ser?', HELP);
      return teachNames(response, rpc, cookbook);
    }
    if (request.type === 'SessionEndedRequest') return { version: '1.0', response: {} };
    if (request.type === 'IntentRequest') {
      const speech = await answer(request.intent, ctx);
      const response = toResponse(speech, conversation);
      if (ctx.state !== undefined) {
        response.sessionAttributes = { ...ctx.attributes, receita: ctx.state };
        await saveRecipeState(rpc, ctx.state);
      } else if (Object.keys(ctx.attributes).length && !response.response.shouldEndSession) {
        response.sessionAttributes = ctx.attributes;
      }
      return response;
    }
  } catch (error) {
    console.error(error);
    return reply(errorSpeech(error));
  }
  return reply('Não entendi.');
}

// O que answer devolve:
//   null                    encerra ("Até mais!")
//   'texto'                 responde; numa conversa, pergunta se quer mais alguma coisa
//   { ask }                 pergunta e espera a resposta
//   { say, reprompt }       responde e deixa o microfone aberto (receitas)
function toResponse(speech, conversation) {
  if (speech === null) return reply('Até mais!');
  if (speech.ask) return reply(speech.ask, speech.ask);
  if (speech.say) return reply(speech.say, speech.reprompt);
  return conversation ? reply(`${speech} Mais alguma coisa?`, REPROMPT) : reply(speech);
}

async function answer(intent, ctx) {
  const { rpc } = ctx;
  const item = slot(intent, 'item');
  const list = cleanList(slot(intent, 'lista'));

  switch (intent.name) {
    case 'AdicionarItemIntent': {
      const parts = splitItems(item);
      if (!parts.length || !list) return { ask: 'Não peguei. Fala de novo, tipo: adiciona leite no mercado.' };
      const results = [];
      for (const part of parts) results.push(await rpc('alexa_add', { p_list: capitalize(list), p_item: capitalize(part) }));
      const name = results[0].list;
      const added = results.filter(result => result.status === 'added').map(result => result.item.toLowerCase());
      const already = results.filter(result => result.status === 'exists').map(result => result.item.toLowerCase());
      const created = results.some(result => result.new_list) ? `Criei a lista ${name}. ` : '';
      const said = [];
      if (added.length) said.push(`Coloquei ${joinPt(added)} na lista ${name}.`);
      if (already.length) said.push(`${capitalize(joinPt(already))} já ${already.length > 1 ? 'estavam' : 'estava'} na lista ${name}.`);
      return created + said.join(' ');
    }
    case 'LerListaIntent': {
      if (!list) return { ask: 'Qual lista você quer ouvir?' };
      const result = await rpc('alexa_read', { p_list: list });
      if (!result.list) return notFound(list, result.lists);
      if (!result.items.length) return `A lista ${result.list} está vazia.`;
      const count = result.items.length === 1 ? 'um item' : `${result.items.length} itens`;
      return `Na lista ${result.list} tem ${count}: ${joinPt(result.items.map(text => text.toLowerCase()))}.`;
    }
    case 'TirarItemIntent': {
      const parts = splitItems(item);
      if (!parts.length || !list) return { ask: 'Não peguei. Fala de novo, tipo: tira leite do mercado.' };
      const results = [];
      for (const part of parts) results.push(await rpc('alexa_remove', { p_list: list, p_item: part }));
      if (results[0].status === 'no_list') return `Não achei a lista ${list}.`;
      const name = results[0].list;
      const removed = results.filter(result => result.status === 'removed').map(result => result.item.toLowerCase());
      const missing = results.filter(result => result.status === 'missing').map(result => result.item.toLowerCase());
      const said = [];
      if (removed.length) said.push(`Tirei ${joinPt(removed)} da lista ${name}.`);
      if (missing.length) said.push(`Não achei ${joinPt(missing)} na lista ${name}.`);
      return said.join(' ');
    }
    case 'QuaisListasIntent': {
      const lists = await rpc('alexa_lists', {});
      if (!lists.length) return 'Você ainda não tem listas. Diga, por exemplo: adiciona leite no mercado.';
      return `Você tem ${lists.length === 1 ? 'uma lista' : `${lists.length} listas`}: ${joinPt(lists.map(entry => `${entry.name} ${entry.pending ? `com ${entry.pending} ${entry.pending === 1 ? 'item' : 'itens'}` : 'vazia'}`))}.`;
    }
    case 'ReceitaIntent':
    case 'IngredientesIntent':
    case 'PassoIntent':
    case 'DicasIntent':
    case 'QuaisReceitasIntent':
    case 'AMAZON.NextIntent':
    case 'AMAZON.PreviousIntent':
    case 'AMAZON.RepeatIntent':
    case 'AMAZON.YesIntent':
      return recipeAnswer(intent, ctx);
    case 'AMAZON.NoIntent':
      return ctx.attributes.receita && ctx.attributes.receita.offer ? 'Tudo bem.' : null;
    case 'AMAZON.HelpIntent':
      return { ask: HELP };
    case 'AMAZON.FallbackIntent':
      return { ask: `Não entendi. ${HELP}` };
    case 'AMAZON.StopIntent':
    case 'AMAZON.CancelIntent':
    case 'AMAZON.NavigateHomeIntent':
      return null;
    default:
      return { ask: HELP };
  }
}

// ---------- receitas ----------

async function recipeAnswer(intent, ctx) {
  const { cookbook } = ctx;
  if (!cookbook) return 'As receitas ainda não estão ligadas. Configure o Notion na função da skill.';

  if (intent.name === 'QuaisReceitasIntent') {
    const index = await cookbook.index();
    const asked = slot(intent, 'categoria');
    if (asked) {
      const category = findByName(index.categories, asked);
      if (!category) return `Não achei receitas de ${asked}. Suas categorias são: ${joinPt(index.categories.map(entry => speakTitle(entry.title).toLowerCase()))}.`;
      const recipes = index.recipes.filter(recipe => recipe.category === category.title);
      if (!recipes.length) return `Ainda não tem receitas em ${speakTitle(category.title)}.`;
      return `Em ${speakTitle(category.title)} ${recipes.length === 1 ? 'tem uma receita' : `tem ${recipes.length} receitas`}: ${joinPt(recipes.map(recipe => speakTitle(recipe.title)))}.`;
    }
    if (!index.recipes.length) return 'Não achei nenhuma receita no Notion. Confira se a página de receitas foi compartilhada com a integração.';
    const counts = index.categories
      .map(category => ({ name: speakTitle(category.title).toLowerCase(), count: index.recipes.filter(recipe => recipe.category === category.title).length }))
      .filter(entry => entry.count);
    return `Você tem ${index.recipes.length} receitas: ${joinPt(counts.map(entry => `${entry.count} de ${entry.name}`))}. Para ouvir os nomes, diga, por exemplo: quais receitas de ${counts[0].name}.`;
  }

  // Receita pedida pelo nome, ou a que está em andamento.
  const asked = slot(intent, 'receita');
  let state = asked ? null : await loadRecipeState(ctx);
  if (asked) {
    const index = await cookbook.index();
    const found = findByName(index.recipes, asked);
    if (!found) return { ask: `Não achei a receita ${asked}. Fala de novo o nome, ou diga: quais receitas eu tenho.` };
    state = { id: found.id, title: found.title, step: -1 };
  }
  if (!state) return { ask: 'Qual receita? Diga, por exemplo: a receita de tiramisu.' };

  const recipe = await cookbook.recipe(state.id);
  const title = speakTitle(state.title);
  const total = recipe.steps.length;
  const keep = (changes, say, reprompt = STEP_REPROMPT) => {
    ctx.state = { ...state, offer: null, ...changes };
    return { say, reprompt };
  };
  const stepAt = number => {
    const index = Math.max(0, Math.min(number, total - 1));
    const last = index === total - 1 ? ' Esse é o último passo.' : '';
    return keep({ step: index }, `Passo ${index + 1} de ${total}. ${recipe.steps[index]}${last}`);
  };

  switch (intent.name) {
    case 'ReceitaIntent': {
      const parts = [`${title}.`];
      if (recipe.summary) parts.push(`${recipe.summary}.`);
      const count = recipe.ingredients.reduce((sum, group) => sum + group.items.length, 0);
      if (count && total) {
        parts.push(`Tem ${plural(count, 'ingrediente')} e ${plural(total, 'passo')}. Quer ouvir os ingredientes ou começar o passo a passo?`);
        return keep({ step: -1, offer: 'inicio' }, parts.join(' '), 'Diga ingredientes, ou começa.');
      }
      if (total) {
        parts.push(`Tem ${plural(total, 'passo')}. Quer começar?`);
        return keep({ step: -1, offer: 'passos' }, parts.join(' '), 'Quer começar o passo a passo?');
      }
      if (count) return keep({ step: -1, offer: null }, `${parts.join(' ')} ${ingredientsSpeech(recipe)}`, 'Quer mais alguma coisa?');
      return keep({ step: -1 }, `${parts.join(' ')} Não achei ingredientes nem passos nessa página. Confira se ela tem os títulos Ingredientes e Modo de preparo.`, 'Quer mais alguma coisa?');
    }
    case 'IngredientesIntent':
      if (!recipe.ingredients.length) return keep({}, `Não achei os ingredientes de ${title}. A página precisa de um título Ingredientes.`, 'Quer mais alguma coisa?');
      if (!total) return keep({}, ingredientsSpeech(recipe), 'Quer mais alguma coisa?');
      return keep({ offer: 'passos' }, `${ingredientsSpeech(recipe)} Quer começar o passo a passo?`, 'Quer começar o passo a passo?');
    case 'DicasIntent':
      if (!recipe.tips.length) return keep({}, `${title} não tem dicas anotadas.`, 'Quer mais alguma coisa?');
      return keep({}, `Dicas de ${title}: ${recipe.tips.join(' ')}`, 'Quer mais alguma coisa?');
  }

  if (!total) return keep({}, `Não achei o passo a passo de ${title}. A página precisa de um título Modo de preparo ou Passo a passo.`, 'Quer mais alguma coisa?');

  switch (intent.name) {
    case 'PassoIntent': {
      const number = Number(slot(intent, 'numero'));
      if (number && (number < 1 || number > total)) return keep({}, `${title} tem ${total} passos. Qual você quer?`);
      return stepAt(number ? number - 1 : 0);
    }
    case 'AMAZON.YesIntent':
      if (state.offer === 'inicio') return keep({ offer: 'inicio' }, 'Diga ingredientes, ou começa.', 'Diga ingredientes, ou começa.');
      return stepAt(state.step + 1);
    case 'AMAZON.NextIntent': {
      if (state.step >= total - 1) return keep({}, `Esse era o último passo de ${title}. Bom apetite!`, 'Quer mais alguma coisa?');
      const resumed = asked || ctx.attributes.receita ? '' : `Continuando ${title}. `;
      const next = stepAt(state.step + 1);
      return { ...next, say: resumed + next.say };
    }
    case 'AMAZON.PreviousIntent':
      return stepAt(Math.max(0, state.step - 1));
    case 'AMAZON.RepeatIntent':
      if (state.step < 0) return keep({ offer: 'passos' }, `Ainda não começamos ${title}. Quer começar o passo a passo?`, 'Quer começar o passo a passo?');
      return stepAt(state.step);
  }
  return { ask: HELP };
}

function ingredientsSpeech(recipe) {
  // Um ingrediente por frase: muitos têm vírgula no meio ("280 g de mascarpone, bem gelado").
  const groups = recipe.ingredients.map(group => {
    const items = group.items.map(item => endWithDot(capitalize(item))).join(' ');
    return group.name ? `${speakTitle(group.name)}: ${items}` : items;
  });
  return clip(`Ingredientes. ${groups.join(' ')}`);
}

// Onde a receita parou: na conversa atual, ou guardado no banco (para "Alexa, pede para APA o próximo passo" depois).
async function loadRecipeState(ctx) {
  if (ctx.attributes.receita && ctx.attributes.receita.id) return ctx.attributes.receita;
  try {
    const saved = await ctx.rpc('alexa_receita_get', {});
    if (saved && saved.page) return { id: saved.page, title: saved.title, step: saved.step };
  } catch (error) {
    console.error('não consegui ler a receita em andamento', error);
  }
  return null;
}

async function saveRecipeState(rpc, state) {
  try {
    await rpc('alexa_receita_set', { p_page: state.id, p_title: state.title, p_step: state.step });
  } catch (error) {
    console.error('não consegui guardar a receita em andamento', error);
  }
}

// Lê as receitas do Notion. A página raiz tem subpáginas de categorias (Doces, Pratos Completos...)
// e cada categoria tem uma subpágina por receita.
export function notionCookbook(token, rootId, ignore = '', fetcher = fetch) {
  const ignored = new Set(ignore.split(',').map(nameKey).filter(Boolean));
  const cache = new Map();
  const cached = async (key, ttl, load) => {
    const hit = cache.get(key);
    if (hit && Date.now() - hit.at < ttl) return hit.value;
    const value = await load();
    cache.set(key, { at: Date.now(), value });
    return value;
  };

  async function call(path) {
    const res = await fetcher(`https://api.notion.com/v1/${path}`, {
      headers: { authorization: `Bearer ${token}`, 'notion-version': '2022-06-28' },
      signal: AbortSignal.timeout(5000)
    });
    const json = await res.json().catch(() => null);
    if (!res.ok) {
      const error = new Error(`Notion: ${(json && json.message) || `HTTP ${res.status}`}`);
      error.notion = res.status;
      throw error;
    }
    return json;
  }

  async function children(id) {
    const blocks = [];
    let cursor = '';
    do {
      const page = await call(`blocks/${id}/children?page_size=100${cursor ? `&start_cursor=${cursor}` : ''}`);
      blocks.push(...page.results);
      cursor = page.has_more ? page.next_cursor : '';
    } while (cursor);
    return blocks;
  }

  // Busca os filhos dos blocos que têm conteúdo dentro (tabelas, listas com subitens, títulos que abrem e fecham).
  async function withChildren(blocks, depth = 0) {
    await Promise.all(blocks.map(async block => {
      if (!block.has_children || depth > 2 || block.type === 'child_page' || block.type === 'child_database') return;
      block.children = await withChildren(await children(block.id), depth + 1);
    }));
    return blocks;
  }

  // Subpáginas de uma página, inclusive as que estão dentro de colunas.
  async function subpages(id, depth = 0) {
    const found = await Promise.all((await children(id)).map(async block => {
      if (block.type === 'child_page') return block.child_page.title.trim() ? [{ id: block.id, title: block.child_page.title.trim() }] : [];
      if (block.has_children && depth < 2 && ['column_list', 'column', 'toggle', 'callout', 'synced_block'].includes(block.type)) return subpages(block.id, depth + 1);
      return [];
    }));
    return found.flat();
  }

  return {
    index: () => cached('index', 10 * 60_000, async () => {
      const categories = (await subpages(rootId)).filter(page => !ignored.has(nameKey(page.title)));
      const recipes = (await Promise.all(categories.map(async category =>
        (await subpages(category.id)).map(page => ({ ...page, category: category.title }))
      ))).flat();
      return { categories, recipes };
    }),
    recipe: id => cached(`page:${id}`, 5 * 60_000, async () => parseRecipe(await withChildren(await children(id))))
  };
}

// Transforma os blocos de uma página de receita em { summary, ingredients, steps, tips }.
// As receitas não seguem um formato só, então o leitor se guia pelos títulos de seção
// ("Ingredientes", "Modo de preparo" / "Passo a passo", "Dicas"), estejam eles em títulos,
// em parágrafos curtos, em colunas ou no meio de um parágrafo comprido.
// Seções como "Notas e variações", "Conservação" e "Informações nutricionais" ficam de fora.
export function parseRecipe(blocks) {
  const lines = flatten(blocks);
  const recipe = { summary: '', ingredients: [], steps: [], tips: [] };

  // Nível dos títulos de seção: o do primeiro "Ingredientes" ou "Modo de preparo" (1 a 3 = títulos, 4 = parágrafo).
  const opener = lines.find(line => titleLike(line) && ['ingredients', 'steps'].includes(keyword(line.text)));
  const sectionLevel = opener ? opener.level : 4;
  const isBoundary = line =>
    line.kind === 'head' ? line.level <= sectionLevel : sectionLevel === 4 && titleLike(line) && keyword(line.text) !== null;

  let section = 'intro';
  let seenSteps = false;
  let stepSections = 0;
  let sectionTitle = '';
  let group = null;
  let heading = '';
  let unit = null;
  let sectionHasSteps = false;

  const pushStep = text => {
    let prefix = heading ? `${heading}. ` : '';
    if (!sectionHasSteps && stepSections > 1 && sectionTitle) prefix = `Agora, ${sectionTitle}. ${prefix}`;
    const step = speak(prefix + text);
    if (step) recipe.steps.push(step);
    heading = '';
    sectionHasSteps = true;
  };
  const flushUnit = () => {
    if (unit) pushStep(unit.join(' '));
    unit = null;
  };
  const setHeading = text => {
    flushUnit();
    heading = heading ? `${heading}. ${text}` : text;
  };
  const closeSection = () => {
    flushUnit();
    if (heading && section === 'steps') pushStep('');
    heading = '';
  };

  const startSteps = () => {
    section = 'steps';
    seenSteps = true;
    stepSections++;
    sectionHasSteps = false;
  };

  for (let index = 0; index < lines.length; index++) {
    const line = lines[index];
    if (!recipe.summary && !seenSteps && line.kind === 'text') {
      const sentence = line.text.split(/(?<=\.)\s+/).find(part => /^\W*(rende|rendimento|serve \d|porç(ão|ões))\b/i.test(part) || /\brende\b/i.test(part));
      if (sentence) recipe.summary = speak(sentence.replace(/\s*[·|]\s*/g, ', ').replace(/:\s*/g, ' ')).replace(/\.$/, '');
    }
    if (isBoundary(line)) {
      if (section === 'intro' && line.kind === 'head' && line.level === 1 && keyword(line.text) === null) continue; // título repetido no topo
      closeSection();
      const previous = section;
      section = keyword(line.text) || (numbered(line.text) ? 'steps' : guessSection(lines, index, previous, seenSteps, isBoundary));
      sectionTitle = cleanHeading(line.text);
      if (section === 'steps') {
        startSteps();
        if (numbered(line.text)) setHeading(sectionTitle); // "2. Montando o prato" é um passo, não um nome de seção
      }
      sectionHasSteps = false;
      group = keyword(line.text) ? null : section === 'ingredients' ? newGroup(recipe, sectionTitle) : null;
      continue;
    }

    // "1. Batedeira" no meio dos ingredientes: começou o preparo.
    if (section === 'ingredients' && (line.kind === 'head' || line.kind === 'sub') && numbered(line.text)) {
      startSteps();
      sectionTitle = '';
    }

    // "Em um recipiente, misture:" seguido de itens curtos (água, fermento, açúcar) vira uma frase só.
    if (section === 'steps' && /:\s*$/.test(line.text) && (line.kind === 'text' || line.kind === 'item')) {
      const short = [];
      while (lines[index + 1] && lines[index + 1].kind === 'item' && lines[index + 1].text.length <= 40 && !/[.!?]$/.test(lines[index + 1].text)) {
        short.push(lines[++index].text.toLowerCase());
      }
      if (short.length) {
        (unit ||= []).push(`${line.text.trim()} ${joinPt(short)}.`);
        continue;
      }
    }

    if (section === 'ingredients') {
      if (line.kind === 'head' || line.kind === 'sub' || (titleLike(line) && nextIsItem(lines, index))) {
        group = newGroup(recipe, cleanHeading(line.text));
      } else if (line.kind === 'item') {
        (group ||= newGroup(recipe, '')).items.push(speak(line.text));
      }
    } else if (section === 'tips') {
      if (line.kind === 'item' || line.kind === 'text') recipe.tips.push(endWithDot(speak(line.text)));
    } else if (section === 'steps') {
      if (line.kind === 'head' || line.kind === 'sub' || (titleLike(line) && nextIsItem(lines, index))) {
        setHeading(cleanHeading(line.text));
      } else if (line.kind === 'item') {
        flushUnit();
        pushStep(endWithDot(line.text));
      } else if (line.kind === 'text') {
        (unit ||= []).push(endWithDot(line.text));
      }
    }
  }
  closeSection();

  recipe.ingredients = recipe.ingredients.filter(entry => entry.items.length);
  return recipe;
}

function numbered(text) {
  return /^\s*(?:passo|etapa)?\s*\d{1,2}\s*[.):º°–—-]/i.test(text);
}

function newGroup(recipe, name) {
  const group = { name, items: [] };
  recipe.ingredients.push(group);
  return group;
}

function nextIsItem(lines, index) {
  const next = lines[index + 1];
  return Boolean(next && next.kind === 'item');
}

// Seção sem nome conhecido (ex.: "Gastrique", "Nhoque", "Sugestões de cobertura"):
// logo depois dos ingredientes, é mais um grupo de ingredientes; depois do preparo, é mais preparo.
function guessSection(lines, index, previous, seenSteps, isBoundary) {
  if (previous === 'ingredients' && !seenSteps) return 'ingredients';
  for (let i = index + 1; i < lines.length && !isBoundary(lines[i]); i++) {
    if (lines[i].kind === 'item' || lines[i].kind === 'sub' || lines[i].kind === 'head') return seenSteps ? 'steps' : 'skip';
  }
  return 'skip';
}

function keyword(text) {
  const key = nameKey(text);
  if (!key || key.length > 45) return null;
  if (/^dicas?\b/.test(key)) return 'tips';
  if (/\bingredientes?\b/.test(key)) return 'ingredients';
  if (/\b(modo de preparo|preparo|passo a passo|modo de fazer|como fazer|instrucoes|preparacao|montagem|etapas)\b/.test(key)) return 'steps';
  if (/\b(notas?|observac\w*|variac\w*|conserv\w*|armazen\w*|princip\w*|checklist|erros?|versao|fontes?|referencias?|historia|sobre|informac\w*|nutric\w*|tabela|beneficios?|creditos?|rendimento|utensilios|equipamentos?|materiais|sugestoes de uso)\b/.test(key)) return 'skip';
  return null;
}

// Um título, ou um parágrafo curto sem ponto final ("📝 Ingredientes", "Massa final").
function titleLike(line) {
  if (line.kind === 'head') return true;
  return line.kind === 'text' && line.text.length <= 60 && !/[.!?;,]$/.test(line.text.trim()) && !/:\s*\S/.test(line.text);
}

// "Passo 1: Prepare o molho" -> "Prepare o molho"; "2. Carne (etapa mais crucial)" -> "Carne"
function cleanHeading(text) {
  return speak(text
    .replace(/^\s*(?:passo|etapa|parte)?\s*\d+\s*[.)º°:–—-]?\s*/i, '')
    .replace(/\s*\([^)]*\)/g, '')
    .replace(/:\s*$/, ''))
    .replace(/[.,:]$/, '')
    .trim();
}

// Blocos do Notion → linhas simples, cada uma com kind e level:
//   head (título, level 1 a 3), sub (item de lista com subitens), item (item de lista ou linha de tabela), text (parágrafo).
// Parágrafos com várias linhas viram várias linhas; linhas que começam com "•" ou "1." viram itens.
function flatten(blocks, out = []) {
  for (const block of blocks) {
    const data = block[block.type] || {};
    const text = richText(data.rich_text);
    const kids = block.children || [];
    switch (block.type) {
      case 'heading_1': case 'heading_2': case 'heading_3': {
        const level = Number(block.type.slice(-1));
        if (text) out.push({ kind: 'head', level, text: oneLine(text) });
        break;
      }
      case 'bulleted_list_item': case 'numbered_list_item': case 'to_do': {
        const hasSubitems = kids.some(kid => ['bulleted_list_item', 'numbered_list_item', 'to_do'].includes(kid.type));
        if (text) out.push({ kind: hasSubitems ? 'sub' : 'item', level: 4, text: oneLine(text) });
        break;
      }
      case 'paragraph': case 'quote': case 'callout': case 'toggle':
        for (const raw of text.split(/\n+/)) {
          const piece = raw.trim();
          if (!piece) continue;
          const bullet = piece.match(/^(?:[•∙·▪◦‣●○\-–*]|\d{1,2}[.)])\s+(.*)$/);
          out.push(bullet ? { kind: 'item', level: 4, text: bullet[1].trim() } : { kind: 'text', level: 4, text: piece.replace(/^>\s*/, '') });
        }
        break;
      case 'table': {
        const rows = kids.filter(row => row.type === 'table_row');
        for (const row of data.has_column_header ? rows.slice(1) : rows) {
          const cells = row.table_row.cells.map(richText).filter(Boolean);
          if (cells.length) out.push({ kind: 'item', level: 4, text: cells.length >= 2 ? `${cells[0]}: ${cells[1]}` : cells[0] });
        }
        continue;
      }
    }
    if (kids.length) flatten(kids, out);
  }
  return out;
}

function oneLine(text) {
  return text.replace(/\s*\n+\s*/g, ' ').trim();
}

function richText(parts = []) {
  return parts.map(part => part.plain_text || '').join('').replace(/[ \t ]+/g, ' ').trim();
}

// Deixa o texto bom de ouvir: tira emojis, troca unidades e símbolos por palavras.
export function speak(text) {
  return text
    .replace(/[\p{Extended_Pictographic}\u{FE0F}\u{200D}\u{20E3}]/gu, '')
    .replace(/^\s*>\s*/gm, '')
    .replace(/\s*\n+\s*>?\s*/g, '. ')
    .replace(/(\d)\s*½/g, '$1 e meia').replace(/(\d)\s+1\/2\b/g, '$1 e meia').replace(/½/g, 'meia')
    .replace(/(\d)\s*([¼¾⅓⅔])/g, '$1 e $2')
    .replace(/¼/g, 'um quarto').replace(/¾/g, 'três quartos').replace(/⅓/g, 'um terço').replace(/⅔/g, 'dois terços')
    .replace(/\b1\/2\b/g, 'meia').replace(/\b1\/3\b/g, 'um terço').replace(/\b2\/3\b/g, 'dois terços').replace(/\b1\/4\b/g, 'um quarto').replace(/\b3\/4\b/g, 'três quartos')
    .replace(/\bcolher(es)?\s*\((chá|sopa|café|sobremesa)\)/gi, 'colher$1 de $2')
    .replace(/~\s*/g, 'cerca de ')
    .replace(/(\d)\s*[–-]\s*(\d)/g, '$1 a $2')
    .replace(/\s+[–—]\s+(?=\d)/g, ' a ')
    .replace(/\s+>\s+/g, '. ')
    .replace(/\s+=\s+/g, ' é igual a ')
    .replace(/(\d)\s*x\s*(\d)/gi, '$1 por $2')
    .replace(/(\d)\s*°\s*F\b/g, '$1 graus Fahrenheit')
    .replace(/(\d)\s*°\s*C\b/g, '$1 graus').replace(/(\d)\s*°/g, '$1 graus')
    .replace(/(\d)\s*kg\b/gi, '$1 quilos')
    .replace(/(\d)\s*g\b/g, '$1 gramas')
    .replace(/(\d)\s*ml\b/gi, '$1 mililitros')
    .replace(/(\d)\s*l\b/gi, '$1 litros')
    .replace(/(\d)\s*cm\b/g, '$1 centímetros')
    .replace(/(\d)\s*mm\b/g, '$1 milímetros')
    .replace(/(\d)\s*min\b\.?/g, '$1 minutos')
    .replace(/(\d)\s*h\s*(\d+)\b/g, '$1 horas e $2')
    .replace(/(\d)\s*h\b/g, '$1 horas')
    .replace(/(\d)\s*s\b/g, '$1 segundos')
    .replace(/\b1 (gramas|quilos|mililitros|litros|minutos|horas|segundos)\b/g, (_, unit) => `1 ${{ gramas: 'grama', quilos: 'quilo', mililitros: 'mililitro', litros: 'litro', minutos: 'minuto', horas: 'hora', segundos: 'segundo' }[unit]}`)
    .replace(/\s*[→⇒]\s*/g, ', ')
    .replace(/\s+[—–]\s+/g, ', ')
    .replace(/\s*·\s*/g, ', ')
    .replace(/\s*\+\s*/g, ' mais ')
    .replace(/&/g, ' e ')
    .replace(/[*_#`"“”❗❌✅]/g, '')
    .replace(/^[\s,]+/, '')
    .replace(/\s+([,.;:!?])/g, '$1')
    .replace(/([.!?:;])\s*,\s*/g, '$1 ')
    .replace(/([,.;:])\1+/g, '$1')
    .replace(/\.\s*\./g, '.')
    .replace(/\s+/g, ' ')
    .trim();
}

// "Bulgogi Bowl (Carne Coreana)" -> "Bulgogi Bowl"; "Potato Paratha — Pão Indiano" -> "Potato Paratha"
function speakTitle(title) {
  return speak(title.replace(/\s*\([^)]*\)\s*/g, ' ').replace(/\s+[—–]\s+.*$/, '')).replace(/[.,]$/, '').trim() || speak(title);
}

function endWithDot(text) {
  const clean = text.trim().replace(/[;,]$/, '');
  return /[.!?:]$/.test(clean) ? clean : `${clean}.`;
}

// A Alexa fala até 8000 caracteres por resposta.
function clip(text, max = 7000) {
  if (text.length <= max) return text;
  return `${text.slice(0, text.lastIndexOf(' ', max))}... A lista continua no Notion.`;
}

// "Mércado", "mercados" -> "mercado"; tira acentos, artigos e o que está entre parênteses.
const STOPWORDS = new Set(['a', 'o', 'as', 'os', 'de', 'da', 'do', 'das', 'dos', 'e', 'com', 'em', 'na', 'no', 'ao', 'um', 'uma', 'receita', 'receitas', 'para', 'pra']);
function nameKey(text) {
  return (text || '')
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}
function tokens(text) {
  return nameKey((text || '').replace(/\([^)]*\)/g, ' '))
    .split(' ')
    .filter(word => word && !STOPWORDS.has(word))
    .map(word => (word.length > 3 ? word.replace(/s$/, '') : word));
}

// Acha a receita (ou categoria) pelo nome falado, mesmo que a Alexa tenha ouvido um pouco diferente.
export function findByName(entries, spoken) {
  const said = tokens(spoken);
  if (!said.length) return null;
  const close = (a, b) => a === b || (Math.min(a.length, b.length) >= 4 && levenshtein(a, b) <= Math.max(1, Math.floor(b.length / 4)));
  let best = null;
  for (const entry of entries) {
    const words = tokens(entry.title);
    if (!words.length) continue;
    if (words.join(' ') === said.join(' ')) return entry;
    const hits = said.filter(word => words.some(other => close(word, other))).length;
    const covered = words.filter(word => said.some(other => close(other, word))).length;
    const score = (hits / said.length) * 70 + (covered / words.length) * 30;
    if (score >= 50 && (!best || score > best.score || (score === best.score && entry.title.length < best.entry.title.length))) {
      best = { entry, score };
    }
  }
  return best ? best.entry : null;
}

function levenshtein(a, b) {
  const row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let previous = row[0];
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const current = row[j];
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, previous + (a[i - 1] === b[j - 1] ? 0 : 1));
      previous = current;
    }
  }
  return row[b.length];
}

// Aceita o endereço da página ("https://www.notion.so/Carbonero-Chef-240e6c68...") ou só o ID.
function notionId(value) {
  const match = (value || '').replace(/-/g, '').match(/[0-9a-f]{32}/i);
  return match ? match[0].toLowerCase() : '';
}

// ---------- listas ----------

function notFound(list, lists = []) {
  if (!lists.length) return `Não achei a lista ${list}. Você ainda não tem listas.`;
  return `Não achei a lista ${list}. Suas listas são: ${joinPt(lists)}.`;
}

// Usa o nome que a Alexa reconheceu (das listas e receitas ensinadas na abertura, ou dos apelidos do modelo), senão o que ela ouviu.
function slot(intent, name) {
  const found = intent.slots && intent.slots[name];
  if (!found) return '';
  const authorities = (found.resolutions && found.resolutions.resolutionsPerAuthority) || [];
  const matched = authorities.filter(authority => authority.status.code === 'ER_SUCCESS_MATCH');
  const dynamic = matched.find(authority => authority.authority.includes('.dynamic.'));
  if (dynamic) return dynamic.values[0].value.name;
  // Receitas e categorias têm apelidos no modelo de voz ("guioza" -> "Gyoza Caseiro").
  const known = (name === 'receita' || name === 'categoria') && matched[0];
  if (known) return known.values[0].value.name;
  return (found.value || '').trim();
}

// Ensina para a Alexa os nomes das listas e das receitas, para ela reconhecer melhor durante a conversa.
async function teachNames(response, rpc, cookbook) {
  const unique = names => {
    const seen = new Set();
    return names.map(name => (name || '').trim()).filter(name => {
      const key = name.toLowerCase();
      if (!key || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  };
  const [lists, recipes] = await Promise.all([
    rpc('alexa_lists', {}).then(rows => unique(rows.map(entry => entry.name))).catch(error => (console.error(error), [])),
    cookbook ? cookbook.index().then(index => index.recipes).catch(error => (console.error(error), [])) : []
  ]);
  const types = [];
  if (lists.length) {
    types.push({
      name: 'LISTA',
      values: lists.map((name, index) => ({ id: `lista_${index}`, name: { value: name, synonyms: [`lista ${name}`, `lista de ${name}`] } }))
    });
  }
  const recipeNames = unique(recipes.map(recipe => speakTitle(recipe.title))).slice(0, 100);
  if (recipeNames.length) {
    types.push({
      name: 'RECEITA',
      values: recipeNames.map((name, index) => ({ id: `receita_${index}`, name: { value: name } }))
    });
  }
  if (types.length) response.response.directives = [{ type: 'Dialog.UpdateDynamicEntities', updateBehavior: 'REPLACE', types }];
  return response;
}

// "a lista do mercado" -> "mercado"
function cleanList(value) {
  return value
    .toLowerCase()
    .replace(/^(?:(?:a|o|as|os|na|no|nas|nos|da|do|das|dos|em)\s+)?(?:lista|listas)\s+/, '')
    .replace(/^(?:de|do|da|dos|das)\s+/, '')
    .trim();
}

// "leite, pão e ovos" -> ["leite", "pão", "ovos"]
function splitItems(value) {
  return value.split(/\s*,\s*|\s+e\s+/i).map(part => part.trim()).filter(Boolean);
}

function capitalize(text) {
  return text ? text[0].toUpperCase() + text.slice(1) : text;
}

// plural(1, 'passo') -> "um passo"; plural(7, 'passo') -> "7 passos"
function plural(count, word) {
  return count === 1 ? `um ${word}` : `${count} ${word}s`;
}

function joinPt(words) {
  if (words.length <= 1) return words.join('');
  return `${words.slice(0, -1).join(', ')} e ${words[words.length - 1]}`;
}

function errorSpeech(error) {
  if (error.code === '28000') return 'Não consegui abrir suas listas. Confira se o endereço da skill tem o código certo do app.';
  if (error.notion === 401) return 'O Notion recusou o acesso às receitas. Confira o segredo NOTION_TOKEN.';
  if (error.notion === 404) return 'Não achei a página de receitas no Notion. Confira se ela foi compartilhada com a integração.';
  if (error.notion) return 'Não consegui falar com o Notion agora. Tenta de novo daqui a pouco.';
  return 'Não consegui falar com suas listas agora. Tenta de novo daqui a pouco.';
}

function reply(text, reprompt) {
  const response = { outputSpeech: { type: 'PlainText', text }, shouldEndSession: !reprompt };
  if (reprompt) response.reprompt = { outputSpeech: { type: 'PlainText', text: reprompt } };
  return { version: '1.0', response };
}

export function supabaseRpc(baseUrl, key, code) {
  return async (name, args) => {
    const res = await fetch(`${baseUrl}/rest/v1/rpc/${name}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', apikey: key },
      body: JSON.stringify({ p_token: code, ...args }),
      signal: AbortSignal.timeout(6000)
    });
    const json = await res.json().catch(() => null);
    if (!res.ok) {
      const error = new Error((json && json.message) || `HTTP ${res.status}`);
      error.code = json && json.code;
      throw error;
    }
    return json;
  };
}

// Recusa pedidos sem código, de outra skill, sem formato da Alexa ou velhos demais
// (para ninguém reenviar um pedido antigo).
export function rejectReason(event, code, skillId, now = Date.now()) {
  if (!code || code.length < 24) return 'sem código: configure o segredo LISTAS_CODIGO';
  if (!skillId) return 'sem ID da skill: configure o segredo ALEXA_SKILL_ID';
  if (!event || !event.request || !event.request.type || event.version !== '1.0') return 'não é um pedido da Alexa';
  const application = event.context?.System?.application?.applicationId ?? event.session?.application?.applicationId;
  if (application !== skillId) return `pedido de outra skill (${application})`;
  const sent = Date.parse(event.request.timestamp);
  if (!Number.isFinite(sent) || Math.abs(now - sent) > MAX_AGE_MS) return 'pedido velho';
  return null;
}

const cookbook = NOTION_TOKEN && NOTION_RECEITAS ? notionCookbook(NOTION_TOKEN, NOTION_RECEITAS, NOTION_IGNORAR) : null;

// Abrindo o endereço da função no navegador (GET), ela mostra se está configurada
// e se consegue ler o banco e o Notion. Não mostra nem muda as listas.
async function diagnose() {
  const result = {
    funcao: 'no ar',
    segredo_LISTAS_CODIGO: LISTAS_CODIGO.length >= 24 ? 'ok' : 'FALTANDO',
    segredo_ALEXA_SKILL_ID: ALEXA_SKILL_ID.startsWith('amzn1.ask.skill.') ? 'ok' : 'FALTANDO',
    segredo_NOTION_TOKEN: NOTION_TOKEN ? 'ok' : 'FALTANDO (sem ele, a APA não lê receitas)',
    segredo_NOTION_RECEITAS: NOTION_RECEITAS ? 'ok' : 'FALTANDO (endereço da página de receitas no Notion)',
    endereco_do_supabase: SUPABASE_URL ? 'ok' : 'FALTANDO',
    chave_do_supabase: SUPABASE_KEY ? 'ok' : 'FALTANDO'
  };
  if (result.segredo_LISTAS_CODIGO === 'ok') {
    const rpc = supabaseRpc(SUPABASE_URL, SUPABASE_KEY, LISTAS_CODIGO);
    try {
      const lists = await rpc('alexa_lists', {});
      result.leitura_das_listas = `ok (${lists.length} ${lists.length === 1 ? 'lista' : 'listas'})`;
    } catch (error) {
      result.leitura_das_listas = `ERRO: ${error.message}${error.code === '28000' ? ' (o código não bate com o do app)' : ''}`;
    }
    try {
      await rpc('alexa_receita_get', {});
      result.receita_em_andamento = 'ok';
    } catch (error) {
      result.receita_em_andamento = `ERRO: ${error.message} (rode o supabase/schema.sql de novo)`;
    }
  }
  if (cookbook) {
    try {
      const index = await cookbook.index();
      result.leitura_das_receitas = `ok (${index.recipes.length} receitas em ${index.categories.length} categorias)`;
    } catch (error) {
      result.leitura_das_receitas = `ERRO: ${error.message}${error.notion === 404 ? ' (compartilhe a página de receitas com a integração)' : ''}`;
    }
  }
  return result;
}

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8' } });

if (globalThis.Deno?.serve) {
  Deno.serve(async req => {
    if (req.method === 'GET') return json(await diagnose());
    if (req.method !== 'POST') return json({ error: 'use POST' }, 405);
    const event = await req.json().catch(() => null);
    const reason = rejectReason(event, LISTAS_CODIGO, ALEXA_SKILL_ID);
    if (reason) {
      console.error(`pedido recusado: ${reason}`, { timestamp: event?.request?.timestamp, agora: new Date().toISOString() });
      return json({ error: reason }, 400);
    }
    try {
      const answer = await handleAlexa(event, supabaseRpc(SUPABASE_URL, SUPABASE_KEY, LISTAS_CODIGO), cookbook);
      console.log(`ok: ${event.request.type}${event.request.intent ? ` ${event.request.intent.name}` : ''}`);
      return json(answer);
    } catch (error) {
      console.error('erro inesperado', error);
      return json({ version: '1.0', response: { outputSpeech: { type: 'PlainText', text: 'Deu um erro na skill. Tenta de novo.' }, shouldEndSession: true } });
    }
  });
}
