-- Tempo moves into HealthOS (PLAN 245; owner, 2 Dec: "WE SHOULDVE PULL ALL INFO FROM IT AND MOVE IT TO HEALTHOS TO BECOME
-- ONE APP NOT 2"). Tempo's tables, as they are in Tempo's own database (same names, columns, checks, indexes, row level
-- security), so the day plan, habits and their history live here. The app copies his rows over once (lib/tempo-client
-- moveTempo) and marks it in tempo_move. Run once in the HealthOS project's SQL editor; safe to run again.

-- Guard: this belongs in HealthOS (it has `entries`), not in Tempo's database.
do $$ begin
  if to_regclass('public.entries') is null then
    raise exception 'This looks like the Tempo database, not HealthOS. Switch the project (top left) to healthos and run again.';
  end if;
end $$;

-- This database can hold an early copy of some of Tempo's tables (items, recurrences, settings with older columns; seen
-- 2 Dec). Until this file has run once (tempo_move is its last table), anything by Tempo's names — tables, their types,
-- apply_reflow — is moved aside, untouched, to the schema pre_tempo, so the current ones can be made.
do $$
declare t text;
begin
  if to_regclass('public.tempo_move') is null then
    create schema if not exists pre_tempo;
    foreach t in array array['must_ticks','musts','log_events','reminders','intervals','recurrence_exceptions','items','recurrences','day_hours','goals','categories','settings'] loop
      if to_regclass('public.' || t) is not null then execute format('alter table public.%I set schema pre_tempo', t); end if;
    end loop;
    foreach t in array array['interval_kind','item_kind','item_state','recur_pattern'] loop
      if exists (select 1 from pg_type y join pg_namespace n on n.oid = y.typnamespace where n.nspname = 'public' and y.typname = t) then
        execute format('alter type public.%I set schema pre_tempo', t);
      end if;
    end loop;
    drop function if exists public.apply_reflow(jsonb, jsonb, uuid[]);
  end if;
end $$;

do $$
declare
  have text[] := array(select y.typname::text from pg_type y join pg_namespace n on n.oid = y.typnamespace where n.nspname = 'public');
begin
  if not 'interval_kind' = any(have) then create type public.interval_kind as enum ('work', 'break'); end if;
  if not 'item_kind' = any(have) then create type public.item_kind as enum ('task', 'buffer', 'break'); end if;
  if not 'item_state' = any(have) then create type public.item_state as enum ('planned', 'running', 'done', 'skipped'); end if;
  if not 'recur_pattern' = any(have) then create type public.recur_pattern as enum ('daily', 'weekdays', 'weekly'); end if;
end $$;

create or replace function public.touch_updated_at() returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end $$;

create table if not exists public.categories (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  key text not null, label text not null, color text not null,
  sort integer not null default 0, built_in boolean not null default false,
  created_at timestamptz not null default now(),
  unique (user_id, key)
);
create index if not exists categories_user on public.categories (user_id);

create table if not exists public.goals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  category_key text not null, target_min integer not null,
  created_at timestamptz not null default now(),
  unique (user_id, category_key)
);
create index if not exists goals_user on public.goals (user_id);

create table if not exists public.day_hours (
  user_id uuid not null references auth.users(id) on delete cascade,
  day date not null, day_start_min integer, plan_end_min integer,
  updated_at timestamptz not null default now(),
  primary key (user_id, day)
);

create table if not exists public.settings (
  user_id uuid primary key references auth.users(id) on delete cascade,
  day_start_min integer not null default 420, plan_end_min integer not null default 1320,
  buffer_min integer not null default 60, pom_work_min integer not null default 25, pom_break_min integer not null default 5,
  updated_at timestamptz not null default now(),
  break_budget_min integer not null default 60, notify jsonb not null default '{}'::jsonb, rules text
);

create table if not exists public.recurrences (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null, category text not null default 'work', at_min integer, dur_min integer not null,
  pattern public.recur_pattern not null default 'daily', weekdays smallint[] not null default '{}',
  locked boolean not null default false, priority smallint not null default 2, active boolean not null default true,
  created_at timestamptz not null default now(), until_day date, from_day date, notes text, steps jsonb,
  per_week smallint check (per_week >= 1 and per_week <= 6),
  after_id uuid references public.recurrences(id) on delete set null
);

create table if not exists public.recurrence_exceptions (
  recurrence_id uuid not null references public.recurrences(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  day date not null, created_at timestamptz not null default now(),
  primary key (recurrence_id, day)
);
create index if not exists recurrence_exceptions_user on public.recurrence_exceptions (user_id);

create table if not exists public.items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  day date, title text not null, category text not null default 'work',
  kind public.item_kind not null default 'task', locked boolean not null default false,
  plan_start_min integer, plan_dur_min integer not null default 30, start_min integer, dur_min integer not null default 30,
  actual_start timestamptz, actual_end timestamptz, state public.item_state not null default 'planned',
  estimate_min integer, priority smallint not null default 2 check (priority >= 1 and priority <= 3),
  due_date date, recurrence_id uuid references public.recurrences(id) on delete set null,
  pomodoro jsonb, sort integer not null default 0,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  auto boolean not null default false, window_start_min integer, window_end_min integer, budget_min integer,
  parent_id uuid references public.items(id) on delete set null,
  due_time_min integer, notes text, open_ended boolean not null default false, steps jsonb,
  alongside boolean not null default false,
  race_target_min smallint check (race_target_min >= 1 and race_target_min <= 1440),
  constraint budget_positive check (budget_min is null or budget_min > 0),
  constraint due_time_in_day check (due_time_min is null or (due_time_min >= 0 and due_time_min < 1440)),
  constraint due_time_needs_date check (due_time_min is null or due_date is not null),
  constraint dur_positive check (dur_min > 0),
  constraint parent_not_self check (parent_id is null or parent_id <> id),
  constraint plan_dur_positive check (plan_dur_min > 0),
  constraint window_ordered check (window_start_min is null or window_end_min is null or window_end_min > window_start_min)
);
create index if not exists items_user_day_idx on public.items (user_id, day, start_min);
create index if not exists items_loose_idx on public.items (user_id, day) where start_min is null and day is not null;
create index if not exists items_parent_idx on public.items (parent_id) where parent_id is not null;
create index if not exists items_backlog_idx on public.items (user_id, sort) where day is null;
create unique index if not exists items_one_per_recurrence_per_day on public.items (user_id, day, recurrence_id) where recurrence_id is not null;
create unique index if not exists items_one_auto_buffer_per_day on public.items (user_id, day) where kind = 'buffer'::public.item_kind and auto;
drop trigger if exists items_touch on public.items;
create trigger items_touch before update on public.items for each row execute function public.touch_updated_at();

create table if not exists public.intervals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  item_id uuid not null references public.items(id) on delete cascade,
  kind public.interval_kind not null default 'work',
  started_at timestamptz not null default now(), ended_at timestamptz,
  created_at timestamptz not null default now(), planned_min integer, kept_going boolean not null default false,
  constraint break_length_sane check (planned_min is null or (planned_min > 0 and planned_min <= 480)),
  constraint interval_not_backwards check (ended_at is null or ended_at >= started_at),
  constraint only_breaks_are_timed check (planned_min is null or kind = 'break'::public.interval_kind)
);
create index if not exists intervals_user_started on public.intervals (user_id, started_at);
create index if not exists intervals_item on public.intervals (item_id);
create unique index if not exists intervals_one_open_per_user on public.intervals (user_id) where ended_at is null;

create table if not exists public.reminders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  text text not null, day date not null, time_min smallint check (time_min >= 0 and time_min <= 1439),
  done_at timestamptz, created_at timestamptz not null default now()
);
create index if not exists reminders_user_day on public.reminders (user_id, day);

create table if not exists public.musts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  text text not null, target smallint not null default 1 check (target >= 1 and target <= 20),
  weekdays smallint[], position integer not null default 0, active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.must_ticks (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  must_id uuid not null references public.musts(id) on delete cascade,
  day date not null, count smallint not null default 1 check (count >= 0 and count <= 20),
  primary key (must_id, day)
);
create index if not exists must_ticks_user_day on public.must_ticks (user_id, day);

create table if not exists public.log_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  at timestamptz not null default now(), day date not null, text text not null
);
create index if not exists log_events_user_at on public.log_events (user_id, at desc);

-- the one-time copy from Tempo: done when this row exists (counts: what came over; null = started fresh, nothing copied)
create table if not exists public.tempo_move (
  user_id uuid primary key references auth.users(id) on delete cascade,
  moved_at timestamptz not null default now(),
  counts jsonb
);

-- every row is its owner's only
do $$
declare t text;
begin
  foreach t in array array['categories','goals','day_hours','settings','recurrences','recurrence_exceptions','items','intervals','reminders','musts','must_ticks','log_events','tempo_move'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists "own %s" on public.%I', t, t);
    execute format('create policy "own %s" on public.%I for all using (auth.uid() = user_id) with check (auth.uid() = user_id)', t, t);
  end loop;
end $$;

-- Tempo's re-flow write: moves, shrinks and unplaces in one go (RLS still applies: invoker's rights)
create or replace function public.apply_reflow(moves jsonb default '[]'::jsonb, shrinks jsonb default '[]'::jsonb, unplace uuid[] default '{}'::uuid[])
returns void language plpgsql as $$
begin
  update public.items i set start_min = (m->>'start')::int from jsonb_array_elements(moves) m where i.id = (m->>'id')::uuid;
  update public.items i set dur_min = (x->>'dur')::int from jsonb_array_elements(shrinks) x where i.id = (x->>'id')::uuid;
  -- blocks that no longer fit lose their time and nothing else (they keep plan_start_min)
  if array_length(unplace, 1) is not null then
    update public.items set start_min = null where id = any(unplace);
  end if;
end $$;
