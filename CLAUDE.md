# Engelsiz Club — Claude çalışma kuralları

Engelsiz Club; özel gereksinimli bireyler ve ailelerini uzmanlarla (özel eğitim öğretmeni, fizyoterapist, ergoterapist, bakıcı vb.) buluşturan, ikinci el medikal/eğitim eşyası ilanları, haklar, haritalar, etkinlikler ve forum sunan bir Flutter uygulaması (Android, iOS, web: engelsizclub.com).

Proje sahibi kodlamayı Claude'a yaptırır, çoğu zaman telefondan yürütür. Açıklamaları Türkçe ve sade yaz.

## EN ÖNEMLİ KURAL

- **Sadece istenen değişikliği yap.** İstenmeyen hiçbir dosyaya, ayara, tasarıma, metne, sürüm numarasına dokunma; "toparlama", refactor, format düzeltme yapma.
- Bir şeyin değişmesi gerektiğini düşünüyorsan **önce sor**, kendiliğinden yapma.
- Mobil ve web ayrımına dikkat et: "sadece web" denen işte mobil davranış değişmemeli (`kIsWeb` vb. ile ayır).

## Çalışma akışı

- `main` dalına doğrudan push yok. Her iş için yeni dal (`feat/...`, `fix/...`, `perf/...`) aç, PR oluştur.
- PR açıklaması Türkçe: ne değişti, nasıl test edilir, mağaza güncellemesi gerekiyor mu.
- Main'e birleştirme yalnızca proje sahibinin açık onayıyla.
- Değişiklikten sonra mümkünse `flutter analyze` ve ilgili `test/` dosyalarını çalıştır.

## Yapı

- `lib/` — Flutter uygulaması (`main.dart`, `main_shell.dart`, `home_page.dart`, `*_store.dart` veri katmanı, `features/`, `services/`)
- `supabase/` — SQL dosyaları (uygulama sırası: `supabase/_migrate_order.txt`), `supabase/functions/` Edge Functions (gemini-proxy, r2-serve, r2-upload, broadcast-push, process-account-deletion, admin-catalog, admin-ilan-kind, titck-kubkt)
- Supabase projesi: `qycrkqwqrysypvqaipqn`
- `.github/workflows/` — günlük toplayıcılar (haberler, fırsatlar, bilimsel araştırma, Engelsiz Kariyer, etkinlik scrape, şehir afişi vb.)
- `collectors/`, `scripts/` — toplayıcı/scraper kodları (Node ve Python)
- `cloudflare/` — R2 worker; fotoğraflar R2'de tutulur (base64 değil)
- `functions/` — Firebase Functions; web hosting Firebase (`engelsizclub-e5842`)
- `codemagic.yaml` — Android (AAB → Play) ve iOS (TestFlight / App Store) derlemeleri

## Supabase

- Veritabanını değiştiren SQL'leri çalıştırmadan önce ne yapacağını açıkla ve onay al.
- Yeni SQL'i `supabase/` altına dosya olarak da ekle.
- Mevcut tabloları, RLS politikalarını, verileri silme/değiştirme işlemi asla onaysız yapılmaz.

## Sürüm ve yayın

- Sürüm `pubspec.yaml` içinde (`version: x.y.z+code`). Mağazaya gidecek her derlemede build code bir öncekinden büyük olmalı. Sürümü yalnızca istendiğinde artır.
- Mobil derleme Codemagic'ten yapılır; web yayını `deploy.ps1` (Windows) ile Firebase Hosting'e.
- Uzaktan yönetilebilecek ayarlar mümkünse Supabase `app_settings` üzerinden yapılır (mağaza güncellemesi gerektirmesin diye).

## Gizli bilgiler

- `.env`, `.env.local`, `key.properties`, keystore, `google-services.json`, `secrets.dart`, `google_places_config.local.dart` asla commit edilmez, içerikleri yazdırılmaz.
- Anahtarlar `--dart-define` ile verilir (bkz. `deploy.ps1`); GitHub Actions anahtarları GitHub Secrets'ta.
- Koda hiçbir anahtar gömülmez.

## Maliyet

- Google Maps/Places ücretli; sorgular Supabase üzerinden aylık kotayla sınırlı tutulur. Ücret doğurabilecek bir API kullanımı eklemeden önce sor. Ücretsiz çözümler önceliklidir.
