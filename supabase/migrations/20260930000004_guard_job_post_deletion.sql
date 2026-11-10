drop policy if exists "Clients can delete job posts without proposals" on public.job_posts;
create policy "Clients can delete job posts without proposals"
  on public.job_posts
  for delete
  to authenticated
  using (
    client_id = auth.uid()
    and not exists (
      select 1
      from public.job_proposals
      where job_proposals.job_post_id = job_posts.job_post_id
    )
  );

create or replace function public.prevent_job_post_delete_with_proposals()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if exists (
    select 1
    from public.job_proposals
    where job_post_id = old.job_post_id
  ) then
    raise exception 'Job posts with proposals cannot be deleted'
      using errcode = '23514';
  end if;

  return old;
end;
$$;

drop trigger if exists prevent_job_post_delete_with_proposals on public.job_posts;
create trigger prevent_job_post_delete_with_proposals
  before delete on public.job_posts
  for each row execute function public.prevent_job_post_delete_with_proposals();