-- Yeni tablo: admin görselden kurum iş ilanı taslakları.
-- Mevcut tablolara dokunmaz.
-- Dashboard: https://supabase.com/dashboard/project/qycrkqwqrysypvqaipqn/sql/new

create table if not exists public.expert_kurum_gorsel_taslaklari (
  id bigint generated always as identity primary key,
  owner_id uuid not null references auth.users (id) on delete cascade,
  owner_email text not null default '',
  gorsel_url text not null default '',
  gorsel_hash text not null default '',
  baslik text not null default '',
  kurum_adi text not null default '',
  il text not null default '',
  ilce text not null default '',
  calisma_tipi text not null default 'belirtilmemiş',
  iletisim_telefon text not null default '',
  iletisim_eposta text not null default '',
  aciklama text not null default '',
  okunamayan_alanlar jsonb not null default '[]'::jsonb,
  durum text not null default 'bekliyor',
  hata_mesaji text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint expert_kurum_gorsel_taslaklari_durum_chk
    check (durum in ('bekliyor', 'okunuyor', 'hazir', 'hata'))
);

create index if not exists expert_kurum_gorsel_taslaklari_hash_idx
  on public.expert_kurum_gorsel_taslaklari (gorsel_hash);
create index if not exists expert_kurum_gorsel_taslaklari_owner_idx
  on public.expert_kurum_gorsel_taslaklari (owner_id, created_at desc);

alter table public.expert_kurum_gorsel_taslaklari enable row level security;

grant all on table public.expert_kurum_gorsel_taslaklari to postgres, service_role;
grant select, insert, update, delete on table public.expert_kurum_gorsel_taslaklari
  to authenticated;

drop policy if exists "expert_kurum_gorsel_taslak_select"
  on public.expert_kurum_gorsel_taslaklari;
create policy "expert_kurum_gorsel_taslak_select"
  on public.expert_kurum_gorsel_taslaklari for select
  to authenticated
  using (
    owner_id = auth.uid()
    or lower(coalesce(auth.jwt() ->> 'email', '')) = 'sakir.caykara@gmail.com'
  );

drop policy if exists "expert_kurum_gorsel_taslak_ins"
  on public.expert_kurum_gorsel_taslaklari;
create policy "expert_kurum_gorsel_taslak_ins"
  on public.expert_kurum_gorsel_taslaklari for insert
  to authenticated
  with check (owner_id = auth.uid());

drop policy if exists "expert_kurum_gorsel_taslak_upd"
  on public.expert_kurum_gorsel_taslaklari;
create policy "expert_kurum_gorsel_taslak_upd"
  on public.expert_kurum_gorsel_taslaklari for update
  to authenticated
  using (
    owner_id = auth.uid()
    or lower(coalesce(auth.jwt() ->> 'email', '')) = 'sakir.caykara@gmail.com'
  )
  with check (
    owner_id = auth.uid()
    or lower(coalesce(auth.jwt() ->> 'email', '')) = 'sakir.caykara@gmail.com'
  );

drop policy if exists "expert_kurum_gorsel_taslak_del"
  on public.expert_kurum_gorsel_taslaklari;
create policy "expert_kurum_gorsel_taslak_del"
  on public.expert_kurum_gorsel_taslaklari for delete
  to authenticated
  using (
    owner_id = auth.uid()
    or lower(coalesce(auth.jwt() ->> 'email', '')) = 'sakir.caykara@gmail.com'
  );

do $$
begin
  execute 'grant usage, select on sequence public.expert_kurum_gorsel_taslaklari_id_seq to authenticated';
exception
  when undefined_table then null;
  when undefined_object then null;
end $$;

notify pgrst, 'reload schema';
