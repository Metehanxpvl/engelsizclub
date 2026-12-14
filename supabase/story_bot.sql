-- Engelsiz Admin botu — Otomatik story taslakları (14 Aralık 2026'da uygulandı; cron işi: story-bot-scan)
-- Yalnız bot (service role) erişir; RLS açık, politika yok → uygulama kullanıcıları göremez.
-- Mevcut tablolara dokunmaz.

create table if not exists public.story_queue (
  id bigint generated always as identity primary key,
  kind text not null,                 -- kampanya | kariyer | etkinlik | haber
  ref text,                           -- kaynak kaydın kimliği (kampanya id, duyuru id, tarih...)
  payload jsonb not null default '{}'::jsonb,  -- story metni (başlık, maddeler...)
  image_url text,                     -- R2'deki PNG
  status text not null default 'bekliyor',      -- bekliyor | paylasildi | atlandi | hata
  ig_media_id text,
  error text,
  created_at timestamptz not null default now(),
  published_at timestamptz
);
create unique index if not exists story_queue_kind_ref_uq on public.story_queue (kind, ref);
alter table public.story_queue enable row level security;

create table if not exists public.bot_state (
  key text primary key,
  value jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
alter table public.bot_state enable row level security;

-- Her 15 dakikada bir story-bot taraması (kampanya; 09:00 kariyer; perşembe 19:00 etkinlik).
-- <STORY_KEY>: story-bot'un iç anahtarı (bot token'ından türetilir, kodda saklanmaz).
-- select cron.schedule('story-bot-scan', '*/15 * * * *', $$
--   select net.http_post(
--     url := 'https://qycrkqwqrysypvqaipqn.supabase.co/functions/v1/story-bot',
--     headers := jsonb_build_object('content-type','application/json','x-story-key','<STORY_KEY>'),
--     body := jsonb_build_object('action','scan'),
--     timeout_milliseconds := 60000
--   );
-- $$);
