const LISTS = 'lists';
const ITEMS = 'list_items';
export const STARTER_COLORS = ['greenery', 'serenity', 'peach-fuzz', 'very-peri', 'mimosa', 'living-coral', 'turquoise', 'radiant-orchid'];

export const keyOf = text =>
  text.trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').replace(/s+$/, '');

// Lista sem o campo (criada antes dele existir) é riscável.
export const isCheckable = list => list.checkable !== false;

const now = () => new Date().toISOString();
const nextPosition = records => records.reduce((max, record) => Math.max(max, record.position + 1), 0);

export class Lists {
  #store;
  #toast;
  #lists = [];
  #items = [];
  #snapshot = '';
  #listeners = new Set();

  constructor(store, toast) {
    this.#store = store;
    this.#toast = toast;
  }

  get mode() {
    return this.#store.mode;
  }

  get store() {
    return this.#store;
  }

  get all() {
    return this.#lists;
  }

  onChange(listener) {
    this.#listeners.add(listener);
  }

  async load() {
    const [lists, items] = await Promise.all([this.#store.select(LISTS), this.#store.select(ITEMS)]);
    const snapshot = JSON.stringify([lists, items]);
    if (snapshot === this.#snapshot) return;
    this.#snapshot = snapshot;
    this.#lists = lists;
    this.#items = items;
    this.#emit();
  }

  get(id) {
    return this.#lists.find(list => list.id === id) ?? null;
  }

  pending(listId) {
    return this.#items.filter(item => item.listId === listId && !item.done).sort((a, b) => a.position - b.position);
  }

  done(listId) {
    return this.#items.filter(item => item.listId === listId && item.done).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  addList(name = '') {
    const list = { id: crypto.randomUUID(), name: name.trim(), color: this.#nextColor(), icon: null, position: nextPosition(this.#lists) };
    this.#lists = [...this.#lists, list];
    this.#emit();
    this.#save(() => this.#store.insert(LISTS, list));
    return list;
  }

  #nextColor() {
    const used = new Set(this.#lists.map(list => list.color));
    return STARTER_COLORS.find(color => !used.has(color)) ?? STARTER_COLORS[this.#lists.length % STARTER_COLORS.length];
  }

  updateList(id, patch) {
    this.#lists = this.#lists.map(list => (list.id === id ? { ...list, ...patch } : list));
    this.#emit();
    this.#save(() => this.#store.update(LISTS, id, patch));
  }

  removeList(id) {
    this.#lists = this.#lists.filter(list => list.id !== id);
    this.#items = this.#items.filter(item => item.listId !== id);
    this.#emit();
    this.#save(() => this.#store.remove(LISTS, [id]));
  }

  addItems(listId, text) {
    const texts = text.split(/[,;\n]/).map(part => part.trim()).filter(Boolean).map(part => part[0].toUpperCase() + part.slice(1));
    texts.forEach(part => this.#addItem(listId, part));
  }

  #addItem(listId, text) {
    const key = keyOf(text);
    const existing = this.#items.find(item => item.listId === listId && keyOf(item.text) === key);
    if (existing && !existing.done) {
      this.#toast(`${existing.text} já está na lista`);
      return;
    }
    const position = nextPosition(this.#items.filter(item => item.listId === listId));
    if (existing) {
      this.updateItem(existing.id, { done: false, position });
      return;
    }
    const item = { id: crypto.randomUUID(), listId, text, done: false, position, updatedAt: now() };
    this.#items = [...this.#items, item];
    this.#emit();
    this.#save(() => this.#store.insert(ITEMS, item));
  }

  updateItem(id, patch) {
    const change = { ...patch, updatedAt: now() };
    this.#items = this.#items.map(item => (item.id === id ? { ...item, ...change } : item));
    this.#emit();
    this.#save(() => this.#store.update(ITEMS, id, change));
  }

  toggle(id) {
    const item = this.#items.find(entry => entry.id === id);
    if (!item) return;
    const patch = { done: !item.done };
    if (item.done) patch.position = nextPosition(this.#items.filter(entry => entry.listId === item.listId));
    this.updateItem(id, patch);
  }

  removeItems(ids) {
    if (!ids.length) return;
    const removed = new Set(ids);
    this.#items = this.#items.filter(item => !removed.has(item.id));
    this.#emit();
    this.#save(() => this.#store.remove(ITEMS, ids));
  }

  #emit() {
    this.#snapshot = '';
    this.#listeners.forEach(listener => listener());
  }

  async #save(write) {
    try {
      await write();
    } catch (error) {
      console.error(error);
      this.#toast('não deu para salvar, tentando de novo…');
      await this.load().catch(() => {});
    }
  }
}
