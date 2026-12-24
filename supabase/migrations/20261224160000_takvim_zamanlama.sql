-- İçerik Takvimi: karuseli gün ve saate zamanlama (saati gelince hafiza-bot "tik" paylaştırır).
alter table public.content_calendar add column if not exists publish_at timestamptz;
alter table public.content_calendar add column if not exists claimed_at timestamptz;
alter table public.content_calendar drop constraint if exists content_calendar_status_check;
alter table public.content_calendar add constraint content_calendar_status_check
  check (status = any (array['plan','hazir','zamanlandi','paylasiliyor','paylasildi','hata','iptal']));
create unique index if not exists content_calendar_tek_zaman on public.content_calendar (queue_id) where status in ('zamanlandi','paylasiliyor');
create index if not exists content_calendar_zaman_idx on public.content_calendar (publish_at) where status = 'zamanlandi';
