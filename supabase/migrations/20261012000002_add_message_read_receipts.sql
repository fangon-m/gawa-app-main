alter table public.messages
  add column if not exists read_at timestamptz;

drop policy if exists "Recipients can mark messages as read" on public.messages;
create policy "Recipients can mark messages as read"
  on public.messages
  for update
  to authenticated
  using (auth.uid() = receiver_id)
  with check (auth.uid() = receiver_id);

grant update (read_at) on public.messages to authenticated;

create or replace view public.message_conversations
with (security_invoker = true)
as
with participant_messages as (
  select
    message_id,
    case
      when sender_id = auth.uid() then receiver_id
      else sender_id
    end as contact_id,
    sender_id,
    receiver_id,
    message_text,
    read_at,
    created_at
  from public.messages
  where sender_id = auth.uid() or receiver_id = auth.uid()
),
latest_messages as (
  select distinct on (contact_id)
    contact_id,
    sender_id as last_sender_id,
    message_text as last_message_text,
    created_at as last_message_at
  from participant_messages
  order by contact_id, created_at desc, message_id desc
),
unread_contacts as (
  select distinct contact_id
  from participant_messages
  where receiver_id = auth.uid()
    and read_at is null
)
select
  latest_messages.contact_id,
  latest_messages.last_message_at,
  latest_messages.last_message_text,
  latest_messages.last_sender_id,
  unread_contacts.contact_id is not null as has_unread
from latest_messages
left join unread_contacts using (contact_id);

grant select on public.message_conversations to authenticated;
