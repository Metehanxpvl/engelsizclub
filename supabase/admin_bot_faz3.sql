-- Engelsiz Admin botu — Faz 3 (20.12.2026). Tekrar çalıştırılabilir; mevcut tablolara dokunmaz.
--
-- bilim_takip:   takibe alınan araştırmalar ve son bilinen durumları (değişiklik bir kez bildirilir)
-- basvuru_takip: son başvuru tarihleri (mevzuat, Fırsatlar ve Destekler, elle eklenen);
--                30/7/3/1 gün kala hatırlatma, süresi geçen pasife alınır (silinmez)
-- takip-bot-daily: tek günlük iş, 07:10 TR. Anahtar mevcut hafiza-bot işinden kopyalanır
--                  (koda ve bu dosyaya yazılmaz).

create table if not exists public.bilim_takip (
  id bigserial primary key,
  research_id uuid unique references public.scientific_researches(id) on delete cascade,
  baslik text not null,
  pmid text,
  nct_id text,
  doi text,
  durum jsonb not null default '{}'::jsonb,
  son_kontrol timestamptz,
  aktif boolean not null default true,
  created_at timestamptz not null default now()
);
alter table public.bilim_takip enable row level security;
revoke all on public.bilim_takip from anon, authenticated;

create table if not exists public.basvuru_takip (
  id bigserial primary key,
  baslik text not null,
  son_tarih date not null,
  link text,
  kaynak text,
  kaynak_tipi text not null default 'elle',
  ref text unique,
  gunler integer[] not null default '{30,7,3,1}',
  gonderilen integer[] not null default '{}',
  aktif boolean not null default true,
  created_at timestamptz not null default now()
);
alter table public.basvuru_takip enable row level security;
revoke all on public.basvuru_takip from anon, authenticated;
create index if not exists basvuru_takip_aktif_tarih on public.basvuru_takip (aktif, son_tarih);

do $$
declare kaynak text;
begin
  if exists (select 1 from cron.job where jobname = 'takip-bot-daily') then return; end if;
  select command into kaynak from cron.job where jobname = 'hafiza-bot-nightly';
  if kaynak is null then raise warning 'hafiza-bot-nightly bulunamadı; takip-bot-daily kurulmadı'; return; end if;
  perform cron.schedule('takip-bot-daily', '10 4 * * *',
    replace(replace(kaynak, '/functions/v1/hafiza-bot', '/functions/v1/takip-bot'), '''action'',''topla''', '''action'',''gunluk'''));
end $$;
