-- Apply in the Supabase SQL Editor before using book start dates.
alter table public.books add column if not exists reading_start_date date;
