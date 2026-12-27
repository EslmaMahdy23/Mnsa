-- Teacher exam analytics. Run in Supabase SQL Editor after the exam schema migrations.
-- The RPC only returns data for exams in courses owned by the signed-in teacher.

create or replace function public.teacher_exam_analytics(p_exam uuid default null)
returns jsonb
language plpgsql
security definer
stable
set search_path = public, pg_temp
as $$
declare
  v_user uuid := auth.uid();
  v_exam public.exams%rowtype;
  v_result jsonb;
begin
  if v_user is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;
  if not exists (
    select 1 from public.profiles p where p.id = v_user and p.role = 'teacher'
  ) then
    raise exception 'teacher_only' using errcode = '42501';
  end if;

  if p_exam is not null then
    select e.* into v_exam
    from public.exams e
    join public.courses c on c.id = e.course_id
    where e.id = p_exam and c.teacher_id = v_user;
    if not found then
      raise exception 'exam_not_found' using errcode = 'P0002';
    end if;
  end if;

  select jsonb_build_object(
    'exams', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', e.id,
        'title', e.title,
        'course_id', c.id,
        'course_title', c.title,
        'is_published', e.is_published,
        'total_points', e.total_points,
        'pass_percent', e.pass_percent,
        'attempts', coalesce(a.attempts, 0),
        'submitted', coalesce(a.submitted, 0),
        'average_percent', a.average_percent,
        'pass_count', coalesce(a.pass_count, 0)
      ) order by c.title, e.created_at desc, e.title)
      from public.exams e
      join public.courses c on c.id = e.course_id and c.teacher_id = v_user
      left join lateral (
        select count(*)::int as attempts,
          count(*) filter (where submitted_at is not null)::int as submitted,
          round(avg(percent) filter (where submitted_at is not null), 1) as average_percent,
          count(*) filter (where submitted_at is not null and passed is true)::int as pass_count
        from public.exam_attempts att
        where att.exam_id = e.id
      ) a on true
    ), '[]'::jsonb),
    'selected', case when p_exam is null then null else (
      select jsonb_build_object(
        'id', e.id,
        'title', e.title,
        'course_title', c.title,
        'total_points', e.total_points,
        'pass_percent', e.pass_percent,
        'enrolled_count', (select count(*)::int from public.enrollments en where en.course_id = c.id),
        'attempts', stats.attempts,
        'submitted', stats.submitted,
        'in_progress', stats.in_progress,
        'not_started', greatest((select count(*)::int from public.enrollments en where en.course_id = c.id) - stats.attempts, 0),
        'passed', stats.passed,
        'failed', stats.failed,
        'pass_rate', case when stats.submitted = 0 then null else round(stats.passed * 100.0 / stats.submitted, 1) end,
        'average_percent', stats.average_percent,
        'median_percent', stats.median_percent,
        'highest_percent', stats.highest_percent,
        'lowest_percent', stats.lowest_percent,
        'score_bands', bands.items,
        'questions', questions.items,
        'recent_results', recent.items
      )
      from public.exams e
      join public.courses c on c.id = e.course_id and c.teacher_id = v_user
      cross join lateral (
        select count(*)::int as attempts,
          count(*) filter (where att.submitted_at is not null)::int as submitted,
          count(*) filter (where att.submitted_at is null)::int as in_progress,
          count(*) filter (where att.submitted_at is not null and att.passed is true)::int as passed,
          count(*) filter (where att.submitted_at is not null and att.passed is false)::int as failed,
          round(avg(att.percent) filter (where att.submitted_at is not null), 1) as average_percent,
          percentile_cont(0.5) within group (order by att.percent) filter (where att.submitted_at is not null) as median_percent,
          max(att.percent) filter (where att.submitted_at is not null) as highest_percent,
          min(att.percent) filter (where att.submitted_at is not null) as lowest_percent
        from public.exam_attempts att where att.exam_id = e.id
      ) stats
      cross join lateral (
        select coalesce(jsonb_agg(jsonb_build_object('label', b.label, 'count', b.amount) order by b.ord), '[]'::jsonb) as items
        from (
          select 1 as ord, 'أقل من 50%'::text as label, count(*) filter (where att.percent < 50)::int as amount from public.exam_attempts att where att.exam_id=e.id and att.submitted_at is not null
          union all select 2, '50–69%', count(*) filter (where att.percent between 50 and 69)::int from public.exam_attempts att where att.exam_id=e.id and att.submitted_at is not null
          union all select 3, '70–84%', count(*) filter (where att.percent between 70 and 84)::int from public.exam_attempts att where att.exam_id=e.id and att.submitted_at is not null
          union all select 4, '85–100%', count(*) filter (where att.percent between 85 and 100)::int from public.exam_attempts att where att.exam_id=e.id and att.submitted_at is not null
        ) b
      ) bands
      cross join lateral (
        with saved as (
          select item->>'id' as question_id,
            min(q.ordinality)::int as position,
            item->>'body' as body,
            coalesce(item->>'question_type', 'choice') as question_type,
            nullif(item->>'points', '')::numeric as points,
            item->>'correct_index' as correct_index,
            d.answers->>(item->>'id') as answer
          from public.exam_attempts att
          join public.exam_attempt_details d on d.attempt_id = att.id
          cross join lateral jsonb_array_elements(d.snapshot) with ordinality as q(item, ordinality)
          where att.exam_id = e.id and att.submitted_at is not null
          group by item->>'id', item->>'body', coalesce(item->>'question_type', 'choice'),
            nullif(item->>'points', '')::numeric, item->>'correct_index', d.answers->>(item->>'id')
        ), saved_stats as (
          select question_id, min(position) as position, body, question_type, points,
            count(*)::int as attempts_seen,
            count(*) filter (where answer is not null)::int as answered,
            count(*) filter (where answer = correct_index)::int as correct,
            count(*) filter (where answer is not null and answer <> correct_index)::int as wrong
          from saved group by question_id, body, question_type, points
        ), all_questions as (
          select question_id as id, position, body, question_type, points,
            answered, correct, wrong, greatest(attempts_seen - answered, 0) as skipped,
            case when answered = 0 then null else round(correct * 100.0 / answered, 1) end as accuracy
          from saved_stats
          union all
          select q.id::text, q.position, q.body, q.question_type, q.points::numeric,
            0, 0, 0, 0, null::numeric
          from public.exam_questions q
          where q.exam_id = e.id and not exists (
            select 1 from saved_stats ss where ss.question_id = q.id::text
          )
        )
        select coalesce(jsonb_agg(jsonb_build_object(
          'id', aq.id, 'position', aq.position, 'body', aq.body,
          'question_type', aq.question_type, 'points', aq.points,
          'answered', aq.answered, 'wrong', aq.wrong,
          'correct', aq.correct, 'skipped', aq.skipped, 'accuracy', aq.accuracy
        ) order by aq.position, aq.id), '[]'::jsonb) as items
        from all_questions aq
      ) questions
      cross join lateral (
        select coalesce(jsonb_agg(jsonb_build_object(
          'student_name', coalesce(nullif(btrim(p.full_name), ''), 'طالب'),
          'score', att.score, 'total', att.total, 'percent', att.percent,
          'passed', att.passed, 'submitted_at', att.submitted_at,
          'essay_pending', coalesce(att.essay_pending, false)
        ) order by att.submitted_at desc), '[]'::jsonb) as items
        from (
          select * from public.exam_attempts x
          where x.exam_id = e.id and x.submitted_at is not null
          order by x.submitted_at desc limit 30
        ) att
        join public.profiles p on p.id = att.user_id
      ) recent
      where e.id = p_exam
    ) end
  ) into v_result;
  return v_result;
end;
$$;

revoke all on function public.teacher_exam_analytics(uuid) from public, anon;
grant execute on function public.teacher_exam_analytics(uuid) to authenticated;

