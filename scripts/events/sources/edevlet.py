"""e-Devlet "Belediye Etkinlik Sorgulama" sayfaları.

turkiye.gov.tr/<belediye>-etkinlik-sorgulama sayfaları herkese açık, giriş
istemiyor ve robots.txt her yola izin veriyor. Etkinlikler hazır bir tabloda
(ad, tür, başlangıç, bitiş/süre, adres) geldiği için Gemini gerekmez.

Aylara yayılan "repertuvar" satırları (ör. 2022 → 2026 arası tek tiyatro
satırı) etkinlik değil, oyunun sezonda olduğunu söyler; bunlar atlanır.
Aynı oyunun tek günlük gösterim satırları zaten ayrıca listeleniyor.
"""

from __future__ import annotations

import re
from datetime import date
from urllib.parse import urljoin

from bs4 import BeautifulSoup

from events.base import SourceResult
from events.http_client import EventHttp, FetchError
from events.schema import EventDraft

BASE = "https://www.turkiye.gov.tr/"
MAX_SPAN_DAYS = 90

_DT_RE = re.compile(r"(\d{1,2})[./](\d{1,2})[./](\d{4})(?:\s*-?\s*(\d{1,2}):(\d{2}))?")


def _norm(text: str) -> str:
    return re.sub(r"\s+", " ", text or "").strip()


def _parse_dt(text: str) -> tuple[date | None, str]:
    m = _DT_RE.search(text or "")
    if not m:
        return None, ""
    d, mo, y, hh, mm = m.groups()
    try:
        day = date(int(y), int(mo), int(d))
    except ValueError:
        return None, ""
    time = f"{int(hh):02d}:{mm}" if hh and mm else ""
    if time == "00:00":
        time = ""
    return day, time


def _tr_title(text: str) -> str:
    """BÜYÜK HARF başlığı Türkçe kurallarla "Baş Harfi Büyük" yapar."""
    low = text.replace("I", "ı").replace("İ", "i").lower()
    words = []
    for w in low.split(" "):
        if not w:
            continue
        first = w[0]
        first = "İ" if first == "i" else ("I" if first == "ı" else first.upper())
        words.append(first + w[1:])
    return " ".join(words)


def _col_index(headers: list[str], *needles: str) -> int:
    for i, h in enumerate(headers):
        low = h.lower()
        if any(n in low for n in needles):
            return i
    return -1


def parse_edevlet_table(
    html: str,
    *,
    city: str,
    venue: str,
    source_id: str,
    page_url: str,
    today: date,
) -> tuple[list[EventDraft], int]:
    """(taslaklar, atlanan_repertuvar_sayısı)."""
    soup = BeautifulSoup(html, "html.parser")
    drafts: list[EventDraft] = []
    skipped_long = 0
    for table in soup.find_all("table"):
        head_cells = table.select("thead th") or table.find("tr").find_all(["th", "td"])
        headers = [_norm(c.get_text(" ")) for c in head_cells]
        i_name = _col_index(headers, "etkinlik adı", "adı")
        i_type = _col_index(headers, "tür")
        i_start = _col_index(headers, "başlangıç")
        i_end = _col_index(headers, "bitiş")
        i_addr = _col_index(headers, "adres")
        if i_name < 0 or i_start < 0:
            continue
        body_rows = table.select("tbody tr") or table.find_all("tr")[1:]
        for tr in body_rows:
            cells = tr.find_all("td")
            if len(cells) <= max(i_name, i_start):
                continue
            title = _norm(cells[i_name].get_text(" "))
            if not title:
                continue
            start, start_time = _parse_dt(cells[i_start].get_text(" "))
            if start is None:
                continue
            end = None
            if 0 <= i_end < len(cells):
                end, _ = _parse_dt(cells[i_end].get_text(" "))
            if end is None or end < start:
                end = start
            if (end - start).days > MAX_SPAN_DAYS:
                skipped_long += 1
                continue
            if end < today:
                continue
            category = _norm(cells[i_type].get_text(" ")) if 0 <= i_type < len(cells) else ""
            addr = _norm(cells[i_addr].get_text(" ")) if 0 <= i_addr < len(cells) else ""
            if addr in {"-", "—"}:
                addr = ""
            link = ""
            a = tr.find("a", href=True)
            if a:
                link = urljoin(page_url, a["href"])
            place = addr.split(",")[0].strip() if addr else ""
            if start == end:
                when = start.strftime("%d.%m.%Y")
            else:
                when = f"{start.strftime('%d.%m.%Y')} – {end.strftime('%d.%m.%Y')}"
            if start_time:
                when = f"{when}, {start_time}"
            desc_bits = [b for b in (category, addr) if b]
            drafts.append(
                EventDraft(
                    title=_tr_title(title) if title.isupper() else title,
                    city=city,
                    venue_name=place or venue,
                    event_date=when,
                    description=" · ".join(desc_bits),
                    source_url=link or page_url,
                    source_type="belediye",
                    source_id=source_id,
                    start_time=start_time,
                    category=category,
                    date_source="edevlet",
                    accessibility_text=addr,
                )
            )
    return drafts, skipped_long


class EdevletBelediyeSource:
    def __init__(self, *, slug: str, city: str, name: str) -> None:
        self.id = f"edevlet-{slug}"
        self.name = f"{name} (e-Devlet)"
        self.source_type = "belediye"
        self.start_url = f"{BASE}{slug}-etkinlik-sorgulama"
        self.city = city
        self.venue = name

    def harvest(self, http: EventHttp, today: date) -> SourceResult:
        try:
            fetched = http.get_text(self.start_url)
        except FetchError as exc:
            return SourceResult(self.id, False, error=str(exc))
        if fetched is None:
            return SourceResult(self.id, False, skipped="robots.txt bu yolu yasaklıyor")
        url, html = fetched
        if not html or "404" in url.rsplit("/", 1)[-1]:
            return SourceResult(self.id, True, events=[])
        drafts, _ = parse_edevlet_table(
            html,
            city=self.city,
            venue=self.venue,
            # Aynı belediyenin web sitesi kaynağıyla aynı anahtar: iki kaynakta
            # da çıkan etkinlik uygulamada tek kart olur.
            source_id=f"belediye:{self.city}:{self.venue}",
            page_url=url,
            today=today,
        )
        live = []
        undated = 0
        for draft in drafts:
            row = draft.enriched(today)
            if row["needs_review"] or row["date_status"] == "unknown":
                undated += 1
                continue
            if row["date_status"] == "past":
                continue
            live.append(draft)
        return SourceResult(self.id, True, events=live, undated=undated)
