-- Toplayıcılardan (GitHub Actions) gelen ve 30 günü geçen haberleri siler.
-- Veritabanı şişmesin diye her gece pg_cron ile çalışır.
--
-- Silinenler:
--   * duyurular: bot (sakir.caykara@gmail.com) tarafından eklenen ve kaynak linki
--     olan haber halkaları. Kaynak linki olmayan rehberler (ör. "MTV Muafiyeti")
--     ve elle eklenen duyurular silinmez.
--   * news_candidates: 30 günü geçen tüm toplayıcı adayları (onaylı/reddedilmiş/bekleyen).
-- Gizlenenler (silinmez):
--   * useful_content (Fırsatlar & Destekler): 30 günü geçen yayındaki kayıtlar 'expired' olur.

create or replace function public.purge_old_collected_news()
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  n_story int; n_news int; n_useful int;
begin
  delete from duyurular
   where created_by = 'sakir.caykara@gmail.com'
     and coalesce(source_url, '') <> ''
     and created_at < now() - interval '30 days';
  get diagnostics n_story = row_count;

  delete from news_candidates
   where created_at < now() - interval '30 days';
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
