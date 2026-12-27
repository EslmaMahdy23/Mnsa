-- Public visitors can see and play only lessons that the course owner marked
-- as free previews. The RPC returns a single lesson's media fields after
-- checking publication and preview status; normal lesson reads remain protected.

alter table public.course_sections
  add column if not exists is_free_preview boolean not null default false;

create or replace function public.get_public_course(p_course uuid)
returns json
language sql security definer stable set search_path = public as $$
  select json_build_object(
    'id', c.id,
    'title', c.title,
    'description', c.description,
    'cover_url', c.cover_url,
    'grade', c.grade,
    'price', c.price,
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
                     json_build_object(
                       'type', l.kind, 'id', l.id, 'title', l.title,
                       'free_preview', (l.is_free_preview or s.is_free_preview)
                     ) as j
              from public.lessons l
              where l.section_id = s.id
              union all
              select e.position, 1 as kind_order,
                     json_build_object(
                       'type', 'exam', 'id', e.id, 'title', e.title,
                       'questions', e.question_count, 'minutes', e.duration_minutes,
                       'free_preview', false
                     ) as j
              from public.exams e
              where e.section_id = s.id and e.is_published and e.question_count > 0
            ) x
          ), '[]'::json)
        )
        order by s.position, s.created_at, s.id
      )
      from public.course_sections s
      where s.course_id = c.id
    ), '[]'::json)
  )
  from public.courses c
  where c.id = p_course and c.is_published;
$$;

create or replace function public.get_public_lesson_preview(p_lesson uuid)
returns jsonb
language sql security definer stable set search_path = public as $$
  select jsonb_build_object(
    'id', l.id,
    'title', l.title,
    'kind', l.kind,
    'video_url', l.video_url,
    'file_url', l.file_url
  )
  from public.lessons l
  join public.courses c on c.id = l.course_id
  where l.id = p_lesson
    and (l.is_free_preview is true or exists (
      select 1 from public.course_sections s
      where s.id = l.section_id and s.is_free_preview is true
    ))
    and l.kind in ('video', 'file')
    and c.is_published is true;
$$;

revoke all on function public.get_public_lesson_preview(uuid) from public;
grant execute on function public.get_public_lesson_preview(uuid) to anon, authenticated;

-- Permit generating a signed URL for a private PDF only while it is attached
-- to a published course lesson explicitly marked as a free preview.
create or replace function public.can_read_public_preview_pdf(p_name text)
returns boolean
language sql security definer stable set search_path = public as $$
  select exists (
    select 1
    from public.lessons l
    join public.courses c on c.id = l.course_id
    where l.file_url = p_name
      and l.kind = 'file'
      and (l.is_free_preview is true or exists (
        select 1 from public.course_sections s
        where s.id = l.section_id and s.is_free_preview is true
      ))
      and c.is_published is true
  );
$$;
revoke all on function public.can_read_public_preview_pdf(text) from public;
grant execute on function public.can_read_public_preview_pdf(text) to anon, authenticated;

-- Keep authenticated student lesson access consistent with the section-level
-- preview switch while preserving normal progression locks.
drop policy if exists "lessons read" on public.lessons;
create policy "lessons read" on public.lessons for select to authenticated
using (exists (
  select 1 from public.courses c
  left join public.course_sections s on s.id = lessons.section_id
  where c.id = lessons.course_id and (
    c.teacher_id = (select auth.uid()) or (select public.can_manage_course_content())
    or (c.is_published and public.is_lesson_unlocked(lessons.id)
      and (lessons.is_free_preview or coalesce(s.is_free_preview, false) or exists (
        select 1 from public.enrollments en
        where en.course_id = c.id and en.user_id = (select auth.uid())
      )))
  )
));

drop policy if exists "public free lesson preview pdf" on storage.objects;
create policy "public free lesson preview pdf" on storage.objects
  for select to anon
  using (
    bucket_id = 'course-pdfs'
    and public.can_read_public_preview_pdf(storage.objects.name)
  );
