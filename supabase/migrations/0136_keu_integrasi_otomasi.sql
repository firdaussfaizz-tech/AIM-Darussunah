-- =====================================================================
-- KEUANGAN — Fase 4 & 5: INTEGRASI & OTOMASI LINTAS MODUL
--
--  A. Infrastruktur: setelan pembukaan, rekening utama, referensi sumber
--     pada jurnal (ref_tabel/ref_id/sig), antrean integrasi, posting idempoten.
--  B. Pendapatan siswa (AKRUAL): tagihan SPP & Uang Pangkal -> piutang
--     (keringanan = beban keringanan), pembayaran (termasuk Midtrans) ->
--     kas melunasi piutang; pembayaran di muka -> pendapatan diterima di muka
--     lalu direklasifikasi saat tagihan jatuh bulan.
--  C. Belanja dari modul lain -> PENGAJUAN OTOMATIS: penerimaan barang
--     pengadaan DKA, biaya pemeliharaan aset, penggajian (final).
--  D. Aset tetap Sarpras: pengakuan (pembukaan / pembelian / hibah),
--     penyusutan garis lurus per golongan (aset_golongan), penghapusan.
--  E. Pajak: daftar pajak terutang & setor (NTPN). Potongan non-pajak
--     (BPJS/pinjaman/dll. dari penggajian) -> dana titipan 2-1400.
--  F. Pembukaan buku: saldo pindahan buku kas lama, piutang awal, aset awal.
--  G. Sinkron harian (pg_cron bila tersedia) + tombol sinkron manual.
--
-- PRINSIP: pemicu di modul asal TIDAK PERNAH menggagalkan transaksi asal.
-- Kegagalan dicatat di keu_integrasi (status 'gagal') untuk diproses ulang.
--
-- Idempoten. Jalankan setelah 0135.
-- =====================================================================

-- =====================================================================
-- A. INFRASTRUKTUR
-- =====================================================================
alter table public.keu_setelan
  add column if not exists tanggal_mulai date,
  add column if not exists dibuka_at timestamptz,
  add column if not exists dibuka_oleh uuid,
  add column if not exists ringkasan_buka jsonb;

alter table public.keu_kas add column if not exists utama boolean not null default false;

alter table public.keu_jurnal
  add column if not exists ref_tabel text,
  add column if not exists ref_id uuid,
  add column if not exists sig text;
create index if not exists keu_jurnal_ref_idx on public.keu_jurnal (ref_tabel, ref_id);
alter table public.keu_jurnal_baris add column if not exists tagihan_id uuid;
create index if not exists keu_baris_tagihan_idx on public.keu_jurnal_baris (tagihan_id);
create index if not exists keu_baris_akun_idx on public.keu_jurnal_baris (akun);

create table if not exists public.keu_integrasi (
  id uuid primary key default gen_random_uuid(),
  sumber text not null,
  ref_id uuid not null,
  school_id uuid,
  status text not null check (status in ('ok','gagal','lewati')),
  pesan text,
  jurnal_id uuid,
  ajuan_id uuid,
  percobaan int not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (sumber, ref_id)
);
create index if not exists keu_integrasi_status_idx on public.keu_integrasi (status, updated_at);

create table if not exists public.keu_aset_akui (
  aset_id uuid primary key references public.aset(id) on delete cascade,
  school_id uuid not null,
  akun text not null,
  golongan text,
  nilai bigint not null,
  umur_bulan int,             -- null = tidak disusutkan (tanah / KDP)
  residu_persen numeric(5,2) not null default 0,
  tgl_perolehan date not null,
  tgl_akui date not null,
  sumber text not null check (sumber in ('pembukaan','beli','hibah','manual')),
  jurnal_id uuid,
  ajuan_id uuid,
  dihapus_at date,
  jurnal_hapus_id uuid,
  created_at timestamptz not null default now()
);
create index if not exists keu_aset_akui_school_idx on public.keu_aset_akui (school_id);

-- nilai pembukaan piutang / diterima di muka per tagihan (untuk penyesuaian)
create table if not exists public.keu_piutang_buka (
  tagihan_id uuid primary key,
  jenis text not null check (jenis in ('SPP','UP')),
  school_id uuid,
  siswa_id uuid,
  piutang bigint not null default 0,   -- sisa tagihan sebelum tanggal mulai
  dimuka bigint not null default 0     -- dibayar sebelum mulai utk tagihan setelah mulai
);

alter table public.keu_integrasi enable row level security;
alter table public.keu_aset_akui enable row level security;
alter table public.keu_piutang_buka enable row level security;
drop policy if exists keu_integrasi_select on public.keu_integrasi;
create policy keu_integrasi_select on public.keu_integrasi for select using (public.has_perm('keuangan','lihat') and public.keu_akses_unit(school_id));
drop policy if exists keu_aset_akui_select on public.keu_aset_akui;
create policy keu_aset_akui_select on public.keu_aset_akui for select using (public.has_perm('keuangan','lihat') and public.keu_akses_unit(school_id));
drop policy if exists keu_piutang_buka_select on public.keu_piutang_buka;
create policy keu_piutang_buka_select on public.keu_piutang_buka for select using (public.has_perm('keuangan','lihat') and public.keu_akses_unit(school_id));

create or replace function public.keu_mulai() returns date language sql stable set search_path = public as $$
  select tanggal_mulai from public.keu_setelan where id = 1 $$;
create or replace function public.keu_aktif() returns boolean language sql stable set search_path = public as $$
  select coalesce((select dibuka_at is not null from public.keu_setelan where id = 1), false) $$;
create or replace function public.keu_uuid(p text) returns uuid language sql immutable as $$ select md5(p)::uuid $$;
create or replace function public.keu_akhir_bulan(p date) returns date language sql immutable as $$
  select (date_trunc('month', p) + interval '1 month - 1 day')::date $$;

-- rekening utama penerimaan/pembayaran sebuah unit & sumber dana
create or replace function public.keu_rekening_utama(p_school uuid, p_grup text)
returns uuid language sql stable set search_path = public as $$
  select id from public.keu_kas
   where school_id is not distinct from p_school and grup = p_grup and aktif
   order by utama desc, (jenis = 'Bank') desc, created_at
   limit 1;
$$;

-- akun aset tetap per golongan Sarpras
create or replace function public.keu_akun_golongan(p_gol text)
returns text language sql immutable as $$
  select case p_gol when '01' then '1-2100' when '02' then '1-2300' when '03' then '1-2200'
                    when '04' then '1-2200' when '05' then '1-2400' when '06' then '1-2200' else '1-2300' end;
$$;

-- ---- Mesin posting (versi baru: referensi sumber, sig, tagihan per baris)
create or replace function public._keu_post(p_j jsonb, p_baris jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_unit uuid; v_grup text; v_tgl date; v_kode text; jid uuid;
  d bigint := 0; k bigint := 0; r jsonb; n int := 0;
  kas_net jsonb := '{}'::jsonb; kid text; netv bigint; w public.keu_kas;
begin
  v_unit := nullif(p_j->>'school_id','')::uuid;
  v_grup := p_j->>'grup';
  v_tgl  := (p_j->>'tgl')::date;
  v_kode := p_j->>'kode';
  if v_tgl is null then raise exception 'Tanggal belum diisi.'; end if;
  if v_tgl > current_date then raise exception 'Tanggal transaksi tidak boleh melewati hari ini.'; end if;
  if public.keu_terkunci(v_unit, v_grup, v_tgl) then
    raise exception 'Buku % % bulan % sudah ditutup.', v_grup, coalesce(v_unit::text,'Yayasan'), to_char(v_tgl,'YYYY-MM'); end if;
  for r in select * from jsonb_array_elements(p_baris) loop
    if coalesce((r->>'debit')::bigint,0) = 0 and coalesce((r->>'kredit')::bigint,0) = 0 then continue; end if;
    n := n + 1;
    if coalesce((r->>'debit')::bigint,0) < 0 or coalesce((r->>'kredit')::bigint,0) < 0 then raise exception 'Nilai jurnal tidak boleh negatif.'; end if;
    d := d + coalesce((r->>'debit')::bigint,0);
    k := k + coalesce((r->>'kredit')::bigint,0);
    if nullif(r->>'kas_id','') is not null then
      select * into w from public.keu_kas where id = (r->>'kas_id')::uuid;
      if w.id is null then raise exception 'Rekening kas tidak ditemukan.'; end if;
      if (w.school_id is distinct from v_unit) or w.grup <> v_grup then raise exception 'Rekening kas tidak sesuai unit atau sumber dana.'; end if;
      kid := r->>'kas_id';
      kas_net := jsonb_set(kas_net, array[kid], to_jsonb(coalesce((kas_net->>kid)::bigint,0) + coalesce((r->>'debit')::bigint,0) - coalesce((r->>'kredit')::bigint,0)));
    end if;
  end loop;
  if n < 2 then raise exception 'Jurnal butuh minimal dua baris.'; end if;
  if d <> k then raise exception 'Jurnal tidak seimbang: debit %, kredit %.', d, k; end if;
  for kid in select jsonb_object_keys(kas_net) loop
    netv := (kas_net->>kid)::bigint;
    if netv < 0 and least(public.keu_saldo_kas(kid::uuid), public.keu_saldo_kas(kid::uuid, v_tgl)) + netv < 0 then
      raise exception 'Saldo rekening tidak cukup pada %.', to_char(v_tgl,'DD-MM-YYYY'); end if;
  end loop;
  insert into public.keu_jurnal (no, kode, tgl, school_id, grup, sumber, uraian, pihak, tahap, ntpn, balik_id, ajuan_id, tagihan_id, setor, ref_tabel, ref_id, sig)
  values (public.keu_nomor(v_kode, v_unit, v_grup, v_tgl), v_kode, v_tgl, v_unit, v_grup,
          nullif(p_j->>'sumber',''), p_j->>'uraian', nullif(p_j->>'pihak',''), nullif(p_j->>'tahap',''),
          nullif(p_j->>'ntpn',''), nullif(p_j->>'balik_id','')::uuid, nullif(p_j->>'ajuan_id','')::uuid,
          nullif(p_j->>'tagihan_id','')::uuid, p_j->'setor', nullif(p_j->>'ref_tabel',''), nullif(p_j->>'ref_id','')::uuid, nullif(p_j->>'sig',''))
  returning id into jid;
  insert into public.keu_jurnal_baris (jurnal_id, akun, debit, kredit, kas_id, item_id, siswa_id, pajak, dpp, tagihan_id, urutan)
  select jid, br->>'akun', coalesce((br->>'debit')::bigint,0), coalesce((br->>'kredit')::bigint,0),
         nullif(br->>'kas_id','')::uuid, nullif(br->>'item_id','')::uuid, nullif(br->>'siswa_id','')::uuid,
         nullif(br->>'pajak',''), nullif(br->>'dpp','')::bigint, nullif(br->>'tagihan_id','')::uuid, (ord-1)::int
  from jsonb_array_elements(p_baris) with ordinality as t(br, ord)
  where coalesce((br->>'debit')::bigint,0) <> 0 or coalesce((br->>'kredit')::bigint,0) <> 0;
  return jid;
end $$;
revoke all on function public._keu_post(jsonb, jsonb) from public;

-- jurnal aktif = bukan KR dan belum dibalik
create or replace function public.keu_jurnal_aktif(p_id uuid) returns boolean language sql stable set search_path = public as $$
  select exists (select 1 from public.keu_jurnal j where j.id = p_id and j.kode <> 'KR'
                 and not exists (select 1 from public.keu_jurnal k where k.balik_id = j.id)) $$;

-- pembalikan internal (tanpa cek wewenang; dipakai otomasi)
create or replace function public._keu_balik_internal(p_id uuid, p_ket text)
returns uuid language plpgsql security definer set search_path = public as $$
declare j public.keu_jurnal; baris jsonb;
begin
  select * into j from public.keu_jurnal where id = p_id;
  if j.id is null or not public.keu_jurnal_aktif(p_id) then return null; end if;
  select jsonb_agg(jsonb_build_object('akun',akun,'debit',kredit,'kredit',debit,'kas_id',kas_id,'item_id',item_id,
                   'siswa_id',siswa_id,'tagihan_id',tagihan_id) order by urutan)
    into baris from public.keu_jurnal_baris where jurnal_id = p_id;
  return public._keu_post(jsonb_build_object('kode','KR','tgl',greatest(current_date, j.tgl),'school_id',j.school_id,'grup',j.grup,'sumber',j.sumber,
    'uraian',format('Koreksi %s: %s', j.no, p_ket),'balik_id',p_id::text,'ref_tabel',j.ref_tabel,'ref_id',j.ref_id::text,
    'tagihan_id',j.tagihan_id::text,'ajuan_id',j.ajuan_id::text), baris);
end $$;
revoke all on function public._keu_balik_internal(uuid, text) from public;

-- tanda tangan isi jurnal (untuk posting idempoten)
create or replace function public._keu_sig(p_tgl text, p_baris jsonb) returns text language sql immutable as $$
  select md5(coalesce(p_tgl,'') || '|' || coalesce((
    select string_agg(x, ';' order by x) from (
      select concat_ws(',', e->>'akun', coalesce(e->>'debit','0'), coalesce(e->>'kredit','0'), e->>'kas_id', e->>'siswa_id', e->>'item_id', e->>'tagihan_id') x
      from jsonb_array_elements(coalesce(p_baris,'[]'::jsonb)) e
      where coalesce((e->>'debit')::bigint,0) <> 0 or coalesce((e->>'kredit')::bigint,0) <> 0) s), ''));
$$;

-- Posting idempoten per referensi sumber: bila isi sama -> tidak berubah;
-- bila berbeda -> jurnal lama dibalik & diposting ulang; baris kosong -> dibalik.
-- Bila bulan tujuan sudah ditutup, diposting pada tanggal hari ini.
create or replace function public._keu_post_ref(p_j jsonb, p_baris jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_ref text := p_j->>'ref_tabel'; v_id uuid := nullif(p_j->>'ref_id','')::uuid; v_sig text; ex record; jid uuid; ada boolean;
begin
  v_sig := public._keu_sig(p_j->>'tgl', p_baris);
  ada := exists (select 1 from jsonb_array_elements(coalesce(p_baris,'[]'::jsonb)) e
                 where coalesce((e->>'debit')::bigint,0) <> 0 or coalesce((e->>'kredit')::bigint,0) <> 0);
  for ex in select j.id, j.sig from public.keu_jurnal j
             where j.ref_tabel = v_ref and j.ref_id = v_id and j.kode <> 'KR'
               and not exists (select 1 from public.keu_jurnal k where k.balik_id = j.id)
             order by j.waktu loop
    if ada and jid is null and ex.sig = v_sig then jid := ex.id;
    else perform public._keu_balik_internal(ex.id, 'penyesuaian otomatis dari modul asal'); end if;
  end loop;
  if jid is not null or not ada then return jid; end if;
  begin
    jid := public._keu_post(p_j || jsonb_build_object('sig', v_sig), p_baris);
  exception when others then
    if sqlerrm like '%sudah ditutup%' then
      jid := public._keu_post(jsonb_set(p_j, '{tgl}', to_jsonb(current_date::text)) || jsonb_build_object('sig', v_sig), p_baris);
    else raise; end if;
  end;
  return jid;
end $$;
revoke all on function public._keu_post_ref(jsonb, jsonb) from public;

-- =====================================================================
-- B. PENDAPATAN SISWA (AKRUAL)
-- =====================================================================
-- SPP: tagihan diakui pada awal bulan tagihan (bila sudah tiba & >= mulai)
create or replace function public._keu_int_spp_tagihan(p_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare t public.spp_tagihan; v_school uuid; v_nama text; ms date; jid uuid; bruto bigint; prepaid bigint; v_tgl_rc date;
        tg_ada boolean; v_mulai date := public.keu_mulai(); v_open bigint; cur_open bigint;
begin
  select * into t from public.spp_tagihan where id = p_id;
  if t.id is null then
    perform public._keu_post_ref(jsonb_build_object('ref_tabel','spp_tagihan','ref_id',p_id::text), '[]'::jsonb);
    perform public._keu_post_ref(jsonb_build_object('ref_tabel','spp_reklas','ref_id',p_id::text), '[]'::jsonb);
    perform public._keu_post_ref(jsonb_build_object('ref_tabel','buka_piutang_adj','ref_id',p_id::text), '[]'::jsonb);
    return jsonb_build_object('status','ok','pesan','Tagihan dihapus — jurnal dibalik');
  end if;
  select s.school_id, s.nama_lengkap into v_school, v_nama from public.siswa s where s.id = t.siswa_id;
  if v_school is null then return jsonb_build_object('status','lewati','pesan','Siswa tanpa unit'); end if;
  ms := make_date(t.tahun, t.bulan, 1);
  bruto := round(t.nominal_tagihan + t.potongan);
  if ms < v_mulai then
    -- tagihan sebelum tanggal mulai: sesuaikan piutang pembukaan bila berubah
    v_open := greatest(round(t.nominal_tagihan) - coalesce((select round(sum(nominal_dibayar)) from public.spp_pembayaran
                         where tagihan_id = t.id and tanggal_bayar < v_mulai),0), 0);
    cur_open := coalesce((select sum(b.debit - b.kredit) from public.keu_jurnal_baris b join public.keu_jurnal j on j.id = b.jurnal_id
                 where b.tagihan_id = t.id and b.akun = '1-1300' and j.ref_tabel in ('pembukaan_piutang')), 0);
    jid := public._keu_post_ref(jsonb_build_object('kode','JU','tgl',greatest(v_mulai, current_date)::text,'school_id',v_school,'grup','PEND','sumber','PEND',
              'uraian',format('Penyesuaian piutang awal SPP %s %s/%s', v_nama, t.bulan, t.tahun),'ref_tabel','buka_piutang_adj','ref_id',t.id::text,'tagihan_id',t.id::text),
           case when v_open - cur_open > 0 then jsonb_build_array(
                  jsonb_build_object('akun','1-1300','debit',v_open - cur_open,'siswa_id',t.siswa_id,'tagihan_id',t.id),
                  jsonb_build_object('akun','3-1000','kredit',v_open - cur_open))
                when v_open - cur_open < 0 then jsonb_build_array(
                  jsonb_build_object('akun','3-1000','debit',cur_open - v_open),
                  jsonb_build_object('akun','1-1300','kredit',cur_open - v_open,'siswa_id',t.siswa_id,'tagihan_id',t.id))
                else '[]'::jsonb end);
    return jsonb_build_object('status','ok','pesan','Tagihan sebelum tanggal mulai (piutang awal)','jurnal_id',jid);
  end if;
  if ms > current_date then
    perform public._keu_post_ref(jsonb_build_object('ref_tabel','spp_tagihan','ref_id',t.id::text), '[]'::jsonb);
    return jsonb_build_object('status','lewati','pesan','Bulan tagihan belum tiba — diakui otomatis saat jatuh bulan');
  end if;
  jid := public._keu_post_ref(
    jsonb_build_object('kode','TG','tgl',ms::text,'school_id',v_school,'grup','PEND','sumber','PEND',
      'uraian',format('Tagihan SPP %s %s/%s', v_nama, t.bulan, t.tahun),'pihak',v_nama,
      'ref_tabel','spp_tagihan','ref_id',t.id::text,'tagihan_id',t.id::text),
    (select coalesce(jsonb_agg(x), '[]'::jsonb) from (
       select jsonb_build_object('akun','1-1300','debit',round(t.nominal_tagihan),'siswa_id',t.siswa_id,'tagihan_id',t.id) x where round(t.nominal_tagihan) > 0
       union all select jsonb_build_object('akun','5-9200','debit',round(t.potongan)) where round(t.potongan) > 0
       union all select jsonb_build_object('akun','4-1100','kredit',bruto) where bruto > 0) q));
  tg_ada := jid is not null;
  -- reklasifikasi pembayaran di muka (2-1300 -> 1-1300) setelah tagihan diakui
  select coalesce(sum(b.kredit - b.debit),0), max(j.tgl) into prepaid, v_tgl_rc
    from public.keu_jurnal_baris b join public.keu_jurnal j on j.id = b.jurnal_id
   where b.tagihan_id = t.id and b.akun = '2-1300' and coalesce(j.ref_tabel,'') <> 'spp_reklas';
  perform public._keu_post_ref(
    jsonb_build_object('kode','JU','tgl',greatest(ms, coalesce(v_tgl_rc, ms))::text,'school_id',v_school,'grup','PEND','sumber','PEND',
      'uraian',format('Reklasifikasi SPP dibayar di muka %s %s/%s', v_nama, t.bulan, t.tahun),
      'ref_tabel','spp_reklas','ref_id',t.id::text,'tagihan_id',t.id::text),
    case when tg_ada and prepaid > 0 then jsonb_build_array(
      jsonb_build_object('akun','2-1300','debit',prepaid,'tagihan_id',t.id),
      jsonb_build_object('akun','1-1300','kredit',prepaid,'siswa_id',t.siswa_id,'tagihan_id',t.id)) else '[]'::jsonb end);
  return jsonb_build_object('status','ok','jurnal_id',jid);
end $$;

create or replace function public._keu_int_spp_bayar(p_id uuid, p_tagihan uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare p public.spp_pembayaran; t public.spp_tagihan; v_school uuid; v_nama text; kas uuid; akun text; jid uuid; v_mulai date := public.keu_mulai(); w public.keu_kas;
begin
  select * into p from public.spp_pembayaran where id = p_id;
  if p.id is null then
    perform public._keu_post_ref(jsonb_build_object('ref_tabel','spp_pembayaran','ref_id',p_id::text), '[]'::jsonb);
    if p_tagihan is not null then perform public._keu_int_spp_tagihan(p_tagihan); end if;
    return jsonb_build_object('status','ok','pesan','Pembayaran dihapus — jurnal dibalik');
  end if;
  if p.tanggal_bayar < v_mulai then return jsonb_build_object('status','lewati','pesan','Dibayar sebelum tanggal mulai (sudah termasuk saldo awal)'); end if;
  select * into t from public.spp_tagihan where id = p.tagihan_id;
  select s.school_id, s.nama_lengkap into v_school, v_nama from public.siswa s where s.id = t.siswa_id;
  if v_school is null then return jsonb_build_object('status','lewati','pesan','Siswa tanpa unit'); end if;
  kas := public.keu_rekening_utama(v_school, 'PEND');
  if kas is null then raise exception 'Unit belum memiliki rekening Dana Pendidikan — tambahkan di Buku Kas.'; end if;
  select * into w from public.keu_kas where id = kas;
  akun := case when make_date(t.tahun, t.bulan, 1) < v_mulai
                 or exists (select 1 from public.keu_jurnal j where j.ref_tabel = 'spp_tagihan' and j.ref_id = t.id and public.keu_jurnal_aktif(j.id))
               then '1-1300' else '2-1300' end;
  jid := public._keu_post_ref(
    jsonb_build_object('kode','BM','tgl',p.tanggal_bayar::text,'school_id',v_school,'grup','PEND','sumber','PEND',
      'uraian',format('Pembayaran SPP %s %s/%s%s', v_nama, t.bulan, t.tahun, case when coalesce(p.metode,'')<>'' then ' — '||p.metode else '' end),
      'pihak',v_nama,'ref_tabel','spp_pembayaran','ref_id',p.id::text,'tagihan_id',t.id::text),
    jsonb_build_array(jsonb_build_object('akun',w.akun,'debit',round(p.nominal_dibayar),'kas_id',kas),
                      jsonb_build_object('akun',akun,'kredit',round(p.nominal_dibayar),'siswa_id',t.siswa_id,'tagihan_id',t.id)));
  perform public._keu_int_spp_tagihan(t.id);   -- segarkan reklasifikasi
  return jsonb_build_object('status','ok','jurnal_id',jid);
end $$;

-- Uang Pangkal: diakui saat tagihan dibuat (>= tanggal mulai)
create or replace function public._keu_int_up_tagihan(p_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare t public.up_tagihan; v_school uuid; v_nama text; jid uuid; bruto bigint; v_mulai date := public.keu_mulai(); v_tgl date; v_open bigint; cur_open bigint;
begin
  select * into t from public.up_tagihan where id = p_id;
  if t.id is null then
    perform public._keu_post_ref(jsonb_build_object('ref_tabel','up_tagihan','ref_id',p_id::text), '[]'::jsonb);
    perform public._keu_post_ref(jsonb_build_object('ref_tabel','buka_piutang_adj','ref_id',p_id::text), '[]'::jsonb);
    return jsonb_build_object('status','ok','pesan','Tagihan dihapus — jurnal dibalik');
  end if;
  select s.school_id, s.nama_lengkap into v_school, v_nama from public.siswa s where s.id = t.siswa_id;
  if v_school is null then return jsonb_build_object('status','lewati','pesan','Siswa tanpa unit'); end if;
  v_tgl := least(t.created_at::date, current_date);
  if v_tgl < v_mulai then
    v_open := greatest(round(t.nominal_tagihan) - coalesce((select round(sum(nominal_dibayar)) from public.up_pembayaran
                         where tagihan_id = t.id and tanggal_bayar < v_mulai),0), 0);
    cur_open := coalesce((select sum(b.debit - b.kredit) from public.keu_jurnal_baris b join public.keu_jurnal j on j.id = b.jurnal_id
                 where b.tagihan_id = t.id and b.akun = '1-1300' and j.ref_tabel in ('pembukaan_piutang')), 0);
    jid := public._keu_post_ref(jsonb_build_object('kode','JU','tgl',greatest(v_mulai, current_date)::text,'school_id',v_school,'grup','PEND','sumber','PEND',
              'uraian',format('Penyesuaian piutang awal Uang Pangkal %s', v_nama),'ref_tabel','buka_piutang_adj','ref_id',t.id::text,'tagihan_id',t.id::text),
           case when v_open - cur_open > 0 then jsonb_build_array(
                  jsonb_build_object('akun','1-1300','debit',v_open - cur_open,'siswa_id',t.siswa_id,'tagihan_id',t.id),
                  jsonb_build_object('akun','3-1000','kredit',v_open - cur_open))
                when v_open - cur_open < 0 then jsonb_build_array(
                  jsonb_build_object('akun','3-1000','debit',cur_open - v_open),
                  jsonb_build_object('akun','1-1300','kredit',cur_open - v_open,'siswa_id',t.siswa_id,'tagihan_id',t.id))
                else '[]'::jsonb end);
    return jsonb_build_object('status','ok','pesan','Tagihan sebelum tanggal mulai (piutang awal)','jurnal_id',jid);
  end if;
  bruto := round(t.nominal_tagihan + t.potongan);
  jid := public._keu_post_ref(
    jsonb_build_object('kode','TG','tgl',v_tgl::text,'school_id',v_school,'grup','PEND','sumber','PEND',
      'uraian',format('Tagihan Uang Pangkal %s (%s)', v_nama, t.program),'pihak',v_nama,
      'ref_tabel','up_tagihan','ref_id',t.id::text,'tagihan_id',t.id::text),
    (select coalesce(jsonb_agg(x), '[]'::jsonb) from (
       select jsonb_build_object('akun','1-1300','debit',round(t.nominal_tagihan),'siswa_id',t.siswa_id,'tagihan_id',t.id) x where round(t.nominal_tagihan) > 0
       union all select jsonb_build_object('akun','5-9200','debit',round(t.potongan)) where round(t.potongan) > 0
       union all select jsonb_build_object('akun','4-1200','kredit',bruto) where bruto > 0) q));
  return jsonb_build_object('status','ok','jurnal_id',jid);
end $$;

create or replace function public._keu_int_up_bayar(p_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare p public.up_pembayaran; t public.up_tagihan; v_school uuid; v_nama text; kas uuid; jid uuid; w public.keu_kas;
begin
  select * into p from public.up_pembayaran where id = p_id;
  if p.id is null then
    perform public._keu_post_ref(jsonb_build_object('ref_tabel','up_pembayaran','ref_id',p_id::text), '[]'::jsonb);
    return jsonb_build_object('status','ok','pesan','Pembayaran dihapus — jurnal dibalik');
  end if;
  if p.tanggal_bayar < public.keu_mulai() then return jsonb_build_object('status','lewati','pesan','Dibayar sebelum tanggal mulai'); end if;
  select * into t from public.up_tagihan where id = p.tagihan_id;
  select s.school_id, s.nama_lengkap into v_school, v_nama from public.siswa s where s.id = t.siswa_id;
  if v_school is null then return jsonb_build_object('status','lewati','pesan','Siswa tanpa unit'); end if;
  kas := public.keu_rekening_utama(v_school, 'PEND');
  if kas is null then raise exception 'Unit belum memiliki rekening Dana Pendidikan — tambahkan di Buku Kas.'; end if;
  select * into w from public.keu_kas where id = kas;
  jid := public._keu_post_ref(
    jsonb_build_object('kode','BM','tgl',p.tanggal_bayar::text,'school_id',v_school,'grup','PEND','sumber','PEND',
      'uraian',format('Pembayaran Uang Pangkal %s%s', v_nama, case when coalesce(p.metode,'')<>'' then ' — '||p.metode else '' end),
      'pihak',v_nama,'ref_tabel','up_pembayaran','ref_id',p.id::text,'tagihan_id',t.id::text),
    jsonb_build_array(jsonb_build_object('akun',w.akun,'debit',round(p.nominal_dibayar),'kas_id',kas),
                      jsonb_build_object('akun','1-1300','kredit',round(p.nominal_dibayar),'siswa_id',t.siswa_id,'tagihan_id',t.id)));
  return jsonb_build_object('status','ok','jurnal_id',jid);
end $$;

-- =====================================================================
-- C. PENGAJUAN OTOMATIS DARI MODUL LAIN
-- =====================================================================
create or replace function public._keu_cari_item(p_school uuid, p_tgl date, p_nominal bigint, p_grup text,
  p_akun text[], p_komp text, p_prog text, p_dka_item uuid)
returns uuid language plpgsql stable security definer set search_path = public as $$
declare v uuid;
begin
  if p_dka_item is not null then
    select x.id into v from public.keu_anggaran_belanja x join public.keu_anggaran a on a.id = x.anggaran_id
     where x.dka_usulan_item_id = p_dka_item and a.status = 'disahkan' and a.school_id is not distinct from p_school
     order by a.versi desc limit 1;
    if v is not null then return v; end if;
  end if;
  select x.id into v
    from public.keu_anggaran_belanja x join public.keu_anggaran a on a.id = x.anggaran_id
   where a.status = 'disahkan' and a.school_id is not distinct from p_school and public.keu_rentang(a.periode) @> p_tgl
     and (x.akun = any(p_akun) or x.komp = p_komp or x.komp = p_prog)
   order by (public.keu_grup(a.sumber) = p_grup) desc,
            (x.akun = any(p_akun)) desc,
            (x.komp = p_komp or x.komp = p_prog) desc,
            (public.keu_item_sisa(x.id) >= p_nominal) desc,
            public.keu_item_sisa(x.id) desc
   limit 1;
  if v is not null and public.keu_item_sisa(v) < p_nominal then return null; end if;
  return v;
end $$;

create or replace function public._keu_ajuan_otomatis(
  p_modul text, p_sumber_id uuid, p_school uuid, p_tgl date, p_nom numeric, p_uraian text, p_penerima text,
  p_grup text, p_akun text[], p_komp text, p_prog text, p_metode text, p_pajak jsonb, p_aset uuid, p_dka_item uuid, p_ket text)
returns uuid language plpgsql security definer set search_path = public as $$
declare ex public.keu_ajuan; v_item uuid; ag public.keu_anggaran; seq int; v_no text; nid uuid; v_tgl date := least(p_tgl, current_date);
        p_nominal bigint := round(coalesce(p_nom,0))::bigint;
begin
  select * into ex from public.keu_ajuan
   where sumber_modul = p_modul and sumber_id = p_sumber_id and school_id is not distinct from p_school
     and status not in ('dibatalkan','ditolak') order by created_at desc limit 1;
  if ex.id is not null then
    if ex.status = 'diajukan' and (ex.nominal <> p_nominal or ex.uraian <> p_uraian or ex.pajak <> coalesce(p_pajak,'[]'::jsonb)) then
      update public.keu_ajuan set nominal = p_nominal, uraian = p_uraian, pajak = coalesce(p_pajak,'[]'::jsonb),
        log = public._keu_ajuan_log(ex, 'Diperbarui otomatis dari modul asal', null) where id = ex.id;
    end if;
    return ex.id;
  end if;
  if p_nominal <= 0 then return null; end if;
  v_item := public._keu_cari_item(p_school, v_tgl, p_nominal, p_grup, p_akun, p_komp, p_prog, p_dka_item);
  if v_item is not null then select a.* into ag from public.keu_anggaran a join public.keu_anggaran_belanja x on x.anggaran_id = a.id where x.id = v_item; end if;
  select count(*) into seq from public.keu_ajuan where school_id is not distinct from p_school and to_char(tgl,'YYYY-MM') = to_char(v_tgl,'YYYY-MM');
  v_no := format('PO-%s/%s/%s/%s/%s', coalesce(public.keu_grup(ag.sumber), p_grup), coalesce(substr(p_school::text,1,4),'YYS'),
                 to_char(v_tgl,'YYYY'), to_char(v_tgl,'MM'), lpad((seq+1)::text,4,'0'));
  insert into public.keu_ajuan (no, tgl, school_id, grup, sumber, periode, item_id, akun, komp, jenis, metode, uraian, penerima,
      nominal, pajak, status, sumber_modul, sumber_id, sumber_ket, aset_id, oleh, log)
  values (v_no, v_tgl, p_school, coalesce(public.keu_grup(ag.sumber), p_grup),
      coalesce(ag.sumber, case when p_grup = 'BOS' then 'BOS' else 'PEND' end),
      coalesce(ag.periode, case when p_grup = 'BOS' then to_char(v_tgl,'YYYY')
                                else case when extract(month from v_tgl) >= 7 then to_char(v_tgl,'YYYY')||'/'||(extract(year from v_tgl)::int+1)
                                          else (extract(year from v_tgl)::int-1)||'/'||to_char(v_tgl,'YYYY') end end),
      v_item, coalesce((select akun from public.keu_anggaran_belanja where id = v_item), p_akun[1]),
      (select komp from public.keu_anggaran_belanja where id = v_item),
      'LS', p_metode, p_uraian, coalesce(nullif(p_penerima,''),'—'), p_nominal, coalesce(p_pajak,'[]'::jsonb), 'diajukan',
      p_modul, p_sumber_id, p_ket, p_aset, null,
      jsonb_build_array(jsonb_build_object('aksi','Dibuat otomatis dari '||p_ket,
        'ket', case when v_item is null then 'Belum terpetakan ke rincian anggaran — petakan saat verifikasi' else '' end,'waktu',now())))
  returning id into nid;
  return nid;
end $$;
revoke all on function public._keu_ajuan_otomatis(text,uuid,uuid,date,numeric,text,text,text,text[],text,text,text,jsonb,uuid,uuid,text) from public;

create or replace function public._keu_ajuan_otomatis_batal(p_modul text, p_sumber_id uuid, p_school uuid, p_alasan text)
returns int language plpgsql security definer set search_path = public as $$
declare n int;
begin
  update public.keu_ajuan a set status = 'dibatalkan', alasan_batal = p_alasan,
         log = coalesce(a.log,'[]'::jsonb) || jsonb_build_object('aksi','Dibatalkan otomatis','ket',p_alasan,'waktu',now())
   where sumber_modul = p_modul and sumber_id = p_sumber_id and (p_school is null or school_id is not distinct from p_school)
     and status in ('diajukan','diverifikasi','naik','disetujui');
  get diagnostics n = row_count; return n;
end $$;

-- Pemeliharaan aset -> pengajuan otomatis (komponen h / program 09)
create or replace function public._keu_int_pemeliharaan(p_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare l public.aset_pemeliharaan_log; s public.aset; aid uuid;
begin
  select * into l from public.aset_pemeliharaan_log where id = p_id;
  if l.id is null or coalesce(l.biaya,0) <= 0 then
    perform public._keu_ajuan_otomatis_batal('aset_pemeliharaan', p_id, null, 'Catatan pemeliharaan dihapus/biaya nol di Sarpras');
    return jsonb_build_object('status','ok','pesan','Tidak ada biaya — pengajuan (bila ada) dibatalkan');
  end if;
  select * into s from public.aset where id = l.aset_id;
  aid := public._keu_ajuan_otomatis('aset_pemeliharaan', l.id, s.school_id, l.tanggal, round(l.biaya),
          'Pemeliharaan/perbaikan: ' || coalesce(nullif(l.uraian,''), s.nama, 'aset'), coalesce(l.pelaksana,'Pelaksana pemeliharaan'),
          case when coalesce(s.sumber_dana,'') ilike '%bos%' then 'BOS' else 'PEND' end,
          array['5-2800'], 'h', '09', 'Penyedia', '[]'::jsonb, null, null, 'Pemeliharaan Aset (Sarpras)');
  return jsonb_build_object('status','ok','ajuan_id',aid);
end $$;

-- Penggajian final -> pengajuan otomatis per unit (bruto; potongan -> titipan)
create or replace function public._keu_int_payroll(p_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare r public.payroll_runs; u record; aid uuid; n int := 0; v_tgl date;
begin
  select * into r from public.payroll_runs where id = p_id;
  if r.id is null or r.status <> 'final' then
    perform public._keu_ajuan_otomatis_batal('payroll', p_id, null, 'Penggajian dikembalikan ke draf/dihapus');
    return jsonb_build_object('status','ok','pesan','Penggajian belum final — pengajuan belum dibayar dibatalkan');
  end if;
  v_tgl := least(public.keu_akhir_bulan(make_date(r.periode_tahun, r.periode_bulan, 1)), current_date);
  for u in select e.school_id, round(sum(d.gaji_pokok + d.total_tunjangan)) bruto, round(sum(d.total_potongan)) pot, count(*) org
             from public.payroll_details d join public.employees e on e.id = d.employee_id
            where d.payroll_run_id = r.id group by e.school_id loop
    aid := public._keu_ajuan_otomatis('payroll', r.id, u.school_id, v_tgl, u.bruto,
            format('Gaji & tunjangan pegawai %s/%s (%s orang)', r.periode_bulan, r.periode_tahun, u.org), 'Daftar penerima terlampir (slip gaji)',
            'PEND', array['5-1100','5-1200','5-1300'], 'l', '01', 'Honor',
            case when u.pot > 0 then jsonb_build_array(jsonb_build_object('jenis','POTLAIN','dpp',0,'nilai',u.pot)) else '[]'::jsonb end,
            null, null, 'Penggajian');
    n := n + 1;
  end loop;
  return jsonb_build_object('status','ok','pesan',format('%s pengajuan per unit', n));
end $$;

-- =====================================================================
-- D. ASET TETAP SARPRAS
-- =====================================================================
create or replace function public.keu_aset_akum(p_aset uuid, p_tgl date)
returns bigint language sql stable set search_path = public as $$
  select case when a.umur_bulan is null or a.umur_bulan <= 0 then 0 else
    round(a.nilai * (1 - a.residu_persen/100.0) *
      least(1.0, greatest(0, (extract(year from p_tgl)*12 + extract(month from p_tgl)) - (extract(year from a.tgl_perolehan)*12 + extract(month from a.tgl_perolehan)))::numeric / a.umur_bulan))::bigint end
  from public.keu_aset_akui a where a.aset_id = p_aset;
$$;

-- daftarkan pengakuan aset (dipakai pembayaran / hibah / manual)
create or replace function public._keu_aset_daftar(p_aset uuid, p_nilai numeric, p_akun text, p_tgl_akui date, p_sumber text, p_jurnal uuid, p_ajuan uuid)
returns void language plpgsql security definer set search_path = public as $$
declare s public.aset; g public.aset_golongan; v_gol text;
begin
  select * into s from public.aset where id = p_aset;
  if s.id is null or exists (select 1 from public.keu_aset_akui where aset_id = p_aset) then return; end if;
  select k.golongan into v_gol from public.aset_klasifikasi k where k.id = s.klasifikasi_id;
  select * into g from public.aset_golongan where kode = coalesce(v_gol, '02');
  insert into public.keu_aset_akui (aset_id, school_id, akun, golongan, nilai, umur_bulan, residu_persen, tgl_perolehan, tgl_akui, sumber, jurnal_id, ajuan_id)
  values (p_aset, s.school_id, coalesce(p_akun, public.keu_akun_golongan(coalesce(v_gol,'02'))), coalesce(v_gol,'02'), round(p_nilai)::bigint,
          g.umur_ekonomis_bulan, coalesce(g.nilai_residu_persen,0),
          coalesce(s.tanggal_perolehan, make_date(coalesce(s.tahun_perolehan, extract(year from p_tgl_akui)::int), 7, 1)), p_tgl_akui, p_sumber, p_jurnal, p_ajuan);
end $$;
revoke all on function public._keu_aset_daftar(uuid,numeric,text,date,text,uuid,uuid) from public;

-- penyusutan kumulatif sebuah unit s.d. akhir bulan p_ym ('YYYY-MM')
create or replace function public._keu_penyusutan_unit(p_school uuid, p_ym text)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_akhir date := public.keu_akhir_bulan(to_date(p_ym||'-01','YYYY-MM-DD')); v_should bigint; v_cur bigint; n bigint; v_key uuid;
begin
  v_key := public.keu_uuid('penyusutan:' || coalesce(p_school::text,'-') || ':' || p_ym);
  select coalesce(sum(public.keu_aset_akum(aset_id, v_akhir)),0) into v_should from public.keu_aset_akui
   where school_id = p_school and tgl_akui <= v_akhir and (dihapus_at is null or dihapus_at > v_akhir);
  select coalesce(sum(b.kredit - b.debit),0) into v_cur from public.keu_jurnal_baris b join public.keu_jurnal j on j.id = b.jurnal_id
   where j.school_id = p_school and b.akun = '1-2900' and j.tgl <= v_akhir
     and not (j.ref_tabel = 'penyusutan' and j.ref_id = v_key);
  n := v_should - v_cur;
  return public._keu_post_ref(
    jsonb_build_object('kode','PS','tgl',least(v_akhir, current_date)::text,'school_id',p_school,'grup','PEND','sumber','PEND',
      'uraian','Penyusutan aset tetap s.d. '||to_char(v_akhir,'MM/YYYY'),'ref_tabel','penyusutan','ref_id',v_key::text),
    case when n > 0 then jsonb_build_array(jsonb_build_object('akun','5-4100','debit',n), jsonb_build_object('akun','1-2900','kredit',n))
         when n < 0 then jsonb_build_array(jsonb_build_object('akun','1-2900','debit',-n), jsonb_build_object('akun','5-4100','kredit',-n))
         else '[]'::jsonb end);
end $$;
revoke all on function public._keu_penyusutan_unit(uuid, text) from public;

create or replace function public.keu_penyusutan_jalankan(p_ym text)
returns int language plpgsql security definer set search_path = public as $$
declare s uuid; n int := 0;
begin
  if not (public.is_yayasan_admin() or public.is_bendahara()) then raise exception 'Hanya Yayasan/Bendahara yang membukukan penyusutan.'; end if;
  if not public.keu_aktif() then raise exception 'Lakukan pembukaan buku keuangan terlebih dahulu.'; end if;
  if to_date(p_ym||'-01','YYYY-MM-DD') > current_date then raise exception 'Bulan belum tiba.'; end if;
  for s in select distinct school_id from public.keu_aset_akui loop
    perform public._keu_penyusutan_unit(s, p_ym); n := n + 1;
  end loop;
  return n;
end $$;

-- akui aset Sarpras yang belum tercatat (perolehan setelah tanggal mulai di luar pengajuan)
create or replace function public.keu_aset_akui_manual(p_aset uuid, p_sumber text, p_tgl date default current_date)
returns uuid language plpgsql security definer set search_path = public as $$
declare s public.aset; v_gol text; v_akun text; jid uuid;
begin
  if not (public.is_yayasan_admin() or public.is_bendahara()) then raise exception 'Hanya Yayasan/Bendahara yang mengakui aset.'; end if;
  if not public.keu_aktif() then raise exception 'Lakukan pembukaan buku keuangan terlebih dahulu.'; end if;
  select * into s from public.aset where id = p_aset;
  if s.id is null or s.status <> 'aktif' then raise exception 'Aset tidak ditemukan / sudah dihapus.'; end if;
  if exists (select 1 from public.keu_aset_akui where aset_id = p_aset) then raise exception 'Aset ini sudah tercatat di neraca.'; end if;
  if coalesce(s.nilai_perolehan,0) <= 0 then raise exception 'Nilai perolehan aset belum diisi di Sarpras.'; end if;
  select golongan into v_gol from public.aset_klasifikasi where id = s.klasifikasi_id;
  v_akun := public.keu_akun_golongan(coalesce(v_gol,'02'));
  jid := public._keu_post(jsonb_build_object('kode','JU','tgl',p_tgl::text,'school_id',s.school_id,'grup','PEND','sumber','PEND',
      'uraian',format('Pengakuan aset %s (%s)', s.nama, case p_sumber when 'hibah' then 'hibah/donasi barang' else 'koreksi saldo awal' end),
      'ref_tabel','aset_akui','ref_id',p_aset::text),
    jsonb_build_array(jsonb_build_object('akun',v_akun,'debit',round(s.nilai_perolehan)),
                      jsonb_build_object('akun',case when p_sumber = 'hibah' then '4-1500' else '3-1000' end,'kredit',round(s.nilai_perolehan))));
  perform public._keu_aset_daftar(p_aset, round(s.nilai_perolehan), v_akun, p_tgl, case when p_sumber='hibah' then 'hibah' else 'manual' end, jid, null);
  return jid;
end $$;

-- penghapusan aset disahkan -> jurnal pelepasan. Sesuai SOP Penghapusan,
-- hasil penjualan DISETOR KE REKENING YAYASAN: buku unit mencatat piutang
-- antarunit (1-1900), buku Yayasan mencatat kas masuk & utang antarunit.
create or replace function public._keu_int_penghapusan(p_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare h public.aset_penghapusan; r record; baris jsonb := '[]'::jsonb; v_nilai bigint := 0; v_akum bigint := 0; v_hasil bigint := 0; d bigint;
        kas uuid; w public.keu_kas; jid uuid; v_tgl date := current_date; v_ket text;
begin
  select * into h from public.aset_penghapusan where id = p_id;
  if h.id is null or h.status <> 'disahkan' then return jsonb_build_object('status','lewati','pesan','Belum disahkan'); end if;
  for r in select k.akun, sum(k.nilai) nilai, sum(public.keu_aset_akum(k.aset_id, v_tgl)) akum
             from public.keu_aset_akui k join public.aset_penghapusan_item i on i.aset_id = k.aset_id
            where i.penghapusan_id = h.id and k.dihapus_at is null group by k.akun loop
    baris := baris || jsonb_build_object('akun', r.akun, 'kredit', r.nilai);
    v_nilai := v_nilai + r.nilai; v_akum := v_akum + r.akum;
  end loop;
  if coalesce(h.cara,'') ilike 'penjualan%' then
    select coalesce(round(sum(nilai)),0) into v_hasil from public.aset_penghapusan_item where penghapusan_id = h.id;
  end if;
  if v_nilai = 0 and v_hasil = 0 then return jsonb_build_object('status','lewati','pesan','Tidak ada aset tercatat di neraca & tanpa hasil penjualan'); end if;
  v_ket := 'Penghapusan aset' || coalesce(' — '||nullif(h.judul,''),'') || coalesce(' (SK '||nullif(h.nomor_sk,'')||')','');
  if v_hasil > 0 then
    kas := public.keu_rekening_utama(null, 'PEND');
    if kas is null then raise exception 'Yayasan belum memiliki rekening Dana Pendidikan untuk menampung hasil penjualan aset (Buku Kas → unit Yayasan).'; end if;
    select * into w from public.keu_kas where id = kas;
  end if;
  if v_akum > 0 then baris := baris || jsonb_build_object('akun','1-2900','debit',v_akum); end if;
  if v_hasil > 0 then baris := baris || jsonb_build_object('akun','1-1900','debit',v_hasil); end if;
  d := v_nilai - v_akum - v_hasil;
  if d > 0 then baris := baris || jsonb_build_object('akun','5-9000','debit',d);
  elsif d < 0 then baris := baris || jsonb_build_object('akun','4-1900','kredit',-d); end if;
  jid := public._keu_post_ref(jsonb_build_object('kode','JU','tgl',v_tgl::text,'school_id',h.school_id,'grup','PEND','sumber','PEND',
           'uraian',v_ket,'ref_tabel','aset_penghapusan','ref_id',h.id::text), baris);
  if v_hasil > 0 then
    perform public._keu_post_ref(jsonb_build_object('kode','BM','tgl',v_tgl::text,'school_id',null,'grup','PEND','sumber','PEND',
           'uraian','Hasil penjualan aset unit — '||v_ket,'pihak',(select jenjang||' '||nama from public.schools where id=h.school_id),
           'ref_tabel','aset_penghapusan_yys','ref_id',h.id::text),
      jsonb_build_array(jsonb_build_object('akun',w.akun,'debit',v_hasil,'kas_id',kas),
                        jsonb_build_object('akun','1-1900','kredit',v_hasil)));
  end if;
  update public.keu_aset_akui set dihapus_at = v_tgl, jurnal_hapus_id = jid
   where aset_id in (select aset_id from public.aset_penghapusan_item where penghapusan_id = h.id) and dihapus_at is null;
  return jsonb_build_object('status','ok','jurnal_id',jid);
end $$;

-- =====================================================================
-- E. PAJAK & POTONGAN
-- =====================================================================
create or replace function public.keu_pajak_terutang(p_school uuid default null, p_semua boolean default false)
returns table (baris_id uuid, jurnal_id uuid, school_id uuid, grup text, tgl date, no text, uraian text, jenis text, dpp bigint, nilai bigint)
language sql stable security definer set search_path = public as $$
  select b.id, j.id, j.school_id, j.grup, j.tgl, j.no, j.uraian, b.pajak, b.dpp, b.kredit
    from public.keu_jurnal_baris b join public.keu_jurnal j on j.id = b.jurnal_id
   where b.akun = '2-1200' and b.kredit > 0 and b.pajak is not null and public.keu_jurnal_aktif(j.id)
     and (p_semua or j.school_id is not distinct from p_school)
     and public.keu_akses_unit(j.school_id)
     and not exists (select 1 from public.keu_jurnal s where s.kode = 'SP' and public.keu_jurnal_aktif(s.id)
                     and s.setor ? b.id::text)
   order by j.tgl;
$$;

create or replace function public.keu_setor_pajak(p_kas_id uuid, p_tgl date, p_ntpn text, p_baris uuid[])
returns uuid language plpgsql security definer set search_path = public as $$
declare w public.keu_kas; v_total bigint; v_max date; v_cnt int; v_jenis text;
begin
  select * into w from public.keu_kas where id = p_kas_id;
  if w.id is null then raise exception 'Pilih rekening pembayar.'; end if;
  if not public.keu_kelola_unit(w.school_id) then raise exception 'Tidak berwenang atas rekening ini.'; end if;
  if coalesce(p_ntpn,'') !~* '^[A-Z0-9]{16}$' then raise exception 'NTPN terdiri dari 16 huruf/angka.'; end if;
  if coalesce(array_length(p_baris,1),0) = 0 then raise exception 'Pilih pajak yang akan disetor.'; end if;
  select count(*), coalesce(sum(t.nilai),0), max(t.tgl), string_agg(distinct t.jenis, ', ')
    into v_cnt, v_total, v_max, v_jenis
    from public.keu_pajak_terutang(w.school_id, false) t
   where t.baris_id = any(p_baris) and t.grup = w.grup;
  if v_cnt <> array_length(p_baris,1) then raise exception 'Sebagian pajak terpilih sudah disetor / beda unit atau sumber dana dengan rekening.'; end if;
  if p_tgl < v_max then raise exception 'Tanggal setor mendahului tanggal pemotongan.'; end if;
  return public._keu_post(jsonb_build_object('kode','SP','tgl',p_tgl::text,'school_id',w.school_id,'grup',w.grup,'sumber',w.grup,
      'uraian','Setor pajak ' || v_jenis,'pihak','Kas Negara','ntpn',upper(p_ntpn),'setor',to_jsonb(p_baris)),
    jsonb_build_array(jsonb_build_object('akun','2-1200','debit',v_total),
                      jsonb_build_object('akun',w.akun,'kredit',v_total,'kas_id',w.id)));
end $$;

-- Bayar & LPJ pengajuan: potongan non-pajak (POTLAIN) -> 2-1400; aset diakui.
create or replace function public._keu_akun_potongan(p_jenis text) returns text language sql immutable as $$
  select case when p_jenis = 'POTLAIN' then '2-1400' else '2-1200' end $$;

create or replace function public.keu_ajuan_bayar(p_id uuid, p_kas_id uuid, p_tgl date)
returns public.keu_ajuan language plpgsql security definer set search_path = public as $$
declare a public.keu_ajuan; w public.keu_kas; pj bigint; baris jsonb; p jsonb; jid uuid; perlu text[]; b text;
begin
  select * into a from public.keu_ajuan where id = p_id for update;
  if a.id is null then raise exception 'Pengajuan tidak ditemukan.'; end if;
  if not (public.has_perm('keu_pengajuan','ubah') and public.keu_kelola_unit(a.school_id)) then raise exception 'Tidak berwenang membayar.'; end if;
  if a.status <> 'disetujui' then raise exception 'Pengajuan belum siap dibayar.'; end if;
  if a.item_id is null then raise exception 'Pengajuan belum terpetakan ke rincian anggaran.'; end if;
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
  if a.grup = 'BOS' and a.metode <> 'Honor' then
    perlu := case when a.nominal > 1000000 then array['sepakat','terima'] else array['terima'] end;
    foreach b in array perlu loop
      if coalesce(a.bukti->>b,'false') <> 'true' then raise exception 'Bukti belum lengkap untuk dana BOS (minimal: pemeriksaan/penerimaan barang & kesepakatan).'; end if;
    end loop;
  end if;
  baris := jsonb_build_array(jsonb_build_object('akun',a.akun,'debit',a.nominal,'item_id',a.item_id));
  for p in select * from jsonb_array_elements(coalesce(a.pajak,'[]'::jsonb)) loop
    baris := baris || jsonb_build_object('akun',public._keu_akun_potongan(p->>'jenis'),'kredit',(p->>'nilai')::bigint,
               'pajak',case when p->>'jenis' = 'POTLAIN' then null else p->>'jenis' end,'dpp',(p->>'dpp')::bigint);
  end loop;
  baris := baris || jsonb_build_object('akun',w.akun,'kredit',a.nominal - pj,'kas_id',w.id);
  jid := public._keu_post(
    jsonb_build_object('kode','BK','tgl',p_tgl,'school_id',a.school_id,'grup',a.grup,'sumber',a.sumber,'uraian',a.uraian,'pihak',a.penerima,'ajuan_id',a.id::text), baris);
  if a.aset_id is not null and a.akun ~ '^1-2' then
    perform public._keu_aset_daftar(a.aset_id, a.nominal, a.akun, p_tgl, 'beli', jid, a.id);
  end if;
  update public.keu_ajuan set status='selesai', tgl_bayar=p_tgl, kas_id=w.id, jurnal_id=jid,
    bukti = a.bukti || jsonb_build_object('bayar',true), log=public._keu_ajuan_log(a,'Membayar',null) where id=p_id returning * into a;
  return a;
end $$;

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
  if pj > p_realisasi then raise exception 'Potongan melebihi realisasi.'; end if;
  baris := jsonb_build_array(
    jsonb_build_object('akun',a.akun,'debit',p_realisasi,'item_id',a.item_id),
    jsonb_build_object('akun',w.akun,'debit',a.nominal - p_realisasi + pj,'kas_id',w.id));
  for p in select * from jsonb_array_elements(coalesce(p_pajak,'[]'::jsonb)) loop
    baris := baris || jsonb_build_object('akun',public._keu_akun_potongan(p->>'jenis'),'kredit',(p->>'nilai')::bigint,
               'pajak',case when p->>'jenis' = 'POTLAIN' then null else p->>'jenis' end,'dpp',(p->>'dpp')::bigint);
  end loop;
  baris := baris || jsonb_build_object('akun','1-1400','kredit',a.nominal);
  jid := public._keu_post(
    jsonb_build_object('kode','LP','tgl',p_tgl,'school_id',a.school_id,'grup',a.grup,'sumber',a.sumber,'uraian','LPJ: '||a.uraian,'pihak',a.penerima,'ajuan_id',a.id::text), baris);
  if a.aset_id is not null and a.akun ~ '^1-2' and p_realisasi > 0 then
    perform public._keu_aset_daftar(a.aset_id, p_realisasi, a.akun, p_tgl, 'beli', jid, a.id);
  end if;
  update public.keu_ajuan set status='selesai', realisasi=p_realisasi, pajak=coalesce(p_pajak,'[]'::jsonb),
    log=public._keu_ajuan_log(a,format('Mempertanggungjawabkan Rp%s',p_realisasi),null) where id=p_id returning * into a;
  return a;
end $$;

-- Koreksi manual: tolak jurnal otomatis & pajak yang sudah disetor; sinkronkan
-- status pengajuan & register aset.
create or replace function public.keu_balik(p_id uuid, p_tgl date, p_ket text)
returns uuid language plpgsql security definer set search_path = public as $$
declare j public.keu_jurnal; a public.keu_ajuan; jid uuid;
begin
  select * into j from public.keu_jurnal where id = p_id;
  if j.id is null then raise exception 'Jurnal tidak ditemukan.'; end if;
  if not public.keu_kelola_unit(j.school_id) then raise exception 'Tidak berwenang atas unit ini.'; end if;
  if coalesce(btrim(p_ket),'')='' then raise exception 'Tulis alasan koreksi.'; end if;
  if p_tgl < j.tgl then raise exception 'Tanggal koreksi mendahului jurnal asal.'; end if;
  if j.kode = 'KR' then raise exception 'Jurnal koreksi tidak dapat dikoreksi lagi.'; end if;
  if not public.keu_jurnal_aktif(p_id) then raise exception 'Jurnal ini sudah dikoreksi.'; end if;
  if j.ref_tabel is not null then
    raise exception 'Jurnal ini dibuat otomatis dari modul asal (%) — koreksi melalui modul asalnya agar tetap sinkron.', j.ref_tabel; end if;
  if exists (select 1 from public.keu_jurnal_baris b where b.jurnal_id = p_id and b.pajak is not null
             and exists (select 1 from public.keu_jurnal s where s.kode='SP' and public.keu_jurnal_aktif(s.id) and s.setor ? b.id::text)) then
    raise exception 'Pajak transaksi ini sudah disetor. Koreksi setoran pajaknya lebih dahulu.'; end if;
  if j.ajuan_id is not null then
    select * into a from public.keu_ajuan where id = j.ajuan_id;
    if j.kode = 'BK' and a.jenis = 'UM' and a.status = 'selesai' then raise exception 'Koreksi jurnal LPJ uang muka ini lebih dahulu.'; end if;
  end if;
  jid := public._keu_balik_internal(p_id, p_ket);
  if a.id is not null then
    update public.keu_ajuan set status = case when j.kode = 'LP' then 'dibayar' else 'dibatalkan' end,
           alasan_batal = case when j.kode = 'LP' then alasan_batal else 'Pembayaran dikoreksi: '||p_ket end,
           log = coalesce(log,'[]'::jsonb) || jsonb_build_object('aksi','Pembayaran dikoreksi','ket',p_ket,'oleh_id',auth.uid(),'waktu',now())
     where id = a.id;
  end if;
  delete from public.keu_aset_akui where jurnal_id = p_id;
  return jid;
end $$;

-- =====================================================================
-- DISPATCHER & PEMICU MODUL ASAL
-- =====================================================================
create or replace function public.keu_integrasi_jalankan(p_sumber text, p_ref uuid, p_aux uuid default null)
returns text language plpgsql security definer set search_path = public as $$
declare res jsonb; v_status text; v_pesan text; v_school uuid;
begin
  begin
    if p_sumber in ('spp_tagihan','spp_pembayaran','up_tagihan','up_pembayaran','aset_penghapusan') and not public.keu_aktif() then
      res := jsonb_build_object('status','lewati','pesan','Menunggu pembukaan buku keuangan (Dashboard Keuangan → Pembukaan)');
    else
      res := case p_sumber
        when 'spp_tagihan'      then public._keu_int_spp_tagihan(p_ref)
        when 'spp_pembayaran'   then public._keu_int_spp_bayar(p_ref, p_aux)
        when 'up_tagihan'       then public._keu_int_up_tagihan(p_ref)
        when 'up_pembayaran'    then public._keu_int_up_bayar(p_ref)
        when 'aset_pemeliharaan' then public._keu_int_pemeliharaan(p_ref)
        when 'payroll'          then public._keu_int_payroll(p_ref)
        when 'aset_penghapusan' then public._keu_int_penghapusan(p_ref)
        else jsonb_build_object('status','lewati','pesan','Sumber tidak dikenal') end;
    end if;
    v_status := coalesce(res->>'status','ok'); v_pesan := res->>'pesan';
  exception when others then
    v_status := 'gagal'; v_pesan := sqlerrm; res := '{}'::jsonb;
  end;
  begin
    v_school := case p_sumber
      when 'spp_tagihan' then (select s.school_id from public.spp_tagihan t join public.siswa s on s.id=t.siswa_id where t.id=p_ref)
      when 'spp_pembayaran' then (select s.school_id from public.spp_pembayaran p join public.spp_tagihan t on t.id=p.tagihan_id join public.siswa s on s.id=t.siswa_id where p.id=p_ref)
      when 'up_tagihan' then (select s.school_id from public.up_tagihan t join public.siswa s on s.id=t.siswa_id where t.id=p_ref)
      when 'up_pembayaran' then (select s.school_id from public.up_pembayaran p join public.up_tagihan t on t.id=p.tagihan_id join public.siswa s on s.id=t.siswa_id where p.id=p_ref)
      when 'aset_pemeliharaan' then (select a.school_id from public.aset_pemeliharaan_log l join public.aset a on a.id=l.aset_id where l.id=p_ref)
      when 'aset_penghapusan' then (select school_id from public.aset_penghapusan where id=p_ref)
      else null end;
    insert into public.keu_integrasi (sumber, ref_id, school_id, status, pesan, jurnal_id, ajuan_id)
    values (p_sumber, p_ref, v_school, v_status, v_pesan, nullif(res->>'jurnal_id','')::uuid, nullif(res->>'ajuan_id','')::uuid)
    on conflict (sumber, ref_id) do update set status = excluded.status, pesan = excluded.pesan, school_id = coalesce(excluded.school_id, keu_integrasi.school_id),
      jurnal_id = coalesce(excluded.jurnal_id, keu_integrasi.jurnal_id), ajuan_id = coalesce(excluded.ajuan_id, keu_integrasi.ajuan_id),
      percobaan = keu_integrasi.percobaan + 1, updated_at = now();
  exception when others then null;
  end;
  return v_status;
end $$;

-- proses ulang satu entri antrean (tombol di Dashboard)
create or replace function public.keu_integrasi_ulang(p_id uuid)
returns text language plpgsql security definer set search_path = public as $$
declare q public.keu_integrasi;
begin
  if not (public.is_yayasan_admin() or public.is_bendahara()) then raise exception 'Hanya Yayasan/Bendahara.'; end if;
  select * into q from public.keu_integrasi where id = p_id;
  if q.id is null then raise exception 'Entri tidak ditemukan.'; end if;
  return public.keu_integrasi_jalankan(q.sumber, q.ref_id);
end $$;

create or replace function public.trg_keu_spp_tagihan() returns trigger language plpgsql security definer set search_path = public as $$
begin perform public.keu_integrasi_jalankan('spp_tagihan', coalesce(new.id, old.id)); return coalesce(new, old); end $$;
create or replace function public.trg_keu_spp_bayar() returns trigger language plpgsql security definer set search_path = public as $$
begin perform public.keu_integrasi_jalankan('spp_pembayaran', coalesce(new.id, old.id), coalesce(new.tagihan_id, old.tagihan_id)); return coalesce(new, old); end $$;
create or replace function public.trg_keu_up_tagihan() returns trigger language plpgsql security definer set search_path = public as $$
begin perform public.keu_integrasi_jalankan('up_tagihan', coalesce(new.id, old.id)); return coalesce(new, old); end $$;
create or replace function public.trg_keu_up_bayar() returns trigger language plpgsql security definer set search_path = public as $$
begin perform public.keu_integrasi_jalankan('up_pembayaran', coalesce(new.id, old.id)); return coalesce(new, old); end $$;
create or replace function public.trg_keu_pemeliharaan() returns trigger language plpgsql security definer set search_path = public as $$
begin perform public.keu_integrasi_jalankan('aset_pemeliharaan', coalesce(new.id, old.id)); return coalesce(new, old); end $$;
create or replace function public.trg_keu_payroll() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'DELETE' or new.status is distinct from old.status then
    perform public.keu_integrasi_jalankan('payroll', coalesce(new.id, old.id));
  end if;
  return coalesce(new, old);
end $$;

drop trigger if exists trg_keu_spp_tagihan on public.spp_tagihan;
create trigger trg_keu_spp_tagihan after insert or update or delete on public.spp_tagihan for each row execute function public.trg_keu_spp_tagihan();
drop trigger if exists trg_keu_spp_bayar on public.spp_pembayaran;
create trigger trg_keu_spp_bayar after insert or update or delete on public.spp_pembayaran for each row execute function public.trg_keu_spp_bayar();
drop trigger if exists trg_keu_up_tagihan on public.up_tagihan;
create trigger trg_keu_up_tagihan after insert or update or delete on public.up_tagihan for each row execute function public.trg_keu_up_tagihan();
drop trigger if exists trg_up_pembayaran_ke_kas on public.up_pembayaran;        -- pemicu lama ke buku kas lama
drop trigger if exists trg_keu_up_bayar on public.up_pembayaran;
create trigger trg_keu_up_bayar after insert or update or delete on public.up_pembayaran for each row execute function public.trg_keu_up_bayar();
drop trigger if exists pemeliharaan_log_ke_kas_trg on public.aset_pemeliharaan_log; -- pemicu lama ke buku kas lama
drop trigger if exists trg_keu_pemeliharaan on public.aset_pemeliharaan_log;
create trigger trg_keu_pemeliharaan after insert or update or delete on public.aset_pemeliharaan_log for each row execute function public.trg_keu_pemeliharaan();
drop trigger if exists trg_keu_payroll on public.payroll_runs;
create trigger trg_keu_payroll after update or delete on public.payroll_runs for each row execute function public.trg_keu_payroll();

-- Pengadaan DKA diterima: aset/persediaan tetap dibuat seperti sebelumnya,
-- pencatatan uang kini lewat PENGAJUAN OTOMATIS (atau jurnal hibah).
create or replace function public.dka_pengadaan_terima_ke_inventaris()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_item public.dka_usulan_item%rowtype; v_school_id uuid; v_aset_id uuid; v_bhp_id uuid;
  v_jumlah numeric; v_harga_unit numeric; v_total numeric; v_tahun int; v_gol text; v_tgl date; v_grup text;
  v_ajuan uuid; v_jid uuid;
begin
  if new.status = 'diterima' and (old.status is distinct from 'diterima')
     and new.aset_id is null and new.bhp_id is null then
    select * into v_item from public.dka_usulan_item where id = new.usulan_item_id;
    select school_id into v_school_id from public.dka_usulan where id = v_item.usulan_id;
    v_jumlah := coalesce(nullif(new.jumlah_realisasi, 0), nullif(v_item.jumlah_pengajuan, 0), 1);
    v_harga_unit := coalesce(nullif(new.harga_realisasi, 0), nullif(v_item.harga_satuan, 0), 0);
    v_total := v_jumlah * v_harga_unit;
    v_tgl := coalesce(new.ba_serah_terima_tanggal, current_date);
    v_tahun := extract(year from v_tgl)::int;
    v_grup := case when coalesce(v_item.sumber_anggaran,'') ilike '%bos%' then 'BOS' else 'PEND' end;

    if coalesce(v_item.is_habis_pakai, false) and to_regclass('public.barang_habis_pakai') is not null then
      v_bhp_id := null;
      if v_item.bhp_id is not null then
        select id into v_bhp_id from public.barang_habis_pakai where id = v_item.bhp_id and school_id = v_school_id;
      end if;
      if v_bhp_id is null then
        select id into v_bhp_id from public.barang_habis_pakai
          where school_id = v_school_id and lower(nama) = lower(v_item.nama_aset) order by created_at limit 1;
      end if;
      if v_bhp_id is null then
        insert into public.barang_habis_pakai (school_id, nama, satuan, stok, stok_min)
        values (v_school_id, v_item.nama_aset, coalesce(nullif(v_item.satuan, ''), 'pcs'), 0, 0)
        returning id into v_bhp_id;
      end if;
      insert into public.bhp_transaksi (bhp_id, tanggal, jenis, jumlah, sumber_tujuan, keterangan)
      values (v_bhp_id, v_tgl, 'masuk', v_jumlah, new.penyedia,
        'Pengadaan DKA' || case when coalesce(new.nomor_spk, '') <> '' then ' — SPK ' || new.nomor_spk else '' end);
      new.bhp_id := v_bhp_id;
      if v_total > 0 and coalesce(new.metode_realisasi,'') not ilike 'hibah%' then
        begin
          v_ajuan := public._keu_ajuan_otomatis('dka_pengadaan', new.id, v_school_id, v_tgl, round(v_total),
            'Pengadaan (persediaan): ' || v_item.nama_aset || ' (' || v_jumlah || ' ' || coalesce(v_item.satuan, 'pcs') || ')'
              || case when coalesce(new.nomor_spk, '') <> '' then ' — SPK ' || new.nomor_spk else '' end,
            coalesce(new.penyedia, '—'), v_grup, array['5-2600','5-2100','5-2500'], 'e', '08',
            case when coalesce(new.metode_realisasi,'') ilike '%siplah%' then 'SIPLah' else 'Penyedia' end,
            '[]'::jsonb, null, v_item.id, 'Pengadaan DKA (persediaan)');
          insert into public.keu_integrasi (sumber, ref_id, school_id, status, pesan, ajuan_id)
          values ('dka_pengadaan', new.id, v_school_id, 'ok', 'Pengajuan otomatis dibuat', v_ajuan)
          on conflict (sumber, ref_id) do update set status='ok', ajuan_id=excluded.ajuan_id, updated_at=now();
        exception when others then
          insert into public.keu_integrasi (sumber, ref_id, school_id, status, pesan) values ('dka_pengadaan', new.id, v_school_id, 'gagal', sqlerrm)
          on conflict (sumber, ref_id) do update set status='gagal', pesan=excluded.pesan, percobaan=keu_integrasi.percobaan+1, updated_at=now();
        end;
      end if;
    else
      insert into public.aset (
        school_id, ruangan_id, nama, merk_tipe, tahun_perolehan, tanggal_perolehan,
        jumlah, satuan, nilai_perolehan, sumber_dana, kondisi, status, keterangan, klasifikasi_id
      ) values (
        v_school_id, null, v_item.nama_aset, v_item.spesifikasi, v_tahun, v_tgl,
        v_jumlah, v_item.satuan, v_total, v_item.sumber_anggaran, 'baik', 'aktif',
        'Hasil pengadaan DKA' || case when coalesce(new.nomor_spk, '') <> '' then ' — SPK ' || new.nomor_spk else '' end
          || ' (disimpan, menunggu penyaluran)', v_item.klasifikasi_id
      ) returning id into v_aset_id;
      new.aset_id := v_aset_id;
      insert into public.aset_penyaluran (aset_id, ruangan_tujuan_id, tujuan_lokasi, penerima, jumlah, tanggal_permintaan, nomor_spa, status, keterangan)
      values (v_aset_id, v_item.ruangan_id, case when v_item.ruangan_id is null then v_item.lokasi else null end,
        v_item.penanggung_jawab, v_jumlah, v_tgl, public.next_doc_number(v_school_id, 'SPA', v_tahun), 'diminta',
        'Otomatis dari pengadaan DKA (BAST' || case when coalesce(new.nomor_ba_serah_terima, '') <> '' then ' ' || new.nomor_ba_serah_terima else '' end || ').');
      if v_total > 0 then
        select golongan into v_gol from public.aset_klasifikasi where id = v_item.klasifikasi_id;
        begin
          if coalesce(new.metode_realisasi,'') ilike 'hibah%' then
            -- hibah barang: diakui langsung sebagai aset & pendapatan donasi (bila buku sudah dibuka)
            if public.keu_aktif() then
              v_jid := public._keu_post(jsonb_build_object('kode','JU','tgl',v_tgl::text,'school_id',v_school_id,'grup','PEND','sumber','PEND',
                  'uraian','Hibah barang: '||v_item.nama_aset,'ref_tabel','dka_hibah','ref_id',new.id::text),
                jsonb_build_array(jsonb_build_object('akun',public.keu_akun_golongan(coalesce(v_gol,'02')),'debit',round(v_total)),
                                  jsonb_build_object('akun','4-1500','kredit',round(v_total))));
              perform public._keu_aset_daftar(v_aset_id, round(v_total), public.keu_akun_golongan(coalesce(v_gol,'02')), v_tgl, 'hibah', v_jid, null);
            end if;
          else
            v_ajuan := public._keu_ajuan_otomatis('dka_pengadaan', new.id, v_school_id, v_tgl, round(v_total),
              'Pengadaan: ' || v_item.nama_aset || ' (' || v_jumlah || ' ' || coalesce(v_item.satuan, 'unit') || ')'
                || case when coalesce(new.nomor_spk, '') <> '' then ' — SPK ' || new.nomor_spk else '' end,
              coalesce(new.penyedia, '—'), v_grup, array[public.keu_akun_golongan(coalesce(v_gol,'02'))],
              case when v_gol = '05' then 'b' else 'i' end, '10',
              case when coalesce(new.metode_realisasi,'') ilike '%siplah%' then 'SIPLah' else 'Penyedia' end,
              '[]'::jsonb, v_aset_id, v_item.id, 'Pengadaan DKA (aset tetap)');
          end if;
          insert into public.keu_integrasi (sumber, ref_id, school_id, status, pesan, ajuan_id, jurnal_id)
          values ('dka_pengadaan', new.id, v_school_id, 'ok', case when v_ajuan is null then 'Hibah barang diakui' else 'Pengajuan otomatis dibuat' end, v_ajuan, v_jid)
          on conflict (sumber, ref_id) do update set status='ok', ajuan_id=excluded.ajuan_id, jurnal_id=excluded.jurnal_id, updated_at=now();
        exception when others then
          insert into public.keu_integrasi (sumber, ref_id, school_id, status, pesan) values ('dka_pengadaan', new.id, v_school_id, 'gagal', sqlerrm)
          on conflict (sumber, ref_id) do update set status='gagal', pesan=excluded.pesan, percobaan=keu_integrasi.percobaan+1, updated_at=now();
        end;
      end if;
    end if;
  end if;
  return new;
end;
$$;

-- Penghapusan aset: langkah Sarpras tetap; bagian uang -> jurnal pelepasan.
create or replace function public.aset_penghapusan_terapkan()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'disahkan' and old.status is distinct from 'disahkan' then
    update public.aset set status = 'dihapus'
    where id in (select aset_id from public.aset_penghapusan_item where penghapusan_id = new.id and aset_id is not null);
    if to_regclass('public.aset_penggunaan') is not null then
      update public.aset_penggunaan
        set status = 'dikembalikan', tanggal_kembali = coalesce(tanggal_kembali, current_date),
            keterangan = coalesce(nullif(keterangan, ''), '') || case when coalesce(keterangan, '') <> '' then ' — ' else '' end || 'Ditutup otomatis: aset dihapus'
      where status = 'aktif' and aset_id in (select aset_id from public.aset_penghapusan_item where penghapusan_id = new.id and aset_id is not null);
    end if;
    if to_regclass('public.aset_penyaluran') is not null then
      update public.aset_penyaluran
        set status = 'ditolak',
            keterangan = coalesce(nullif(keterangan, ''), '') || case when coalesce(keterangan, '') <> '' then ' — ' else '' end || 'Dibatalkan otomatis: aset dihapus'
      where status = 'diminta' and aset_id in (select aset_id from public.aset_penghapusan_item where penghapusan_id = new.id and aset_id is not null);
    end if;
    perform public.keu_integrasi_jalankan('aset_penghapusan', new.id);
  end if;
  return new;
end;
$$;
drop trigger if exists aset_penghapusan_terapkan_trg on public.aset_penghapusan;
create trigger aset_penghapusan_terapkan_trg after update on public.aset_penghapusan for each row execute function public.aset_penghapusan_terapkan();

-- =====================================================================
-- F. PEMBUKAAN BUKU (sekali; oleh Yayasan)
-- =====================================================================
create or replace function public.keu_pembukaan(p_tgl date)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  st public.keu_setelan; v_arsip regclass; r record; kas uuid; w public.keu_kas; jid uuid; lines jsonb; tot bigint; akum bigint;
  catatan jsonb := '[]'::jsonb; n_pindah int := 0; n_piutang int := 0; n_aset int := 0; n_sync int := 0; x record; v_ym text;
begin
  if not public.is_yayasan_admin() then raise exception 'Hanya Pengurus Yayasan yang melakukan pembukaan buku.'; end if;
  select * into st from public.keu_setelan where id = 1 for update;
  if st.dibuka_at is not null then raise exception 'Buku keuangan sudah dibuka pada %.', st.tanggal_mulai; end if;
  if p_tgl is null or p_tgl > current_date then raise exception 'Tanggal mulai tidak boleh kosong atau melewati hari ini.'; end if;
  update public.keu_setelan set tanggal_mulai = p_tgl where id = 1;

  -- 1) Saldo pindahan buku kas lama (arsip)
  v_arsip := coalesce(to_regclass('public.buku_kas_transaksi_arsip'), to_regclass('public.buku_kas_transaksi'));
  if v_arsip is not null then
    for r in execute format($q$
        select school_id, case when coalesce(sumber_dana,'') ilike '%%bos%%' then 'BOS' else 'PEND' end as grup,
               round(sum(case when jenis = 'masuk' then nominal else -nominal end)) as neto
          from %s where tanggal < $1 group by 1, 2 having round(sum(case when jenis = 'masuk' then nominal else -nominal end)) <> 0$q$, v_arsip)
      using p_tgl loop
      if r.neto < 0 then
        catatan := catatan || jsonb_build_object('jenis','peringatan','pesan',format('Saldo buku kas lama %s %s minus Rp%s — tidak dipindahkan, periksa catatan lama.', r.grup, coalesce((select nama from schools where id=r.school_id),'Yayasan'), -r.neto));
        continue;
      end if;
      kas := public.keu_rekening_utama(r.school_id, r.grup);
      if kas is null then
        insert into public.keu_kas (school_id, grup, jenis, akun, nama, utama)
        values (r.school_id, r.grup, 'Bank', '1-1200', format('Rekening %s %s (pindahan)', case r.grup when 'BOS' then 'BOS' else 'Pendidikan' end,
                coalesce((select jenjang||' '||nama from schools where id=r.school_id),'Yayasan')), true) returning id into kas;
        catatan := catatan || jsonb_build_object('jenis','info','pesan','Rekening dibuat otomatis: ' || (select nama from keu_kas where id=kas));
      end if;
      select * into w from public.keu_kas where id = kas;
      if exists (select 1 from public.keu_jurnal j join public.keu_jurnal_baris b on b.jurnal_id=j.id where j.kode='SA' and b.kas_id=kas and public.keu_jurnal_aktif(j.id)) then
        catatan := catatan || jsonb_build_object('jenis','peringatan','pesan',format('%s sudah memiliki saldo awal manual — saldo pindahan Rp%s tidak ditambahkan.', w.nama, r.neto));
        continue;
      end if;
      perform public._keu_post(jsonb_build_object('kode','SA','tgl',p_tgl::text,'school_id',r.school_id,'grup',r.grup,'sumber',r.grup,
          'uraian','Saldo pindahan buku kas lama','ref_tabel','pindahan','ref_id',public.keu_uuid('pindahan:'||coalesce(r.school_id::text,'-')||':'||r.grup)::text),
        jsonb_build_array(jsonb_build_object('akun',w.akun,'debit',r.neto,'kas_id',kas),
                          jsonb_build_object('akun',case when r.grup='PEND' then '3-1000' else '3-2000' end,'kredit',r.neto)));
      n_pindah := n_pindah + 1;
    end loop;
  end if;

  -- 2) Piutang awal & pembayaran di muka (SPP + Uang Pangkal)
  insert into public.keu_piutang_buka (tagihan_id, jenis, school_id, siswa_id, piutang, dimuka)
  select t.id, 'SPP', s.school_id, t.siswa_id,
         case when make_date(t.tahun,t.bulan,1) < p_tgl then greatest(round(t.nominal_tagihan) - coalesce(pb.bayar,0),0) else 0 end,
         case when make_date(t.tahun,t.bulan,1) >= p_tgl then coalesce(pb.bayar,0) else 0 end
    from public.spp_tagihan t join public.siswa s on s.id = t.siswa_id
    left join lateral (select round(sum(nominal_dibayar)) bayar from public.spp_pembayaran where tagihan_id = t.id and tanggal_bayar < p_tgl) pb on true
   where s.school_id is not null
  union all
  select t.id, 'UP', s.school_id, t.siswa_id,
         greatest(round(t.nominal_tagihan) - coalesce(pb.bayar,0),0), 0
    from public.up_tagihan t join public.siswa s on s.id = t.siswa_id
    left join lateral (select round(sum(nominal_dibayar)) bayar from public.up_pembayaran where tagihan_id = t.id and tanggal_bayar < p_tgl) pb on true
   where s.school_id is not null and t.created_at::date < p_tgl
  on conflict (tagihan_id) do nothing;
  delete from public.keu_piutang_buka where piutang = 0 and dimuka = 0;
  for r in select school_id, sum(piutang) piut, sum(dimuka) dim from public.keu_piutang_buka group by school_id loop
    lines := '[]'::jsonb;
    if r.piut > 0 then
      select lines || coalesce(jsonb_agg(jsonb_build_object('akun','1-1300','debit',piutang,'siswa_id',siswa_id,'tagihan_id',tagihan_id)),'[]'::jsonb) into lines
        from public.keu_piutang_buka where school_id = r.school_id and piutang > 0;
      lines := lines || jsonb_build_object('akun','3-1000','kredit',r.piut);
    end if;
    if r.dim > 0 then
      lines := lines || jsonb_build_object('akun','3-1000','debit',r.dim);
      select lines || coalesce(jsonb_agg(jsonb_build_object('akun','2-1300','kredit',dimuka,'tagihan_id',tagihan_id)),'[]'::jsonb) into lines
        from public.keu_piutang_buka where school_id = r.school_id and dimuka > 0;
    end if;
    perform public._keu_post(jsonb_build_object('kode','JU','tgl',p_tgl::text,'school_id',r.school_id,'grup','PEND','sumber','PEND',
        'uraian','Piutang siswa & pembayaran di muka per tanggal mulai','ref_tabel','pembukaan_piutang','ref_id',public.keu_uuid('piutang:'||r.school_id)::text), lines);
    n_piutang := n_piutang + 1;
  end loop;

  -- 3) Aset tetap Sarpras yang diperoleh sebelum tanggal mulai
  for r in select a.id, a.school_id, round(a.nilai_perolehan) nilai, coalesce(k.golongan,'02') gol
             from public.aset a left join public.aset_klasifikasi k on k.id = a.klasifikasi_id
            where a.status = 'aktif' and coalesce(a.nilai_perolehan,0) > 0
              and coalesce(a.tanggal_perolehan, make_date(coalesce(a.tahun_perolehan, extract(year from p_tgl)::int - 1), 7, 1)) < p_tgl
              and not exists (select 1 from public.keu_aset_akui ka where ka.aset_id = a.id) loop
    perform public._keu_aset_daftar(r.id, r.nilai, public.keu_akun_golongan(r.gol), p_tgl, 'pembukaan', null, null);
    n_aset := n_aset + 1;
  end loop;
  for r in select school_id from public.keu_aset_akui where sumber = 'pembukaan' and jurnal_id is null group by school_id loop
    select coalesce(jsonb_agg(jsonb_build_object('akun',akun,'debit',s)),'[]'::jsonb), coalesce(sum(s),0) into lines, tot
      from (select akun, sum(nilai) s from public.keu_aset_akui where school_id = r.school_id and sumber='pembukaan' and jurnal_id is null group by akun) q;
    select coalesce(sum(public.keu_aset_akum(aset_id, p_tgl - 1)),0) into akum from public.keu_aset_akui where school_id = r.school_id and sumber='pembukaan' and jurnal_id is null;
    lines := lines || jsonb_build_object('akun','3-1000','kredit',tot);
    if akum > 0 then lines := lines || jsonb_build_object('akun','3-1000','debit',akum) || jsonb_build_object('akun','1-2900','kredit',akum); end if;
    jid := public._keu_post(jsonb_build_object('kode','JU','tgl',p_tgl::text,'school_id',r.school_id,'grup','PEND','sumber','PEND',
        'uraian','Aset tetap & akumulasi penyusutan per tanggal mulai','ref_tabel','pembukaan_aset','ref_id',public.keu_uuid('aset:'||r.school_id)::text), lines);
    update public.keu_aset_akui set jurnal_id = jid where school_id = r.school_id and sumber='pembukaan' and jurnal_id is null;
  end loop;

  update public.keu_setelan set dibuka_at = now(), dibuka_oleh = auth.uid() where id = 1;

  -- 4) Kejar sinkron kejadian sejak tanggal mulai
  for x in select id from public.spp_tagihan where make_date(tahun,bulan,1) between p_tgl and current_date loop
    perform public.keu_integrasi_jalankan('spp_tagihan', x.id); n_sync := n_sync + 1; end loop;
  for x in select id, tagihan_id from public.spp_pembayaran where tanggal_bayar >= p_tgl order by tanggal_bayar loop
    perform public.keu_integrasi_jalankan('spp_pembayaran', x.id, x.tagihan_id); n_sync := n_sync + 1; end loop;
  for x in select id from public.up_tagihan where created_at::date >= p_tgl loop
    perform public.keu_integrasi_jalankan('up_tagihan', x.id); n_sync := n_sync + 1; end loop;
  for x in select id from public.up_pembayaran where tanggal_bayar >= p_tgl order by tanggal_bayar loop
    perform public.keu_integrasi_jalankan('up_pembayaran', x.id); n_sync := n_sync + 1; end loop;
  -- penyusutan s.d. bulan lalu (bila tanggal mulai sebelum bulan ini)
  v_ym := to_char(current_date - interval '1 month', 'YYYY-MM');
  if p_tgl <= public.keu_akhir_bulan(to_date(v_ym||'-01','YYYY-MM-DD')) then
    for x in select distinct school_id from public.keu_aset_akui loop perform public._keu_penyusutan_unit(x.school_id, v_ym); end loop;
  end if;

  update public.keu_setelan set ringkasan_buka = jsonb_build_object('tanggal_mulai',p_tgl,'saldo_pindahan',n_pindah,'piutang_unit',n_piutang,
      'aset',n_aset,'sinkron',n_sync,'catatan',catatan) where id = 1;
  return (select ringkasan_buka from public.keu_setelan where id = 1);
end $$;

-- =====================================================================
-- G. SINKRON HARIAN / MANUAL
-- =====================================================================
create or replace function public._keu_sinkron(p_penyusutan boolean)
returns jsonb language plpgsql security definer set search_path = public as $$
declare x record; n_tg int := 0; n_ulang int := 0; n_ps int := 0; v_ym text := to_char(current_date - interval '1 month','YYYY-MM');
begin
  if not public.keu_aktif() then return jsonb_build_object('status','lewati','pesan','Buku belum dibuka'); end if;
  -- tagihan SPP yang sudah jatuh bulan tetapi belum diakui
  for x in select t.id from public.spp_tagihan t
            where make_date(t.tahun,t.bulan,1) between public.keu_mulai() and current_date
              and not exists (select 1 from public.keu_jurnal j where j.ref_tabel='spp_tagihan' and j.ref_id=t.id and public.keu_jurnal_aktif(j.id))
              and (select coalesce(round(t.nominal_tagihan + t.potongan),0)) > 0 loop
    perform public.keu_integrasi_jalankan('spp_tagihan', x.id); n_tg := n_tg + 1;
  end loop;
  -- ulangi integrasi yang gagal (maks. 10 percobaan)
  for x in select sumber, ref_id from public.keu_integrasi where status = 'gagal' and percobaan < 10 and sumber <> 'dka_pengadaan' loop
    perform public.keu_integrasi_jalankan(x.sumber, x.ref_id); n_ulang := n_ulang + 1;
  end loop;
  if p_penyusutan then
    for x in select distinct school_id from public.keu_aset_akui loop perform public._keu_penyusutan_unit(x.school_id, v_ym); n_ps := n_ps + 1; end loop;
  end if;
  return jsonb_build_object('tagihan_diakui',n_tg,'diulang',n_ulang,'penyusutan_unit',n_ps);
end $$;
revoke all on function public._keu_sinkron(boolean) from public;

create or replace function public.keu_sinkron_harian() returns jsonb language sql security definer set search_path = public as $$
  select public._keu_sinkron(true) $$;
revoke all on function public.keu_sinkron_harian() from public;

-- dipanggil otomatis oleh aplikasi saat membuka modul keuangan (ringan)
create or replace function public.keu_sinkron_sekarang() returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not public.has_perm('keuangan','lihat') then raise exception 'Tidak berwenang.'; end if;
  return public._keu_sinkron(false);
end $$;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    begin perform cron.unschedule('keu-sinkron-harian'); exception when others then null; end;
    perform cron.schedule('keu-sinkron-harian', '20 17 * * *', 'select public.keu_sinkron_harian()');   -- 00:20 WIB
  end if;
end $$;

grant execute on function public.keu_mulai() to authenticated;
grant execute on function public.keu_aktif() to authenticated;
grant execute on function public.keu_rekening_utama(uuid,text) to authenticated;
grant execute on function public.keu_aset_akum(uuid,date) to authenticated;
grant execute on function public.keu_penyusutan_jalankan(text) to authenticated;
grant execute on function public.keu_aset_akui_manual(uuid,text,date) to authenticated;
grant execute on function public.keu_pajak_terutang(uuid,boolean) to authenticated;
grant execute on function public.keu_setor_pajak(uuid,date,text,uuid[]) to authenticated;
grant execute on function public.keu_integrasi_ulang(uuid) to authenticated;
grant execute on function public.keu_pembukaan(date) to authenticated;
grant execute on function public.keu_sinkron_sekarang() to authenticated;
grant execute on function public.keu_jurnal_aktif(uuid) to authenticated;
grant execute on function public.keu_balik(uuid,date,text) to authenticated;

notify pgrst, 'reload schema';
