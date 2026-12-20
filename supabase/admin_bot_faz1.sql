-- Engelsiz Admin botu — Faz 1 (20.12.2026)
-- Tekrar çalıştırılabilir. Mevcut hiçbir tabloyu ve veriyi değiştirmez.
--
-- 1) bot_kilit: aynı Telegram düğmesine art arda basılınca ya da Telegram aynı
--    mesajı tekrar gönderince işin ikinci kez başlamasını engeller.
--    "sayac:YYYY-MM-DD" satırı o gün engellenen tekrar sayısını tutar.
-- 2) trigger_github_news_collectors: update_global_news.yml artık sabah
--    tetiklenmez; yalnız kendi gece çalışması (00:37 TR) kalır.

create table if not exists public.bot_kilit (
  key text primary key,
  at timestamptz not null default now(),
  tekrar integer not null default 0
);
alter table public.bot_kilit enable row level security;
revoke all on public.bot_kilit from anon, authenticated;

create or replace function public.bot_kilit_al(p_key text, p_sn integer)
returns boolean
language plpgsql
set search_path = public
as $$
declare
  ok boolean;
  gun text := 'sayac:' || to_char(now() at time zone 'Europe/Istanbul', 'YYYY-MM-DD');
begin
  insert into bot_kilit(key) values (p_key)
  on conflict (key) do update set at = now(), tekrar = 0
    where bot_kilit.at < now() - make_interval(secs => greatest(p_sn, 1))
  returning true into ok;

  if ok then
    if random() < 0.02 then
      delete from bot_kilit where at < now() - interval '2 days' and key not like 'sayac:%';
    end if;
    return true;
  end if;

  update bot_kilit set tekrar = tekrar + 1 where key = p_key;
  insert into bot_kilit(key, tekrar) values (gun, 1)
  on conflict (key) do update set tekrar = bot_kilit.tekrar + 1;
  return false;
end;
$$;
revoke all on function public.bot_kilit_al(text, integer) from public, anon, authenticated;
grant execute on function public.bot_kilit_al(text, integer) to service_role;

create or replace function public.trigger_github_news_collectors()
 returns void
 language plpgsql
 security definer
 set search_path to 'public', 'extensions'
as $function$
declare
  tok text;
  base text := 'https://api.github.com/repos/Metehanxpvl/engelsizclub/actions/workflows/';
  w text;
  hdrs jsonb;
begin
  select decrypted_secret into tok from vault.decrypted_secrets where name = 'github_dispatch_token' limit 1;
  if tok is null then
    raise warning 'github_dispatch_token vault secret yok';
    return;
  end if;
  hdrs := jsonb_build_object(
    'Authorization', 'Bearer ' || tok,
    'Accept', 'application/vnd.github+json',
    'X-GitHub-Api-Version', '2022-11-28',
    'User-Agent', 'engelsizclub-supabase-cron',
    'Content-Type', 'application/json');
  -- update_global_news.yml çıkarıldı: kendi cron'u (00:37 TR) yeterli.
  foreach w in array array['useful-content-collector.yml','daily-news-scan.yml'] loop
    perform net.http_post(url := base || w || '/dispatches', body := '{"ref":"main"}'::jsonb, headers := hdrs);
  end loop;
  perform net.http_post(url := base || 'scan.yml/dispatches', body := '{"ref":"main","inputs":{"mode":"all"}}'::jsonb, headers := hdrs);
end;
$function$;
