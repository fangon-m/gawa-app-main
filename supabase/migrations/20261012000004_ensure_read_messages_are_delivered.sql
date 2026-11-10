create or replace function public.ensure_message_delivered_before_read()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.read_at is not null and new.delivered_at is null then
    new.delivered_at := new.read_at;
  end if;

  return new;
end;
$$;

drop trigger if exists ensure_message_delivered_before_read on public.messages;
create trigger ensure_message_delivered_before_read
  before insert or update of read_at, delivered_at on public.messages
  for each row
  execute function public.ensure_message_delivered_before_read();
