update public.job_assignments
set status = 'completed'
where payment_confirmed_at is not null
  and status = 'active';

create or replace function public.confirm_job_payment(p_assignment_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.job_assignments
  set payment_confirmed_at = now(),
      status = 'completed'
  where assignment_id = p_assignment_id
    and worker_id = auth.uid()
    and payment_sent_at is not null
    and payment_confirmed_at is null;

  if not found then
    raise exception 'This payment cannot be confirmed yet.';
  end if;
end;
$$;

revoke all on function public.confirm_job_payment(uuid) from public;
grant execute on function public.confirm_job_payment(uuid) to authenticated;
