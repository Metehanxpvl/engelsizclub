-- Canlıda uygulandı (migration: mevzuat_ara_iyilestirme, mevzuat_ara_belge_adi, bilgi_gecerlilik_tutarlar, 28.12.2026).
-- mevzuat_bot_baglantisi.sql'den sonra çalışır.
alter table public.mevzuat_madde add column if not exists ilgili boolean
  generated always as (
    madde !~ '^(Başlangıç|Değişiklik listesi|Kanuna işlenemeyen|4\.|5\.|6\.)'
    and (belge_kod = any (array['2022','5378','2577','3294','AYLIK_YON','EVDE_BAKIM','KIMLIK','COZGER','ERISKIN_RAPOR',
          'OZEL_EGITIM','OZEL_EGITIM_KURUM','MALULIYET','SEYAHAT','EKPSS','ISE_YERLESTIRME','SURUCU_SAGLIK','DOGUM_IZIN','MTV_TEBLIG'])
      or metin ~* '(engelli|malul|malûl|özel gereksinim|tekerlekli sandalye|ortez)')) stored;

create or replace function public.mevzuat_ara(q text, n int default 5)
returns table (id bigint, belge_kod text, belge text, madde text, metin text, puan real)
language sql stable set search_path = public, pg_temp as $$
  with es(ara, ekle) as (values
    ('maaş','aylık'),('para','yardım ödeme'),('araba','taşıt araç'),('araç','taşıt'),('arac','taşıt araç'),
    ('satabil','satış devir beş yıl'),('satar','satış devir'),('satış','devir beş yıl'),
    ('ram ','eğitsel değerlendirme tanılama rehberlik'),('rehabilitasyon','destek eğitim özel eğitim'),
    ('reddedil','reddi itiraz'),('red ','reddi itiraz'),('kesil','durdurulması kesilmesi'),
    ('işyeri','işveren işçi çalıştırma yükümlülüğü'),('iş yeri','işveren işçi çalıştırma yükümlülüğü'),
    ('ehliyet','sürücü belgesi'),('babaya','mazeret izni'),('izin','mazeret izni'),('okul','kaynaştırma eğitim'),
    ('otobüs','seyahat ücretsiz'),('tren','seyahat ücretsiz'),('emekli','yaşlılık malullük aylığı sigortalı'),
    ('kimlik kart','kimlik kartı başvuru'),('çözger','özel gereksinim raporu'),('ev vergi','bina vergisi mesken'),('emlak','bina vergisi mesken')),
  soru as (select left(q,1500) || ' ' || coalesce((select string_agg(ekle,' ') from es where strpos(lower(q)||' ', ara) > 0),'') s),
  lx as (
    select lex, 1.0/(1 + ln(1 + (select count(*) from mevzuat_madde d where d.ilgili and d.ara @@ to_tsquery('simple', quote_literal(lex))))) as agirlik
    from (select distinct unnest(tsvector_to_array(to_tsvector('turkish'::regconfig, s))) lex from soru) a
    where length(lex) > 2 and lex !~ '^[0-9.,]+$'
      and lex not in ('engel','engelli','bir','var','yok','nasıl','kaç','alabilir','yapabilir','acaba','lütf','merhaba','teşekkür','hak','biz','bize','ben','çocuk')
  ),
  puanli as (
    select m.id, sum(l.agirlik * (case when m.ara @@ to_tsquery('simple', quote_literal(l.lex)||':A') then 4 else 1 end)) p
    from lx l join mevzuat_madde m on m.ilgili and m.ara @@ to_tsquery('simple', quote_literal(l.lex))
    group by m.id
  )
  select m.id, m.belge_kod, b.ad, m.madde, m.metin,
         (p.p / (1 + ln(1 + length(m.metin)/3000.0))
           * (1 + (select 0.7 * count(*) from lx l where to_tsvector('turkish'::regconfig, b.ad) @@ to_tsquery('simple', quote_literal(l.lex)))))::real puan
  from puanli p join mevzuat_madde m on m.id = p.id join mevzuat_belge b on b.kod = m.belge_kod
  order by puan desc limit least(greatest(n, 1), 20)
$$;
revoke all on function public.mevzuat_ara(text, int) from public, anon, authenticated;
grant execute on function public.mevzuat_ara(text, int) to service_role;

alter table public.bilgi_gecerlilik add column if not exists tutarlar text[] not null default '{}';
