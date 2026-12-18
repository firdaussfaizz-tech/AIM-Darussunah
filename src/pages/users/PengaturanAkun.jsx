// Pengaturan Akun — pengguna memilih sendiri UNIT SEKOLAH + PERAN; Admin
// Yayasan menyetujui (peran dipasang & akun ditautkan ke data pegawai
// otomatis). Dipakai dua cara:
//  • mode "awal": halaman penuh untuk akun yang belum punya peran (login
//    pertama) — selama menunggu hanya tampil status;
//  • mode "profil": dari ikon profil (dalam aplikasi) untuk mengajukan
//    perubahan peran (alur persetujuan sama) & mengganti kata sandi.
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { LogOut, Clock, CheckCircle2, XCircle, UserCog, KeyRound } from 'lucide-react'
import { supabase } from '../../lib/supabaseClient'
import { useAuth } from '../../context/AuthContext'
import { SectionCard, Button, Badge, Input, Select, Textarea, FullPageSpinner } from '../../components/ui'
import { ROLE_LABELS, formatDate } from '../../lib/format'

export const TINGKAT_LABEL = {
  yayasan_penuh: 'Tingkat Yayasan', manajer_unit: 'Pimpinan / pengelola unit', bendahara: 'Keuangan', pegawai: 'Pegawai / pendidik',
}
const URUT_TINGKAT = ['pegawai', 'manajer_unit', 'bendahara', 'yayasan_penuh']
const errMsg = (e) => (e?.message || String(e || '')).replace(/^.*0001: /, '')

export default function PengaturanAkun({ mode = 'profil' }) {
  const { user, profile, roles, isAdminYayasan, refreshContext, signOut } = useAuth()
  const navigate = useNavigate()
  const [status, setStatus] = useState(null)
  const [opsi, setOpsi] = useState(null)
  const [edit, setEdit] = useState(false)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    const [{ data: s, error: e1 }, { data: o }] = await Promise.all([supabase.rpc('akun_status_saya'), supabase.rpc('akun_opsi')])
    if (e1) setError('Fitur pengaturan akun belum aktif (migrasi 0139 belum dijalankan). Hubungi Admin Yayasan.')
    setStatus(s || {}); setOpsi(o || { unit: [], peran: [] })
  }, [])
  useEffect(() => { load() }, [load])

  const periksa = async () => {
    await refreshContext()
    const { data } = await supabase.rpc('akun_status_saya')
    setStatus(data || {})
    if (mode === 'awal' && data?.punya_peran) navigate('/', { replace: true })
  }
  const keluar = async () => { await signOut(); navigate('/login') }

  if (status === null) return <FullPageSpinner />
  const p = status.permintaan
  const menunggu = p?.status === 'menunggu'
  const peranNama = (id) => (opsi?.peran || []).find((r) => r.id === id)?.nama || 'Peran'
  const unitNama = (id) => { if (!id) return 'Kantor Yayasan'; const u = (opsi?.unit || []).find((x) => x.id === id); return u ? `${u.jenjang} — ${u.nama}` : '—' }

  const ringkasPermintaan = p && (
    <div className="text-[13px] text-[var(--color-ink)]">
      <p><span className="text-[var(--color-ink-soft)]">Diajukan:</span> {formatDate(p.created_at)} · {p.jenis === 'ubah' ? 'Perubahan peran' : 'Pengaturan awal'}</p>
      <p><span className="text-[var(--color-ink-soft)]">Unit:</span> {unitNama(p.school_id)}</p>
      <p className="flex flex-wrap items-center gap-1"><span className="text-[var(--color-ink-soft)]">Peran:</span> {(p.peran || []).map((x) => <Badge key={x.role_id} color="navy">{peranNama(x.role_id)}</Badge>)}</p>
      {p.catatan && <p><span className="text-[var(--color-ink-soft)]">Keterangan:</span> {p.catatan}</p>}
    </div>
  )

  const form = (
    <FormPermintaan opsi={opsi} awal={{ nama: p?.nama || profile?.full_name || '', school_id: p?.school_id ?? '', peran: (p?.peran || []).map((x) => x.role_id), catatan: p?.catatan || '' }}
      onBatal={edit ? () => setEdit(false) : null}
      onSelesai={async () => { setEdit(false); await load() }} />
  )

  // ---------------- MODE AWAL (belum punya peran) ----------------
  if (mode === 'awal') {
    return (
      <div className="min-h-screen bg-[var(--color-paper)] px-4 py-10">
        <div className="mx-auto flex max-w-2xl flex-col gap-5">
          <div className="flex items-center justify-between">
            <div>
              <h1 className="font-[family-name:var(--font-display)] text-[22px] font-semibold text-[var(--color-navy)]">Selamat datang di SIS HanifOne</h1>
              <p className="text-sm text-[var(--color-ink-soft)]">{user?.email}</p>
            </div>
            <Button variant="outline" onClick={keluar}><LogOut className="h-4 w-4" /> Keluar</Button>
          </div>
          {error && <p className="rounded-md bg-[var(--color-danger-soft)] px-3 py-2 text-sm text-[var(--color-danger)]">{error}</p>}
          {menunggu && !edit ? (
            <SectionCard title="Menunggu persetujuan Yayasan" description="Akun Anda akan aktif otomatis sesuai peran setelah disetujui Admin Yayasan.">
              <div className="flex flex-col gap-4">
                <p className="flex items-center gap-2 text-sm text-[var(--color-ink)]"><Clock className="h-5 w-5 text-[var(--color-gold,#b8860b)]" /> Permintaan Anda sedang ditinjau.</p>
                {ringkasPermintaan}
                <div className="flex flex-wrap gap-2">
                  <Button onClick={periksa}>Periksa status</Button>
                  <Button variant="outline" onClick={() => setEdit(true)}>Ubah permintaan</Button>
                </div>
              </div>
            </SectionCard>
          ) : (
            <>
              {p?.status === 'ditolak' && !edit && (
                <p className="flex items-start gap-2 rounded-md bg-[var(--color-danger-soft)] px-3 py-2 text-sm text-[var(--color-danger)]"><XCircle className="mt-0.5 h-4 w-4 shrink-0" /> Permintaan sebelumnya ditolak{p.alasan_tolak ? `: “${p.alasan_tolak}”` : ''}. Perbaiki lalu ajukan kembali.</p>
              )}
              <SectionCard title="Atur akun Anda" description="Pilih unit tempat Anda bertugas dan peran Anda di sekolah. Boleh lebih dari satu peran (mis. Guru + Wakil Kepala Sekolah). Admin Yayasan akan meninjau sebelum akun aktif.">
                {form}
              </SectionCard>
            </>
          )}
        </div>
      </div>
    )
  }

  // ---------------- MODE PROFIL (dalam aplikasi) ----------------
  return (
    <div className="flex flex-col gap-5">
      <div>
        <h1 className="font-[family-name:var(--font-display)] text-[22px] font-semibold text-[var(--color-navy)]">Pengaturan Akun</h1>
        <p className="text-sm text-[var(--color-ink-soft)]">Profil, peran, dan kata sandi Anda.</p>
      </div>
      {error && <p className="rounded-md bg-[var(--color-danger-soft)] px-3 py-2 text-sm text-[var(--color-danger)]">{error}</p>}

      <SectionCard title="Akun & peran saat ini">
        <div className="flex flex-col gap-2 text-sm">
          <p><span className="text-[var(--color-ink-soft)]">Nama:</span> {profile?.full_name || '—'}</p>
          <p><span className="text-[var(--color-ink-soft)]">Email:</span> {user?.email}</p>
          <div className="flex flex-wrap items-center gap-1"><span className="text-[var(--color-ink-soft)]">Peran:</span>
            {roles.length === 0 ? <span className="text-[var(--color-ink-soft)]">—</span> : roles.map((r) => <Badge key={r.id} color="navy">{r.roles?.nama || ROLE_LABELS[r.role] || r.role}{r.schools ? ` · ${r.schools.jenjang}` : ''}</Badge>)}
          </div>
        </div>
      </SectionCard>

      {isAdminYayasan ? (
        <SectionCard title="Perubahan peran"><p className="text-sm text-[var(--color-ink-soft)]">Akun Admin Yayasan diatur langsung di menu <b>Pengguna &amp; Peran</b>.</p></SectionCard>
      ) : menunggu && !edit ? (
        <SectionCard title="Permintaan perubahan peran — menunggu persetujuan" description="Peran lama tetap berlaku sampai Yayasan menyetujui perubahan ini.">
          <div className="flex flex-col gap-3">
            {ringkasPermintaan}
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" onClick={() => setEdit(true)}>Ubah permintaan</Button>
              <Button variant="outline" onClick={async () => { if (!window.confirm('Batalkan permintaan ini?')) return; const { error: e } = await supabase.rpc('akun_batalkan'); if (e) setError(errMsg(e)); else load() }}>Batalkan permintaan</Button>
            </div>
          </div>
        </SectionCard>
      ) : edit ? (
        <SectionCard title="Ajukan perubahan peran" description="Pilih susunan peran BARU secara lengkap (menggantikan peran sekarang setelah disetujui Yayasan).">{form}</SectionCard>
      ) : (
        <SectionCard title="Perubahan peran" description="Pindah unit, mendapat tugas tambahan (mis. Waka), atau melepas peran — ajukan di sini, berlaku setelah disetujui Yayasan.">
          {p && p.status !== 'menunggu' && (
            <p className={`mb-3 flex items-center gap-2 text-[13px] ${p.status === 'ditolak' ? 'text-[var(--color-danger)]' : 'text-[var(--color-ink-soft)]'}`}>
              {p.status === 'disetujui' ? <CheckCircle2 className="h-4 w-4 text-[var(--color-success)]" /> : <XCircle className="h-4 w-4" />}
              Permintaan terakhir ({formatDate(p.created_at)}) {p.status}{p.alasan_tolak && p.status === 'ditolak' ? `: “${p.alasan_tolak}”` : ''}.
            </p>
          )}
          <Button onClick={() => setEdit(true)}><UserCog className="h-4 w-4" /> Ajukan perubahan peran</Button>
        </SectionCard>
      )}

      <GantiSandi />
    </div>
  )
}

function FormPermintaan({ opsi, awal, onSelesai, onBatal }) {
  const [f, setF] = useState(awal)
  const [saving, setSaving] = useState(false); const [error, setError] = useState('')
  const kelompok = useMemo(() => URUT_TINGKAT.map((t) => ({ t, list: (opsi?.peran || []).filter((r) => r.tingkat_akses === t) })).filter((g) => g.list.length), [opsi])
  const dipilih = (opsi?.peran || []).filter((r) => f.peran.includes(r.id))
  const perluUnit = dipilih.some((r) => r.tingkat_akses === 'manajer_unit')
  const toggle = (id) => setF((s) => ({ ...s, peran: s.peran.includes(id) ? s.peran.filter((x) => x !== id) : [...s.peran, id] }))
  const kirim = async () => {
    if (!f.nama.trim()) { setError('Isi nama lengkap Anda.'); return }
    if (!f.peran.length) { setError('Pilih minimal satu peran.'); return }
    if (perluUnit && !f.school_id) { setError('Peran pimpinan/pengelola unit memerlukan unit sekolah.'); return }
    setSaving(true); setError('')
    const { error: e } = await supabase.rpc('akun_ajukan', { p_nama: f.nama.trim(), p_school: f.school_id || null, p_peran: f.peran, p_catatan: f.catatan || null })
    setSaving(false)
    if (e) { setError(errMsg(e)); return }
    onSelesai()
  }
  return (
    <div className="flex flex-col gap-4">
      <Input label="Nama lengkap (sesuai data kepegawaian)" value={f.nama} onChange={(e) => setF((s) => ({ ...s, nama: e.target.value }))} />
      <Select label="Unit tempat bertugas" value={f.school_id || ''} onChange={(e) => setF((s) => ({ ...s, school_id: e.target.value }))}>
        <option value="">Kantor Yayasan (tidak di unit sekolah)</option>
        {(opsi?.unit || []).map((u) => <option key={u.id} value={u.id}>{u.jenjang} — {u.nama}</option>)}
      </Select>
      <div>
        <p className="mb-1 text-[13px] font-medium text-[var(--color-ink)]">Peran Anda (centang semua yang sesuai)</p>
        <div className="flex flex-col gap-3 rounded-md border border-[var(--color-border)] p-3">
          {kelompok.map(({ t, list }) => (
            <div key={t}>
              <p className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-[var(--color-ink-soft)]">{TINGKAT_LABEL[t]}</p>
              <div className="grid gap-1 sm:grid-cols-2">
                {list.map((r) => (
                  <label key={r.id} className="flex items-start gap-2 text-sm">
                    <input type="checkbox" className="mt-1" checked={f.peran.includes(r.id)} onChange={() => toggle(r.id)} />
                    <span>{r.nama}{r.keterangan ? <span className="block text-[11px] text-[var(--color-ink-soft)]">{r.keterangan}</span> : null}</span>
                  </label>
                ))}
              </div>
            </div>
          ))}
          {kelompok.length === 0 && <p className="text-sm text-[var(--color-ink-soft)]">Belum ada peran yang dapat dipilih. Hubungi Admin Yayasan.</p>}
        </div>
      </div>
      <Textarea label="Keterangan (opsional)" rows={2} placeholder="mis. Guru kelas 3 sejak 2024, SK Waka No. …" value={f.catatan} onChange={(e) => setF((s) => ({ ...s, catatan: e.target.value }))} />
      {error && <p className="rounded-md bg-[var(--color-danger-soft)] px-3 py-2 text-sm text-[var(--color-danger)]">{error}</p>}
      <div className="flex justify-end gap-2">
        {onBatal && <Button variant="outline" onClick={onBatal}>Batal</Button>}
        <Button onClick={kirim} disabled={saving}>{saving ? 'Mengirim…' : 'Kirim ke Yayasan'}</Button>
      </div>
    </div>
  )
}

function GantiSandi() {
  const [a, setA] = useState(''); const [b, setB] = useState('')
  const [msg, setMsg] = useState(''); const [err, setErr] = useState(''); const [saving, setSaving] = useState(false)
  const simpan = async () => {
    setMsg(''); setErr('')
    if (a.length < 8) { setErr('Kata sandi minimal 8 karakter.'); return }
    if (a !== b) { setErr('Ulangi kata sandi tidak sama.'); return }
    setSaving(true)
    const { error } = await supabase.auth.updateUser({ password: a })
    setSaving(false)
    if (error) { setErr(error.message); return }
    setA(''); setB(''); setMsg('Kata sandi berhasil diganti.')
  }
  return (
    <SectionCard title="Ganti kata sandi">
      <div className="flex flex-wrap items-end gap-3">
        <Input label="Kata sandi baru" type="password" containerClassName="w-56" value={a} onChange={(e) => setA(e.target.value)} />
        <Input label="Ulangi kata sandi" type="password" containerClassName="w-56" value={b} onChange={(e) => setB(e.target.value)} />
        <Button variant="outline" onClick={simpan} disabled={saving}><KeyRound className="h-4 w-4" /> Simpan</Button>
      </div>
      {err && <p className="mt-2 text-sm text-[var(--color-danger)]">{err}</p>}
      {msg && <p className="mt-2 text-sm text-[var(--color-success)]">{msg}</p>}
    </SectionCard>
  )
}
