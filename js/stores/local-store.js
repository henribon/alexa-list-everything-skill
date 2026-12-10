const PREFIX = 'listas:';

export class LocalStore {
  get mode() {
    return 'local';
  }

  async select(table) {
    return this.#read(table).sort((a, b) => a.position - b.position);
  }

  async insert(table, record) {
    this.#write(table, [...this.#read(table), { ...record }]);
  }

  async update(table, id, patch) {
    this.#write(table, this.#read(table).map(record => (record.id === id ? { ...record, ...patch } : record)));
  }

  async remove(table, ids) {
    const removed = new Set(ids);
    let records = this.#read(table).filter(record => !removed.has(record.id));
    this.#write(table, records);
    if (table === 'lists') {
      records = this.#read('list_items').filter(item => !removed.has(item.listId));
      this.#write('list_items', records);
    }
  }

  async alexaToken() {
    return null;
  }

  #read(table) {
    try {
      return JSON.parse(localStorage.getItem(PREFIX + table)) ?? [];
    } catch {
      return [];
    }
  }

  #write(table, records) {
    localStorage.setItem(PREFIX + table, JSON.stringify(records));
  }
}
