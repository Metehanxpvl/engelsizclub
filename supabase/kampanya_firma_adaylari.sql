-- Kampanya daveti: Google Ads Transparency Center'dan (resmî açık veri) bulunan firma adayları.
-- Yalnız menu-bot (service role) okur; RLS açık, politika yok.
create table if not exists public.firma_adaylari (
  id bigint generated always as identity primary key,
  unvan text not null,
  kisa_ad text not null,
  advertiser_id text not null unique,
  sektor text not null,
  reklam_sayisi integer not null default 0,
  son_reklam date,
  durum text not null default 'yeni',
  gosterildi_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists firma_adaylari_sira on public.firma_adaylari (sektor, durum, reklam_sayisi desc);
alter table public.firma_adaylari enable row level security;
revoke all on public.firma_adaylari from anon, authenticated;

-- WhatsApp'tan davet için, işletmenin kendi sitesinde yazan numara.
alter table public.kampanya_davetleri add column if not exists phone text;
