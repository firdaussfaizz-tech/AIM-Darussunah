-- =====================================================================
-- RBAC — Modul baru "Pemantauan BOS" (Keuangan).
--
-- Panel Pemantauan BOS (Yayasan) sebelumnya menumpang izin keu_laporan.
-- Agar dapat diatur terpisah di "Atur Izin per Modul", ia menjadi sub-modul
-- tersendiri: keu_pemantauan_bos. Konsisten dengan matriks otoritatif (0123).
--
-- Idempoten. Jalankan setelah 0131.
-- =====================================================================

-- 1) Daftarkan di tabel referensi modul (muncul di matriks). Rapikan urutan
--    agar Pemantauan BOS berada sebelum Laporan.
insert into public.modules (kode, nama, area, urutan) values
  ('keu_pemantauan_bos', 'Pemantauan BOS', 'Keuangan', 1805),
  ('keu_laporan', 'Laporan', 'Keuangan', 1806)
on conflict (kode) do update set nama = excluded.nama, area = excluded.area, urutan = excluded.urutan;

-- 2) Default per tingkat: perlakukan seperti keu_laporan (yayasan penuh = semua;
--    manajer_unit = ya; bendahara = termasuk). Salin utuh dari 0122 + tambah.
create or replace function public.roles_tingkat_default(p_tingkat text, p_modul text, p_aksi text)
returns boolean language sql immutable set search_path = public as $$
  select case
    when p_aksi = 'sahkan' then p_tingkat = 'yayasan_penuh'
    when p_tingkat = 'yayasan_penuh' then true
    when p_tingkat = 'manajer_unit' then p_modul not in ('penggajian', 'pengguna', 'log', 'notifikasi', 'struktur')
    when p_tingkat = 'bendahara' then p_modul in ('spp', 'keringanan', 'keuangan', 'keu_dashboard', 'keu_rkas', 'keu_bukukas', 'keu_laporan', 'keu_pemantauan_bos')
    else false
  end;
$$;

-- 3) Payung 'keuangan' pada has_perm: sertakan modul baru agar pemberian
--    keu_pemantauan_bos saja tetap dapat membaca data keu_* (RLS pakai
--    has_perm('keuangan', ...)). Salin utuh dari 0123 + tambah satu entri.
create or replace function public.has_perm(p_modul text, p_aksi text)
returns boolean language sql security definer stable set search_path = public as $$
  select
    exists (
      select 1 from public.user_roles ur left join public.roles r on r.id = ur.role_id
      where ur.user_id = auth.uid() and (ur.role = 'admin_yayasan' or r.is_admin_yayasan)
    )
    or exists (
      select 1 from public.user_roles ur
      join public.role_permissions rp on rp.role_id = ur.role_id
      where ur.user_id = auth.uid() and rp.aksi = p_aksi and (
        rp.modul = p_modul
        or (p_modul = 'keuangan' and rp.modul in ('keu_dashboard', 'keu_rkas', 'keu_bukukas', 'keu_laporan', 'keu_pemantauan_bos'))
      )
    )
    or exists (
      select 1 from public.user_roles ur
      where ur.user_id = auth.uid() and ur.role is not null
        and public.roles_tingkat_default(public.enum_to_tingkat(ur.role), p_modul, p_aksi)
    );
$$;

-- 4) Pertahankan akses yang ada: peran yang punya izin keu_laporan diberi
--    izin keu_pemantauan_bos dengan aksi yang sama (modul baru read-only,
--    jadi 'lihat' yang utama; aksi lain tidak berbahaya bila ikut tersalin).
insert into public.role_permissions (role_id, modul, aksi)
  select distinct role_id, 'keu_pemantauan_bos', aksi
  from public.role_permissions where modul = 'keu_laporan'
on conflict do nothing;

notify pgrst, 'reload schema';
