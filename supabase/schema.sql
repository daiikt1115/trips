-- ============================================================
--  旅行 App 的資料庫。整份貼到 Supabase → SQL Editor → Run。
--  可以重複執行，不會刪掉已經有的資料。
--
--  權限做法：三個資料表都不開放直接讀寫，只能透過下面的函式。
--   ・旅程主人（登入）：只看得到自己建立的旅程
--   ・拿到旅程連結的人（不用登入）：只能讀寫那一趟
--   ・拿到唯讀連結的人：只能看那一份分享內容
-- ============================================================

create table if not exists public.trips (
  id         uuid primary key default gen_random_uuid(),
  owner      uuid not null references auth.users(id) on delete cascade,
  code       text not null unique default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
  archived   boolean not null default false,
  created_at timestamptz not null default now()
);

-- member 空白＝全團共用（行程、地點…），有值＝那位同行者自己的（花費、購物、出發前確認）
create table if not exists public.trip_docs (
  trip_id    uuid not null references public.trips(id) on delete cascade,
  member     text not null default '',
  key        text not null,
  ver        bigint not null default 1,
  value      jsonb not null,
  updated_at timestamptz not null default now(),
  primary key (trip_id, member, key)
);

create table if not exists public.trip_shares (
  id         text primary key default replace(gen_random_uuid()::text, '-', ''),
  trip_id    uuid not null references public.trips(id) on delete cascade,
  value      jsonb not null,
  updated_at timestamptz not null default now()
);

create index if not exists trips_owner_idx on public.trips(owner);
create index if not exists trip_shares_trip_idx on public.trip_shares(trip_id);

alter table public.trips       enable row level security;
alter table public.trip_docs   enable row level security;
alter table public.trip_shares enable row level security;
revoke all on public.trips, public.trip_docs, public.trip_shares from public, anon, authenticated;

-- ---------- 旅程連結（不用登入，靠旅程代碼）----------

-- 同步：送出改過的資料，拿回別人改過的資料
--   p_push  [{key, ver, value}]：ver 是這支手機上次拿到的版本；跟雲端不同就不寫入，由 App 合併後再送
--   p_known {key: ver}：這支手機目前的版本
create or replace function public.trip_sync(p_code text, p_member text default '', p_push jsonb default '[]', p_known jsonb default '{}')
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  t_id uuid; d jsonb; k text; m text; cur bigint; saved jsonb := '{}'; docs jsonb;
begin
  select id into t_id from public.trips where code = p_code for update;
  if t_id is null then raise exception 'BAD_CODE'; end if;
  if coalesce(p_member, '') !~ '^[a-z0-9]{0,24}$' then raise exception 'BAD_MEMBER'; end if;
  if jsonb_typeof(p_push) <> 'array' or jsonb_array_length(p_push) > 20 then raise exception 'BAD_DATA'; end if;

  for d in select * from jsonb_array_elements(p_push) loop
    k := d->>'key';
    if k in ('config', 'plan', 'places', 'transport', 'extras', 'glists', 'journeys', 'stays') then m := '';
    elsif k in ('expenses', 'shop', 'checks') and coalesce(p_member, '') <> '' then m := p_member;
    else raise exception 'BAD_KEY'; end if;
    if d->'value' is null or jsonb_typeof(d->'value') not in ('object', 'array') then raise exception 'BAD_DATA'; end if;
    if octet_length((d->'value')::text) > 1000000 then raise exception 'TOO_BIG'; end if;

    select ver into cur from public.trip_docs where trip_id = t_id and member = m and key = k;
    if cur is null then
      if (select count(*) from public.trip_docs where trip_id = t_id) >= 200 then raise exception 'TOO_MANY'; end if;
      insert into public.trip_docs(trip_id, member, key, value) values (t_id, m, k, d->'value');
      saved := saved || jsonb_build_object(k, 1);
    elsif cur = (d->>'ver')::bigint then
      update public.trip_docs set value = d->'value', ver = cur + 1, updated_at = now()
        where trip_id = t_id and member = m and key = k;
      saved := saved || jsonb_build_object(k, cur + 1);
    end if;
  end loop;

  select coalesce(jsonb_agg(jsonb_build_object('key', x.key, 'ver', x.ver, 'value', x.value)), '[]') into docs
    from public.trip_docs x
    where x.trip_id = t_id and (x.member = '' or x.member = p_member)
      and not saved ? x.key
      and x.ver <> coalesce((p_known->>x.key)::bigint, 0);
  return jsonb_build_object('id', t_id, 'saved', saved, 'docs', docs);
end $$;

-- 給雲端函式確認旅程代碼有效
create or replace function public.trip_ok(p_code text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.trips where code = p_code);
$$;

-- 唯讀分享：p_id 有值就更新同一個連結，否則產生新的
create or replace function public.trip_share(p_code text, p_id text, p_value jsonb)
returns text language plpgsql security definer set search_path = '' as $$
declare t_id uuid; s_id text;
begin
  select id into t_id from public.trips where code = p_code for update;
  if t_id is null then raise exception 'BAD_CODE'; end if;
  if p_value is null or octet_length(p_value::text) > 2000000 then raise exception 'TOO_BIG'; end if;
  update public.trip_shares set value = p_value, updated_at = now() where id = p_id and trip_id = t_id returning id into s_id;
  if s_id is null then
    if (select count(*) from public.trip_shares where trip_id = t_id) >= 50 then raise exception 'TOO_MANY'; end if;
    insert into public.trip_shares(trip_id, value) values (t_id, p_value) returning id into s_id;
  end if;
  return s_id;
end $$;

create or replace function public.trip_unshare(p_code text, p_id text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  delete from public.trip_shares s using public.trips t where s.id = p_id and s.trip_id = t.id and t.code = p_code;
end $$;

create or replace function public.share_get(p_id text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select value from public.trip_shares where id = p_id;
$$;

-- ---------- 旅程主人（要登入）----------

create or replace function public.my_trips()
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'code', t.code, 'archived', t.archived,
      'name', d.value->>'appName', 'start', d.value->>'start', 'end', d.value->>'end') order by d.value->>'start'), '[]')
    from public.trips t
    left join public.trip_docs d on d.trip_id = t.id and d.member = '' and d.key = 'config'
    where t.owner = auth.uid();
$$;

-- p_docs {key: value}，一定要有 config
create or replace function public.trip_create(p_docs jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare t public.trips; e record;
begin
  if auth.uid() is null then raise exception 'NEED_LOGIN'; end if;
  if jsonb_typeof(p_docs->'config') is distinct from 'object' then raise exception 'BAD_DATA'; end if;
  insert into public.trips(owner) values (auth.uid()) returning * into t;
  for e in select * from jsonb_each(p_docs) loop
    if e.key not in ('config', 'plan', 'places', 'transport', 'extras', 'glists', 'journeys', 'stays') then raise exception 'BAD_KEY'; end if;
    insert into public.trip_docs(trip_id, key, value) values (t.id, e.key, e.value);
  end loop;
  return jsonb_build_object('id', t.id, 'code', t.code);
end $$;

create or replace function public.trip_archive(p_id uuid, p_archived boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.trips set archived = p_archived where id = p_id and owner = auth.uid();
  if not found then raise exception 'NOT_YOURS'; end if;
end $$;

-- 更換旅程連結：舊連結立刻失效
create or replace function public.trip_rotate(p_id uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare c text;
begin
  update public.trips set code = replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '')
    where id = p_id and owner = auth.uid() returning code into c;
  if c is null then raise exception 'NOT_YOURS'; end if;
  return c;
end $$;

create or replace function public.trip_delete(p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  delete from public.trips where id = p_id and owner = auth.uid();
  if not found then raise exception 'NOT_YOURS'; end if;
end $$;

-- ---------- 誰可以呼叫哪個函式 ----------
revoke all on function public.trip_sync(text, text, jsonb, jsonb), public.trip_ok(text), public.trip_share(text, text, jsonb),
  public.trip_unshare(text, text), public.share_get(text), public.my_trips(), public.trip_create(jsonb),
  public.trip_archive(uuid, boolean), public.trip_rotate(uuid), public.trip_delete(uuid) from public, anon, authenticated;
grant execute on function public.trip_sync(text, text, jsonb, jsonb), public.trip_ok(text), public.trip_share(text, text, jsonb),
  public.trip_unshare(text, text), public.share_get(text) to anon, authenticated;
grant execute on function public.my_trips(), public.trip_create(jsonb), public.trip_archive(uuid, boolean),
  public.trip_rotate(uuid), public.trip_delete(uuid) to authenticated;

notify pgrst, 'reload schema';
