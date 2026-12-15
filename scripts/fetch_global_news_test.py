#!/usr/bin/env python3
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from fetch_global_news import (
    CATEGORIES,
    SOURCES,
    extract_json_object,
    guess_category,
    item_id,
    looks_turkish,
    mark_quota,
    merge_item,
    parse_rss,
    published_ts,
    quota_hit,
    strip_html,
    to_iso8601,
    with_iso_published,
)


class GlobalNewsHelpersTest(unittest.TestCase):
    def test_ten_named_sources(self):
        ids = {s["id"] for s in SOURCES}
        self.assertIn("disability-scoop", ids)
        self.assertIn("bbc-disability", ids)
        self.assertIn("ieee-spectrum", ids)
        self.assertEqual(len(SOURCES), 7)
        self.assertNotIn("the-mighty", ids)
        self.assertNotIn("mnt", ids)
        for source in SOURCES:
            for url in source["rss"]:
                self.assertNotIn("worldblindunion.org", url)
                self.assertNotIn("genetics.xml", url)
                self.assertNotIn("full.xml", url)
                self.assertNotIn("medicalnewstoday.com", url)
        for extra in ("spor", "egitim", "istihdam", "sosyal", "kultur", "yasam"):
            self.assertIn(extra, CATEGORIES)
        self.assertIn("erisilebilirlik", CATEGORIES)

    def test_item_id_stable(self):
        a = item_id("https://www.disabilityscoop.com/foo")
        b = item_id("HTTPS://WWW.DISABILITYSCOOP.COM/FOO")
        self.assertEqual(a, b)
        self.assertEqual(len(a), 24)

    def test_parse_rss(self):
        xml = """<?xml version="1.0"?>
        <rss><channel>
          <item>
            <title>Stem cell trial for wheelchair users</title>
            <link>https://example.com/a</link>
            <description>&lt;p&gt;New recruiting study.&lt;/p&gt;</description>
          </item>
        </channel></rss>
        """
        items = parse_rss(xml)
        self.assertEqual(len(items), 1)
        self.assertEqual(items[0]["url"], "https://example.com/a")
        self.assertIn("recruiting", items[0]["summary"].lower())

    def test_guess_category(self):
        self.assertEqual(guess_category("WCAG 3 draft", ""), "erisilebilirlik")
        self.assertEqual(guess_category("CRISPR gene therapy", ""), "genetik")
        self.assertEqual(guess_category("Bionic arm neural implant", ""), "noroteknoloji")

    def test_merge_keeps_published(self):
        fresh = {
            "id": "x",
            "title": "New EN",
            "summary": "s",
            "status": "pending_review",
        }
        prev = {
            "id": "x",
            "title": "Onaylı TR başlık",
            "summary": "özet",
            "status": "published",
        }
        merged = merge_item(prev, fresh)
        self.assertEqual(merged["status"], "published")
        self.assertEqual(merged["title"], "Onaylı TR başlık")

    def test_strip_html(self):
        self.assertEqual(strip_html("<p>Hello &amp; x</p>"), "Hello &amp; x")

    def test_looks_turkish(self):
        self.assertTrue(looks_turkish("Kafatasındaki gizli bağışıklık organı"))
        self.assertTrue(looks_turkish("Engelli hakları için yeni yasa"))
        self.assertFalse(looks_turkish("Hidden immune organ in the skull"))

    def test_extract_json_object(self):
        data = extract_json_object(
            'ön\n```json\n{"title":"Türkçe başlık ve özet","summary":"kısa","category":"tedavi"}\n```'
        )
        self.assertIsNotNone(data)
        self.assertEqual(data["title"], "Türkçe başlık ve özet")

    def test_rss_image_and_iso_sort(self):
        xml = """<?xml version="1.0"?>
        <rss><channel><item>
          <title>Wheelchair basketball gold</title>
          <link>https://example.com/gold</link>
          <description>Paralympic final.</description>
          <enclosure url="https://example.com/gold.jpg" type="image/jpeg"/>
          <pubDate>Wed, 01 Jan 2020 00:00:00 GMT</pubDate>
        </item></channel></rss>
        """
        items = parse_rss(xml)
        self.assertEqual(items[0]["image_url"], "https://example.com/gold.jpg")
        old = with_iso_published(
            {
                "id": "old",
                "status": "published",
                "title": "Eski başlık",
                "summary": "Eski özet",
                "published_at": "Wed, 01 Jan 2020 00:00:00 GMT",
            }
        )
        new = {"id": "new", "published_at": "2026-12-16T01:00:00Z"}
        self.assertEqual(old["id"], "old")
        self.assertEqual(old["status"], "published")
        self.assertEqual(old["title"], "Eski başlık")
        self.assertEqual(old["summary"], "Eski özet")
        self.assertTrue(to_iso8601(old["published_at"]).startswith("2020-01-01"))
        ordered = sorted([old, new], key=published_ts, reverse=True)
        self.assertEqual(ordered[0]["id"], "new")

    def test_quota_stops_new_translation(self):
        self.assertTrue(mark_quota(429))
        self.assertTrue(quota_hit())


if __name__ == "__main__":
    unittest.main()
