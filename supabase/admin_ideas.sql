-- Engelsiz Admin botu — İçerik fikir kutusu (14 Aralık 2026'da uygulandı)
-- Yalnız bot (service role) erişir; RLS açık, politika yok → uygulama kullanıcıları göremez.

create table if not exists public.admin_ideas (
  id bigint generated always as identity primary key,
  title text not null default '',
  note text not null default '',
  url text,
  photo_file_id text,
  status text not null default 'bekliyor', -- bekliyor | kullanildi
  created_at timestamptz not null default now(),
  used_at timestamptz
);
alter table public.admin_ideas enable row level security;
