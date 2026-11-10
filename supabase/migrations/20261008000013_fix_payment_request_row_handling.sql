create or replace function public.send_job_payment_request(
  p_request_id uuid,
  p_payment_method text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  request_row public.job_payment_requests%rowtype;
  assignment_row public.job_assignments%rowtype;
  payment_is_confirmed boolean;
  is_final_milestone boolean;
begin
  select payment_request.* into request_row
  from public.job_payment_requests as payment_request
  where payment_request.request_id = p_request_id
  for update;
  if not found then raise exception 'Payment request was not found.'; end if;

  select job_assignment.* into assignment_row
  from public.job_assignments as job_assignment
  where job_assignment.assignment_id = request_row.assignment_id
    and job_assignment.client_id = auth.uid()
  for update;
  if not found then raise exception 'You are not allowed to send this payment.'; end if;
  if request_row.status <> 'requested' then raise exception 'This payment request has already been processed.'; end if;

  payment_is_confirmed := lower(trim(coalesce(p_payment_method, 'cash'))) <> 'cash';
  is_final_milestone := assignment_row.price_type = 'per_milestone'
    and request_row.milestone_index is not null
    and request_row.milestone_index = jsonb_array_length(
      coalesce((select proposal_milestones::jsonb from public.job_proposals where proposal_id = assignment_row.proposal_id), '[]'::jsonb)
    ) - 1;

  update public.job_payment_requests
  set status = case when payment_is_confirmed then 'confirmed' else 'sent' end,
      payment_sent_at = now(),
      payment_confirmed_at = case when payment_is_confirmed then now() else null end,
      payment_method_used = nullif(trim(p_payment_method), '')
  where request_id = p_request_id;

  update public.job_assignments
  set payment_sent_at = case when is_final_milestone or assignment_row.price_type in ('per_task', 'per_project') then now() else payment_sent_at end,
      payment_confirmed_at = case when payment_is_confirmed and (is_final_milestone or assignment_row.price_type in ('per_task', 'per_project')) then now() else payment_confirmed_at end,
      payment_method_used = nullif(trim(p_payment_method), ''),
      status = case when payment_is_confirmed and (is_final_milestone or assignment_row.price_type in ('per_task', 'per_project')) then 'completed' else status end
  where assignment_id = request_row.assignment_id;
end;
$$;

create or replace function public.confirm_job_payment_request(p_request_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  request_row public.job_payment_requests%rowtype;
  assignment_row public.job_assignments%rowtype;
  is_final_milestone boolean;
begin
  select payment_request.* into request_row
  from public.job_payment_requests as payment_request
  where payment_request.request_id = p_request_id
    and payment_request.status = 'sent'
  for update;
  if not found then raise exception 'This payment cannot be confirmed yet.'; end if;

  select job_assignment.* into assignment_row
  from public.job_assignments as job_assignment
  where job_assignment.assignment_id = request_row.assignment_id
    and job_assignment.worker_id = auth.uid()
  for update;
  if not found then raise exception 'You are not allowed to confirm this payment.'; end if;

  is_final_milestone := assignment_row.price_type = 'per_milestone'
    and request_row.milestone_index is not null
    and request_row.milestone_index = jsonb_array_length(
      coalesce((select proposal_milestones::jsonb from public.job_proposals where proposal_id = assignment_row.proposal_id), '[]'::jsonb)
    ) - 1;

  update public.job_payment_requests
  set status = 'confirmed', payment_confirmed_at = now()
  where request_id = p_request_id;

  if is_final_milestone or assignment_row.price_type in ('per_task', 'per_project') then
    update public.job_assignments
    set payment_confirmed_at = now(), status = 'completed'
    where assignment_id = request_row.assignment_id;
  end if;
end;
$$;
