// Instagram raporları ve içerik isteği.
import { type Any, IG_TOKEN, IG_USER_ID, DAY, DEFAULT_ACCOUNTS, db, json, esc, n, firstLine, send, buttons, getState, setState, gemini } from "./core.ts";

export async function ig(path: string, params: Record<string, string>): Promise<Any> {
  const r = await fetch(`https://graph.facebook.com/${path}?${new URLSearchParams({ ...params, access_token: IG_TOKEN })}`,
    { signal: AbortSignal.timeout(30_000) });
  const j = await r.json().catch(() => ({}));
  if (j?.error) throw new Error(j.error.message || "Instagram hatası");
  return j;
}
export async function pool<T, R>(items: T[], size: number, fn: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = [];
  for (let i = 0; i < items.length; i += size) out.push(...await Promise.all(items.slice(i, i + size).map(fn)));
  return out;
}
export async function accounts(): Promise<string[]> {
  const v = await getState("trend_accounts");
  return Array.isArray(v?.list) && v.list.length ? v.list : DEFAULT_ACCOUNTS;
}

/** Takip listesindeki sayfaların son `days` gündeki gönderileri. */
export async function rivals(days: number) {
  const bad: string[] = [];
  const posts: Any[] = [];
  await pool(await accounts(), 6, async (u) => {
    const get = (limit: number) => ig(IG_USER_ID, {
      fields: `business_discovery.username(${u}){username,media.limit(${limit}){id,caption,like_count,comments_count,media_type,media_product_type,permalink,timestamp}}`,
    });
    try {
      const b = (await get(60).catch(() => get(25))).business_discovery;
      const media: Any[] = b?.media?.data ?? [];
      const s = media.map((m) => Number(m.like_count) || 0).sort((a, c) => a - c);
      const mid = s[Math.floor(s.length / 2)] || 0;
      for (const m of media) {
        if (Date.now() - Date.parse(m.timestamp) > days * DAY) continue;
        posts.push({ ...m, account: b.username, ratio: mid ? (Number(m.like_count) || 0) / mid : 0 });
      }
    } catch (e) {
      console.error("rival", u, String(e).slice(0, 150));
      bad.push(u);
    }
  });
  return { posts, bad };
}

/** Kendi gönderilerimiz; insights okunamazsa o değerler null kalır. */
export async function mine(days: number, insights = true) {
  const fresh = (m: Any) => Date.now() - Date.parse(m.timestamp) <= days * DAY;
  const list: Any[] = [];
  let after = "";
  for (let i = 0; i < 8; i++) {
    const j = await ig(`${IG_USER_ID}/media`, {
      fields: "id,caption,like_count,comments_count,media_type,media_product_type,permalink,timestamp", limit: "60",
      ...(after ? { after } : {}),
    });
    const data: Any[] = j.data ?? [];
    list.push(...data.filter(fresh));
    after = j.paging?.cursors?.after ?? "";
    if (!after || !j.paging?.next || !data.length || !fresh(data.at(-1))) break;
  }
  if (!insights) return list;
  return await pool(list, 8, async (m) => {
    try {
      const r = await ig(`${m.id}/insights`, { metric: "reach,saved,shares" });
      const v = Object.fromEntries((r.data ?? []).map((x: Any) => [x.name, Number(x.values?.[0]?.value ?? 0)]));
      return { ...m, reach: v.reach ?? null, saved: v.saved ?? null, shares: v.shares ?? null };
    } catch (e) {
      console.error("insights", m.id, String(e).slice(0, 150));
      return { ...m, reach: null, saved: null, shares: null };
    }
  });
}
export const ICON: Record<string, string> = { REELS: "🎬", CAROUSEL_ALBUM: "🖼", IMAGE: "📷", VIDEO: "🎬" };
export const icon = (m: Any) => ICON[m.media_product_type] ?? ICON[m.media_type] ?? "📷";
export const sum = (a: Any[], k: string) => a.reduce((t, m) => t + (Number(m[k]) || 0), 0);
export const link = (m: Any, max = 70) => `<a href="${esc(m.permalink)}">${esc(firstLine(m.caption, max))}</a>`;
export const statLine = (m: Any) =>
  `❤️ ${n(m.like_count)} · 💬 ${n(m.comments_count)}` +
  (m.saved == null ? "" : ` · 🔖 ${n(m.saved)} · 📤 ${n(m.shares)} · 👁 ${n(m.reach)}`);


export async function topLiked() {
  await send("🔎 Takip ettiğin sayfalara bakıyorum, yarım dakika sürebilir…");
  const { posts, bad } = await rivals(30);
  // Aynı sayfa listeyi doldurmasın: sayfa başına en fazla 2.
  const per: Record<string, number> = {};
  const top = posts.filter((m) => m.like_count != null)
    .sort((a, b) => b.like_count - a.like_count)
    .filter((m) => (per[m.account] = (per[m.account] ?? 0) + 1) <= 2).slice(0, 10);
  if (!top.length) return await send("Son 30 günde okunabilen gönderi bulamadım.");
  await send(`🔎 <b>En çok beğenilenler</b> — son 30 gün\n\n` +
    top.map((m, i) => `<b>${i + 1}.</b> ${icon(m)} @${esc(m.account)}\n${link(m)}\n❤️ ${n(m.like_count)} · 💬 ${n(m.comments_count)}`).join("\n\n") +
    `\n\nSayfa başına en fazla 2 gönderi gösteriyorum. Beğenisini gizleyen gönderiler listede yok.` +
    (bad.length ? `\n⚠️ Okunamayan: ${bad.map((b) => "@" + esc(b)).join(", ")}` : ""));
}

export async function performance() {
  await send("📊 Gönderilerine bakıyorum…");
  const [me, list] = await Promise.all([ig(IG_USER_ID, { fields: "followers_count" }), mine(30)]);
  if (!list.length) return await send("Son 30 günde gönderi yok.");
  const ok = list.filter((m) => m.reach != null);
  const best = (k: string) => [...ok].sort((a, b) => (b[k] ?? 0) - (a[k] ?? 0)).slice(0, 3);
  const block = (title: string, a: Any[]) => `<b>${title}</b>\n` + a.map((m, i) => `${i + 1}. ${icon(m)} ${link(m, 55)}\n${statLine(m)}`).join("\n");
  const byLike = [...list].sort((a, b) => (b.like_count ?? 0) - (a.like_count ?? 0)).slice(0, 3);
  const missing = list.length - ok.length;
  await send(`📊 <b>Performansım</b> — son 30 gün\n\n👥 Takipçi: <b>${n(me.followers_count)}</b>\n📝 Gönderi: <b>${list.length}</b>\n` +
    `❤️ ${n(sum(list, "like_count"))} beğeni · 💬 ${n(sum(list, "comments_count"))} yorum\n` +
    (ok.length ? `🔖 ${n(sum(ok, "saved"))} kaydetme · 📤 ${n(sum(ok, "shares"))} paylaşım\n👁 Gönderi başına ortalama erişim: <b>${n(Math.round(sum(ok, "reach") / ok.length))}</b>\n\n` +
      block("🔖 En çok kaydedilen", best("saved")) + "\n\n" + block("📤 En çok gönderilen", best("shares"))
      : `\n` + block("❤️ En çok beğenilen", byLike)) +
    (missing ? `\n\nℹ️ ${missing} gönderinin kaydetme/erişim verisi okunamadı.` : ""));
}

export async function weekly(auto = false) {
  if (!auto) await send("📈 Haftalık raporu hazırlıyorum…");
  const [me, list, snap] = await Promise.all([
    ig(IG_USER_ID, { fields: "followers_count" }), mine(14), getState("menu_followers"),
  ]);
  const cut = Date.now() - 7 * DAY;
  const cur = list.filter((m) => Date.parse(m.timestamp) >= cut);
  const prev = list.filter((m) => Date.parse(m.timestamp) < cut);
  const diff = (k: string) => {
    const a = sum(cur, k), b = sum(prev, k);
    return `${n(a)}` + (b ? ` (${a >= b ? "▲" : "▼"} %${Math.abs(Math.round((a - b) / b * 100))})` : "");
  };
  let follow = "";
  if (snap?.count && Date.now() - snap.at > 5 * DAY) {
    const d = me.followers_count - snap.count;
    follow = ` (${d >= 0 ? "+" : ""}${n(d)}, ${Math.round((Date.now() - snap.at) / DAY)} günde)`;
  }
  if (!snap?.at || Date.now() - snap.at > 6 * DAY) await setState("menu_followers", { count: me.followers_count, at: Date.now() });
  const score = (m: Any) => (m.saved ?? 0) * 3 + (m.shares ?? 0) * 3 + (m.comments_count ?? 0) * 2 + (m.like_count ?? 0);
  const rank = [...cur].sort((a, b) => score(b) - score(a));
  let tips = "";
  if (rank.length >= 2) {
    try {
      const out = await gemini(`Engelsiz Club Instagram hesabının bu haftaki gönderileri ve gerçek sayıları aşağıda. Yalnız bu verilere dayanarak gelecek hafta için 2 kısa, somut öneri yaz (konu/format/hook). Sayı uydurma, az veriyle kesin hüküm verme. "Engelli çocuk" yerine "özel gereksinimli çocuk" de.
${rank.map((m) => `- [${m.media_product_type || m.media_type}] ${firstLine(m.caption, 140)} | beğeni ${m.like_count}, yorum ${m.comments_count}, kaydetme ${m.saved ?? "?"}, paylaşım ${m.shares ?? "?"}, erişim ${m.reach ?? "?"}`).join("\n")}
Yalnız JSON: {"oneriler":["",""]}`, 700);
      const a = (Array.isArray(out?.oneriler) ? out.oneriler : []).map(String).filter(Boolean).slice(0, 2);
      if (a.length) tips = `\n\n💡 <b>Gelecek hafta için</b>\n${a.map((x: string) => `• ${esc(x)}`).join("\n")}`;
    } catch { /* öneri olmadan gönder */ }
  }
  await send(`📈 <b>Haftalık rapor</b> — son 7 gün, önceki 7 günle\n\n👥 Takipçi: <b>${n(me.followers_count)}</b>${follow}\n📝 Gönderi: ${cur.length} (önceki hafta ${prev.length})\n` +
    `❤️ Beğeni: ${diff("like_count")}\n💬 Yorum: ${diff("comments_count")}\n🔖 Kaydetme: ${diff("saved")}\n📤 Paylaşım: ${diff("shares")}\n👁 Erişim toplamı: ${diff("reach")}` +
    (rank.length ? `\n\n🏆 <b>En iyi</b>\n${icon(rank[0])} ${link(rank[0])}\n${statLine(rank[0])}` : "\n\nBu hafta gönderi yok.") +
    (rank.length > 1 ? `\n\n🐢 <b>En zayıf</b>\n${icon(rank.at(-1))} ${link(rank.at(-1))}\n${statLine(rank.at(-1))}` : "") + tips);
}

export async function opportunities() {
  await send("🎯 Rakiplerde tutan konuları senin gönderilerinle karşılaştırıyorum, 1 dakika sürebilir…");
  const [{ posts }, own, { data: ideas }] = await Promise.all([
    rivals(30), mine(120, false),
    db().from("admin_ideas").select("title").order("id", { ascending: false }).limit(100),
  ]);
  const top = posts.filter((m) => m.ratio >= 1.5 && m.caption).sort((a, b) => b.ratio - a.ratio).slice(0, 25);
  if (!top.length) return await send("Son 30 günde öne çıkan konu bulamadım.");
  const out = await gemini(`Engelsiz Club; özel gereksinimli bireyler ve aileleri için haklar, destekler, uzmanlar ve ikinci el ilanlar sunan Türkçe bir uygulama ve Instagram sayfası.

A) Benzer sayfalarda kendi ortalamasının üstünde ilgi gören gönderiler:
${top.map((m, i) => `[${i}] @${m.account} (${m.ratio.toFixed(1)}x): ${String(m.caption).replace(/\s+/g, " ").slice(0, 300)}`).join("\n")}

B) BİZİM paylaştıklarımız:
${own.map((m) => `- ${String(m.caption ?? "").replace(/\s+/g, " ").slice(0, 220)}`).join("\n")}

C) Fikir listemizde olanlar:
${(ideas ?? []).map((i: Any) => `- ${i.title}`).join("\n")}

Görev: A'da ilgi gören ama B'de ve C'de HİÇ geçmeyen (bir gönderide madde olarak bile geçmeyen) en fazla 5 farklı konu seç. Engelsiz Club takipçisine gerçekten yarayan konular olsun; çekiliş, kişisel duyuru, kuruma özel haberleri alma. Her biri için:
"src": A'daki numara, "konu": kısa konu adı, "hook": merak uyandıran, abartısız ilk cümle, "format": "karusel" ya da "reels", "neden": tek kısa cümle.
Rakam, tarih, tutar uydurma. "Engelli çocuk" yerine "özel gereksinimli çocuk" de. Uygun konu yoksa boş liste ver.
Yalnız JSON: {"konular":[{"src":0,"konu":"","hook":"","format":"karusel","neden":""}]}`, 2500);
  const list: Any[] = (Array.isArray(out?.konular) ? out.konular : [])
    .filter((k: Any) => k?.konu && top[Number(k.src)]).slice(0, 5);
  if (!list.length) return await send("🎯 Rakiplerde tutan konuların hepsini zaten paylaşmışsın ya da fikir listende var. 👏");
  const stamp = Date.now().toString(36);
  await setState("menu_firsat", {
    stamp, list: list.map((k) => ({ konu: String(k.konu), hook: String(k.hook ?? ""), format: String(k.format ?? ""), url: top[Number(k.src)].permalink })),
  });
  await send(`🎯 <b>Konu fırsatları</b>\nBaşka sayfalarda tuttu, sende henüz yok:\n\n` +
    list.map((k, i) => {
      const m = top[Number(k.src)];
      return `<b>${i + 1}. ${esc(k.konu)}</b> (${esc(k.format)})\n🪝 ${esc(k.hook)}\n🎯 ${esc(k.neden)}\n🔗 <a href="${esc(m.permalink)}">@${esc(m.account)}</a>, ortalamasının ${m.ratio.toFixed(1)} katı beğeni`;
    }).join("\n\n"),
    buttons(list.map((k, i) => [{ text: `💡 ${i + 1}. fikir listeme ekle`, callback_data: `mnop:${stamp}-${i}` }])));
}


export async function requestContent(text: string) {
  let title = firstLine(text, 70), warn = "";
  try {
    const own = await mine(180, false);
    const out = await gemini(`Engelsiz Club Instagram'ı için istenen içerik: "${text.slice(0, 800)}"
1) "title": en fazla 70 karakter Türkçe başlık. "Engelli çocuk" yerine "özel gereksinimli çocuk" de.
2) "same": aşağıdaki eski gönderilerden bu konuyu GERÇEKTEN işlemiş olanların numaraları (yoksa boş).
${own.map((m, i) => `[${i}] ${String(m.caption ?? "").replace(/\s+/g, " ").slice(0, 220)}`).join("\n")}
Yalnız JSON: {"title":"","same":[]}`, 500);
    if (out?.title) title = String(out.title).slice(0, 90);
    const same = (Array.isArray(out?.same) ? out.same : []).map((i: Any) => own[Number(i)]).filter(Boolean).slice(0, 3);
    if (same.length) warn = `\n\n⚠️ <b>Bunu daha önce paylaşmış olabilirsin:</b>\n${same.map((m: Any) => "• " + link(m)).join("\n")}`;
  } catch (e) {
    console.error("content", String(e).slice(0, 200));
    warn = "\n\nℹ️ Daha önce paylaşılıp paylaşılmadığını kontrol edemedim.";
  }
  const { data, error } = await db().from("admin_ideas").insert({ title, note: text.slice(0, 3000) }).select("id").single();
  if (error || !data) return await send(`⚠️ Kaydedilemedi: ${esc(error?.message)}`);
  await send(`✍️ <b>#${data.id}</b> ${esc(title)}${warn}\n\nHangisini hazırlayayım?`, buttons([
    [{ text: "🖼 Karusel yap", callback_data: `icar:${data.id}` }, { text: "📷 Görsel yap", callback_data: `iimg:${data.id}` }],
    [{ text: "🧭 Karusel türünü seç", callback_data: `rd:ft:${data.id}` }, { text: "🎬 Reels", callback_data: `rl:sec:${data.id}` }],
    [{ text: "🗑 Vazgeç, sil", callback_data: `idel:${data.id}` }],
  ]));
}


