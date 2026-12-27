-- Classify courses for student browsing. Run in Supabase SQL Editor.
alter table public.courses
  add column if not exists course_format text not null default 'comprehensive';

alter table public.courses drop constraint if exists courses_course_format_check;
alter table public.courses add constraint courses_course_format_check
  check (course_format in ('comprehensive', 'monthly', 'separate'));

create index if not exists courses_published_grade_format_idx
  on public.courses (grade, course_format, created_at desc)
  where is_published = true;

-- Preserve the existing teacher submission workflow and attach the selected format.
create or replace function public.teacher_create_course_request(
  p_title text,
  p_description text,
  p_cover_url text,
  p_subject text,
  p_grade smallint,
  p_course_format text
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_course uuid;
begin
  if p_course_format not in ('comprehensive', 'monthly', 'separate') then
    raise exception 'invalid_course_format' using errcode = '22023';
  end if;
  v_course := public.teacher_create_course_request(p_title, p_description, p_cover_url, p_subject, p_grade);
  update public.courses
     set course_format = p_course_format
   where id = v_course and teacher_id = auth.uid();
  if not found then raise exception 'course_not_found' using errcode = 'P0002'; end if;
  return v_course;
end;
$$;

revoke all on function public.teacher_create_course_request(text, text, text, text, smallint, text) from public, anon;
grant execute on function public.teacher_create_course_request(text, text, text, text, smallint, text) to authenticated;

-- Challenge courses use the same classification while retaining their existing immediate publish logic.
create or replace function public.teacher_create_challenge_course_request(
  p_title text,
  p_description text,
  p_cover_url text,
  p_subject text,
  p_grade smallint,
  p_qualifying_exam uuid,
  p_qualifying_percent smallint,
  p_course_format text
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_course uuid;
begin
  if p_course_format not in ('comprehensive', 'monthly', 'separate') then
    raise exception 'invalid_course_format' using errcode = '22023';
  end if;
  v_course := public.teacher_create_challenge_course_request(
    p_title, p_description, p_cover_url, p_subject, p_grade, p_qualifying_exam, p_qualifying_percent
  );
  update public.courses
     set course_format = p_course_format
   where id = v_course and teacher_id = auth.uid();
  if not found then raise exception 'course_not_found' using errcode = 'P0002'; end if;
  return v_course;
end;
$$;

revoke all on function public.teacher_create_challenge_course_request(text, text, text, text, smallint, uuid, smallint, text) from public, anon;
grant execute on function public.teacher_create_challenge_course_request(text, text, text, text, smallint, uuid, smallint, text) to authenticated;

-- The existing public RPC intentionally omits challenge courses; retain that rule and add format metadata.
drop function if exists public.get_public_courses();
create function public.get_public_courses()
returns table (
  id uuid,
  title text,
  description text,
  cover_url text,
  grade smallint,
  price numeric,
  teacher_id uuid,
  teacher_name text,
  sections_count bigint,
  lessons_count bigint,
  course_format text
)
language sql
security definer
stable
set search_path = public
as $$
  select c.id, c.title, c.description, c.cover_url, c.grade, c.price, c.teacher_id,
         (select p.full_name from public.profiles p where p.id = c.teacher_id),
         (select count(*) from public.course_sections s where s.course_id = c.id),
         (select count(*) from public.lessons l where l.course_id = c.id),
         c.course_format
  from public.courses c
  where c.is_published and not c.is_challenge
  order by c.created_at desc, c.id;
$$;

revoke all on function public.get_public_courses() from public;
grant execute on function public.get_public_courses() to anon, authenticated;
