-- Destek Sorgu: yeni kalemler (Aralık 2026)
-- Kaynak: SGK 17/01/2026 tarihli SUT değişikliği ekleri (EK-3/C-2, EK-3/C-3, EK-3/C-4, EK-3/C-5; Yür. 24.01.2026).
-- Mevcut satırlara dokunmaz; aynı id varsa atlar.
insert into public.destek_sorgu_urunler
  (id, category, category_sort, name, sut_price, renew_months, sort_order, is_active, sut_year)
values
  ('aku', 'Tekerlekli sandalye (EK-3/C-2)', 1, 'OP1558 — AKÜ DEĞİŞİMİ', 1260.00, 24, 31, true, 2026),
  ('oturma-adaptasyon', 'Tekerlekli sandalye (EK-3/C-2)', 1, 'OP1294 — TEKERLEKLİ SANDALYE OTURMA ADAPTASYONU', 322.56, 36, 32, true, 2026),
  ('banyo-tuvalet', 'Özel hallerde karşılanan (EK-3/C-5)', 2, '100073 — BANYO TUVALET SANDALYESİ', 3528.00, 60, 33, true, 2026),
  ('antidekubit', 'Özel hallerde karşılanan (EK-3/C-5)', 2, '100075 — ANTİDEKÜBİT OTURMA SİSTEMİ', 4704.00, 24, 34, true, 2026),
  ('standing-hazir', 'Bakım malzemeleri (EK-3/C-2)', 3, 'OP1295 — STANDİNG TABLE (AYAKTA DİK KONUMLANDIRMA CİHAZI) (HAZIR)', 2520.00, 60, 35, true, 2026),
  ('standing-ismarlama', 'Bakım malzemeleri (EK-3/C-2)', 3, 'OP1296 — STANDİNG TABLE (AYAKTA DİK KONUMLANDIRMA CİHAZI) (ISMARLAMA)', 3024.00, 60, 36, true, 2026),
  ('hidrofilik-sonda', 'Sarf malzemeler (EK-3/C-4)', 4, 'A10010 — SONDA, HİDROFİLİK KENDİNDEN KAYGANLAŞTIRICILI', 7.57, 0, 37, true, 2026),
  ('postur-oturma', 'Ortez (EK-3/C-2)', 5, 'OP1557 — POSTUR KORUYUCU OTURMA ORTEZİ (YÜKSEK ISILI TERMOPLASTİK)', 1108.80, 36, 38, true, 2026),
  ('walker', 'Ortez (EK-3/C-2)', 5, 'OP1106 — WALKER (ALÜMİNYUM)(HAREKETLİ-SABİT-TERS)', 252.00, 12, 39, true, 2026),
  ('walker-modifiye', 'Ortez (EK-3/C-2)', 5, 'OP1108 — WALKER (MODİFİYE; AKSİLLA DESTEKLİ, ÖN KOL DESTEKLİ, VS)', 695.52, 12, 40, true, 2026),
  ('ortopedik-bot', 'Ortez (EK-3/C-2)', 5, 'OP1051 — ORTOPEDİK BOT', 504.00, 6, 41, true, 2026),
  ('afolu-bot', 'Ortez (EK-3/C-2)', 5, 'OP1053 — KENDİNDEN AFO''LU BOT', 604.80, 12, 42, true, 2026),
  ('bpap-avaps', 'Solunum cihazları (EK-3/C-3)', 7, 'DO1015 — BPAP S/T AVAPS', 9389.52, 120, 43, true, 2026),
  ('oksijen-tupu', 'Solunum cihazları (EK-3/C-3)', 7, 'DO1010 — OKSİJEN TÜPÜ VE MANOMETRESİ (10 LT)', 937.44, 0, 44, true, 2026),
  ('isitme-cihazi', 'İşitme (EK-3/C-3, EK-3/C-4)', 8, 'DO1004 — DİJİTAL PROGRAMLANABİLİR İŞİTME CİHAZI', 5087.04, 60, 45, true, 2026),
  ('kulak-kalibi', 'İşitme (EK-3/C-3, EK-3/C-4)', 8, 'DO1005 — KULAK KALIBI', 73.92, 0, 46, true, 2026),
  ('isitme-pili', 'İşitme (EK-3/C-3, EK-3/C-4)', 8, 'A10106 — İŞİTME CİHAZI PİLİ', 6.00, 0, 47, true, 2026)
on conflict (id) do nothing;
