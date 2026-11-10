alter table public.job_assignments
  add column if not exists client_check_in_confirmed_at timestamptz,
  add column if not exists payment_requested_at timestamptz,
  add column if not exists payment_request_message text,
  add column if not exists payment_request_images_url text[];

create or replace function public.confirm_worker_check_in(p_assignment_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.job_assignments
  set client_check_in_confirmed_at = now()
  where assignment_id = p_assignment_id
    and client_id = auth.uid()
    and status = 'active'
    and check_in_at is not null
    and client_check_in_confirmed_at is null;
  if not found then
    raise exception 'This check-in cannot be confirmed.';
  end if;
end;
$$;

create or replace function public.request_job_payment(
  p_assignment_id uuid,
  p_message text,
  p_images_url text[]
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if coalesce(array_length(p_images_url, 1), 0) = 0 then
    raise exception 'At least one supporting image is required.';
  end if;
  update public.job_assignments
  set payment_requested_at = now(),
      payment_request_message = nullif(trim(p_message), ''),
      payment_request_images_url = p_images_url
  where assignment_id = p_assignment_id
    and worker_id = auth.uid()
    and status = 'active'
    and client_check_in_confirmed_at is not null
    and payment_requested_at is null;
  if not found then
    raise exception 'Payment cannot be requested for this job yet.';
  end if;
end;
$$;

revoke all on function public.confirm_worker_check_in(uuid) from public;
grant execute on function public.confirm_worker_check_in(uuid) to authenticated;
revoke all on function public.request_job_payment(uuid, text, text[]) from public;
grant execute on function public.request_job_payment(uuid, text, text[]) to authenticated;
