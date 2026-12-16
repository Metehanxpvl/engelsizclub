-- Duyurular / manşet halkası için portal kategori id.
-- SQL Editor → Run. Mevcut satırları silmez. FCM yok.
-- Değerler: gundem | haklar | saglik | teknoloji | egitim | istihdam | sosyal | kultur | yasam | spor
-- Kolon yoksa admin onayında category yazımı sessizce atlanır (Flutter fallback).

alter table public.duyurular
  add column if not exists category text not null default '';

create index if not exists duyurular_category_created_idx
  on public.duyurular (category, created_at desc);

notify pgrst, 'reload schema';
