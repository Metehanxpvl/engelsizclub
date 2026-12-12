import json
import sys
import unittest
from datetime import date
from pathlib import Path

SCRIPT_DIR = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(SCRIPT_DIR))

from avm_event_dates import event_is_live, make_dedupe_key
from avm_scraper import events_upsert_row
from events.jsonld import extract_jsonld_events
from events.schema import EventDraft
from events.sources.html_cards import harvest_html
from events.health import update as update_health

FIXTURE = Path(__file__).resolve().parent / "fixtures" / "jsonld_event.html"
TODAY = date(2026, 10, 30)


class JsonLdFixtureTest(unittest.TestCase):
    def test_extracts_schema_event(self):
        html = FIXTURE.read_text(encoding="utf-8")
        rows = extract_jsonld_events(html)
        self.assertEqual(len(rows), 1)
        self.assertEqual(rows[0]["event_name"], "Çocuk Atölyesi")
        self.assertTrue(str(rows[0]["event_date"]).startswith("2026-11-10"))
        self.assertEqual(rows[0]["date_source"], "jsonld")

    def test_harvest_prefers_jsonld(self):
        html = FIXTURE.read_text(encoding="utf-8")
        drafts = harvest_html(
            html,
            city="İstanbul",
            venue="İstanbul Modern",
            source_type="muze",
            source_id="istanbul-modern",
            page_url="https://example.org/etkinlikler",
            today=TODAY,
        )
        self.assertGreaterEqual(len(drafts), 1)
        self.assertEqual(drafts[0].title, "Çocuk Atölyesi")
        self.assertEqual(drafts[0].date_source, "jsonld")
        row = drafts[0].enriched(TODAY)
        self.assertEqual(row["date_status"], "upcoming")
        self.assertIn("rampa", row["accessibility_tags"])
        self.assertTrue(event_is_live(row["event_date"], TODAY))
        self.assertEqual(len(row["dedupe_key"]), 64)


class SchemaTest(unittest.TestCase):
    def test_unknown_needs_review(self):
        draft = EventDraft(
            title="Animasyon",
            city="Adana",
            venue_name="M1 Adana",
            event_date="Devam ediyor",
            source_type="avm",
        )
        row = draft.enriched(TODAY)
        self.assertEqual(row["date_status"], "unknown")
        self.assertTrue(row["needs_review"])
        self.assertIsNone(row["end_date"])

    def test_dedupe_stable(self):
        a = make_dedupe_key("avm:Adana:M1", "Oyun Akademisi", date(2026, 6, 26))
        b = make_dedupe_key("avm:Adana:M1", "oyun akademisi", date(2026, 6, 26))
        self.assertEqual(a, b)

    def test_health_streak(self):
        streaks: dict[str, int] = {}
        self.assertEqual(update_health(streaks, "ibb", True), 1)
        self.assertEqual(update_health(streaks, "ibb", True), 2)
        self.assertEqual(update_health(streaks, "ibb", True), 3)
        self.assertEqual(update_health(streaks, "ibb", False), 0)


class EventsUpsertRowTest(unittest.TestCase):
    def test_drops_fields_that_break_events_table(self):
        row = events_upsert_row(
            {
                "city": "İstanbul",
                "avm_name": "Forum",
                "event_name": "Atölye",
                "event_date": "2026-11-20",
                "description": "Aile",
                "source": "avm_scrape",
                "external_id": "abc",
                "source_id": "avm:İstanbul:Forum",
                "dedupe_key": "abc",
            }
        )
        self.assertEqual(row["city"], "İstanbul")
        self.assertEqual(row["dedupe_key"], "abc")
        self.assertNotIn("source", row)
        self.assertNotIn("external_id", row)
        self.assertNotIn("source_id", row)

    def test_keeps_core_event_fields(self):
        row = events_upsert_row(
            {
                "city": "Ankara",
                "avm_name": "Armada",
                "event_name": "Konser",
                "event_date": "2026-12-01",
                "description": "",
            }
        )
        self.assertEqual(
            set(row),
            {"city", "avm_name", "event_name", "event_date", "description"},
        )


EDEVLET_HTML = """
<table><thead><tr><th>Etkinlik Adı</th><th>Etkinlik Türü</th>
<th>Etkinlik Başlangıç Zamanı</th><th>Etkinlik Bitiş Zamanı / Tahmini Süre</th>
<th>Etkinlik Adresi</th><th>Etkinlik Katılım Şartı</th><th>İşlem</th></tr></thead>
<tbody>
<tr><td>AMAK-I HAYAL</td><td>Tiyatro</td><td>10/09/2022</td><td>31/12/2026</td>
<td>Konya Şehir Tiyatrosu, Karatay/Konya</td><td>-</td><td><a href="/x?id=1">Detay</a></td></tr>
<tr><td>Bando ve Mehteran Takımı</td><td>Konser</td><td>14/11/2026 - 14:30</td><td>14/11/2026</td>
<td>-</td><td>-</td><td><a href="/x?id=2">Detay</a></td></tr>
<tr><td>Konya Okulu - Rıfat Oral</td><td>Konferans/Söyleşi</td><td>15/11/2026 - 20:00:00</td>
<td>2 saat</td><td>Taş Bina, Meram/Konya</td><td>-</td><td><a href="/x?id=3">Detay</a></td></tr>
<tr><td>Eski Konser</td><td>Konser</td><td>01/10/2026</td><td>01/10/2026</td><td>-</td><td>-</td><td></td></tr>
</tbody></table>
"""


class EdevletTableTest(unittest.TestCase):
    def test_parses_rows_and_skips_repertoire_and_past(self):
        from events.sources.edevlet import parse_edevlet_table

        drafts, long_rows = parse_edevlet_table(
            EDEVLET_HTML,
            city="Konya",
            venue="Konya Büyükşehir Belediyesi",
            source_id="edevlet-konya",
            page_url="https://www.turkiye.gov.tr/konya-buyuksehir-belediyesi-etkinlik-sorgulama",
            today=TODAY,
        )
        self.assertEqual(long_rows, 1)
        self.assertEqual([d.title for d in drafts], ["Bando ve Mehteran Takımı", "Konya Okulu - Rıfat Oral"])
        first, second = drafts
        self.assertEqual(first.venue_name, "Konya Büyükşehir Belediyesi")
        self.assertEqual(first.start_time, "14:30")
        self.assertEqual(second.venue_name, "Taş Bina")
        self.assertEqual(second.start_time, "20:00")
        row = second.enriched(TODAY)
        self.assertEqual(row["start_date"], "2026-11-15")
        self.assertEqual(row["end_date"], "2026-11-15")
        self.assertEqual(row["date_status"], "upcoming")
        self.assertTrue(first.source_url.endswith("/x?id=2"))

    def test_turkish_title_case(self):
        from events.sources.edevlet import _tr_title

        self.assertEqual(_tr_title("FOTOĞRAF SÖYLEŞİLERİ"), "Fotoğraf Söyleşileri")
        self.assertEqual(_tr_title("HİÇU'DA YOLCULUK"), "Hiçu'da Yolculuk")
        self.assertEqual(_tr_title("IŞIK OYUNU"), "Işık Oyunu")


class RegistryImportTest(unittest.TestCase):
    def test_registry_loads(self):
        from events.registry import SKIPPED_SOURCES, SOURCES

        self.assertGreaterEqual(len(SOURCES), 3)
        self.assertTrue(any(s["name"].startswith("Biletix") for s in SKIPPED_SOURCES))
        payload = json.dumps(
            [{"id": s.id, "type": s.source_type} for s in SOURCES]
        )
        self.assertIn("akbank-sanat", payload)


if __name__ == "__main__":
    unittest.main()
