-- Reliable essay review for teachers, assigned graders, and admins.
-- Run this in Supabase SQL Editor after the existing exam and grader migrations.

create or replace function public.admin_get_essay_attempt(p_attempt uuid)
returns json
language plpgsql
security definer
set search_path = public
as $$
declare
  v_role text;
  v_owner uuid;
  v_data json;
begin
  select role into v_role from public.profiles where id = auth.uid();
  if auth.uid() is null or not public.can_grade_exam_essays() then
    raise exception 'not allowed' using errcode = '42501';
  end if;

  select coalesce(c.teacher_id,e.created_by) into v_owner
  from public.exam_attempts a
  join public.exams e on e.id = a.exam_id
  left join public.courses c on c.id = e.course_id
  where a.id = p_attempt;

  if not public.is_admin() and not (
    (v_role = 'teacher' and v_owner = auth.uid())
    or (v_role = 'essay_grader' and exists (
      select 1 from public.teacher_exam_graders g
      where g.grader_id = auth.uid() and g.teacher_id = v_owner
    ))
  ) then
    raise exception 'not allowed' using errcode = '42501';
  end if;

  select json_build_object(
    'attempt_id', a.id,
    'exam_title', a.exam_title,
    'student_name', p.full_name,
    'student_grade', p.grade,
    'submitted_at', case when a.submitted_at is null then null else to_char(a.submitted_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') end,
    'questions', coalesce((
      select json_agg(json_build_object(
        'id', q.val->>'id',
        'body', q.val->>'body',
        'points', (q.val->>'points')::numeric,
        'answer', d.essay_answers->>(q.val->>'id'),
        'grade', d.essay_grades->(q.val->>'id')
      ) order by q.ord)
      from public.exam_attempt_details d,
        jsonb_array_elements(d.snapshot) with ordinality q(val,ord)
      where d.attempt_id = a.id and q.val->>'question_type' = 'essay'
    ), '[]'::json)
  ) into v_data
  from public.exam_attempts a
  join public.profiles p on p.id = a.user_id
  where a.id = p_attempt and a.submitted_at is not null and a.essay_pending;

  if v_data is null then raise exception 'essay attempt not pending' using errcode = 'P0002'; end if;
  return v_data;
end;
$$;

create or replace function public.admin_grade_exam_essays(p_attempt uuid, p_grades jsonb)
returns json
language plpgsql
security definer
set search_path = public
as $$
declare
  v_role text;
  v_owner uuid;
  v_att public.exam_attempts%rowtype;
  v_det public.exam_attempt_details%rowtype;
  v_exam public.exams%rowtype;
  v_question jsonb;
  v_grade jsonb;
  v_final jsonb := '{}'::jsonb;
  v_total numeric(9,2);
  v_score numeric(9,2);
  v_percent integer;
  v_passed boolean;
  v_essay_count integer;
begin
  select role into v_role from public.profiles where id = auth.uid();
  if auth.uid() is null or not public.can_grade_exam_essays() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if jsonb_typeof(p_grades) <> 'array' then raise exception 'bad grades' using errcode = '22023'; end if;

  select coalesce(c.teacher_id,e.created_by) into v_owner
  from public.exam_attempts a
  join public.exams e on e.id = a.exam_id
  left join public.courses c on c.id = e.course_id
  where a.id = p_attempt;
  if not public.is_admin() and not (
    (v_role = 'teacher' and v_owner = auth.uid())
    or (v_role = 'essay_grader' and exists (
      select 1 from public.teacher_exam_graders g
      where g.grader_id = auth.uid() and g.teacher_id = v_owner
    ))
  ) then
    raise exception 'not allowed' using errcode = '42501';
  end if;

  select * into v_att from public.exam_attempts where id = p_attempt for update;
  if not found or v_att.submitted_at is null or not v_att.essay_pending then
    raise exception 'essay attempt not pending' using errcode = '23505';
  end if;
  select * into v_det from public.exam_attempt_details where attempt_id = p_attempt for update;
  if not found then raise exception 'attempt details not found' using errcode = 'P0002'; end if;
  select * into v_exam from public.exams where id = v_att.exam_id;

  select count(*) into v_essay_count
  from jsonb_array_elements(v_det.snapshot) q(val) where q.val->>'question_type' = 'essay';
  if jsonb_array_length(p_grades) <> v_essay_count then raise exception 'unexpected essay grade count' using errcode = '22023'; end if;

  for v_question in
    select value from jsonb_array_elements(v_det.snapshot) where value->>'question_type' = 'essay'
  loop
    select value into v_grade from jsonb_array_elements(p_grades)
    where value->>'id' = v_question->>'id' limit 1;
    if v_grade is null or coalesce(v_grade->>'score','') !~ '^\d+(\.5)?$' then
      raise exception 'missing or invalid essay grade' using errcode = '22023';
    end if;
    if (v_grade->>'score')::numeric < 0 or (v_grade->>'score')::numeric > (v_question->>'points')::numeric then
      raise exception 'essay grade out of range' using errcode = '22023';
    end if;
    v_final := v_final || jsonb_build_object(
      v_question->>'id',
      jsonb_build_object(
        'score', (v_grade->>'score')::numeric,
        'feedback', nullif(trim(coalesce(v_grade->>'feedback','')), '')
      )
    );
  end loop;

  select coalesce(sum((value->>'points')::numeric),0) into v_total
  from jsonb_array_elements(v_det.snapshot);
  select coalesce(v_det.mcq_score,0) + coalesce(sum((value->>'score')::numeric),0) into v_score
  from jsonb_each(v_final);
  v_percent := case when v_total = 0 then 0 else round(v_score * 100.0 / v_total)::integer end;
  v_passed := v_percent >= coalesce(v_att.pass_percent_snapshot, v_exam.pass_percent, 50);

  update public.exam_attempt_details set essay_grades = v_final where attempt_id = p_attempt;
  update public.exam_attempts
  set essay_pending = false, score = v_score, total = v_total, percent = v_percent, passed = v_passed
  where id = p_attempt;

  insert into public.student_notifications(user_id,source_type,source_id,title,message,href)
  values(v_att.user_id,'exam_essay_review',v_att.id,'تم تصحيح الامتحان: '||v_att.exam_title,
    'ظهرت درجتك بعد مراجعة الإجابات المقالية.','/dashboard/profile')
  on conflict(user_id,source_type,source_id) do update set created_at = now(), read_at = null;

  return json_build_object('score',v_score,'total',v_total,'percent',v_percent,'passed',v_passed);
end;
$$;

revoke all on function public.admin_get_essay_attempt(uuid) from public, anon;
revoke all on function public.admin_grade_exam_essays(uuid,jsonb) from public, anon;
grant execute on function public.admin_get_essay_attempt(uuid) to authenticated;
grant execute on function public.admin_grade_exam_essays(uuid,jsonb) to authenticated;
