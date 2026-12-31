-- Engelsiz Admin botu — Faz 4: Popüler Konular (26.12.2026). Tekrar çalıştırılabilir; mevcut tablolara dokunmaz.
--
-- populer_konular:   önerilen konular, durumları ve hazırlanan içerik paketleri
-- populer_seen_urls: daha önce değerlendirilen haber ve Resmî Gazete linkleri
-- populer-sabah / populer-aksam: 07:30 ve 18:30 (TR). Anahtar mevcut hafiza-bot işinden kopyalanır
--                                (koda ve bu dosyaya yazılmaz).

create table if not exists public.populer_konular (
  id bigserial primary key,
  tarih date not null default ((now() at time zone 'Europe/Istanbul')::date),
  konu_basligi text not null,
  kategori text not null,
  anahtar_kelimeler text[] not null default '{}',
  kaynak_url text,
  durum text not null default 'Önerildi' check (durum in ('Önerildi', 'Onay bekliyor', 'Yapıldı', 'Pas')),
  icerik_taslagi jsonb,
  puan integer,
  kanca text not null default '',
  ozet text not null default '',
  format text not null default 'Carousel',
  uyari text[] not null default '{}',
  tam_metin boolean not null default false,
  guncelleme text not null default '',
  kanit jsonb not null default '{}'::jsonb,
  olusturulma_zamani timestamptz not null default now()
);
alter table public.populer_konular enable row level security;
revoke all on public.populer_konular from anon, authenticated;
create index if not exists populer_konular_zaman on public.populer_konular (olusturulma_zamani desc);

create table if not exists public.populer_seen_urls (
  url text primary key,
  ilk_gorulme_tarihi timestamptz not null default now(),
  kaynak text
);
alter table public.populer_seen_urls enable row level security;
revoke all on public.populer_seen_urls from anon, authenticated;

do $$
declare
  kaynak text;
  bas text;
begin
  select command into kaynak from cron.job where jobname = 'hafiza-bot-nightly';
  if kaynak is null then raise warning 'hafiza-bot-nightly bulunamadı; zamanlı görevler kurulmadı'; return; end if;
  bas := replace(left(kaynak, position('body :=' in kaynak) - 1), '/functions/v1/hafiza-bot', '/functions/v1/populer-bot');
  if not exists (select 1 from cron.job where jobname = 'populer-sabah') then
    perform cron.schedule('populer-sabah', '30 4 * * *', bas || 'body := jsonb_build_object(''action'',''tara'',''tur'',''sabah''), timeout_milliseconds := 150000)');
  end if;
  if not exists (select 1 from cron.job where jobname = 'populer-aksam') then
    perform cron.schedule('populer-aksam', '30 15 * * *', bas || 'body := jsonb_build_object(''action'',''tara'',''tur'',''aksam''), timeout_milliseconds := 150000)');
  end if;
end $$;
