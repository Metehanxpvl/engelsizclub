-- Canlıda uygulandı (28.12.2026). mevzuat_ara_ve_tutarlar.sql'den sonra çalışır.
-- 15 yeni kanun/yönetmelik kaydı; metinleri mevzuat toplayıcı (GitHub Actions) indirir.
insert into public.mevzuat_belge (ad, kod, tur, url, tertip, mevzuat_no) values ('4721 sayılı Türk Medeni Kanunu', '4721', '1', 'https://www.mevzuat.gov.tr/anasayfa/MevzuatFihristDetayIframe?MevzuatTur=1&MevzuatNo=4721&MevzuatTertip=5', '5', '4721') on conflict do nothing;
insert into public.mevzuat_belge (ad, kod, tur, url, tertip, mevzuat_no) values ('5434 sayılı Türkiye Cumhuriyeti Emekli Sandığı Kanunu', '5434', '1', 'https://www.mevzuat.gov.tr/anasayfa/MevzuatFihristDetayIframe?MevzuatTur=1&MevzuatNo=5434&MevzuatTertip=3', '3', '5434') on conflict do nothing;
insert into public.mevzuat_belge (ad, kod, tur, url, tertip, mevzuat_no) values ('6701 sayılı Türkiye İnsan Hakları ve Eşitlik Kurumu Kanunu', '6701', '1', 'https://www.mevzuat.gov.tr/anasayfa/MevzuatFihristDetayIframe?MevzuatTur=1&MevzuatNo=6701&MevzuatTertip=5', '5', '6701') on conflict do nothing;
insert into public.mevzuat_belge (ad, kod, tur, url, tertip, mevzuat_no) values ('7179 sayılı Askeralma Kanunu', '7179', '1', 'https://www.mevzuat.gov.tr/anasayfa/MevzuatFihristDetayIframe?MevzuatTur=1&MevzuatNo=7179&MevzuatTertip=5', '5', '7179') on conflict do nothing;
insert into public.mevzuat_belge (ad, kod, tur, url, tertip, mevzuat_no) values ('Araçların Satış, Devir ve Tescil Hizmetlerinin Yürütülmesi Hakkında Yönetmelik', 'ARAC_TESCIL', '7', 'https://www.mevzuat.gov.tr/anasayfa/MevzuatFihristDetayIframe?MevzuatTur=7&MevzuatNo=24356&MevzuatTertip=5', '5', '24356') on conflict do nothing;
insert into public.mevzuat_belge (ad, kod, tur, url, tertip, mevzuat_no) values ('Doğal Gaz Piyasası Dağıtım ve Müşteri Hizmetleri Yönetmeliği', 'DOGALGAZ', '7', 'https://www.mevzuat.gov.tr/anasayfa/MevzuatFihristDetayIframe?MevzuatTur=7&MevzuatNo=5712&MevzuatTertip=5', '5', '5712') on conflict do nothing;
insert into public.mevzuat_belge (ad, kod, tur, url, tertip, mevzuat_no) values ('Elektrik Piyasası Tüketici Hizmetleri Yönetmeliği', 'ELEKTRIK', '7', 'https://www.mevzuat.gov.tr/anasayfa/MevzuatFihristDetayIframe?MevzuatTur=7&MevzuatNo=24630&MevzuatTertip=5', '5', '24630') on conflict do nothing;
insert into public.mevzuat_belge (ad, kod, tur, url, tertip, mevzuat_no) values ('Erişilebilirlik İzleme ve Denetleme Yönetmeliği', 'ERISILEBILIRLIK', '7', 'https://www.mevzuat.gov.tr/anasayfa/MevzuatFihristDetayIframe?MevzuatTur=7&MevzuatNo=18614&MevzuatTertip=5', '5', '18614') on conflict do nothing;
insert into public.mevzuat_belge (ad, kod, tur, url, tertip, mevzuat_no) values ('Otopark Yönetmeliği', 'OTOPARK', '7', 'https://www.mevzuat.gov.tr/anasayfa/MevzuatFihristDetayIframe?MevzuatTur=7&MevzuatNo=24408&MevzuatTertip=5', '5', '24408') on conflict do nothing;
insert into public.mevzuat_belge (ad, kod, tur, url, tertip, mevzuat_no) values ('TSK, Jandarma ve Sahil Güvenlik Sağlık Yeteneği Yönetmeliği', 'SAGLIK_YETENEK', '21', 'https://www.mevzuat.gov.tr/anasayfa/MevzuatFihristDetayIframe?MevzuatTur=21&MevzuatNo=20169431&MevzuatTertip=5', '5', '20169431') on conflict do nothing;
insert into public.mevzuat_belge (ad, kod, tur, url, tertip, mevzuat_no) values ('MEB Taşıma Yoluyla Eğitime Erişim Yönetmeliği', 'TASIMA_EGITIM', '7', 'https://www.mevzuat.gov.tr/anasayfa/MevzuatFihristDetayIframe?MevzuatTur=7&MevzuatNo=20040&MevzuatTertip=5', '5', '20040') on conflict do nothing;
insert into public.mevzuat_belge (ad, kod, tur, url, tertip, mevzuat_no) values ('Karayolları Motorlu Araçlar Zorunlu Mali Sorumluluk Sigortasında Tarife Uygulama Esasları Hakkında Yönetmelik', 'TRAFIK_SIGORTA', '7', 'https://www.mevzuat.gov.tr/anasayfa/MevzuatFihristDetayIframe?MevzuatTur=7&MevzuatNo=11444&MevzuatTertip=5', '5', '11444') on conflict do nothing;
insert into public.mevzuat_belge (ad, kod, tur, url, tertip, mevzuat_no) values ('Yükseköğretim Kurumları Engelliler Danışma ve Koordinasyon Yönetmeliği', 'YOK_ENGELLI', '7', 'https://www.mevzuat.gov.tr/anasayfa/MevzuatFihristDetayIframe?MevzuatTur=7&MevzuatNo=14214&MevzuatTertip=5', '5', '14214') on conflict do nothing;
insert into public.mevzuat_belge (ad, kod, tur, url, tertip, mevzuat_no) values ('Engelli Bireylere Yönelik Özel Bakım Merkezleri Yönetmeliği', 'OZEL_BAKIM', '7', 'https://www.mevzuat.gov.tr/anasayfa/MevzuatFihristDetayIframe?MevzuatTur=7&MevzuatNo=46324&MevzuatTertip=5', '5', '46324') on conflict do nothing;
insert into public.mevzuat_belge (ad, kod, tur, url, tertip, mevzuat_no) values ('Devlet Memurlarının Yer Değiştirme Suretiyle Atanmalarına İlişkin Yönetmelik', 'MEMUR_TAYIN', '21', 'https://www.mevzuat.gov.tr/anasayfa/MevzuatFihristDetayIframe?MevzuatTur=21&MevzuatNo=836525&MevzuatTertip=5', '5', '836525') on conflict do nothing;

CREATE OR REPLACE FUNCTION public.mevzuat_aranir(kod text, madde text, metin text, ilgili boolean)
 RETURNS boolean
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public', 'pg_temp'
as $function$
  select ilgili or (madde !~ '^(Başlangıç|Değişiklik listesi|Kanuna işlenemeyen)' and (
    kod in ('ERISILEBILIRLIK','MEMUR_TAYIN','6701','YOK_ENGELLI','TASIMA_EGITIM','7179','OZEL_BAKIM')
    or (kod = '4721' and metin ~* '(vesayet|vasi |vasiy[ei] |vasinin|kısıtla|kayyım|velayet|nafaka)' and metin !~* 'vasiyetname')
    or (kod in ('DOGALGAZ','ELEKTRIK') and metin ~* '((2022|3294) sayılı|güvence bedeli|kronik|cihaz)')))
$function$
;

CREATE OR REPLACE FUNCTION public.mevzuat_ara(q text, n integer DEFAULT 5)
 RETURNS TABLE(id bigint, belge_kod text, belge text, madde text, metin text, puan real)
 LANGUAGE sql
 STABLE
 SET search_path TO 'public', 'pg_temp'
as $function$
  with es(ara, ekle) as (values
    ('maaş','aylık'),('para','yardım ödeme'),('araba','taşıt araç'),('araç','taşıt'),('arac','taşıt araç'),
    ('satabil','satış devir beş yıl'),('satar','satış devir'),('satış','devir beş yıl'),
    ('ram ','eğitsel değerlendirme tanılama rehberlik'),('rehabilitasyon','destek eğitim özel eğitim'),
    ('reddedil','reddi itiraz'),('red ','reddi itiraz'),('kesil','durdurulması kesilmesi'),
    ('işyeri','işveren işçi çalıştırma yükümlülüğü'),('iş yeri','işveren işçi çalıştırma yükümlülüğü'),
    ('ehliyet','sürücü belgesi'),('babaya','mazeret izni'),('izin','mazeret izni'),('okul','kaynaştırma eğitim'),
    ('ücretsiz otobüs','seyahat ücretsiz'),('otobüse ücretsiz','seyahat ücretsiz'),('tren','seyahat ücretsiz'),
    ('emekli','yaşlılık malullük malûllük aylığı sigortalı'),('malul','malûl malûllük aylığı'),
    ('kimlik kart','kimlik kartı başvuru'),('çözger','özel gereksinim raporu'),('ev vergi','bina vergisi mesken'),('emlak','bina vergisi mesken'),
    ('tayin','yer değiştirme atanma mazeret'),('şirket','işveren işçi işyeri çalıştırma yükümlülüğü'),('başvurumuz red','idari dava açma süresi üst makama'),('başvurum red','idari dava açma süresi üst makama'),('mtv','motorlu taşıtlar vergisi istisna'),('olan anne','kadın sigortalı başka birinin sürekli bakımına muhtaç dörtte biri emeklilik yaş hadlerinden'),('rampa','erişilebilirlik izleme denetleme toplu taşıma'),('asansör','erişilebilirlik izleme denetleme'),
    ('kaldırım','erişilebilirlik izleme denetleme açık alan'),('asker','askeralma askerliğe elverişli değildir sağlık'),
    ('trafik sigorta','zorunlu mali sorumluluk sigortası prim indirim'),('elektrik','elektrik tüketici borç kesme'),('doğalgaz','doğal gaz müşteri güvence bedeli'),
    ('okul servis','taşıma yoluyla eğitime erişim öğrenci'),('servis','taşıma öğrenci'),('vasi','vesayet kısıtlama vasi atanması'),('ayrımcı','ayrımcılık eşit muamele ihlal başvuru'),
    ('kim kullan','tescil şerh sürücü hısım'),('başkası kullan','tescil şerh sürücü hısım'),('üniversite','yükseköğretim'),('bakım merkez','özel bakım merkezi kabul ücret')),
  soru as (select left(q,1500) || ' ' || coalesce((select string_agg(ekle,' ') from es where strpos(lower(q)||' ', ara) > 0),'') s),
  aday as materialized (select m.id, m.ara from mevzuat_madde m where mevzuat_aranir(m.belge_kod, m.madde, m.metin, m.ilgili)),
  lx as (
    select lex, 1.0/(1 + ln(1 + (select count(*) from aday d where d.ara @@ to_tsquery('simple', quote_literal(lex))))) as agirlik
    from (select distinct unnest(tsvector_to_array(to_tsvector('turkish'::regconfig, s))) lex from soru) a
    where length(lex) > 2 and lex !~ '^[0-9.,]+$'
      and lex not in ('engel','engelli','bir','var','yok','nasıl','kaç','alabilir','yapabilir','acaba','lütf','merhaba','teşekkür','hak','biz','bize','ben','çocuk','nere','eder','özel','kişi','zorunda','olunur','olur')
  ),
  puanli as (
    select m.id, sum(l.agirlik * (case when m.ara @@ to_tsquery('simple', quote_literal(l.lex)||':A') then 4 else 1 end)) p
    from lx l join aday m on m.ara @@ to_tsquery('simple', quote_literal(l.lex))
    group by m.id
  )
  select m.id, m.belge_kod, b.ad, m.madde, m.metin,
         (p.p / (1 + ln(1 + length(m.metin)/3000.0))
           * (1 + (select 0.7 * count(*) from lx l where to_tsvector('turkish'::regconfig, b.ad) @@ to_tsquery('simple', quote_literal(l.lex)))))::real puan
  from puanli p join mevzuat_madde m on m.id = p.id join mevzuat_belge b on b.kod = m.belge_kod
  order by puan desc limit least(greatest(n, 1), 20)
$function$;
revoke all on function public.mevzuat_aranir(text,text,text,boolean) from public, anon, authenticated;
grant execute on function public.mevzuat_aranir(text,text,text,boolean) to service_role;
