create or replace view public.message_conversations
with (security_invoker = true)
as
select
  case
    when sender_id = auth.uid() then receiver_id
    else sender_id
  end as contact_id,
  max(created_at) as last_message_at
from public.messages
where sender_id = auth.uid() or receiver_id = auth.uid()
group by
  case
    when sender_id = auth.uid() then receiver_id
    else sender_id
  end;

grant select on public.messages to authenticated;
grant select on public.message_conversations to authenticated;
