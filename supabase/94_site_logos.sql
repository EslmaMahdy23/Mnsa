-- Separate light and dark variants of the site logo.
-- Run after supabase/93_site_logo.sql in Supabase SQL Editor.

create or replace function public.get_site_logos()
returns jsonb
language sql
security definer
stable
set search_path = public
as $$
  select jsonb_build_object(
    'light', case
      when coalesce(h.content ->> 'lightUrl', h.content ->> 'logoUrl', '') ~ '^https://[^[:space:]"''()\\]+/storage/v1/object/public/home-media/site-logo/[^[:space:]"''()\\]+$'
      then coalesce(h.content ->> 'lightUrl', h.content ->> 'logoUrl')
      else ''
    end,
    'dark', case
      when coalesce(h.content ->> 'darkUrl', h.content ->> 'logoUrl', '') ~ '^https://[^[:space:]"''()\\]+/storage/v1/object/public/home-media/site-logo/[^[:space:]"''()\\]+$'
      then coalesce(h.content ->> 'darkUrl', h.content ->> 'logoUrl')
      else ''
    end
  )
  from public.home_content h
  where h.key = 'brand'
  limit 1;
$$;

create or replace function public.admin_save_site_logos(p_light text, p_dark text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if coalesce(p_light, '') <> '' and p_light !~ '^https://[^[:space:]"''()\\]+/storage/v1/object/public/home-media/site-logo/[^[:space:]"''()\\]+$' then
    raise exception 'bad light logo url' using errcode = '22023';
  end if;
  if coalesce(p_dark, '') <> '' and p_dark !~ '^https://[^[:space:]"''()\\]+/storage/v1/object/public/home-media/site-logo/[^[:space:]"''()\\]+$' then
    raise exception 'bad dark logo url' using errcode = '22023';
  end if;

  if coalesce(p_light, '') = '' and coalesce(p_dark, '') = '' then
    delete from public.home_content where key = 'brand';
  else
    insert into public.home_content (key, content, updated_at, updated_by)
    values ('brand', jsonb_build_object('lightUrl', coalesce(p_light, ''), 'darkUrl', coalesce(p_dark, '')), now(), auth.uid())
    on conflict (key) do update
      set content = excluded.content, updated_at = now(), updated_by = auth.uid();
  end if;
end;
$$;

revoke all on function public.get_site_logos() from public;
revoke all on function public.admin_save_site_logos(text,text) from public, anon;
grant execute on function public.get_site_logos() to anon, authenticated;
grant execute on function public.admin_save_site_logos(text,text) to authenticated;
