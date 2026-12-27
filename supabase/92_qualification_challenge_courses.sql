-- Qualification-gated challenge courses. Run after 88_course_request_workflow_and_teacher_notifications.sql.

alter table public.courses
  add column if not exists is_challenge boolean not null default false,
  add column if not exists qualifying_exam_id uuid,
  add column if not exists qualifying_percent smallint not null default 70;

do $$ begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.courses'::regclass
      and conname = 'courses_qualifying_exam_id_fkey'
  ) then
    alter table public.courses
      add constraint courses_qualifying_exam_id_fkey
      foreign key (qualifying_exam_id) references public.exams(id) on delete restrict;
  end if;
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.courses'::regclass
      and conname = 'courses_challenge_qualification_check'
  ) then
    alter table public.courses
      add constraint courses_challenge_qualification_check
      check (not is_challenge or (qualifying_exam_id is not null and qualifying_percent between 1 and 100));
  end if;
end $$;

create index if not exists courses_challenge_idx
  on public.courses (qualifying_exam_id, qualifying_percent)
  where is_challenge;

create or replace function public.can_access_course_challenge(p_course uuid)
returns boolean
language sql
security definer
stable
set search_path = public
as $$
  select exists (
    select 1
    from public.courses c
    where c.id = p_course
      and (
        not c.is_challenge
        or (select public.is_admin())
        or (select public.can_manage_course_content())
        or c.teacher_id = (select auth.uid())
        or exists (
          select 1
          from public.exam_attempts a
          where a.user_id = (select auth.uid())
            and a.exam_id = c.qualifying_exam_id
            and a.submitted_at is not null
            and not coalesce(a.essay_pending, false)
            and a.percent >= c.qualifying_percent
        )
      )
  );
$$;

revoke all on function public.can_access_course_challenge(uuid) from public;
grant execute on function public.can_access_course_challenge(uuid) to anon, authenticated;

create or replace function public.guard_challenge_course()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_qualifier_teacher uuid;
  v_qualifier_valid boolean;
  v_role text;
begin
  if auth.uid() is not null and not public.is_admin()
     and (coalesce(new.is_challenge, false) or (tg_op = 'UPDATE' and old.is_challenge)) then
    select role into v_role from public.profiles where id = auth.uid();
    if v_role <> 'teacher' or new.teacher_id <> auth.uid() then
      raise exception 'not_allowed_to_create_challenge' using errcode = '42501';
    end if;
    if tg_op = 'UPDATE' and old.is_challenge and (
      new.is_challenge is distinct from old.is_challenge
      or new.qualifying_exam_id is distinct from old.qualifying_exam_id
      or new.qualifying_percent is distinct from old.qualifying_percent
    ) then
      raise exception 'challenge_settings_admin_only_after_creation' using errcode = '42501';
    end if;
  end if;

  if not coalesce(new.is_challenge, false) then
    new.qualifying_exam_id := null;
    new.qualifying_percent := 70;
    return new;
  end if;

  if new.qualifying_exam_id is null or new.qualifying_percent not between 1 and 100 then
    raise exception 'challenge_qualification_required' using errcode = '22023';
  end if;

  select c.teacher_id,
         e.is_published and e.question_count > 0 and e.approval_status = 'approved'
    into v_qualifier_teacher, v_qualifier_valid
  from public.exams e
  join public.courses c on c.id = e.course_id
  where e.id = new.qualifying_exam_id;

  if not coalesce(v_qualifier_valid, false) then
    raise exception 'qualifying_exam_unavailable' using errcode = '22023';
  end if;
  if v_qualifier_teacher is distinct from new.teacher_id then
    raise exception 'qualifying_exam_teacher_mismatch' using errcode = '42501';
  end if;

  if auth.uid() is not null and not public.is_admin() then
    if v_qualifier_teacher <> auth.uid() then
      raise exception 'not_allowed_to_create_challenge' using errcode = '42501';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists courses_challenge_guard on public.courses;
drop trigger if exists courses_challenge_guard_insert on public.courses;
drop trigger if exists courses_challenge_guard_update on public.courses;
create trigger courses_challenge_guard_insert
before insert on public.courses
for each row execute function public.guard_challenge_course();
create trigger courses_challenge_guard_update
before update of is_challenge, qualifying_exam_id, qualifying_percent, teacher_id on public.courses
for each row execute function public.guard_challenge_course();

-- Teacher submissions use the same review workflow as ordinary courses.
create or replace function public.teacher_create_challenge_course_request(
  p_title text,
  p_description text,
  p_cover_url text,
  p_subject text,
  p_grade smallint,
  p_qualifying_exam uuid,
  p_qualifying_percent smallint
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_course uuid;
begin
  if v_user is null then raise exception 'not_authenticated' using errcode = '28000'; end if;
  if not exists (select 1 from public.profiles where id = v_user and role = 'teacher') then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if char_length(trim(coalesce(p_title, ''))) < 3 then raise exception 'title_required' using errcode = '22023'; end if;
  if char_length(trim(coalesce(p_subject, ''))) < 2 then raise exception 'subject_required' using errcode = '22023'; end if;
  if p_qualifying_percent is null or p_qualifying_percent not between 1 and 100 then raise exception 'invalid_qualifying_percent' using errcode = '22023'; end if;
  if not exists (
    select 1 from public.exams e
    join public.courses c on c.id = e.course_id
    where e.id = p_qualifying_exam and c.teacher_id = v_user
      and e.is_published and e.question_count > 0 and e.approval_status = 'approved'
  ) then raise exception 'qualifying_exam_unavailable' using errcode = '22023'; end if;

  -- Challenge courses are published immediately and do not enter admin review.
  perform set_config('app.course_review', '1', true);
  insert into public.courses (
    title, description, cover_url, teacher_id, subject, grade,
    is_published, approval_status, submitted_at, is_challenge, qualifying_exam_id, qualifying_percent
  ) values (
    trim(p_title), nullif(trim(coalesce(p_description, '')), ''), nullif(trim(coalesce(p_cover_url, '')), ''),
    v_user, trim(p_subject), p_grade, true, 'approved', now(), true, p_qualifying_exam, p_qualifying_percent
  ) returning id into v_course;

  return v_course;
end;
$$;

revoke all on function public.teacher_create_challenge_course_request(text, text, text, text, smallint, uuid, smallint) from public, anon;
grant execute on function public.teacher_create_challenge_course_request(text, text, text, text, smallint, uuid, smallint) to authenticated;

-- Hide challenge courses from public visitors and expose their metadata only to qualified students/staff.
create or replace function public.get_public_courses()
returns table (
  id uuid, title text, description text, cover_url text, grade smallint, price numeric,
  teacher_id uuid, teacher_name text, sections_count bigint, lessons_count bigint
)
language sql
security definer
stable
set search_path = public
as $$
  select c.id, c.title, c.description, c.cover_url, c.grade, c.price, c.teacher_id,
         (select p.full_name from public.profiles p where p.id = c.teacher_id),
         (select count(*) from public.course_sections s where s.course_id = c.id),
         (select count(*) from public.lessons l where l.course_id = c.id)
  from public.courses c
  where c.is_published and not c.is_challenge
  order by c.created_at desc, c.id;
$$;

create or replace function public.get_public_course(p_course uuid)
returns json
language sql
security definer
stable
set search_path = public
as $$
  select json_build_object(
    'id', c.id,
    'title', c.title,
    'description', c.description,
    'cover_url', c.cover_url,
    'grade', c.grade,
    'price', c.price,
    'is_challenge', c.is_challenge,
    'qualifying_percent', case when c.is_challenge then c.qualifying_percent else null end,
    'qualifying_exam_title', case when c.is_challenge then (
      select e.title from public.exams e where e.id = c.qualifying_exam_id
    ) else null end,
    'teacher_name', (select p.full_name from public.profiles p where p.id = c.teacher_id),
    'sections', coalesce((
      select json_agg(
        json_build_object(
          'id', s.id,
          'title', s.title,
          'description', s.description,
          'items', coalesce((
            select json_agg(x.j order by x.position, x.kind_order)
            from (
              select l.position, 0 as kind_order,
                     json_build_object('type', l.kind, 'id', l.id, 'title', l.title) as j
              from public.lessons l where l.section_id = s.id
              union all
              select e.position, 1 as kind_order,
                     json_build_object('type', 'exam', 'id', e.id, 'title', e.title,
                                       'questions', e.question_count, 'minutes', e.duration_minutes) as j
              from public.exams e
              where e.section_id = s.id and e.is_published and e.question_count > 0
            ) x
          ), '[]'::json)
        ) order by s.position, s.created_at, s.id
      ) from public.course_sections s where s.course_id = c.id
    ), '[]'::json)
  )
  from public.courses c
  where c.id = p_course and c.is_published and public.can_access_course_challenge(c.id);
$$;

revoke all on function public.get_public_courses() from public;
grant execute on function public.get_public_courses() to anon, authenticated;
revoke all on function public.get_public_course(uuid) from public;
grant execute on function public.get_public_course(uuid) to anon, authenticated;

drop policy if exists "courses read" on public.courses;
create policy "courses read" on public.courses for select
using (
  teacher_id = (select auth.uid())
  or (select public.is_admin())
  or (select public.can_manage_course_content())
  or (is_published and public.can_access_course_challenge(id))
);

-- Enforce qualification on free sign-up and paid checkout (the checkout transaction rolls back on failure).
drop policy if exists "enrollments insert free" on public.enrollments;
create policy "enrollments insert free" on public.enrollments for insert
with check (
  user_id = (select auth.uid())
  and exists (
    select 1 from public.courses c
    where c.id = course_id and c.is_published and c.price = 0
      and public.can_access_course_challenge(c.id)
  )
);

create or replace function public.guard_challenge_course_enrollment()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is not null and not public.can_access_course_challenge(new.course_id) then
    raise exception 'challenge_qualification_not_met' using errcode = '42501';
  end if;
  return new;
end;
$$;

drop trigger if exists enrollments_challenge_guard_insert on public.enrollments;
drop trigger if exists enrollments_challenge_guard_update on public.enrollments;
create trigger enrollments_challenge_guard_insert
before insert on public.enrollments
for each row execute function public.guard_challenge_course_enrollment();
create trigger enrollments_challenge_guard_update
before update of course_id, user_id on public.enrollments
for each row execute function public.guard_challenge_course_enrollment();

-- Automatically enroll qualified students so the challenge appears as an active course.
create or replace function public.auto_enroll_challenge_students()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_table_name = 'courses' then
    if not new.is_challenge or not new.is_published or new.approval_status <> 'approved' then
      return new;
    end if;

    insert into public.enrollments (user_id, course_id)
    select distinct a.user_id, new.id
    from public.exam_attempts a
    where a.exam_id = new.qualifying_exam_id
      and a.submitted_at is not null
      and not coalesce(a.essay_pending, false)
      and a.percent >= new.qualifying_percent
    on conflict (user_id, course_id) do nothing;
    return new;
  end if;

  if new.submitted_at is null or coalesce(new.essay_pending, false) or new.percent is null then
    return new;
  end if;

  insert into public.enrollments (user_id, course_id)
  select new.user_id, c.id
  from public.courses c
  where c.is_challenge and c.is_published and c.approval_status = 'approved'
    and c.qualifying_exam_id = new.exam_id and new.percent >= c.qualifying_percent
  on conflict (user_id, course_id) do nothing;
  return new;
end;
$$;

revoke all on function public.auto_enroll_challenge_students() from public, anon, authenticated;
drop trigger if exists courses_auto_enroll_challenge_insert on public.courses;
drop trigger if exists courses_auto_enroll_challenge_update on public.courses;
drop trigger if exists attempts_auto_enroll_challenge_insert on public.exam_attempts;
drop trigger if exists attempts_auto_enroll_challenge_update on public.exam_attempts;
create trigger courses_auto_enroll_challenge_insert
after insert on public.courses
for each row execute function public.auto_enroll_challenge_students();
create trigger courses_auto_enroll_challenge_update
after update of is_published, approval_status, is_challenge, qualifying_exam_id, qualifying_percent on public.courses
for each row execute function public.auto_enroll_challenge_students();
create trigger attempts_auto_enroll_challenge_insert
after insert on public.exam_attempts
for each row execute function public.auto_enroll_challenge_students();
create trigger attempts_auto_enroll_challenge_update
after update of submitted_at, percent, essay_pending on public.exam_attempts
for each row execute function public.auto_enroll_challenge_students();

-- Publish challenge courses already waiting in the old admin-review queue.
update public.courses
set approval_status = 'approved', is_published = true, approval_note = null,
    reviewed_at = null, reviewed_by = null
where is_challenge and approval_status in ('draft', 'pending');

-- Backfill students who already qualified before this migration or course publication.
insert into public.enrollments (user_id, course_id)
select distinct a.user_id, c.id
from public.courses c
join public.exam_attempts a on a.exam_id = c.qualifying_exam_id
where c.is_challenge and c.is_published and c.approval_status = 'approved'
  and a.submitted_at is not null
  and not coalesce(a.essay_pending, false)
  and a.percent >= c.qualifying_percent
on conflict (user_id, course_id) do nothing;

-- Enrollment alone must not reveal a challenge exam if access was granted before its gate was set.
drop policy if exists "exams read" on public.exams;
create policy "exams read" on public.exams for select to authenticated
using (
  (select public.is_admin())
  or ((select public.can_manage_course_content()) and course_id is not null)
  or (is_published and (
    course_id is null
    or (public.can_access_course_challenge(course_id) and exists (
      select 1 from public.enrollments en
      where en.course_id = exams.course_id and en.user_id = (select auth.uid())
    ))
  ) and public.is_exam_unlocked(exams.id))
);
