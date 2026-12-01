-- 0128: Mata Pelajaran menyimpan alokasi PER KELAS (fase yang terpecah minggu).
--
-- Fase C/D/F dipecah per kelas (V/VI, VII–VIII/IX, XI/XII) karena beda minggu
-- efektif. Di modul Mata Pelajaran tetap SATU baris per fase, namun rincian
-- alokasi JP disimpan per kelas pada kolom jsonb `alokasi`:
--   [ { "kelas": "V", "minggu": 36, "intra": 108, "koku": 36 }, { "kelas": "VI", "minggu": 32, ... } ]
-- Kolom jp_intra/jp_koku/minggu tetap diisi dari entri pertama (kompatibilitas).

alter table public.mata_pelajaran
  add column if not exists alokasi jsonb;

create or replace function public.tarik_mapel_dari_struktur(
  p_school_id uuid, p_mapel jsonb default '[]'::jsonb
) returns table (dibuat int, diperbarui int)
language plpgsql security definer set search_path = public as $$
declare
  v_dibuat int := 0; v_perbarui int := 0;
  elem jsonb; v_base text; v_fase text; v_nama text; v_exist uuid;
  v_alok jsonb; a0 jsonb;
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
    v_alok := case when jsonb_typeof(elem->'alokasi') = 'array' then elem->'alokasi' else '[]'::jsonb end;
    a0 := case when jsonb_array_length(v_alok) > 0 then v_alok->0 else null end;

    select id into v_exist from public.mata_pelajaran
    where school_id = p_school_id and nama = v_nama;

    if v_exist is null then
      insert into public.mata_pelajaran (school_id, nama, fase, kelompok, alokasi, jp_intra, jp_koku, minggu)
      values (p_school_id, v_nama, v_fase, nullif(elem->>'kelompok', ''), v_alok,
              nullif(a0->>'intra', '')::int, nullif(a0->>'koku', '')::int, nullif(a0->>'minggu', '')::int);
      v_dibuat := v_dibuat + 1;
    else
      update public.mata_pelajaran
        set fase = v_fase, kelompok = nullif(elem->>'kelompok', ''), alokasi = v_alok,
            jp_intra = nullif(a0->>'intra', '')::int,
            jp_koku = nullif(a0->>'koku', '')::int,
            minggu = nullif(a0->>'minggu', '')::int
        where id = v_exist;
      v_perbarui := v_perbarui + 1;
    end if;
  end loop;

  dibuat := v_dibuat; diperbarui := v_perbarui; return next;
end $$;

notify pgrst, 'reload schema';
