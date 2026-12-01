-- 0127: Struktur Kurikulum (disahkan) → daftar Mata Pelajaran PER FASE + info.
--
-- Perubahan arah integrasi: struktur yang DITETAPKAN TIDAK lagi masuk ke
-- Kurikulum/KKTP, melainkan langsung menjadi daftar di modul Mata Pelajaran,
-- lengkap dengan fase, kelompok, dan alokasi JP. Draft KKTP otomatis dihentikan.

-- 1) Kolom info pada mata_pelajaran (idempoten).
alter table public.mata_pelajaran
  add column if not exists fase text,
  add column if not exists kelompok text,
  add column if not exists jp_intra int,   -- Alokasi Intrakurikuler / tahun
  add column if not exists jp_koku int,    -- Alokasi Kokurikuler (Projek P5) / tahun
  add column if not exists minggu int;     -- Minggu efektif/tahun (untuk JP/minggu)

-- 2) RPC: tarik mapel dari struktur disahkan (frontend mem-parsing struktur).
--    p_mapel = jsonb array: { nama, fase, kelompok, intra, koku, minggu }.
--    Nama tersimpan = "<nama> Fase <fase>" agar unik per fase. Idempoten:
--    baris yang sudah ada diperbarui infonya, bukan digandakan.
create or replace function public.tarik_mapel_dari_struktur(
  p_school_id uuid, p_mapel jsonb default '[]'::jsonb
) returns table (dibuat int, diperbarui int)
language plpgsql security definer set search_path = public as $$
declare
  v_dibuat int := 0; v_perbarui int := 0;
  elem jsonb; v_base text; v_fase text; v_nama text; v_exist uuid;
begin
  if not (public.is_yayasan_admin() or public.is_school_manager(p_school_id)) then
    raise exception 'Tidak berwenang menarik mapel unit ini.' using errcode = 'P0001';
  end if;
  if p_mapel is null or jsonb_typeof(p_mapel) <> 'array' then
    dibuat := 0; diperbarui := 0; return next; return;
  end if;

  for elem in select * from jsonb_array_elements(p_mapel)
  loop
    v_base := nullif(btrim(coalesce(elem->>'nama', '')), '');
    if v_base is null then continue; end if;
    v_fase := nullif(btrim(coalesce(elem->>'fase', '')), '');
    v_nama := case when v_fase is not null then v_base || ' Fase ' || v_fase else v_base end;

    select id into v_exist from public.mata_pelajaran
    where school_id = p_school_id and nama = v_nama;

    if v_exist is null then
      insert into public.mata_pelajaran (school_id, nama, fase, kelompok, jp_intra, jp_koku, minggu)
      values (p_school_id, v_nama, v_fase, nullif(elem->>'kelompok', ''),
              nullif(elem->>'intra', '')::int, nullif(elem->>'koku', '')::int, nullif(elem->>'minggu', '')::int);
      v_dibuat := v_dibuat + 1;
    else
      update public.mata_pelajaran
        set fase = v_fase, kelompok = nullif(elem->>'kelompok', ''),
            jp_intra = nullif(elem->>'intra', '')::int,
            jp_koku = nullif(elem->>'koku', '')::int,
            minggu = nullif(elem->>'minggu', '')::int
        where id = v_exist;
      v_perbarui := v_perbarui + 1;
    end if;
  end loop;

  dibuat := v_dibuat; diperbarui := v_perbarui; return next;
end $$;

-- 3) Hentikan integrasi KKTP lama (0125): struktur tak lagi masuk Kurikulum/KKTP.
drop function if exists public.terapkan_struktur_kosp(uuid, uuid, text, jsonb);

notify pgrst, 'reload schema';
