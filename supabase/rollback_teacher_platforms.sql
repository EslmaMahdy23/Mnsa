-- Remove the private teacher-platform feature and its tenant data.
-- Run in Supabase SQL Editor as a project owner. User accounts are retained;
-- linked profiles are detached from their platform.
begin;

do $rollback$
begin
  if to_regclass('public.teacher_platforms') is null then
    raise notice 'Teacher-platform schema is not installed; nothing to remove.';
    return;
  end if;

  -- Delete tenant courses first; their sections, lessons, exams and enrollments
  -- are removed through the existing course foreign-key cascades.
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'courses' and column_name = 'platform_id'
  ) then
    delete from public.courses where platform_id is not null;
  end if;

  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'profiles' and column_name = 'platform_id'
  ) then
    update public.profiles set platform_id = null where platform_id is not null;
  end if;

  drop trigger if exists courses_assign_platform on public.courses;
  drop function if exists public.assign_course_platform();
  drop function if exists public.create_teacher_platform(text, text, text);
  drop function if exists public.join_teacher_platform(text);
  drop function if exists public.update_teacher_platform(text, text);
  drop function if exists public.get_teacher_platform(text);
  drop function if exists public.get_teacher_platform_courses(text);
  drop function if exists public.get_teacher_platform_stats();

  -- Restore the shared catalog functions to their pre-platform behavior.
  execute $ddl$
    create or replace function public.get_public_courses()
    returns table (
      id uuid, title text, description text, cover_url text, grade smallint,
      price numeric, teacher_id uuid, teacher_name text,
      sections_count bigint, lessons_count bigint
    )
    language sql security definer stable set search_path = public as $fn$
      select c.id, c.title, c.description, c.cover_url, c.grade, c.price, c.teacher_id,
        (select p.full_name from public.profiles p where p.id = c.teacher_id),
        (select count(*) from public.course_sections s where s.course_id = c.id),
        (select count(*) from public.lessons l where l.course_id = c.id)
      from public.courses c where c.is_published
      order by c.created_at desc, c.id;
    $fn$;
  $ddl$;

  execute $ddl$
    create or replace function public.get_home_courses()
    returns table (
      id uuid, title text, description text, cover_url text, grade smallint,
      price numeric, teacher_name text, sections_count bigint, lessons_count bigint
    )
    language sql security definer stable set search_path = public as $fn$
      select c.id, c.title, c.description, c.cover_url, c.grade, c.price,
        (select p.full_name from public.profiles p where p.id = c.teacher_id),
        (select count(*) from public.course_sections s where s.course_id = c.id),
        (select count(*) from public.lessons l where l.course_id = c.id)
      from public.courses c
      where c.is_published and c.show_on_home
      order by c.home_position, c.created_at desc
      limit 12;
    $fn$;
  $ddl$;

  drop policy if exists "courses read" on public.courses;
  create policy "courses read" on public.courses for select
    using (is_published or teacher_id = (select auth.uid()) or (select public.can_manage_course_content()));

  drop policy if exists "courses insert" on public.courses;
  create policy "courses insert" on public.courses for insert with check (
    (public.can_manage_course_content() and exists (
      select 1 from public.profiles t where t.id = teacher_id and t.role in ('teacher', 'admin')
    )) or (teacher_id = (select auth.uid()) and public.is_teacher())
  );

  drop policy if exists "courses update" on public.courses;
  create policy "courses update" on public.courses for update
    using (teacher_id = (select auth.uid()) or (select public.can_manage_course_content()))
    with check (
      (public.can_manage_course_content() and exists (
        select 1 from public.profiles t where t.id = teacher_id and t.role in ('teacher', 'admin')
      )) or (teacher_id = (select auth.uid()) and public.is_teacher())
    );

  drop policy if exists "courses delete" on public.courses;
  create policy "courses delete" on public.courses for delete
    using (teacher_id = (select auth.uid()) or (select public.is_admin()));

  drop policy if exists "enrollments read" on public.enrollments;
  create policy "enrollments read" on public.enrollments for select
    using (user_id = (select auth.uid()) or (select public.is_admin())
      or exists (select 1 from public.courses c
        where c.id = enrollments.course_id and c.teacher_id = (select auth.uid())));

  drop policy if exists "enrollments insert" on public.enrollments;
  drop policy if exists "platform owner read" on public.teacher_platforms;

  alter table public.profiles drop column if exists platform_id;
  alter table public.courses drop column if exists platform_id;
  drop table public.teacher_platforms cascade;
end;
$rollback$;

commit;
