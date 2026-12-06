-- Bölüm yöneticilerine "Fırsatlar ve Destekler" ve "Yeni Haberler" onay
-- kuyruğu yetkisi. Additive: mevcut admin yetkisi aynen kalır, yalnız
-- section_editors'ta firsatlar / haberler atanmış kişiler eklenir.
-- Dart: SectionKey.firsatlar / SectionKey.haberler (lib/section_editors.dart)

alter table public.section_editors drop constraint if exists section_editors_key_chk;
alter table public.section_editors add constraint section_editors_key_chk
  check (section_key in (
    'duyurular', 'gezi', 'kampanya', 'etkinlik', 'kariyer', 'firsatlar', 'haberler'
  ));

-- ── news_candidates (Yeni Haberler kuyruğu) ────────────────────────────────
drop policy if exists "news_candidates_select_admin" on public.news_candidates;
create policy "news_candidates_select_admin"
  on public.news_candidates for select
  to authenticated
  using (public.is_engelsiz_admin() or public.is_section_editor('haberler'));

drop policy if exists "news_candidates_update_admin" on public.news_candidates;
create policy "news_candidates_update_admin"
  on public.news_candidates for update
  to authenticated
  using (public.is_engelsiz_admin() or public.is_section_editor('haberler'))
  with check (public.is_engelsiz_admin() or public.is_section_editor('haberler'));

-- ── useful_content (Fırsatlar ve Destekler kuyruğu) ────────────────────────
drop policy if exists "useful_content_select" on public.useful_content;
create policy "useful_content_select"
  on public.useful_content for select
  to anon, authenticated
  using (
    status = 'published'
    or public.is_engelsiz_admin()
    or public.is_section_editor('firsatlar')
  );

drop policy if exists "useful_content_update_admin" on public.useful_content;
create policy "useful_content_update_admin"
  on public.useful_content for update
  to authenticated
  using (public.is_engelsiz_admin() or public.is_section_editor('firsatlar'))
  with check (public.is_engelsiz_admin() or public.is_section_editor('firsatlar'));

-- ── global_news_overrides (Fırsatlar kuyruğundaki küresel haberler) ────────
drop policy if exists "global_news_overrides_write" on public.global_news_overrides;
create policy "global_news_overrides_write"
  on public.global_news_overrides for all
  to authenticated
  using (
    lower(coalesce(auth.jwt() ->> 'email', '')) = 'sakir.caykara@gmail.com'
    or public.is_section_editor('firsatlar')
  )
  with check (
    lower(coalesce(auth.jwt() ->> 'email', '')) = 'sakir.caykara@gmail.com'
    or public.is_section_editor('firsatlar')
  );

-- ── duyurular: kuyruktan onaylanan içerik ana sayfa story'si olur ──────────
drop policy if exists "duyuru_insert_admin" on public.duyurular;
create policy "duyuru_insert_admin"
  on public.duyurular for insert
  to authenticated
  with check (
    public.is_section_editor('duyurular')
    or public.is_section_editor('haberler')
    or public.is_section_editor('firsatlar')
  );

notify pgrst, 'reload schema';
