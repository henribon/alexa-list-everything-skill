const toColumn = field => field.replace(/[A-Z]/g, letter => `_${letter.toLowerCase()}`);
const toField = column => column.replace(/_([a-z])/g, (_, letter) => letter.toUpperCase());

const toRow = record => Object.fromEntries(Object.entries(record).map(([field, value]) => [toColumn(field), value]));
const toRecord = row => Object.fromEntries(Object.entries(row).filter(([column]) => column !== 'user_id').map(([column, value]) => [toField(column), value]));

export class SupabaseStore {
  #client;
  #userId;

  constructor(client, userId) {
    this.#client = client;
    this.#userId = userId;
  }

  get mode() {
    return 'cloud';
  }

  async select(table) {
    const { data, error } = await this.#client.from(table).select('*').order('position');
    if (error) throw error;
    return data.map(toRecord);
  }

  async insert(table, record) {
    const { error } = await this.#client.from(table).insert(toRow(record));
    if (error) throw error;
  }

  async update(table, id, patch) {
    const { error } = await this.#client.from(table).update(toRow(patch)).eq('id', id);
    if (error) throw error;
  }

  async remove(table, ids) {
    const { error } = await this.#client.from(table).delete().in('id', ids);
    if (error) throw error;
  }

  async alexaToken() {
    const { data, error } = await this.#client.from('alexa_tokens').select('token').maybeSingle();
    if (error) throw error;
    return data?.token ?? null;
  }

  async newAlexaToken() {
    const token = randomToken();
    const { error } = await this.#client.from('alexa_tokens').upsert({ user_id: this.#userId, token }, { onConflict: 'user_id' });
    if (error) throw error;
    return token;
  }
}

function randomToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
}
