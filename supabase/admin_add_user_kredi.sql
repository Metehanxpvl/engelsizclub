-- Admin: istediği üyeye puan (kredi) yükler
-- Supabase Dashboard → SQL Editor → çalıştır
-- Yalnızca sakir.caykara@gmail.com

create or replace function public.admin_add_user_kredi(
  p_email text,
  p_amount int
)
returns json
language plpgsql
security definer
set search_path = public
as $$
declare
  v_admin text;
  v_email text;
  v_id uuid;
  v_new int;
begin
  v_admin := lower(coalesce(auth.jwt() ->> 'email', ''));
  if v_admin <> 'sakir.caykara@gmail.com' then
    raise exception 'Yalnızca admin puan yükleyebilir';
  end if;

  v_email := lower(trim(coalesce(p_email, '')));
  if v_email = '' then
    raise exception 'Üye e-postası gerekli';
  end if;
  if p_amount is null or p_amount < 1 then
    raise exception 'Puan miktarı en az 1 olmalı';
  end if;
  if p_amount > 1000000 then
    raise exception 'Puan miktarı çok yüksek';
  end if;

  select au.id into v_id
  from auth.users au
  where lower(au.email) = v_email
  limit 1;

  if v_id is null then
    select up.owner_id into v_id
    from public.user_profiles up
    where lower(up.owner_email) = v_email
    limit 1;
  end if;

  if v_id is null then
    raise exception 'Üye bulunamadı';
  end if;

  insert into public.user_profiles (
    owner_id,
    owner_email,
    kredi,
    kredi_welcome_gift,
    updated_at
  )
  values (
    v_id,
    v_email,
    p_amount,
    true,
    now()
  )
  on conflict (owner_id) do update
    set kredi = greatest(0, public.user_profiles.kredi + excluded.kredi),
        owner_email = excluded.owner_email,
        updated_at = now()
  returning kredi into v_new;

  return json_build_object(
    'email', v_email,
    'added', p_amount,
    'kredi', v_new
  );
end;
$$;

revoke all on function public.admin_add_user_kredi(text, int) from public;
grant execute on function public.admin_add_user_kredi(text, int) to authenticated;

notify pgrst, 'reload schema';
