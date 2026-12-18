-- =====================================================================
-- KEUANGAN — Tata kelola revisi & pembatalan RKAS oleh Yayasan.
--
-- Aturan (permintaan Yayasan):
--   * RKAS yang sudah DISAHKAN tidak dapat direvisi oleh unit, kecuali
--     Yayasan MEMINTA revisi. Yayasan sendiri boleh merevisi langsung.
--   * Yayasan dapat MEMBATALKAN RKAS (bila belum ada realisasi).
--   * Saat revisi disahkan / RKAS dibatalkan, pengajuan belanja yang BELUM
--     dibayar (termasuk yang lahir otomatis dari modul lain) ikut BATAL.
--
-- Garis keturunan rincian (induk_id): rincian hasil revisi mewarisi induk
-- rincian asalnya, sehingga realisasi & komitmen tetap berlanjut lintas versi.
--
-- Idempoten. Jalankan setelah 0134.
-- =====================================================================

-- 1) Status & kolom tata kelola pada anggaran
alter table public.keu_anggaran drop constraint if exists keu_anggaran_status_check;
alter table public.keu_anggaran add constraint keu_anggaran_status_check
  check (status in ('draf','diajukan','ditelaah','disahkan','diganti','dibatalkan'));
alter table public.keu_anggaran
  add column if not exists revisi_diminta boolean not null default false,
  add column if not exists revisi_ket text,
  add column if not exists revisi_oleh uuid,
  add column if not exists revisi_at timestamptz,
  add column if not exists batal_ket text,
  add column if not exists dibatalkan_at timestamptz;

-- 2) Garis keturunan rincian + tautan DKA
alter table public.keu_anggaran_belanja
  add column if not exists induk_id uuid,
  add column if not exists dka_usulan_item_id uuid;
update public.keu_anggaran_belanja set induk_id = id where induk_id is null;
create index if not exists keu_belanja_induk_idx on public.keu_anggaran_belanja (induk_id);
create index if not exists keu_belanja_dka_idx on public.keu_anggaran_belanja (dka_usulan_item_id);

create or replace function public.keu_belanja_set_induk()
returns trigger language plpgsql as $$
begin
  if new.induk_id is null then new.induk_id := new.id; end if;
  return new;
end $$;
drop trigger if exists keu_belanja_set_induk_trg on public.keu_anggaran_belanja;
create trigger keu_belanja_set_induk_trg before insert on public.keu_anggaran_belanja
  for each row execute function public.keu_belanja_set_induk();

-- 3) Pengajuan: asal modul, pembatalan, ajukan ulang; rincian boleh kosong
--    (pengajuan otomatis dari modul lain dipetakan saat verifikasi).
alter table public.keu_ajuan alter column item_id drop not null;
alter table public.keu_ajuan
  add column if not exists sumber_modul text,     -- dka_pengadaan / aset_pemeliharaan / payroll / null (manual)
  add column if not exists sumber_id uuid,
  add column if not exists sumber_ket text,
  add column if not exists aset_id uuid,          -- aset Sarpras yang diakui saat dibayar
  add column if not exists alasan_batal text,
  add column if not exists ulang_dari uuid;
create index if not exists keu_ajuan_sumber_idx on public.keu_ajuan (sumber_modul, sumber_id);

-- 4) Realisasi / komitmen / sisa berbasis garis keturunan
create or replace function public.keu_item_induk(p_item_id uuid)
returns uuid language sql stable set search_path = public as $$
  select coalesce(induk_id, id) from public.keu_anggaran_belanja where id = p_item_id;
$$;
create or replace function public.keu_item_realisasi(p_item_id uuid)
returns bigint language sql stable set search_path = public as $$
  select coalesce(sum(b.debit - b.kredit), 0)
  from public.keu_jurnal_baris b join public.keu_anggaran_belanja x on x.id = b.item_id
  where coalesce(x.induk_id, x.id) = public.keu_item_induk(p_item_id);
$$;
create or replace function public.keu_item_komitmen(p_item_id uuid)
returns bigint language sql stable set search_path = public as $$
  select coalesce(sum(a.nominal), 0)
  from public.keu_ajuan a join public.keu_anggaran_belanja x on x.id = a.item_id
  where coalesce(x.induk_id, x.id) = public.keu_item_induk(p_item_id)
    and a.status in ('diajukan','diverifikasi','naik','disetujui','dibayar');
$$;

-- 5) Batalkan pengajuan yang belum dibayar pada sebuah versi anggaran
create or replace function public._keu_batalkan_ajuan_anggaran(p_anggaran_id uuid, p_alasan text)
returns int language plpgsql security definer set search_path = public as $$
declare n int;
begin
  update public.keu_ajuan a
     set status = 'dibatalkan', alasan_batal = p_alasan,
         log = coalesce(a.log,'[]'::jsonb) || jsonb_build_object('aksi','Dibatalkan otomatis','ket',p_alasan,'oleh_id',auth.uid(),'waktu',now())
   where a.status in ('diajukan','diverifikasi','naik','disetujui')
     and a.item_id in (select id from public.keu_anggaran_belanja where anggaran_id = p_anggaran_id);
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public._keu_batalkan_ajuan_anggaran(uuid, text) from public;

-- 6) Yayasan meminta revisi (atau mencabut permintaannya)
create or replace function public.keu_anggaran_minta_revisi(p_id uuid, p_ket text, p_aktif boolean default true)
returns public.keu_anggaran language plpgsql security definer set search_path = public as $$
declare a public.keu_anggaran;
begin
  select * into a from public.keu_anggaran where id = p_id for update;
  if a.id is null then raise exception 'Anggaran tidak ditemukan.'; end if;
  if not public.is_yayasan_admin() then raise exception 'Hanya Pengurus Yayasan yang dapat meminta revisi.'; end if;
  if a.status <> 'disahkan' then raise exception 'Permintaan revisi hanya untuk anggaran yang sudah disahkan.'; end if;
  if p_aktif and coalesce(btrim(p_ket),'') = '' then raise exception 'Tulis alasan/arahan revisi.'; end if;
  update public.keu_anggaran set revisi_diminta = p_aktif,
         revisi_ket = case when p_aktif then p_ket else null end,
         revisi_oleh = case when p_aktif then auth.uid() else null end,
         revisi_at = case when p_aktif then now() else null end,
         log = public._keu_log(a, case when p_aktif then 'Yayasan meminta revisi' else 'Yayasan mencabut permintaan revisi' end, p_ket),
         updated_at = now()
   where id = p_id returning * into a;
  return a;
end $$;

-- 7) Revisi: unit hanya bila diminta Yayasan; Yayasan boleh langsung.
create or replace function public.keu_anggaran_revisi(p_id uuid, p_ket text)
returns public.keu_anggaran language plpgsql security definer set search_path = public as $$
declare a public.keu_anggaran; b public.keu_anggaran; nid uuid;
begin
  select * into a from public.keu_anggaran where id = p_id;
  if a.id is null then raise exception 'Anggaran tidak ditemukan.'; end if;
  if a.status <> 'disahkan' then raise exception 'Hanya anggaran yang sudah disahkan yang dapat direvisi.'; end if;
  if not (public.is_yayasan_admin() or (public.keu_kelola_unit(a.school_id) and a.revisi_diminta)) then
    raise exception 'RKAS yang sudah disahkan hanya dapat direvisi bila Yayasan memintanya.'; end if;
  if coalesce(btrim(p_ket),'') = '' then raise exception 'Tulis alasan revisi.'; end if;
  if exists (select 1 from public.keu_anggaran where dasar_id = p_id and status not in ('diganti','dibatalkan')) then
    raise exception 'Revisi untuk anggaran ini sudah dibuat.'; end if;
  insert into public.keu_anggaran (school_id,sumber,siklus,periode,tahun_ajaran_id,versi,status,dasar_id,
      siswa,satuan,silpa,pagu_manual,catatan,log)
    values (a.school_id,a.sumber,a.siklus,a.periode,a.tahun_ajaran_id,a.versi+1,'draf',a.id,
      a.siswa,a.satuan,a.silpa,a.pagu_manual,a.catatan,
      jsonb_build_array(jsonb_build_object('aksi',format('Membuat revisi ke-%s',a.versi),'ket',
        p_ket || case when a.revisi_diminta then ' (atas permintaan Yayasan: '||coalesce(a.revisi_ket,'')||')' else '' end,
        'oleh_id',auth.uid(),'waktu',now())))
    returning id into nid;
  insert into public.keu_anggaran_belanja (anggaran_id,komp,akun,snp,uraian,kegiatan,kode_keg,vol,satuan,harga,bulan,buku,urutan,induk_id,dka_usulan_item_id)
    select nid,komp,akun,snp,uraian,kegiatan,kode_keg,vol,satuan,harga,bulan,buku,urutan,coalesce(induk_id,id),dka_usulan_item_id
    from public.keu_anggaran_belanja where anggaran_id = p_id;
  insert into public.keu_anggaran_pendapatan (anggaran_id,akun,uraian,vol,satuan,harga,bulan,urutan)
    select nid,akun,uraian,vol,satuan,harga,bulan,urutan from public.keu_anggaran_pendapatan where anggaran_id = p_id;
  select * into b from public.keu_anggaran where id = nid; return b;
end $$;

-- 7b) PERBAIKAN bug 0129: `H := H || 'teks'` ditafsirkan sebagai literal array
--     sehingga pengajuan RKAS yang melanggar ketentuan BOS justru gagal dengan
--     "malformed array literal". Diganti array_append + cek komponen SMK.
create or replace function public.keu_anggaran_pelanggaran(p_id uuid)
returns text[] language plpgsql stable set search_path = public as $$
declare
  a public.keu_anggaran; alok bigint; pagu bigint; belanja bigint;
  v_buku bigint; v_pelihara bigint; v_honor bigint; H text[] := '{}';
begin
  select * into a from public.keu_anggaran where id = p_id;
  if a.id is null then return array['Anggaran tidak ditemukan.']; end if;
  if not exists (select 1 from public.keu_anggaran_belanja where anggaran_id = p_id) then
    return array['Anggaran belum memiliki rincian belanja.'];
  end if;
  if exists (select 1 from public.keu_anggaran_belanja where anggaran_id = p_id
             and (coalesce(nullif(btrim(uraian),''),'') = '' or round(vol*harga) = 0)) then
    H := array_append(H, 'Ada rincian tanpa uraian atau bernilai nol.');
  end if;
  pagu := public.keu_anggaran_pagu(p_id);
  belanja := public.keu_anggaran_belanja_total(p_id);
  if belanja > pagu then H := array_append(H, format('Belanja (Rp%s) melebihi pagu (Rp%s).', belanja, pagu)); end if;
  if a.sumber = 'BOS' then
    alok := public.keu_anggaran_alokasi(a);
    select coalesce(sum(round(vol*harga)),0) into v_buku from public.keu_anggaran_belanja where anggaran_id=p_id and komp='b' and buku;
    select coalesce(sum(round(vol*harga)),0) into v_pelihara from public.keu_anggaran_belanja where anggaran_id=p_id and komp='h';
    select coalesce(sum(round(vol*harga)),0) into v_honor from public.keu_anggaran_belanja where anggaran_id=p_id and komp='l';
    if alok > 0 and v_buku < round(alok*0.10) then H := array_append(H, 'Penyediaan buku kurang dari 10% alokasi (Pasal 42 ayat 2).'); end if;
    if v_pelihara > round(alok*0.20) then H := array_append(H, 'Pemeliharaan sarpras melebihi 20% alokasi (Pasal 42 ayat 3).'); end if;
    if v_honor > round(alok*0.40) then H := array_append(H, 'Honor melebihi 40% alokasi (Pasal 42 ayat 4).'); end if;
    if exists (select 1 from public.keu_anggaran_belanja where anggaran_id=p_id and komp in ('j','k')) then
      H := array_append(H, 'Komponen j/k khusus SMK/SMALB tidak boleh dipakai (Pasal 42 ayat 1).'); end if;
  end if;
  return H;
end $$;

-- nilai terpakai sebuah garis keturunan rincian (realisasi + uang muka berjalan)
create or replace function public.keu_induk_terpakai(p_induk uuid)
returns bigint language sql stable set search_path = public as $$
  select coalesce((select sum(b.debit - b.kredit) from public.keu_jurnal_baris b join public.keu_anggaran_belanja x on x.id = b.item_id
                   where coalesce(x.induk_id, x.id) = p_induk), 0)
       + coalesce((select sum(j.nominal) from public.keu_ajuan j join public.keu_anggaran_belanja y on y.id = j.item_id
                   where coalesce(y.induk_id, y.id) = p_induk and j.status = 'dibayar'), 0);
$$;

-- 8) Sahkan: untuk revisi, jaga rincian yang sudah terealisasi; batalkan
--    pengajuan versi lama yang belum dibayar.
create or replace function public.keu_anggaran_sahkan(p_id uuid, p_ket text default null)
returns public.keu_anggaran language plpgsql security definer set search_path = public as $$
declare a public.keu_anggaran; pel text[]; r record; n int; v_terpakai bigint; v_baru bigint;
begin
  select * into a from public.keu_anggaran where id = p_id for update;
  if a.id is null then raise exception 'Anggaran tidak ditemukan.'; end if;
  if not public.is_yayasan_admin() then raise exception 'Hanya Pengurus Yayasan yang mengesahkan.'; end if;
  if a.status <> 'ditelaah' then raise exception 'Anggaran harus ditelaah dahulu.'; end if;
  pel := public.keu_anggaran_pelanggaran(p_id);
  if array_length(pel,1) > 0 then raise exception 'Belum memenuhi ketentuan: %', array_to_string(pel,' '); end if;
  if a.dasar_id is not null then
    -- rincian yang sudah terealisasi / uang muka berjalan wajib tetap ada & cukup
    for r in
      select coalesce(x.induk_id,x.id) as induk, max(x.uraian) as uraian
      from public.keu_anggaran_belanja x where x.anggaran_id = a.dasar_id
      group by coalesce(x.induk_id,x.id)
    loop
      v_terpakai := public.keu_induk_terpakai(r.induk);
      select coalesce(sum(round(z.vol*z.harga)),0) into v_baru from public.keu_anggaran_belanja z
       where z.anggaran_id = p_id and coalesce(z.induk_id,z.id) = r.induk;
      if v_terpakai > 0 and v_baru < v_terpakai then
        raise exception 'Rincian "%" sudah terpakai Rp% dan tidak boleh dihapus/dikurangi di bawah nilai itu.', r.uraian, v_terpakai;
      end if;
    end loop;
    n := public._keu_batalkan_ajuan_anggaran(a.dasar_id, format('RKAS direvisi (versi %s → %s)', a.versi-1, a.versi));
    update public.keu_anggaran set status='diganti', pengganti_id=p_id where id=a.dasar_id and status='disahkan';
  end if;
  update public.keu_anggaran set status='disahkan', disahkan_at=now(), revisi_diminta=false, revisi_ket=null,
         log=public._keu_log(a,'Mengesahkan',p_ket), updated_at=now()
   where id=p_id returning * into a;
  return a;
end $$;

-- 9) Pembatalan oleh Yayasan
create or replace function public.keu_anggaran_batalkan(p_id uuid, p_ket text)
returns public.keu_anggaran language plpgsql security definer set search_path = public as $$
declare a public.keu_anggaran; terpakai bigint; c record;
begin
  select * into a from public.keu_anggaran where id = p_id for update;
  if a.id is null then raise exception 'Anggaran tidak ditemukan.'; end if;
  if not public.is_yayasan_admin() then raise exception 'Hanya Pengurus Yayasan yang dapat membatalkan anggaran.'; end if;
  if a.status in ('diganti','dibatalkan') then raise exception 'Anggaran ini sudah tidak aktif.'; end if;
  if coalesce(btrim(p_ket),'') = '' then raise exception 'Tulis alasan pembatalan.'; end if;
  select coalesce(sum(b.debit - b.kredit),0) into terpakai
    from public.keu_jurnal_baris b join public.keu_anggaran_belanja x on x.id = b.item_id
   where coalesce(x.induk_id,x.id) in (select coalesce(induk_id,id) from public.keu_anggaran_belanja where anggaran_id = p_id);
  terpakai := terpakai + coalesce((select sum(j.nominal) from public.keu_ajuan j
     where j.status='dibayar' and j.item_id in (select id from public.keu_anggaran_belanja where anggaran_id = p_id)),0);
  if a.status = 'disahkan' and terpakai > 0 then
    raise exception 'Sudah ada realisasi/uang muka Rp% pada anggaran ini — gunakan revisi, bukan pembatalan.', terpakai;
  end if;
  perform public._keu_batalkan_ajuan_anggaran(p_id, 'RKAS dibatalkan Yayasan: '||p_ket);
  -- revisi turunan yang masih berjalan ikut batal
  for c in select id from public.keu_anggaran where dasar_id = p_id and status in ('draf','diajukan','ditelaah') loop
    update public.keu_anggaran set status='dibatalkan', batal_ket='Induk dibatalkan', dibatalkan_at=now() where id=c.id;
  end loop;
  update public.keu_anggaran set status='dibatalkan', batal_ket=p_ket, dibatalkan_at=now(), revisi_diminta=false,
         log=public._keu_log(a,'Dibatalkan Yayasan',p_ket), updated_at=now()
   where id=p_id returning * into a;
  return a;
end $$;

-- 10) Verifikasi: boleh memetakan/memindah rincian anggaran (wajib bila kosong)
drop function if exists public.keu_ajuan_verifikasi(uuid, jsonb, jsonb);
create or replace function public.keu_ajuan_verifikasi(p_id uuid, p_pajak jsonb default '[]'::jsonb, p_bukti jsonb default '{}'::jsonb, p_item_id uuid default null)
returns public.keu_ajuan language plpgsql security definer set search_path = public as $$
declare a public.keu_ajuan; pj bigint; i public.keu_anggaran_belanja; ag public.keu_anggaran;
begin
  select * into a from public.keu_ajuan where id = p_id for update;
  if a.id is null then raise exception 'Pengajuan tidak ditemukan.'; end if;
  if not (public.has_perm('keu_pengajuan','ubah') and public.keu_kelola_unit(a.school_id)) then raise exception 'Tidak berwenang memverifikasi.'; end if;
  if a.status <> 'diajukan' then raise exception 'Status pengajuan sudah berubah. Muat ulang.'; end if;
  if p_item_id is not null and p_item_id is distinct from a.item_id then
    select * into i from public.keu_anggaran_belanja where id = p_item_id;
    select * into ag from public.keu_anggaran where id = i.anggaran_id;
    if i.id is null or ag.status <> 'disahkan' then raise exception 'Rincian anggaran harus berasal dari RKAS yang disahkan.'; end if;
    if ag.school_id is distinct from a.school_id then raise exception 'Rincian anggaran berasal dari unit lain.'; end if;
    if not (public.keu_rentang(ag.periode) @> a.tgl) then raise exception 'Tanggal pengajuan di luar periode rincian itu.'; end if;
    update public.keu_ajuan set item_id=i.id, akun=i.akun, komp=i.komp, grup=public.keu_grup(ag.sumber), sumber=ag.sumber, periode=ag.periode
     where id=p_id returning * into a;
  end if;
  if a.item_id is null then raise exception 'Petakan pengajuan ini ke rincian anggaran (RKAS disahkan) terlebih dahulu.'; end if;
  if public.keu_item_sisa(a.item_id) < 0 then
    raise exception 'Nominal melebihi sisa anggaran rincian (kurang Rp%). Ajukan revisi atau pilih rincian lain.', -public.keu_item_sisa(a.item_id); end if;
  select coalesce(sum((p->>'nilai')::bigint),0) into pj from jsonb_array_elements(coalesce(p_pajak,'[]'::jsonb)) p;
  if pj >= a.nominal then raise exception 'Potongan melebihi nominal.'; end if;
  update public.keu_ajuan set status='diverifikasi', pajak=coalesce(p_pajak,'[]'::jsonb), bukti=coalesce(p_bukti, a.bukti),
    log=public._keu_ajuan_log(a,'Memverifikasi anggaran, bukti, dan pajak',null) where id=p_id returning * into a;
  return a;
end $$;

-- 11) Ajukan ulang pengajuan yang dibatalkan/ditolak (dipetakan ke rincian
--     aktif dengan garis keturunan sama, bila ada).
create or replace function public.keu_ajuan_ajukan_ulang(p_id uuid)
returns public.keu_ajuan language plpgsql security definer set search_path = public as $$
declare a public.keu_ajuan; v_item uuid; ag public.keu_anggaran; r public.keu_ajuan;
begin
  select * into a from public.keu_ajuan where id = p_id;
  if a.id is null then raise exception 'Pengajuan tidak ditemukan.'; end if;
  if a.status not in ('dibatalkan','ditolak') then raise exception 'Hanya pengajuan batal/ditolak yang dapat diajukan ulang.'; end if;
  if not ((public.has_perm('keu_pengajuan','tambah') and public.keu_akses_unit(a.school_id)) or public.keu_kelola_unit(a.school_id)) then
    raise exception 'Tidak berwenang mengajukan ulang.'; end if;
  if exists (select 1 from public.keu_ajuan where ulang_dari = p_id and status not in ('dibatalkan','ditolak')) then
    raise exception 'Pengajuan ini sudah diajukan ulang.'; end if;
  if a.item_id is not null then
    select x.id into v_item from public.keu_anggaran_belanja x join public.keu_anggaran g on g.id = x.anggaran_id
     where coalesce(x.induk_id,x.id) = public.keu_item_induk(a.item_id) and g.status = 'disahkan'
     order by g.versi desc limit 1;
  end if;
  if v_item is not null then select g.* into ag from public.keu_anggaran g join public.keu_anggaran_belanja x on x.anggaran_id=g.id where x.id=v_item; end if;
  insert into public.keu_ajuan (no, tgl, school_id, grup, sumber, periode, item_id, akun, komp, jenis, metode, uraian, penerima, npwp,
      nominal, pajak, bukti, tautan, status, sumber_modul, sumber_id, sumber_ket, aset_id, ulang_dari, log)
  values (replace(a.no,'PB-','PB-U'), greatest(a.tgl, coalesce(lower(public.keu_rentang(ag.periode)), a.tgl)), a.school_id,
      coalesce(public.keu_grup(ag.sumber), a.grup), coalesce(ag.sumber, a.sumber), coalesce(ag.periode, a.periode), v_item,
      coalesce((select akun from public.keu_anggaran_belanja where id=v_item), a.akun),
      coalesce((select komp from public.keu_anggaran_belanja where id=v_item), a.komp),
      a.jenis, a.metode, a.uraian, a.penerima, a.npwp, a.nominal, a.pajak, a.bukti, a.tautan, 'diajukan',
      a.sumber_modul, a.sumber_id, a.sumber_ket, a.aset_id, a.id,
      jsonb_build_array(jsonb_build_object('aksi','Diajukan ulang dari '||a.no,'oleh_id',auth.uid(),'waktu',now())))
  returning * into r;
  return r;
end $$;

grant execute on function public.keu_anggaran_minta_revisi(uuid,text,boolean) to authenticated;
grant execute on function public.keu_anggaran_batalkan(uuid,text) to authenticated;
grant execute on function public.keu_ajuan_verifikasi(uuid,jsonb,jsonb,uuid) to authenticated;
grant execute on function public.keu_ajuan_ajukan_ulang(uuid) to authenticated;
grant execute on function public.keu_item_induk(uuid) to authenticated;

notify pgrst, 'reload schema';
