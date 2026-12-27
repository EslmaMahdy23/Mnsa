-- Parent portal lookup by the guardian and student's registered Egyptian phones.
-- Run after _parent_report.sql and _parent_report_period.sql.
-- The phone pair is verified in the database; no teacher-generated link is required.

create table if not exists public.parent_report_lookup_attempts (
  ip_hash text primary key,
  window_started_at timestamptz not null default now(),
  attempts integer not null default 0
);

alter table public.parent_report_lookup_attempts enable row level security;
revoke all on table public.parent_report_lookup_attempts from public, anon, authenticated;

drop function if exists public.lookup_parent_report(text, text);
create function public.lookup_parent_report(p_parent_phone text, p_student_phone text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_headers jsonb;
  v_ip text;
  v_ip_hash text;
  v_attempts integer;
  v_parent_phone text;
  v_student_phone text;
  v_student uuid;
  v_today date;
  v_term_from date;
  v_start timestamptz;
  v_end timestamptz;
  v_full_name text;
  v_first_name text;
  v_last_login timestamptz;
  v_matches integer;
  v_report jsonb;
begin
  v_parent_phone := regexp_replace(coalesce(p_parent_phone, ''), '\D', '', 'g');
  v_student_phone := regexp_replace(coalesce(p_student_phone, ''), '\D', '', 'g');
  if left(v_parent_phone, 2) = '20' then v_parent_phone := '0' || substring(v_parent_phone from 3); end if;
  if left(v_student_phone, 2) = '20' then v_student_phone := '0' || substring(v_student_phone from 3); end if;

  v_headers := coalesce(nullif(current_setting('request.headers', true), '')::jsonb, '{}'::jsonb);
  v_ip := coalesce(
    nullif(split_part(coalesce(v_headers->>'x-forwarded-for', ''), ',', 1), ''),
    nullif(v_headers->>'x-real-ip', ''),
    nullif(v_headers->>'cf-connecting-ip', ''),
    'unknown'
  );
  if v_ip = 'unknown' then
    v_ip := 'phone-pair:' || v_parent_phone || ':' || v_student_phone;
  end if;
  v_ip_hash := encode(sha256(convert_to(v_ip, 'UTF8')), 'hex');

  insert into public.parent_report_lookup_attempts(ip_hash, window_started_at, attempts)
  values (v_ip_hash, now(), 1)
  on conflict (ip_hash) do update
    set window_started_at = case
          when now() - public.parent_report_lookup_attempts.window_started_at >= interval '15 minutes' then now()
          else public.parent_report_lookup_attempts.window_started_at end,
        attempts = case
          when now() - public.parent_report_lookup_attempts.window_started_at >= interval '15 minutes' then 1
          else public.parent_report_lookup_attempts.attempts + 1 end
  returning attempts into v_attempts;

  if random() < 0.01 then
    delete from public.parent_report_lookup_attempts
    where window_started_at < now() - interval '1 day';
  end if;
  if v_attempts > 10 then return null; end if;

  if v_parent_phone !~ '^01[0125][0-9]{8}$' or v_student_phone !~ '^01[0125][0-9]{8}$' then
    return null;
  end if;

  select student.id, count(*) over()::integer into v_student, v_matches
  from public.profiles student
  where student.role = 'student'
    and regexp_replace(regexp_replace(coalesce(student.phone, ''), '\D', '', 'g'), '^20', '0') = v_student_phone
    and regexp_replace(regexp_replace(coalesce(student.parent_phone, ''), '\D', '', 'g'), '^20', '0') = v_parent_phone
  limit 1;

  if v_matches is distinct from 1 then return null; end if;

  v_today := (now() at time zone 'Africa/Cairo')::date;
  v_term_from := case
    when extract(month from v_today) >= 9 then make_date(extract(year from v_today)::integer, 9, 1)
    when extract(month from v_today) = 1 then make_date(extract(year from v_today)::integer - 1, 9, 1)
    else make_date(extract(year from v_today)::integer, 2, 1)
  end;
  v_start := v_term_from::timestamp at time zone 'Africa/Cairo';
  v_end := (v_today + 1)::timestamp at time zone 'Africa/Cairo';

  select p.full_name into v_full_name from public.profiles p where p.id = v_student;
  v_first_name := split_part(trim(coalesce(v_full_name, '')), ' ', 1);
  select case when u.last_sign_in_at >= v_start and u.last_sign_in_at < v_end
    then u.last_sign_in_at else null end
    into v_last_login from auth.users u where u.id = v_student;

  select jsonb_build_object(
    'student_first_name', coalesce(nullif(v_first_name, ''), 'الطالب'),
    'period_from', v_term_from,
    'period_to', v_today,
    'last_login_at', v_last_login,
    'exam_summary', (
      select jsonb_build_object(
        'submitted_exams', count(*)::integer,
        'graded_exams', count(*) filter (where not coalesce(a.essay_pending, false) and a.percent is not null)::integer,
        'pending_exams', count(*) filter (where a.essay_pending)::integer,
        'average_percent', round(avg(a.percent) filter (where not coalesce(a.essay_pending, false) and a.percent is not null))::integer
      )
      from public.exam_attempts a
      where a.user_id = v_student and a.submitted_at >= v_start and a.submitted_at < v_end
    ),
    'courses', coalesce((
      select jsonb_agg(jsonb_build_object(
        'course_id', c.id,
        'course_title', c.title,
        'completed_items', stats.completed_items,
        'total_items', stats.total_items,
        'progress_percent', case when stats.total_items > 0
          then least(100, round(stats.completed_items * 100.0 / stats.total_items)::integer)
          else 0 end
      ) order by c.title)
      from public.enrollments en
      join public.courses c on c.id = en.course_id
      cross join lateral (
        select
          (select count(*)::integer from public.lessons l where l.course_id = c.id)
          + (select count(*)::integer from public.exams e where e.course_id = c.id and e.is_published and e.question_count > 0)
            as total_items,
          (select count(*)::integer from public.lesson_progress lp
             join public.lessons l on l.id = lp.lesson_id
            where lp.user_id = v_student and l.course_id = c.id)
          + (select count(*)::integer from public.exam_attempts a
               join public.exams e on e.id = a.exam_id
              where a.user_id = v_student and e.course_id = c.id
                and e.is_published and e.question_count > 0 and a.submitted_at is not null)
            as completed_items
      ) stats
      where en.user_id = v_student
    ), '[]'::jsonb),
    'exam_results', coalesce((
      select jsonb_agg(jsonb_build_object(
        'exam_title', coalesce(e.title, a.exam_title),
        'course_title', c.title,
        'score', case when a.essay_pending then null else a.score end,
        'total', a.total,
        'percent', case when a.essay_pending then null else a.percent end,
        'pending_review', a.essay_pending,
        'question_count', coalesce(jsonb_array_length(d.snapshot), e.question_count),
        'submitted_at', a.submitted_at
      ) order by a.submitted_at desc)
      from (
        select ea.* from public.exam_attempts ea
        where ea.user_id = v_student and ea.submitted_at >= v_start and ea.submitted_at < v_end
        order by ea.submitted_at desc
      ) a
      left join public.exams e on e.id = a.exam_id
      left join public.courses c on c.id = e.course_id
      left join public.exam_attempt_details d on d.attempt_id = a.id
    ), '[]'::jsonb),
    'activity', jsonb_build_object(
      'last_activity_at', (
        select max(activity.activity_at)
        from (
          select lp.completed_at as activity_at from public.lesson_progress lp
          where lp.user_id = v_student and lp.completed_at >= v_start and lp.completed_at < v_end
          union all
          select a.started_at from public.exam_attempts a
          where a.user_id = v_student and a.started_at >= v_start and a.started_at < v_end
          union all
          select a.submitted_at from public.exam_attempts a
          where a.user_id = v_student and a.submitted_at >= v_start and a.submitted_at < v_end
        ) activity
      ),
      'completed_lessons', (select count(*)::integer from public.lesson_progress lp
        where lp.user_id = v_student and lp.completed_at >= v_start and lp.completed_at < v_end),
      'started_exams', (select count(*)::integer from public.exam_attempts a
        where a.user_id = v_student and a.started_at >= v_start and a.started_at < v_end),
      'submitted_exams', (select count(*)::integer from public.exam_attempts a
        where a.user_id = v_student and a.submitted_at >= v_start and a.submitted_at < v_end)
    )
  ) into v_report;

  return v_report;
end;
$$;

revoke all on function public.lookup_parent_report(text, text) from public, authenticated;
grant execute on function public.lookup_parent_report(text, text) to anon;
