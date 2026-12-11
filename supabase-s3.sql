begin;

create table public.umh_vaults (
  user_id uuid primary key default auth.uid()
    references auth.users(id) on delete cascade,
  generation uuid not null default gen_random_uuid(),
  version bigint not null default 1,
  blob jsonb,
  updated_at timestamptz not null default now(),
  constraint umh_vault_size check (
    blob is null or (jsonb_typeof(blob) = 'object' and octet_length(blob::text) < 4000000)
  )
);

alter table public.umh_vaults enable row level security;
revoke all on public.umh_vaults from public, anon, authenticated;
grant select on public.umh_vaults to authenticated;
create policy umh_read_own on public.umh_vaults
  for select to authenticated using ((select auth.uid()) = user_id);

-- All mutations use the caller's authenticated ID and a compare-and-set.
-- Erase keeps a marker with a fresh generation, but removes the encrypted blob.
create function public.umh_vault_change(
  action text, expected_generation uuid, expected_version bigint, next_blob jsonb
) returns boolean language plpgsql security definer set search_path = '' as $$
declare
  owner_id uuid := auth.uid();
begin
  if owner_id is null then return false; end if;
  if action = 'init' and next_blob is not null then
    if expected_generation is null and expected_version is null then
      insert into public.umh_vaults (user_id, blob) values (owner_id, next_blob)
      on conflict (user_id) do nothing;
    else
      update public.umh_vaults set blob = next_blob, version = version + 1, updated_at = now()
        where user_id = owner_id and generation = expected_generation and version = expected_version and blob is null;
    end if;
  elsif action = 'save' and next_blob is not null then
    update public.umh_vaults set blob = next_blob, version = version + 1, updated_at = now()
      where user_id = owner_id and generation = expected_generation and version = expected_version and blob is not null;
  elsif action = 'erase' and next_blob is null then
    update public.umh_vaults set blob = null, generation = gen_random_uuid(), version = version + 1, updated_at = now()
      where user_id = owner_id and generation = expected_generation and version = expected_version and blob is not null;
  else
    return false;
  end if;
  return found;
end;
$$;
revoke all on function public.umh_vault_change(text,uuid,bigint,jsonb) from public, anon, authenticated;
grant execute on function public.umh_vault_change(text,uuid,bigint,jsonb) to authenticated;

commit;
