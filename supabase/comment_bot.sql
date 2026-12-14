-- Engelsiz Admin botu — Instagram yorum asistanı (14 Aralık 2026'da uygulandı; cron işi: comment-bot-scan)
-- Yalnız bot (service role) erişir; RLS açık, politika yok. Mevcut tablolara dokunmaz.

create table if not exists public.comment_queue (
  id bigint generated always as identity primary key,
  comment_id text not null unique,     -- Instagram yorum kimliği
  media_id text,
  username text,
  text text,
  kind text,                           -- soru | tesekkur | deneyim | olumsuz | spam | diger
  draft text,                          -- bot taslağı
  sources text,                        -- dayanak (SUT, kanun maddesi...)
  note text,
  status text not null default 'bekliyor',   -- bekliyor | cevaplandi | otomatik | atlandi
  reply text,
  reply_id text,
  created_at timestamptz not null default now(),
  replied_at timestamptz
);
alter table public.comment_queue enable row level security;

-- 10 dakikada bir tarama (cron işi: comment-bot-scan)
-- select cron.schedule('comment-bot-scan', '*/10 * * * *', $$ select net.http_post(
--   url := 'https://qycrkqwqrysypvqaipqn.supabase.co/functions/v1/comment-bot',
--   headers := jsonb_build_object('content-type','application/json','x-story-key','<STORY_KEY>'),
--   body := jsonb_build_object('action','scan'), timeout_milliseconds := 120000); $$);
