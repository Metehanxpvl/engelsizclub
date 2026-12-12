-- Opsiyonel kaynak alanları. Eski kayıtlar bozulmaz.
alter table public.ilanlar
  add column if not exists kaynak text not null default '';
alter table public.ilanlar
  add column if not exists kaynak_linki text not null default '';
alter table public.ilanlar
  add column if not exists gorsel_url text not null default '';

notify pgrst, 'reload schema';
