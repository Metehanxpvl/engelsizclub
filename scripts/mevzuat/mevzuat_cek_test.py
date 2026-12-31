"""python3 -m unittest scripts/mevzuat/mevzuat_cek_test.py"""
import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(__file__))
from mevzuat_cek import degisiklikleri_kaydet, maddelere_bol, satirlar  # noqa: E402


def p(*s):
    return "".join(f"<p class=MsoNormal><span>{x}</span></p>" for x in s)


class Bol(unittest.TestCase):
    def test_kanun(self):
        r = maddelere_bol(satirlar(p(
            "ÖRNEK KANUN", "Amaç", "Madde 1 – Bu Kanunun amacı budur.",
            "İstisnalar:", "Madde 7 – 1. (Değişik: 1/1/2020) Metin.", "a) bent,",
            "Mükerrer Madde 8 – Metin.", "Ek Madde 2- Metin.",
            "Geçici Madde 10- (Ek: 1/1/2020) Metin.", "GEÇİCİ MADDE 11 – (1) Metin.",
            "Madde 104/A - Metin.",
            "1 SAYILI KANUNA İŞLENEMEYEN HÜKÜMLER", "Geçici Madde 1 – Başka kanun.",
        )))
        self.assertEqual([a for a, _ in r], [
            "Başlangıç", "Madde 1", "Madde 7", "Mükerrer Madde 8", "Ek Madde 2",
            "Geçici Madde 10", "Geçici Madde 11", "Madde 104/A",
            "Kanuna işlenemeyen hükümler", "Kanuna işlenemeyen hükümler – Geçici Madde 1"])
        self.assertTrue(r[1][1].startswith("Amaç\n"))
        self.assertIn("a) bent,", r[2][1])

    def test_dipnotlu_madde(self):
        r = maddelere_bol(["Madde 2 – A.", "Madde 3[2] – B.", "Madde 4 ‒ C.",
                           "Madde 20- Bu kanunu Bakanlar Kurulu yürütür.", "Geçici Madde 1 – D."])
        self.assertEqual([a for a, _ in r], ["Madde 2", "Madde 3", "Madde 4", "Madde 20",
                                             "Kanuna işlenemeyen hükümler – Geçici Madde 1"])

    def test_degisiklik(self):
        yazilan = []

        def db(m, yol, body=None, prefer=None):
            if m == "GET":
                return [{"madde": "Madde 1", "metin": "Madde 1 – A.[4]"},
                        {"madde": "Madde 2", "metin": "Madde 2 – 30 gün."},
                        {"madde": "Madde 3", "metin": "Madde 3 – C."}]
            yazilan.extend(body)

        ad = degisiklikleri_kaydet(db, "X", [("Madde 1", "Madde 1 – A.[5]"),
                                             ("Madde 2", "Madde 2 – 60 gün.")])
        self.assertEqual(ad, ["Madde 2", "Madde 3"])
        self.assertEqual(yazilan[0]["eski"], "Madde 2 – 30 gün.")
        self.assertIsNone(yazilan[1]["yeni"])

    def test_madde_atfi_bolmez(self):
        r = maddelere_bol(["Madde 1 – A.", "Madde 2 – B.", "Madde 3 – C.",
                           "Madde 5 uyarınca verilen izin sayılmaz.", "5 inci madde"])
        self.assertEqual(len(r), 3)

    def test_teblig(self):
        r = maddelere_bol(["TEBLİĞ", "I. MÜKELLEFİYET", "metin", "1.1. Konu", "metin",
                           "2.4.4.F-1 - Rehabilitasyon", "metin"])
        self.assertEqual([a for a, _ in r],
                         ["Başlangıç", "I MÜKELLEFİYET", "I 1.1 Konu",
                          "I 2.4.4.F-1 Rehabilitasyon"])

    def test_teblig_ust_baslik_ve_tarife(self):
        r = maddelere_bol(["TEBLİĞ", "II. İSTİSNALAR", "C. DİĞER İSTİSNALAR", "1.3. Engelliler",
                           "87.04 tarife pozisyonunda yer alan araçlar", "1.3. Engelliler....... 12"])
        self.assertEqual([a for a, _ in r], ["Başlangıç", "II İSTİSNALAR", "II/C DİĞER İSTİSNALAR",
                                             "II/C 1.3 Engelliler"])

    def test_baska_kanunun_gecici_maddesi(self):
        r = maddelere_bol(["Kapsam:", "Madde 1 – A.", "Geçici Madde 1 – B.", "Yürütme:",
                           "Madde 2 – Bu Kanunu Bakanlar Kurulu yürütür.", "İŞLENEMEYEN",
                           "Geçici Madde 1 – C.", "Değiştiren Kanun | İşlenemeyen Hükümler"])
        self.assertEqual([a for a, _ in r], [
            "Başlangıç", "Madde 1", "Geçici Madde 1", "Madde 2",
            "Kanuna işlenemeyen hükümler – Geçici Madde 1", "Değişiklik listesi"][1 - 1:])
        self.assertTrue(r[3][1].startswith("Yürütme:"))

    def test_metin_kaybolmaz_ve_tekrarlanmaz(self):
        h = ("<table><tr><td><table><tr><td>" + p("MADDE 1- (1) Amaç.", "(2) Kapsam.")
             + "</td></tr></table></td></tr></table><table><tr><td><p>Oran</p></td>"
             "<td><p>%40</p></td></tr></table>")
        self.assertEqual(satirlar(h), ["MADDE 1- (1) Amaç.", "(2) Kapsam.", "Oran | %40"])


if __name__ == "__main__":
    unittest.main()
