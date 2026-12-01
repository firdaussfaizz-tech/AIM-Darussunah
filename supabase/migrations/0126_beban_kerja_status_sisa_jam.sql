-- 0126: Klasifikasi Beban Kerja berbasis SISA JAM KERJA (bukan rasio utilisasi).
--
-- Status Longgar/Wajar/Padat kini ditentukan oleh sisa jam kerja efektif, dengan
-- zona "Wajar" di sekitar jam ideal (default 4 jam untuk perencanaan, penilaian,
-- dan pendampingan). Dua ambang dalam JAM menggantikan ambang rasio lama:
--   sisa > sisa_wajar_atas  → Longgar
--   sisa_wajar_bawah ≤ sisa ≤ sisa_wajar_atas → Wajar
--   sisa < sisa_wajar_bawah → Padat
--   sisa negatif (utilisasi > 1) → Melebihi kapasitas
--
-- Tabel beban_kerja_settings dibuat langsung di dashboard; tambahkan kolom secara
-- idempoten. Kolom rasio lama (ambang_longgar/ambang_padat) dibiarkan — tak lagi
-- dipakai, aman ditinggal.

alter table public.beban_kerja_settings
  add column if not exists sisa_wajar_atas numeric not null default 4.5,
  add column if not exists sisa_wajar_bawah numeric not null default 3.5;

-- Pastikan baris yang sudah ada memiliki nilai (default sudah mengisi, ini penjaga).
update public.beban_kerja_settings
  set sisa_wajar_atas = coalesce(sisa_wajar_atas, 4.5),
      sisa_wajar_bawah = coalesce(sisa_wajar_bawah, 3.5);

notify pgrst, 'reload schema';
