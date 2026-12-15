-- Forum gönderisinde son yorum / son aktiflik zamanı.
-- Yeni yorum eklenince veya yorum silinince alan kendiliğinden güncellenir.
-- Supabase SQL Editor'de çalıştırılır. Uygulama bu dosyayı kendi başına çalıştırmaz.

alter table public.forum_posts
  add column if not exists last_activity_at timestamptz;

update public.forum_posts p
set last_activity_at = coalesce(
  (
    select max(c.created_at)
    from public.forum_comments c
    where c.post_id = p.id
  ),
  p.created_at
)
where p.last_activity_at is null;

alter table public.forum_posts
  alter column last_activity_at set default now();

update public.forum_posts
set last_activity_at = created_at
where last_activity_at is null;

alter table public.forum_posts
  alter column last_activity_at set not null;

create index if not exists forum_posts_last_activity_at_idx
  on public.forum_posts (last_activity_at desc);

create or replace function public.forum_posts_touch_last_activity()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_post_id bigint;
  v_at timestamptz;
begin
  v_post_id := coalesce(new.post_id, old.post_id);
  if v_post_id is null then
    return null;
  end if;
  select max(c.created_at)
    into v_at
  from public.forum_comments c
  where c.post_id = v_post_id;
  update public.forum_posts
  set last_activity_at = coalesce(v_at, created_at)
  where id = v_post_id;
  return null;
end;
$$;

revoke all on function public.forum_posts_touch_last_activity() from public;
revoke all on function public.forum_posts_touch_last_activity() from anon, authenticated;

drop trigger if exists forum_comments_touch_activity on public.forum_comments;
create trigger forum_comments_touch_activity
  after insert or delete on public.forum_comments
  for each row
  execute function public.forum_posts_touch_last_activity();

notify pgrst, 'reload schema';
