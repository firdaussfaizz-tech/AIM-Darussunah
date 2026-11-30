-- 0125: Integrasi Kurikulum Satuan Pendidikan (KOSP) → Akademik.
--
-- Menggantikan pendekatan 0124 (tabel terpisah `kurikulum_struktur_mapel` yang
-- diisi manual). Kini sumber tunggalnya adalah Struktur Kurikulum (bagian III.A)
-- pada modul Kurikulum Satuan Pendidikan yang sudah DITETAPKAN. Frontend
-- mem-parsing struktur tsb (format Permendikdasmen 13/2025) menjadi daftar nama
-- mata pelajaran, lalu memanggil terapkan_struktur_kosp() untuk membuat
-- mata_pelajaran operasional + draft kurikulum_kkm (KKTP) — mengalir ke
-- Penugasan/Jadwal/Jurnal/Nilai & Rapor.
--
-- Idempoten & aman: tak menggandakan mapel/KKTP yang sudah ada.

-- 1) Bersihkan artefak 0124 yang tak lagi dipakai.
drop function if exists public.terapkan_struktur_mapel(uuid, uuid, text);
drop table if exists public.kurikulum_struktur_mapel cascade;

-- 2) RPC baru: daftar mapel (dari KOSP ditetapkan, di-parse frontend) → mapel + draft KKTP.
--    p_mapel = jsonb array, tiap elemen minimal { "nama": "<nama mapel>" }.
create or replace function public.terapkan_struktur_kosp(
  p_school_id uuid,
  p_tahun_ajaran_id uuid default null,
  p_semester text default null,
  p_mapel jsonb default '[]'::jsonb
) returns table (mapel_dibuat int, kkm_dibuat int)
language plpgsql security definer set search_path = public as $$
declare
  v_mapel int := 0;
  v_kkm int := 0;
  v_nama text;
  v_mapel_id uuid;
  elem jsonb;
begin
  if not (public.is_yayasan_admin() or public.is_school_manager(p_school_id)) then
    raise exception 'Tidak berwenang menerapkan struktur kurikulum unit ini.' using errcode = 'P0001';
  end if;
  if p_mapel is null or jsonb_typeof(p_mapel) <> 'array' then
    mapel_dibuat := 0; kkm_dibuat := 0; return next; return;
  end if;

  for elem in select * from jsonb_array_elements(p_mapel)
  loop
    v_nama := nullif(btrim(coalesce(elem->>'nama', '')), '');
    if v_nama is null then continue; end if;

    -- 1) mata_pelajaran (unik per school+nama)
    insert into public.mata_pelajaran (school_id, nama)
    values (p_school_id, v_nama)
    on conflict (school_id, nama) do nothing;
    if found then v_mapel := v_mapel + 1; end if;

    select id into v_mapel_id from public.mata_pelajaran
    where school_id = p_school_id and nama = v_nama;

    -- 2) draft kurikulum_kkm (tingkat null = berlaku semua tingkat; dedup manual)
    if v_mapel_id is not null then
      if not exists (
        select 1 from public.kurikulum_kkm k
        where k.school_id = p_school_id
          and k.mata_pelajaran_id = v_mapel_id
          and k.tingkat is null
          and k.tahun_ajaran_id is not distinct from p_tahun_ajaran_id
          and k.semester is not distinct from p_semester
      ) then
        insert into public.kurikulum_kkm
          (school_id, mata_pelajaran_id, tingkat, tahun_ajaran_id, semester, kkm, cp_kd, keterangan)
        values
          (p_school_id, v_mapel_id, null, p_tahun_ajaran_id, p_semester, null, null,
           'Draft dari Struktur Kurikulum Satuan Pendidikan (KOSP, ditetapkan)');
        v_kkm := v_kkm + 1;
      end if;
    end if;
  end loop;

  mapel_dibuat := v_mapel; kkm_dibuat := v_kkm; return next;
end $$;

notify pgrst, 'reload schema';
