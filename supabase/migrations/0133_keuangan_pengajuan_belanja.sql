-- =====================================================================
-- FASE 3 KEUANGAN — PENGAJUAN BELANJA (rantai lengkap)
--
-- Alur: pemohon -> verifikasi bendahara (bukti + pajak) -> setuju kepala unit
-- -> naik Yayasan bila di atas ambang (non-BOS) -> bayar (posting jurnal BK)
-- -> LPJ (untuk uang muka). Pembayaran memotong SISA anggaran:
--   sisa item = nilai item - realisasi (jurnal ber-item_id) - komitmen (ajuan aktif).
-- 6 bukti belanja BOS: Permendikdasmen 15/2026 (dicek saat bayar).
--
-- Idempoten. Jalankan setelah 0132.
-- =====================================================================

-- 1) Setelan keuangan (ambang eskalasi Yayasan).
create table if not exists public.keu_setelan (
  id int primary key default 1 check (id = 1),
  ambang_yayasan bigint not null default 5000000,
  hari_lpj int not null default 14,
  updated_at timestamptz not null default now()
);
insert into public.keu_setelan (id) values (1) on conflict (id) do nothing;
alter table public.keu_setelan enable row level security;
drop policy if exists keu_setelan_select on public.keu_setelan;
drop policy if exists keu_setelan_update on public.keu_setelan;
create policy keu_setelan_select on public.keu_setelan for select using (public.has_perm('keuangan','lihat'));
create policy keu_setelan_update on public.keu_setelan for update using (public.is_yayasan_admin()) with check (public.is_yayasan_admin());

-- 2) Pengajuan belanja.
create table if not exists public.keu_ajuan (
  id uuid primary key default gen_random_uuid(),
  no text not null,
  tgl date not null,
  school_id uuid references public.schools(id) on delete restrict, -- NULL = Yayasan
  grup text not null check (grup in ('BOS','PEND','TRK')),
  sumber text,
  periode text,
  item_id uuid not null references public.keu_anggaran_belanja(id) on delete restrict,
  akun text,
  komp text,
  jenis text not null default 'LS' check (jenis in ('LS','UM')),       -- LS=langsung, UM=uang muka
  metode text not null default 'Penyedia',                              -- Penyedia/Honor/SIPLah
  uraian text not null,
  penerima text not null,
  npwp text,
  nominal bigint not null check (nominal > 0),
  pajak jsonb not null default '[]'::jsonb,   -- [{jenis,dpp,nilai}]
  bukti jsonb not null default '{}'::jsonb,   -- {siap,banding,nego,sepakat,terima,bayar}
  tautan text,
  status text not null default 'diajukan'
    check (status in ('diajukan','diverifikasi','naik','disetujui','dibayar','selesai','ditolak','dibatalkan')),
  tgl_bayar date,
  realisasi bigint,         -- nilai LPJ (untuk UM)
  lpj_ke int not null default 0,
  kas_id uuid references public.keu_kas(id) on delete set null,
  jurnal_id uuid references public.keu_jurnal(id) on delete set null,
  log jsonb not null default '[]'::jsonb,
  oleh uuid default auth.uid(),
  created_at timestamptz not null default now()
);
create index if not exists keu_ajuan_unit_idx on public.keu_ajuan (school_id, grup, status);
create index if not exists keu_ajuan_item_idx on public.keu_ajuan (item_id);

alter table public.keu_ajuan enable row level security;
drop policy if exists keu_ajuan_select on public.keu_ajuan;
create policy keu_ajuan_select on public.keu_ajuan for select using (
  public.has_perm('keu_pengajuan','lihat') and public.keu_akses_unit(school_id));
-- penulisan hanya lewat RPC SECURITY DEFINER (alur kerja + posting jurnal)

-- 3) Realisasi / komitmen / sisa anggaran item.
create or replace function public.keu_item_realisasi(p_item_id uuid)
returns bigint language sql stable set search_path = public as $$
  select coalesce(sum(b.debit - b.kredit), 0) from public.keu_jurnal_baris b where b.item_id = p_item_id;
$$;
create or replace function public.keu_item_komitmen(p_item_id uuid)
returns bigint language sql stable set search_path = public as $$
  select coalesce(sum(nominal), 0) from public.keu_ajuan
  where item_id = p_item_id and status in ('diajukan','diverifikasi','naik','disetujui','dibayar');
$$;
create or replace function public.keu_item_sisa(p_item_id uuid)
returns bigint language sql stable set search_path = public as $$
  select coalesce((select round(vol * harga) from public.keu_anggaran_belanja where id = p_item_id), 0)
    - public.keu_item_realisasi(p_item_id) - public.keu_item_komitmen(p_item_id);
$$;
grant execute on function public.keu_item_realisasi(uuid) to authenticated;
grant execute on function public.keu_item_komitmen(uuid) to authenticated;
grant execute on function public.keu_item_sisa(uuid) to authenticated;

-- rentang tanggal periode (TA '2026' atau TP '2026/2027')
create or replace function public.keu_rentang(p_periode text)
returns daterange language sql immutable as $$
  select case when position('/' in p_periode) > 0
    then daterange((substr(p_periode,1,4)||'-07-01')::date, (substr(p_periode,6,4)||'-06-30')::date, '[]')
    else daterange((p_periode||'-01-01')::date, (p_periode||'-12-31')::date, '[]') end;
$$;

-- 4) Buat pengajuan.
create or replace function public.keu_ajuan_buat(
  p_item_id uuid, p_tgl date, p_nominal bigint, p_uraian text, p_penerima text,
  p_jenis text default 'LS', p_metode text default 'Penyedia', p_npwp text default null, p_tautan text default null)
returns public.keu_ajuan language plpgsql security definer set search_path = public as $$
declare a public.keu_anggaran; i public.keu_anggaran_belanja; sisa bigint; seq int; v_no text; row public.keu_ajuan;
begin
  select * into i from public.keu_anggaran_belanja where id = p_item_id;
  if i.id is null then raise exception 'Rincian anggaran tidak ditemukan.'; end if;
  select * into a from public.keu_anggaran where id = i.anggaran_id;
  if a.status <> 'disahkan' then raise exception 'Anggaran belum disahkan.'; end if;
  if not (public.has_perm('keu_pengajuan','tambah') and public.keu_akses_unit(a.school_id)) then
    raise exception 'Tidak berwenang mengajukan belanja unit ini.'; end if;
  if p_nominal <= 0 then raise exception 'Nominal harus lebih dari nol.'; end if;
  sisa := public.keu_item_sisa(p_item_id);
  if p_nominal > sisa then raise exception 'Melebihi sisa anggaran rincian ini (Rp%). Ajukan revisi anggaran lebih dahulu.', sisa; end if;
  if not (public.keu_rentang(a.periode) @> p_tgl) then raise exception 'Tanggal di luar periode anggaran.'; end if;
  if p_tgl > current_date then raise exception 'Tanggal pengajuan tidak boleh melewati hari ini.'; end if;
  if coalesce(btrim(p_uraian),'')='' or coalesce(btrim(p_penerima),'')='' then raise exception 'Uraian dan penerima wajib diisi.'; end if;
  select count(*) into seq from public.keu_ajuan
    where grup = a.sumber and school_id is not distinct from a.school_id and to_char(tgl,'YYYY-MM') = to_char(p_tgl,'YYYY-MM');
  v_no := format('PB-%s/%s/%s/%s/%s', public.keu_grup(a.sumber), coalesce(substr(a.school_id::text,1,4),'YYS'),
    to_char(p_tgl,'YYYY'), to_char(p_tgl,'MM'), lpad((seq+1)::text,4,'0'));
  insert into public.keu_ajuan (no, tgl, school_id, grup, sumber, periode, item_id, akun, komp, jenis, metode, uraian, penerima, npwp, nominal, tautan, status, log)
    values (v_no, p_tgl, a.school_id, public.keu_grup(a.sumber), a.sumber, a.periode, i.id, i.akun, i.komp,
      coalesce(p_jenis,'LS'), coalesce(p_metode,'Penyedia'), btrim(p_uraian), btrim(p_penerima), nullif(p_npwp,''), p_nominal, nullif(p_tautan,''),
      'diajukan', jsonb_build_array(jsonb_build_object('aksi','Mengajukan','oleh_id',auth.uid(),'waktu',now())))
    returning * into row;
  return row;
end $$;

create or replace function public._keu_ajuan_log(a public.keu_ajuan, p_aksi text, p_ket text)
returns jsonb language sql stable set search_path = public as $$
  select coalesce(a.log,'[]'::jsonb) || jsonb_build_object('aksi',p_aksi,'ket',coalesce(p_ket,''),'oleh_id',auth.uid(),'waktu',now());
$$;

-- 5) Verifikasi (bendahara): simpan pajak & bukti.
create or replace function public.keu_ajuan_verifikasi(p_id uuid, p_pajak jsonb default '[]'::jsonb, p_bukti jsonb default '{}'::jsonb)
returns public.keu_ajuan language plpgsql security definer set search_path = public as $$
declare a public.keu_ajuan; pj bigint;
begin
  select * into a from public.keu_ajuan where id = p_id for update;
  if a.id is null then raise exception 'Pengajuan tidak ditemukan.'; end if;
  if not (public.has_perm('keu_pengajuan','ubah') and public.keu_kelola_unit(a.school_id)) then raise exception 'Tidak berwenang memverifikasi.'; end if;
  if a.status <> 'diajukan' then raise exception 'Status pengajuan sudah berubah. Muat ulang.'; end if;
  select coalesce(sum((p->>'nilai')::bigint),0) into pj from jsonb_array_elements(coalesce(p_pajak,'[]'::jsonb)) p;
  if pj >= a.nominal then raise exception 'Potongan pajak melebihi nominal.'; end if;
  update public.keu_ajuan set status='diverifikasi', pajak=coalesce(p_pajak,'[]'::jsonb), bukti=coalesce(p_bukti, a.bukti),
    log=public._keu_ajuan_log(a,'Memverifikasi anggaran, bukti, dan pajak',null) where id=p_id returning * into a;
  return a;
end $$;

-- 6) Setuju kepala unit (eskalasi ke Yayasan bila di atas ambang & non-BOS).
create or replace function public.keu_ajuan_setuju(p_id uuid)
returns public.keu_ajuan language plpgsql security definer set search_path = public as $$
declare a public.keu_ajuan; ambang bigint; naik boolean;
begin
  select * into a from public.keu_ajuan where id = p_id for update;
  if a.id is null then raise exception 'Pengajuan tidak ditemukan.'; end if;
  if not (public.is_yayasan_admin() or (a.school_id is not null and public.is_school_manager(a.school_id))) then raise exception 'Hanya kepala unit/Yayasan yang menyetujui.'; end if;
  if a.status <> 'diverifikasi' then raise exception 'Pengajuan harus diverifikasi dahulu.'; end if;
  if a.oleh = auth.uid() then raise exception 'Pemohon tidak boleh menyetujui pengajuannya sendiri.'; end if;
  select ambang_yayasan into ambang from public.keu_setelan where id = 1;
  naik := (a.grup <> 'BOS' and a.school_id is not null and a.nominal > coalesce(ambang,5000000));
  update public.keu_ajuan set status = case when naik then 'naik' else 'disetujui' end,
    log=public._keu_ajuan_log(a,'Menyetujui',null) where id=p_id returning * into a;
  return a;
end $$;

create or replace function public.keu_ajuan_setujuY(p_id uuid)
returns public.keu_ajuan language plpgsql security definer set search_path = public as $$
declare a public.keu_ajuan;
begin
  select * into a from public.keu_ajuan where id = p_id for update;
  if a.id is null then raise exception 'Pengajuan tidak ditemukan.'; end if;
  if not public.is_yayasan_admin() then raise exception 'Hanya Pengurus Yayasan yang menyetujui tahap ini.'; end if;
  if a.status <> 'naik' then raise exception 'Status pengajuan sudah berubah.'; end if;
  if a.oleh = auth.uid() then raise exception 'Pemohon tidak boleh menyetujui pengajuannya sendiri.'; end if;
  update public.keu_ajuan set status='disetujui', log=public._keu_ajuan_log(a,'Menyetujui atas nama Yayasan',null) where id=p_id returning * into a;
  return a;
end $$;

create or replace function public.keu_ajuan_tolak(p_id uuid, p_ket text)
returns public.keu_ajuan language plpgsql security definer set search_path = public as $$
declare a public.keu_ajuan;
begin
  select * into a from public.keu_ajuan where id = p_id for update;
  if a.id is null then raise exception 'Pengajuan tidak ditemukan.'; end if;
  if a.status not in ('diajukan','diverifikasi','naik') then raise exception 'Pengajuan tidak dapat ditolak pada status ini.'; end if;
  if not (public.keu_kelola_unit(a.school_id) or public.is_yayasan_admin()) then raise exception 'Tidak berwenang menolak.'; end if;
  if coalesce(btrim(p_ket),'')='' then raise exception 'Tulis alasan penolakan.'; end if;
  update public.keu_ajuan set status='ditolak', log=public._keu_ajuan_log(a,'Menolak',p_ket) where id=p_id returning * into a;
  return a;
end $$;

-- 7) Bayar: posting jurnal BK (LS langsung selesai; UM -> uang muka, menunggu LPJ).
create or replace function public.keu_ajuan_bayar(p_id uuid, p_kas_id uuid, p_tgl date)
returns public.keu_ajuan language plpgsql security definer set search_path = public as $$
declare a public.keu_ajuan; w public.keu_kas; pj bigint; baris jsonb; p jsonb; jid uuid; perlu text[]; b text;
begin
  select * into a from public.keu_ajuan where id = p_id for update;
  if a.id is null then raise exception 'Pengajuan tidak ditemukan.'; end if;
  if not (public.has_perm('keu_pengajuan','ubah') and public.keu_kelola_unit(a.school_id)) then raise exception 'Tidak berwenang membayar.'; end if;
  if a.status <> 'disetujui' then raise exception 'Pengajuan belum siap dibayar.'; end if;
  select * into w from public.keu_kas where id = p_kas_id;
  if w.id is null then raise exception 'Pilih rekening pembayar.'; end if;
  if (w.school_id is distinct from a.school_id) or w.grup <> a.grup then raise exception 'Rekening tidak sesuai unit/sumber dana.'; end if;
  if p_tgl < a.tgl then raise exception 'Tanggal bayar mendahului tanggal pengajuan.'; end if;
  select coalesce(sum((px->>'nilai')::bigint),0) into pj from jsonb_array_elements(coalesce(a.pajak,'[]'::jsonb)) px;

  if a.jenis = 'UM' then
    jid := public._keu_post(
      jsonb_build_object('kode','BK','tgl',p_tgl,'school_id',a.school_id,'grup',a.grup,'sumber',a.sumber,'uraian','Uang muka: '||a.uraian,'pihak',a.penerima,'ajuan_id',a.id::text),
      jsonb_build_array(jsonb_build_object('akun','1-1400','debit',a.nominal),
                        jsonb_build_object('akun',w.akun,'kredit',a.nominal,'kas_id',w.id)));
    update public.keu_ajuan set status='dibayar', tgl_bayar=p_tgl, kas_id=w.id, jurnal_id=jid,
      log=public._keu_ajuan_log(a,'Membayar uang muka',null) where id=p_id returning * into a;
    return a;
  end if;

  -- LS: cek kelengkapan bukti untuk BOS
  if a.grup = 'BOS' and a.metode <> 'Honor' then
    perlu := case when a.nominal > 1000000 then array['sepakat','terima'] else array['terima'] end;
    foreach b in array perlu loop
      if coalesce(a.bukti->>b,'false') <> 'true' then raise exception 'Bukti belum lengkap untuk dana BOS (minimal: pemeriksaan/penerimaan barang & kesepakatan).'; end if;
    end loop;
  end if;

  baris := jsonb_build_array(jsonb_build_object('akun',a.akun,'debit',a.nominal,'item_id',a.item_id));
  for p in select * from jsonb_array_elements(coalesce(a.pajak,'[]'::jsonb)) loop
    baris := baris || jsonb_build_object('akun','2-1200','kredit',(p->>'nilai')::bigint,'pajak',p->>'jenis','dpp',(p->>'dpp')::bigint);
  end loop;
  baris := baris || jsonb_build_object('akun',w.akun,'kredit',a.nominal - pj,'kas_id',w.id);
  jid := public._keu_post(
    jsonb_build_object('kode','BK','tgl',p_tgl,'school_id',a.school_id,'grup',a.grup,'sumber',a.sumber,'uraian',a.uraian,'pihak',a.penerima,'ajuan_id',a.id::text), baris);
  update public.keu_ajuan set status='selesai', tgl_bayar=p_tgl, kas_id=w.id, jurnal_id=jid,
    bukti = a.bukti || jsonb_build_object('bayar',true), log=public._keu_ajuan_log(a,'Membayar',null) where id=p_id returning * into a;
  return a;
end $$;

-- 8) LPJ uang muka: posting jurnal LP (realisasi + pengembalian sisa).
create or replace function public.keu_ajuan_lpj(p_id uuid, p_tgl date, p_realisasi bigint, p_pajak jsonb default '[]'::jsonb)
returns public.keu_ajuan language plpgsql security definer set search_path = public as $$
declare a public.keu_ajuan; w public.keu_kas; pj bigint; baris jsonb; p jsonb; jid uuid;
begin
  select * into a from public.keu_ajuan where id = p_id for update;
  if a.id is null then raise exception 'Pengajuan tidak ditemukan.'; end if;
  if not public.keu_kelola_unit(a.school_id) then raise exception 'Tidak berwenang mem-LPJ.'; end if;
  if a.status <> 'dibayar' then raise exception 'Hanya uang muka yang sudah dibayar yang dapat di-LPJ.'; end if;
  if p_realisasi < 0 or p_realisasi > a.nominal then raise exception 'Realisasi tidak boleh melebihi uang muka.'; end if;
  if p_tgl < a.tgl_bayar then raise exception 'Tanggal LPJ mendahului pembayaran uang muka.'; end if;
  select * into w from public.keu_kas where id = a.kas_id;
  select coalesce(sum((px->>'nilai')::bigint),0) into pj from jsonb_array_elements(coalesce(p_pajak,'[]'::jsonb)) px;
  if pj > p_realisasi then raise exception 'Potongan pajak melebihi realisasi.'; end if;
  baris := jsonb_build_array(
    jsonb_build_object('akun',a.akun,'debit',p_realisasi,'item_id',a.item_id),
    jsonb_build_object('akun',w.akun,'debit',a.nominal - p_realisasi + pj,'kas_id',w.id));
  for p in select * from jsonb_array_elements(coalesce(p_pajak,'[]'::jsonb)) loop
    baris := baris || jsonb_build_object('akun','2-1200','kredit',(p->>'nilai')::bigint,'pajak',p->>'jenis','dpp',(p->>'dpp')::bigint);
  end loop;
  baris := baris || jsonb_build_object('akun','1-1400','kredit',a.nominal);
  jid := public._keu_post(
    jsonb_build_object('kode','LP','tgl',p_tgl,'school_id',a.school_id,'grup',a.grup,'sumber',a.sumber,'uraian','LPJ: '||a.uraian,'pihak',a.penerima,'ajuan_id',a.id::text), baris);
  update public.keu_ajuan set status='selesai', realisasi=p_realisasi, pajak=coalesce(p_pajak,'[]'::jsonb),
    log=public._keu_ajuan_log(a,format('Mempertanggungjawabkan Rp%s',p_realisasi),null) where id=p_id returning * into a;
  return a;
end $$;

grant execute on function public.keu_ajuan_buat(uuid,date,bigint,text,text,text,text,text,text) to authenticated;
grant execute on function public.keu_ajuan_verifikasi(uuid,jsonb,jsonb) to authenticated;
grant execute on function public.keu_ajuan_setuju(uuid) to authenticated;
grant execute on function public.keu_ajuan_setujuY(uuid) to authenticated;
grant execute on function public.keu_ajuan_tolak(uuid,text) to authenticated;
grant execute on function public.keu_ajuan_bayar(uuid,uuid,date) to authenticated;
grant execute on function public.keu_ajuan_lpj(uuid,date,bigint,jsonb) to authenticated;
grant execute on function public.keu_rentang(text) to authenticated;

-- 9) RBAC — modul baru keu_pengajuan (checklist sinkronisasi izin).
insert into public.modules (kode, nama, area, urutan) values
  ('keu_pengajuan', 'Pengajuan Belanja', 'Keuangan', 1803)
on conflict (kode) do update set nama = excluded.nama, area = excluded.area, urutan = excluded.urutan;
update public.modules set urutan = 1804 where kode = 'keu_bukukas';
update public.modules set urutan = 1806 where kode = 'keu_pemantauan_bos';
update public.modules set urutan = 1807 where kode = 'keu_laporan';

create or replace function public.roles_tingkat_default(p_tingkat text, p_modul text, p_aksi text)
returns boolean language sql immutable set search_path = public as $$
  select case
    when p_aksi = 'sahkan' then p_tingkat = 'yayasan_penuh'
    when p_tingkat = 'yayasan_penuh' then true
    when p_tingkat = 'manajer_unit' then p_modul not in ('penggajian', 'pengguna', 'log', 'notifikasi', 'struktur')
    when p_tingkat = 'bendahara' then p_modul in ('spp', 'keringanan', 'keuangan', 'keu_dashboard', 'keu_rkas', 'keu_bukukas', 'keu_laporan', 'keu_pemantauan_bos', 'keu_pengajuan')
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
        or (p_modul = 'keuangan' and rp.modul in ('keu_dashboard', 'keu_rkas', 'keu_bukukas', 'keu_laporan', 'keu_pemantauan_bos', 'keu_pengajuan'))
      )
    )
    or exists (
      select 1 from public.user_roles ur
      where ur.user_id = auth.uid() and ur.role is not null
        and public.roles_tingkat_default(public.enum_to_tingkat(ur.role), p_modul, p_aksi)
    );
$$;

-- pertahankan akses yang ada: peran dengan izin Buku Kas diberi izin Pengajuan yang setara
insert into public.role_permissions (role_id, modul, aksi)
  select distinct role_id, 'keu_pengajuan', aksi from public.role_permissions where modul = 'keu_bukukas'
on conflict do nothing;

notify pgrst, 'reload schema';
