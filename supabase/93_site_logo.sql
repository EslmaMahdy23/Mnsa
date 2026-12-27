-- Site-wide administrator logo setting. Run once in Supabase SQL Editor.
-- Uses the existing public home-media bucket and its administrator-only upload policy.

alter table public.home_content drop constraint if exists home_content_key_check;
alter table public.home_content add constraint home_content_key_check
  check (key in (
    'hero','marquee','subjects','features','how','stats','teach','faq','cta','footer',
    'layout','font','maintenance','design','brand'
  ));

create or replace function public.get_site_logo()
returns text
language sql
security definer
stable
set search_path = public
as $$
  select case
    when (h.content ->> 'logoUrl') ~ '^https://[^[:space:]"''()\\]+/storage/v1/object/public/home-media/site-logo/[^[:space:]"''()\\]+$'
    then h.content ->> 'logoUrl'
    else null
  end
  from public.home_content h
  where h.key = 'brand'
  limit 1;
$$;

create or replace function public.admin_save_site_logo(p_url text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if coalesce(p_url, '') <> '' and p_url !~ '^https://[^[:space:]"''()\\]+/storage/v1/object/public/home-media/site-logo/[^[:space:]"''()\\]+$' then
    raise exception 'bad logo url' using errcode = '22023';
  end if;

  if coalesce(p_url, '') = '' then
    delete from public.home_content where key = 'brand';
  else
    insert into public.home_content (key, content, updated_at, updated_by)
    values ('brand', jsonb_build_object('logoUrl', p_url), now(), auth.uid())
    on conflict (key) do update
      set content = excluded.content, updated_at = now(), updated_by = auth.uid();
  end if;
end;
$$;

revoke all on function public.get_site_logo() from public;
revoke all on function public.admin_save_site_logo(text) from public, anon;
grant execute on function public.get_site_logo() to anon, authenticated;
grant execute on function public.admin_save_site_logo(text) to authenticated;
