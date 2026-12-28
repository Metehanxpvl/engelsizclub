-- Resmî mevzuat arşivi. Canlıda uygulandı (migration: mevzuat_arsivi, 28.12.2026).
-- Dolduran: .github/workflows/mevzuat-guncelle.yml → scripts/mevzuat/mevzuat_cek.py
create table if not exists public.mevzuat_belge (
  kod text primary key,
  ad text not null,
  tur int not null,
  mevzuat_no text not null,
  tertip int not null default 5,
  url text not null,
  metin text,
  metin_md5 text,
  kontrol_tarihi timestamptz,
  created_at timestamptz not null default now()
);
create table if not exists public.mevzuat_madde (
  id bigint generated always as identity primary key,
  belge_kod text not null references public.mevzuat_belge(kod) on delete cascade,
  sira int not null,
  madde text not null,
  metin text not null,
  metin_md5 text not null,
  updated_at timestamptz not null default now(),
  unique (belge_kod, sira)
);
alter table public.mevzuat_belge enable row level security;
alter table public.mevzuat_madde enable row level security;
revoke all on public.mevzuat_belge, public.mevzuat_madde from anon, authenticated;
comment on table public.mevzuat_belge is 'Resmi mevzuat metinleri (mevzuat.gov.tr). Yalniz sunucu erisir.';
comment on table public.mevzuat_madde is 'Mevzuatin madde madde hali.';
