create or replace function public.set_id_verification_rejected_at()
returns trigger
language plpgsql
as $$
begin
  if lower(coalesce(new.status, '')) = 'rejected'
    and (tg_op = 'INSERT' or lower(coalesce(old.status, '')) <> 'rejected') then
    new.rejected_at = coalesce(new.reviewed_at, now());
  elsif lower(coalesce(new.status, '')) <> 'rejected' then
    new.rejected_at = null;
  end if;
  return new;
end;
$$;

update public.id_verifications
set rejected_at = reviewed_at
where status = 'rejected'
  and reviewed_at is not null;

notify pgrst, 'reload schema';
