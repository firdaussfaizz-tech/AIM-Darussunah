import { useEffect, useState, useCallback, useMemo } from 'react'
import {
  Wallet, Plus, Pencil, Trash2, ShieldAlert, ClipboardList, Send, CheckCircle2, RotateCcw,
  ArrowDownCircle, ArrowUpCircle, FileBarChart, Banknote,
} from 'lucide-react'
import { useParams, Navigate } from 'react-router-dom'
import { supabase } from '../../lib/supabaseClient'
import { useAuth } from '../../context/AuthContext'
import { PageHeader, SectionCard, Button, Badge, Table, Tr, Td, Modal, Input, Select, EmptyState, FullPageSpinner, StatCard } from '../../components/ui'
import { formatRupiah, formatDate } from '../../lib/format'
import {
  SUMBER_DANA_OPTIONS,
  KATEGORI_KAS_OPTIONS, JENIS_KAS_LABEL, JENIS_KAS_BADGE, SUMBER_KAS_LABEL,
  isTransaksiOtomatis, hitungSaldoBerjalan,
  KEUANGAN_AREAS, KEUANGAN_DEFAULT,
} from '../../lib/keuangan'
import {
  SUMBER, grupDana, siklusDana, opsiPeriode, namaPeriode,
  STATUS_ANGGARAN, STATUS_ANGGARAN_BADGE, alokasiBos, totalPendapatan, totalBelanja, pagu,
  num, jmlItem, cekKepatuhan, cekLarangan, grupAnggaran, akunKomp, namaAkun,
  AKUN_BELANJA, AKUN_PENDAPATAN, BULAN_PENDEK,
} from '../../lib/keuanganAnggaran'
import { useAutoRefresh } from '../../lib/useAutoRefresh'

// Unit yang dikelola pengguna (school manager) + pemilihan unit aktif.
// canSeeAllUnits = true untuk Yayasan (hasFullAccess) maupun Bendahara
// (peran finansial lintas unit) — keduanya boleh melihat/mengelola semua
// unit lewat RLS (is_yayasan_admin() or is_bendahara() pada setiap tabel).
function useUnitFilter(canSeeAllUnits, mySchools) {
  const [schools, setSchools] = useState([])
  const [schoolId, setSchoolId] = useState(canSeeAllUnits ? '' : (mySchools[0]?.id || ''))
  useEffect(() => {
    if (canSeeAllUnits) {
      supabase.from('schools').select('id, nama, jenjang').order('jenjang').then(({ data }) => setSchools(data || []))
    } else {
      setSchools(mySchools)
      if (!schoolId && mySchools.length) setSchoolId(mySchools[0].id)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canSeeAllUnits])
  return { schools, schoolId, setSchoolId }
}

export default function KeuanganManagement() {
  const { isManager, hasFullAccess, isBendahara, roles, can, permsReady, loading: authLoading } = useAuth()
  const { area } = useParams()

  const mySchools = useMemo(() => {
    const seen = new Map()
    for (const r of roles) {
      // Termasuk peran DINAMIS tingkat 'manajer_unit' (bukan hanya enum lama),
      // agar Kepala/Admin Sekolah berbasis peran dinamis tetap memperoleh
      // daftar unit-nya — konsisten dengan modul Aset/Akademik. Tanpa ini,
      // Manajemen Keuangan buntu ("Pilih unit" tanpa opsi) bagi mereka.
      const manajerUnit = ['admin_sekolah', 'kepala_sekolah'].includes(r.role) || r.roles?.tingkat_akses === 'manajer_unit'
      if (manajerUnit && r.school_id && !seen.has(r.school_id)) {
        seen.set(r.school_id, { id: r.school_id, nama: r.schools?.nama, jenjang: r.schools?.jenjang })
      }
    }
    return Array.from(seen.values())
  }, [roles])

  if (authLoading) return <FullPageSpinner />

  const active = KEUANGAN_AREAS.find((a) => a.slug === area)
  if (!active) return <Navigate to={`/keuangan/${KEUANGAN_DEFAULT}`} replace />

  // Izin per SUB-AREA keuangan (matriks per-modul). Fallback ke manajer/bendahara
  // bila izin belum siap (DB lama tanpa migrasi RBAC).
  const bolehLihat = permsReady ? can(active.modul, 'lihat') : (isManager || isBendahara)
  if (!bolehLihat) {
    return <EmptyState icon={ShieldAlert} title="Akses terbatas" description={`Peran Anda tidak memiliki izin melihat ${active.label} (Manajemen Keuangan). Hubungi Admin Yayasan bila ini keliru.`} />
  }

  const canSeeAllUnits = hasFullAccess || isBendahara
  // Pengesahan (RKAS dll.): Yayasan/Bendahara, ATAU peran yang diberi izin 'sahkan'
  // pada sub-modul keuangan ini lewat matriks.
  const canDecide = hasFullAccess || isBendahara || (permsReady && can(active.modul, 'sahkan'))

  return (
    <div>
      <PageHeader title={`Manajemen Keuangan — ${active.label}`} description="RKAS (Anggaran), Buku Kas, & Laporan — terintegrasi dengan DKA Sarpras, SPP, dan Penggajian." />

      {active.kind === 'live-dashboard' && <DashboardTab canSeeAllUnits={canSeeAllUnits} mySchools={mySchools} />}
      {active.kind === 'live-rkas' && <AnggaranTab canSeeAllUnits={canSeeAllUnits} canDecide={canDecide} mySchools={mySchools} />}
      {active.kind === 'live-buku-kas' && <BukuKasTab canSeeAllUnits={canSeeAllUnits} canDecide={canDecide} mySchools={mySchools} />}
      {active.kind === 'live-laporan' && <LaporanTab canSeeAllUnits={canSeeAllUnits} mySchools={mySchools} />}
    </div>
  )
}

// =========================================================================
// TAB: DASHBOARD
// =========================================================================
function DashboardTab({ canSeeAllUnits, mySchools }) {
  const { schools, schoolId, setSchoolId } = useUnitFilter(canSeeAllUnits, mySchools)
  const nowY = new Date().getFullYear()
  const [tahun, setTahun] = useState(nowY)
  const years = [nowY - 1, nowY, nowY + 1]

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center gap-2">
        {canSeeAllUnits && (
          <Select containerClassName="w-52" value={schoolId} onChange={(e) => setSchoolId(e.target.value)}>
            <option value="">Semua Unit (rekap)</option>
            {schools.map((s) => <option key={s.id} value={s.id}>{s.jenjang} — {s.nama}</option>)}
          </Select>
        )}
        <Select containerClassName="w-36" value={tahun} onChange={(e) => setTahun(Number(e.target.value))}>
          {years.map((y) => <option key={y} value={y}>Tahun {y}</option>)}
        </Select>
      </div>

      {canSeeAllUnits && !schoolId ? (
        <DashboardRekap schools={schools} tahun={tahun} onOpen={(sid) => setSchoolId(sid)} />
      ) : schoolId ? (
        <DashboardDetail schoolId={schoolId} tahun={tahun} />
      ) : (
        <p className="text-sm text-[var(--color-ink-soft)]">Pilih unit lebih dulu.</p>
      )}
    </div>
  )
}

function DashboardRekap({ schools, tahun, onOpen }) {
  const [rows, setRows] = useState(null)

  useEffect(() => {
    let alive = true
    ;(async () => {
      const results = await Promise.all(
        schools.map(async (s) => {
          const { data } = await supabase.rpc('keu_dashboard_ringkasan', { p_school_id: s.id, p_tahun: tahun })
          const r = data?.[0] || {}
          return { id: s.id, cells: [`${s.jenjang} — ${s.nama}`, formatRupiah(r.total_masuk || 0), formatRupiah(r.total_keluar || 0), formatRupiah(r.saldo || 0)] }
        })
      )
      if (alive) setRows(results)
    })()
    return () => { alive = false }
  }, [schools, tahun])

  if (rows === null) return <FullPageSpinner />

  return (
    <SectionCard title={`Rekap Keuangan per Unit — Tahun ${tahun}`} description="Ringkasan pemasukan, pengeluaran & saldo kas seluruh unit. Klik untuk membuka detail.">
      {rows.length === 0 ? (
        <EmptyState icon={Wallet} title="Belum ada data" description="Belum ada transaksi kas pada unit mana pun." />
      ) : (
        <Table columns={['Unit', 'Pemasukan', 'Pengeluaran', 'Saldo Kas', '']}>
          {rows.map((r) => (
            <Tr key={r.id}>
              {r.cells.map((c, i) => <Td key={i}>{c}</Td>)}
              <Td><button onClick={() => onOpen(r.id)} className="text-sm font-medium text-[var(--color-navy)] hover:underline">Buka →</button></Td>
            </Tr>
          ))}
        </Table>
      )}
    </SectionCard>
  )
}

function DashboardDetail({ schoolId, tahun }) {
  const [ringkasan, setRingkasan] = useState(null)
  const [recent, setRecent] = useState([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let alive = true
    setLoading(true)
    ;(async () => {
      const [{ data: r }, { data: trx }] = await Promise.all([
        supabase.rpc('keu_dashboard_ringkasan', { p_school_id: schoolId, p_tahun: tahun }),
        supabase.from('buku_kas_transaksi').select('*').eq('school_id', schoolId).order('tanggal', { ascending: false }).order('created_at', { ascending: false }).limit(8),
      ])
      if (!alive) return
      setRingkasan(r?.[0] || null)
      setRecent(trx || [])
      setLoading(false)
    })()
    return () => { alive = false }
  }, [schoolId, tahun])

  if (loading) return <FullPageSpinner />

  const r = ringkasan || {}

  return (
    <div className="flex flex-col gap-5">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        <StatCard label="Total Pemasukan" value={formatRupiah(r.total_masuk || 0)} accent="success" />
        <StatCard label="Total Pengeluaran" value={formatRupiah(r.total_keluar || 0)} accent="danger" />
        <StatCard label="Saldo Kas Saat Ini" value={formatRupiah(r.saldo || 0)} />
        <StatCard label="Rencana Belanja RKAS" value={formatRupiah(r.total_rencana_belanja || 0)} accent="gold" />
        <StatCard label="Rencana Pendapatan RKAS" value={formatRupiah(r.total_rencana_pendapatan || 0)} accent="gold" />
      </div>

      <SectionCard title="Transaksi Kas Terbaru" description="8 transaksi terakhir pada unit ini. Buka menu Buku Kas untuk daftar lengkap.">
        {recent.length === 0 ? (
          <EmptyState icon={Wallet} title="Belum ada transaksi" description="Buku Kas unit ini masih kosong." />
        ) : (
          <Table columns={['Tanggal', 'Jenis', 'Kategori', 'Uraian', 'Nominal']}>
            {recent.map((t) => (
              <Tr key={t.id}>
                <Td>{formatDate(t.tanggal)}</Td>
                <Td><Badge color={JENIS_KAS_BADGE[t.jenis]}>{JENIS_KAS_LABEL[t.jenis]}</Badge></Td>
                <Td className="text-xs">{t.kategori}</Td>
                <Td>{t.uraian}</Td>
                <Td className="font-medium">{formatRupiah(t.nominal)}</Td>
              </Tr>
            ))}
          </Table>
        )}
      </SectionCard>
    </div>
  )
}

// =========================================================================
// TAB: ANGGARAN (dua siklus)
//  - BOS/BOSK/BOSA  -> per TAHUN ANGGARAN (Jan–Des)
//  - Dana Pendidikan / terikat lain (PEND/TRK) -> per TAHUN AJARAN (Jul–Jun)
// Alur: unit MENYUSUN draf → ajukan → Yayasan/Bendahara MENELAAH →
// Pengurus Yayasan MENGESAHKAN. Revisi berversi. Kepatuhan BOS (Pasal 42)
// ditegakkan di RPC server & ditampilkan di layar.
// =========================================================================
const unitToSchoolId = (u) => (u === 'YYS' || u === '' ? null : u)

function AnggaranTab({ canSeeAllUnits, canDecide, mySchools }) {
  const { schools } = useUnitFilter(canSeeAllUnits, mySchools)
  const [unit, setUnit] = useState(canSeeAllUnits ? '' : (mySchools[0]?.id || ''))
  const [sumber, setSumber] = useState('BOS')
  const siklus = siklusDana(sumber)
  const periodeOpts = useMemo(() => opsiPeriode(sumber), [sumber])
  const [periode, setPeriode] = useState(periodeOpts[1])

  // Jaga agar periode selalu sesuai siklus sumber terpilih.
  useEffect(() => { setPeriode(opsiPeriode(sumber)[1]) }, [sumber])
  // Yayasan tidak boleh BOS.
  useEffect(() => { if (unit === 'YYS' && grupDana(sumber) === 'BOS') setSumber('PEND') }, [unit, sumber])

  const unitOptions = useMemo(() => {
    const base = (schools || []).map((s) => ({ id: s.id, label: `${s.jenjang} — ${s.nama}` }))
    return canSeeAllUnits ? [...base, { id: 'YYS', label: 'Yayasan (pusat)' }] : base
  }, [schools, canSeeAllUnits])
  const managesUnit = useMemo(() => (unit === 'YYS' ? canDecide : mySchools.some((s) => s.id === unit)) || canDecide, [mySchools, unit, canDecide])
  const unitLabel = unitOptions.find((u) => u.id === unit)?.label || 'Yayasan'
  const sumberOpts = unit === 'YYS' ? ['PEND', 'TRK'] : ['BOS', 'BOSK', 'BOSA', 'PEND', 'TRK']

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-end gap-2">
        <Select label="Unit" containerClassName="w-56" value={unit} onChange={(e) => setUnit(e.target.value)}>
          {canSeeAllUnits && <option value="">— Pilih unit / rekap —</option>}
          {unitOptions.map((u) => <option key={u.id} value={u.id}>{u.label}</option>)}
        </Select>
        <Select label="Sumber dana" containerClassName="w-48" value={sumber} onChange={(e) => setSumber(e.target.value)}>
          {sumberOpts.map((s) => <option key={s} value={s}>{SUMBER[s].nama}</option>)}
        </Select>
        <Select label={siklus === 'TA' ? 'Tahun anggaran' : 'Tahun ajaran'} containerClassName="w-44" value={periode} onChange={(e) => setPeriode(e.target.value)}>
          {periodeOpts.map((p) => <option key={p} value={p}>{p}</option>)}
        </Select>
      </div>

      {canSeeAllUnits && !unit ? (
        <AnggaranRekap sumber={sumber} periode={periode} onOpen={(sid) => setUnit(sid)} />
      ) : (
        <AnggaranDetail key={`${unit}-${sumber}-${periode}`} unit={unit} unitLabel={unitLabel} sumber={sumber} periode={periode} siklus={siklus} canDecide={canDecide} managesUnit={managesUnit} />
      )}
    </div>
  )
}

function AnggaranRekap({ sumber, periode, onOpen }) {
  const [rows, setRows] = useState(null)
  useEffect(() => {
    let alive = true
    ;(async () => {
      const { data } = await supabase
        .from('keu_anggaran')
        .select('*, schools!school_id(nama, jenjang), keu_anggaran_belanja(vol, harga), keu_anggaran_pendapatan(vol, harga)')
        .eq('sumber', sumber).eq('periode', periode).neq('status', 'diganti')
        .order('versi', { ascending: false })
      if (!alive) return
      // satu baris aktif per unit (versi tertinggi non-diganti)
      const seen = new Set(); const out = []
      for (const a of (data || [])) { const key = a.school_id || 'YYS'; if (seen.has(key)) continue; seen.add(key); out.push(a) }
      setRows(out)
    })()
    return () => { alive = false }
  }, [sumber, periode])

  if (rows === null) return <FullPageSpinner />
  const paguRow = (a) => (grupDana(sumber) === 'BOS' ? alokasiBos(a) : totalPendapatan(a.keu_anggaran_pendapatan)) + num(a.silpa)
  const belanjaRow = (a) => totalBelanja(a.keu_anggaran_belanja)
  const grand = rows.reduce((s, a) => s + belanjaRow(a), 0)
  const disahkan = rows.filter((r) => r.status === 'disahkan').length

  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <StatCard label="Unit Menyusun" value={rows.length} />
        <StatCard label="Sudah Disahkan" value={disahkan} accent="gold" />
        <StatCard label="Total Rencana Belanja" value={formatRupiah(grand)} />
      </div>
      <SectionCard title={`Rekap Anggaran — ${SUMBER[sumber].nama} · ${namaPeriode(periode)}`} description="Ringkasan anggaran seluruh unit untuk sumber dana & periode ini. Klik untuk membuka.">
        {rows.length === 0 ? (
          <EmptyState icon={ClipboardList} title="Belum ada anggaran" description="Belum ada unit yang menyusun anggaran untuk pilihan ini." />
        ) : (
          <Table columns={['Unit', 'Versi', 'Status', 'Pagu', 'Rencana Belanja', 'Sisa', '']}>
            {rows.map((a) => {
              const pg = paguRow(a); const bl = belanjaRow(a)
              return (
                <Tr key={a.id}>
                  <Td>{a.schools ? `${a.schools.jenjang} — ${a.schools.nama}` : 'Yayasan (pusat)'}</Td>
                  <Td>v{a.versi}</Td>
                  <Td><Badge color={STATUS_ANGGARAN_BADGE[a.status]}>{STATUS_ANGGARAN[a.status]}</Badge></Td>
                  <Td>{formatRupiah(pg)}</Td>
                  <Td>{formatRupiah(bl)}</Td>
                  <Td className={pg - bl < 0 ? 'text-[var(--color-danger)]' : ''}>{formatRupiah(pg - bl)}</Td>
                  <Td><button onClick={() => onOpen(a.school_id || 'YYS')} className="text-sm font-medium text-[var(--color-navy)] hover:underline">Buka →</button></Td>
                </Tr>
              )
            })}
          </Table>
        )}
      </SectionCard>
    </div>
  )
}

function AnggaranDetail({ unit, unitLabel, sumber, periode, siklus, canDecide, managesUnit }) {
  const schoolId = unitToSchoolId(unit)
  const [a, setA] = useState(null)
  const [belanja, setBelanja] = useState([])
  const [pendapatan, setPendapatan] = useState([])
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [belanjaOpen, setBelanjaOpen] = useState(false)
  const [editBelanja, setEditBelanja] = useState(null)
  const [pendapatanOpen, setPendapatanOpen] = useState(false)
  const [editPendapatan, setEditPendapatan] = useState(null)
  const bos = grupDana(sumber) === 'BOS'

  const load = useCallback(async () => {
    setLoading(true); setError('')
    let q = supabase.from('keu_anggaran').select('*').eq('sumber', sumber).eq('periode', periode).neq('status', 'diganti')
    q = schoolId === null ? q.is('school_id', null) : q.eq('school_id', schoolId)
    const { data: head } = await q.order('versi', { ascending: false }).limit(1).maybeSingle()
    setA(head || null)
    if (head) {
      const [{ data: bi }, { data: pi }] = await Promise.all([
        supabase.from('keu_anggaran_belanja').select('*').eq('anggaran_id', head.id).order('komp').order('urutan'),
        supabase.from('keu_anggaran_pendapatan').select('*').eq('anggaran_id', head.id).order('urutan'),
      ])
      setBelanja(bi || []); setPendapatan(pi || [])
    } else { setBelanja([]); setPendapatan([]) }
    setLoading(false)
  }, [schoolId, sumber, periode])
  useEffect(() => { load() }, [load])

  const buatDraf = async () => {
    setBusy(true); setError('')
    let taId = null
    if (siklus === 'TP') { const { data: ta } = await supabase.from('tahun_ajaran').select('id').eq('nama', periode).maybeSingle(); taId = ta?.id || null }
    const { error: err } = await supabase.from('keu_anggaran').insert({ school_id: schoolId, sumber, siklus, periode, tahun_ajaran_id: taId, status: 'draf' })
    setBusy(false)
    if (err) { setError(err.message); return }
    load()
  }

  const simpanHeader = async (patch) => {
    setBusy(true); setError('')
    const { error: err } = await supabase.from('keu_anggaran').update(patch).eq('id', a.id)
    setBusy(false)
    if (err) { setError(err.message); return }
    load()
  }

  const aksi = async (rpc, args, perluAlasan) => {
    let ket = null
    if (perluAlasan) { ket = window.prompt(perluAlasan); if (ket === null) return; if (!ket.trim()) { setError('Alasan wajib diisi.'); return } }
    setBusy(true); setError('')
    const { error: err } = await supabase.rpc(rpc, { p_id: a.id, ...(ket !== null ? { p_ket: ket } : args || {}) })
    setBusy(false)
    if (err) { setError(err.message.replace(/^.*0001: /, '')); return }
    load()
  }

  const hapusBelanja = async (row) => { if (!window.confirm('Hapus rincian ini?')) return; await supabase.from('keu_anggaran_belanja').delete().eq('id', row.id); load() }
  const hapusPendapatan = async (row) => { if (!window.confirm('Hapus rincian pendapatan ini?')) return; await supabase.from('keu_anggaran_pendapatan').delete().eq('id', row.id); load() }

  if (loading) return <FullPageSpinner />

  if (!a) {
    return (
      <SectionCard title={`${unitLabel} · ${SUMBER[sumber].nama}`} description={namaPeriode(periode)}>
        <EmptyState icon={ClipboardList} title="Belum ada anggaran" description={`Belum ada anggaran ${SUMBER[sumber].nama} untuk ${namaPeriode(periode)} di unit ini.`}
          action={managesUnit ? <Button onClick={buatDraf} disabled={busy}><Plus className="h-4 w-4" /> Buat Draf Anggaran</Button> : null} />
        {error && <p className="mt-2 text-sm text-[var(--color-danger)]">{error}</p>}
      </SectionCard>
    )
  }

  const draf = a.status === 'draf'
  const bisaUbah = draf && managesUnit
  const pg = pagu(a, pendapatan); const bl = totalBelanja(belanja); const sisa = pg - bl
  const hasil = cekKepatuhan(a, belanja, pendapatan)
  const keras = hasil.filter((h) => !h.ok && h.keras)

  // kelompok belanja per komponen/program
  const kelompok = grupAnggaran(sumber).map((k) => ({ k, items: belanja.filter((i) => i.komp === k.id) })).filter((g) => g.items.length || bisaUbah)

  return (
    <div className="flex flex-col gap-5">
      {/* ringkasan + status + aksi */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="font-[family-name:var(--font-display)] text-[20px] font-semibold text-[var(--color-navy)]">{unitLabel}</h2>
            <Badge color={STATUS_ANGGARAN_BADGE[a.status]}>{STATUS_ANGGARAN[a.status]}</Badge>
            <span className="text-xs text-[var(--color-ink-soft)]">versi {a.versi}</span>
          </div>
          <p className="text-sm text-[var(--color-ink-soft)]">{SUMBER[sumber].nama} · {namaPeriode(periode)}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {draf && managesUnit && <Button onClick={() => aksi('keu_anggaran_ajukan')} disabled={busy}><Send className="h-4 w-4" /> Ajukan</Button>}
          {a.status === 'diajukan' && canDecide && <>
            <Button variant="outline" onClick={() => aksi('keu_anggaran_kembalikan', null, 'Alasan dikembalikan ke draf:')} disabled={busy}><RotateCcw className="h-4 w-4" /> Kembalikan</Button>
            <Button onClick={() => aksi('keu_anggaran_telaah')} disabled={busy}><CheckCircle2 className="h-4 w-4" /> Telaah & Teruskan</Button>
          </>}
          {a.status === 'ditelaah' && canDecide && <>
            <Button variant="outline" onClick={() => aksi('keu_anggaran_kembalikan', null, 'Alasan dikembalikan ke draf:')} disabled={busy}><RotateCcw className="h-4 w-4" /> Kembalikan</Button>
            <Button onClick={() => aksi('keu_anggaran_sahkan')} disabled={busy}><CheckCircle2 className="h-4 w-4" /> Sahkan</Button>
          </>}
          {a.status === 'disahkan' && managesUnit && <Button variant="outline" onClick={() => aksi('keu_anggaran_revisi', null, 'Alasan revisi anggaran:')} disabled={busy}><RotateCcw className="h-4 w-4" /> Buat Revisi</Button>}
        </div>
      </div>
      {error && <p className="rounded-md bg-[var(--color-danger-soft)] px-3 py-2 text-sm text-[var(--color-danger)]">{error}</p>}

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <StatCard label="Pagu" value={formatRupiah(pg)} />
        <StatCard label="Rencana Belanja" value={formatRupiah(bl)} accent="gold" />
        <StatCard label="Sisa Belum Dianggarkan" value={formatRupiah(sisa)} accent={sisa < 0 ? 'danger' : undefined} />
        <StatCard label="Kepatuhan" value={keras.length ? `${keras.length} perlu diperbaiki` : 'Memenuhi'} accent={keras.length ? 'danger' : 'success'} />
      </div>

      {/* parameter pagu */}
      <SectionCard title="Pagu & Parameter" description={bos ? 'Alokasi BOS = jumlah murid × satuan biaya (BOS Reguler) atau alokasi manual (Kinerja/Afirmasi).' : 'Pagu dihitung dari rincian pendapatan di bawah + SiLPA.'}>
        <div className="flex flex-wrap items-end gap-3">
          {sumber === 'BOS' && <>
            <Input label="Jumlah murid" type="number" containerClassName="w-36" defaultValue={a.siswa} disabled={!bisaUbah} onBlur={(e) => bisaUbah && Number(e.target.value) !== a.siswa && simpanHeader({ siswa: Number(e.target.value) || 0 })} />
            <Input label="Satuan biaya / murid" type="number" containerClassName="w-44" defaultValue={a.satuan} disabled={!bisaUbah} onBlur={(e) => bisaUbah && Number(e.target.value) !== Number(a.satuan) && simpanHeader({ satuan: Number(e.target.value) || 0 })} />
          </>}
          {(sumber === 'BOSK' || sumber === 'BOSA') && <Input label="Alokasi (Rp)" type="number" containerClassName="w-52" defaultValue={a.pagu_manual} disabled={!bisaUbah} onBlur={(e) => bisaUbah && Number(e.target.value) !== Number(a.pagu_manual) && simpanHeader({ pagu_manual: Number(e.target.value) || 0 })} />}
          <Input label="SiLPA (sisa dana lalu)" type="number" containerClassName="w-44" defaultValue={a.silpa} disabled={!bisaUbah} onBlur={(e) => bisaUbah && Number(e.target.value) !== Number(a.silpa) && simpanHeader({ silpa: Number(e.target.value) || 0 })} />
          {bos && <div className="text-sm text-[var(--color-ink-soft)]">Alokasi: <b className="text-[var(--color-ink)]">{formatRupiah(alokasiBos(a))}</b></div>}
        </div>
      </SectionCard>

      {/* pendapatan (PEND/TRK) */}
      {!bos && (
        <SectionCard title="Rincian Pendapatan" description="Perkiraan penerimaan sumber dana ini selama periode." actions={bisaUbah ? <Button size="sm" variant="outline" onClick={() => { setEditPendapatan(null); setPendapatanOpen(true) }}><Plus className="h-4 w-4" /> Tambah</Button> : null}>
          {pendapatan.length === 0 ? <EmptyState icon={ArrowDownCircle} title="Belum ada pendapatan" /> : (
            <Table columns={['Akun', 'Uraian', 'Volume', 'Harga', 'Jumlah', bisaUbah ? '' : null].filter((c) => c !== null)}>
              {pendapatan.map((i) => (
                <Tr key={i.id}>
                  <Td className="text-xs">{i.akun ? `${i.akun} ${namaAkun(i.akun)}` : '—'}</Td>
                  <Td>{i.uraian}</Td>
                  <Td>{num(i.vol)} {i.satuan || ''}</Td>
                  <Td>{formatRupiah(i.harga)}</Td>
                  <Td className="font-medium">{formatRupiah(jmlItem(i))}</Td>
                  {bisaUbah && <Td><div className="flex justify-end gap-1.5">
                    <button onClick={() => { setEditPendapatan(i); setPendapatanOpen(true) }} className="text-[var(--color-ink-soft)] hover:text-[var(--color-navy)]"><Pencil className="h-4 w-4" /></button>
                    <button onClick={() => hapusPendapatan(i)} className="text-[var(--color-ink-soft)] hover:text-[var(--color-danger)]"><Trash2 className="h-4 w-4" /></button>
                  </div></Td>}
                </Tr>
              ))}
            </Table>
          )}
        </SectionCard>
      )}

      {/* belanja per komponen/program */}
      <SectionCard title={bos ? 'Rincian Belanja per Komponen BOS' : 'Rincian Belanja per Program'} description={bos ? 'Komponen a–l sesuai Pasal 42 ayat (1) Permendikdasmen 8/2026.' : 'Program belanja dana pendidikan / yayasan.'} actions={bisaUbah ? <Button size="sm" variant="outline" onClick={() => { setEditBelanja(null); setBelanjaOpen(true) }}><Plus className="h-4 w-4" /> Tambah</Button> : null}>
        {belanja.length === 0 ? <EmptyState icon={ArrowUpCircle} title="Belum ada rincian belanja" /> : (
          <div className="flex flex-col gap-4">
            {kelompok.filter((g) => g.items.length).map(({ k, items }) => (
              <div key={k.id}>
                <div className="mb-1 flex items-center justify-between border-b border-[var(--color-border)] pb-1">
                  <p className="text-[13px] font-semibold text-[var(--color-ink)]">{bos ? `${k.id}. ` : `${k.id} · `}{k.nama}</p>
                  <p className="text-[13px] font-semibold text-[var(--color-navy)]">{formatRupiah(items.reduce((s, i) => s + jmlItem(i), 0))}</p>
                </div>
                <Table columns={['Uraian', 'Volume', 'Harga', 'Jumlah', bisaUbah ? '' : null].filter((c) => c !== null)}>
                  {items.map((i) => (
                    <Tr key={i.id}>
                      <Td>{i.uraian}{i.buku && <Badge color="navy">buku</Badge>}{cekLarangan(`${i.uraian} ${i.kegiatan || ''}`) && <span title={cekLarangan(`${i.uraian} ${i.kegiatan || ''}`)} className="ml-1 text-[var(--color-danger)]">⚠</span>}<span className="block text-[11px] text-[var(--color-ink-soft)]">{i.akun ? namaAkun(i.akun) : ''}</span></Td>
                      <Td>{num(i.vol)} {i.satuan || ''}</Td>
                      <Td>{formatRupiah(i.harga)}</Td>
                      <Td className="font-medium">{formatRupiah(jmlItem(i))}</Td>
                      {bisaUbah && <Td><div className="flex justify-end gap-1.5">
                        <button onClick={() => { setEditBelanja(i); setBelanjaOpen(true) }} className="text-[var(--color-ink-soft)] hover:text-[var(--color-navy)]"><Pencil className="h-4 w-4" /></button>
                        <button onClick={() => hapusBelanja(i)} className="text-[var(--color-ink-soft)] hover:text-[var(--color-danger)]"><Trash2 className="h-4 w-4" /></button>
                      </div></Td>}
                    </Tr>
                  ))}
                </Table>
              </div>
            ))}
          </div>
        )}
      </SectionCard>

      {/* kepatuhan */}
      <SectionCard title="Uji Kepatuhan" description="Ketentuan yang harus dipenuhi sebelum pengajuan & pengesahan.">
        <div className="flex flex-col divide-y divide-[var(--color-border)]">
          {hasil.map((h) => (
            <div key={h.id} className="flex items-start justify-between gap-3 py-2">
              <div className="min-w-0">
                <p className="text-[13px] font-medium text-[var(--color-ink)]">{h.ok ? '✓' : '✗'} {h.t}</p>
                {h.dasar && <p className="text-[11px] text-[var(--color-ink-soft)]">{h.dasar}{typeof h.saran === 'number' && h.saran > 0 ? ` · perlu penyesuaian ${formatRupiah(Math.round(h.saran))}` : ''}</p>}
              </div>
              <Badge color={h.ok ? 'success' : 'danger'}>{typeof h.p === 'number' && h.batas ? `${h.p.toFixed(1)}%` : (h.ok ? 'OK' : 'Perbaiki')}</Badge>
            </div>
          ))}
        </div>
      </SectionCard>

      {/* riwayat */}
      {Array.isArray(a.log) && a.log.length > 0 && (
        <SectionCard title="Riwayat">
          <ul className="flex flex-col gap-1 text-[13px]">
            {a.log.map((l, i) => <li key={i} className="text-[var(--color-ink-soft)]"><b className="text-[var(--color-ink)]">{l.aksi}</b>{l.ket ? ` — ${l.ket}` : ''} <span className="text-[11px]">{l.waktu ? formatDate(l.waktu) : ''}</span></li>)}
          </ul>
        </SectionCard>
      )}

      <BelanjaModal open={belanjaOpen} anggaran={a} sumber={sumber} editing={editBelanja} onClose={() => { setBelanjaOpen(false); setEditBelanja(null) }} onSaved={() => { setBelanjaOpen(false); setEditBelanja(null); load() }} />
      <PendapatanModal open={pendapatanOpen} anggaranId={a.id} editing={editPendapatan} onClose={() => { setPendapatanOpen(false); setEditPendapatan(null) }} onSaved={() => { setPendapatanOpen(false); setEditPendapatan(null); load() }} />
    </div>
  )
}

function BulanPicker({ value, onChange }) {
  const set = new Set(value || [])
  return (
    <div className="flex flex-wrap gap-1">
      {BULAN_PENDEK.map((b, idx) => {
        const m = idx + 1; const on = set.has(m)
        return <button type="button" key={m} onClick={() => { const n = new Set(set); if (on) { n.delete(m) } else { n.add(m) } onChange([...n].sort((x, y) => x - y)) }}
          className={`rounded border px-2 py-1 text-[11px] ${on ? 'border-[var(--color-navy)] bg-[var(--color-navy)] text-white' : 'border-[var(--color-border)] text-[var(--color-ink-soft)]'}`}>{b}</button>
      })}
    </div>
  )
}

function BelanjaModal({ open, anggaran, sumber, editing, onClose, onSaved }) {
  const bos = grupDana(sumber) === 'BOS'
  const opsiKomp = grupAnggaran(sumber)
  const [f, setF] = useState({})
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    if (open) setF(editing ? { ...editing, bulan: editing.bulan || [] }
      : { komp: opsiKomp[0].id, akun: opsiKomp[0].akun, uraian: '', vol: 1, satuan: '', harga: 0, bulan: [], buku: false, kegiatan: '' })
    setError('')
  }, [open, editing]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!open) return null
  const set = (k, v) => setF((s) => ({ ...s, [k]: v }))
  const pilihKomp = (id) => setF((s) => ({ ...s, komp: id, akun: akunKomp(sumber, id) }))
  const peringatan = cekLarangan(`${f.uraian || ''} ${f.kegiatan || ''}`)

  const simpan = async () => {
    if (!f.uraian?.trim()) { setError('Uraian wajib diisi.'); return }
    setSaving(true); setError('')
    const payload = { anggaran_id: anggaran.id, komp: f.komp, akun: f.akun || null, uraian: f.uraian.trim(), kegiatan: f.kegiatan || null, vol: Number(f.vol) || 0, satuan: f.satuan || null, harga: Number(f.harga) || 0, bulan: f.bulan || [], buku: !!f.buku }
    const { error: err } = editing ? await supabase.from('keu_anggaran_belanja').update(payload).eq('id', editing.id) : await supabase.from('keu_anggaran_belanja').insert(payload)
    setSaving(false)
    if (err) { setError(err.message); return }
    onSaved()
  }

  return (
    <Modal open={open} onClose={onClose} title={editing ? 'Ubah Rincian Belanja' : 'Tambah Rincian Belanja'} width="max-w-2xl">
      <div className="flex flex-col gap-3">
        <div className="grid grid-cols-2 gap-3">
          <Select label={bos ? 'Komponen BOS' : 'Program'} value={f.komp} onChange={(e) => pilihKomp(e.target.value)}>
            {opsiKomp.map((k) => <option key={k.id} value={k.id}>{bos ? `${k.id}. ` : `${k.id} · `}{k.nama}</option>)}
          </Select>
          <Select label="Akun (bagan akun)" value={f.akun || ''} onChange={(e) => set('akun', e.target.value)}>
            <option value="">— pilih —</option>
            {AKUN_BELANJA.map((ak) => <option key={ak.kode} value={ak.kode}>{ak.kode} {ak.nama}</option>)}
          </Select>
        </div>
        <Input label="Uraian" value={f.uraian || ''} onChange={(e) => set('uraian', e.target.value)} placeholder="mis. Buku teks utama kurikulum" />
        {peringatan && <p className="rounded-md bg-[var(--color-danger-soft)] px-3 py-2 text-xs text-[var(--color-danger)]">⚠ Perhatikan larangan BOS: {peringatan} (Pasal 66 ayat 1).</p>}
        <div className="grid grid-cols-3 gap-3">
          <Input label="Volume" type="number" value={f.vol ?? ''} onChange={(e) => set('vol', e.target.value)} />
          <Input label="Satuan" value={f.satuan || ''} onChange={(e) => set('satuan', e.target.value)} placeholder="paket/bulan/kali" />
          <Input label="Harga satuan (Rp)" type="number" value={f.harga ?? ''} onChange={(e) => set('harga', e.target.value)} />
        </div>
        {bos && f.komp === 'b' && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={!!f.buku} onChange={(e) => set('buku', e.target.checked)} /> Termasuk penyediaan <b>buku</b> (dihitung pada batas minimal 10%)</label>}
        <div>
          <p className="mb-1 text-[13px] font-medium text-[var(--color-ink)]">Bulan rencana kas</p>
          <BulanPicker value={f.bulan} onChange={(v) => set('bulan', v)} />
        </div>
        <p className="text-right text-sm text-[var(--color-ink-soft)]">Jumlah: <b className="text-[var(--color-ink)]">{formatRupiah((Number(f.vol) || 0) * (Number(f.harga) || 0))}</b></p>
        {error && <p className="text-sm text-[var(--color-danger)]">{error}</p>}
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>Batal</Button>
          <Button onClick={simpan} disabled={saving}>{saving ? 'Menyimpan…' : 'Simpan'}</Button>
        </div>
      </div>
    </Modal>
  )
}

function PendapatanModal({ open, anggaranId, editing, onClose, onSaved }) {
  const [f, setF] = useState({})
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => { if (open) setF(editing ? { ...editing, bulan: editing.bulan || [] } : { akun: '4-1100', uraian: '', vol: 1, satuan: '', harga: 0, bulan: [] }); setError('') }, [open, editing])
  if (!open) return null
  const set = (k, v) => setF((s) => ({ ...s, [k]: v }))
  const simpan = async () => {
    if (!f.uraian?.trim()) { setError('Uraian wajib diisi.'); return }
    setSaving(true); setError('')
    const payload = { anggaran_id: anggaranId, akun: f.akun || null, uraian: f.uraian.trim(), vol: Number(f.vol) || 0, satuan: f.satuan || null, harga: Number(f.harga) || 0, bulan: f.bulan || [] }
    const { error: err } = editing ? await supabase.from('keu_anggaran_pendapatan').update(payload).eq('id', editing.id) : await supabase.from('keu_anggaran_pendapatan').insert(payload)
    setSaving(false)
    if (err) { setError(err.message); return }
    onSaved()
  }
  return (
    <Modal open={open} onClose={onClose} title={editing ? 'Ubah Pendapatan' : 'Tambah Pendapatan'} width="max-w-xl">
      <div className="flex flex-col gap-3">
        <Select label="Akun pendapatan" value={f.akun || ''} onChange={(e) => set('akun', e.target.value)}>
          {AKUN_PENDAPATAN.map((ak) => <option key={ak.kode} value={ak.kode}>{ak.kode} {ak.nama}</option>)}
        </Select>
        <Input label="Uraian" value={f.uraian || ''} onChange={(e) => set('uraian', e.target.value)} placeholder="mis. SPP siswa" />
        <div className="grid grid-cols-3 gap-3">
          <Input label="Volume" type="number" value={f.vol ?? ''} onChange={(e) => set('vol', e.target.value)} />
          <Input label="Satuan" value={f.satuan || ''} onChange={(e) => set('satuan', e.target.value)} placeholder="siswa-bulan" />
          <Input label="Harga satuan (Rp)" type="number" value={f.harga ?? ''} onChange={(e) => set('harga', e.target.value)} />
        </div>
        <p className="text-right text-sm text-[var(--color-ink-soft)]">Jumlah: <b className="text-[var(--color-ink)]">{formatRupiah((Number(f.vol) || 0) * (Number(f.harga) || 0))}</b></p>
        {error && <p className="text-sm text-[var(--color-danger)]">{error}</p>}
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>Batal</Button>
          <Button onClick={simpan} disabled={saving}>{saving ? 'Menyimpan…' : 'Simpan'}</Button>
        </div>
      </div>
    </Modal>
  )
}
// =========================================================================
// TAB: BUKU KAS
// Pemasukan SPP tercatat OTOMATIS (lihat migrasi 0049 — trigger
// spp_pembayaran_ke_kas). Realisasi Pengadaan & Penggajian diposting
// semi-otomatis lewat tombol di bawah (RPC keu_posting_pengadaan /
// keu_posting_payroll) — sekali ditekan, langsung tercatat sebagai
// transaksi kas yang tervalidasi oleh sistem.
// =========================================================================
function BukuKasTab({ canSeeAllUnits, canDecide, mySchools }) {
  const { schools, schoolId, setSchoolId } = useUnitFilter(canSeeAllUnits, mySchools)
  const managesUnit = useMemo(() => mySchools.some((s) => s.id === schoolId), [mySchools, schoolId])
  const canInput = canDecide || managesUnit

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center gap-2">
        <Select containerClassName="w-52" value={schoolId} onChange={(e) => setSchoolId(e.target.value)}>
          <option value="">— Pilih unit —</option>
          {schools.map((s) => <option key={s.id} value={s.id}>{s.jenjang} — {s.nama}</option>)}
        </Select>
      </div>

      {!schoolId ? (
        <p className="text-sm text-[var(--color-ink-soft)]">Pilih unit lebih dulu untuk melihat Buku Kas.</p>
      ) : (
        <>
          <PostingPengadaanPanel schoolId={schoolId} canInput={canInput} />
          {canDecide && <PostingPayrollPanel schoolId={schoolId} />}
          <BukuKasLedger schoolId={schoolId} canInput={canInput} />
        </>
      )}
    </div>
  )
}

function PostingPengadaanPanel({ schoolId, canInput }) {
  const [rows, setRows] = useState([])
  const [loading, setLoading] = useState(true)
  const [busyId, setBusyId] = useState(null)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    setLoading(true); setError('')
    const [{ data: proses }, { data: posted }] = await Promise.all([
      supabase.from('dka_pengadaan_proses')
        .select('id, jumlah_realisasi, harga_realisasi, ba_serah_terima_tanggal, dka_usulan_item!usulan_item_id(nama_aset, harga_satuan, jumlah_pengajuan, sumber_anggaran, dka_usulan!usulan_id(school_id))')
        .eq('status', 'diterima'),
      supabase.from('buku_kas_transaksi').select('referensi_id').eq('school_id', schoolId).eq('referensi_tabel', 'dka_pengadaan_proses'),
    ])
    const postedIds = new Set((posted || []).map((p) => p.referensi_id))
    const filtered = (proses || []).filter((p) => p.dka_usulan_item?.dka_usulan?.school_id === schoolId && !postedIds.has(p.id))
    setRows(filtered)
    setLoading(false)
  }, [schoolId])

  useEffect(() => { load() }, [load])

  const posting = async (id) => {
    setBusyId(id); setError('')
    const { error: err } = await supabase.rpc('keu_posting_pengadaan', { p_proses_id: id })
    setBusyId(null)
    if (err) { setError(err.message); return }
    load()
  }

  if (loading || rows.length === 0) return null

  return (
    <SectionCard title="Realisasi Pengadaan Belum Diposting" description="Item pengadaan DKA yang sudah diterima (BAST) tapi belum tercatat di Buku Kas.">
      <Table columns={['Nama Aset', 'Sumber Dana', 'Qty × Harga Satuan', 'Total', canInput ? '' : null].filter((c) => c !== null)}>
        {rows.map((r) => {
          const qty = Number(r.jumlah_realisasi ?? r.dka_usulan_item?.jumlah_pengajuan ?? 1)
          const harga = Number(r.harga_realisasi ?? r.dka_usulan_item?.harga_satuan ?? 0)
          return (
            <Tr key={r.id}>
              <Td>{r.dka_usulan_item?.nama_aset || '—'}</Td>
              <Td className="text-xs">{r.dka_usulan_item?.sumber_anggaran || '—'}</Td>
              <Td className="text-xs">{qty} × {formatRupiah(harga)}</Td>
              <Td className="font-medium">{formatRupiah(qty * harga)}</Td>
              {canInput && (
                <Td><Button size="sm" variant="outline" onClick={() => posting(r.id)} disabled={busyId === r.id}><Banknote className="h-4 w-4" /> Posting</Button></Td>
              )}
            </Tr>
          )
        })}
      </Table>
      {error && <p className="mt-3 rounded-md bg-[var(--color-danger-soft)] px-3 py-2 text-sm text-[var(--color-danger)]">{error}</p>}
    </SectionCard>
  )
}

function PostingPayrollPanel({ schoolId }) {
  const [rows, setRows] = useState([])
  const [loading, setLoading] = useState(true)
  const [busyId, setBusyId] = useState(null)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    setLoading(true); setError('')
    const [{ data: runs }, { data: posted }] = await Promise.all([
      supabase.from('payroll_runs').select('id, periode_bulan, periode_tahun').eq('status', 'final').order('periode_tahun', { ascending: false }).order('periode_bulan', { ascending: false }).limit(12),
      supabase.from('buku_kas_transaksi').select('referensi_id').eq('school_id', schoolId).eq('referensi_tabel', 'payroll_runs'),
    ])
    const postedIds = new Set((posted || []).map((p) => p.referensi_id))
    setRows((runs || []).filter((r) => !postedIds.has(r.id)))
    setLoading(false)
  }, [schoolId])

  useEffect(() => { load() }, [load])

  const posting = async (id) => {
    setBusyId(id); setError('')
    const { error: err } = await supabase.rpc('keu_posting_payroll', { p_run_id: id })
    setBusyId(null)
    if (err) { setError(err.message); return }
    load()
  }

  if (loading || rows.length === 0) return null

  const BULAN = ['', 'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember']

  return (
    <SectionCard title="Penggajian Final Belum Diposting" description="Periode gaji yang sudah final tapi biaya gajinya belum tercatat sebagai pengeluaran unit ini. Posting akan otomatis mengelompokkan biaya per unit.">
      <Table columns={['Periode', '']}>
        {rows.map((r) => (
          <Tr key={r.id}>
            <Td>{BULAN[r.periode_bulan]} {r.periode_tahun}</Td>
            <Td><Button size="sm" variant="outline" onClick={() => posting(r.id)} disabled={busyId === r.id}><Banknote className="h-4 w-4" /> Posting ke Semua Unit</Button></Td>
          </Tr>
        ))}
      </Table>
      {error && <p className="mt-3 rounded-md bg-[var(--color-danger-soft)] px-3 py-2 text-sm text-[var(--color-danger)]">{error}</p>}
    </SectionCard>
  )
}

function BukuKasLedger({ schoolId, canInput }) {
  const [rows, setRows] = useState([])
  const [loading, setLoading] = useState(true)
  const [formOpen, setFormOpen] = useState(false)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    setLoading(true); setError('')
    const { data } = await supabase.from('buku_kas_transaksi').select('*').eq('school_id', schoolId).order('tanggal').order('created_at')
    setRows(hitungSaldoBerjalan(data || []))
    setLoading(false)
  }, [schoolId])

  useEffect(() => { load() }, [load])
  useAutoRefresh('buku_kas_transaksi', load)

  const deleteTrx = async (t) => {
    if (!confirm(`Hapus transaksi "${t.uraian}"?`)) return
    const { error: err } = await supabase.from('buku_kas_transaksi').delete().eq('id', t.id)
    if (err) { alert('Gagal: ' + err.message); return }
    load()
  }

  const displayRows = useMemo(() => [...rows].reverse(), [rows])

  if (loading) return <FullPageSpinner />

  return (
    <SectionCard
      title="Buku Kas"
      description="Saldo berjalan dihitung otomatis. Transaksi otomatis (SPP/Pengadaan/Penggajian) hanya bisa dibatalkan dari data sumbernya."
      actions={canInput ? <Button size="sm" onClick={() => setFormOpen(true)}><Plus className="h-4 w-4" /> Tambah Transaksi Manual</Button> : null}
    >
      {rows.length === 0 ? (
        <EmptyState icon={Wallet} title="Belum ada transaksi" description="Buku Kas unit ini masih kosong." />
      ) : (
        <div className="overflow-x-auto">
          <Table columns={['Tanggal', 'Jenis', 'Kategori', 'Uraian', 'Nominal', 'Saldo', '']}>
            {displayRows.map((t) => (
              <Tr key={t.id}>
                <Td>{formatDate(t.tanggal)}</Td>
                <Td>{t.jenis === 'masuk' ? <ArrowDownCircle className="inline h-4 w-4 text-[var(--color-success)]" /> : <ArrowUpCircle className="inline h-4 w-4 text-[var(--color-danger)]" />} <Badge color={JENIS_KAS_BADGE[t.jenis]}>{JENIS_KAS_LABEL[t.jenis]}</Badge></Td>
                <Td className="text-xs">
                  {t.kategori}
                  {isTransaksiOtomatis(t) && <span className="block text-[11px] text-[var(--color-ink-soft)]">{SUMBER_KAS_LABEL[t.sumber] || t.sumber}</span>}
                </Td>
                <Td>{t.uraian}</Td>
                <Td className="font-medium">{formatRupiah(t.nominal)}</Td>
                <Td>{formatRupiah(t.saldo_berjalan)}</Td>
                <Td>
                  {canInput && !isTransaksiOtomatis(t) && (
                    <button onClick={() => deleteTrx(t)} className="text-[var(--color-ink-soft)] hover:text-[var(--color-danger)]" aria-label="Hapus"><Trash2 className="h-4 w-4" /></button>
                  )}
                </Td>
              </Tr>
            ))}
          </Table>
        </div>
      )}
      {error && <p className="mt-3 rounded-md bg-[var(--color-danger-soft)] px-3 py-2 text-sm text-[var(--color-danger)]">{error}</p>}
      <BukuKasModal open={formOpen} schoolId={schoolId} onClose={() => setFormOpen(false)} onSaved={() => { setFormOpen(false); load() }} />
    </SectionCard>
  )
}

function BukuKasModal({ open, schoolId, onClose, onSaved }) {
  const [f, setF] = useState({})
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (open) { setF({ jenis: 'masuk', kategori: KATEGORI_KAS_OPTIONS[0], tanggal: new Date().toISOString().slice(0, 10) }); setError('') }
  }, [open])

  const set = (k, v) => setF((prev) => ({ ...prev, [k]: v }))

  const handleSubmit = async (e) => {
    e.preventDefault()
    setSaving(true); setError('')
    const payload = {
      school_id: schoolId,
      tanggal: f.tanggal,
      jenis: f.jenis,
      kategori: f.kategori,
      sumber_dana: f.sumber_dana || null,
      uraian: f.uraian,
      nominal: Number(f.nominal || 0),
      sumber: 'Manual',
    }
    const { error: err } = await supabase.from('buku_kas_transaksi').insert(payload)
    setSaving(false)
    if (err) { setError(err.message); return }
    onSaved()
  }

  return (
    <Modal open={open} onClose={onClose} title="Tambah Transaksi Manual" width="max-w-lg">
      <form onSubmit={handleSubmit} className="flex flex-col gap-3">
        <div className="grid grid-cols-2 gap-3">
          <Select label="Jenis" required value={f.jenis || 'masuk'} onChange={(e) => set('jenis', e.target.value)}>
            <option value="masuk">Pemasukan</option>
            <option value="keluar">Pengeluaran</option>
          </Select>
          <Input label="Tanggal" type="date" required value={f.tanggal || ''} onChange={(e) => set('tanggal', e.target.value)} />
        </div>
        <Select label="Kategori" required value={f.kategori || ''} onChange={(e) => set('kategori', e.target.value)}>
          {KATEGORI_KAS_OPTIONS.map((o) => <option key={o} value={o}>{o}</option>)}
        </Select>
        <Select label="Sumber Dana (opsional)" value={f.sumber_dana || ''} onChange={(e) => set('sumber_dana', e.target.value)}>
          <option value="">—</option>
          {SUMBER_DANA_OPTIONS.map((o) => <option key={o} value={o}>{o}</option>)}
        </Select>
        <Input label="Uraian" required value={f.uraian || ''} onChange={(e) => set('uraian', e.target.value)} placeholder="Contoh: Pembelian ATK operasional kantor" />
        <Input label="Nominal (Rp)" type="number" min="1" required value={f.nominal ?? ''} onChange={(e) => set('nominal', e.target.value)} />
        {error && <p className="rounded-md bg-[var(--color-danger-soft)] px-3 py-2 text-sm text-[var(--color-danger)]">{error}</p>}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onClose}>Batal</Button>
          <Button type="submit" disabled={saving}>{saving ? 'Menyimpan…' : 'Simpan'}</Button>
        </div>
      </form>
    </Modal>
  )
}

// =========================================================================
// TAB: LAPORAN — realisasi vs rencana RKAS, per unit per tahun.
// =========================================================================
function LaporanTab({ canSeeAllUnits, mySchools }) {
  const { schools, schoolId, setSchoolId } = useUnitFilter(canSeeAllUnits, mySchools)
  const nowY = new Date().getFullYear()
  const [tahun, setTahun] = useState(nowY)
  const years = [nowY - 1, nowY, nowY + 1]

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center gap-2">
        <Select containerClassName="w-52" value={schoolId} onChange={(e) => setSchoolId(e.target.value)}>
          <option value="">— Pilih unit —</option>
          {schools.map((s) => <option key={s.id} value={s.id}>{s.jenjang} — {s.nama}</option>)}
        </Select>
        <Select containerClassName="w-36" value={tahun} onChange={(e) => setTahun(Number(e.target.value))}>
          {years.map((y) => <option key={y} value={y}>Tahun {y}</option>)}
        </Select>
      </div>

      {!schoolId ? (
        <p className="text-sm text-[var(--color-ink-soft)]">Pilih unit lebih dulu untuk melihat laporan realisasi.</p>
      ) : (
        <LaporanDetail schoolId={schoolId} tahun={tahun} />
      )}
    </div>
  )
}

function LaporanDetail({ schoolId, tahun }) {
  const [anggaran, setAnggaran] = useState(null)
  const [rekap, setRekap] = useState([])
  const [ringkasan, setRingkasan] = useState(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let alive = true
    setLoading(true)
    ;(async () => {
      const { data: a } = await supabase.from('rkas_anggaran').select('id').eq('school_id', schoolId).eq('tahun', tahun).maybeSingle()
      const { data: r } = await supabase.rpc('keu_dashboard_ringkasan', { p_school_id: schoolId, p_tahun: tahun })
      let rk = []
      if (a) {
        const { data } = await supabase.rpc('rkas_realisasi_rekap', { p_anggaran_id: a.id })
        rk = data || []
      }
      if (!alive) return
      setAnggaran(a || null)
      setRingkasan(r?.[0] || null)
      setRekap(rk)
      setLoading(false)
    })()
    return () => { alive = false }
  }, [schoolId, tahun])

  if (loading) return <FullPageSpinner />

  const ring = ringkasan || {}
  const totalRealisasi = rekap.reduce((a, r) => a + Number(r.jumlah_realisasi || 0), 0)
  const totalRencana = rekap.reduce((a, r) => a + Number(r.jumlah_rencana || 0), 0)

  return (
    <div className="flex flex-col gap-5">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <StatCard label="Total Pemasukan Kas" value={formatRupiah(ring.total_masuk || 0)} accent="success" />
        <StatCard label="Total Pengeluaran Kas" value={formatRupiah(ring.total_keluar || 0)} accent="danger" />
        <StatCard label="Rencana Belanja RKAS" value={formatRupiah(totalRencana)} accent="gold" />
        <StatCard label="Realisasi Belanja RKAS" value={formatRupiah(totalRealisasi)} accent="gold" />
      </div>

      <SectionCard title={`Realisasi vs Rencana Belanja — Tahun ${tahun}`} description="Dihitung dari transaksi Buku Kas yang tertaut ke masing-masing item RKAS.">
        {!anggaran ? (
          <EmptyState icon={FileBarChart} title="Belum ada RKAS" description="Unit ini belum menyusun RKAS untuk tahun tersebut." />
        ) : rekap.length === 0 ? (
          <EmptyState icon={FileBarChart} title="Belum ada item belanja" description="RKAS tahun ini belum memiliki rencana belanja." />
        ) : (
          <div className="overflow-x-auto">
            <Table columns={['Bidang', 'Uraian', 'Sumber Dana', 'Rencana', 'Realisasi', 'Selisih']}>
              {rekap.map((r) => {
                const over = Number(r.selisih) < 0
                return (
                  <Tr key={r.item_id}>
                    <Td className="text-xs">{r.bidang}</Td>
                    <Td>{r.uraian}</Td>
                    <Td className="text-xs">{r.sumber_dana}</Td>
                    <Td>{formatRupiah(r.jumlah_rencana)}</Td>
                    <Td>{formatRupiah(r.jumlah_realisasi)}</Td>
                    <Td><Badge color={over ? 'danger' : 'success'}>{over ? `Lebih ${formatRupiah(Math.abs(r.selisih))}` : formatRupiah(r.selisih)}</Badge></Td>
                  </Tr>
                )
              })}
            </Table>
          </div>
        )}
      </SectionCard>
    </div>
  )
}
