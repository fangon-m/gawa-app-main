create or replace view public.worker_leaderboard as
with completion_stats as (
  select
    ja.worker_id as user_id,
    count(distinct ja.assignment_id)::bigint as completed_projects
  from public.job_assignments ja
  where ja.status = 'completed'
    or ja.payment_confirmed_at is not null
  group by ja.worker_id
),
review_stats as (
  select
    r.reviewee_id,
    count(*)::bigint as review_count,
    round(avg(r.rating)::numeric, 1) as average_rating
  from public.reviews r
  group by r.reviewee_id
),
skill_stats as (
  select
    us.user_id,
    array_agg(distinct s.skill_name) filter (where s.skill_name is not null) as skill_names
  from public.user_skills us
  left join public.skills s on s.skill_id = us.skill_id
  group by us.user_id
)
select
  u.id,
  u.first_name,
  u.last_name,
  replace(lower(btrim(u.role)), ' ', '_') as role,
  u.profile_image_url,
  u.is_verified,
  coalesce(cs.completed_projects, 0)::bigint as completed_projects,
  rs.average_rating,
  ss.skill_names,
  coalesce(rs.review_count, 0)::bigint as review_count
from public.users_table u
left join completion_stats cs on cs.user_id = u.id
left join review_stats rs on rs.reviewee_id = u.id
left join skill_stats ss on ss.user_id = u.id
where replace(lower(btrim(u.role)), ' ', '_') in ('talent', 'contractor');

grant select on public.worker_leaderboard to anon, authenticated;

create or replace view public.talent_leaderboard as
select
  id,
  first_name,
  last_name,
  role,
  profile_image_url,
  is_verified,
  completed_projects,
  average_rating,
  skill_names,
  review_count
from public.worker_leaderboard;

grant select on public.talent_leaderboard to anon, authenticated;

create or replace view public.equipment_listing_review_stats as
select
  listing.listing_id,
  listing.status,
  listing.stock,
  count(review.review_id)::bigint as review_count,
  round(avg(review.rating)::numeric, 1) as average_rating
from public.equipment_listings listing
left join public.equipment_reviews review on review.listing_id = listing.listing_id
group by listing.listing_id, listing.status, listing.stock;

grant select on public.equipment_listing_review_stats to anon, authenticated;

create or replace view public.user_review_stats as
select
  r.reviewee_id as user_id,
  count(*)::bigint as review_count,
  round(avg(r.rating)::numeric, 1) as average_rating
from public.reviews r
group by r.reviewee_id;

grant select on public.user_review_stats to anon, authenticated;

notify pgrst, 'reload schema';
