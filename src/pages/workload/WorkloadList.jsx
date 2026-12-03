import { useEffect, useState, useCallback, useMemo } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Activity, Pencil, Settings2, Info, AlertTriangle, TrendingUp } from 'lucide-react'
import { supabase } from '../../lib/supabaseClient'
import { useAuth } from '../../context/AuthContext'
import { PageHeader, Card, SectionCard, StatCard, Button, Badge, Table, Tr, Td, Select, Input, Textarea, Modal, EmptyState, FullPageSpinner } from '../../components/ui'
import { hitungBebanKerja, DEFAULT_BEBAN_KERJA_SETTINGS, STATUS_BADGE_COLOR_BEBAN_KERJA } from '../../lib/workload'

const jam = (n) => `${Number(n || 0).toFixed(1)} jam`

// Urutan & warna status untuk sebaran (rendah → tinggi beban).
const STATUS_ORDER = ['Longgar', 'Wajar', 'Padat', 'Melebihi kapasitas']
const STATUS_SEG = {
  Longgar: '#8FA6C4',
  Wajar: 'var(--color-success)',
  Padat: 'var(--color-gold)',
  'Melebihi kapasitas': 'var(--color-danger)',
}

// Detail lengkap beban kerja satu pegawai (read-only), dibuka saat baris diklik.
function DetailBebanKerjaModal({ row, onClose, onEdit }) {
  if (!row) return null
  const { employee: e, beban, hasil } = row
  return (
    <Modal open={!!row} onClose={onClose} title={`Beban Kerja — ${e.nama}`} width="max-w-2xl">
      <div className="flex flex-col gap-4">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Card className="bg-[var(--color-navy-50)]">
            <p className="text-[12px] font-medium text-[var(--color-ink-soft)]">Utilisasi</p>
            <p className="mt-0.5 font-[family-name:var(--font-display)] text-[26px] font-semibold text-[var(--color-navy)]">{Math.round(hasil.utilisasi * 100)}%</p>
            <Badge color={STATUS_BADGE_COLOR_BEBAN_KERJA[hasil.status] || 'neutral'}>{hasil.status}</Badge>
          </Card>
          <Card><p className="text-[12px] font-medium text-[var(--color-ink-soft)]">JP Mengajar</p><p className="mt-0.5 text-[20px] font-semibold text-[var(--color-ink)]">{hasil.jpMengajar} JP</p></Card>
          <Card><p className="text-[12px] font-medium text-[var(--color-ink-soft)]">Total Terpakai</p><p className="mt-0.5 text-[20px] font-semibold text-[var(--color-ink)]">{jam(hasil.totalJamTerpakai)}</p><p className="text-[11px] text-[var(--color-ink-soft)]">dari {jam(hasil.kapasitas)}</p></Card>
          <Card><p className="text-[12px] font-medium text-[var(--color-ink-soft)]">Sisa Jam</p><p className={`mt-0.5 text-[20px] font-semibold ${hasil.sisaJamKerja < 0 ? 'text-[var(--color-danger)]' : 'text-[var(--color-ink)]'}`}>{jam(hasil.sisaJamKerja)}</p></Card>
        </div>

        <p className="text-xs text-[var(--color-ink-soft)]">{e.schools ? `${e.schools.jenjang} — ${e.schools.nama}` : 'Kantor Yayasan'}{e.positions?.nama ? ` · ${e.positions.nama}` : ''}</p>

        <SectionCard title="Rincian Komponen Beban Kerja" description="Dikonversi ke jam kerja (60 menit) per minggu — Analisis Beban Kerja YPI Darussunah (FRM-SDM-02).">
          <Table columns={['Komponen', 'Nilai', 'Setara Jam']}>
            <Tr><Td className="font-medium text-[var(--color-ink)]">Jam Tatap Muka</Td><Td>{hasil.jpMengajar} JP mengajar</Td><Td>{jam(hasil.jamTatapMuka)}</Td></Tr>
            <Tr><Td className="font-medium text-[var(--color-ink)]">Jam Tugas Tambahan</Td><Td className="text-[var(--color-ink-soft)]">{hasil.rincianTugasTambahan.length === 0 ? 'Tidak ada' : hasil.rincianTugasTambahan.map((t) => `${t.nama} (${t.jp} JP)`).join(', ')}</Td><Td>{jam(hasil.jamTugasTambahan)}</Td></Tr>
            <Tr><Td className="font-medium text-[var(--color-ink)]">Jam Manajerial Kepala Sekolah</Td><Td className="text-[var(--color-ink-soft)]">{hasil.jamManajerial > 0 ? 'Manajerial + Kewirausahaan + Supervisi (Kepmendikdasmen 221/P/2025)' : '—'}</Td><Td>{jam(hasil.jamManajerial)}</Td></Tr>
            <Tr><Td className="font-medium text-[var(--color-ink)]">Jam Bimbingan Konseling</Td><Td className="text-[var(--color-ink-soft)]">{(hasil.siswaBimbingan > 0 || hasil.koordinatorBk) ? `${hasil.siswaBimbingan} siswa${hasil.koordinatorBk ? ' + Koordinator BK' : ''} (${hasil.jpBk} JP · Permendikbud 111/2014)` : '—'}</Td><Td>{jam(hasil.jamBk)}</Td></Tr>
            <Tr><Td className="font-medium text-[var(--color-ink)]">Jam Ketatausahaan</Td><Td>—</Td><Td>{jam(hasil.jamKetatausahaan)}</Td></Tr>
            <Tr><Td className="font-semibold text-[var(--color-ink)]">Total Jam Terpakai</Td><Td /><Td className="font-semibold">{jam(hasil.totalJamTerpakai)}</Td></Tr>
            <Tr><Td className="font-medium text-[var(--color-ink)]">Kapasitas Jam Kerja</Td><Td /><Td>{jam(hasil.kapasitas)}</Td></Tr>
            <Tr><Td className="font-semibold text-[var(--color-ink)]">Sisa Jam Kerja Efektif</Td><Td /><Td className={`font-semibold ${hasil.sisaJamKerja < 0 ? 'text-[var(--color-danger)]' : ''}`}>{jam(hasil.sisaJamKerja)}</Td></Tr>
          </Table>
        </SectionCard>

        {beban?.catatan && <p className="rounded-md bg-[var(--color-paper)] px-3 py-2 text-xs text-[var(--color-ink-soft)]"><span className="font-medium text-[var(--color-ink)]">Catatan:</span> {beban.catatan}</p>}

        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onClose}>Tutup</Button>
          {onEdit && <Button type="button" onClick={() => onEdit(row)}><Pencil className="h-4 w-4" /> Ubah Data</Button>}
        </div>
      </div>
    </Modal>
  )
}

// Daftar penilaian beban kerja (perlu perhatian / longgar) — item dapat diklik.
function PenilaianList({ title, icon: Icon, items, empty, onPick }) {
  const shown = items.slice(0, 8)
  const sisa = items.length - shown.length
  return (
    <SectionCard title={<span className="inline-flex items-center gap-2">{Icon && <Icon className="h-4 w-4 text-[var(--color-ink-soft)]" />}{title}</span>}>
      {items.length === 0 ? (
        <p className="py-2 text-[13px] text-[var(--color-ink-soft)]">{empty}</p>
      ) : (
        <ul className="flex flex-col divide-y divide-[var(--color-border)]">
          {shown.map(({ employee: e, beban, hasil }) => (
            <li key={e.id}>
              <button type="button" onClick={() => onPick({ employee: e, beban, hasil })} className="flex w-full items-center justify-between gap-3 py-2 text-left hover:text-[var(--color-navy)]">
                <span className="min-w-0">
                  <span className="block truncate text-[13px] font-medium text-[var(--color-ink)]">{e.nama}</span>
                  <span className="block truncate text-[11px] text-[var(--color-ink-soft)]">{e.schools ? e.schools.jenjang : 'Yayasan'}{e.positions?.nama ? ` · ${e.positions.nama}` : ''} · sisa {jam(hasil.sisaJamKerja)}</span>
                </span>
                <span className="flex shrink-0 items-center gap-2">
                  <span className="text-[13px] font-semibold text-[var(--color-ink)]">{Math.round(hasil.utilisasi * 100)}%</span>
                  <Badge color={STATUS_BADGE_COLOR_BEBAN_KERJA[hasil.status] || 'neutral'}>{hasil.status}</Badge>
                </span>
              </button>
            </li>
          ))}
          {sisa > 0 && <li className="py-2 text-[11px] text-[var(--color-ink-soft)]">+{sisa} pegawai lainnya</li>}
        </ul>
      )}
    </SectionCard>
  )
}

export default function WorkloadList() {
  const { isManager, employee, loading: authLoading, can, permsReady } = useAuth()
  const [sp] = useSearchParams()
  // Akses kelola ditentukan MATRIKS (can('beban_kerja','lihat')); fallback isManager.
  const asManager = (permsReady ? can('beban_kerja', 'lihat') : isManager) && sp.get('me') !== '1'
  if (authLoading) return <FullPageSpinner />
  return (
    <div>
      <PageHeader
        title={asManager ? 'Beban Kerja' : 'Beban Kerja Saya'}
        description={asManager
          ? 'Analisis beban kerja pegawai — jam tatap muka, tugas tambahan, dan ketatausahaan dibandingkan kapasitas jam kerja mingguan.'
          : 'Rincian beban kerja Anda bulan berjalan, dibandingkan kapasitas jam kerja mingguan.'}
      />
      {asManager ? <ManagerWorkload /> : <SelfWorkload employeeId={employee?.id} />}
    </div>
  )
}

function useBebanKerjaSettings() {
  const [settings, setSettings] = useState(DEFAULT_BEBAN_KERJA_SETTINGS)
  const [settingsRow, setSettingsRow] = useState(null)
  const [loaded, setLoaded] = useState(false)
  const load = useCallback(async () => {
    const { data } = await supabase.from('beban_kerja_settings').select('*').maybeSingle()
    setSettingsRow(data || null)
    setSettings(data || DEFAULT_BEBAN_KERJA_SETTINGS)
    setLoaded(true)
  }, [])
  useEffect(() => { load() }, [load])
  return { settings, settingsRow, loaded, reload: load }
}

function ManagerWorkload() {
  const { hasFullAccess } = useAuth()
  const { settings, settingsRow, loaded: settingsLoaded, reload: reloadSettings } = useBebanKerjaSettings()
  const [employees, setEmployees] = useState([])
  const [schools, setSchools] = useState([])
  const [bebanRows, setBebanRows] = useState([])
  const [tugasRows, setTugasRows] = useState([])
  const [loading, setLoading] = useState(true)
  const [schoolFilter, setSchoolFilter] = useState('')
  const [editEmployee, setEditEmployee] = useState(null)
  const [detailRow, setDetailRow] = useState(null)
  const [settingsOpen, setSettingsOpen] = useState(false)
  // Shortcut dari modul Penugasan (Akademik): /beban-kerja?emp=<id> langsung
  // membuka editor beban kerja guru tsb.
  const [sp, setSp] = useSearchParams()
  const [autoOpened, setAutoOpened] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    const [{ data: emp }, { data: sch }, { data: beban }, { data: tugas }] = await Promise.all([
      supabase.from('employees').select('id, nama, schools!school_id(id, nama, jenjang), positions(nama, tunjangan_jenis, jp_ekuivalensi)').eq('status', 'aktif').order('nama'),
      supabase.from('schools').select('id, nama, jenjang').order('jenjang'),
      supabase.from('employee_beban_kerja').select('*'),
      supabase.from('employee_tugas_tambahan').select('employee_id, tugas_tambahan(nama, jp_ekuivalensi)'),
    ])
    setEmployees(emp || [])
    setSchools(sch || [])
    setBebanRows(beban || [])
    setTugasRows(tugas || [])
    setLoading(false)
  }, [])

  useEffect(() => { load() }, [load])

  const bebanByEmployee = useMemo(() => Object.fromEntries(bebanRows.map((b) => [b.employee_id, b])), [bebanRows])
  const tugasByEmployee = useMemo(() => {
    const map = {}
    for (const t of tugasRows) {
      if (!t.tugas_tambahan) continue
      ;(map[t.employee_id] ||= []).push(t.tugas_tambahan)
    }
    return map
  }, [tugasRows])

  const rows = useMemo(() => {
    return employees
      .filter((e) => !schoolFilter || e.schools?.id === schoolFilter)
      .map((e) => {
        const b = bebanByEmployee[e.id]
        const hasil = hitungBebanKerja({
          position: e.positions,
          jenjang: e.schools?.jenjang,
          tugasTambahanList: tugasByEmployee[e.id] || [],
          jpMengajar: b?.jp_mengajar || 0,
          jamKetatausahaan: b?.jam_ketatausahaan || 0,
          jamManajerial: b?.jam_manajerial || 0,
          siswaBimbingan: b?.siswa_bimbingan || 0,
          koordinatorBk: b?.koordinator_bk || false,
          settings,
        })
        return { employee: e, beban: b, hasil }
      })
  }, [employees, schoolFilter, bebanByEmployee, tugasByEmployee, settings])

  const rekapUnit = useMemo(() => {
    const map = {}
    for (const r of rows) {
      const jenjang = r.employee.schools?.jenjang || 'Kantor Yayasan'
      if (!map[jenjang]) map[jenjang] = { jenjang, jumlah: 0, totalTerpakai: 0, kapasitas: 0 }
      map[jenjang].jumlah += 1
      map[jenjang].totalTerpakai += r.hasil.totalJamTerpakai
      map[jenjang].kapasitas += r.hasil.kapasitas
    }
    return Object.values(map).map((u) => ({ ...u, utilisasi: u.kapasitas > 0 ? u.totalTerpakai / u.kapasitas : 0 }))
  }, [rows])

  // Agregat untuk dashboard beban kerja (mengikuti filter unit).
  const jpMin = Number(settings.beban_mengajar_min) || DEFAULT_BEBAN_KERJA_SETTINGS.beban_mengajar_min
  const jpMaks = Number(settings.beban_mengajar_maks) || DEFAULT_BEBAN_KERJA_SETTINGS.beban_mengajar_maks
  const dash = useMemo(() => {
    let terpakai = 0; let kapasitas = 0
    const status = { Longgar: 0, Wajar: 0, Padat: 0, 'Melebihi kapasitas': 0 }
    let jtmKurang = 0; let jtmLebih = 0
    for (const r of rows) {
      terpakai += r.hasil.totalJamTerpakai; kapasitas += r.hasil.kapasitas
      status[r.hasil.status] = (status[r.hasil.status] || 0) + 1
      if (r.hasil.jpMengajar > 0) { if (r.hasil.jpMengajar < jpMin) jtmKurang++; else if (r.hasil.jpMengajar > jpMaks) jtmLebih++ }
    }
    const bebanTinggi = rows.filter((r) => r.hasil.status === 'Padat' || r.hasil.status === 'Melebihi kapasitas').sort((a, b) => b.hasil.utilisasi - a.hasil.utilisasi)
    const longgar = rows.filter((r) => r.hasil.status === 'Longgar').sort((a, b) => a.hasil.utilisasi - b.hasil.utilisasi)
    return { n: rows.length, terpakai, kapasitas, avg: kapasitas > 0 ? Math.round((terpakai / kapasitas) * 100) : 0, status, jtmKurang, jtmLebih, bebanTinggi, longgar }
  }, [rows, jpMin, jpMaks])

  useEffect(() => {
    if (autoOpened || loading || !sp.get('emp')) return
    const row = rows.find((r) => r.employee.id === sp.get('emp'))
    if (row) {
      setEditEmployee(row)
      setAutoOpened(true)
      const next = new URLSearchParams(sp); next.delete('emp'); setSp(next, { replace: true })
    }
  }, [autoOpened, loading, rows, sp, setSp])

  if (loading || !settingsLoaded) return <FullPageSpinner />

  return (
    <div className="flex flex-col gap-6">
      {/* ===== DASHBOARD BEBAN KERJA ===== */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Pegawai Dinilai" value={dash.n} sub={schoolFilter ? 'unit terpilih' : 'seluruh unit'} />
        <StatCard label="Rata-rata Utilisasi" value={`${dash.avg}%`} sub={`${jam(dash.terpakai)} / ${jam(dash.kapasitas)}`} accent="gold" />
        <StatCard label="Beban Tinggi" value={dash.status['Padat'] + dash.status['Melebihi kapasitas']} sub="Padat / Melebihi kapasitas" accent={(dash.status['Padat'] + dash.status['Melebihi kapasitas']) > 0 ? 'gold' : undefined} />
        <StatCard label="JTM di Luar Standar" value={dash.jtmKurang + dash.jtmLebih} sub={`${dash.jtmKurang} kurang · ${dash.jtmLebih} lebih (${jpMin}–${jpMaks} JP)`} />
      </div>

      {dash.n > 0 && (
        <SectionCard title="Sebaran Status Beban Kerja" description="Distribusi status seluruh pegawai dinilai, berdasarkan sisa jam kerja.">
          <div className="flex h-3 w-full overflow-hidden rounded-full bg-[var(--color-paper)]">
            {STATUS_ORDER.map((s) => (dash.status[s] > 0 ? <div key={s} style={{ width: `${(dash.status[s] / dash.n) * 100}%`, background: STATUS_SEG[s] }} title={`${s}: ${dash.status[s]}`} /> : null))}
          </div>
          <div className="mt-3 flex flex-wrap gap-x-5 gap-y-2">
            {STATUS_ORDER.map((s) => (
              <span key={s} className="flex items-center gap-1.5 text-[13px]">
                <span className="h-2.5 w-2.5 rounded-full" style={{ background: STATUS_SEG[s] }} />
                <span className="text-[var(--color-ink)]">{s}</span>
                <b className="text-[var(--color-ink)]">{dash.status[s]}</b>
                <span className="text-[var(--color-ink-soft)]">({dash.n ? Math.round((dash.status[s] / dash.n) * 100) : 0}%)</span>
              </span>
            ))}
          </div>
        </SectionCard>
      )}

      {rekapUnit.length > 0 && (
        <SectionCard title="Rata-rata Utilisasi per Unit" description="Total Jam Terpakai vs Kapasitas seluruh pegawai aktif per unit.">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {rekapUnit.map((u) => (
              <Card key={u.jenjang} className="bg-[var(--color-navy-50)]">
                <p className="text-[13px] font-medium text-[var(--color-ink-soft)]">{u.jenjang}</p>
                <p className="mt-1 font-[family-name:var(--font-display)] text-[22px] font-semibold text-[var(--color-navy)]">{Math.round(u.utilisasi * 100)}%</p>
                <p className="text-xs text-[var(--color-ink-soft)]">{u.jumlah} pegawai · rata-rata utilisasi</p>
              </Card>
            ))}
          </div>
        </SectionCard>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <PenilaianList title="Perlu Perhatian — Beban Tinggi" icon={AlertTriangle} items={dash.bebanTinggi} empty="Tidak ada pegawai berstatus Padat/Melebihi kapasitas." onPick={setDetailRow} />
        <PenilaianList title="Kapasitas Longgar" icon={TrendingUp} items={dash.longgar} empty="Tidak ada pegawai berstatus Longgar." onPick={setDetailRow} />
      </div>

      <Card padded={false}>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--color-border)] p-5">
          <Select value={schoolFilter} onChange={(e) => setSchoolFilter(e.target.value)} containerClassName="w-56">
            <option value="">Semua Unit Sekolah</option>
            {schools.map((s) => <option key={s.id} value={s.id}>{s.jenjang} — {s.nama}</option>)}
          </Select>
          {hasFullAccess && (
            <Button size="sm" variant="outline" onClick={() => setSettingsOpen(true)}>
              <Settings2 className="h-4 w-4" /> Pengaturan
            </Button>
          )}
        </div>
        <div className="p-5">
          {rows.length === 0 ? (
            <EmptyState icon={Activity} title="Tidak ada pegawai aktif" />
          ) : (
            <Table columns={['Pegawai', 'Unit', 'JP Mengajar', 'Rincian Jam Terpakai', 'Sisa Jam', 'Utilisasi', 'Status', '']}>
              {rows.map(({ employee: e, hasil }) => (
                <Tr key={e.id} onClick={() => setDetailRow({ employee: e, beban: bebanByEmployee[e.id], hasil })}>
                  <Td className="font-medium text-[var(--color-ink)]">{e.nama}</Td>
                  <Td className="text-[var(--color-ink-soft)]">{e.schools ? `${e.schools.jenjang} — ${e.schools.nama}` : 'Yayasan'}</Td>
                  <Td>{hasil.jpMengajar} JP</Td>
                  <Td className="text-[var(--color-ink-soft)]">
                    Tatap muka {jam(hasil.jamTatapMuka)} + Tugas tambahan {jam(hasil.jamTugasTambahan)}
                    {hasil.jamManajerial > 0 && <> + Manajerial KS {jam(hasil.jamManajerial)}</>}
                    {hasil.jamBk > 0 && <> + BK {jam(hasil.jamBk)}</>} + TU {jam(hasil.jamKetatausahaan)}
                    <span className="ml-1 font-medium text-[var(--color-ink)]">= {jam(hasil.totalJamTerpakai)}</span>
                  </Td>
                  <Td className={hasil.sisaJamKerja < 0 ? 'text-[var(--color-danger)]' : ''}>{jam(hasil.sisaJamKerja)}</Td>
                  <Td>{Math.round(hasil.utilisasi * 100)}%</Td>
                  <Td><Badge color={STATUS_BADGE_COLOR_BEBAN_KERJA[hasil.status] || 'neutral'}>{hasil.status}</Badge></Td>
                  <Td className="text-right" onClick={(ev) => ev.stopPropagation()}>
                    <button onClick={() => setEditEmployee({ employee: e, beban: bebanByEmployee[e.id], hasil })} className="text-[var(--color-ink-soft)] hover:text-[var(--color-navy)]" aria-label="Ubah">
                      <Pencil className="h-4 w-4" />
                    </button>
                  </Td>
                </Tr>
              ))}
            </Table>
          )}
        </div>
      </Card>

      <DetailBebanKerjaModal row={detailRow} onClose={() => setDetailRow(null)} onEdit={(row) => { setDetailRow(null); setEditEmployee(row) }} />
      <EditBebanKerjaModal row={editEmployee} onClose={() => setEditEmployee(null)} onSaved={() => { setEditEmployee(null); load() }} />
      <BebanKerjaSettingsModal open={settingsOpen} settings={settings} settingsRow={settingsRow} onClose={() => setSettingsOpen(false)} onSaved={() => { setSettingsOpen(false); reloadSettings() }} />
    </div>
  )
}

function EditBebanKerjaModal({ row, onClose, onSaved }) {
  const [jpMengajar, setJpMengajar] = useState('0')
  const [jamKetatausahaan, setJamKetatausahaan] = useState('0')
  const [jamManajerial, setJamManajerial] = useState('0')
  const [siswaBimbingan, setSiswaBimbingan] = useState('0')
  const [koordinatorBk, setKoordinatorBk] = useState(false)
  const [catatan, setCatatan] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (row) {
      setJpMengajar(String(row.beban?.jp_mengajar ?? 0))
      setJamKetatausahaan(String(row.beban?.jam_ketatausahaan ?? 0))
      setJamManajerial(String(row.beban?.jam_manajerial ?? 0))
      setSiswaBimbingan(String(row.beban?.siswa_bimbingan ?? 0))
      setKoordinatorBk(!!row.beban?.koordinator_bk)
      setCatatan(row.beban?.catatan || '')
      setError('')
    }
  }, [row])

  if (!row) return null
  const { employee: e, hasil } = row

  const handleSave = async () => {
    setSaving(true)
    setError('')
    const { error: err } = await supabase.from('employee_beban_kerja').upsert(
      { employee_id: e.id, jp_mengajar: Number(jpMengajar) || 0, jam_ketatausahaan: Number(jamKetatausahaan) || 0, jam_manajerial: Number(jamManajerial) || 0, siswa_bimbingan: Math.round(Number(siswaBimbingan) || 0), koordinator_bk: koordinatorBk, catatan: catatan || null, updated_at: new Date().toISOString() },
      { onConflict: 'employee_id' },
    )
    setSaving(false)
    if (err) { setError(err.message); return }
    onSaved()
  }

  return (
    <Modal open={!!row} onClose={onClose} title={`Beban Kerja — ${e.nama}`} width="max-w-xl">
      <div className="flex flex-col gap-4">
        <div className="grid grid-cols-2 gap-4">
          <Input label="JP Mengajar / Minggu" type="number" min="0" step="0.5" value={jpMengajar} onChange={(ev) => setJpMengajar(ev.target.value)} />
          <Input label="Jam Ketatausahaan / Minggu" type="number" min="0" step="0.5" value={jamKetatausahaan} onChange={(ev) => setJamKetatausahaan(ev.target.value)} />
        </div>
        <p className="-mt-2 text-xs text-[var(--color-ink-soft)]">Jam Ketatausahaan hanya diisi untuk staf TU murni tanpa jam mengajar.</p>

        <Input label="Jam Manajerial Kepala Sekolah / Minggu" type="number" min="0" step="0.5" value={jamManajerial} onChange={(ev) => setJamManajerial(ev.target.value)} />
        <div className="-mt-2 rounded-md bg-[var(--color-gold-soft)] p-3 text-xs text-[var(--color-gold)]">
          <p className="mb-1 flex items-center gap-1.5 font-semibold"><Info className="h-3.5 w-3.5" /> Jam Manajerial Kepala Sekolah — Kepmendikdasmen No. 221/P/2025</p>
          <p className="text-[var(--color-ink-soft)]">
            Beban kerja Kepala Sekolah <strong>37 jam 30 menit/minggu</strong>, dipenuhi lewat tugas Kepala Sekolah <strong>tanpa kewajiban mengajar tatap muka reguler</strong>.
            Mencakup tiga tugas: <strong>(1) Manajerial</strong> (visi-misi, kurikulum, RKAS, pengelolaan SDM & sistem informasi, refleksi),
            <strong> (2) Pengembangan Kewirausahaan</strong>, dan <strong>(3) Supervisi</strong> guru & tenaga kependidikan.
            Pelaksanaan ketiganya <strong>diekuivalensikan dengan pemenuhan 24 jam tatap muka (JTM)</strong>.
          </p>
          <p className="mt-1 text-[var(--color-ink-soft)]">Isi dengan jam nyata tugas kepemimpinan per minggu — untuk Kepala Sekolah penuh, setara beban kerja penuh (37 jam 30 menit). Kosongkan (0) untuk pegawai non-Kepala Sekolah.</p>
        </div>

        <div className="rounded-md border border-[var(--color-border)] p-3">
          <p className="mb-2 flex items-center gap-1.5 text-sm font-medium text-[var(--color-ink)]"><Info className="h-3.5 w-3.5 text-[var(--color-navy)]" /> Bimbingan Konseling (Guru BK)</p>
          <div className="grid grid-cols-2 gap-4">
            <Input label="Jumlah Siswa Bimbingan" type="number" min="0" step="1" value={siswaBimbingan} onChange={(ev) => setSiswaBimbingan(ev.target.value)} />
            <label className="flex items-end gap-2 pb-2.5 text-sm text-[var(--color-ink)]">
              <input type="checkbox" className="mb-1" checked={koordinatorBk} onChange={(ev) => setKoordinatorBk(ev.target.checked)} />
              Koordinator BK
            </label>
          </div>
          <p className="mt-1 text-xs text-[var(--color-ink-soft)]">
            Guru BK dihitung dari jumlah siswa bimbingan — Permendikbud 111/2014: <strong>150 siswa ≈ 24 JP</strong> (setara beban penuh). Koordinator BK menambah ekuivalensi JP (lihat Pengaturan). Kosongkan (0) untuk non-Guru BK.
          </p>
          {hasil.jpBk > 0 && (
            <p className="mt-1 text-xs font-medium text-[var(--color-navy)]">Ekuivalensi tersimpan: {hasil.jpBimbingan} JP bimbingan{hasil.jpKoordinatorBk ? ` + ${hasil.jpKoordinatorBk} JP koordinator` : ''} = {jam(hasil.jamBk)}/mg.</p>
          )}
        </div>

        <Textarea label="Catatan (opsional)" rows={2} value={catatan} onChange={(ev) => setCatatan(ev.target.value)} />

        <div className="rounded-md bg-[var(--color-navy-50)] p-3 text-xs text-[var(--color-ink-soft)]">
          <p className="mb-1 flex items-center gap-1.5 font-medium text-[var(--color-ink)]"><Info className="h-3.5 w-3.5" /> Jam Tugas Tambahan (otomatis, {jam(hasil.jamTugasTambahan)})</p>
          {hasil.rincianTugasTambahan.length === 0 ? (
            <p>Tidak ada Jabatan Struktural / Tugas Tambahan yang tercatat.</p>
          ) : (
            <ul className="list-inside list-disc">
              {hasil.rincianTugasTambahan.map((t) => <li key={t.nama}>{t.nama} — {t.jp} JP/mg</li>)}
            </ul>
          )}
          <Link to={`/pegawai/${e.id}`} className="mt-1.5 inline-block font-medium text-[var(--color-navy)] hover:underline">Kelola Jabatan/Tugas Tambahan di profil pegawai →</Link>
        </div>

        {error && <p className="rounded-md bg-[var(--color-danger-soft)] px-3 py-2 text-sm text-[var(--color-danger)]">{error}</p>}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onClose}>Batal</Button>
          <Button type="button" onClick={handleSave} disabled={saving}>{saving ? 'Menyimpan…' : 'Simpan'}</Button>
        </div>
      </div>
    </Modal>
  )
}

const SETTINGS_FIELDS = [
  ['kapasitas_jam_kerja', 'Kapasitas Jam Kerja (jam/mg)'],
  ['beban_mengajar_min', 'Beban Mengajar Minimal (JP/mg)'],
  ['beban_mengajar_maks', 'Beban Mengajar Maksimal (JP/mg)'],
  ['sisa_wajar_atas', 'Batas "Wajar" Atas — sisa jam/mg (di atasnya = Longgar)'],
  ['sisa_wajar_bawah', 'Batas "Wajar" Bawah — sisa jam/mg (di bawahnya = Padat)'],
  ['durasi_jp_sd', 'Durasi 1 JP — SD (menit)'],
  ['durasi_jp_smp', 'Durasi 1 JP — SMP (menit)'],
  ['durasi_jp_sma', 'Durasi 1 JP — SMA (menit)'],
  ['durasi_jp_boarding', 'Durasi 1 JP — Boarding (menit)'],
  ['bk_rasio_siswa', 'BK — Siswa Bimbingan/Beban Penuh (default 150)'],
  ['bk_jp_penuh', 'BK — Ekuivalensi JP Beban Penuh (default 24)'],
  ['bk_koordinator_jp', 'BK — Tambahan JP Koordinator BK (default 2)'],
]

function BebanKerjaSettingsModal({ open, settings, settingsRow, onClose, onSaved }) {
  const [form, setForm] = useState(settings)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => { if (open) { setForm(settings); setError('') } }, [open, settings])

  const handleSave = async () => {
    setSaving(true)
    setError('')
    const payload = Object.fromEntries(SETTINGS_FIELDS.map(([key]) => [key, Number(form[key]) || 0]))
    // Baris beban_kerja_settings mungkin belum pernah dibuat — kalau
    // .eq('id', true) tidak mengenai baris manapun, Supabase TIDAK
    // melaporkan error (sukses tapi 0 baris berubah), jadi penyimpanan
    // terlihat berhasil padahal tidak. Insert baris baru kalau memang
    // belum ada, alih-alih selalu update-by-id.
    const { error: err } = settingsRow?.id
      ? await supabase.from('beban_kerja_settings').update({ ...payload, updated_at: new Date().toISOString() }).eq('id', settingsRow.id)
      : await supabase.from('beban_kerja_settings').insert({ ...payload, updated_at: new Date().toISOString() })
    setSaving(false)
    if (err) { setError(err.message); return }
    onSaved()
  }

  return (
    <Modal open={open} onClose={onClose} title="Pengaturan Beban Kerja" width="max-w-xl">
      <div className="flex flex-col gap-4">
        <div className="grid grid-cols-2 gap-4">
          {SETTINGS_FIELDS.map(([key, label]) => (
            <Input
              key={key} label={label} type="number" min="0" step="0.01"
              value={form[key] ?? ''}
              onChange={(e) => setForm((s) => ({ ...s, [key]: e.target.value }))}
            />
          ))}
        </div>
        <p className="text-xs text-[var(--color-ink-soft)]">Status dinilai dari <strong>sisa jam kerja</strong>: sisa di atas batas atas = <strong>Longgar</strong>, di bawah batas bawah = <strong>Padat</strong>, di antaranya = <strong>Wajar</strong> (sisa negatif = Melebihi kapasitas). Jam sisa ini untuk perencanaan, penilaian, dan pendampingan. Mengacu Analisis Beban Kerja YPI Darussunah (FRM-SDM-02). Perubahan berlaku langsung tanpa deploy ulang.</p>
        {error && <p className="rounded-md bg-[var(--color-danger-soft)] px-3 py-2 text-sm text-[var(--color-danger)]">{error}</p>}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onClose}>Batal</Button>
          <Button type="button" onClick={handleSave} disabled={saving}>{saving ? 'Menyimpan…' : 'Simpan'}</Button>
        </div>
      </div>
    </Modal>
  )
}

function SelfWorkload({ employeeId }) {
  const { settings, loaded: settingsLoaded } = useBebanKerjaSettings()
  const [loading, setLoading] = useState(true)
  const [employee, setEmployee] = useState(null)
  const [beban, setBeban] = useState(null)
  const [tugasList, setTugasList] = useState([])

  useEffect(() => {
    if (!employeeId) { setLoading(false); return }
    const load = async () => {
      setLoading(true)
      const [{ data: e }, { data: b }, { data: t }] = await Promise.all([
        supabase.from('employees').select('id, nama, schools!school_id(jenjang, nama), positions(nama, tunjangan_jenis, jp_ekuivalensi)').eq('id', employeeId).maybeSingle(),
        supabase.from('employee_beban_kerja').select('*').eq('employee_id', employeeId).maybeSingle(),
        supabase.from('employee_tugas_tambahan').select('tugas_tambahan(nama, jp_ekuivalensi)').eq('employee_id', employeeId),
      ])
      setEmployee(e)
      setBeban(b)
      setTugasList((t || []).map((r) => r.tugas_tambahan).filter(Boolean))
      setLoading(false)
    }
    load()
  }, [employeeId])

  if (!employeeId) return <EmptyState icon={Activity} title="Data beban kerja tidak tersedia" description="Akun Anda belum ditautkan ke data kepegawaian." />
  if (loading || !settingsLoaded) return <FullPageSpinner />
  if (!employee) return <EmptyState icon={Activity} title="Data pegawai tidak ditemukan" />

  const hasil = hitungBebanKerja({
    position: employee.positions,
    jenjang: employee.schools?.jenjang,
    tugasTambahanList: tugasList,
    jpMengajar: beban?.jp_mengajar || 0,
    jamKetatausahaan: beban?.jam_ketatausahaan || 0,
    jamManajerial: beban?.jam_manajerial || 0,
    siswaBimbingan: beban?.siswa_bimbingan || 0,
    koordinatorBk: beban?.koordinator_bk || false,
    settings,
  })

  return (
    <div className="flex flex-col gap-5">
      {!beban && (
        <Card className="border-[var(--color-gold)] bg-[var(--color-gold-soft)]">
          <p className="text-sm font-medium text-[var(--color-gold)]">Data JP Mengajar/Jam Ketatausahaan Anda belum diisi oleh Kepala Sekolah/admin — angka di bawah masih Rp0/kosong.</p>
        </Card>
      )}

      <Card className="bg-[var(--color-navy-50)]">
        <p className="text-[13px] font-medium text-[var(--color-ink-soft)]">Utilisasi Jam Kerja Mingguan</p>
        <p className="mt-1 font-[family-name:var(--font-display)] text-[36px] font-semibold text-[var(--color-navy)]">{Math.round(hasil.utilisasi * 100)}%</p>
        <Badge color={STATUS_BADGE_COLOR_BEBAN_KERJA[hasil.status] || 'neutral'}>{hasil.status}</Badge>
        <p className="mt-2 text-xs text-[var(--color-ink-soft)]">
          {jam(hasil.totalJamTerpakai)} terpakai dari kapasitas {jam(hasil.kapasitas)}/minggu · sisa {jam(hasil.sisaJamKerja)}
        </p>
      </Card>

      <SectionCard title="Rincian Komponen Beban Kerja" description="Dikonversi ke jam kerja (60 menit) per minggu, mengacu pada Analisis Beban Kerja YPI Darussunah (FRM-SDM-02)">
        <Table columns={['Komponen', 'Nilai', 'Setara Jam']}>
          <Tr>
            <Td className="font-medium text-[var(--color-ink)]">Jam Tatap Muka</Td>
            <Td>{hasil.jpMengajar} JP mengajar</Td>
            <Td>{jam(hasil.jamTatapMuka)}</Td>
          </Tr>
          <Tr>
            <Td className="font-medium text-[var(--color-ink)]">Jam Tugas Tambahan</Td>
            <Td className="text-[var(--color-ink-soft)]">
              {hasil.rincianTugasTambahan.length === 0 ? 'Tidak ada' : hasil.rincianTugasTambahan.map((t) => `${t.nama} (${t.jp} JP)`).join(', ')}
            </Td>
            <Td>{jam(hasil.jamTugasTambahan)}</Td>
          </Tr>
          <Tr>
            <Td className="font-medium text-[var(--color-ink)]">Jam Manajerial Kepala Sekolah</Td>
            <Td className="text-[var(--color-ink-soft)]">{hasil.jamManajerial > 0 ? 'Manajerial + Kewirausahaan + Supervisi (Kepmendikdasmen 221/P/2025)' : '—'}</Td>
            <Td>{jam(hasil.jamManajerial)}</Td>
          </Tr>
          <Tr>
            <Td className="font-medium text-[var(--color-ink)]">Jam Bimbingan Konseling</Td>
            <Td className="text-[var(--color-ink-soft)]">{(hasil.siswaBimbingan > 0 || hasil.koordinatorBk) ? `${hasil.siswaBimbingan} siswa bimbingan${hasil.koordinatorBk ? ' + Koordinator BK' : ''} (${hasil.jpBk} JP · Permendikbud 111/2014)` : '—'}</Td>
            <Td>{jam(hasil.jamBk)}</Td>
          </Tr>
          <Tr>
            <Td className="font-medium text-[var(--color-ink)]">Jam Ketatausahaan</Td>
            <Td>—</Td>
            <Td>{jam(hasil.jamKetatausahaan)}</Td>
          </Tr>
          <Tr>
            <Td className="font-semibold text-[var(--color-ink)]">Total Jam Terpakai</Td>
            <Td />
            <Td className="font-semibold">{jam(hasil.totalJamTerpakai)}</Td>
          </Tr>
          <Tr>
            <Td className="font-medium text-[var(--color-ink)]">Kapasitas Jam Kerja</Td>
            <Td />
            <Td>{jam(hasil.kapasitas)}</Td>
          </Tr>
          <Tr>
            <Td className="font-semibold text-[var(--color-ink)]">Sisa Jam Kerja Efektif</Td>
            <Td />
            <Td className={`font-semibold ${hasil.sisaJamKerja < 0 ? 'text-[var(--color-danger)]' : ''}`}>{jam(hasil.sisaJamKerja)}</Td>
          </Tr>
        </Table>
      </SectionCard>

      <Card>
        <p className="text-sm text-[var(--color-ink-soft)]">
          Sisa jam kerja efektif bukan berarti waktu kosong — sebagian besar dipakai untuk perencanaan pembelajaran, penyusunan &amp; koreksi soal, input nilai,
          serta bimbingan peserta didik (Permendikbud 15/2018). Data ini dikelola oleh Kepala Sekolah/admin; hubungi mereka bila ada koreksi.
        </p>
      </Card>
    </div>
  )
}
