-- Engelsiz Club — Hesap silme talepleri
-- Supabase Dashboard → SQL Editor → bu dosyayı çalıştırın (idempotent).
-- Admin e-posta: sakir.caykara@gmail.com (mevcut admin mekanizması)

-- ── tablo ──────────────────────────────────────────────────────────────────
create table if not exists public.account_deletion_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users (id) on delete set null,
  user_email text not null,
  display_name text not null default '',
  reason text not null default '',
  status text not null default 'pending'
    check (status in ('pending', 'approved', 'rejected', 'cancelled')),
  created_at timestamptz not null default now(),
  processed_at timestamptz,
  processed_by text,
  admin_note text not null default ''
);

create index if not exists account_deletion_requests_status_idx
  on public.account_deletion_requests (status, created_at desc);

create index if not exists account_deletion_requests_email_idx
  on public.account_deletion_requests (lower(user_email));

create index if not exists account_deletion_requests_user_idx
  on public.account_deletion_requests (user_id)
  where user_id is not null;

-- Aynı kullanıcıda tek pending talep
create unique index if not exists account_deletion_requests_one_pending_idx
  on public.account_deletion_requests (user_id)
  where status = 'pending' and user_id is not null;

alter table public.account_deletion_requests enable row level security;

grant select, insert, update on table public.account_deletion_requests
  to authenticated;
grant all on table public.account_deletion_requests
  to postgres, service_role;

-- Kullanıcı kendi taleplerini okur
drop policy if exists "adr_select_own" on public.account_deletion_requests;
create policy "adr_select_own"
  on public.account_deletion_requests for select
  to authenticated
  using (
    user_id = auth.uid()
    or lower(user_email) = lower(coalesce(auth.jwt() ->> 'email', ''))
    or lower(coalesce(auth.jwt() ->> 'email', '')) = 'sakir.caykara@gmail.com'
  );

-- Kullanıcı kendi talebini oluşturur
drop policy if exists "adr_insert_own" on public.account_deletion_requests;
create policy "adr_insert_own"
  on public.account_deletion_requests for insert
  to authenticated
  with check (
    user_id = auth.uid()
    and lower(user_email) = lower(coalesce(auth.jwt() ->> 'email', ''))
  );

-- Kullanıcı pending talebi iptal eder; admin rejected yazar
drop policy if exists "adr_update_own_or_admin" on public.account_deletion_requests;
create policy "adr_update_own_or_admin"
  on public.account_deletion_requests for update
  to authenticated
  using (
    user_id = auth.uid()
    or lower(coalesce(auth.jwt() ->> 'email', '')) = 'sakir.caykara@gmail.com'
  )
  with check (
    (
      user_id = auth.uid()
      and status = 'cancelled'
    )
    or lower(coalesce(auth.jwt() ->> 'email', '')) = 'sakir.caykara@gmail.com'
  );

-- ── kullanıcı: talep oluştur ───────────────────────────────────────────────
create or replace function public.create_account_deletion_request(
  p_reason text default '',
  p_display_name text default ''
)
returns public.account_deletion_requests
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_email text;
  v_name text;
  v_row public.account_deletion_requests;
begin
  if v_uid is null then
    raise exception 'Giriş yapın.';
  end if;

  v_email := lower(trim(coalesce(auth.jwt() ->> 'email', '')));
  if v_email = '' then
    select lower(trim(email)) into v_email from auth.users where id = v_uid;
  end if;
  if v_email is null or v_email = '' then
    raise exception 'E-posta bulunamadı.';
  end if;

  v_name := trim(coalesce(p_display_name, ''));
  if v_name = '' then
    select coalesce(
      nullif(trim(up.profil ->> 'ad'), ''),
      nullif(trim(up.profil ->> 'name'), ''),
      split_part(v_email, '@', 1)
    )
    into v_name
    from public.user_profiles up
    where up.owner_id = v_uid;
    v_name := coalesce(nullif(trim(v_name), ''), split_part(v_email, '@', 1));
  end if;

  -- Zaten pending varsa onu döndür
  select * into v_row
  from public.account_deletion_requests
  where user_id = v_uid and status = 'pending'
  order by created_at desc
  limit 1;

  if found then
    return v_row;
  end if;

  insert into public.account_deletion_requests (
    user_id, user_email, display_name, reason, status
  ) values (
    v_uid, v_email, v_name, trim(coalesce(p_reason, '')), 'pending'
  )
  returning * into v_row;

  return v_row;
end;
$$;

revoke all on function public.create_account_deletion_request(text, text) from public;
grant execute on function public.create_account_deletion_request(text, text) to authenticated;

-- ── kullanıcı: iptal ───────────────────────────────────────────────────────
create or replace function public.cancel_account_deletion_request(
  p_id uuid default null
)
returns public.account_deletion_requests
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_row public.account_deletion_requests;
begin
  if v_uid is null then
    raise exception 'Giriş yapın.';
  end if;

  update public.account_deletion_requests
  set
    status = 'cancelled',
    processed_at = now(),
    processed_by = lower(coalesce(auth.jwt() ->> 'email', '')),
    admin_note = case
      when trim(admin_note) = '' then 'kullanıcı iptal etti'
      else admin_note
    end
  where status = 'pending'
    and user_id = v_uid
    and (p_id is null or id = p_id)
  returning * into v_row;

  if not found then
    raise exception 'Bekleyen silme talebi yok.';
  end if;

  return v_row;
end;
$$;

revoke all on function public.cancel_account_deletion_request(uuid) from public;
grant execute on function public.cancel_account_deletion_request(uuid) to authenticated;

-- ── kullanıcı: kendi pending talebi ────────────────────────────────────────
create or replace function public.get_my_pending_deletion_request()
returns public.account_deletion_requests
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_row public.account_deletion_requests;
begin
  if v_uid is null then
    return null;
  end if;

  select * into v_row
  from public.account_deletion_requests
  where user_id = v_uid and status = 'pending'
  order by created_at desc
  limit 1;

  return v_row;
end;
$$;

revoke all on function public.get_my_pending_deletion_request() from public;
grant execute on function public.get_my_pending_deletion_request() to authenticated;

-- ── admin: bekleyen sayısı (rozet) ─────────────────────────────────────────
create or replace function public.admin_pending_deletion_count()
returns int
language plpgsql
security definer
set search_path = public
as $$
declare
  v_email text;
begin
  v_email := lower(coalesce(auth.jwt() ->> 'email', ''));
  if v_email <> 'sakir.caykara@gmail.com' then
    raise exception 'Yalnızca admin';
  end if;
  return (
    select count(*)::int
    from public.account_deletion_requests
    where status = 'pending'
  );
end;
$$;

revoke all on function public.admin_pending_deletion_count() from public;
grant execute on function public.admin_pending_deletion_count() to authenticated;

-- ── admin: liste ───────────────────────────────────────────────────────────
create or replace function public.admin_list_deletion_requests(
  p_status text default 'pending',
  p_limit int default 200
)
returns setof public.account_deletion_requests
language plpgsql
security definer
set search_path = public
as $$
declare
  v_email text;
  v_status text;
  v_limit int;
begin
  v_email := lower(coalesce(auth.jwt() ->> 'email', ''));
  if v_email <> 'sakir.caykara@gmail.com' then
    raise exception 'Yalnızca admin';
  end if;

  v_status := lower(trim(coalesce(p_status, 'pending')));
  v_limit := greatest(1, least(coalesce(p_limit, 200), 500));

  return query
  select *
  from public.account_deletion_requests r
  where
    case
      when v_status in ('', 'all', 'tumu', 'tümü') then true
      else r.status = v_status
    end
  order by r.created_at desc
  limit v_limit;
end;
$$;

revoke all on function public.admin_list_deletion_requests(text, int) from public;
grant execute on function public.admin_list_deletion_requests(text, int) to authenticated;

-- ── admin: reddet ──────────────────────────────────────────────────────────
create or replace function public.admin_reject_deletion_request(
  p_id uuid,
  p_note text default ''
)
returns public.account_deletion_requests
language plpgsql
security definer
set search_path = public
as $$
declare
  v_email text;
  v_row public.account_deletion_requests;
begin
  v_email := lower(coalesce(auth.jwt() ->> 'email', ''));
  if v_email <> 'sakir.caykara@gmail.com' then
    raise exception 'Yalnızca admin';
  end if;

  update public.account_deletion_requests
  set
    status = 'rejected',
    processed_at = now(),
    processed_by = v_email,
    admin_note = trim(coalesce(p_note, ''))
  where id = p_id
    and status = 'pending'
  returning * into v_row;

  if not found then
    raise exception 'Bekleyen talep bulunamadı.';
  end if;

  return v_row;
end;
$$;

revoke all on function public.admin_reject_deletion_request(uuid, text) from public;
grant execute on function public.admin_reject_deletion_request(uuid, text) to authenticated;

-- ── 30 gün güvenlik ağı (pg_cron + net.http_post) ──────────────────────────
-- Not: pg_cron / pg_net bu projede yoksa bu blok sessizce atlanır.
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron')
     and exists (select 1 from pg_extension where extname = 'pg_net') then
    perform cron.unschedule(jobid)
    from cron.job
    where jobname = 'account-deletion-30d';

    perform cron.schedule(
      'account-deletion-30d',
      '15 3 * * *',
      $cron$
      select net.http_post(
        url := 'https://qycrkqwqrysypvqaipqn.supabase.co/functions/v1/process-account-deletion',
        headers := jsonb_build_object(
          'Content-Type', 'application/json',
          'Authorization', 'Bearer ' || coalesce(
            (select decrypted_secret
             from vault.decrypted_secrets
             where name = 'service_role_key'
             limit 1),
            ''
          ),
          'apikey', coalesce(
            (select decrypted_secret
             from vault.decrypted_secrets
             where name = 'service_role_key'
             limit 1),
            ''
          ),
          'x-cron-secret', coalesce(
            (select decrypted_secret
             from vault.decrypted_secrets
             where name = 'account_deletion_cron_secret'
             limit 1),
            'engelsizclub-account-deletion-cron'
          )
        ),
        body := jsonb_build_object('mode', 'cron_expired'),
        timeout_milliseconds := 120000
      );
      $cron$
    );
  end if;
exception
  when others then
    raise notice 'account-deletion cron kurulamadı: %', SQLERRM;
end $$;

notify pgrst, 'reload schema';
