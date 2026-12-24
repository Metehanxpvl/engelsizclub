-- Kampanya firması takibi: ilk 3 ay ücretsiz, sonrası firmanın onayıyla aylık katkı payı.
-- Yalnız menu-bot (service role) okur/yazar; RLS açık, politika yok. Mevcut tablolara dokunmaz.
create table if not exists public.kampanya_firmalari (
  id bigint generated always as identity primary key,
  davet_id bigint unique references public.kampanya_davetleri(id) on delete set null,
  ad text not null,
  phone text,
  durum text not null default 'ucretsiz' check (durum in ('ucretsiz','ucretli','ayrildi')),
  baslangic date not null,
  ucretsiz_bitis date not null,
  aylik_ucret numeric(10,2) not null default 500,
  odeme_gunu smallint check (odeme_gunu between 1 and 31),
  sonraki_odeme date,
  son_hatirlatma text,
  ayrildi_at timestamptz,
  created_at timestamptz not null default now(),
  check (durum <> 'ucretli' or (sonraki_odeme is not null and odeme_gunu is not null))
);
create table if not exists public.kampanya_odemeleri (
  id bigint generated always as identity primary key,
  firma_id bigint not null references public.kampanya_firmalari(id) on delete restrict,
  donem date not null,
  tutar numeric(10,2) not null,
  odendi_at date not null,
  created_at timestamptz not null default now(),
  unique (firma_id, donem)
);
alter table public.kampanya_firmalari enable row level security;
alter table public.kampanya_odemeleri enable row level security;
revoke all on public.kampanya_firmalari from anon, authenticated;
revoke all on public.kampanya_odemeleri from anon, authenticated;

-- menu-bot-firma-takip: her sabah 09:15 TR. Anahtar menu-bot-weekly işinden kopyalanır, buraya yazılmaz.
do $$
declare kaynak text; yeni text;
begin
  if exists (select 1 from cron.job where jobname = 'menu-bot-firma-takip') then return; end if;
  select command into kaynak from cron.job where jobname = 'menu-bot-weekly';
  yeni := replace(kaynak, '''action'',''weekly''', '''action'',''firma_gunluk''');
  if kaynak is null or yeni = kaynak then raise exception 'menu-bot-weekly beklenen biçimde değil; görev kurulmadı'; end if;
  perform cron.schedule('menu-bot-firma-takip', '15 6 * * *', yeni);
end $$;
