-- Repair free course checkout and anonymous parent report lookup privileges.
-- Run after 85_teacher_course_revenue.sql, 92_qualification_challenge_courses.sql,
-- 95_course_formats.sql, and _parent_report_phone_lookup.sql.

create or replace function public.purchase_course_with_code(p_course uuid, p_code text default null)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_user uuid := auth.uid();
  v_course public.courses%rowtype;
  v_code public.course_promo_codes%rowtype;
  v_code_text text := upper(trim(coalesce(p_code, '')));
  v_discount numeric(10,2) := 0;
  v_total numeric(10,2);
  v_balance numeric(10,2);
  v_serial bigint;
  v_invoice uuid;
  v_invoice_no text;
  v_payment_method text := 'wallet';
  v_platform_percent numeric(5,2);
  v_teacher_percent numeric(5,2);
  v_teacher_amount numeric(10,2);
  v_platform_amount numeric(10,2);
begin
  if v_user is null then raise exception 'not authenticated' using errcode = '28000'; end if;

  select * into v_course
  from public.courses
  where id = p_course and is_published
  for share;
  if not found then raise exception 'course not found' using errcode = 'P0002'; end if;
  if not public.can_access_course_challenge(p_course) then
    raise exception 'challenge qualification not met' using errcode = '42501';
  end if;

  if exists (select 1 from public.enrollments where user_id = v_user and course_id = p_course) then
    raise exception 'already enrolled' using errcode = '23505';
  end if;

  if v_code_text <> '' then
    select * into v_code from public.course_promo_codes where code = v_code_text for update;
    if not found or v_code.course_id <> p_course or not v_code.is_active
       or (v_code.expires_at is not null and v_code.expires_at <= now())
       or (v_code.max_uses is not null and v_code.used_count >= v_code.max_uses)
       or exists (select 1 from public.course_promo_redemptions r where r.promo_code_id = v_code.id and r.user_id = v_user) then
      raise exception 'promo code invalid or unavailable' using errcode = '22023';
    end if;
    if v_code.discount_type = 'activation' then
      v_discount := v_course.price;
      v_payment_method := 'activation_code';
    elsif v_code.discount_type = 'percent' then
      v_discount := round(v_course.price * v_code.discount_value / 100, 2);
    else
      v_discount := least(v_course.price, v_code.discount_value);
    end if;
  end if;

  v_total := greatest(0, v_course.price - v_discount);
  select balance into v_balance from public.profiles where id = v_user for update;
  if not found then raise exception 'profile not found' using errcode = 'P0002'; end if;

  if exists (select 1 from public.enrollments where user_id = v_user and course_id = p_course) then
    raise exception 'already enrolled' using errcode = '23505';
  end if;
  if v_total > 0 and v_balance < v_total then
    raise exception 'insufficient balance' using errcode = 'EH001';
  end if;
  if v_total > 0 then
    update public.profiles set balance = balance - v_total where id = v_user;
  end if;

  v_serial := nextval('public.invoice_serial_seq');
  v_invoice_no := 'EH-' || to_char(timezone('Africa/Cairo', now()), 'YYMM') || '-' || lpad(v_serial::text, 5, '0');
  insert into public.invoices (serial, invoice_no, user_id, total, payment_method, original_total, discount_amount, promo_code)
  values (v_serial, v_invoice_no, v_user, v_total, v_payment_method, v_course.price, v_discount, nullif(v_code_text, ''))
  returning id into v_invoice;

  insert into public.invoice_items (invoice_id, user_id, course_id, course_title, price, original_price, discount_amount)
  values (v_invoice, v_user, v_course.id, v_course.title, v_total, v_course.price, v_discount);

  if v_total > 0 then
    insert into public.wallet_transactions (user_id, amount, kind, note, created_by)
    values (v_user, -v_total, 'purchase', 'اشتراك في كورس: ' || v_course.title ||
      case when v_code_text <> '' then ' (كود ' || v_code_text || ')' else '' end, v_user);
  end if;

  insert into public.enrollments (user_id, course_id, invoice_id)
  values (v_user, v_course.id, v_invoice);

  select platform_percent into v_platform_percent
  from public.platform_revenue_settings where id = 1;
  v_platform_percent := coalesce(v_platform_percent, 20);

  if v_course.teacher_id is null then
    v_teacher_percent := 0;
    v_teacher_amount := 0;
    v_platform_percent := 100;
    v_platform_amount := v_total;
  else
    v_teacher_percent := 100 - v_platform_percent;
    v_teacher_amount := round(v_total * v_teacher_percent / 100, 2);
    v_platform_amount := v_total - v_teacher_amount;
  end if;

  insert into public.course_sales (
    invoice_id, course_id, teacher_id, invoice_no, course_title,
    original_amount, discount_amount, amount_paid,
    teacher_percent, teacher_amount, platform_percent, platform_amount
  ) values (
    v_invoice, v_course.id, v_course.teacher_id, v_invoice_no, v_course.title,
    v_course.price, v_discount, v_total,
    v_teacher_percent, v_teacher_amount, v_platform_percent, v_platform_amount
  );

  if v_code_text <> '' then
    insert into public.course_promo_redemptions (promo_code_id, user_id, course_id, invoice_id)
    values (v_code.id, v_user, v_course.id, v_invoice);
    update public.course_promo_codes set used_count = used_count + 1 where id = v_code.id;
  end if;

  return jsonb_build_object(
    'invoice_id', v_invoice, 'invoice_no', v_invoice_no, 'total', v_total,
    'discount', v_discount, 'payment_method', v_payment_method, 'course_title', v_course.title
  );
end;
$$;

revoke all on function public.purchase_course_with_code(uuid, text) from public, anon;
grant execute on function public.purchase_course_with_code(uuid, text) to authenticated;

-- Keep the RPC anonymous, but run it as the database owner so its rate-limit table
-- remains inaccessible directly to browsers while the function can update it.
alter function public.lookup_parent_report(text, text) owner to postgres;
grant usage on schema public, auth to postgres;
grant select on public.profiles, public.enrollments, public.courses, public.lessons,
  public.lesson_progress, public.exams, public.exam_attempts, public.exam_attempt_details to postgres;
grant select, insert, update, delete on public.parent_report_lookup_attempts to postgres;
revoke all on table public.parent_report_lookup_attempts from public, anon, authenticated;
revoke all on function public.lookup_parent_report(text, text) from public, authenticated;
grant execute on function public.lookup_parent_report(text, text) to anon;
