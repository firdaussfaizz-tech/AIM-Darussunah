-- =====================================================================
-- FASE 1 KEUANGAN — MODUL ANGGARAN (dua siklus anggaran)
--
-- Mengganti skema RKAS lama (rkas_anggaran/rkas_pendapatan_item/
-- rkas_belanja_item + RPC rkas_tarik_dari_dka) dengan model komprehensif:
--
--   * Anggaran BOS   -> per TAHUN ANGGARAN (Jan–Des), sumber BOS/BOSK/BOSA
--   * Anggaran Pendidikan / dana terikat lain -> per TAHUN AJARAN (Jul–Jun)
--
-- Satu "unit" = satu sekolah (school_id) ATAU level Yayasan (school_id NULL).
-- Dana BOS hanya untuk sekolah (SD/SMP/SMA), tidak untuk Yayasan.
--
-- Alur kerja: draf -> diajukan -> ditelaah -> disahkan ; revisi berversi
-- (status 'diganti' pada versi lama). Kepatuhan Juknis BOS (Permendikdasmen
-- 8/2026 Pasal 42: buku >=10%, pemeliharaan <=20%, honor <=40%) ditegakkan
-- di RPC pengesahan DAN ditampilkan di layar.
--
-- Idempoten. Jalankan setelah 0128.
--
-- CATATAN: tabel RKAS lama (rkas_anggaran dll.) TIDAK dijatuhkan di sini.
-- Dashboard/Laporan keuangan masih memakai RPC (keu_dashboard_ringkasan,
-- rkas_realisasi_rekap) yang berada di DB produksi. Skema keu_* baru berdiri
-- berdampingan; tab Anggaran memakainya. Tabel rkas_* lama dipensiunkan pada
-- migrasi pembersihan fase berikutnya setelah Dashboard/Laporan dialihkan.
-- =====================================================================

-- ---- 1) Header anggaran -------------------------------------------------
create table if not exists public.keu_anggaran (
  id uuid primary key default gen_random_uuid(),
  school_id uuid references public.schools(id) on delete cascade,  -- NULL = Yayasan
  sumber text not null check (sumber in ('BOS','BOSK','BOSA','PEND','TRK')),
  siklus text not null check (siklus in ('TA','TP')),              -- TA=tahun anggaran, TP=tahun ajaran
  periode text not null,                                           -- '2026' (TA) atau '2026/2027' (TP)
  tahun_ajaran_id uuid references public.tahun_ajaran(id) on delete set null,
  versi int not null default 1,
  status text not null default 'draf' check (status in ('draf','diajukan','ditelaah','disahkan','diganti')),
  dasar_id uuid references public.keu_anggaran(id) on delete set null,     -- anggaran yang direvisi
  pengganti_id uuid references public.keu_anggaran(id) on delete set null, -- revisi penggantinya
  -- parameter pagu
  siswa int not null default 0,          -- jumlah murid (BOS Reguler)
  satuan bigint not null default 0,      -- satuan biaya per murid (BOS Reguler)
  silpa bigint not null default 0,       -- sisa dana periode sebelumnya
  pagu_manual bigint not null default 0, -- alokasi BOS Kinerja/Afirmasi atau terikat lain
  catatan text,
  log jsonb not null default '[]'::jsonb,
  disahkan_at timestamptz,
  dibuat_oleh uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists keu_anggaran_lingkup_idx on public.keu_anggaran (school_id, sumber, periode, status);
create index if not exists keu_anggaran_ta_idx on public.keu_anggaran (tahun_ajaran_id);

-- grup dana turunan (BOS = semua varian BOS) untuk filter & aturan
create or replace function public.keu_grup(p_sumber text)
returns text language sql immutable as $$
  select case when p_sumber in ('BOS','BOSK','BOSA') then 'BOS'
              when p_sumber = 'TRK' then 'TRK' else 'PEND' end;
$$;

-- ---- 2) Rincian belanja -------------------------------------------------
create table if not exists public.keu_anggaran_belanja (
  id uuid primary key default gen_random_uuid(),
  anggaran_id uuid not null references public.keu_anggaran(id) on delete cascade,
  komp text,                 -- komponen BOS ('a'..'l') atau program pendidikan ('01'..'12')
  akun text,                 -- kode akun bagan akun (mis. '5-2100')
  uraian text,
  kegiatan text,
  kode_keg text,
  vol numeric not null default 0,
  satuan text,
  harga bigint not null default 0,
  bulan int[] not null default '{}',   -- bulan terpilih (1..12) untuk rencana kas
  buku boolean not null default false, -- penanda buku (komponen BOS 'b') utk uji 10%
  urutan int not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists keu_belanja_anggaran_idx on public.keu_anggaran_belanja (anggaran_id);

-- ---- 3) Rincian pendapatan (untuk PEND/TRK; BOS memakai alokasi) --------
create table if not exists public.keu_anggaran_pendapatan (
  id uuid primary key default gen_random_uuid(),
  anggaran_id uuid not null references public.keu_anggaran(id) on delete cascade,
  akun text,
  uraian text,
  vol numeric not null default 0,
  satuan text,
  harga bigint not null default 0,
  bulan int[] not null default '{}',
  urutan int not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists keu_pendapatan_anggaran_idx on public.keu_anggaran_pendapatan (anggaran_id);

-- ---- 4) RLS -------------------------------------------------------------
alter table public.keu_anggaran enable row level security;
alter table public.keu_anggaran_belanja enable row level security;
alter table public.keu_anggaran_pendapatan enable row level security;

-- akses unit: Yayasan/Bendahara lihat semua; manajer sekolah lihat unitnya;
-- level Yayasan (school_id NULL) hanya Yayasan/Bendahara.
create or replace function public.keu_akses_unit(p_school_id uuid)
returns boolean language sql security definer stable set search_path = public as $$
  select public.is_yayasan_admin() or public.is_bendahara()
      or (p_school_id is not null and public.has_school_access(p_school_id));
$$;
create or replace function public.keu_kelola_unit(p_school_id uuid)
returns boolean language sql security definer stable set search_path = public as $$
  select public.is_yayasan_admin() or public.is_bendahara()
      or (p_school_id is not null and public.is_school_manager(p_school_id));
$$;

-- header
drop policy if exists keu_anggaran_select on public.keu_anggaran;
drop policy if exists keu_anggaran_insert on public.keu_anggaran;
drop policy if exists keu_anggaran_update on public.keu_anggaran;
drop policy if exists keu_anggaran_delete on public.keu_anggaran;
create policy keu_anggaran_select on public.keu_anggaran for select using (
  public.has_perm('keuangan','lihat') and public.keu_akses_unit(school_id)
);
create policy keu_anggaran_insert on public.keu_anggaran for insert with check (
  public.has_perm('keuangan','tambah') and public.keu_kelola_unit(school_id) and status = 'draf'
);
-- update hanya saat draf (alur kerja lanjutan lewat RPC SECURITY DEFINER)
create policy keu_anggaran_update on public.keu_anggaran for update using (
  public.has_perm('keuangan','ubah') and public.keu_kelola_unit(school_id) and status = 'draf'
) with check (
  public.has_perm('keuangan','ubah') and public.keu_kelola_unit(school_id) and status = 'draf'
);
create policy keu_anggaran_delete on public.keu_anggaran for delete using (
  public.has_perm('keuangan','hapus') and public.keu_kelola_unit(school_id) and status = 'draf'
);

-- rincian (ikut induk; hanya saat draf)
do $$
declare t text;
begin
  foreach t in array array['keu_anggaran_belanja','keu_anggaran_pendapatan'] loop
    execute format('drop policy if exists %1$s_select on public.%1$s', t);
    execute format('drop policy if exists %1$s_write on public.%1$s', t);
    execute format('drop policy if exists %1$s_insert on public.%1$s', t);
    execute format('drop policy if exists %1$s_update on public.%1$s', t);
    execute format('drop policy if exists %1$s_delete on public.%1$s', t);
    execute format($f$create policy %1$s_select on public.%1$s for select using (
      public.has_perm('keuangan','lihat') and exists (select 1 from public.keu_anggaran a
        where a.id = anggaran_id and public.keu_akses_unit(a.school_id)))$f$, t);
    execute format($f$create policy %1$s_insert on public.%1$s for insert with check (
      public.has_perm('keuangan','tambah') and exists (select 1 from public.keu_anggaran a
        where a.id = anggaran_id and a.status = 'draf' and public.keu_kelola_unit(a.school_id)))$f$, t);
    execute format($f$create policy %1$s_update on public.%1$s for update using (
      public.has_perm('keuangan','ubah') and exists (select 1 from public.keu_anggaran a
        where a.id = anggaran_id and a.status = 'draf' and public.keu_kelola_unit(a.school_id)))
      with check (public.has_perm('keuangan','ubah') and exists (select 1 from public.keu_anggaran a
        where a.id = anggaran_id and a.status = 'draf' and public.keu_kelola_unit(a.school_id)))$f$, t);
    execute format($f$create policy %1$s_delete on public.%1$s for delete using (
      public.has_perm('keuangan','hapus') and exists (select 1 from public.keu_anggaran a
        where a.id = anggaran_id and a.status = 'draf' and public.keu_kelola_unit(a.school_id)))$f$, t);
  end loop;
end $$;

-- ---- 5) Perhitungan pagu / belanja / kepatuhan --------------------------
create or replace function public.keu_anggaran_alokasi(a public.keu_anggaran)
returns bigint language sql immutable as $$
  select case when a.sumber = 'BOS' then a.siswa::bigint * a.satuan
              when a.sumber in ('BOSK','BOSA') then a.pagu_manual
              else 0 end;
$$;

create or replace function public.keu_anggaran_pagu(p_id uuid)
returns bigint language sql stable set search_path = public as $$
  select case when a.sumber in ('BOS','BOSK','BOSA') then public.keu_anggaran_alokasi(a) + a.silpa
              else coalesce((select sum(round(p.vol * p.harga)) from public.keu_anggaran_pendapatan p
                             where p.anggaran_id = a.id), 0) + a.silpa end
  from public.keu_anggaran a where a.id = p_id;
$$;

create or replace function public.keu_anggaran_belanja_total(p_id uuid)
returns bigint language sql stable set search_path = public as $$
  select coalesce(sum(round(b.vol * b.harga)), 0)
  from public.keu_anggaran_belanja b where b.anggaran_id = p_id;
$$;

-- Daftar pelanggaran "keras" (menghalangi pengajuan/pengesahan). Baris
-- kosong, pagu terlampaui, dan untuk BOS Reguler uji 10/20/40%.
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
    H := H || 'Ada rincian tanpa uraian atau bernilai nol.';
  end if;
  pagu := public.keu_anggaran_pagu(p_id);
  belanja := public.keu_anggaran_belanja_total(p_id);
  if belanja > pagu then H := H || format('Belanja (Rp%s) melebihi pagu (Rp%s).', belanja, pagu); end if;
  if a.sumber = 'BOS' then
    alok := public.keu_anggaran_alokasi(a);
    select coalesce(sum(round(vol*harga)),0) into v_buku from public.keu_anggaran_belanja where anggaran_id=p_id and komp='b' and buku;
    select coalesce(sum(round(vol*harga)),0) into v_pelihara from public.keu_anggaran_belanja where anggaran_id=p_id and komp='h';
    select coalesce(sum(round(vol*harga)),0) into v_honor from public.keu_anggaran_belanja where anggaran_id=p_id and komp='l';
    if alok > 0 and v_buku  < round(alok*0.10) then H := H || 'Penyediaan buku kurang dari 10% alokasi (Pasal 42 ayat 2).'; end if;
    if v_pelihara > round(alok*0.20) then H := H || 'Pemeliharaan sarpras melebihi 20% alokasi (Pasal 42 ayat 3).'; end if;
    if v_honor   > round(alok*0.40) then H := H || 'Honor melebihi 40% alokasi (Pasal 42 ayat 4).'; end if;
  end if;
  return H;
end $$;

-- ---- 6) Alur kerja (RPC SECURITY DEFINER) -------------------------------
create or replace function public._keu_log(a public.keu_anggaran, p_aksi text, p_ket text)
returns jsonb language sql stable set search_path = public as $$
  select coalesce(a.log,'[]'::jsonb) || jsonb_build_object(
    'aksi', p_aksi, 'ket', coalesce(p_ket,''), 'oleh_id', auth.uid(), 'waktu', now());
$$;

create or replace function public.keu_anggaran_ajukan(p_id uuid)
returns public.keu_anggaran language plpgsql security definer set search_path = public as $$
declare a public.keu_anggaran; pel text[];
begin
  select * into a from public.keu_anggaran where id = p_id for update;
  if a.id is null then raise exception 'Anggaran tidak ditemukan.'; end if;
  if not (public.is_yayasan_admin() or public.is_bendahara() or (a.school_id is not null and public.is_school_manager(a.school_id)))
    then raise exception 'Tidak berwenang mengajukan anggaran unit ini.'; end if;
  if a.status <> 'draf' then raise exception 'Hanya anggaran berstatus draf yang dapat diajukan.'; end if;
  pel := public.keu_anggaran_pelanggaran(p_id);
  if array_length(pel,1) > 0 then raise exception 'Belum memenuhi ketentuan: %', array_to_string(pel,' '); end if;
  update public.keu_anggaran set status='diajukan', log=public._keu_log(a,'Mengajukan',null), updated_at=now()
    where id=p_id returning * into a; return a;
end $$;

create or replace function public.keu_anggaran_telaah(p_id uuid, p_ket text default null)
returns public.keu_anggaran language plpgsql security definer set search_path = public as $$
declare a public.keu_anggaran;
begin
  select * into a from public.keu_anggaran where id = p_id for update;
  if a.id is null then raise exception 'Anggaran tidak ditemukan.'; end if;
  if not (public.is_yayasan_admin() or public.is_bendahara()) then raise exception 'Hanya Yayasan/Bendahara yang menelaah.'; end if;
  if a.status <> 'diajukan' then raise exception 'Status anggaran sudah berubah. Muat ulang.'; end if;
  update public.keu_anggaran set status='ditelaah', log=public._keu_log(a,'Menelaah dan meneruskan',p_ket), updated_at=now()
    where id=p_id returning * into a; return a;
end $$;

create or replace function public.keu_anggaran_sahkan(p_id uuid, p_ket text default null)
returns public.keu_anggaran language plpgsql security definer set search_path = public as $$
declare a public.keu_anggaran; pel text[];
begin
  select * into a from public.keu_anggaran where id = p_id for update;
  if a.id is null then raise exception 'Anggaran tidak ditemukan.'; end if;
  if not public.is_yayasan_admin() then raise exception 'Hanya Pengurus Yayasan yang mengesahkan.'; end if;
  if a.status <> 'ditelaah' then raise exception 'Anggaran harus ditelaah dahulu.'; end if;
  pel := public.keu_anggaran_pelanggaran(p_id);
  if array_length(pel,1) > 0 then raise exception 'Belum memenuhi ketentuan: %', array_to_string(pel,' '); end if;
  if a.dasar_id is not null then
    update public.keu_anggaran set status='diganti', pengganti_id=p_id where id=a.dasar_id and status='disahkan';
  end if;
  update public.keu_anggaran set status='disahkan', disahkan_at=now(), log=public._keu_log(a,'Mengesahkan',p_ket), updated_at=now()
    where id=p_id returning * into a; return a;
end $$;

create or replace function public.keu_anggaran_kembalikan(p_id uuid, p_ket text)
returns public.keu_anggaran language plpgsql security definer set search_path = public as $$
declare a public.keu_anggaran;
begin
  select * into a from public.keu_anggaran where id = p_id for update;
  if a.id is null then raise exception 'Anggaran tidak ditemukan.'; end if;
  if not (public.is_yayasan_admin() or public.is_bendahara()) then raise exception 'Hanya Yayasan/Bendahara yang mengembalikan.'; end if;
  if a.status not in ('diajukan','ditelaah') then raise exception 'Status tidak dapat dikembalikan.'; end if;
  if coalesce(btrim(p_ket),'') = '' then raise exception 'Tulis alasan pengembalian.'; end if;
  update public.keu_anggaran set status='draf', log=public._keu_log(a,'Mengembalikan ke draf',p_ket), updated_at=now()
    where id=p_id returning * into a; return a;
end $$;

-- Revisi: salin anggaran disahkan menjadi draf versi+1 (dengan rinciannya)
create or replace function public.keu_anggaran_revisi(p_id uuid, p_ket text)
returns public.keu_anggaran language plpgsql security definer set search_path = public as $$
declare a public.keu_anggaran; b public.keu_anggaran; nid uuid;
begin
  select * into a from public.keu_anggaran where id = p_id;
  if a.id is null then raise exception 'Anggaran tidak ditemukan.'; end if;
  if not public.keu_kelola_unit(a.school_id) then raise exception 'Tidak berwenang merevisi anggaran unit ini.'; end if;
  if a.status <> 'disahkan' then raise exception 'Hanya anggaran yang sudah disahkan yang dapat direvisi.'; end if;
  if coalesce(btrim(p_ket),'') = '' then raise exception 'Tulis alasan revisi.'; end if;
  if exists (select 1 from public.keu_anggaran where dasar_id=p_id and status <> 'diganti') then
    raise exception 'Revisi untuk anggaran ini sudah dibuat.'; end if;
  insert into public.keu_anggaran (school_id,sumber,siklus,periode,tahun_ajaran_id,versi,status,dasar_id,
      siswa,satuan,silpa,pagu_manual,catatan,log)
    values (a.school_id,a.sumber,a.siklus,a.periode,a.tahun_ajaran_id,a.versi+1,'draf',a.id,
      a.siswa,a.satuan,a.silpa,a.pagu_manual,a.catatan,
      jsonb_build_array(jsonb_build_object('aksi',format('Membuat revisi ke-%s',a.versi),'ket',p_ket,'oleh_id',auth.uid(),'waktu',now())))
    returning id into nid;
  insert into public.keu_anggaran_belanja (anggaran_id,komp,akun,uraian,kegiatan,kode_keg,vol,satuan,harga,bulan,buku,urutan)
    select nid,komp,akun,uraian,kegiatan,kode_keg,vol,satuan,harga,bulan,buku,urutan from public.keu_anggaran_belanja where anggaran_id=p_id;
  insert into public.keu_anggaran_pendapatan (anggaran_id,akun,uraian,vol,satuan,harga,bulan,urutan)
    select nid,akun,uraian,vol,satuan,harga,bulan,urutan from public.keu_anggaran_pendapatan where anggaran_id=p_id;
  select * into b from public.keu_anggaran where id = nid; return b;
end $$;

grant execute on function public.keu_anggaran_ajukan(uuid) to authenticated;
grant execute on function public.keu_anggaran_telaah(uuid,text) to authenticated;
grant execute on function public.keu_anggaran_sahkan(uuid,text) to authenticated;
grant execute on function public.keu_anggaran_kembalikan(uuid,text) to authenticated;
grant execute on function public.keu_anggaran_revisi(uuid,text) to authenticated;
grant execute on function public.keu_anggaran_pelanggaran(uuid) to authenticated;
grant execute on function public.keu_anggaran_pagu(uuid) to authenticated;
grant execute on function public.keu_anggaran_belanja_total(uuid) to authenticated;

notify pgrst, 'reload schema';
