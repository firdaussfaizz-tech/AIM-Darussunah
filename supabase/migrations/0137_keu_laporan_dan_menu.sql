-- =====================================================================
-- KEUANGAN — Fase 6: LAPORAN + menu baru (Piutang Siswa, Pajak & Aset)
--
--  1. Fungsi laporan sisi server (agregasi di basis data, bukan di layar):
--     keu_lap_saldo        — saldo awal & mutasi per akun (neraca saldo,
--                            posisi keuangan, aktivitas, LRA)
--     keu_lap_buku_besar   — baris jurnal satu akun
--     keu_lap_arus_kas     — arus kas per akun lawan (metode langsung)
--     keu_lap_piutang      — piutang per tagihan + umur
--     keu_lap_realisasi    — rencana vs realisasi per rincian, LINTAS VERSI
--                            revisi, per tahap/semester
--     keu_ringkasan        — angka dashboard
--  2. RKAS: "Tarik dari DKA" (rincian belanja dari usulan DKA disahkan).
--  3. "Ajukan ulang" pengajuan otomatis hanya bila transaksi asal masih ada.
--  4. RBAC (checklist): modul keu_piutang & keu_pajak_aset.
-- Idempoten. Jalankan setelah 0136.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. LAPORAN
-- ---------------------------------------------------------------------
create or replace function public._keu_lap_jurnal(p_school uuid, p_semua boolean, p_grup text)
returns setof public.keu_jurnal language sql stable security definer set search_path = public as $$
  select j.* from public.keu_jurnal j
   where (p_semua or j.school_id is not distinct from p_school)
     and (p_grup is null or j.grup = p_grup)
     and public.keu_akses_unit(j.school_id);
$$;
revoke all on function public._keu_lap_jurnal(uuid, boolean, text) from public;

create or replace function public.keu_lap_saldo(p_school uuid, p_semua boolean, p_grup text, p_dari date, p_sampai date)
returns table (akun text, awal bigint, debit bigint, kredit bigint)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.has_perm('keuangan','lihat') then raise exception 'Tidak berwenang.'; end if;
  return query
  select b.akun,
         coalesce(sum(b.debit - b.kredit) filter (where j.tgl < p_dari),0)::bigint,
         coalesce(sum(b.debit) filter (where j.tgl between p_dari and p_sampai),0)::bigint,
         coalesce(sum(b.kredit) filter (where j.tgl between p_dari and p_sampai),0)::bigint
    from public._keu_lap_jurnal(p_school, p_semua, p_grup) j
    join public.keu_jurnal_baris b on b.jurnal_id = j.id
   where j.tgl <= p_sampai
   group by b.akun order by b.akun;
end $$;

create or replace function public.keu_lap_buku_besar(p_school uuid, p_semua boolean, p_grup text, p_akun text, p_dari date, p_sampai date)
returns table (tgl date, no text, kode text, uraian text, school_id uuid, grup text, debit bigint, kredit bigint)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.has_perm('keuangan','lihat') then raise exception 'Tidak berwenang.'; end if;
  return query
  select j.tgl, j.no, j.kode, j.uraian || coalesce(' — ' || j.pihak, ''), j.school_id, j.grup, b.debit, b.kredit
    from public._keu_lap_jurnal(p_school, p_semua, p_grup) j
    join public.keu_jurnal_baris b on b.jurnal_id = j.id
   where b.akun = p_akun and j.tgl between p_dari and p_sampai
   order by j.tgl, j.waktu, b.urutan;
end $$;

-- Arus kas (metode langsung): pergerakan kas tiap jurnal diatribusikan
-- ke akun lawan terbesarnya. Saldo awal (SA) & pemindahan antar-rekening
-- (tanpa akun lawan) tidak dihitung sebagai arus.
create or replace function public.keu_lap_arus_kas(p_school uuid, p_semua boolean, p_grup text, p_dari date, p_sampai date)
returns table (akun text, masuk bigint, keluar bigint)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.has_perm('keuangan','lihat') then raise exception 'Tidak berwenang.'; end if;
  return query
  with jj as (
    select j.id from public._keu_lap_jurnal(p_school, p_semua, p_grup) j
     where j.tgl between p_dari and p_sampai and j.kode <> 'SA'
       and not (j.kode = 'KR' and exists (select 1 from public.keu_jurnal o where o.id = j.balik_id and o.kode = 'SA'))
  ), kas as (
    select b.jurnal_id, sum(b.debit - b.kredit) n from public.keu_jurnal_baris b
     where b.jurnal_id in (select id from jj) and b.kas_id is not null group by 1 having sum(b.debit - b.kredit) <> 0
  ), lawan as (
    select distinct on (b.jurnal_id) b.jurnal_id, b.akun from public.keu_jurnal_baris b
     where b.jurnal_id in (select jurnal_id from kas) and b.kas_id is null
     order by b.jurnal_id, abs(b.debit - b.kredit) desc
  )
  select l.akun, sum(greatest(k.n,0))::bigint, sum(greatest(-k.n,0))::bigint
    from kas k join lawan l using (jurnal_id) group by l.akun
  union all
  -- '_SA': saldo awal/pindahan kas yang bertanggal di dalam periode (ditambahkan ke kas awal, bukan arus)
  select '_SA', coalesce(sum(b.debit - b.kredit),0)::bigint, 0::bigint
    from public._keu_lap_jurnal(p_school, p_semua, p_grup) j join public.keu_jurnal_baris b on b.jurnal_id = j.id
   where j.tgl between p_dari and p_sampai and b.kas_id is not null
     and (j.kode = 'SA' or (j.kode = 'KR' and exists (select 1 from public.keu_jurnal o where o.id = j.balik_id and o.kode = 'SA')))
  order by 1;
end $$;

create or replace function public.keu_lap_piutang(p_school uuid, p_semua boolean, p_tgl date)
returns table (school_id uuid, siswa_id uuid, nama text, tagihan_id uuid, jenis text, periode text, tgl_tagih date, sisa bigint, umur_hari int)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.has_perm('keuangan','lihat') then raise exception 'Tidak berwenang.'; end if;
  return query
  with p as (
    select j.school_id, b.siswa_id, b.tagihan_id, sum(b.debit - b.kredit) s
      from public._keu_lap_jurnal(p_school, p_semua, 'PEND') j join public.keu_jurnal_baris b on b.jurnal_id = j.id
     where b.akun = '1-1300' and j.tgl <= p_tgl
     group by 1, 2, 3 having sum(b.debit - b.kredit) <> 0
  )
  select p.school_id, p.siswa_id, s.nama_lengkap, p.tagihan_id,
         case when st.id is not null then 'SPP' when ut.id is not null then 'Uang Pangkal' else 'Lainnya' end,
         case when st.id is not null then lpad(st.bulan::text,2,'0') || '/' || st.tahun
              when ut.id is not null then coalesce(ut.program,'') else '' end,
         coalesce(make_date(st.tahun, st.bulan, 1), ut.created_at::date),
         p.s::bigint,
         (p_tgl - coalesce(make_date(st.tahun, st.bulan, 1), ut.created_at::date, p_tgl))::int
    from p left join public.siswa s on s.id = p.siswa_id
    left join public.spp_tagihan st on st.id = p.tagihan_id
    left join public.up_tagihan ut on ut.id = p.tagihan_id
   order by s.nama_lengkap, 7;
end $$;

-- Rencana vs realisasi per rincian; realisasi dihitung lintas seluruh versi
-- revisi (garis keturunan induk_id) sehingga revisi tidak "menghapus" realisasi.
create or replace function public.keu_lap_realisasi(p_anggaran uuid)
returns table (item_id uuid, induk_id uuid, komp text, akun text, snp text, uraian text, anggaran bigint,
               real_1 bigint, real_2 bigint, realisasi bigint, komitmen bigint, sisa bigint)
language plpgsql stable security definer set search_path = public as $$
declare a public.keu_anggaran; v_batas date;
begin
  select * into a from public.keu_anggaran where id = p_anggaran;
  if a.id is null or not (public.has_perm('keuangan','lihat') and public.keu_akses_unit(a.school_id)) then raise exception 'Tidak berwenang.'; end if;
  -- tahap I/semester 1 berakhir 30 Juni (TA) atau 31 Desember (TP)
  v_batas := case when a.siklus = 'TA' then make_date(a.periode::int, 6, 30) else make_date(split_part(a.periode,'/',1)::int, 12, 31) end;
  return query
  with it as (
    select x.*, coalesce(x.induk_id, x.id) ind from public.keu_anggaran_belanja x where x.anggaran_id = p_anggaran
  ), keturunan as (
    select it.id item, y.id anggota from it join public.keu_anggaran_belanja y on coalesce(y.induk_id, y.id) = it.ind
  ), r as (
    select k.item,
           coalesce(sum(b.debit - b.kredit) filter (where j.tgl <= v_batas),0) r1,
           coalesce(sum(b.debit - b.kredit) filter (where j.tgl > v_batas),0) r2
      from keturunan k join public.keu_jurnal_baris b on b.item_id = k.anggota join public.keu_jurnal j on j.id = b.jurnal_id
     group by k.item
  )
  select it.id, it.ind, it.komp, it.akun, it.snp, it.uraian, round(it.vol * it.harga)::bigint,
         coalesce(r.r1,0)::bigint, coalesce(r.r2,0)::bigint, coalesce(r.r1 + r.r2,0)::bigint,
         public.keu_item_komitmen(it.id)::bigint, public.keu_item_sisa(it.id)::bigint
    from it left join r on r.item = it.id
   order by it.komp, it.urutan, it.uraian;
end $$;

create or replace function public.keu_ringkasan(p_school uuid, p_semua boolean)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v jsonb; v_awal date := date_trunc('month', current_date)::date;
begin
  if not public.has_perm('keuangan','lihat') then raise exception 'Tidak berwenang.'; end if;
  with j as (select * from public._keu_lap_jurnal(p_school, p_semua, null)),
       b as (select jb.*, j.grup, j.tgl from j join public.keu_jurnal_baris jb on jb.jurnal_id = j.id)
  select jsonb_build_object(
    'kas_bos',  coalesce((select sum(debit-kredit) from b where kas_id is not null and grup='BOS'),0),
    'kas_pend', coalesce((select sum(debit-kredit) from b where kas_id is not null and grup='PEND'),0),
    'kas_trk',  coalesce((select sum(debit-kredit) from b where kas_id is not null and grup='TRK'),0),
    'piutang',  coalesce((select sum(debit-kredit) from b where akun='1-1300'),0),
    'dimuka',   coalesce((select sum(kredit-debit) from b where akun='2-1300'),0),
    'pajak',    coalesce((select sum(kredit-debit) from b where akun='2-1200'),0),
    'titipan',  coalesce((select sum(kredit-debit) from b where akun='2-1400'),0),
    'uang_muka',coalesce((select sum(debit-kredit) from b where akun='1-1400'),0),
    'aset_tetap', coalesce((select sum(debit-kredit) from b where akun ~ '^1-2'),0),
    'pendapatan_bulan', coalesce((select sum(kredit-debit) from b where akun ~ '^4-' and tgl >= v_awal),0),
    'beban_bulan', coalesce((select sum(debit-kredit) from b where akun ~ '^5-' and tgl >= v_awal),0),
    'masuk_bulan', coalesce((select sum(debit) from b where kas_id is not null and tgl >= v_awal and debit > 0
                             and jurnal_id not in (select id from j where kode in ('SA','PK'))),0),
    'keluar_bulan', coalesce((select sum(kredit) from b where kas_id is not null and tgl >= v_awal and kredit > 0
                             and jurnal_id not in (select id from j where kode in ('PK'))),0),
    'ajuan_verifikasi', (select count(*) from public.keu_ajuan a where status = 'diajukan' and (p_semua or a.school_id is not distinct from p_school) and public.keu_akses_unit(a.school_id)),
    'ajuan_setuju', (select count(*) from public.keu_ajuan a where status in ('diverifikasi','naik') and (p_semua or a.school_id is not distinct from p_school) and public.keu_akses_unit(a.school_id)),
    'ajuan_bayar', (select count(*) from public.keu_ajuan a where status = 'disetujui' and (p_semua or a.school_id is not distinct from p_school) and public.keu_akses_unit(a.school_id)),
    'ajuan_lpj', (select count(*) from public.keu_ajuan a where status = 'dibayar' and (p_semua or a.school_id is not distinct from p_school) and public.keu_akses_unit(a.school_id)),
    'ajuan_belum_peta', (select count(*) from public.keu_ajuan a where status = 'diajukan' and item_id is null and (p_semua or a.school_id is not distinct from p_school) and public.keu_akses_unit(a.school_id)),
    'integrasi_gagal', (select count(*) from public.keu_integrasi q where status = 'gagal' and (p_semua or q.school_id is not distinct from p_school) and public.keu_akses_unit(q.school_id)),
    'rkas_menunggu', (select count(*) from public.keu_anggaran x where status in ('diajukan','ditelaah') and (p_semua or x.school_id is not distinct from p_school) and public.keu_akses_unit(x.school_id)),
    'rkas_revisi_diminta', (select count(*) from public.keu_anggaran x where status = 'disahkan' and revisi_diminta and (p_semua or x.school_id is not distinct from p_school) and public.keu_akses_unit(x.school_id))
  ) into v;
  return v;
end $$;


-- Pratinjau saldo pindahan buku kas lama (untuk layar Pembukaan Buku)
create or replace function public.keu_pratinjau_pindahan(p_tgl date)
returns table (school_id uuid, grup text, neto bigint)
language plpgsql stable security definer set search_path = public as $$
declare v regclass;
begin
  if not (public.is_yayasan_admin() or public.is_bendahara()) then raise exception 'Hanya Yayasan/Bendahara.'; end if;
  v := coalesce(to_regclass('public.buku_kas_transaksi_arsip'), to_regclass('public.buku_kas_transaksi'));
  if v is null then return; end if;
  return query execute format($q$
    select school_id, case when coalesce(sumber_dana,'') ilike '%%bos%%' then 'BOS' else 'PEND' end,
           round(sum(case when jenis = 'masuk' then nominal else -nominal end))::bigint
      from %s where tanggal < $1 group by 1, 2
     having round(sum(case when jenis = 'masuk' then nominal else -nominal end)) <> 0 order by 1, 2$q$, v) using p_tgl;
end $$;
grant execute on function public.keu_pratinjau_pindahan(date) to authenticated;

-- ---------------------------------------------------------------------
-- 2. RKAS: Tarik rincian belanja dari DKA (usulan disahkan)
-- ---------------------------------------------------------------------
create or replace function public.keu_anggaran_tarik_dka(p_id uuid)
returns int language plpgsql security definer set search_path = public as $$
declare a public.keu_anggaran; v_tahun int; n int; v_bos boolean;
begin
  select * into a from public.keu_anggaran where id = p_id;
  if a.id is null then raise exception 'Anggaran tidak ditemukan.'; end if;
  if a.status <> 'draf' then raise exception 'Rincian hanya dapat ditambah saat anggaran masih draf.'; end if;
  if not public.keu_kelola_unit(a.school_id) then raise exception 'Tidak berwenang atas unit ini.'; end if;
  if a.school_id is null then raise exception 'DKA disusun per sekolah; anggaran Yayasan tidak menarik DKA.'; end if;
  v_tahun := case when a.siklus = 'TA' then a.periode::int else split_part(a.periode,'/',1)::int end;
  v_bos := public.keu_grup(a.sumber) = 'BOS';
  insert into public.keu_anggaran_belanja (anggaran_id, komp, akun, snp, uraian, vol, satuan, harga, bulan, buku, dka_usulan_item_id, urutan)
  select a.id,
         case when v_bos then case when i.is_habis_pakai then 'e' when k.golongan = '05' then 'b' else 'i' end
              else case when i.is_habis_pakai then '08' else '10' end end,
         case when i.is_habis_pakai then '5-2600' else public.keu_akun_golongan(coalesce(k.golongan,'02')) end,
         case when v_bos then case when i.is_habis_pakai then 'Pengelolaan' else 'Sarana dan Prasarana' end else null end,
         i.nama_aset || coalesce(' — ' || nullif(i.spesifikasi,''), '') || ' (DKA)',
         i.jumlah_pengajuan, i.satuan, round(i.harga_satuan)::bigint, '{}'::int[],
         (v_bos and k.golongan = '05'), i.id, 900 + coalesce(i.urutan,0)
    from public.dka_usulan u join public.dka_usulan_item i on i.usulan_id = u.id
    left join public.aset_klasifikasi k on k.id = i.klasifikasi_id
   where u.school_id = a.school_id and u.tahun = v_tahun and u.status = 'disahkan'
     and ((v_bos and coalesce(i.sumber_anggaran,'') ilike '%bos%') or (not v_bos and coalesce(i.sumber_anggaran,'') not ilike '%bos%'
          and coalesce(i.sumber_anggaran,'') not ilike 'hibah%'))
     and not exists (select 1 from public.keu_anggaran_belanja x where x.anggaran_id = a.id and x.dka_usulan_item_id = i.id);
  get diagnostics n = row_count;
  return n;
end $$;

-- ---------------------------------------------------------------------
-- 3. Ajukan ulang: pengajuan otomatis hanya bila transaksi asal masih ada
-- ---------------------------------------------------------------------
create or replace function public.keu_ajuan_sumber_aktif(p_modul text, p_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select case p_modul
    when 'aset_pemeliharaan' then exists (select 1 from public.aset_pemeliharaan_log where id = p_id and coalesce(biaya,0) > 0)
    when 'payroll' then exists (select 1 from public.payroll_runs where id = p_id and status = 'final')
    when 'dka_pengadaan' then exists (select 1 from public.dka_pengadaan_proses where id = p_id and status = 'diterima')
    else true end;
$$;

create or replace function public.keu_ajuan_ajukan_ulang(p_id uuid)
returns public.keu_ajuan language plpgsql security definer set search_path = public as $$
declare a public.keu_ajuan; v_item uuid; ag public.keu_anggaran; r public.keu_ajuan;
begin
  select * into a from public.keu_ajuan where id = p_id;
  if a.id is null then raise exception 'Pengajuan tidak ditemukan.'; end if;
  if a.status not in ('dibatalkan','ditolak') then raise exception 'Hanya pengajuan batal/ditolak yang dapat diajukan ulang.'; end if;
  if not ((public.has_perm('keu_pengajuan','tambah') and public.keu_akses_unit(a.school_id)) or public.keu_kelola_unit(a.school_id)) then
    raise exception 'Tidak berwenang mengajukan ulang.'; end if;
  if a.sumber_modul is not null and not public.keu_ajuan_sumber_aktif(a.sumber_modul, a.sumber_id) then
    raise exception 'Transaksi asalnya (%) sudah dihapus/dibatalkan di modul asal — tidak dapat diajukan ulang.', a.sumber_ket; end if;
  if exists (select 1 from public.keu_ajuan where ((ulang_dari = p_id) or (a.sumber_modul is not null and sumber_modul = a.sumber_modul
             and sumber_id = a.sumber_id and school_id is not distinct from a.school_id)) and status not in ('dibatalkan','ditolak')) then
    raise exception 'Pengajuan ini sudah diajukan ulang / masih ada pengajuan aktif untuk transaksi yang sama.'; end if;
  if a.item_id is not null then
    select x.id into v_item from public.keu_anggaran_belanja x join public.keu_anggaran g on g.id = x.anggaran_id
     where coalesce(x.induk_id,x.id) = public.keu_item_induk(a.item_id) and g.status = 'disahkan'
     order by g.versi desc limit 1;
  end if;
  if v_item is not null then select g.* into ag from public.keu_anggaran g join public.keu_anggaran_belanja x on x.anggaran_id=g.id where x.id=v_item; end if;
  insert into public.keu_ajuan (no, tgl, school_id, grup, sumber, periode, item_id, akun, komp, jenis, metode, uraian, penerima, npwp,
      nominal, pajak, bukti, tautan, status, sumber_modul, sumber_id, sumber_ket, aset_id, ulang_dari, log)
  values (a.no || '-U', greatest(a.tgl, coalesce(lower(public.keu_rentang(ag.periode)), a.tgl)), a.school_id,
      coalesce(public.keu_grup(ag.sumber), a.grup), coalesce(ag.sumber, a.sumber), coalesce(ag.periode, a.periode), v_item,
      coalesce((select akun from public.keu_anggaran_belanja where id=v_item), a.akun),
      coalesce((select komp from public.keu_anggaran_belanja where id=v_item), a.komp),
      a.jenis, a.metode, a.uraian, a.penerima, a.npwp, a.nominal, a.pajak, a.bukti, a.tautan, 'diajukan',
      a.sumber_modul, a.sumber_id, a.sumber_ket, a.aset_id, a.id,
      jsonb_build_array(jsonb_build_object('aksi','Diajukan ulang dari '||a.no,'oleh_id',auth.uid(),'waktu',now())))
  returning * into r;
  return r;
end $$;


-- ---------------------------------------------------------------------
-- 3b. Aset Sarpras yang dibeli lewat pengajuan MANUAL (bukan DKA):
--     tautkan ke pembayarannya agar masuk register penyusutan tanpa
--     dicatat ganda (nilai neraca sudah terbentuk saat pembayaran).
-- ---------------------------------------------------------------------
create or replace function public.keu_aset_tautkan(p_aset uuid, p_ajuan uuid)
returns void language plpgsql security definer set search_path = public as $$
declare s public.aset; a public.keu_ajuan; v_nilai bigint;
begin
  if not (public.is_yayasan_admin() or public.is_bendahara()) then raise exception 'Hanya Yayasan/Bendahara.'; end if;
  select * into s from public.aset where id = p_aset;
  select * into a from public.keu_ajuan where id = p_ajuan;
  if s.id is null or a.id is null then raise exception 'Aset atau pengajuan tidak ditemukan.'; end if;
  if s.school_id is distinct from a.school_id then raise exception 'Aset dan pengajuan berasal dari unit berbeda.'; end if;
  if a.status <> 'selesai' or coalesce(a.akun,'') !~ '^1-2' then raise exception 'Pilih pengajuan pembelian aset tetap yang sudah selesai dibayar.'; end if;
  if exists (select 1 from public.keu_aset_akui where aset_id = p_aset) then raise exception 'Aset ini sudah tercatat di register.'; end if;
  if exists (select 1 from public.keu_aset_akui where ajuan_id = p_ajuan) then raise exception 'Pembayaran ini sudah ditautkan ke aset lain.'; end if;
  v_nilai := coalesce(a.realisasi, a.nominal);
  perform public._keu_aset_daftar(p_aset, v_nilai, a.akun, coalesce(a.tgl_bayar, a.tgl), 'beli', a.jurnal_id, a.id);
  update public.keu_ajuan set aset_id = p_aset where id = p_ajuan;
end $$;
grant execute on function public.keu_aset_tautkan(uuid,uuid) to authenticated;


-- ---------------------------------------------------------------------
-- 3c. Jurnal umum manual: akun yang dikelola otomatis oleh integrasi
--     (piutang siswa, pendapatan diterima di muka, akumulasi penyusutan,
--     penyusutan) tidak boleh diubah manual agar tetap sinkron dengan
--     modul asal. Penyesuaian lakukan di modul asal (SPP/Uang Pangkal/Sarpras).
-- ---------------------------------------------------------------------
create or replace function public.keu_jurnal_umum(p_unit uuid, p_grup text, p_tgl date, p_uraian text, p_baris jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare r jsonb; ada_kas boolean := false; ada_belanja boolean := false;
begin
  if not public.keu_kelola_unit(p_unit) then raise exception 'Tidak berwenang atas unit ini.'; end if;
  if coalesce(btrim(p_uraian),'')='' then raise exception 'Uraian wajib diisi.'; end if;
  for r in select * from jsonb_array_elements(p_baris) loop
    if nullif(r->>'kas_id','') is not null then ada_kas := true; end if;
    if (r->>'akun') ~ '^5-' and coalesce((r->>'debit')::bigint,0) > 0 and (r->>'akun') not in ('5-9100','5-4100') then ada_belanja := true; end if;
    if (r->>'akun') ~ '^1-2[234]' and coalesce((r->>'debit')::bigint,0) > 0 then raise exception 'Pembelian aset harus melalui pengajuan belanja.'; end if;
    if (r->>'akun') in ('1-1300','2-1300','1-2900','5-4100','5-9200') and public.keu_aktif() then
      raise exception 'Akun % dikelola otomatis (SPP/Uang Pangkal/aset Sarpras) — sesuaikan dari modul asalnya.', r->>'akun'; end if;
  end loop;
  if ada_kas and ada_belanja then raise exception 'Pengeluaran kas untuk belanja harus melalui menu Pengajuan belanja.'; end if;
  return public._keu_post(jsonb_build_object('kode','JU','tgl',p_tgl,'school_id',p_unit,'grup',p_grup,'sumber',p_grup,'uraian',p_uraian), p_baris);
end $$;

-- ---------------------------------------------------------------------
-- 4. RBAC — menu baru keu_piutang & keu_pajak_aset (checklist izin)
-- ---------------------------------------------------------------------
insert into public.modules (kode, nama, area, urutan) values
  ('keu_piutang', 'Piutang Siswa', 'Keuangan', 1805),
  ('keu_pajak_aset', 'Pajak & Aset', 'Keuangan', 1806)
on conflict (kode) do update set nama = excluded.nama, area = excluded.area, urutan = excluded.urutan;
update public.modules set urutan = 1801 where kode = 'keu_dashboard';
update public.modules set urutan = 1802 where kode = 'keu_rkas';
update public.modules set urutan = 1803 where kode = 'keu_pengajuan';
update public.modules set urutan = 1804 where kode = 'keu_bukukas';
update public.modules set urutan = 1807 where kode = 'keu_pemantauan_bos';
update public.modules set urutan = 1808 where kode = 'keu_laporan';

create or replace function public.roles_tingkat_default(p_tingkat text, p_modul text, p_aksi text)
returns boolean language sql immutable set search_path = public as $$
  select case
    when p_aksi = 'sahkan' then p_tingkat = 'yayasan_penuh'
    when p_tingkat = 'yayasan_penuh' then true
    when p_tingkat = 'manajer_unit' then p_modul not in ('penggajian', 'pengguna', 'log', 'notifikasi', 'struktur')
    when p_tingkat = 'bendahara' then p_modul in ('spp', 'keringanan', 'keuangan', 'keu_dashboard', 'keu_rkas', 'keu_bukukas', 'keu_laporan',
                                                 'keu_pemantauan_bos', 'keu_pengajuan', 'keu_piutang', 'keu_pajak_aset')
    else false
  end;
$$;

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
        or (p_modul = 'keuangan' and rp.modul in ('keu_dashboard', 'keu_rkas', 'keu_bukukas', 'keu_laporan', 'keu_pemantauan_bos',
                                                  'keu_pengajuan', 'keu_piutang', 'keu_pajak_aset'))
      )
    )
    or exists (
      select 1 from public.user_roles ur
      where ur.user_id = auth.uid() and ur.role is not null
        and public.roles_tingkat_default(public.enum_to_tingkat(ur.role), p_modul, p_aksi)
    );
$$;

-- pertahankan akses yang ada: peran dengan izin Buku Kas mendapat izin setara
insert into public.role_permissions (role_id, modul, aksi)
  select distinct role_id, m.kode, rp.aksi from public.role_permissions rp
  cross join (values ('keu_piutang'), ('keu_pajak_aset')) m(kode)
  where rp.modul = 'keu_bukukas'
on conflict do nothing;

grant execute on function public.keu_lap_saldo(uuid,boolean,text,date,date) to authenticated;
grant execute on function public.keu_lap_buku_besar(uuid,boolean,text,text,date,date) to authenticated;
grant execute on function public.keu_lap_arus_kas(uuid,boolean,text,date,date) to authenticated;
grant execute on function public.keu_lap_piutang(uuid,boolean,date) to authenticated;
grant execute on function public.keu_lap_realisasi(uuid) to authenticated;
grant execute on function public.keu_ringkasan(uuid,boolean) to authenticated;
grant execute on function public.keu_anggaran_tarik_dka(uuid) to authenticated;
grant execute on function public.keu_ajuan_sumber_aktif(text,uuid) to authenticated;
grant execute on function public.keu_ajuan_ajukan_ulang(uuid) to authenticated;

notify pgrst, 'reload schema';
