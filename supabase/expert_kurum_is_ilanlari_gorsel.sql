-- Additive: görsel kaynaklı ilan işareti + hash. Mevcut kolonlara dokunmaz.
alter table public.expert_kurum_is_ilanlari
  add column if not exists gorsel_kaynakli boolean not null default false;
alter table public.expert_kurum_is_ilanlari
  add column if not exists gorsel_hash text not null default '';

notify pgrst, 'reload schema';
