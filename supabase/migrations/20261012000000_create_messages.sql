create extension if not exists pgcrypto with schema extensions;

create table if not exists public.messages (
  message_id uuid primary key default gen_random_uuid(),
  sender_id uuid not null references public.users_table(id) on delete cascade,
  receiver_id uuid not null references public.users_table(id) on delete cascade,
  message_text text not null check (
    length(btrim(message_text)) > 0
    and length(message_text) <= 10000
  ),
  message_hash text not null,
  created_at timestamptz not null default now(),
  constraint messages_sender_receiver_differ check (sender_id <> receiver_id),
  constraint messages_hash_is_sha256 check (message_hash ~ '^[0-9a-f]{64}$')
);

create index if not exists messages_sender_created_at_idx
  on public.messages (sender_id, created_at desc);

create index if not exists messages_receiver_created_at_idx
  on public.messages (receiver_id, created_at desc);

create or replace function public.set_message_hash()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.message_hash := encode(
    extensions.digest(convert_to(new.message_text, 'UTF8'), 'sha256'),
    'hex'
  );
  return new;
end;
$$;

drop trigger if exists set_message_hash_before_insert on public.messages;
create trigger set_message_hash_before_insert
  before insert on public.messages
  for each row
  execute function public.set_message_hash();

alter table public.messages enable row level security;

drop policy if exists "Participants can read their messages" on public.messages;
create policy "Participants can read their messages"
  on public.messages
  for select
  to authenticated
  using (auth.uid() = sender_id or auth.uid() = receiver_id);

drop policy if exists "Users can send messages as themselves" on public.messages;
create policy "Users can send messages as themselves"
  on public.messages
  for insert
  to authenticated
  with check (auth.uid() = sender_id);
