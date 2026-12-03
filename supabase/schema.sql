begin;

create table if not exists public.vaults (
  user_id uuid primary key references auth.users(id) on delete cascade,
  envelope jsonb not null,
  revision integer not null default 1 check (revision > 0),
  updated_at timestamptz not null default now(),
  constraint encrypted_envelope_only check (
    jsonb_typeof(envelope) = 'object'
    and (envelope - array['version', 'salt', 'iv', 'data']) = '{}'::jsonb
    and envelope @> '{"version":1}'::jsonb
    and jsonb_typeof(envelope->'salt') = 'string'
    and jsonb_typeof(envelope->'iv') = 'string'
    and jsonb_typeof(envelope->'data') = 'string'
    and (envelope->>'salt') ~ '^[A-Za-z0-9+/]{22}==$'
    and (envelope->>'iv') ~ '^[A-Za-z0-9+/]{16}$'
    and length(envelope->>'data') between 24 and 1000000
    and (envelope->>'data') ~ '^[A-Za-z0-9+/]+={0,2}$'
    and envelope ?& array['version', 'salt', 'iv', 'data']
  )
);

alter table public.vaults enable row level security;
alter table public.vaults force row level security;
revoke all on public.vaults from public, anon, authenticated;
grant select, insert, update on public.vaults to authenticated;

drop policy if exists "Read own encrypted vault" on public.vaults;
create policy "Read own encrypted vault" on public.vaults
  for select to authenticated using ((select auth.uid()) = user_id);
drop policy if exists "Create own encrypted vault" on public.vaults;
create policy "Create own encrypted vault" on public.vaults
  for insert to authenticated with check ((select auth.uid()) = user_id and revision = 1);
drop policy if exists "Update own encrypted vault" on public.vaults;
create policy "Update own encrypted vault" on public.vaults
  for update to authenticated using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create or replace function public.check_vault_revision()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.user_id <> old.user_id or new.revision <> old.revision + 1 then
    raise exception 'Vault updates require the next revision';
  end if;
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists check_vault_revision on public.vaults;
create trigger check_vault_revision before update on public.vaults
  for each row execute function public.check_vault_revision();

commit;