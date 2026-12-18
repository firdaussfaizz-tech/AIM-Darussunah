-- =====================================================================
-- PENGATURAN AKUN MANDIRI + PERSETUJUAN YAYASAN
--
-- Akun baru (selain Yayasan) yang belum memiliki peran diarahkan ke
-- halaman Pengaturan Akun: memilih UNIT SEKOLAH + PERAN (boleh lebih dari
-- satu) → permintaan "menunggu". Admin Yayasan menyetujui: peran dipasang
-- otomatis dan akun ditautkan ke data pegawai (yang cocok, atau DIBUAT
-- OTOMATIS bila belum ada). Perubahan peran berikutnya diajukan dari ikon
-- profil dengan alur yang sama (set peran baru menggantikan yang lama).
--
-- Idempoten. Jalankan setelah 0138.
-- =====================================================================

create table if not exists public.akun_permintaan (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  jenis text not null default 'awal' check (jenis in ('awal', 'ubah')),
  status text not null default 'menunggu' check (status in ('menunggu', 'disetujui', 'ditolak', 'dibatalkan')),
  nama text not null,
  school_id uuid references public.schools(id) on delete set null,   -- unit utama; NULL = Kantor Yayasan
  peran jsonb not null default '[]'::jsonb,                          -- [{role_id}]
  catatan text,
  employee_id uuid references public.employees(id) on delete set null,  -- diisi saat disetujui
  pegawai_dibuat boolean not null default false,
  alasan_tolak text,
  diputus_oleh uuid,
  diputus_at timestamptz,
  created_at timestamptz not null default now()
);
create unique index if not exists akun_permintaan_satu_menunggu on public.akun_permintaan (user_id) where status = 'menunggu';
create index if not exists akun_permintaan_status_idx on public.akun_permintaan (status, created_at);

alter table public.akun_permintaan enable row level security;
drop policy if exists akun_permintaan_select on public.akun_permintaan;
create policy akun_permintaan_select on public.akun_permintaan for select
  using (user_id = auth.uid() or public.is_yayasan_admin());
-- tulis hanya lewat RPC (security definer)

-- Status akun pengguna saat ini (dipakai aplikasi untuk mengarahkan ke
-- Pengaturan Akun / layar menunggu).
create or replace function public.akun_status_saya()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'punya_peran', exists (select 1 from public.user_roles where user_id = auth.uid()),
    'admin', public.is_yayasan_admin(),
    'permintaan', (select to_jsonb(p) from public.akun_permintaan p where p.user_id = auth.uid() order by created_at desc limit 1)
  );
$$;

-- Pilihan unit & peran untuk formulir (tanpa bergantung RLS tabel lain).
create or replace function public.akun_opsi()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'unit', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'nama', nama, 'jenjang', jenjang) order by jenjang, nama) from public.schools), '[]'::jsonb),
    'peran', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'nama', nama, 'tingkat_akses', tingkat_akses, 'keterangan', keterangan) order by nama)
                       from public.roles where aktif and not is_admin_yayasan), '[]'::jsonb)
  );
$$;

create or replace function public.akun_ajukan(p_nama text, p_school uuid, p_peran uuid[], p_catatan text default null)
returns public.akun_permintaan language plpgsql security definer set search_path = public as $$
declare r public.akun_permintaan; v_jenis text; v_rid uuid; v_role public.roles;
begin
  if auth.uid() is null then raise exception 'Silakan masuk terlebih dahulu.'; end if;
  if public.is_yayasan_admin() then raise exception 'Akun Admin Yayasan diatur langsung di menu Pengguna & Peran.'; end if;
  if coalesce(btrim(p_nama),'') = '' then raise exception 'Nama lengkap wajib diisi.'; end if;
  if coalesce(array_length(p_peran,1),0) = 0 then raise exception 'Pilih minimal satu peran.'; end if;
  if p_school is not null and not exists (select 1 from public.schools where id = p_school) then raise exception 'Unit tidak dikenal.'; end if;
  foreach v_rid in array p_peran loop
    select * into v_role from public.roles where id = v_rid;
    if v_role.id is null or not v_role.aktif then raise exception 'Peran tidak dikenal atau tidak aktif.'; end if;
    if v_role.is_admin_yayasan then raise exception 'Peran % tidak dapat diajukan sendiri.', v_role.nama; end if;
    if v_role.tingkat_akses = 'manajer_unit' and p_school is null then raise exception 'Peran % memerlukan unit sekolah.', v_role.nama; end if;
  end loop;
  v_jenis := case when exists (select 1 from public.user_roles where user_id = auth.uid()) then 'ubah' else 'awal' end;
  update public.akun_permintaan set status = 'dibatalkan', diputus_at = now(), alasan_tolak = 'Diganti permintaan baru'
   where user_id = auth.uid() and status = 'menunggu';
  update public.profiles set full_name = btrim(p_nama) where id = auth.uid();
  insert into public.akun_permintaan (user_id, jenis, nama, school_id, peran, catatan)
  values (auth.uid(), v_jenis, btrim(p_nama), p_school,
          (select jsonb_agg(jsonb_build_object('role_id', x)) from unnest(p_peran) x), nullif(btrim(coalesce(p_catatan,'')),''))
  returning * into r;
  return r;
end $$;

create or replace function public.akun_batalkan()
returns void language sql security definer set search_path = public as $$
  update public.akun_permintaan set status = 'dibatalkan', diputus_at = now()
   where user_id = auth.uid() and status = 'menunggu';
$$;

-- Saran pegawai yang cocok untuk sebuah permintaan (email sama, lalu nama mirip di unit).
create or replace function public.akun_saran_pegawai(p_id uuid)
returns table (id uuid, nama text, school_id uuid, user_id uuid, cocok text)
language plpgsql stable security definer set search_path = public as $$
declare q public.akun_permintaan; v_email text;
begin
  if not public.is_yayasan_admin() then raise exception 'Hanya Admin Yayasan.'; end if;
  select * into q from public.akun_permintaan where akun_permintaan.id = p_id;
  select email into v_email from auth.users where auth.users.id = q.user_id;
  return query
  select e.id, e.nama, e.school_id, e.user_id,
         case when lower(coalesce(e.email,'')) = lower(coalesce(v_email,'-')) then 'email'
              when lower(btrim(e.nama)) = lower(btrim(q.nama)) then 'nama'
              else 'mirip' end
    from public.employees e
   where e.status = 'aktif'
     and (lower(coalesce(e.email,'')) = lower(coalesce(v_email,'-'))
          or lower(btrim(e.nama)) = lower(btrim(q.nama))
          or (e.school_id is not distinct from q.school_id and lower(e.nama) like '%' || lower(split_part(btrim(q.nama),' ',1)) || '%'))
   order by (lower(coalesce(e.email,'')) = lower(coalesce(v_email,'-'))) desc, (lower(btrim(e.nama)) = lower(btrim(q.nama))) desc, e.nama
   limit 10;
end $$;

-- Persetujuan. p_employee_id = tautkan ke pegawai ini; NULL + p_buat_pegawai = buat
-- data pegawai baru; p_peran / p_school opsional untuk mengoreksi isian pengguna.
create or replace function public.akun_setujui(p_id uuid, p_employee_id uuid default null, p_buat_pegawai boolean default true,
                                               p_peran uuid[] default null, p_school uuid default null)
returns public.akun_permintaan language plpgsql security definer set search_path = public as $$
declare q public.akun_permintaan; v_emp uuid; v_rid uuid; v_role public.roles; v_school uuid; v_peran uuid[]; v_email text; v_pos uuid; v_baru boolean := false;
begin
  if not public.is_yayasan_admin() then raise exception 'Hanya Admin Yayasan yang menyetujui.'; end if;
  select * into q from public.akun_permintaan where id = p_id for update;
  if q.id is null or q.status <> 'menunggu' then raise exception 'Permintaan tidak ditemukan atau sudah diputuskan.'; end if;
  v_school := coalesce(p_school, q.school_id);
  v_peran := coalesce(p_peran, array(select (x->>'role_id')::uuid from jsonb_array_elements(q.peran) x));
  if coalesce(array_length(v_peran,1),0) = 0 then raise exception 'Tidak ada peran untuk dipasang.'; end if;
  select email into v_email from auth.users where id = q.user_id;

  -- 1) tautan pegawai
  select id into v_emp from public.employees where user_id = q.user_id limit 1;
  if p_employee_id is not null then
    if exists (select 1 from public.employees where id = p_employee_id and user_id is not null and user_id <> q.user_id) then
      raise exception 'Data pegawai itu sudah tertaut ke akun lain.'; end if;
    if v_emp is not null and v_emp <> p_employee_id then update public.employees set user_id = null where id = v_emp; end if;
    update public.employees set user_id = q.user_id, email = coalesce(nullif(email,''), v_email) where id = p_employee_id;
    v_emp := p_employee_id;
  elsif v_emp is null and p_buat_pegawai then
    select p.id into v_pos from public.positions p where p.role_id = any(v_peran) limit 1;
    insert into public.employees (user_id, nama, email, school_id, position_id, status, tanggal_masuk)
    values (q.user_id, q.nama, v_email, v_school, v_pos, 'aktif', current_date)
    returning id into v_emp;
    v_baru := true;
  end if;

  -- 2) peran: set baru menggantikan peran lama (kecuali peran super admin)
  delete from public.user_roles ur where ur.user_id = q.user_id
     and not exists (select 1 from public.roles r where r.id = ur.role_id and r.is_admin_yayasan)
     and coalesce(ur.role::text,'') <> 'admin_yayasan';
  foreach v_rid in array v_peran loop
    select * into v_role from public.roles where id = v_rid;
    if v_role.id is null then continue; end if;
    if v_role.is_admin_yayasan then raise exception 'Peran Super Admin tidak dipasang lewat permintaan.'; end if;
    if v_role.tingkat_akses = 'manajer_unit' and v_school is null then raise exception 'Peran % memerlukan unit sekolah.', v_role.nama; end if;
    insert into public.user_roles (user_id, role_id, school_id, employee_id)
    values (q.user_id, v_rid, case when v_role.tingkat_akses = 'manajer_unit' then v_school else null end, v_emp)
    on conflict do nothing;
  end loop;

  update public.akun_permintaan set status = 'disetujui', employee_id = v_emp, pegawai_dibuat = v_baru, school_id = v_school,
         peran = (select jsonb_agg(jsonb_build_object('role_id', x)) from unnest(v_peran) x),
         diputus_oleh = auth.uid(), diputus_at = now()
   where id = p_id returning * into q;
  return q;
end $$;

create or replace function public.akun_tolak(p_id uuid, p_alasan text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_yayasan_admin() then raise exception 'Hanya Admin Yayasan.'; end if;
  if coalesce(btrim(p_alasan),'') = '' then raise exception 'Tulis alasan penolakan.'; end if;
  update public.akun_permintaan set status = 'ditolak', alasan_tolak = btrim(p_alasan), diputus_oleh = auth.uid(), diputus_at = now()
   where id = p_id and status = 'menunggu';
  if not found then raise exception 'Permintaan tidak ditemukan atau sudah diputuskan.'; end if;
end $$;

grant select on public.akun_permintaan to authenticated;
grant execute on function public.akun_status_saya() to authenticated;
grant execute on function public.akun_opsi() to authenticated;
grant execute on function public.akun_ajukan(text, uuid, uuid[], text) to authenticated;
grant execute on function public.akun_batalkan() to authenticated;
grant execute on function public.akun_saran_pegawai(uuid) to authenticated;
grant execute on function public.akun_setujui(uuid, uuid, boolean, uuid[], uuid) to authenticated;
grant execute on function public.akun_tolak(uuid, text) to authenticated;

notify pgrst, 'reload schema';
