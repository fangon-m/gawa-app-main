create or replace view public.equipment_listing_review_stats as
select
  listing.listing_id,
  listing.status,
  listing.stock,
  count(review.review_id)::bigint as review_count,
  round(avg(review.rating)::numeric, 1) as average_rating,
  listing.created_at
from public.equipment_listings as listing
join public.users_table as owner
  on owner.id = listing.owner_id
left join public.equipment_reviews as review
  on review.listing_id = listing.listing_id
where owner.account_status = 'active'
  and coalesce(owner.is_archived, false) = false
group by
  listing.listing_id,
  listing.status,
  listing.stock,
  listing.created_at;

grant select on public.equipment_listing_review_stats to anon, authenticated;
