-- Safe runtime error signals for the admin Platform Status page.
-- Run in Supabase SQL Editor after the existing project migrations.

create table if not exists public.platform_incidents (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  user_id uuid references public.profiles(id) on delete set null,
  event_type text not null check (event_type in ('supabase_failure','api_failure','browser_error','unhandled_rejection')),
  feature text not null check (feature in ('courses','lessons','exams','files','wallet','auth','certificates','support','profile','admin','forum','schedules','study_plan','parent_reports','notifications','other')),
  error_code text,
  http_status smallint check (http_status between 400 and 599)
);

create index if not exists platform_incidents_created_at_idx
  on public.platform_incidents(created_at desc);
create index if not exists platform_incidents_feature_created_idx
  on public.platform_incidents(feature, created_at desc);

alter table public.platform_incidents enable row level security;
revoke all on public.platform_incidents from public, anon, authenticated;
grant select on public.platform_incidents to authenticated;
drop policy if exists "admins read platform incidents" on public.platform_incidents;
create policy "admins read platform incidents" on public.platform_incidents
  for select to authenticated using (public.is_admin());

create or replace function public.record_platform_incident(
  p_event_type text,
  p_feature text,
  p_error_code text default null,
  p_http_status integer default null
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_feature text := lower(coalesce(p_feature, 'other'));
  v_type text := lower(coalesce(p_event_type, ''));
begin
  if v_user is null then raise exception 'not_authenticated' using errcode = '28000'; end if;
  if v_type not in ('supabase_failure','api_failure','browser_error','unhandled_rejection') then
    raise exception 'invalid_event_type' using errcode = '22023';
  end if;
  if v_feature not in ('courses','lessons','exams','files','wallet','auth','certificates','support','profile','admin','forum','schedules','study_plan','parent_reports','notifications','other') then
    v_feature := 'other';
  end if;
  if p_http_status is not null and p_http_status not between 400 and 599 then
    raise exception 'invalid_http_status' using errcode = '22023';
  end if;
  -- Keep telemetry bounded if a broken screen or client retries repeatedly.
  if (select count(*) from public.platform_incidents
      where user_id = v_user and created_at >= now() - interval '10 minutes') >= 20 then
    return false;
  end if;

  insert into public.platform_incidents(user_id, event_type, feature, error_code, http_status)
  values (
    v_user,
    v_type,
    v_feature,
    left(regexp_replace(coalesce(p_error_code, ''), '[^A-Za-z0-9_:-]', '', 'g'), 40),
    p_http_status::smallint
  );
  return true;
end;
$$;

revoke all on function public.record_platform_incident(text,text,text,integer) from public, anon;
grant execute on function public.record_platform_incident(text,text,text,integer) to authenticated;
