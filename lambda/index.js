const https = require('https');
const config = require('./config');

const TIMEOUT_MS = 6000;
const REPROMPT = 'Quer fazer mais alguma coisa? Por exemplo: o que tem no mercado?';
const HELP = 'Você pode dizer: adiciona leite no mercado, o que tem no mercado, tira leite do mercado, ou quais listas eu tenho. O que vai ser?';

exports.handler = async event => {
  const request = event.request;
  const conversation = event.session && event.session.new === false;
  try {
    if (request.type === 'LaunchRequest') {
      const response = reply('Oi! O que vamos anotar? Por exemplo: adiciona leite no mercado.', HELP);
      return withListNames(response);
    }
    if (request.type === 'SessionEndedRequest') return { version: '1.0', response: {} };
    if (request.type === 'IntentRequest') {
      const speech = await answer(request.intent);
      if (speech === null) return reply('Até mais!');
      if (speech.ask) return reply(speech.ask, speech.ask);
      return conversation ? reply(`${speech} Mais alguma coisa?`, REPROMPT) : reply(speech);
    }
  } catch (error) {
    console.error(error);
    return reply(errorSpeech(error));
  }
  return reply('Não entendi.');
};

async function answer(intent) {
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
async function withListNames(response) {
  try {
    const lists = await rpc('alexa_lists', {});
    if (!lists.length) return response;
    response.response.directives = [{
      type: 'Dialog.UpdateDynamicEntities',
      updateBehavior: 'REPLACE',
      types: [{
        name: 'LISTA',
        values: lists.map((entry, index) => ({
          id: `lista_${index}`,
          name: { value: entry.name, synonyms: [`lista ${entry.name}`, `lista de ${entry.name}`] }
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
  if (error.code === '28000') return 'Não consegui abrir suas listas. Confira se o código do app está certo na skill.';
  if (config.token.startsWith('COLE-AQUI')) return 'Falta colar o código do app na skill. Abra o app, toque no microfone e siga as instruções.';
  return 'Não consegui falar com suas listas agora. Tenta de novo daqui a pouco.';
}

function reply(text, reprompt) {
  const response = { outputSpeech: { type: 'PlainText', text }, shouldEndSession: !reprompt };
  if (reprompt) response.reprompt = { outputSpeech: { type: 'PlainText', text: reprompt } };
  return { version: '1.0', response };
}

function rpc(name, args) {
  const url = new URL(`/rest/v1/rpc/${name}`, config.supabaseUrl);
  const body = JSON.stringify({ p_token: config.token, ...args });
  return new Promise((resolve, reject) => {
    const req = https.request(url, {
      method: 'POST',
      timeout: TIMEOUT_MS,
      headers: {
        'content-type': 'application/json',
        'content-length': Buffer.byteLength(body),
        apikey: config.supabaseKey
      }
    }, res => {
      let data = '';
      res.setEncoding('utf8');
      res.on('data', chunk => { data += chunk; });
      res.on('end', () => {
        let json = null;
        try { json = data ? JSON.parse(data) : null; } catch { /* resposta sem JSON */ }
        if (res.statusCode >= 400) {
          const error = new Error((json && json.message) || `HTTP ${res.statusCode}`);
          error.code = json && json.code;
          reject(error);
        } else {
          resolve(json);
        }
      });
    });
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', reject);
    req.end(body);
  });
}

exports._test = { cleanList, splitItems, joinPt };
