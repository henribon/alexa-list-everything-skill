import { config } from './config.js';
import { Lists } from './lists.js';
import { LocalStore } from './stores/local-store.js';
import { renderHome, ListPage, AlexaPanel } from './views.js';

const $ = id => document.getElementById(id);
const TOAST_DURATION = 2600;
const REFRESH_EVERY = 15000;
const LIST_ROUTE = /^#\/lista\/([\w-]+)$/;

const toast = (() => {
  let timer = 0;
  return message => {
    const el = $('toast');
    el.textContent = message;
    el.classList.add('show');
    clearTimeout(timer);
    timer = setTimeout(() => el.classList.remove('show'), TOAST_DURATION);
  };
})();

async function connect() {
  if (!config.supabaseUrl) return { store: new LocalStore(), signOut: null };
  const [{ Auth }, { SupabaseStore }] = await Promise.all([import('./auth.js'), import('./stores/supabase-store.js')]);
  const auth = new Auth(config);
  const user = (await auth.currentUser()) ?? (await askForLogin(auth));
  return { store: new SupabaseStore(auth.client, user.id), signOut: () => auth.signOut() };
}

function askForLogin(auth) {
  const screen = $('login');
  const form = $('loginForm');
  const error = $('loginError');
  const submit = form.querySelector('button');
  screen.hidden = false;
  form.elements.email.focus();
  return new Promise(resolve => {
    form.addEventListener('submit', async event => {
      event.preventDefault();
      error.textContent = '';
      submit.disabled = true;
      try {
        const user = await auth.signIn(form.elements.email.value, form.elements.code.value);
        screen.hidden = true;
        resolve(user);
      } catch {
        error.textContent = 'email ou código inválido';
        form.elements.code.select();
      } finally {
        submit.disabled = false;
      }
    });
  });
}

async function start() {
  const { store, signOut } = await connect();
  const model = new Lists(store, toast);
  const page = $('page');
  const alexa = new AlexaPanel($('alexa'), store, toast, config.supabaseUrl);
  const listPage = new ListPage(page, model, { onRemoved: () => goTo(null) });
  $('app').hidden = false;

  const routeId = () => location.hash.match(LIST_ROUTE)?.[1] ?? null;

  const pruneEmpty = () => {
    const id = listPage.id;
    const list = id && model.get(id);
    if (list && !list.name && !model.pending(id).length && !model.done(id).length) model.removeList(id);
  };

  const goTo = (id, options) => {
    pruneEmpty();
    history.pushState(null, '', id ? `#/lista/${id}` : location.pathname + location.search);
    route(options);
  };

  const create = () => goTo(model.addList().id, { focusTitle: true });

  const route = (options = {}) => {
    const id = routeId();
    const list = id && model.get(id);
    $('back').hidden = !list;
    $('home').disabled = !list;
    if (list) {
      if (listPage.id !== id || options.focusTitle) listPage.mount(id, options);
      else listPage.update();
      return;
    }
    listPage.unmount();
    renderHome(page, model, { open: goTo, create });
  };

  model.onChange(() => route());

  $('home').addEventListener('click', () => goTo(null));
  $('back').addEventListener('click', () => goTo(null));
  $('addList').addEventListener('click', create);
  $('alexaButton').addEventListener('click', () => (alexa.isOpen ? alexa.close() : alexa.open()));
  window.addEventListener('popstate', () => {
    pruneEmpty();
    route();
  });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && alexa.isOpen) alexa.close();
  });

  if (store.mode === 'local') $('modeBadge').hidden = false;
  if (signOut) {
    $('logout').hidden = false;
    $('logout').addEventListener('click', async () => {
      await signOut();
      location.reload();
    });
  }

  const refresh = () => model.load().catch(error => {
    console.error(error);
    toast('não deu para atualizar');
  });
  await refresh();
  route();

  setInterval(() => {
    if (document.visibilityState === 'visible') refresh();
  }, REFRESH_EVERY);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') refresh();
  });
  window.addEventListener('focus', refresh);
}

start().catch(error => {
  console.error(error);
  toast('algo deu errado ao abrir');
});
