alter table public.job_posts
  alter column preferred_start_time type text
  using case
    when preferred_start_time is null then null
    when preferred_start_time <= created_at + interval '1 day' then 'Within 24 hours'
    when preferred_start_time <= created_at + interval '3 days' then 'Within 3 days'
    else 'Within a week'
  end;