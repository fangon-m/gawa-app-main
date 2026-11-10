select
  equipment_reviews.review_id,
  equipment_reviews.listing_id,
  coalesce(
    nullif(trim(concat_ws(' ', reviewers.first_name, reviewers.last_name)), ''),
    'Anonymous'
  ) as reviewer,
  equipment_reviews.rating,
  equipment_reviews.review_text,
  equipment_reviews.created_at
from public.equipment_reviews
join public.users_table as reviewers
  on reviewers.id = equipment_reviews.reviewer_id
order by equipment_reviews.created_at desc;