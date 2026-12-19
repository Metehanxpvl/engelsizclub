-- 2. el ilanlarda "Mesaj Gönder" ile giden ilk otomatik mesaj:
-- "Merhaba, “[İlan Başlığı]” ilanınızla ilgileniyorum. Detaylı bilgi alabilir miyim?"
-- Bu metin de otomatik ilk mesaj sayılsın (çift bildirim / çift push olmasın).
-- Dashboard SQL Editor → Run.

create or replace function public.is_auto_teklif_chat(body text)
returns boolean
language sql
immutable
as $$
  select
    position('teklif verdim' in lower(coalesce(body, ''))) > 0
    or position('görüşmek istiyorum' in lower(coalesce(body, ''))) > 0
    or position('gorusmek istiyorum' in lower(coalesce(body, ''))) > 0
    or position('ilanınızla ilgileniyorum' in lower(coalesce(body, ''))) > 0;
$$;

-- trg_fcm_db: otomatik ilk mesajda ikinci push gitmesin
-- (mevcut "teklif verdim" kontrolüne is_auto_teklif_chat eklenir, başka hiçbir şey değişmez).
do $$
declare d text;
begin
  d := pg_get_functiondef('public.trg_fcm_db()'::regprocedure);
  if position('is_auto_teklif_chat' in d) > 0 then
    return;
  end if;
  d := replace(
    d,
    E'position(\r\n       ''teklif verdim'' in lower(coalesce(to_jsonb(new) ->> ''body'', ''''))\r\n     ) > 0',
    E'(position(\r\n       ''teklif verdim'' in lower(coalesce(to_jsonb(new) ->> ''body'', ''''))\r\n     ) > 0\r\n     or public.is_auto_teklif_chat(to_jsonb(new) ->> ''body''))'
  );
  if position('is_auto_teklif_chat' in d) = 0 then
    raise exception 'trg_fcm_db: beklenen kalıp bulunamadı, değişiklik yapılmadı';
  end if;
  execute d;
end $$;
