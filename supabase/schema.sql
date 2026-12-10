-- APA: tabelas, regras de acesso e as funções que a skill da Alexa chama.
-- Pode rodar mais de uma vez no SQL Editor do Supabase.

create table if not exists public.lists (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null default '',
  color text,
  position double precision not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists public.list_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  list_id uuid not null references public.lists (id) on delete cascade,
  text text not null default '',
  done boolean not null default false,
  position double precision not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.lists add column if not exists icon text;

create index if not exists lists_user_idx on public.lists (user_id);
create index if not exists list_items_list_idx on public.list_items (list_id);

-- código que a skill usa para falar com as suas listas (um por pessoa)
create table if not exists public.alexa_tokens (
  user_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  token text not null unique check (length(token) >= 24),
  created_at timestamptz not null default now()
);

alter table public.lists enable row level security;
alter table public.list_items enable row level security;
alter table public.alexa_tokens enable row level security;

drop policy if exists "lists_owner" on public.lists;
create policy "lists_owner" on public.lists
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

drop policy if exists "list_items_owner" on public.list_items;
create policy "list_items_owner" on public.list_items
  for all to authenticated
  using (user_id = auth.uid())
  with check (
    user_id = auth.uid()
    and exists (select 1 from public.lists where lists.id = list_id and lists.user_id = auth.uid())
  );

drop policy if exists "alexa_tokens_owner" on public.alexa_tokens;
create policy "alexa_tokens_owner" on public.alexa_tokens
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

-- "Mercado", "mercados" e "mércado" viram a mesma chave
create or replace function public.list_key(value text) returns text
language sql immutable set search_path = public as $$
  select rtrim(
    regexp_replace(
      translate(lower(trim(coalesce(value, ''))), 'áàâãäéèêëíìîïóòôõöúùûüçñ', 'aaaaaeeeeiiiiooooouuuucn'),
      '\s+', ' ', 'g'),
    's')
$$;

create or replace function public.alexa_user(p_token text) returns uuid
language plpgsql stable security definer set search_path = public as $$
declare
  uid uuid;
begin
  select user_id into uid from alexa_tokens where token = p_token;
  if uid is null then
    raise exception 'código da alexa inválido' using errcode = '28000';
  end if;
  return uid;
end $$;

revoke all on function public.alexa_user(text) from public, anon, authenticated;

create extension if not exists fuzzystrmatch with schema extensions;

-- Acha a lista pelo nome falado, mesmo que a Alexa tenha ouvido um pouco diferente:
-- 1. nome igual ("mercados" = "Mercado");
-- 2. um nome dentro do outro ("lista do mercado da semana" acha "Mercado");
-- 3. nome parecido ("mercada" acha "Mercado").
create or replace function public.alexa_find_list(p_user uuid, p_name text) returns public.lists
language plpgsql stable security definer set search_path = public, extensions as $$
declare
  spoken text := list_key(p_name);
  found_list lists;
begin
  if spoken = '' then
    return null;
  end if;

  select * into found_list from lists
  where user_id = p_user and list_key(name) = spoken
  order by position limit 1;
  if found then return found_list; end if;

  select * into found_list from lists
  where user_id = p_user and list_key(name) <> ''
    and (position(' ' || list_key(name) || ' ' in ' ' || spoken || ' ') > 0
      or position(' ' || spoken || ' ' in ' ' || list_key(name) || ' ') > 0)
  order by length(name) desc, position limit 1;
  if found then return found_list; end if;

  select * into found_list from lists
  where user_id = p_user and list_key(name) <> ''
    and levenshtein(list_key(name), spoken) <= greatest(1, length(spoken) / 4)
  order by levenshtein(list_key(name), spoken), position limit 1;
  return found_list;
end $$;

revoke all on function public.alexa_find_list(uuid, text) from public, anon, authenticated;

create or replace function public.alexa_add(p_token text, p_list text, p_item text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := alexa_user(p_token);
  list_row lists;
  item_row list_items;
  new_list boolean := false;
  next_position double precision;
begin
  if list_key(p_item) = '' or list_key(p_list) = '' then
    raise exception 'faltou o item ou a lista' using errcode = '22023';
  end if;

  list_row := alexa_find_list(uid, p_list);

  if list_row.id is null then
    insert into lists (user_id, name, color, position)
    values (
      uid,
      trim(p_list),
      (array['greenery', 'serenity', 'peach-fuzz', 'very-peri', 'mimosa', 'living-coral', 'turquoise', 'radiant-orchid'])
        [(select count(*) from lists where user_id = uid) % 8 + 1],
      coalesce((select max(position) + 1 from lists where user_id = uid), 0))
    returning * into list_row;
    new_list := true;
  end if;

  select coalesce(max(position) + 1, 0) into next_position from list_items where list_id = list_row.id;

  select * into item_row from list_items
  where list_id = list_row.id and list_key(text) = list_key(p_item)
  order by done limit 1;

  if found and not item_row.done then
    return jsonb_build_object('list', list_row.name, 'item', item_row.text, 'status', 'exists', 'new_list', new_list);
  end if;

  if found then
    update list_items set done = false, position = next_position, updated_at = now() where id = item_row.id;
    return jsonb_build_object('list', list_row.name, 'item', item_row.text, 'status', 'added', 'new_list', new_list);
  else
    insert into list_items (user_id, list_id, text, position)
    values (uid, list_row.id, trim(p_item), next_position);
  end if;

  return jsonb_build_object('list', list_row.name, 'item', trim(p_item), 'status', 'added', 'new_list', new_list);
end $$;

create or replace function public.alexa_read(p_token text, p_list text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  uid uuid := alexa_user(p_token);
  list_row lists;
begin
  list_row := alexa_find_list(uid, p_list);

  if list_row.id is null then
    return jsonb_build_object(
      'list', null,
      'lists', (select coalesce(jsonb_agg(name order by position), '[]'::jsonb) from lists where user_id = uid));
  end if;

  return jsonb_build_object(
    'list', list_row.name,
    'items', (select coalesce(jsonb_agg(text order by position), '[]'::jsonb)
              from list_items where list_id = list_row.id and not done));
end $$;

create or replace function public.alexa_remove(p_token text, p_list text, p_item text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := alexa_user(p_token);
  list_row lists;
  item_row list_items;
begin
  list_row := alexa_find_list(uid, p_list);

  if list_row.id is null then
    return jsonb_build_object('list', null, 'item', p_item, 'status', 'no_list');
  end if;

  select * into item_row from list_items
  where list_id = list_row.id and not done and list_key(text) = list_key(p_item)
  limit 1;

  if not found then
    return jsonb_build_object('list', list_row.name, 'item', p_item, 'status', 'missing');
  end if;

  update list_items set done = true, updated_at = now() where id = item_row.id;
  return jsonb_build_object('list', list_row.name, 'item', item_row.text, 'status', 'removed');
end $$;

create or replace function public.alexa_lists(p_token text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  uid uuid := alexa_user(p_token);
begin
  return (
    select coalesce(jsonb_agg(jsonb_build_object(
      'name', l.name,
      'pending', (select count(*) from list_items i where i.list_id = l.id and not i.done)
    ) order by l.position), '[]'::jsonb)
    from lists l where l.user_id = uid);
end $$;

revoke all on function public.alexa_add(text, text, text) from public;
revoke all on function public.alexa_read(text, text) from public;
revoke all on function public.alexa_remove(text, text, text) from public;
revoke all on function public.alexa_lists(text) from public;
grant execute on function public.alexa_add(text, text, text) to anon, authenticated;
grant execute on function public.alexa_read(text, text) to anon, authenticated;
grant execute on function public.alexa_remove(text, text, text) to anon, authenticated;
grant execute on function public.alexa_lists(text) to anon, authenticated;

-- receita em andamento: em que receita e em que passo você está, para a Alexa continuar
-- mesmo depois que a conversa fecha ("Alexa, pede para APA o próximo passo").
create table if not exists public.alexa_receita (
  user_id uuid primary key references auth.users (id) on delete cascade,
  page_id text not null,
  title text not null default '',
  step integer not null default -1,
  updated_at timestamptz not null default now()
);

-- só as funções abaixo mexem nesta tabela
alter table public.alexa_receita enable row level security;

create or replace function public.alexa_receita_get(p_token text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  uid uuid := alexa_user(p_token);
begin
  return (
    select jsonb_build_object('page', page_id, 'title', title, 'step', step, 'updated_at', updated_at)
    from alexa_receita where user_id = uid);
end $$;

create or replace function public.alexa_receita_set(p_token text, p_page text, p_title text, p_step integer) returns void
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := alexa_user(p_token);
begin
  insert into alexa_receita (user_id, page_id, title, step, updated_at)
  values (uid, p_page, coalesce(p_title, ''), coalesce(p_step, -1), now())
  on conflict (user_id) do update
    set page_id = excluded.page_id, title = excluded.title, step = excluded.step, updated_at = now();
end $$;

revoke all on function public.alexa_receita_get(text) from public;
revoke all on function public.alexa_receita_set(text, text, text, integer) from public;
grant execute on function public.alexa_receita_get(text) to anon, authenticated;
grant execute on function public.alexa_receita_set(text, text, text, integer) to anon, authenticated;
