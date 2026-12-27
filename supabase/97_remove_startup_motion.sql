-- Disable and remove the startup animation setting. Run after 96_startup_motion.sql.
-- Physical Storage files must be removed from Supabase Dashboard > Storage > home-media > startup-motion.

delete from public.home_content where key = 'brand_motion';

drop function if exists public.admin_save_startup_motion(text);

alter table public.home_content drop constraint if exists home_content_key_check;
alter table public.home_content add constraint home_content_key_check
  check (key in (
    'hero','marquee','subjects','features','how','stats','teach','faq','cta','footer',
    'layout','font','maintenance','design','brand'
  ));

update storage.buckets
set allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp']
where id = 'home-media';

create or replace function public.get_site_logos()
returns jsonb
language sql
security definer
stable
set search_path = public
as $$
  select jsonb_build_object(
    'light', coalesce((
      select case
        when coalesce(h.content ->> 'lightUrl', h.content ->> 'logoUrl', '') ~ '^https://[^[:space:]"''()\\]+/storage/v1/object/public/home-media/site-logo/[^[:space:]"''()\\]+$'
        then coalesce(h.content ->> 'lightUrl', h.content ->> 'logoUrl')
        else ''
      end
      from public.home_content h where h.key = 'brand' limit 1
    ), ''),
    'dark', coalesce((
      select case
        when coalesce(h.content ->> 'darkUrl', h.content ->> 'logoUrl', '') ~ '^https://[^[:space:]"''()\\]+/storage/v1/object/public/home-media/site-logo/[^[:space:]"''()\\]+$'
        then coalesce(h.content ->> 'darkUrl', h.content ->> 'logoUrl')
        else ''
      end
      from public.home_content h where h.key = 'brand' limit 1
    ), '')
  );
$$;

revoke all on function public.get_site_logos() from public;
grant execute on function public.get_site_logos() to anon, authenticated;

-- Use this query before deleting files in Storage if you need to identify them:
-- select name from storage.objects where bucket_id = 'home-media' and name like 'startup-motion/%';
