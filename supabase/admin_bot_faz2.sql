-- Engelsiz Admin botu — Faz 2 (20.12.2026). Tekrar çalıştırılabilir; mevcut tablolara dokunmaz.
-- bilim_detay: bir araştırmanın PubMed/ClinicalTrials.gov'dan okunup yapay zekâyla çıkarılan
-- ayrıntısı (aile özeti, yöntem, katılımcı, sınırlılık, geri çekilme durumu…). Aynı makale
-- ikinci kez analiz edilmez. Yalnız botlar (service role) erişir.
create table if not exists public.bilim_detay (
  research_id uuid primary key references public.scientific_researches(id) on delete cascade,
  detay jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.bilim_detay enable row level security;
revoke all on public.bilim_detay from anon, authenticated;
