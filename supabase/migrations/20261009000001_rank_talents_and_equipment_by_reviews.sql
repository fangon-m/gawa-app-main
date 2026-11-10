create or replace view public.talent_leaderboard as
with completion_stats as (
  select
    jm.user_id,
    count(distinct jc.job_completion_id) as completed_projects
  from public.job_matches jm
  left join public.job_completion jc
    on jc.job_match_id = jm.job_match_id
    and jc.confirmed_at is not null
  group by jm.user_id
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
  u.role,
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
where u.role = any (array['talent'::text, 'contractor'::text, 'equipment_owner'::text]);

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
