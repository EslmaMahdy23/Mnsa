-- Safely finish required student fields after a first Google sign-in.
-- Run in Supabase SQL Editor after profile migrations 03_profile_fields.sql and 04_profile_edit.sql.

create or replace function public.complete_google_student_profile(
  p_full_name text,
  p_phone text,
  p_parent_phone text,
  p_grade smallint
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_role text;
  v_existing_name text;
  v_existing_phone text;
  v_existing_parent_phone text;
  v_existing_grade smallint;
  v_name text := nullif(trim(p_full_name), '');
  v_phone text := nullif(trim(p_phone), '');
  v_parent_phone text := nullif(trim(p_parent_phone), '');
  v_grade smallint := p_grade;
begin
  if v_user is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  if v_name is null or array_length(regexp_split_to_array(v_name, '[[:space:]]+'), 1) < 4 then
    raise exception 'invalid_full_name' using errcode = '22023';
  end if;
  if v_phone is null or v_phone !~ '^01[0125][0-9]{8}$'
     or v_parent_phone is null or v_parent_phone !~ '^01[0125][0-9]{8}$' then
    raise exception 'invalid_egyptian_phone' using errcode = '22023';
  end if;
  if v_grade is null or v_grade not between 1 and 9 then
    raise exception 'invalid_grade' using errcode = '22023';
  end if;

  select p.role, p.full_name, p.phone, p.parent_phone, p.grade
    into v_role, v_existing_name, v_existing_phone, v_existing_parent_phone, v_existing_grade
  from public.profiles p
  where p.id = v_user
  for update;

  if not found then
    raise exception 'profile_not_found' using errcode = 'P0002';
  end if;
  if v_role <> 'student' then
    raise exception 'student_profile_only' using errcode = '42501';
  end if;

  v_phone := coalesce(v_existing_phone, v_phone);
  v_parent_phone := coalesce(v_existing_parent_phone, v_parent_phone);
  v_grade := coalesce(v_existing_grade, v_grade);
  if v_phone = v_parent_phone then
    raise exception 'parent_phone_must_differ' using errcode = '22023';
  end if;

  update public.profiles
  set full_name = coalesce(nullif(trim(v_existing_name), ''), v_name),
      phone = v_phone,
      parent_phone = v_parent_phone,
      grade = v_grade
  where id = v_user and role = 'student';
end;
$$;

revoke all on function public.complete_google_student_profile(text, text, text, smallint) from public, anon;
grant execute on function public.complete_google_student_profile(text, text, text, smallint) to authenticated;
