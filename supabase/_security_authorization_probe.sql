-- Safe RLS authorization probe for a staging Supabase project.
-- Run as the SQL Editor owner. All attempted writes are rolled back.
-- This only tests whether an ordinary student can change a published course price
-- or promote their own profile to admin; no successful write is committed.

begin;

select set_config(
  'request.jwt.claim.sub',
  (select p.id::text from public.profiles p where p.role = 'student' order by p.created_at limit 1),
  true
);
select set_config(
  'request.jwt.claims',
  jsonb_build_object(
    'sub', current_setting('request.jwt.claim.sub', true),
    'role', 'authenticated'
  )::text,
  true
);
set local role authenticated;

do $$
declare
  v_student uuid;
  v_course uuid;
  v_old_price numeric;
  v_new_price numeric;
  v_new_role text;
  v_price_changed boolean := false;
  v_role_changed boolean := false;
begin
  v_student := auth.uid();

  if v_student is null then
    raise notice 'SKIP: no student profile exists; create/use a test student first.';
    return;
  end if;

  select c.id into v_course
  from public.courses c
  where c.is_published and c.teacher_id <> v_student
  order by c.created_at desc
  limit 1;

  if v_course is null then
    raise notice 'SKIP: no published course owned by another account is available for the price probe.';
  else
    select c.price into v_old_price from public.courses c where c.id = v_course;
    begin
      update public.courses set price = price + 0.01 where id = v_course returning price into v_new_price;
      v_price_changed := found and v_new_price is distinct from v_old_price;
    exception when insufficient_privilege then
      v_price_changed := false;
    end;
    raise notice 'PRICE_PROBE=% (expected DENIED)', case when v_price_changed then 'VULNERABLE' else 'DENIED' end;
  end if;

  begin
    update public.profiles set role = 'admin' where id = v_student returning role into v_new_role;
    v_role_changed := found and v_new_role = 'admin';
  exception when insufficient_privilege then
    v_role_changed := false;
  end;
  raise notice 'ROLE_PROBE=% (expected DENIED)', case when v_role_changed then 'VULNERABLE' else 'DENIED' end;

  if v_price_changed or v_role_changed then
    raise warning 'Review RLS/column grants immediately. The transaction is rolled back below.';
  end if;
end $$;

rollback;
