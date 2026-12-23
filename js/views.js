import { h, autosize } from './dom.js';
import { PALETTE, colorHex, readableTextOn } from './palette.js';
import { isCheckable } from './lists.js';
import { ICONS, iconSvg, guessIcon } from './icons.js';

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
  const tiles = lists.map(list => {
    const pending = model.pending(list.id);
    const name = list.name || UNTITLED;
    const note = pending.slice(0, PREVIEW_COUNT).map(item => item.text).join(' · ');
    return paint(h('button', { class: 'tile', onclick: () => open(list.id) },
      h('span', { class: 'tile-top' },
        badge(list, 20),
        pending.length ? h('span', { class: 'count' }, String(pending.length)) : null),
      h('span', { class: `tile-name${list.name ? '' : ' untitled'}` }, name),
      h('span', { class: 'tile-note' }, note || 'vazia')), list.color);
  });

  root.replaceChildren(h('div', { class: 'page-inner' },
    lists.length ? null : h('p', { class: 'empty' }, 'nenhuma lista ainda.', h('br'), 'crie uma aqui ou peça para a alexa.'),
    h('div', { class: 'tiles' }, tiles, h('button', { class: 'tile new', onclick: create }, '+ nova lista'))));
}

function badge(list, size) {
  const icon = list.icon ?? guessIcon(list.name);
  const el = h('span', { class: 'badge' });
  if (icon) el.innerHTML = iconSvg(icon, size);
  else el.textContent = list.name.trim()[0]?.toUpperCase() ?? '';
  return el;
}

export class ListPage {
  #root;
  #model;
  #onRemoved;
  #id = null;
  #els = null;
  #picking = false;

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
    this.#picking = false;
    const title = h('textarea', {
      class: 'title', rows: 1, placeholder: 'nome da lista', spellcheck: false,
      oninput: () => autosize(title),
      onkeydown: event => {
        if (event.key !== 'Enter') return;
        event.preventDefault();
        this.#startDraft();
      },
      onchange: () => this.#model.updateList(id, { name: title.value.trim() })
    });
    const look = h('div', { class: 'look' });
    const kindInSettings = h('div');
    const kindSlot = h('div', { class: 'kind-slot' });
    const settings = h('div', { class: 'settings', hidden: true },
      look,
      kindInSettings,
      h('button', { class: 'danger', onclick: () => this.#confirmRemove() }, 'apagar lista'));
    const toggle = h('button', {
      class: 'icon-btn more', 'aria-label': 'Ícone, cor e opções', title: 'ícone, cor e opções',
      onclick: () => {
        settings.hidden = !settings.hidden;
        toggle.classList.toggle('on', !settings.hidden);
        this.#picking = false;
        this.#renderLook();
      }
    }, '⋯');
    const badgeSlot = h('span', { class: 'badge-slot' });
    const head = h('div', { class: 'list-head' }, badgeSlot, title, toggle);
    const pending = h('ul', { class: 'items' });
    const draftSlot = h('div', { class: 'draft-slot' });
    const doneHead = h('div', { class: 'done-head' });
    const done = h('ul', { class: 'items done' });

    this.#els = { badgeSlot, title, look, kindInSettings, kindSlot, pending, draftSlot, doneHead, done };
    this.#root.replaceChildren(h('div', { class: 'page-inner list-page' },
      head,
      settings,
      kindSlot,
      pending,
      draftSlot,
      h('section', { class: 'done-section' }, doneHead, done)));
    this.#stopDraft();
    this.update();
    if (focusTitle) title.focus();
    else if (!this.#model.pending(id).length) this.#startDraft();
  }

  unmount() {
    this.#id = null;
    this.#els = null;
  }

  update() {
    if (!this.#els) return;
    const list = this.#model.get(this.#id);
    if (!list) return;
    const { badgeSlot, title, kindInSettings, kindSlot, pending, doneHead, done } = this.#els;

    if (document.activeElement !== title) {
      title.value = list.name;
      requestAnimationFrame(() => autosize(title));
    }
    badgeSlot.replaceChildren(paint(badge(list, 18), list.color));
    this.#root.firstChild.style.setProperty('--tint', colorHex(list.color) ?? 'var(--solid)');
    this.#renderLook();

    const checkable = isCheckable(list);
    const items = this.#model.pending(list.id);
    const finished = this.#model.done(list.id);
    this.#root.firstChild.classList.toggle('simple', !checkable);
    this.#renderKind(kindInSettings, list, true);
    this.#renderKind(kindSlot, list, !items.length && !finished.length);

    if (document.activeElement?.matches?.('.item-text')) return;

    pending.replaceChildren(...items.map(item => this.#row(item, checkable)));

    doneHead.replaceChildren(...(finished.length ? [
      h('h3', {}, `feitos · ${finished.length}`),
      h('button', { class: 'quiet', onclick: () => this.#model.removeItems(finished.map(item => item.id)) }, 'limpar')
    ] : []));
    done.replaceChildren(...finished.map(item => this.#row(item)));
  }

  // Só redesenha quando muda: tocar aqui com o nome em edição salva o nome antes do clique,
  // e trocar o botão nesse meio tempo faria o clique se perder.
  #renderKind(slot, list, visible) {
    const state = visible ? String(isCheckable(list)) : '';
    if (slot.dataset.state === state) return;
    slot.dataset.state = state;
    slot.replaceChildren(...(visible ? [this.#kindPicker(list)] : []));
  }

  #kindPicker(list) {
    const checkable = isCheckable(list);
    const option = (value, label) => h('button', {
      class: value === checkable ? 'on' : '', 'aria-pressed': String(value === checkable),
      onclick: () => { if (value !== checkable) this.#model.updateList(list.id, { checkable: value }); }
    }, label);
    return h('div', { class: 'kind', role: 'group', 'aria-label': 'Tipo de lista' }, option(true, 'riscável'), option(false, 'simples'));
  }

  #startDraft() {
    const input = h('input', {
      class: 'draft-input', placeholder: 'novo item', enterkeyhint: 'next', autocomplete: 'off', 'aria-label': 'Novo item',
      onkeydown: event => {
        if (event.key === 'Escape') {
          input.value = '';
          input.blur();
        }
        if (event.key !== 'Enter') return;
        event.preventDefault();
        if (!input.value.trim()) {
          input.blur();
          return;
        }
        const text = input.value;
        input.value = '';
        this.#model.addItems(this.#id, text);
      },
      onblur: () => {
        const text = input.value.trim();
        input.value = '';
        if (text) this.#model.addItems(this.#id, text);
        this.#stopDraft();
      }
    });
    this.#els.draftSlot.replaceChildren(h('div', { class: 'item draft' }, h('span', { class: 'check' }), input));
    input.focus();
  }

  #stopDraft() {
    if (!this.#els) return;
    this.#els.draftSlot.replaceChildren(h('button', {
      class: 'add-item', 'aria-label': 'Adicionar item', title: 'adicionar item',
      onclick: () => this.#startDraft()
    }, h('span', { class: 'plus' }, '+')));
  }

  #renderLook() {
    const list = this.#model.get(this.#id);
    const { look } = this.#els;
    const icon = list.icon ?? guessIcon(list.name);
    const slot = h('button', {
      class: `icon-slot${icon ? '' : ' unset'}`, 'aria-label': 'Escolher ícone', title: 'ícone',
      onclick: () => { this.#picking = !this.#picking; this.#renderLook(); }
    });
    slot.innerHTML = iconSvg(icon ?? 'smile', icon ? 24 : 18);
    paint(slot, list.color);
    const swatches = h('div', { class: 'swatches' },
      h('button', { class: `swatch none${list.color ? '' : ' on'}`, title: 'sem cor', 'aria-label': 'Sem cor', onclick: () => this.#model.updateList(list.id, { color: null }) }),
      ...PALETTE.map(color => {
        const swatch = h('button', { class: `swatch${color.id === list.color ? ' on' : ''}`, title: color.name, 'aria-label': color.name, onclick: () => this.#model.updateList(list.id, { color: color.id }) });
        swatch.style.setProperty('--swatch', color.hex);
        return swatch;
      }));
    const row = h('div', { class: 'look-row' }, slot, swatches);
    if (!this.#picking) {
      look.replaceChildren(row);
      return;
    }
    const keep = look.querySelector('.picker');
    if (keep) {
      look.replaceChildren(row, keep);
      return;
    }
    look.replaceChildren(row, this.#iconPicker(list));
  }

  #iconPicker(list) {
    const grid = h('div', { class: 'icon-grid' });
    const choose = icon => {
      this.#picking = false;
      this.#model.updateList(list.id, { icon });
    };
    const fill = query => {
      const term = query.trim().toLowerCase();
      const current = this.#model.get(list.id)?.icon;
      grid.replaceChildren(...ICONS.filter(icon => !term || icon.label.includes(term) || icon.id.includes(term)).map(icon => {
        const button = h('button', { title: icon.label, 'aria-label': icon.label, class: icon.id === current ? 'on' : '', onclick: () => choose(icon.id) });
        button.innerHTML = iconSvg(icon.id, 18);
        return button;
      }));
    };
    const search = h('input', { type: 'search', placeholder: 'buscar ícone…', oninput: event => fill(event.target.value) });
    fill('');
    return h('div', { class: 'picker' },
      h('div', { class: 'picker-head' }, search, list.icon ? h('button', { class: 'quiet', onclick: () => choose(null) }, 'automático') : null),
      grid);
  }

  // Itens já feitos mantêm o círculo mesmo na lista simples, para dar para trazer de volta.
  #row(item, checkable = true) {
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
      checkable
        ? h('button', { class: 'check', 'aria-label': item.done ? 'Desmarcar' : 'Marcar como feito', onclick: () => this.#model.toggle(item.id) })
        : h('span', { class: 'bullet' }),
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

  #supabaseUrl;

  constructor(el, store, toast, supabaseUrl) {
    this.#el = el;
    this.#store = store;
    this.#toast = toast;
    this.#supabaseUrl = supabaseUrl;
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
      'Alexa, pede para nota adicionar leite no mercado',
      'Alexa, pede para nota adicionar leite e pão e ovos no mercado',
      'Alexa, pede para nota colocar show do sábado em eventos',
      'Alexa, pergunta para nota o que tem no mercado',
      'Alexa, pede para nota tirar leite do mercado',
      'Alexa, abre nota'
    ];
    this.#el.replaceChildren(
      h('div', { class: 'card-head' },
        h('span', { class: 'card-label' }, 'alexa'),
        h('button', { class: 'icon-btn', 'aria-label': 'Fechar', onclick: () => this.close() }, '×')),
      h('div', { class: 'card-body' },
        h('h2', { class: 'card-title' }, 'fale com suas listas'),
        h('p', { class: 'lead' }, 'Para vários itens, diga “e” entre cada um. Se a lista não existir, a Alexa cria. O app atualiza sozinho.'),
        h('ul', { class: 'examples' }, examples.map(example => h('li', {}, `“${example}”`))),
        h('section', { class: 'section' },
          h('h3', {}, 'ligar a skill'),
          ...this.#tokenBlock())));
  }

  #tokenBlock() {
    if (this.#store.mode !== 'cloud') {
      return [h('p', { class: 'muted-note' }, 'No modo local os dados ficam só neste navegador, então a Alexa não alcança. Configure o Supabase (veja o README).')];
    }
    if (this.#token === undefined) return [h('p', { class: 'muted-note' }, 'carregando…')];
    const generate = async () => {
      if (this.#token && !confirm('Gerar um código novo desliga o atual. A skill só volta a funcionar depois que você trocar o segredo LISTAS_CODIGO no Supabase. Continuar?')) return;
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
        h('p', { class: 'muted-note' }, 'A skill precisa de um código secreto para achar as suas listas.'),
        h('button', { class: 'btn primary', onclick: generate }, 'gerar código')
      ];
    }
    const endpoint = `${this.#supabaseUrl}/functions/v1/alexa`;
    const field = (label, value, note) => [
      h('p', { class: 'field-label' }, label),
      h('div', { class: 'token' }, h('code', {}, value), h('button', {
        class: 'quiet',
        onclick: async () => {
          await navigator.clipboard.writeText(value);
          this.#toast('copiado');
        }
      }, 'copiar')),
      note ? h('p', { class: 'muted-note' }, note) : null
    ];
    return [
      ...field('1. código secreto', this.#token, 'No Supabase: Edge Functions → Secrets → LISTAS_CODIGO. Quem tiver esse código consegue mexer nas suas listas: não compartilhe.'),
      ...field('2. endereço da skill', endpoint, 'No console da Alexa: Build → Endpoint → HTTPS.'),
      h('button', { class: 'quiet', onclick: generate }, 'gerar outro código')
    ];
  }
}
