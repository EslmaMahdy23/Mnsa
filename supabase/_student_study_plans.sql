-- Student-owned study plans with manually entered or course-linked lesson titles.
-- Run in Supabase SQL Editor. Each row is private to its student through RLS.

create table if not exists public.student_study_plans (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.profiles(id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 2 and 120),
  exam_date date not null,
  daily_minutes smallint not null default 60 check (daily_minutes between 15 and 600),
  study_days smallint[] not null default array[0,1,2,3,4,5,6]::smallint[],
  items jsonb not null default '[]'::jsonb check (jsonb_typeof(items) = 'array' and jsonb_array_length(items) <= 300),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint student_study_plans_days_valid check (
    cardinality(study_days) between 1 and 7
    and study_days <@ array[0,1,2,3,4,5,6]::smallint[]
  )
);

create index if not exists student_study_plans_owner_updated_idx
  on public.student_study_plans(student_id, updated_at desc);

alter table public.student_study_plans enable row level security;
revoke all on public.student_study_plans from anon, authenticated;
grant select, insert, update, delete on public.student_study_plans to authenticated;

drop policy if exists "students manage own study plans" on public.student_study_plans;
create policy "students manage own study plans" on public.student_study_plans
  for all to authenticated
  using (
    student_id = (select auth.uid())
    and exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.role = 'student')
  )
  with check (
    student_id = (select auth.uid())
    and exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.role = 'student')
  );

create or replace function public.touch_student_study_plan_updated_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

revoke all on function public.touch_student_study_plan_updated_at() from public, anon, authenticated;

drop trigger if exists student_study_plans_updated_at on public.student_study_plans;
create trigger student_study_plans_updated_at
  before update on public.student_study_plans
  for each row execute function public.touch_student_study_plan_updated_at();
