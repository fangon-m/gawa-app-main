create or replace function public.archive_job_post(p_job_post_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  post_row public.job_posts%rowtype;
begin
  select *
  into post_row
  from public.job_posts
  where job_post_id = p_job_post_id
  for update;

  if not found or post_row.client_id is distinct from auth.uid() then
    raise exception 'You are not allowed to archive this job post.';
  end if;

  if lower(coalesce(post_row.job_status, '')) not in ('declined', 'closed', 'completed')
    and not exists (
      select 1
      from public.job_assignments assignments
      where assignments.job_post_id = p_job_post_id
        and assignments.status = 'completed'
        and assignments.payment_confirmed_at is not null
    )
    and not (
      lower(coalesce(post_row.job_status, '')) = 'open'
      and not exists (
        select 1
        from public.job_proposals proposals
        where proposals.job_post_id = p_job_post_id
          and lower(coalesce(proposals.status, '')) <> 'declined'
      )
    ) then
    raise exception 'Only declined, closed, completed, or proposal-free open job posts can be archived.';
  end if;

  update public.job_posts
  set client_archived_at = coalesce(client_archived_at, now())
  where job_post_id = p_job_post_id;
end;
$$;
