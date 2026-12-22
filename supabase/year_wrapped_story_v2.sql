-- Extends future Year Wrapped snapshots with dated books, active days and streak metrics.
-- Final archived rows are intentionally left untouched.
create or replace function private.build_year_wrapped_payload(target_user uuid, target_year integer, user_zone text)
returns jsonb language sql stable security definer set search_path = '' as $$
  with b as (
    select * from public.books
    where user_id = target_user and status = 'elolvasva' and date >= make_date(target_year,1,1) and date < make_date(target_year+1,1,1)
  ), l as (
    select * from public.reading_log
    where user_id = target_user and log_date >= make_date(target_year,1,1) and log_date < make_date(target_year+1,1,1)
  ), c as (
    select *, (completed and (completed_at at time zone user_zone)::date >= make_date(target_year,1,1) and (completed_at at time zone user_zone)::date < make_date(target_year+1,1,1)) as year_completed,
      (reward_claimed and (claimed_at at time zone user_zone)::date >= make_date(target_year,1,1) and (claimed_at at time zone user_zone)::date < make_date(target_year+1,1,1)) as year_claimed
    from public.challenge_state where user_id = target_user
  ), month_rows as (
    select m as month,
      (select count(*) from b where extract(month from date) = m) as books,
      coalesce((select sum(pages) from l where extract(month from log_date) = m),0) as pages,
      coalesce((select sum(duration_minutes) from l where extract(month from log_date) = m),0) as minutes,
      (select count(*) from l where extract(month from log_date) = m and (coalesce(pages,0)>0 or coalesce(duration_minutes,0)>0)) as days
    from generate_series(1,12) m
  ), genre_counts as (
    select category.genre, count(*) as uses from (
      select distinct b.id, genre from b cross join lateral unnest(coalesce(b.genres, '{}'::text[])) genre
    ) category group by category.genre
  ), rating_stats as (
    select avg(rating)::numeric(4,1) as average from b where coalesce(rating,0)>0
  ), best_day as (
    select log_date,pages from l where pages>0 order by pages desc, log_date limit 1
  ), active_days as (
    select log_date, pages, duration_minutes, is_evening,
      row_number() over(order by log_date) as day_row
    from l where coalesce(pages,0)>0 or coalesce(duration_minutes,0)>0
  ), streak_groups as (
    select log_date - day_row::integer as streak_group from active_days
  ), streak_stats as (
    select coalesce(max(streak_length),0) as longest from (
      select count(*) as streak_length from streak_groups group by streak_group
    ) streaks
  ), totals as (
    select (select count(*) from b) as books_read,
      coalesce((select sum(pages) from b),0) as book_pages,
      coalesce((select sum(pages) from l),0) as logged_pages,
      coalesce((select sum(duration_minutes) from l),0) as reading_minutes,
      (select count(*) from l where coalesce(pages,0)>0 or coalesce(duration_minutes,0)>0) as reading_days,
      (select count(*) from l where is_evening and (coalesce(pages,0)>0 or coalesce(duration_minutes,0)>0)) as evening_days,
      (select count(*) from c where year_completed) as challenges_completed,
      (select count(*) from c where year_claimed) as rewards_claimed,
      (select count(*) from c where year_completed or year_claimed) as challenge_records
  )
  select case when books_read=0 and logged_pages=0 and reading_minutes=0 and challenges_completed=0 and rewards_claimed=0 then null else
    jsonb_build_object(
      'year',target_year,
      'coverage',jsonb_build_object('completedBooks',books_read>0,'readingLog',exists(select 1 from l),'challenges',challenge_records>0),
      'booksRead',books_read,'bookPages',book_pages,'loggedPages',logged_pages,'readingMinutes',reading_minutes,
      'readingDays',reading_days,'eveningDays',evening_days,'longestStreak',(select longest from streak_stats),
      'averageRating',(select average from rating_stats),
      'topRatedBook',(select jsonb_build_object('title',title,'author',coalesce(author,''),'rating',rating) from b where coalesce(rating,0)>0 order by rating desc,title limit 1),
      'completedBooks',(select coalesce(jsonb_agg(jsonb_build_object('title',title,'author',coalesce(author,''),'date',date,'pages',pages,'rating',rating,'genres',coalesce(genres,'{}'::text[])) order by date,title),'[]'::jsonb) from b),
      'favoriteGenre',(select jsonb_build_object('name',genre,'books',uses) from genre_counts order by uses desc,genre limit 1),
      'topCategories',(select coalesce(jsonb_agg(jsonb_build_object('name',genre,'books',uses) order by uses desc,genre),'[]'::jsonb) from genre_counts),
      'bestReadingDay',(select jsonb_build_object('date',log_date,'pages',pages) from best_day),
      'activeLog',(select coalesce(jsonb_agg(jsonb_build_object('date',log_date,'pages',pages,'minutes',duration_minutes,'evening',is_evening) order by log_date),'[]'::jsonb) from active_days),
      'bestMonth',(select jsonb_build_object('month',month,'books',books,'pages',pages,'minutes',minutes,'days',days) from month_rows order by pages desc,books desc,minutes desc,month limit 1),
      'quietMonth',(select jsonb_build_object('month',month,'books',books,'pages',pages,'minutes',minutes,'days',days) from month_rows where books>0 or pages>0 or minutes>0 or days>0 order by pages,books,minutes,month limit 1),
      'challengesCompleted',challenges_completed,'rewardsClaimed',rewards_claimed,
      'monthly',(select jsonb_agg(jsonb_build_object('month',month,'books',books,'pages',pages,'minutes',minutes,'days',days) order by month) from month_rows)
    ) end
  from totals;
$$;
revoke all on function private.build_year_wrapped_payload(uuid,integer,text) from public, anon, authenticated;

