-- Botun kanun maddelerine bağlanması. Canlıda uygulandı (migration: mevzuat_bot_baglantisi, 28.12.2026).
alter table public.mevzuat_madde add column if not exists ara tsvector
  generated always as (
    setweight(to_tsvector('turkish'::regconfig, madde || ' ' || split_part(metin, E'\n', 1)), 'A')
    || setweight(to_tsvector('turkish'::regconfig, left(metin, 60000)), 'C')) stored;
create index if not exists mevzuat_madde_ara_idx on public.mevzuat_madde using gin (ara);

create table if not exists public.bilgi_dayanak (
  kayit text not null,
  belge_kod text not null references public.mevzuat_belge(kod) on delete cascade,
  madde text not null,
  primary key (kayit, belge_kod, madde)
);
create table if not exists public.bilgi_gecerlilik (
  kayit text primary key,
  son_tarih date not null,
  aciklama text
);
create table if not exists public.mevzuat_degisiklik (
  id bigint generated always as identity primary key,
  belge_kod text not null references public.mevzuat_belge(kod) on delete cascade,
  madde text not null,
  eski text,
  yeni text,
  created_at timestamptz not null default now(),
  bildirildi_at timestamptz,
  onay_at timestamptz
);
alter table public.bilgi_dayanak enable row level security;
alter table public.bilgi_gecerlilik enable row level security;
alter table public.mevzuat_degisiklik enable row level security;
revoke all on public.bilgi_dayanak, public.bilgi_gecerlilik, public.mevzuat_degisiklik from anon, authenticated;

create or replace function public.mevzuat_ara(q text, n int default 5)
returns table (id bigint, belge_kod text, belge text, madde text, metin text, puan real)
language sql stable set search_path = public, pg_temp as $$
  with k as (
    select to_tsquery('simple', string_agg(quote_literal(lx), ' | ')) tq
    from (select distinct unnest(tsvector_to_array(to_tsvector('turkish'::regconfig, left(q, 1500)))) lx) s
    where length(lx) > 2 and lx !~ '^[0-9.,]+$'
  )
  select m.id, m.belge_kod, b.ad, m.madde, m.metin, ts_rank_cd(m.ara, k.tq, 1) puan
  from k, mevzuat_madde m join mevzuat_belge b on b.kod = m.belge_kod
  where k.tq is not null and m.ara @@ k.tq
    and m.madde !~ '^(Başlangıç|Değişiklik listesi|Kanuna işlenemeyen)'
  order by puan desc limit least(greatest(n, 1), 20)
$$;
revoke all on function public.mevzuat_ara(text, int) from public, anon, authenticated;
grant execute on function public.mevzuat_ara(text, int) to service_role;
