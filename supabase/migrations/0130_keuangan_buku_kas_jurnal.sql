-- =====================================================================
-- FASE 2 KEUANGAN — BUKU KAS & JURNAL BERPASANGAN (double entry)
--
-- Semua uang bergerak lewat JURNAL seimbang (debit = kredit). Penulisan
-- jurnal HANYA melalui RPC SECURITY DEFINER (_keu_post) yang menegakkan:
--   * tanggal tidak melebihi hari ini & bulan belum ditutup,
--   * minimal 2 baris, seimbang, tidak ada nilai negatif,
--   * rekening kas sesuai unit & sumber dana,
--   * saldo kas tidak boleh minus.
-- Bagan akun tetap di sisi aplikasi (src/lib/keuanganAnggaran.js).
--
-- Idempoten. Jalankan setelah 0129.
-- =====================================================================

-- ---- 1) Rekening kas (per unit & sumber dana) ---------------------------
create table if not exists public.keu_kas (
  id uuid primary key default gen_random_uuid(),
  school_id uuid references public.schools(id) on delete cascade, -- NULL = Yayasan
  grup text not null check (grup in ('BOS','PEND','TRK')),
  jenis text not null check (jenis in ('Bank','Tunai')),
  akun text not null,                 -- 1-1100 (tunai) / 1-1200 (bank)
  nama text not null,
  aktif boolean not null default true,
  created_at timestamptz not null default now()
);
create index if not exists keu_kas_unit_idx on public.keu_kas (school_id, grup);

-- ---- 2) Jurnal + baris --------------------------------------------------
create table if not exists public.keu_jurnal (
  id uuid primary key default gen_random_uuid(),
  no text not null,
  kode text not null,                 -- SA/BM/BK/PK/JU/KR/TG/SP/PS/LP
  tgl date not null,
  school_id uuid references public.schools(id) on delete restrict, -- NULL = Yayasan
  grup text not null check (grup in ('BOS','PEND','TRK')),
  sumber text,
  uraian text not null,
  pihak text,
  tahap text,
  ntpn text,
  balik_id uuid references public.keu_jurnal(id) on delete restrict, -- jurnal yang dikoreksi
  ajuan_id uuid,                      -- diisi pada fase pengajuan belanja
  tagihan_id uuid,                    -- diisi pada fase SPP
  setor jsonb,                        -- id pajak yang disetor (fase pajak)
  oleh uuid default auth.uid(),
  waktu timestamptz not null default now()
);
create index if not exists keu_jurnal_unit_idx on public.keu_jurnal (school_id, grup, tgl);
create index if not exists keu_jurnal_balik_idx on public.keu_jurnal (balik_id);

create table if not exists public.keu_jurnal_baris (
  id uuid primary key default gen_random_uuid(),
  jurnal_id uuid not null references public.keu_jurnal(id) on delete cascade,
  akun text not null,
  debit bigint not null default 0 check (debit >= 0),
  kredit bigint not null default 0 check (kredit >= 0),
  kas_id uuid references public.keu_kas(id) on delete restrict,
  item_id uuid references public.keu_anggaran_belanja(id) on delete set null, -- realisasi anggaran
  siswa_id uuid,
  pajak text,
  dpp bigint,
  urutan int not null default 0
);
create index if not exists keu_baris_jurnal_idx on public.keu_jurnal_baris (jurnal_id);
create index if not exists keu_baris_kas_idx on public.keu_jurnal_baris (kas_id);
create index if not exists keu_baris_item_idx on public.keu_jurnal_baris (item_id);

-- ---- 3) Tutup buku ------------------------------------------------------
create table if not exists public.keu_tutup (
  id text primary key,                -- '<unit>-<grup>-<YYYY-MM>'
  school_id uuid references public.schools(id) on delete cascade,
  grup text not null,
  ym text not null,                   -- 'YYYY-MM'
  rinci jsonb,                        -- saldo buku vs kas nyata per rekening
  ket text,
  dibuka boolean not null default false,
  alasan_buka text,
  oleh uuid default auth.uid(),
  waktu timestamptz not null default now()
);
create index if not exists keu_tutup_unit_idx on public.keu_tutup (school_id, grup, ym);

-- ---- 4) RLS (baca per unit; jurnal hanya ditulis lewat RPC) -------------
alter table public.keu_kas enable row level security;
alter table public.keu_jurnal enable row level security;
alter table public.keu_jurnal_baris enable row level security;
alter table public.keu_tutup enable row level security;

-- rekening kas: dikelola Yayasan/Bendahara/manajer unit
drop policy if exists keu_kas_select on public.keu_kas;
drop policy if exists keu_kas_insert on public.keu_kas;
drop policy if exists keu_kas_update on public.keu_kas;
drop policy if exists keu_kas_delete on public.keu_kas;
create policy keu_kas_select on public.keu_kas for select using (public.has_perm('keuangan','lihat') and public.keu_akses_unit(school_id));
create policy keu_kas_insert on public.keu_kas for insert with check (public.has_perm('keuangan','tambah') and public.keu_kelola_unit(school_id));
create policy keu_kas_update on public.keu_kas for update using (public.has_perm('keuangan','ubah') and public.keu_kelola_unit(school_id)) with check (public.has_perm('keuangan','ubah') and public.keu_kelola_unit(school_id));
create policy keu_kas_delete on public.keu_kas for delete using (public.has_perm('keuangan','hapus') and public.keu_kelola_unit(school_id));

-- jurnal & baris: hanya SELECT (penulisan via RPC SECURITY DEFINER)
drop policy if exists keu_jurnal_select on public.keu_jurnal;
create policy keu_jurnal_select on public.keu_jurnal for select using (public.has_perm('keuangan','lihat') and public.keu_akses_unit(school_id));
drop policy if exists keu_baris_select on public.keu_jurnal_baris;
create policy keu_baris_select on public.keu_jurnal_baris for select using (
  public.has_perm('keuangan','lihat') and exists (select 1 from public.keu_jurnal j where j.id = jurnal_id and public.keu_akses_unit(j.school_id)));

drop policy if exists keu_tutup_select on public.keu_tutup;
create policy keu_tutup_select on public.keu_tutup for select using (public.has_perm('keuangan','lihat') and public.keu_akses_unit(school_id));

-- ---- 5) Helper saldo & kunci -------------------------------------------
create or replace function public.keu_saldo_kas(p_kas_id uuid, p_sampai date default null)
returns bigint language sql stable set search_path = public as $$
  select coalesce(sum(b.debit - b.kredit), 0)
  from public.keu_jurnal_baris b join public.keu_jurnal j on j.id = b.jurnal_id
  where b.kas_id = p_kas_id and (p_sampai is null or j.tgl <= p_sampai);
$$;

create or replace function public.keu_terkunci(p_school_id uuid, p_grup text, p_tgl date)
returns boolean language sql stable set search_path = public as $$
  select exists (select 1 from public.keu_tutup t
    where t.grup = p_grup and t.ym = to_char(p_tgl,'YYYY-MM') and not t.dibuka
      and (t.school_id is not distinct from p_school_id));
$$;

create or replace function public.keu_nomor(p_kode text, p_school_id uuid, p_grup text, p_tgl date)
returns text language sql stable set search_path = public as $$
  select format('%s-%s/%s/%s/%s/%s', p_kode, p_grup, coalesce(substr(p_school_id::text,1,4),'YYS'),
    to_char(p_tgl,'YYYY'), to_char(p_tgl,'MM'),
    lpad((1 + coalesce((select count(*) from public.keu_jurnal j
      where j.kode = p_kode and j.grup = p_grup and j.school_id is not distinct from p_school_id
        and to_char(j.tgl,'YYYY-MM') = to_char(p_tgl,'YYYY-MM')),0))::text, 4, '0'));
$$;

-- ---- 6) Inti posting jurnal (dipakai semua RPC) ------------------------
-- p_j  : {kode,tgl,school_id,grup,sumber,uraian,pihak,tahap,ntpn,balik_id,ajuan_id,tagihan_id,setor}
-- p_baris: [{akun,debit,kredit,kas_id,item_id,siswa_id,pajak,dpp}]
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
    d := d + coalesce((r->>'debit')::bigint,0);
    k := k + coalesce((r->>'kredit')::bigint,0);
    if coalesce((r->>'debit')::bigint,0) < 0 or coalesce((r->>'kredit')::bigint,0) < 0 then raise exception 'Nilai jurnal tidak boleh negatif.'; end if;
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

  -- saldo kas tidak boleh minus (saat ini maupun per tanggal transaksi)
  for kid in select jsonb_object_keys(kas_net) loop
    netv := (kas_net->>kid)::bigint;
    if netv < 0 and least(public.keu_saldo_kas(kid::uuid), public.keu_saldo_kas(kid::uuid, v_tgl)) + netv < 0 then
      raise exception 'Saldo rekening tidak cukup pada %.', to_char(v_tgl,'DD-MM-YYYY'); end if;
  end loop;

  insert into public.keu_jurnal (no, kode, tgl, school_id, grup, sumber, uraian, pihak, tahap, ntpn, balik_id, ajuan_id, tagihan_id, setor)
  values (public.keu_nomor(v_kode, v_unit, v_grup, v_tgl), v_kode, v_tgl, v_unit, v_grup,
          nullif(p_j->>'sumber',''), p_j->>'uraian', nullif(p_j->>'pihak',''), nullif(p_j->>'tahap',''),
          nullif(p_j->>'ntpn',''), nullif(p_j->>'balik_id','')::uuid, nullif(p_j->>'ajuan_id','')::uuid,
          nullif(p_j->>'tagihan_id','')::uuid, p_j->'setor')
  returning id into jid;

  insert into public.keu_jurnal_baris (jurnal_id, akun, debit, kredit, kas_id, item_id, siswa_id, pajak, dpp, urutan)
  select jid, r->>'akun', coalesce((r->>'debit')::bigint,0), coalesce((r->>'kredit')::bigint,0),
         nullif(r->>'kas_id','')::uuid, nullif(r->>'item_id','')::uuid, nullif(r->>'siswa_id','')::uuid,
         nullif(r->>'pajak',''), nullif(r->>'dpp','')::bigint, (ord-1)::int
  from jsonb_array_elements(p_baris) with ordinality as t(r, ord)
  where coalesce((r->>'debit')::bigint,0) <> 0 or coalesce((r->>'kredit')::bigint,0) <> 0;

  return jid;
end $$;
revoke all on function public._keu_post(jsonb, jsonb) from public;

-- ---- 7) RPC transaksi kas ----------------------------------------------
-- Saldo awal rekening (sekali per rekening).
create or replace function public.keu_saldo_awal(p_kas_id uuid, p_tgl date, p_nominal bigint)
returns uuid language plpgsql security definer set search_path = public as $$
declare w public.keu_kas; neto text;
begin
  select * into w from public.keu_kas where id = p_kas_id;
  if w.id is null then raise exception 'Rekening tidak ditemukan.'; end if;
  if not public.keu_kelola_unit(w.school_id) then raise exception 'Tidak berwenang atas rekening unit ini.'; end if;
  if p_nominal <= 0 then raise exception 'Nominal harus lebih dari nol.'; end if;
  if exists (select 1 from public.keu_jurnal j join public.keu_jurnal_baris b on b.jurnal_id=j.id
             where j.kode='SA' and b.kas_id=p_kas_id and j.balik_id is null) then
    raise exception 'Saldo awal rekening ini sudah dicatat.'; end if;
  neto := case when w.grup = 'PEND' then '3-1000' else '3-2000' end; -- terikat vs tidak
  return public._keu_post(
    jsonb_build_object('kode','SA','tgl',p_tgl,'school_id',w.school_id,'grup',w.grup,'sumber',w.grup,'uraian','Saldo awal '||w.nama),
    jsonb_build_array(jsonb_build_object('akun',w.akun,'debit',p_nominal,'kas_id',w.id),
                      jsonb_build_object('akun',neto,'kredit',p_nominal)));
end $$;

-- Penerimaan kas (BM): debit rekening, kredit akun pendapatan.
create or replace function public.keu_terima(p_kas_id uuid, p_tgl date, p_sumber text, p_akun text, p_nominal bigint, p_uraian text, p_pihak text default null, p_tahap text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare w public.keu_kas;
begin
  select * into w from public.keu_kas where id = p_kas_id;
  if w.id is null then raise exception 'Rekening penerima tidak ditemukan.'; end if;
  if not public.keu_kelola_unit(w.school_id) then raise exception 'Tidak berwenang atas rekening unit ini.'; end if;
  if p_nominal <= 0 then raise exception 'Nominal harus lebih dari nol.'; end if;
  if p_akun !~ '^4-' then raise exception 'Akun penerimaan harus akun pendapatan (4-xxxx).'; end if;
  if w.grup = 'BOS' and w.jenis <> 'Bank' and p_akun <> '4-2900' then raise exception 'Dana BOS wajib diterima di rekening bank sekolah.'; end if;
  if w.grup = 'PEND' and p_akun ~ '^4-2' then raise exception 'Pendapatan terikat harus masuk rekening dana terikat.'; end if;
  if w.grup <> 'PEND' and p_akun ~ '^4-1' then raise exception 'Akun pendapatan tidak sesuai sumber dana terikat.'; end if;
  return public._keu_post(
    jsonb_build_object('kode','BM','tgl',p_tgl,'school_id',w.school_id,'grup',w.grup,'sumber',coalesce(p_sumber,w.grup),'uraian',p_uraian,'pihak',p_pihak,'tahap',p_tahap),
    jsonb_build_array(jsonb_build_object('akun',w.akun,'debit',p_nominal,'kas_id',w.id),
                      jsonb_build_object('akun',p_akun,'kredit',p_nominal)));
end $$;

-- Pemindahan antar-rekening (PK). Satu unit: satu jurnal. Antar-unit (bukan
-- BOS): dua jurnal via rekening koran antarunit 1-1900.
create or replace function public.keu_pindah(p_dari uuid, p_ke uuid, p_tgl date, p_nominal bigint, p_uraian text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare a public.keu_kas; b public.keu_kas; u text; j1 uuid;
begin
  select * into a from public.keu_kas where id = p_dari;
  select * into b from public.keu_kas where id = p_ke;
  if a.id is null or b.id is null or a.id = b.id then raise exception 'Pilih dua rekening berbeda.'; end if;
  if p_nominal <= 0 then raise exception 'Nominal harus lebih dari nol.'; end if;
  if not public.keu_kelola_unit(a.school_id) then raise exception 'Tidak berwenang atas rekening asal.'; end if;
  if a.grup <> b.grup then raise exception 'Dana antar-sumber tidak boleh dicampur (Pasal 66 untuk BOS).'; end if;
  u := coalesce(p_uraian, format('Pemindahan dari %s ke %s', a.nama, b.nama));
  if a.school_id is not distinct from b.school_id then
    return public._keu_post(jsonb_build_object('kode','PK','tgl',p_tgl,'school_id',a.school_id,'grup',a.grup,'sumber',a.grup,'uraian',u),
      jsonb_build_array(jsonb_build_object('akun',b.akun,'debit',p_nominal,'kas_id',b.id),
                        jsonb_build_object('akun',a.akun,'kredit',p_nominal,'kas_id',a.id)));
  end if;
  if a.grup = 'BOS' then raise exception 'Dana BOS satu sekolah tidak boleh dipindahkan ke unit lain.'; end if;
  if not public.keu_kelola_unit(b.school_id) then raise exception 'Tidak berwenang atas rekening tujuan.'; end if;
  j1 := public._keu_post(jsonb_build_object('kode','PK','tgl',p_tgl,'school_id',a.school_id,'grup',a.grup,'sumber',a.grup,'uraian',u),
    jsonb_build_array(jsonb_build_object('akun','1-1900','debit',p_nominal),
                      jsonb_build_object('akun',a.akun,'kredit',p_nominal,'kas_id',a.id)));
  perform public._keu_post(jsonb_build_object('kode','PK','tgl',p_tgl,'school_id',b.school_id,'grup',b.grup,'sumber',b.grup,'uraian',u),
    jsonb_build_array(jsonb_build_object('akun',b.akun,'debit',p_nominal,'kas_id',b.id),
                      jsonb_build_object('akun','1-1900','kredit',p_nominal)));
  return j1;
end $$;

-- Jurnal umum (JU) — baris bebas, tetapi belanja/aset lewat kas dilarang
-- (harus via pengajuan belanja), kecuali administrasi bank/pajak.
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
  end loop;
  if ada_kas and ada_belanja then raise exception 'Pengeluaran kas untuk belanja harus melalui menu Pengajuan belanja.'; end if;
  return public._keu_post(jsonb_build_object('kode','JU','tgl',p_tgl,'school_id',p_unit,'grup',p_grup,'sumber',p_grup,'uraian',p_uraian), p_baris);
end $$;

-- Koreksi: jurnal balik (KR) membalik debit/kredit jurnal asal.
create or replace function public.keu_balik(p_id uuid, p_tgl date, p_ket text)
returns uuid language plpgsql security definer set search_path = public as $$
declare j public.keu_jurnal; baris jsonb;
begin
  select * into j from public.keu_jurnal where id = p_id;
  if j.id is null then raise exception 'Jurnal tidak ditemukan.'; end if;
  if not public.keu_kelola_unit(j.school_id) then raise exception 'Tidak berwenang atas unit ini.'; end if;
  if coalesce(btrim(p_ket),'')='' then raise exception 'Tulis alasan koreksi.'; end if;
  if p_tgl < j.tgl then raise exception 'Tanggal koreksi mendahului jurnal asal.'; end if;
  if j.balik_id is not null then raise exception 'Jurnal koreksi tidak dapat dikoreksi lagi.'; end if;
  if exists (select 1 from public.keu_jurnal x where x.balik_id = p_id) then raise exception 'Jurnal ini sudah dikoreksi.'; end if;
  select jsonb_agg(jsonb_build_object('akun',akun,'debit',kredit,'kredit',debit,'kas_id',kas_id,'item_id',item_id,'siswa_id',siswa_id))
    into baris from public.keu_jurnal_baris where jurnal_id = p_id;
  return public._keu_post(jsonb_build_object('kode','KR','tgl',p_tgl,'school_id',j.school_id,'grup',j.grup,'sumber',j.sumber,
    'uraian',format('Koreksi %s: %s', j.no, p_ket),'balik_id',p_id::text), baris);
end $$;

-- ---- 8) Tutup buku ------------------------------------------------------
create or replace function public.keu_tutup_kas(p_unit uuid, p_grup text, p_ym text, p_rinci jsonb default null, p_ket text default null)
returns public.keu_tutup language plpgsql security definer set search_path = public as $$
declare id text; akhir date; t public.keu_tutup; prev text;
begin
  if not public.keu_kelola_unit(p_unit) then raise exception 'Tidak berwenang atas unit ini.'; end if;
  id := coalesce(substr(p_unit::text,1,8),'YYS') || '-' || p_grup || '-' || p_ym;
  akhir := (date_trunc('month', to_date(p_ym,'YYYY-MM')) + interval '1 month - 1 day')::date;
  if public.keu_terkunci(p_unit, p_grup, akhir) then raise exception 'Bulan ini sudah ditutup.'; end if;
  prev := to_char((to_date(p_ym,'YYYY-MM') - interval '1 month'),'YYYY-MM');
  if exists (select 1 from public.keu_jurnal j where j.school_id is not distinct from p_unit and j.grup=p_grup and to_char(j.tgl,'YYYY-MM') <= prev)
     and not public.keu_terkunci(p_unit, p_grup, to_date(prev||'-01','YYYY-MM-DD')) then
    raise exception 'Tutup dahulu bulan %.', prev; end if;
  insert into public.keu_tutup (id, school_id, grup, ym, rinci, ket)
    values (id, p_unit, p_grup, p_ym, p_rinci, nullif(p_ket,''))
    on conflict (id) do update set rinci=excluded.rinci, ket=excluded.ket, dibuka=false, alasan_buka=null, oleh=auth.uid(), waktu=now()
    returning * into t;
  return t;
end $$;

create or replace function public.keu_tutup_buka(p_id text, p_ket text)
returns public.keu_tutup language plpgsql security definer set search_path = public as $$
declare t public.keu_tutup;
begin
  select * into t from public.keu_tutup where id = p_id;
  if t.id is null then raise exception 'Penutupan tidak ditemukan.'; end if;
  if not public.is_yayasan_admin() then raise exception 'Hanya Pengurus Yayasan yang membuka kembali buku.'; end if;
  if coalesce(btrim(p_ket),'')='' then raise exception 'Tulis alasan membuka kembali buku.'; end if;
  if exists (select 1 from public.keu_tutup x where x.school_id is not distinct from t.school_id and x.grup=t.grup and x.ym > t.ym and not x.dibuka) then
    raise exception 'Buka dahulu bulan yang lebih akhir.'; end if;
  update public.keu_tutup set dibuka=true, alasan_buka=p_ket where id=p_id returning * into t;
  return t;
end $$;

grant execute on function public.keu_saldo_kas(uuid, date) to authenticated;
grant execute on function public.keu_terkunci(uuid, text, date) to authenticated;
grant execute on function public.keu_saldo_awal(uuid, date, bigint) to authenticated;
grant execute on function public.keu_terima(uuid, date, text, text, bigint, text, text, text) to authenticated;
grant execute on function public.keu_pindah(uuid, uuid, date, bigint, text) to authenticated;
grant execute on function public.keu_jurnal_umum(uuid, text, date, text, jsonb) to authenticated;
grant execute on function public.keu_balik(uuid, date, text) to authenticated;
grant execute on function public.keu_tutup_kas(uuid, text, text, jsonb, text) to authenticated;
grant execute on function public.keu_tutup_buka(text, text) to authenticated;

notify pgrst, 'reload schema';
