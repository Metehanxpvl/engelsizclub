-- İçerik filtresi (forum, yorum, ilan) kelime listesi — uygulama güncellemesi gerektirmez.
-- words: kelimenin tamamı buysa engellenir. prefixes: kelime bununla başlıyorsa engellenir.
-- Kayıt varsa üzerine yazmaz.
insert into public.app_settings (key, value, description)
values (
  'content_filter',
  '{
    "words": ["amk", "aq", "piç", "piçi", "piçin", "piçler", "piçlik", "sik", "shit"],
    "prefixes": ["orospu", "siktir", "siktiğ", "sikey", "siker", "sikik", "sikim", "sikiş", "yarrak", "gerizekalı", "kahpe", "pezevenk", "fuck", "bitch"]
  }'::jsonb,
  'Yasaklı kelimeler. words = tam kelime, prefixes = kelime başı'
)
on conflict (key) do nothing;
