-- Add actionable approval and support counts to the admin home dashboard.
-- Run after the course, exam, teacher-application, and support migrations.

create or replace function public.admin_stats()
returns json
language plpgsql security definer stable set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'not allowed' using errcode = '42501';
  end if;

  return json_build_object(
    'students', (select count(*) from public.profiles where role = 'student'),
    'teachers', (select count(*) from public.profiles where role = 'teacher'),
    'admins', (select count(*) from public.profiles where role = 'admin'),
    'courses', (select count(*) from public.courses),
    'published', (select count(*) from public.courses where is_published),
    'lessons', (select count(*) from public.lessons),
    'enrollments', (select count(*) from public.enrollments),
    'pending_topups', (select count(*) from public.wallet_topups where status = 'pending'),
    'pending_course_requests', (select count(*) from public.courses where approval_status = 'pending'),
    'pending_exam_requests', (select count(*) from public.exams where approval_status = 'pending'),
    'pending_teacher_applications', (select count(*) from public.teacher_applications where status = 'pending'),
    'open_support_tickets', (select count(*) from public.support_tickets where status <> 'closed')
  );
end;
$$;

revoke all on function public.admin_stats() from public, anon;
grant execute on function public.admin_stats() to authenticated;
