alter table public.messages
  add column if not exists delivered_at timestamptz;

update public.messages
set delivered_at = read_at
where read_at is not null
  and delivered_at is null;

alter table public.messages
  drop constraint if exists messages_read_requires_delivery;

alter table public.messages
  add constraint messages_read_requires_delivery
  check (read_at is null or delivered_at is not null);

grant update (read_at, delivered_at) on public.messages to authenticated;

do $$
begin
  if exists (
    select 1
    from pg_publication
    where pubname = 'supabase_realtime'
  ) and not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'messages'
  ) then
    alter publication supabase_realtime add table public.messages;
  end if;
end;
$$;
