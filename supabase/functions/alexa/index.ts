// Skill "Minhas Listas" da Alexa, rodando como Edge Function do Supabase.
//
// Endereço para colar no console da Alexa (Build → Endpoint → HTTPS):
//   https://SEU-PROJETO.supabase.co/functions/v1/alexa/CODIGO-DO-APP
// O código no fim do endereço é o "código da skill" gerado no app. Só quem tem esse
// endereço consegue mexer nas listas, então ele não deve ir para o GitHub.
//
// No Supabase, desligue "Verify JWT" desta função: a Alexa não manda login do Supabase.

const SUPABASE_URL = globalThis.Deno?.env.get('SUPABASE_URL');
const SUPABASE_KEY = globalThis.Deno?.env.get('SUPABASE_ANON_KEY');
const MAX_AGE_MS = 150_000;
const REPROMPT = 'Quer fazer mais alguma coisa? Por exemplo: o que tem no mercado?';
const HELP = 'Você pode dizer: adiciona leite no mercado, o que tem no mercado, tira leite do mercado, ou quais listas eu tenho. O que vai ser?';

export async function handleAlexa(event, rpc) {
  const request = event.request;
  const conversation = event.session && event.session.new === false;
  try {
    if (request.type === 'LaunchRequest') {
      const response = reply('Oi! O que vamos anotar? Por exemplo: adiciona leite no mercado.', HELP);
      return withListNames(response, rpc);
    }
    if (request.type === 'SessionEndedRequest') return { version: '1.0', response: {} };
    if (request.type === 'IntentRequest') {
      const speech = await answer(request.intent, rpc);
      if (speech === null) return reply('Até mais!');
      if (speech.ask) return reply(speech.ask, speech.ask);
      return conversation ? reply(`${speech} Mais alguma coisa?`, REPROMPT) : reply(speech);
    }
  } catch (error) {
    console.error(error);
    return reply(errorSpeech(error));
  }
  return reply('Não entendi.');
}

async function answer(intent, rpc) {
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

function notFound(list, lists = []) {
  if (!lists.length) return `Não achei a lista ${list}. Você ainda não tem listas.`;
  return `Não achei a lista ${list}. Suas listas são: ${joinPt(lists)}.`;
}

// Usa o nome da lista que a Alexa reconheceu (das listas ensinadas na abertura), senão o que ela ouviu.
function slot(intent, name) {
  const found = intent.slots && intent.slots[name];
  if (!found) return '';
  const authorities = (found.resolutions && found.resolutions.resolutionsPerAuthority) || [];
  const dynamic = authorities.find(authority => authority.authority.includes('.dynamic.') && authority.status.code === 'ER_SUCCESS_MATCH');
  if (dynamic) return dynamic.values[0].value.name;
  return (found.value || '').trim();
}

// Ensina para a Alexa os nomes das listas, para ela reconhecer melhor durante a conversa.
async function withListNames(response, rpc) {
  try {
    const seen = new Set();
    const lists = (await rpc('alexa_lists', {})).filter(entry => {
      const key = entry.name.trim().toLowerCase();
      if (!key || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
    if (!lists.length) return response;
    response.response.directives = [{
      type: 'Dialog.UpdateDynamicEntities',
      updateBehavior: 'REPLACE',
      types: [{
        name: 'LISTA',
        values: lists.map((entry, index) => ({
          id: `lista_${index}`,
          name: { value: entry.name.trim(), synonyms: [`lista ${entry.name.trim()}`, `lista de ${entry.name.trim()}`] }
        }))
      }]
    }];
  } catch (error) {
    console.error(error);
  }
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

function joinPt(words) {
  if (words.length <= 1) return words.join('');
  return `${words.slice(0, -1).join(', ')} e ${words[words.length - 1]}`;
}

function errorSpeech(error) {
  if (error.code === '28000') return 'Não consegui abrir suas listas. Confira se o endereço da skill tem o código certo do app.';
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

// Recusa pedidos sem código, que não parecem da Alexa ou velhos demais (reenvio de um pedido antigo).
export function rejectReason(event, code, now = Date.now()) {
  if (!code || code.length < 24) return 'sem código';
  if (!event || !event.request || !event.request.type || event.version !== '1.0') return 'não é um pedido da Alexa';
  const sent = Date.parse(event.request.timestamp);
  if (!Number.isFinite(sent) || Math.abs(now - sent) > MAX_AGE_MS) return 'pedido velho';
  return null;
}

// Abrindo o endereço da skill no navegador (GET), a função simula a abertura da skill
// e mostra cada etapa. Só lê as listas; não muda nada.
async function diagnose(code) {
  const result = {
    funcao: 'no ar',
    endereco_do_supabase: SUPABASE_URL ? 'ok' : 'FALTANDO',
    chave_do_supabase: SUPABASE_KEY ? 'ok' : 'FALTANDO'
  };
  const rpc = supabaseRpc(SUPABASE_URL, SUPABASE_KEY, code);
  try {
    result.listas = (await rpc('alexa_lists', {})).map(entry => entry.name);
  } catch (error) {
    result.listas = `ERRO: ${error.message}${error.code ? ` (${error.code})` : ''}`;
  }
  const now = new Date().toISOString();
  const launch = { version: '1.0', session: { new: true }, request: { type: 'LaunchRequest', timestamp: now } };
  result.pedido_seria_aceito = rejectReason(launch, code) ?? 'sim';
  try {
    result.resposta_para_a_alexa = await handleAlexa(launch, rpc);
  } catch (error) {
    result.resposta_para_a_alexa = `ERRO: ${error.message}`;
  }
  return result;
}

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8' } });

if (globalThis.Deno?.serve) {
  Deno.serve(async req => {
    const code = new URL(req.url).pathname.split('/').filter(Boolean).pop() ?? '';
    if (req.method === 'GET' && code.length >= 24) return json(await diagnose(code));
    if (req.method !== 'POST') return json({ error: 'use POST' }, 405);
    const event = await req.json().catch(() => null);
    const reason = rejectReason(event, code);
    if (reason) {
      console.error(`pedido recusado: ${reason}`, { timestamp: event?.request?.timestamp, agora: new Date().toISOString(), tamanhoDoCodigo: code.length });
      return json({ error: reason }, 400);
    }
    if (!SUPABASE_URL || !SUPABASE_KEY) console.error('faltam SUPABASE_URL ou SUPABASE_ANON_KEY no ambiente da função');
    try {
      const answer = await handleAlexa(event, supabaseRpc(SUPABASE_URL, SUPABASE_KEY, code));
      console.log(`ok: ${event.request.type}`);
      return json(answer);
    } catch (error) {
      console.error('erro inesperado', error);
      return json({ version: '1.0', response: { outputSpeech: { type: 'PlainText', text: 'Deu um erro na skill. Tenta de novo.' }, shouldEndSession: true } });
    }
  });
}
