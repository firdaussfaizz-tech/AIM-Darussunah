-- 0124: Integrasi Kurikulum → Akademik.
--
-- Struktur mapel kurikulum (yang DITETAPKAN) kini bisa "diterapkan" menjadi
-- mata_pelajaran operasional + draft kurikulum_kkm (KKTP) per tingkat, sehingga
-- kurikulum resmi mengalir ke Penugasan/Jadwal/Jurnal/Nilai & Rapor.
--
-- Alur: isi Struktur Mapel per unit (manual / dari katalog Islam Plus/KOSP/
-- Muhammadiyah) → tandai 'ditetapkan' → tombol "Terapkan ke Mata Pelajaran &
-- KKTP" memanggil RPC terapkan_struktur_mapel().

create table if not exists public.kurikulum_struktur_mapel (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  nama_mapel text not null,
  kelompok text not null default 'umum' check (kelompok in ('umum', 'islam_plus', 'mulok', 'pilihan', 'bk')),
  tingkat text,                                   -- null = semua tingkat unit
  jp int check (jp is null or jp >= 0),           -- JP per minggu (informasi)
  semester text check (semester is null or semester in ('Ganjil', 'Genap', 'Keduanya')),
  cp_kd text,                                     -- CP/TP ringkas (jadi draft di kurikulum_kkm)
  sumber text not null default 'manual' check (sumber in ('manual', 'islam_plus', 'kosp', 'muhammadiyah')),
  ditetapkan boolean not null default false,
  urutan int,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists kurikulum_struktur_mapel_school_idx on public.kurikulum_struktur_mapel (school_id);
create unique index if not exists kurikulum_struktur_mapel_uniq
  on public.kurikulum_struktur_mapel (school_id, nama_mapel, coalesce(tingkat, ''));

alter table public.kurikulum_struktur_mapel enable row level security;
drop policy if exists ksm_select on public.kurikulum_struktur_mapel;
create policy ksm_select on public.kurikulum_struktur_mapel for select
  using (public.is_yayasan_admin() or public.has_school_access(school_id));
drop policy if exists ksm_write on public.kurikulum_struktur_mapel;
create policy ksm_write on public.kurikulum_struktur_mapel for all
  using (public.is_yayasan_admin() or public.is_school_manager(school_id))
  with check (public.is_yayasan_admin() or public.is_school_manager(school_id));

-- RPC: terapkan struktur DITETAPKAN → mata_pelajaran + draft kurikulum_kkm.
create or replace function public.terapkan_struktur_mapel(
  p_school_id uuid, p_tahun_ajaran_id uuid default null, p_semester text default null
) returns table (mapel_dibuat int, kkm_dibuat int)
language plpgsql security definer set search_path = public as $$
declare v_mapel int := 0; v_kkm int := 0; r record; v_mapel_id uuid;
begin
  if not (public.is_yayasan_admin() or public.is_school_manager(p_school_id)) then
    raise exception 'Tidak berwenang menerapkan struktur kurikulum unit ini.' using errcode = 'P0001';
  end if;
  for r in
    select * from public.kurikulum_struktur_mapel
    where school_id = p_school_id and ditetapkan order by urutan nulls last, nama_mapel
  loop
    -- 1) mata_pelajaran (unik per school+nama)
    insert into public.mata_pelajaran (school_id, nama) values (p_school_id, r.nama_mapel)
    on conflict (school_id, nama) do nothing;
    if found then v_mapel := v_mapel + 1; end if;
    select id into v_mapel_id from public.mata_pelajaran where school_id = p_school_id and nama = r.nama_mapel;
    -- 2) draft kurikulum_kkm per tingkat (hanya bila ada tingkat; dedup manual)
    if r.tingkat is not null and v_mapel_id is not null then
      if not exists (
        select 1 from public.kurikulum_kkm k
        where k.school_id = p_school_id and k.mata_pelajaran_id = v_mapel_id
          and k.tingkat is not distinct from r.tingkat
          and k.tahun_ajaran_id is not distinct from p_tahun_ajaran_id
          and k.semester is not distinct from coalesce(p_semester, nullif(r.semester, 'Keduanya'))
      ) then
        insert into public.kurikulum_kkm (school_id, mata_pelajaran_id, tingkat, tahun_ajaran_id, semester, kkm, cp_kd, keterangan)
        values (p_school_id, v_mapel_id, r.tingkat, p_tahun_ajaran_id,
                coalesce(p_semester, nullif(r.semester, 'Keduanya')), null, r.cp_kd,
                'Draft dari Struktur Kurikulum (' || r.sumber || ')');
        v_kkm := v_kkm + 1;
      end if;
    end if;
  end loop;
  mapel_dibuat := v_mapel; kkm_dibuat := v_kkm; return next;
end $$;

notify pgrst, 'reload schema';
