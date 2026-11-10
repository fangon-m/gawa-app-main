alter table public.job_assignments
  add column if not exists payment_sent_at timestamptz,
  add column if not exists payment_confirmed_at timestamptz;

create or replace function public.send_job_payment(p_assignment_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.job_assignments
  set payment_sent_at = now()
  where assignment_id = p_assignment_id
    and client_id = auth.uid()
    and status = 'active'
    and payment_requested_at is not null
    and payment_sent_at is null
    and payment_confirmed_at is null;
  if not found then
    raise exception 'Payment cannot be sent for this job yet.';
  end if;
end;
$$;

create or replace function public.confirm_job_payment(p_assignment_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.job_assignments
  set payment_confirmed_at = now()
  where assignment_id = p_assignment_id
    and worker_id = auth.uid()
    and payment_sent_at is not null
    and payment_confirmed_at is null;
  if not found then
    raise exception 'This payment cannot be confirmed yet.';
  end if;
end;
$$;

revoke all on function public.send_job_payment(uuid) from public;
grant execute on function public.send_job_payment(uuid) to authenticated;
revoke all on function public.confirm_job_payment(uuid) from public;
grant execute on function public.confirm_job_payment(uuid) to authenticated;
