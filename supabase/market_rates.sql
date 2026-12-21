-- Ana sayfa döviz / altın şeridi: tek satırlık fiyat tablosu + 15 dakikalık zamanlama.
-- app_settings KULLANILMAZ: oradaki her yazım catalog_version'ı artırıp bütün
-- istemcilere kataloğu yeniden indirtir.
-- Yazan: supabase/functions/market-rates (service role). Okuyan: herkes.

create table if not exists public.market_rates (
  id smallint primary key default 1 check (id = 1),
  items jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.market_rates enable row level security;

drop policy if exists market_rates_select on public.market_rates;
create policy market_rates_select on public.market_rates
  for select to anon, authenticated using (true);

revoke all on public.market_rates from anon, authenticated;
grant select on public.market_rates to anon, authenticated;
grant all on public.market_rates to service_role;

-- Fonksiyonu yalnız zamanlayıcı çağırabilsin: rastgele anahtar Vault'ta üretilir.
do $$
begin
  if not exists (select 1 from vault.secrets where name = 'market_rates_key') then
    perform vault.create_secret(
      gen_random_uuid()::text || gen_random_uuid()::text,
      'market_rates_key', 'market-rates fonksiyonu çağrı anahtarı');
  end if;
end $$;

create or replace function public.market_rates_key_ok(p_key text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from vault.decrypted_secrets
    where name = 'market_rates_key' and decrypted_secret = p_key
  );
$$;
revoke all on function public.market_rates_key_ok(text) from public, anon, authenticated;
grant execute on function public.market_rates_key_ok(text) to service_role;

select cron.schedule(
  'market-rates-15dk',
  '*/15 * * * *',
  $$select net.http_post(
    url := 'https://qycrkqwqrysypvqaipqn.supabase.co/functions/v1/market-rates',
    headers := jsonb_build_object(
      'content-type', 'application/json',
      'x-market-key', (select decrypted_secret from vault.decrypted_secrets where name = 'market_rates_key')
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 30000
  );$$
);
