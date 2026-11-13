alter table public.id_verifications
  add column if not exists rejection_message text,
  add column if not exists rejected_at timestamptz;

create or replace function public.set_id_verification_rejected_at()
returns trigger
language plpgsql
as $$
begin
  if lower(coalesce(new.status, '')) = 'rejected'
    and (tg_op = 'INSERT' or lower(coalesce(old.status, '')) <> 'rejected') then
    new.rejected_at = now();
  elsif lower(coalesce(new.status, '')) <> 'rejected' then
    new.rejected_at = null;
  end if;
  return new;
end;
$$;

drop trigger if exists set_id_verification_rejected_at on public.id_verifications;
create trigger set_id_verification_rejected_at
before insert or update of status on public.id_verifications
for each row
execute function public.set_id_verification_rejected_at();

update public.id_verifications
set rejected_at = coalesce(rejected_at, now())
where lower(coalesce(status, '')) = 'rejected'
  and rejected_at is null;

notify pgrst, 'reload schema';
