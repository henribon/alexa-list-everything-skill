import { h, autosize } from './dom.js';
import { PALETTE, colorHex, readableTextOn } from './palette.js';

const UNTITLED = 'sem nome';
const PREVIEW_COUNT = 4;

function paint(el, colorId) {
  const hex = colorHex(colorId);
  el.classList.toggle('filled', Boolean(hex));
  if (hex) {
    el.style.setProperty('--fill', hex);
    el.style.setProperty('--ink', readableTextOn(hex));
  } else {
    el.style.removeProperty('--fill');
    el.style.removeProperty('--ink');
  }
  return el;
}

export function renderHome(root, model, { open, create }) {
  const lists = model.all;
  const rows = lists.map(list => {
    const pending = model.pending(list.id);
    const name = list.name || UNTITLED;
    const note = pending.slice(0, PREVIEW_COUNT).map(item => item.text).join(' · ');
    return h('button', { class: 'row', onclick: () => open(list.id) },
      paint(h('span', { class: 'mark' }, name.trim()[0]?.toUpperCase() ?? ''), list.color),
      h('span', { class: 'row-body' },
        h('span', { class: `row-title${list.name ? '' : ' untitled'}` }, name),
        h('span', { class: 'row-note' }, note || 'vazia')),
      pending.length ? h('span', { class: 'count' }, String(pending.length)) : null,
      h('span', { class: 'chevron', 'aria-hidden': 'true' }, '›'));
  });

  root.replaceChildren(h('div', { class: 'page-inner' },
    lists.length
      ? h('div', { class: 'rows' }, rows)
      : h('p', { class: 'empty' }, 'nenhuma lista ainda.', h('br'), 'crie uma em + lista ou peça para a alexa.'),
    h('button', { class: 'row new', onclick: create }, '+ nova lista')));
}

export class ListPage {
  #root;
  #model;
  #onRemoved;
  #id = null;
  #els = null;

  constructor(root, model, { onRemoved }) {
    this.#root = root;
    this.#model = model;
    this.#onRemoved = onRemoved;
  }

  get id() {
    return this.#id;
  }

  mount(id, { focusTitle = false } = {}) {
    this.#id = id;
    const title = h('textarea', {
      class: 'title', rows: 1, placeholder: 'nome da lista', spellcheck: false,
      oninput: () => autosize(title),
      onkeydown: event => { if (event.key === 'Enter') { event.preventDefault(); adder.focus(); } },
      onchange: () => this.#model.updateList(id, { name: title.value.trim() })
    });
    const adder = h('input', { class: 'adder-input', placeholder: 'adicionar item', enterkeyhint: 'done', autocomplete: 'off' });
    const form = h('form', {
      class: 'adder',
      onsubmit: event => {
        event.preventDefault();
        if (!adder.value.trim()) return;
        this.#model.addItems(id, adder.value);
        adder.value = '';
        adder.focus();
      }
    }, adder, h('button', { class: 'adder-go', type: 'submit', 'aria-label': 'Adicionar' }, '+'));
    const swatches = h('div', { class: 'swatches' });
    const settings = h('div', { class: 'settings', hidden: true },
      swatches,
      h('button', { class: 'danger', onclick: () => this.#confirmRemove() }, 'apagar lista'));
    const toggle = h('button', {
      class: 'icon-btn more', 'aria-label': 'Cor e opções', title: 'cor e opções',
      onclick: () => { settings.hidden = !settings.hidden; toggle.classList.toggle('on', !settings.hidden); }
    }, '⋯');
    const dot = h('span', { class: 'dot' });
    const pending = h('ul', { class: 'items' });
    const doneHead = h('div', { class: 'done-head' });
    const done = h('ul', { class: 'items done' });

    this.#els = { title, adder, swatches, dot, pending, doneHead, done };
    this.#root.replaceChildren(h('div', { class: 'page-inner list-page' },
      h('div', { class: 'list-head' }, dot, title, toggle),
      settings,
      form,
      pending,
      h('section', { class: 'done-section' }, doneHead, done)));
    this.update();
    if (focusTitle) title.focus();
  }

  unmount() {
    this.#id = null;
    this.#els = null;
  }

  update() {
    if (!this.#els) return;
    const list = this.#model.get(this.#id);
    if (!list) return;
    const { title, swatches, dot, pending, doneHead, done } = this.#els;

    if (document.activeElement !== title) {
      title.value = list.name;
      requestAnimationFrame(() => autosize(title));
    }
    paint(dot, list.color);
    this.#root.firstChild.style.setProperty('--tint', colorHex(list.color) ?? 'var(--solid)');
    swatches.replaceChildren(
      h('button', { class: `swatch none${list.color ? '' : ' on'}`, title: 'sem cor', onclick: () => this.#model.updateList(list.id, { color: null }) }),
      ...PALETTE.map(color => {
        const swatch = h('button', { class: `swatch${color.id === list.color ? ' on' : ''}`, title: color.name, onclick: () => this.#model.updateList(list.id, { color: color.id }) });
        swatch.style.setProperty('--swatch', color.hex);
        return swatch;
      }));

    if (document.activeElement?.matches?.('.item-text')) return;

    const open = this.#model.pending(list.id);
    pending.replaceChildren(...open.map(item => this.#row(item)));
    if (!open.length) pending.append(h('li', { class: 'items-empty' }, 'nada por aqui'));

    const finished = this.#model.done(list.id);
    doneHead.replaceChildren(...(finished.length ? [
      h('h3', {}, `feitos · ${finished.length}`),
      h('button', { class: 'quiet', onclick: () => this.#model.removeItems(finished.map(item => item.id)) }, 'limpar')
    ] : []));
    done.replaceChildren(...finished.map(item => this.#row(item)));
  }

  #row(item) {
    const text = h('input', {
      class: 'item-text', value: item.text, 'aria-label': 'Item',
      onkeydown: event => { if (event.key === 'Enter') text.blur(); if (event.key === 'Escape') { text.value = item.text; text.blur(); } },
      onblur: () => {
        const value = text.value.trim();
        if (!value) this.#model.removeItems([item.id]);
        else if (value !== item.text) this.#model.updateItem(item.id, { text: value });
        else this.update();
      }
    });
    return h('li', { class: `item${item.done ? ' is-done' : ''}` },
      h('button', { class: 'check', 'aria-label': item.done ? 'Desmarcar' : 'Marcar como feito', onclick: () => this.#model.toggle(item.id) }),
      text,
      h('button', { class: 'remove', 'aria-label': 'Apagar item', onclick: () => this.#model.removeItems([item.id]) }, '×'));
  }

  #confirmRemove() {
    const list = this.#model.get(this.#id);
    const count = this.#model.pending(list.id).length + this.#model.done(list.id).length;
    const name = list.name || UNTITLED;
    if (count && !confirm(`Apagar a lista "${name}" e seus ${count} itens?`)) return;
    this.#model.removeList(list.id);
    this.#onRemoved();
  }
}

export class AlexaPanel {
  #el;
  #store;
  #toast;
  #token = undefined;

  constructor(el, store, toast) {
    this.#el = el;
    this.#store = store;
    this.#toast = toast;
  }

  get isOpen() {
    return this.#el.classList.contains('open');
  }

  async open() {
    this.#el.classList.add('open');
    this.#render();
    if (this.#token === undefined && this.#store.mode === 'cloud') {
      try {
        this.#token = await this.#store.alexaToken();
      } catch (error) {
        console.error(error);
        this.#token = null;
        this.#toast('não deu para carregar o código');
      }
      this.#render();
    }
  }

  close() {
    this.#el.classList.remove('open');
  }

  #render() {
    const examples = [
      'Alexa, pede para minhas listas adicionar leite no mercado',
      'Alexa, pede para minhas listas colocar show do sábado em eventos',
      'Alexa, pergunta para minhas listas o que tem no mercado',
      'Alexa, pede para minhas listas tirar leite do mercado',
      'Alexa, abre minhas listas'
    ];
    this.#el.replaceChildren(
      h('div', { class: 'card-head' },
        h('span', { class: 'card-label' }, 'alexa'),
        h('button', { class: 'icon-btn', 'aria-label': 'Fechar', onclick: () => this.close() }, '×')),
      h('div', { class: 'card-body' },
        h('h2', { class: 'card-title' }, 'fale com suas listas'),
        h('p', { class: 'lead' }, 'Se a lista não existir, a Alexa cria. O app atualiza sozinho.'),
        h('ul', { class: 'examples' }, examples.map(example => h('li', {}, `“${example}”`))),
        h('section', { class: 'section' },
          h('h3', {}, 'código da skill'),
          ...this.#tokenBlock())));
  }

  #tokenBlock() {
    if (this.#store.mode !== 'cloud') {
      return [h('p', { class: 'muted-note' }, 'No modo local os dados ficam só neste navegador, então a Alexa não alcança. Configure o Supabase (veja o README).')];
    }
    if (this.#token === undefined) return [h('p', { class: 'muted-note' }, 'carregando…')];
    const generate = async () => {
      if (this.#token && !confirm('Gerar um código novo desliga o atual. A skill só volta a funcionar depois que você colar o novo. Continuar?')) return;
      try {
        this.#token = await this.#store.newAlexaToken();
        this.#render();
      } catch (error) {
        console.error(error);
        this.#toast('não deu para gerar o código');
      }
    };
    if (!this.#token) {
      return [
        h('p', { class: 'muted-note' }, 'A skill precisa de um código para achar as suas listas.'),
        h('button', { class: 'btn primary', onclick: generate }, 'gerar código')
      ];
    }
    const copy = async () => {
      await navigator.clipboard.writeText(this.#token);
      this.#toast('código copiado');
    };
    return [
      h('div', { class: 'token' }, h('code', {}, this.#token), h('button', { class: 'quiet', onclick: copy }, 'copiar')),
      h('p', { class: 'muted-note' }, 'Cole em lambda/config.js, no campo token, na aba Code da skill. Quem tiver esse código consegue mexer nas suas listas.'),
      h('button', { class: 'quiet', onclick: generate }, 'gerar outro código')
    ];
  }
}
