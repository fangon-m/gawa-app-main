update public.activity_log as activity
set amount = case
  when activity.user_id = assignment.worker_id then abs(assignment.agreed_price)
  else -abs(assignment.agreed_price)
end
from public.job_assignments as assignment
where activity.activity_type = 'job_payment_paid'
  and activity.related_job_post_id = assignment.job_post_id
  and activity.user_id in (assignment.client_id, assignment.worker_id)
  and activity.amount is null;
