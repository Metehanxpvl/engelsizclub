-- GitHub toplayıcılarının getirdiği ve 30 günü geçen haberleri siler.
-- Proje sahibinin kendi yüklediği duyurular / rehberler SİLİNMEZ.
-- Veritabanı şişmesin diye her gece pg_cron ile çalışır.
--
-- Silinenler:
--   * duyurular: kaynak linki toplayıcı kuyruklarından birinde (news_candidates,
--     useful_content, scientific_researches) bulunan, yani GitHub toplayıcısından
--     gelmiş ve 30 günü geçmiş haber halkaları; ayrıca sabah haber görevinin eklediği,
--     görseli haber sitesinde duran (kendi depomuzda olmayan) 30 günlük haberler.
--   * news_candidates: 30 günü geçmiş ve artık hiçbir duyuruya bağlı olmayan adaylar
--     (bağlı olan, önce duyurusu silinince bir sonraki gece silinir).
-- Gizlenenler (silinmez):
--   * useful_content (Fırsatlar & Destekler): 30 günü geçen yayındaki kayıtlar 'expired' olur.
-- Görseli kendi depomuzda olup kuyrukta karşılığı olmayan duyurular (elle yüklenenler,
-- rehberler) ve kaynak linki olmayanlar hiç değiştirilmez.

create or replace function public.purge_old_collected_news()
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  n_story int; n_news int; n_useful int;
begin
  delete from duyurular d
   where d.created_at < now() - interval '30 days'
     and coalesce(d.source_url, '') <> ''
     and (
       -- sabah haber görevinin eklediği manşetler: görsel haber sitesinden (kendi depomuzda değil)
       coalesce(d.image_url, '') !~ '(supabase\.co|r2\.dev|r2-serve)'
       or exists (select 1 from news_candidates n where n.source_url = d.source_url)
       or exists (select 1 from useful_content u where u.source_url = d.source_url)
       or exists (select 1 from scientific_researches s where s.source_url = d.source_url)
     );
  get diagnostics n_story = row_count;

  delete from news_candidates n
   where n.created_at < now() - interval '30 days'
     and not exists (select 1 from duyurular d where d.source_url = n.source_url);
  get diagnostics n_news = row_count;

  update useful_content
     set status = 'expired',
         ai_notes = coalesce(ai_notes, '') || ' · auto_expired_30d',
         updated_at = now()
   where status = 'published'
     and created_at < now() - interval '30 days';
  get diagnostics n_useful = row_count;

  return jsonb_build_object('silinen_halka', n_story, 'silinen_aday', n_news, 'gizlenen_firsat', n_useful);
end;
$$;

revoke all on function public.purge_old_collected_news() from public, anon, authenticated;

-- Her gece 04:50 UTC (TR 07:50)
select cron.schedule(
  'purge-old-collected-news',
  '50 4 * * *',
  $$select public.purge_old_collected_news();$$
);
