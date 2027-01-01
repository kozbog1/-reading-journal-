-- Year Wrapped storage, RLS and server-side snapshot job.
-- Apply through Supabase migrations after review; this file has not been run.

alter table public.profiles add column if not exists time_zone text;

create table if not exists public.year_wrapped (
  user_id uuid not null references auth.users(id) on delete cascade,
  year smallint not null check (year between 1900 and 2200),
  payload jsonb not null,
  is_final boolean not null default false,
  generated_at timestamptz not null default now(),
  primary key (user_id, year)
);
alter table public.year_wrapped enable row level security;
drop policy if exists year_wrapped_select_own on public.year_wrapped;
create policy year_wrapped_select_own on public.year_wrapped for select to authenticated using (auth.uid() = user_id);
revoke all on public.year_wrapped from anon, authenticated;
grant select on public.year_wrapped to authenticated;

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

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
  ), totals as (
    select (select count(*) from b) as books_read,
      coalesce((select sum(pages) from b),0) as book_pages,
      coalesce((select sum(pages) from l),0) as logged_pages,
      coalesce((select sum(duration_minutes) from l),0) as reading_minutes,
      (select count(*) from l where coalesce(pages,0)>0 or coalesce(duration_minutes,0)>0) as reading_days,
      (select count(*) from c where year_completed) as challenges_completed,
      (select count(*) from c where year_claimed) as rewards_claimed,
      (select count(*) from c where year_completed or year_claimed) as challenge_records
  )
  select case when books_read=0 and logged_pages=0 and reading_minutes=0 and challenges_completed=0 and rewards_claimed=0 then null else
    jsonb_build_object(
      'year',target_year,
      'sourceBooks',(select coalesce(jsonb_agg(jsonb_build_object('title',title,'author',author,'date',date,'status',status,'pages',pages,'rating',rating,'genres',genres,'coverUrl',null)),'[]'::jsonb) from b),
      'sourceLog',(select coalesce(jsonb_agg(jsonb_build_object('log_date',log_date,'pages',pages)),'[]'::jsonb) from l),
      'coverage',jsonb_build_object('completedBooks',books_read>0,'readingLog',exists(select 1 from l),'challenges',challenge_records>0),
      'booksRead',books_read,'bookPages',book_pages,'loggedPages',logged_pages,'readingMinutes',reading_minutes,
      'readingDays',reading_days,'averageRating',(select average from rating_stats),
      'topRatedBook',(select jsonb_build_object('title',title,'author',coalesce(author,''),'rating',rating) from b where coalesce(rating,0)>0 order by rating desc,title limit 1),
      'favoriteGenre',(select jsonb_build_object('name',genre,'books',uses) from genre_counts order by uses desc,genre limit 1),
      'topCategories',(select coalesce(jsonb_agg(jsonb_build_object('name',genre,'books',uses) order by uses desc,genre),'[]'::jsonb) from genre_counts),
      'bestReadingDay',(select jsonb_build_object('date',log_date,'pages',pages) from best_day),
      'challengesCompleted',challenges_completed,'rewardsClaimed',rewards_claimed,
      'monthly',(select jsonb_agg(jsonb_build_object('month',month,'books',books,'pages',pages,'minutes',minutes,'days',days) order by month) from month_rows)
    ) end
  from totals;
$$;

create or replace function private.generate_year_wrapped_snapshots()
returns void language plpgsql security definer set search_path = '' as $$
declare
  p record;
  local_today date;
  active_year integer;
  target integer;
  zone text;
  payload_value jsonb;
  final_value boolean;
begin
  for p in select id, time_zone from public.profiles loop
    zone := case when exists(select 1 from pg_catalog.pg_timezone_names where name = p.time_zone) then p.time_zone else 'UTC' end;
    local_today := (clock_timestamp() at time zone zone)::date;
    active_year := case when extract(month from local_today)=12 and extract(day from local_today)=31 then extract(year from local_today)::integer
                        when extract(month from local_today)=1 and extract(day from local_today)<=5 then extract(year from local_today)::integer-1 else null end;

    -- Backfill years for which real dated book, reading or challenge data exists.
    for target in
      select distinct y from (
        select extract(year from date)::integer as y from public.books where user_id=p.id and status='elolvasva' and date is not null
        union select extract(year from log_date)::integer from public.reading_log where user_id=p.id
        union select extract(year from completed_at at time zone zone)::integer from public.challenge_state where user_id=p.id and completed and completed_at is not null
        union select extract(year from claimed_at at time zone zone)::integer from public.challenge_state where user_id=p.id and reward_claimed and claimed_at is not null
      ) dated where y < extract(year from local_today)::integer
    loop
      payload_value := private.build_year_wrapped_payload(p.id,target,zone);
      if payload_value is not null then
        insert into public.year_wrapped(user_id,year,payload,is_final) values(p.id,target,payload_value,true)
        on conflict(user_id,year) do nothing;
      end if;
    end loop;

    if active_year is not null then
      final_value := extract(month from local_today)=1;
      payload_value := private.build_year_wrapped_payload(p.id,active_year,zone);
      if payload_value is not null then
        insert into public.year_wrapped(user_id,year,payload,is_final) values(p.id,active_year,payload_value,final_value)
        on conflict(user_id,year) do update set payload=excluded.payload,is_final=excluded.is_final,generated_at=now()
        where not public.year_wrapped.is_final;
      end if;
    end if;
  end loop;
end;
$$;

revoke all on function private.build_year_wrapped_payload(uuid,integer,text) from public, anon, authenticated;
revoke all on function private.generate_year_wrapped_snapshots() from public, anon, authenticated;

-- Authenticated users can refresh only their own current snapshot if the hourly
-- scheduler has not run yet (for example just after the Wrapped window opens).
create or replace function public.refresh_year_wrapped_for_user()
returns void language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  zone text;
  local_today date;
  target integer;
  snapshot jsonb;
begin
  if uid is null then raise exception 'Authentication required'; end if;
  select case when exists(select 1 from pg_catalog.pg_timezone_names z where z.name=p.time_zone) then p.time_zone else 'UTC' end
    into zone from public.profiles p where p.id=uid;
  if zone is null then zone := 'UTC'; end if;
  local_today := (clock_timestamp() at time zone zone)::date;
  target := case when extract(month from local_today)=12 and extract(day from local_today)=31 then extract(year from local_today)::integer
                 when extract(month from local_today)=1 and extract(day from local_today)<=5 then extract(year from local_today)::integer-1 else null end;
  if target is null then return; end if;
  snapshot := private.build_year_wrapped_payload(uid,target,zone);
  if snapshot is null then return; end if;
  insert into public.year_wrapped(user_id,year,payload,is_final) values(uid,target,snapshot,extract(month from local_today)=1)
  on conflict(user_id,year) do update set payload=excluded.payload,is_final=excluded.is_final,generated_at=now()
  where not public.year_wrapped.is_final;
end;
$$;
revoke all on function public.refresh_year_wrapped_for_user() from public, anon;
grant execute on function public.refresh_year_wrapped_for_user() to authenticated;

create extension if not exists pg_cron;
select cron.unschedule(jobid) from cron.job where jobname = 'year-wrapped-snapshots';
select cron.schedule('year-wrapped-snapshots','17 * * * *','select private.generate_year_wrapped_snapshots();');
