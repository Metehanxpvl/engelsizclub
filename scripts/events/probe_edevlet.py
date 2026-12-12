#!/usr/bin/env python3
"""GEÇİCİ deneme: e-Devlet belediye etkinlik sorgulama sayfalarını yoklar.

Veritabanına hiçbir şey yazmaz. Test dalı birleşmeden önce silinecek.
"""

from __future__ import annotations

import sys
import time
from pathlib import Path

import httpx
from bs4 import BeautifulSoup

UA = "EngelsizClubBot/1.0 (+https://engelsizclub.com; aile etkinlikleri)"

ILLER = (
    "adana adiyaman afyonkarahisar agri aksaray amasya ankara antalya ardahan artvin "
    "aydin balikesir bartin batman bayburt bilecik bingol bitlis bolu burdur bursa "
    "canakkale cankiri corum denizli diyarbakir duzce edirne elazig erzincan erzurum "
    "eskisehir gaziantep giresun gumushane hakkari hatay igdir isparta istanbul izmir "
    "kahramanmaras karabuk karaman kars kastamonu kayseri kilis kirikkale kirklareli "
    "kirsehir kocaeli konya kutahya malatya manisa mardin mersin mugla mus nevsehir "
    "nigde ordu osmaniye rize sakarya samsun sanliurfa siirt sinop sirnak sivas "
    "tekirdag tokat trabzon tunceli usak van yalova yozgat zonguldak"
).split()


def rows_of(html: str) -> int:
    soup = BeautifulSoup(html, "html.parser")
    best = 0
    for table in soup.find_all("table"):
        n = len(table.select("tbody tr")) or max(len(table.find_all("tr")) - 1, 0)
        best = max(best, n)
    return best


def main() -> int:
    out = Path("probe_out")
    out.mkdir(exist_ok=True)
    found: list[str] = []
    with httpx.Client(follow_redirects=True, timeout=25.0, headers={"User-Agent": UA}) as http:
        for il in ILLER:
            for kind in ("buyuksehir-belediyesi", "belediyesi"):
                slug = f"{il}-{kind}-etkinlik-sorgulama"
                url = f"https://www.turkiye.gov.tr/{slug}"
                try:
                    res = http.get(url)
                except Exception as exc:  # noqa: BLE001
                    print(f"{slug}\tERR\t{exc}", flush=True)
                    time.sleep(1.0)
                    continue
                n = rows_of(res.text) if res.status_code == 200 else 0
                final = str(res.url).replace("https://www.turkiye.gov.tr/", "")
                print(f"{slug}\t{res.status_code}\trows={n}\tfinal={final}", flush=True)
                if n:
                    found.append(f"{slug}\t{n}")
                    if len(found) <= 3:
                        (out / f"{slug}.html").write_text(res.text, encoding="utf-8")
                time.sleep(1.0)
                if n:
                    break
    print("\n=== BULUNANLAR ===")
    for line in found:
        print(line)
    print(f"toplam {len(found)} belediye")
    return 0


if __name__ == "__main__":
    sys.exit(main())
