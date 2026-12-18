-- =====================================================================
-- KEUANGAN — Fase 7: PENSIUN SKEMA KEUANGAN LAMA
--
--  • buku_kas_transaksi  → diganti nama menjadi buku_kas_transaksi_arsip
--    (hanya-baca; sumber "saldo pindahan" saat Pembukaan Buku).
--  • rkas_anggaran / rkas_pendapatan_item / rkas_belanja_item beserta RPC
--    lama (rkas_tarik_dari_dka, rkas_realisasi_rekap, keu_dashboard_ringkasan)
--    dijatuhkan — seluruh layar sudah memakai skema keu_*.
--  • Fungsi pemicu lama yang menulis ke buku kas lama dijatuhkan (pemicunya
--    sudah dicopot di 0136).
--
-- JALANKAN SETELAH 0136 & 0137. Aman dijalankan ulang.
-- Bila Pembukaan Buku belum dilakukan, saldo pindahan tetap dibaca dari
-- tabel arsip ini.
-- =====================================================================

-- 1) Arsipkan buku kas lama (hanya-baca)
do $$
begin
  if to_regclass('public.buku_kas_transaksi') is not null and to_regclass('public.buku_kas_transaksi_arsip') is null then
    -- lepas dari publikasi realtime bila terdaftar
    begin execute 'alter publication supabase_realtime drop table public.buku_kas_transaksi'; exception when others then null; end;
    execute 'alter table public.buku_kas_transaksi rename to buku_kas_transaksi_arsip';
  end if;
  if to_regclass('public.buku_kas_transaksi_arsip') is not null then
    execute 'comment on table public.buku_kas_transaksi_arsip is ''ARSIP buku kas lama (sebelum modul keuangan keu_*). Hanya-baca; dipakai sebagai saldo pindahan saat Pembukaan Buku.''';
    -- jatuhkan semua pemicu pada tabel arsip (guard/otomasi lama)
    perform 1;
  end if;
end $$;

do $$
declare t record; p record;
begin
  if to_regclass('public.buku_kas_transaksi_arsip') is null then return; end if;
  for t in select tgname from pg_trigger where tgrelid = 'public.buku_kas_transaksi_arsip'::regclass and not tgisinternal loop
    execute format('drop trigger if exists %I on public.buku_kas_transaksi_arsip', t.tgname);
  end loop;
  for p in select polname from pg_policy where polrelid = 'public.buku_kas_transaksi_arsip'::regclass loop
    execute format('drop policy if exists %I on public.buku_kas_transaksi_arsip', p.polname);
  end loop;
  execute 'alter table public.buku_kas_transaksi_arsip enable row level security';
  execute 'create policy arsip_select on public.buku_kas_transaksi_arsip for select using (public.has_perm(''keuangan'',''lihat'') and public.keu_akses_unit(school_id))';
  execute 'revoke insert, update, delete on public.buku_kas_transaksi_arsip from authenticated, anon';
end $$;

-- 2) Jatuhkan fungsi lama (semua overload) — RPC dashboard/RKAS lama & pemicu kas lama
do $$
declare f record;
begin
  for f in select p.oid::regprocedure sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and p.proname in (
              'keu_dashboard_ringkasan', 'rkas_realisasi_rekap', 'rkas_tarik_dari_dka',
              'pemeliharaan_log_ke_kas', 'fn_up_pembayaran_ke_kas', 'buku_kas_guard_auto') loop
    execute format('drop function if exists %s cascade', f.sig);
  end loop;
end $$;

-- 3) Jatuhkan tabel RKAS lama (urutan: anak lalu induk)
do $$
begin
  begin execute 'alter publication supabase_realtime drop table public.rkas_belanja_item'; exception when others then null; end;
  begin execute 'alter publication supabase_realtime drop table public.rkas_pendapatan_item'; exception when others then null; end;
  begin execute 'alter publication supabase_realtime drop table public.rkas_anggaran'; exception when others then null; end;
  -- kolom rujukan di arsip kas lama tidak lagi bermakna
  if to_regclass('public.buku_kas_transaksi_arsip') is not null then
    begin execute 'alter table public.buku_kas_transaksi_arsip drop constraint if exists buku_kas_transaksi_rkas_belanja_item_id_fkey'; exception when others then null; end;
  end if;
end $$;
drop table if exists public.rkas_belanja_item cascade;
drop table if exists public.rkas_pendapatan_item cascade;
drop table if exists public.rkas_anggaran cascade;

notify pgrst, 'reload schema';
