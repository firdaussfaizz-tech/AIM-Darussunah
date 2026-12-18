import { useEffect, useState, useCallback, useMemo } from 'react'
import {
  Plus, Pencil, Trash2, ShieldAlert, ClipboardList, Send, CheckCircle2, RotateCcw,
  ArrowDownCircle, ArrowUpCircle, FileBarChart, Banknote,
} from 'lucide-react'
import { useParams, Navigate } from 'react-router-dom'
import { supabase } from '../../lib/supabaseClient'
import { useAuth } from '../../context/AuthContext'
import { PageHeader, SectionCard, Button, Badge, Table, Tr, Td, Modal, Input, Select, Textarea, EmptyState, FullPageSpinner, StatCard } from '../../components/ui'
import { formatRupiah, formatDate } from '../../lib/format'
import { KEUANGAN_AREAS, KEUANGAN_DEFAULT } from '../../lib/keuangan'
import {
  SUMBER, grupDana, siklusDana, opsiPeriode, namaPeriode,
  STATUS_ANGGARAN, STATUS_ANGGARAN_BADGE, alokasiBos, totalPendapatan, totalBelanja, pagu,
  num, jmlItem, cekKepatuhan, cekLarangan, grupAnggaran, akunKomp, namaAkun, namaKomp, snpKomp, SNP_LIST, KOMP,
  AKUN, AKUN_BELANJA, AKUN_PENDAPATAN, BULAN_PENDEK,
} from '../../lib/keuanganAnggaran'
import {
  KODE_JURNAL, GRUP_KAS, JENIS_KAS, AKUN_KAS, saldoKasSet, bukuKasBulan, bukuPajakBulan,
  STATUS_AJUAN, STATUS_AJUAN_BADGE, BUKTI_BELANJA, PAJAK_JENIS, SUMBER_MODUL, REF_JURNAL,
} from '../../lib/keuanganBukuKas'
import { useUnitFilter, unitToSchoolId, hariIniISO, ModalShell, errMsg } from './keuShared'
import { ARKAS_BOS_AKTIF, arkasByKode, kategoriRekening } from '../../lib/arkasKode'
import KeuDashboard from './KeuDashboard'
import KeuLaporan from './KeuLaporan'
import KeuPiutang from './KeuPiutang'
import KeuPajakAset from './KeuPajakAset'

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

  // Sinkron ringan sekali per sesi/hari: mengakui tagihan SPP yang baru jatuh
  // bulan & mengulang integrasi yang gagal (selain jadwal harian di server).
  useEffect(() => {
    if (authLoading) return
    const k = `keu-sinkron-${new Date().toISOString().slice(0, 10)}`
    try { if (sessionStorage.getItem(k)) return; sessionStorage.setItem(k, '1') } catch { /* abaikan */ }
    supabase.rpc('keu_sinkron_sekarang').then(() => {}, () => {})
  }, [authLoading])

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
  // Tindakan khusus Pengurus Yayasan (minta revisi / batalkan RKAS, pembukaan buku).
  const isYayasan = hasFullAccess

  return (
    <div>
      <PageHeader title={`Manajemen Keuangan — ${active.label}`} description="RKAS, pengajuan belanja, buku kas, piutang, pajak & aset, dan laporan — terintegrasi otomatis dengan SPP, Uang Pangkal, DKA/Sarpras, dan Penggajian." />

      {active.kind === 'live-dashboard' && <KeuDashboard canSeeAllUnits={canSeeAllUnits} mySchools={mySchools} isYayasan={isYayasan} canDecide={canDecide} />}
      {active.kind === 'live-rkas' && <AnggaranTab canSeeAllUnits={canSeeAllUnits} canDecide={canDecide} isYayasan={isYayasan} mySchools={mySchools} />}
      {active.kind === 'live-pengajuan' && <PengajuanTab canSeeAllUnits={canSeeAllUnits} canDecide={canDecide} mySchools={mySchools} />}
      {active.kind === 'live-buku-kas' && <BukuKasTab canSeeAllUnits={canSeeAllUnits} canDecide={canDecide} mySchools={mySchools} />}
      {active.kind === 'live-pemantauan-bos' && <PemantauanBosTab />}
      {active.kind === 'live-piutang' && <KeuPiutang canSeeAllUnits={canSeeAllUnits} mySchools={mySchools} />}
      {active.kind === 'live-pajak-aset' && <KeuPajakAset canSeeAllUnits={canSeeAllUnits} canDecide={canDecide} mySchools={mySchools} />}
      {active.kind === 'live-laporan' && <KeuLaporan canSeeAllUnits={canSeeAllUnits} mySchools={mySchools} />}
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
function AnggaranTab({ canSeeAllUnits, canDecide, isYayasan, mySchools }) {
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
        <AnggaranDetail key={`${unit}-${sumber}-${periode}`} unit={unit} unitLabel={unitLabel} sumber={sumber} periode={periode} siklus={siklus} canDecide={canDecide} isYayasan={isYayasan} managesUnit={managesUnit} />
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
      // satu baris per unit: versi tertinggi yang masih berlaku (bukan dibatalkan); bila semua dibatalkan, tampilkan yang terakhir
      const by = new Map()
      for (const a of (data || [])) { const key = a.school_id || 'YYS'; if (!by.has(key)) by.set(key, []); by.get(key).push(a) }
      const out = [...by.values()].map((vs) => vs.find((v) => v.status !== 'dibatalkan') || vs[0])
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

function AnggaranDetail({ unit, unitLabel, sumber, periode, siklus, canDecide, isYayasan, managesUnit }) {
  const schoolId = unitToSchoolId(unit)
  const [a, setA] = useState(null)
  const [belanja, setBelanja] = useState([])
  const [pendapatan, setPendapatan] = useState([])
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [info, setInfo] = useState('')
  const [versiAktif, setVersiAktif] = useState(null)
  const [belanjaOpen, setBelanjaOpen] = useState(false)
  const [editBelanja, setEditBelanja] = useState(null)
  const [pendapatanOpen, setPendapatanOpen] = useState(false)
  const [editPendapatan, setEditPendapatan] = useState(null)
  const bos = grupDana(sumber) === 'BOS'

  const load = useCallback(async () => {
    setLoading(true); setError('')
    let q = supabase.from('keu_anggaran').select('*').eq('sumber', sumber).eq('periode', periode).neq('status', 'diganti')
    q = schoolId === null ? q.is('school_id', null) : q.eq('school_id', schoolId)
    const { data: semua } = await q.order('versi', { ascending: false })
    // tampilkan versi tertinggi yang masih berlaku; draf revisi yang dibatalkan tidak menutupi versi disahkan
    const head = (semua || []).find((x) => x.status !== 'dibatalkan') || (semua || [])[0] || null
    setVersiAktif((semua || []).find((x) => x.status === 'disahkan' && head && x.id !== head.id) || null)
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
    let qv = supabase.from('keu_anggaran').select('versi').eq('sumber', sumber).eq('periode', periode)
    qv = schoolId === null ? qv.is('school_id', null) : qv.eq('school_id', schoolId)
    const { data: vs } = await qv.order('versi', { ascending: false }).limit(1)
    const { error: err } = await supabase.from('keu_anggaran').insert({ school_id: schoolId, sumber, siklus, periode, tahun_ajaran_id: taId, status: 'draf', versi: (vs?.[0]?.versi || 0) + 1 })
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

  const aksi = async (rpc, args, perluAlasan, pesanOk) => {
    let ket = null
    if (perluAlasan) { ket = window.prompt(perluAlasan); if (ket === null) return; if (!ket.trim()) { setError('Alasan wajib diisi.'); return } }
    setBusy(true); setError(''); setInfo('')
    const { data, error: err } = await supabase.rpc(rpc, { p_id: a.id, ...args, ...(ket !== null ? { p_ket: ket } : {}) })
    setBusy(false)
    if (err) { setError(errMsg(err)); return }
    if (pesanOk) setInfo(typeof pesanOk === 'function' ? pesanOk(data) : pesanOk)
    load()
  }
  const batalkan = () => {
    if (!window.confirm(a.status === 'disahkan'
      ? 'Batalkan RKAS yang sudah disahkan? Hanya dapat dilakukan bila belum ada realisasi/uang muka. Semua pengajuan yang belum dibayar ikut dibatalkan.'
      : 'Batalkan anggaran ini? Pengajuan terkait yang belum dibayar ikut dibatalkan.')) return
    aksi('keu_anggaran_batalkan', null, 'Alasan pembatalan:', 'Anggaran dibatalkan.')
  }

  const hapusBelanja = async (row) => { if (!window.confirm('Hapus rincian ini?')) return; await supabase.from('keu_anggaran_belanja').delete().eq('id', row.id); load() }
  const hapusPendapatan = async (row) => { if (!window.confirm('Hapus rincian pendapatan ini?')) return; await supabase.from('keu_anggaran_pendapatan').delete().eq('id', row.id); load() }

  if (loading) return <FullPageSpinner />

  if (!a || (a.status === 'dibatalkan' && !versiAktif)) {
    return (
      <SectionCard title={`${unitLabel} · ${SUMBER[sumber].nama}`} description={namaPeriode(periode)}>
        {a?.status === 'dibatalkan' && <p className="mb-3 rounded-md bg-[var(--color-danger-soft)] px-3 py-2 text-sm text-[var(--color-danger)]">Anggaran versi {a.versi} <b>dibatalkan Yayasan</b>{a.batal_ket ? `: ${a.batal_ket}` : ''}. Susun anggaran baru bila diperlukan.</p>}
        <EmptyState icon={ClipboardList} title={a ? 'Anggaran dibatalkan' : 'Belum ada anggaran'} description={a ? 'Susun draf anggaran baru untuk periode ini.' : `Belum ada anggaran ${SUMBER[sumber].nama} untuk ${namaPeriode(periode)} di unit ini.`}
          action={managesUnit ? <Button onClick={buatDraf} disabled={busy}><Plus className="h-4 w-4" /> {a ? 'Susun Anggaran Baru' : 'Buat Draf Anggaran'}</Button> : null} />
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
          {a.status === 'disahkan' && isYayasan && !a.revisi_diminta && <Button variant="outline" onClick={() => aksi('keu_anggaran_minta_revisi', { p_aktif: true }, 'Pesan permintaan revisi untuk unit:', 'Permintaan revisi dikirim ke unit.')} disabled={busy}><Send className="h-4 w-4" /> Minta Revisi</Button>}
          {a.status === 'disahkan' && isYayasan && a.revisi_diminta && <Button variant="outline" onClick={() => aksi('keu_anggaran_minta_revisi', { p_aktif: false, p_ket: 'dicabut' }, null, 'Permintaan revisi dicabut.')} disabled={busy}>Cabut Permintaan Revisi</Button>}
          {a.status === 'disahkan' && (isYayasan || (managesUnit && a.revisi_diminta)) && <Button variant="outline" onClick={() => aksi('keu_anggaran_revisi', null, 'Alasan revisi anggaran:', (r) => `Draf revisi versi ${r?.versi || ''} dibuat.`)} disabled={busy}><RotateCcw className="h-4 w-4" /> {isYayasan && !a.revisi_diminta ? 'Revisi Langsung' : 'Buat Revisi'}</Button>}
          {isYayasan && !['diganti', 'dibatalkan'].includes(a.status) && <Button variant="outline" onClick={batalkan} disabled={busy}><Trash2 className="h-4 w-4" /> Batalkan</Button>}
        </div>
      </div>
      {error && <p className="rounded-md bg-[var(--color-danger-soft)] px-3 py-2 text-sm text-[var(--color-danger)]">{error}</p>}
      {info && <p className="rounded-md bg-[var(--color-success-soft)] px-3 py-2 text-sm text-[var(--color-success)]">{info}</p>}
      {a.status === 'disahkan' && a.revisi_diminta && <p className="rounded-md bg-[var(--color-navy-50)] px-3 py-2 text-sm text-[var(--color-ink)]"><b>Yayasan meminta revisi</b>{a.revisi_ket ? `: “${a.revisi_ket}”` : ''}. {managesUnit && !isYayasan ? 'Klik "Buat Revisi" untuk menyusun versi baru.' : ''}</p>}
      {a.status === 'disahkan' && !a.revisi_diminta && managesUnit && !isYayasan && <p className="text-xs text-[var(--color-ink-soft)]">RKAS disahkan terkunci. Revisi hanya dapat dibuat bila Yayasan memintanya (atau Yayasan merevisi langsung).</p>}
      {a.status !== 'disahkan' && versiAktif && <p className="rounded-md bg-[var(--color-navy-50)] px-3 py-2 text-sm text-[var(--color-ink)]">Ini draf <b>revisi versi {a.versi}</b>. Versi {versiAktif.versi} tetap berlaku sampai revisi ini disahkan; saat disahkan, pengajuan yang belum dibayar atas versi lama dibatalkan otomatis dan dapat diajukan ulang.</p>}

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
      <SectionCard title={bos ? 'Rincian Belanja per Komponen BOS' : 'Rincian Belanja per Program'} description={bos ? 'Setiap rincian memakai Kode Kegiatan ARKAS (Kode Referensi ARKAS 4, TA 2026) — kode menentukan komponen a–l (Pasal 42 ayat 1 Permendikdasmen 8/2026) dan SNP.' : 'Program belanja dana pendidikan / yayasan.'} actions={bisaUbah ? <div className="flex gap-2">
        {schoolId !== null && <Button size="sm" variant="outline" disabled={busy} onClick={() => aksi('keu_anggaran_tarik_dka', null, null, (n) => (n ? `${n} rincian ditarik dari DKA Sarpras (usulan disahkan). Sesuaikan komponen/bulan bila perlu.` : 'Tidak ada usulan DKA disahkan yang belum ditarik untuk sumber dana & tahun ini.'))}>Tarik dari DKA</Button>}
        <Button size="sm" variant="outline" onClick={() => { setEditBelanja(null); setBelanjaOpen(true) }}><Plus className="h-4 w-4" /> Tambah</Button></div> : null}>
        {belanja.length === 0 ? <EmptyState icon={ArrowUpCircle} title="Belum ada rincian belanja" /> : (
          <div className="flex flex-col gap-4">
            {kelompok.filter((g) => g.items.length).map(({ k, items }) => (
              <div key={k.id}>
                <div className="mb-1 flex items-center justify-between border-b border-[var(--color-border)] pb-1">
                  <p className="text-[13px] font-semibold text-[var(--color-ink)]">{bos ? `${k.id}. ` : `${k.id} · `}{k.nama}{bos && items.some((i) => !i.kode_keg) ? <span className="ml-2"><Badge color="danger">{items.filter((i) => !i.kode_keg).length} belum berkode ARKAS</Badge></span> : null}</p>
                  <p className="text-[13px] font-semibold text-[var(--color-navy)]">{formatRupiah(items.reduce((s, i) => s + jmlItem(i), 0))}</p>
                </div>
                <Table columns={['Uraian', 'Volume', 'Harga', 'Jumlah', bisaUbah ? '' : null].filter((c) => c !== null)}>
                  {items.map((i) => (
                    <Tr key={i.id}>
                      <Td>{bos && (i.kode_keg ? <span className="mr-1.5 font-mono text-[12px] font-semibold text-[var(--color-navy)]">{i.kode_keg}</span> : <span className="mr-1.5"><Badge color="danger">belum berkode</Badge></span>)}{i.uraian}{i.buku && <Badge color="navy">buku</Badge>}{i.dka_usulan_item_id && <Badge color="gold">DKA</Badge>}{cekLarangan(`${i.uraian} ${i.kegiatan || ''}`) && <span title={cekLarangan(`${i.uraian} ${i.kegiatan || ''}`)} className="ml-1 text-[var(--color-danger)]">⚠</span>}
                        {bos && i.kegiatan && i.kegiatan.toLowerCase() !== String(i.uraian || '').toLowerCase() && <span className="block text-[11px] text-[var(--color-ink-soft)]">ARKAS: {i.kegiatan}</span>}
                        <span className="block text-[11px] text-[var(--color-ink-soft)]">{bos && i.akun ? `${kategoriRekening(i.akun)} · ` : ''}{i.akun ? namaAkun(i.akun) : ''}{i.snp ? ` · SNP ${i.snp}` : ''}</span></Td>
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
  const [cari, setCari] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    if (open) setF(editing ? { ...editing, bulan: editing.bulan || [], snp: editing.snp || snpKomp(editing.komp) }
      : bos ? { komp: '', akun: '', snp: '', uraian: '', vol: 1, satuan: '', harga: 0, bulan: [], buku: false, kegiatan: '', kode_keg: '' }
        : { komp: opsiKomp[0].id, akun: opsiKomp[0].akun, snp: '', uraian: '', vol: 1, satuan: '', harga: 0, bulan: [], buku: false, kegiatan: '' })
    setCari(''); setError('')
  }, [open, editing]) // eslint-disable-line react-hooks/exhaustive-deps
  const daftar = useMemo(() => {
    const q = cari.trim().toLowerCase()
    const xs = q ? ARKAS_BOS_AKTIF.filter((x) => x.kode.includes(q) || x.uraian.toLowerCase().includes(q) || x.komponen.toLowerCase().includes(q)) : ARKAS_BOS_AKTIF
    const g = []
    for (const x of xs) { let k = g.find((y) => y.komp === x.komp); if (!k) { k = { komp: x.komp, nama: x.komponen, list: [] }; g.push(k) } k.list.push(x) }
    return g.sort((a, b) => (a.komp < b.komp ? -1 : 1))
  }, [cari])
  if (!open) return null
  const set = (k, v) => setF((s) => ({ ...s, [k]: v }))
  const pilihKomp = (id) => setF((s) => ({ ...s, komp: id, akun: akunKomp(sumber, id), snp: snpKomp(id) }))
  const arkas = bos ? arkasByKode(f.kode_keg) : null
  const pilihKode = (kode) => {
    const x = arkasByKode(kode)
    if (!x) { setF((s) => ({ ...s, kode_keg: '' })); return }
    setF((s) => ({
      ...s, kode_keg: x.kode, komp: x.komp, kegiatan: x.uraian,
      snp: x.snpOpsi.includes(s.snp) ? s.snp : (x.snp || s.snp || ''),
      akun: (s.kode_keg && s.akun && s.akun !== (arkasByKode(s.kode_keg)?.akun || akunKomp(sumber, arkasByKode(s.kode_keg)?.komp))) ? s.akun : (x.akun || akunKomp(sumber, x.komp)),
      uraian: s.uraian?.trim() ? s.uraian : x.uraian,
      buku: x.buku || (x.komp === 'b' ? s.buku : false),
    }))
  }
  const peringatan = cekLarangan(`${f.uraian || ''} ${f.kegiatan || ''}`)

  const simpan = async () => {
    if (bos && !f.kode_keg) { setError('Pilih Kode Kegiatan ARKAS.'); return }
    if (!f.uraian?.trim()) { setError('Uraian wajib diisi.'); return }
    if (bos && !f.snp) { setError('Pilih SNP untuk kegiatan ini.'); return }
    setSaving(true); setError('')
    const payload = { anggaran_id: anggaran.id, komp: f.komp, akun: f.akun || null, snp: f.snp || null, uraian: f.uraian.trim(), kegiatan: f.kegiatan || null, vol: Number(f.vol) || 0, satuan: f.satuan || null, harga: Number(f.harga) || 0, bulan: f.bulan || [], buku: !!f.buku }
    if (bos) payload.kode_keg = f.kode_keg
    const { error: err } = editing ? await supabase.from('keu_anggaran_belanja').update(payload).eq('id', editing.id) : await supabase.from('keu_anggaran_belanja').insert(payload)
    setSaving(false)
    if (err) { setError(errMsg(err)); return }
    onSaved()
  }

  return (
    <Modal open={open} onClose={onClose} title={editing ? 'Ubah Rincian Belanja' : 'Tambah Rincian Belanja'} width="max-w-2xl">
      <div className="flex flex-col gap-3">
        {bos ? (
          <div className="flex flex-col gap-2 rounded-md border border-[var(--color-border)] p-3">
            <p className="text-[13px] font-medium text-[var(--color-ink)]">Kode Kegiatan ARKAS <span className="font-normal text-[var(--color-ink-soft)]">— menentukan komponen & SNP</span></p>
            {editing && !editing.kode_keg && !f.kode_keg && <p className="text-xs text-[var(--color-danger)]">Rincian ini belum berkode ARKAS — pilih kode yang sesuai.</p>}
            <Input placeholder="Cari kode atau kegiatan, mis. 03.03.19 / lomba / laptop / honor" value={cari} onChange={(e) => setCari(e.target.value)} />
            <Select value={f.kode_keg || ''} onChange={(e) => pilihKode(e.target.value)}>
              <option value="">— pilih kegiatan ARKAS —</option>
              {f.kode_keg && !daftar.some((g) => g.list.some((x) => x.kode === f.kode_keg)) && arkas && <option value={arkas.kode}>{arkas.kode} · {arkas.uraian}</option>}
              {daftar.map((g) => (
                <optgroup key={g.komp} label={`${g.komp}. ${g.nama}`}>
                  {g.list.map((x) => <option key={x.kode} value={x.kode}>{x.kode} · {x.uraian}</option>)}
                </optgroup>
              ))}
            </Select>
            {arkas && (
              <div className="grid gap-1 text-[12px] text-[var(--color-ink-soft)] sm:grid-cols-2">
                <p>Komponen: <b className="text-[var(--color-ink)]">{arkas.komp}. {namaKomp(sumber, arkas.komp)}</b></p>
                <p>Rekening belanja: <b className="text-[var(--color-ink)]">{kategoriRekening(f.akun) || '—'}</b></p>
              </div>
            )}
            {arkas && (arkas.snpOpsi.length !== 1) && (
              <Select label={arkas.snpOpsi.length > 1 ? 'SNP (kegiatan ini boleh dua SNP)' : 'SNP (tidak ditetapkan di ARKAS — pilih)'} value={f.snp || ''} onChange={(e) => set('snp', e.target.value)}>
                <option value="">— pilih —</option>
                {(arkas.snpOpsi.length > 1 ? arkas.snpOpsi : SNP_LIST).map((x) => <option key={x} value={x}>Standar {x}</option>)}
              </Select>
            )}
            {arkas && arkas.snpOpsi.length === 1 && <p className="text-[12px] text-[var(--color-ink-soft)]">SNP: <b className="text-[var(--color-ink)]">Standar {arkas.snp}</b></p>}
          </div>
        ) : (
          <Select label="Program" value={f.komp} onChange={(e) => pilihKomp(e.target.value)}>
            {opsiKomp.map((k) => <option key={k.id} value={k.id}>{k.id} · {k.nama}</option>)}
          </Select>
        )}
        <Select label="Akun (bagan akun)" value={f.akun || ''} onChange={(e) => set('akun', e.target.value)}>
          <option value="">— pilih —</option>
          {AKUN_BELANJA.map((ak) => <option key={ak.kode} value={ak.kode}>{ak.kode} {ak.nama}{bos ? ` — ${kategoriRekening(ak.kode)}` : ''}</option>)}
        </Select>
        <Input label="Uraian rincian" value={f.uraian || ''} onChange={(e) => set('uraian', e.target.value)} placeholder={bos ? 'Otomatis dari kegiatan ARKAS; boleh diperinci' : 'mis. Buku teks utama kurikulum'} />
        {peringatan && <p className="rounded-md bg-[var(--color-danger-soft)] px-3 py-2 text-xs text-[var(--color-danger)]">⚠ Perhatikan larangan BOS: {peringatan} (Pasal 66 ayat 1).</p>}
        <div className="grid grid-cols-3 gap-3">
          <Input label="Volume" type="number" value={f.vol ?? ''} onChange={(e) => set('vol', e.target.value)} />
          <Input label="Satuan" value={f.satuan || ''} onChange={(e) => set('satuan', e.target.value)} placeholder="paket/bulan/kali" />
          <Input label="Harga satuan (Rp)" type="number" value={f.harga ?? ''} onChange={(e) => set('harga', e.target.value)} />
        </div>
        {bos && f.komp === 'b' && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={!!f.buku} disabled={!!arkas?.buku} onChange={(e) => set('buku', e.target.checked)} /> Termasuk penyediaan <b>buku</b> (dihitung pada batas minimal 10%){arkas?.buku ? ' — otomatis dari kode' : ''}</label>}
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
// TAB: BUKU KAS & JURNAL (double entry)
// Semua uang bergerak lewat jurnal seimbang. Saldo awal, penerimaan,
// pemindahan antar-rekening, jurnal umum, dan koreksi (jurnal balik).
// Integrasi otomatis (pengadaan/penggajian/SPP) menyusul pada fase integrasi.
// =========================================================================
function BukuKasTab({ canSeeAllUnits, canDecide, mySchools }) {
  const { schools } = useUnitFilter(canSeeAllUnits, mySchools)
  const [unit, setUnit] = useState(canSeeAllUnits ? '' : (mySchools[0]?.id || ''))
  const [grup, setGrup] = useState('BOS')
  const now = new Date()
  const [bulan, setBulan] = useState(`${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`)
  useEffect(() => { if (unit === 'YYS' && grup === 'BOS') setGrup('PEND') }, [unit, grup])
  const unitOptions = useMemo(() => {
    const base = (schools || []).map((s) => ({ id: s.id, label: `${s.jenjang} — ${s.nama}` }))
    return canSeeAllUnits ? [...base, { id: 'YYS', label: 'Yayasan (pusat)' }] : base
  }, [schools, canSeeAllUnits])
  const managesUnit = (unit === 'YYS' ? canDecide : mySchools.some((s) => s.id === unit)) || canDecide
  const unitLabel = unitOptions.find((u) => u.id === unit)?.label || 'Yayasan'
  const grupOpts = unit === 'YYS' ? ['PEND', 'TRK'] : ['BOS', 'PEND', 'TRK']

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-end gap-2">
        <Select label="Unit" containerClassName="w-56" value={unit} onChange={(e) => setUnit(e.target.value)}>
          {canSeeAllUnits && <option value="">— Pilih unit —</option>}
          {unitOptions.map((u) => <option key={u.id} value={u.id}>{u.label}</option>)}
        </Select>
        <Select label="Sumber dana" containerClassName="w-44" value={grup} onChange={(e) => setGrup(e.target.value)}>
          {grupOpts.map((g) => <option key={g} value={g}>{GRUP_KAS[g]}</option>)}
        </Select>
        <Input label="Bulan" type="month" containerClassName="w-44" value={bulan} onChange={(e) => setBulan(e.target.value)} />
      </div>
      {canSeeAllUnits && !unit ? (
        <p className="text-sm text-[var(--color-ink-soft)]">Pilih unit lebih dulu.</p>
      ) : (
        <BukuKasUnit key={`${unit}-${grup}`} unit={unit} unitLabel={unitLabel} grup={grup} bulan={bulan} managesUnit={managesUnit} canDecide={canDecide} />
      )}
    </div>
  )
}

function BukuKasUnit({ unit, unitLabel, grup, bulan, managesUnit, canDecide }) {
  const schoolId = unitToSchoolId(unit)
  const [kas, setKas] = useState([])
  const [kasGrup, setKasGrup] = useState([])
  const [jurnals, setJurnals] = useState([])
  const [tutup, setTutup] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [view, setView] = useState('bku')
  const [modal, setModal] = useState(null) // 'rekening'|'saldoAwal'|'terima'|'pindah'|'jurnal'|'tutup'
  const [arg, setArg] = useState(null)

  const load = useCallback(async () => {
    setLoading(true); setError('')
    const base = supabase.from('keu_kas').select('*').eq('grup', grup)
    const qk = schoolId === null ? base.is('school_id', null) : base.eq('school_id', schoolId)
    const qj = supabase.from('keu_jurnal').select('*, keu_jurnal_baris(*)').eq('grup', grup)
    const qjj = schoolId === null ? qj.is('school_id', null) : qj.eq('school_id', schoolId)
    const tid = `${(schoolId || 'YYS').toString().slice(0, 8)}-${grup}-${bulan}`
    const [{ data: k }, { data: kg }, { data: j }, { data: t }] = await Promise.all([
      qk.order('jenis'), supabase.from('keu_kas').select('*').eq('grup', grup).order('jenis'),
      qjj.order('tgl'), supabase.from('keu_tutup').select('*').eq('id', tid).maybeSingle(),
    ])
    setKas(k || []); setKasGrup(kg || []); setJurnals(j || []); setTutup(t && !t.dibuka ? t : null)
    setLoading(false)
  }, [schoolId, grup, bulan])
  useEffect(() => { load() }, [load])

  const saldoKas = (id) => saldoKasSet(jurnals, new Set([id]))
  const punyaSaldoAwal = (id) => jurnals.some((j) => j.kode === 'SA' && !j.balik_id && (j.keu_jurnal_baris || []).some((b) => b.kas_id === id))
  const semuaKasIds = useMemo(() => new Set(kas.map((x) => x.id)), [kas])

  const rpc = async (fn, args, after) => {
    setError('')
    const { error: err } = await supabase.rpc(fn, args)
    if (err) { setError(errMsg(err)); return false }
    if (after) after()
    load(); return true
  }
  const hapusRekening = async (w) => {
    if (!window.confirm(`Hapus rekening "${w.nama}"? Hanya rekening tanpa transaksi (termasuk saldo awal) yang dapat dihapus.`)) return
    setError('')
    const { error: err } = await supabase.from('keu_kas').delete().eq('id', w.id)
    if (err) { setError('Rekening tidak dapat dihapus karena sudah dipakai pada jurnal atau saldo awal. Koreksi/kosongkan transaksinya lebih dulu.'); return }
    load()
  }
  const jadikanUtama = async (w) => {
    setError('')
    let q = supabase.from('keu_kas').update({ utama: false }).eq('grup', grup)
    q = schoolId === null ? q.is('school_id', null) : q.eq('school_id', schoolId)
    const { error: e1 } = await q
    const { error: e2 } = e1 ? { error: e1 } : await supabase.from('keu_kas').update({ utama: true }).eq('id', w.id)
    if (e2) { setError(errMsg(e2)); return }
    load()
  }
  const koreksi = async (row) => {
    const ket = window.prompt('Alasan koreksi (jurnal balik):'); if (ket === null) return
    if (!ket.trim()) { setError('Alasan wajib diisi.'); return }
    rpc('keu_balik', { p_id: row.id, p_tgl: new Date().toISOString().slice(0, 10), p_ket: ket })
  }

  if (loading) return <FullPageSpinner />
  const terkunci = !!tutup
  const buku = view === 'pajak' ? null : bukuKasBulan(jurnals, view === 'bku' ? semuaKasIds : new Set(kas.filter((x) => x.jenis === (view === 'bank' ? 'Bank' : 'Tunai')).map((x) => x.id)), bulan)
  const pajak = view === 'pajak' ? bukuPajakBulan(jurnals, bulan) : null
  const totalSaldo = kas.reduce((s, x) => s + saldoKas(x.id), 0)

  return (
    <div className="flex flex-col gap-5">
      {error && <p className="rounded-md bg-[var(--color-danger-soft)] px-3 py-2 text-sm text-[var(--color-danger)]">{error}</p>}
      {terkunci && <p className="rounded-md bg-[var(--color-navy-50)] px-3 py-2 text-sm text-[var(--color-ink)]">🔒 Buku {GRUP_KAS[grup]} {unitLabel} bulan {bulan} sudah ditutup. Transaksi bertanggal bulan ini terkunci.</p>}

      {/* Rekening */}
      <SectionCard title="Rekening Kas" description={`${unitLabel} · ${GRUP_KAS[grup]}. Saldo dihitung dari jurnal.${grup === 'PEND' ? ' Pembayaran SPP/Uang Pangkal (termasuk Midtrans) otomatis masuk ke rekening Utama.' : ''}`}
        actions={managesUnit ? <Button size="sm" variant="outline" onClick={() => { setArg(null); setModal('rekening') }}><Plus className="h-4 w-4" /> Rekening</Button> : null}>
        {kas.length === 0 ? <EmptyState icon={Banknote} title="Belum ada rekening" description="Tambah rekening bank/tunai untuk sumber dana ini." /> : (
          <Table columns={['Rekening', 'Jenis', 'Saldo', managesUnit ? '' : null].filter((c) => c !== null)}>
            {kas.map((w) => (
              <Tr key={w.id}>
                <Td className="font-medium">{w.nama}{w.utama && <span className="ml-2"><Badge color="gold">Utama</Badge></span>}</Td>
                <Td><Badge color={w.jenis === 'Bank' ? 'navy' : 'neutral'}>{w.jenis}</Badge></Td>
                <Td className="font-medium">{formatRupiah(saldoKas(w.id))}</Td>
                {managesUnit && <Td className="text-right"><div className="flex items-center justify-end gap-1.5">
                  {!w.utama && grup !== 'BOS' && <Button size="sm" variant="outline" onClick={() => jadikanUtama(w)} title="Rekening penampung otomatis pembayaran SPP/Uang Pangkal">Jadikan Utama</Button>}
                  {!punyaSaldoAwal(w.id) && <Button size="sm" variant="outline" onClick={() => { setArg(w); setModal('saldoAwal') }}>Saldo Awal</Button>}
                  <button onClick={() => hapusRekening(w)} title="Hapus rekening" className="text-[var(--color-ink-soft)] hover:text-[var(--color-danger)]"><Trash2 className="h-4 w-4" /></button>
                </div></Td>}
              </Tr>
            ))}
          </Table>
        )}
        <div className="mt-3 flex items-center justify-between border-t border-[var(--color-border)] pt-3">
          <span className="text-sm text-[var(--color-ink-soft)]">Total saldo kas</span>
          <span className="font-[family-name:var(--font-display)] text-[18px] font-semibold text-[var(--color-navy)]">{formatRupiah(totalSaldo)}</span>
        </div>
      </SectionCard>

      {/* Transaksi */}
      {managesUnit && (
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => setModal('terima')} disabled={!kas.length}><ArrowDownCircle className="h-4 w-4" /> Penerimaan</Button>
          <Button variant="outline" onClick={() => setModal('pindah')} disabled={kas.length < 1}><RotateCcw className="h-4 w-4" /> Pindah Kas</Button>
          <Button variant="outline" onClick={() => setModal('jurnal')} disabled={!kas.length}><FileBarChart className="h-4 w-4" /> Jurnal Umum</Button>
          {canDecide && !terkunci && <Button variant="outline" onClick={() => setModal('tutup')} disabled={!kas.length}><CheckCircle2 className="h-4 w-4" /> Tutup Bulan {bulan}</Button>}
          {canDecide && terkunci && <Button variant="outline" onClick={() => { const ket = window.prompt('Alasan membuka kembali buku:'); if (ket && ket.trim()) rpc('keu_tutup_buka', { p_id: tutup.id, p_ket: ket }) }}><RotateCcw className="h-4 w-4" /> Buka Kembali</Button>}
        </div>
      )}

      {/* Buku kas */}
      <SectionCard title="Buku Kas" description={`Bulan ${bulan}. Buku Kas Umum mencatat seluruh pergerakan kas; pembantu menyaring per jenis / pajak.`}>
        <div className="mb-3 flex flex-wrap gap-1">
          {[['bku', 'Umum (BKU)'], ['tunai', 'Pembantu Tunai'], ['bank', 'Pembantu Bank'], ['pajak', 'Pembantu Pajak']].map(([v, l]) => (
            <button key={v} onClick={() => setView(v)} className={`rounded-md px-3 py-1.5 text-[13px] font-medium ${view === v ? 'bg-[var(--color-navy)] text-white' : 'bg-[var(--color-paper)] text-[var(--color-ink-soft)]'}`}>{l}</button>
          ))}
        </div>
        {pajak ? (
          <Table columns={['Tanggal', 'No.', 'Uraian', 'Dipotong', 'Disetor', 'Saldo']}>
            <Tr><Td colSpan={5} className="font-medium">Saldo awal bulan</Td><Td className="font-medium">{formatRupiah(pajak.saldoAwal)}</Td></Tr>
            {pajak.baris.map((r) => <Tr key={r.id}><Td>{formatDate(r.tgl)}</Td><Td className="text-xs">{r.no}</Td><Td>{r.uraian}</Td><Td>{r.potong ? formatRupiah(r.potong) : ''}</Td><Td>{r.setor ? formatRupiah(r.setor) : ''}</Td><Td>{formatRupiah(r.saldo)}</Td></Tr>)}
            <Tr><Td colSpan={5} className="font-semibold">Saldo akhir (pajak belum disetor)</Td><Td className="font-semibold">{formatRupiah(pajak.saldoAkhir)}</Td></Tr>
          </Table>
        ) : (
          <Table columns={['Tanggal', 'No.', 'Uraian', 'Masuk', 'Keluar', 'Saldo', managesUnit ? '' : null].filter((c) => c !== null)}>
            <Tr><Td colSpan={5} className="font-medium">Saldo awal bulan</Td><Td className="font-medium">{formatRupiah(buku.saldoAwal)}</Td>{managesUnit && <Td />}</Tr>
            {buku.baris.length === 0 ? (
              <Tr><Td colSpan={managesUnit ? 7 : 6} className="py-6 text-center text-[var(--color-ink-soft)]">Belum ada transaksi kas pada bulan ini.</Td></Tr>
            ) : buku.baris.map((r) => (
              <Tr key={r.id}>
                <Td>{formatDate(r.tgl)}</Td>
                <Td className="text-xs">{r.no}<span className="block text-[10px] text-[var(--color-ink-soft)]">{KODE_JURNAL[r.kode] || r.kode}</span></Td>
                <Td>{r.uraian}{r.ref && <span className="block text-[10px] text-[var(--color-ink-soft)]">Otomatis · {REF_JURNAL[r.ref] || r.ref}</span>}</Td>
                <Td className="text-[var(--color-success)]">{r.masuk ? formatRupiah(r.masuk) : ''}</Td>
                <Td className="text-[var(--color-danger)]">{r.keluar ? formatRupiah(r.keluar) : ''}</Td>
                <Td className="font-medium">{formatRupiah(r.saldo)}</Td>
                {managesUnit && <Td className="text-right">{r.balikable && !terkunci && <button onClick={() => koreksi(r)} title="Koreksi (jurnal balik)" className="text-[var(--color-ink-soft)] hover:text-[var(--color-danger)]"><RotateCcw className="h-4 w-4" /></button>}</Td>}
              </Tr>
            ))}
            <Tr><Td colSpan={3} className="font-semibold">Jumlah & saldo akhir</Td><Td className="font-semibold text-[var(--color-success)]">{formatRupiah(buku.masuk)}</Td><Td className="font-semibold text-[var(--color-danger)]">{formatRupiah(buku.keluar)}</Td><Td className="font-semibold">{formatRupiah(buku.saldoAkhir)}</Td>{managesUnit && <Td />}</Tr>
          </Table>
        )}
      </SectionCard>

      {modal === 'rekening' && <RekeningModal schoolId={schoolId} grup={grup} onClose={() => setModal(null)} onSaved={() => { setModal(null); load() }} />}
      {modal === 'saldoAwal' && <SaldoAwalModal kas={arg} onClose={() => setModal(null)} onSaved={() => { setModal(null); load() }} />}
      {modal === 'terima' && <TerimaModal kas={kas} grup={grup} onClose={() => setModal(null)} onSaved={() => { setModal(null); load() }} />}
      {modal === 'pindah' && <PindahModal kas={kas} kasGrup={kasGrup} onClose={() => setModal(null)} onSaved={() => { setModal(null); load() }} />}
      {modal === 'jurnal' && <JurnalUmumModal schoolId={schoolId} grup={grup} kas={kas} onClose={() => setModal(null)} onSaved={() => { setModal(null); load() }} />}
      {modal === 'tutup' && <TutupModal schoolId={schoolId} grup={grup} bulan={bulan} kas={kas} saldoKas={saldoKas} onClose={() => setModal(null)} onSaved={() => { setModal(null); load() }} />}
    </div>
  )
}

function RekeningModal({ schoolId, grup, onClose, onSaved }) {
  const [f, setF] = useState({ jenis: 'Bank', nama: '' })
  const [saving, setSaving] = useState(false); const [error, setError] = useState('')
  const simpan = async () => {
    if (!f.nama.trim()) { setError('Nama rekening wajib diisi.'); return }
    setSaving(true); setError('')
    const { data: ada } = await (schoolId === null ? supabase.from('keu_kas').select('id').eq('grup', grup).is('school_id', null) : supabase.from('keu_kas').select('id').eq('grup', grup).eq('school_id', schoolId)).limit(1)
    const { error: err } = await supabase.from('keu_kas').insert({ school_id: schoolId, grup, jenis: f.jenis, akun: AKUN_KAS[f.jenis], nama: f.nama.trim(), utama: !(ada && ada.length) })
    setSaving(false); if (err) { setError(err.message); return } onSaved()
  }
  return (
    <ModalShell title="Tambah Rekening Kas" onClose={onClose} onSubmit={simpan} saving={saving} error={error}>
      <Select label="Jenis" value={f.jenis} onChange={(e) => setF((s) => ({ ...s, jenis: e.target.value }))}>{JENIS_KAS.map((j) => <option key={j}>{j}</option>)}</Select>
      <Input label="Nama rekening" value={f.nama} onChange={(e) => setF((s) => ({ ...s, nama: e.target.value }))} placeholder={f.jenis === 'Bank' ? 'mis. Bank BOS SD' : 'mis. Kas tunai Pendidikan'} />
    </ModalShell>
  )
}

function SaldoAwalModal({ kas, onClose, onSaved }) {
  const [f, setF] = useState({ tgl: hariIniISO(), nominal: '' })
  const [saving, setSaving] = useState(false); const [error, setError] = useState('')
  const simpan = async () => {
    setSaving(true); setError('')
    const { error: err } = await supabase.rpc('keu_saldo_awal', { p_kas_id: kas.id, p_tgl: f.tgl, p_nominal: Number(f.nominal) || 0 })
    setSaving(false); if (err) { setError(errMsg(err)); return } onSaved()
  }
  return (
    <ModalShell title={`Saldo Awal — ${kas.nama}`} onClose={onClose} onSubmit={simpan} saving={saving} error={error}>
      <Input label="Tanggal" type="date" value={f.tgl} onChange={(e) => setF((s) => ({ ...s, tgl: e.target.value }))} />
      <Input label="Saldo awal (Rp)" type="number" value={f.nominal} onChange={(e) => setF((s) => ({ ...s, nominal: e.target.value }))} />
    </ModalShell>
  )
}

function TerimaModal({ kas, grup, onClose, onSaved }) {
  const sumberOpts = grup === 'BOS' ? ['BOS', 'BOSK', 'BOSA'] : [grup]
  const akunOpts = AKUN_PENDAPATAN.filter((a) => (grup === 'PEND' ? a.kode.startsWith('4-1') : a.kode.startsWith('4-2')))
  const [f, setF] = useState({ kasId: kas[0]?.id || '', tgl: hariIniISO(), sumber: sumberOpts[0], akun: akunOpts[0]?.kode || '', nominal: '', uraian: '', pihak: '', tahap: '' })
  const [saving, setSaving] = useState(false); const [error, setError] = useState('')
  const simpan = async () => {
    if (!f.uraian.trim()) { setError('Uraian wajib diisi.'); return }
    setSaving(true); setError('')
    const { error: err } = await supabase.rpc('keu_terima', { p_kas_id: f.kasId, p_tgl: f.tgl, p_sumber: f.sumber, p_akun: f.akun, p_nominal: Number(f.nominal) || 0, p_uraian: f.uraian.trim(), p_pihak: f.pihak || null, p_tahap: f.tahap || null })
    setSaving(false); if (err) { setError(errMsg(err)); return } onSaved()
  }
  const set = (k, v) => setF((s) => ({ ...s, [k]: v }))
  return (
    <ModalShell title="Penerimaan Kas" onClose={onClose} onSubmit={simpan} saving={saving} error={error}>
      <div className="grid grid-cols-2 gap-3">
        <Select label="Rekening penerima" value={f.kasId} onChange={(e) => set('kasId', e.target.value)}>{kas.map((w) => <option key={w.id} value={w.id}>{w.nama}</option>)}</Select>
        <Input label="Tanggal" type="date" value={f.tgl} onChange={(e) => set('tgl', e.target.value)} />
        <Select label="Sumber dana" value={f.sumber} onChange={(e) => set('sumber', e.target.value)}>{sumberOpts.map((s) => <option key={s} value={s}>{s}</option>)}</Select>
        <Select label="Akun pendapatan" value={f.akun} onChange={(e) => set('akun', e.target.value)}>{akunOpts.map((a) => <option key={a.kode} value={a.kode}>{a.kode} {a.nama}</option>)}</Select>
      </div>
      <Input label="Nominal (Rp)" type="number" value={f.nominal} onChange={(e) => set('nominal', e.target.value)} />
      <Input label="Uraian" value={f.uraian} onChange={(e) => set('uraian', e.target.value)} placeholder="mis. Penyaluran BOS tahap I" />
      <div className="grid grid-cols-2 gap-3">
        <Input label="Pihak (opsional)" value={f.pihak} onChange={(e) => set('pihak', e.target.value)} />
        <Input label="Tahap (opsional)" value={f.tahap} onChange={(e) => set('tahap', e.target.value)} placeholder="I / II" />
      </div>
    </ModalShell>
  )
}

function PindahModal({ kas, kasGrup, onClose, onSaved }) {
  const [f, setF] = useState({ dari: kas[0]?.id || '', ke: '', tgl: hariIniISO(), nominal: '', uraian: '' })
  const [saving, setSaving] = useState(false); const [error, setError] = useState('')
  const simpan = async () => {
    if (!f.ke || f.ke === f.dari) { setError('Pilih rekening tujuan berbeda.'); return }
    setSaving(true); setError('')
    const { error: err } = await supabase.rpc('keu_pindah', { p_dari: f.dari, p_ke: f.ke, p_tgl: f.tgl, p_nominal: Number(f.nominal) || 0, p_uraian: f.uraian || null })
    setSaving(false); if (err) { setError(errMsg(err)); return } onSaved()
  }
  const set = (k, v) => setF((s) => ({ ...s, [k]: v }))
  return (
    <ModalShell title="Pemindahan Kas" onClose={onClose} onSubmit={simpan} saving={saving} error={error}>
      <div className="grid grid-cols-2 gap-3">
        <Select label="Dari rekening" value={f.dari} onChange={(e) => set('dari', e.target.value)}>{kas.map((w) => <option key={w.id} value={w.id}>{w.nama}</option>)}</Select>
        <Select label="Ke rekening" value={f.ke} onChange={(e) => set('ke', e.target.value)}><option value="">— pilih —</option>{kasGrup.filter((w) => w.id !== f.dari).map((w) => <option key={w.id} value={w.id}>{w.nama}</option>)}</Select>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Input label="Tanggal" type="date" value={f.tgl} onChange={(e) => set('tgl', e.target.value)} />
        <Input label="Nominal (Rp)" type="number" value={f.nominal} onChange={(e) => set('nominal', e.target.value)} />
      </div>
      <Input label="Uraian (opsional)" value={f.uraian} onChange={(e) => set('uraian', e.target.value)} />
      <p className="text-xs text-[var(--color-ink-soft)]">Dana BOS tidak boleh dipindah antar sumber dana atau antar unit.</p>
    </ModalShell>
  )
}

function JurnalUmumModal({ schoolId, grup, kas, onClose, onSaved }) {
  const [tgl, setTgl] = useState(hariIniISO())
  const [uraian, setUraian] = useState('')
  const [baris, setBaris] = useState([{ akun: '', debit: '', kredit: '', kas_id: '' }, { akun: '', debit: '', kredit: '', kas_id: '' }])
  const [saving, setSaving] = useState(false); const [error, setError] = useState('')
  const setRow = (i, k, v) => setBaris((s) => s.map((r, j) => (j === i ? { ...r, [k]: v } : r)))
  const totD = baris.reduce((s, r) => s + (Number(r.debit) || 0), 0)
  const totK = baris.reduce((s, r) => s + (Number(r.kredit) || 0), 0)
  const simpan = async () => {
    if (!uraian.trim()) { setError('Uraian wajib diisi.'); return }
    if (totD !== totK || totD === 0) { setError('Jurnal harus seimbang dan tidak nol.'); return }
    const payload = baris.filter((r) => r.akun && (Number(r.debit) || Number(r.kredit))).map((r) => ({ akun: r.akun, debit: Number(r.debit) || 0, kredit: Number(r.kredit) || 0, kas_id: r.kas_id || null }))
    setSaving(true); setError('')
    const { error: err } = await supabase.rpc('keu_jurnal_umum', { p_unit: schoolId, p_grup: grup, p_tgl: tgl, p_uraian: uraian.trim(), p_baris: payload })
    setSaving(false); if (err) { setError(errMsg(err)); return } onSaved()
  }
  return (
    <Modal open onClose={onClose} title="Jurnal Umum" width="max-w-3xl">
      <div className="flex flex-col gap-3">
        <div className="grid grid-cols-2 gap-3">
          <Input label="Tanggal" type="date" value={tgl} onChange={(e) => setTgl(e.target.value)} />
          <Input label="Uraian" value={uraian} onChange={(e) => setUraian(e.target.value)} />
        </div>
        <Table columns={['Akun', 'Debit', 'Kredit', 'Kas', '']}>
          {baris.map((r, i) => (
            <Tr key={i}>
              <Td><Select value={r.akun} onChange={(e) => setRow(i, 'akun', e.target.value)}><option value="">—</option>{AKUN.map((a) => <option key={a.kode} value={a.kode}>{a.kode} {a.nama}</option>)}</Select></Td>
              <Td><Input type="number" value={r.debit} onChange={(e) => setRow(i, 'debit', e.target.value)} /></Td>
              <Td><Input type="number" value={r.kredit} onChange={(e) => setRow(i, 'kredit', e.target.value)} /></Td>
              <Td><Select value={r.kas_id} onChange={(e) => setRow(i, 'kas_id', e.target.value)}><option value="">—</option>{kas.map((w) => <option key={w.id} value={w.id}>{w.nama}</option>)}</Select></Td>
              <Td className="text-right">{baris.length > 2 && <button onClick={() => setBaris((s) => s.filter((_, j) => j !== i))} className="text-[var(--color-ink-soft)] hover:text-[var(--color-danger)]"><Trash2 className="h-4 w-4" /></button>}</Td>
            </Tr>
          ))}
        </Table>
        <div className="flex items-center justify-between">
          <Button size="sm" variant="outline" onClick={() => setBaris((s) => [...s, { akun: '', debit: '', kredit: '', kas_id: '' }])}><Plus className="h-4 w-4" /> Baris</Button>
          <span className={`text-sm ${totD === totK ? 'text-[var(--color-ink-soft)]' : 'text-[var(--color-danger)]'}`}>Debit {formatRupiah(totD)} · Kredit {formatRupiah(totK)}</span>
        </div>
        <p className="text-xs text-[var(--color-ink-soft)]">Pengeluaran kas untuk belanja & pembelian aset harus lewat Pengajuan Belanja. Piutang siswa, pendapatan diterima di muka, dan penyusutan dikelola otomatis dari modul asal.</p>
        {error && <p className="text-sm text-[var(--color-danger)]">{error}</p>}
        <div className="flex justify-end gap-2"><Button variant="outline" onClick={onClose}>Batal</Button><Button onClick={simpan} disabled={saving}>{saving ? 'Menyimpan…' : 'Simpan'}</Button></div>
      </div>
    </Modal>
  )
}

function TutupModal({ schoolId, grup, bulan, kas, saldoKas, onClose, onSaved }) {
  const [nyata, setNyata] = useState(Object.fromEntries(kas.map((w) => [w.id, String(saldoKas(w.id))])))
  const [ket, setKet] = useState('')
  const [saving, setSaving] = useState(false); const [error, setError] = useState('')
  const adaSelisih = kas.some((w) => (Number(nyata[w.id]) || 0) !== saldoKas(w.id))
  const simpan = async () => {
    if (adaSelisih && !ket.trim()) { setError('Ada selisih antara buku dan kas nyata — jelaskan pada catatan.'); return }
    const rinci = kas.map((w) => ({ kas: w.id, nama: w.nama, buku: saldoKas(w.id), nyata: Number(nyata[w.id]) || 0, selisih: (Number(nyata[w.id]) || 0) - saldoKas(w.id) }))
    setSaving(true); setError('')
    const { error: err } = await supabase.rpc('keu_tutup_kas', { p_unit: schoolId, p_grup: grup, p_ym: bulan, p_rinci: rinci, p_ket: ket || null })
    setSaving(false); if (err) { setError(errMsg(err)); return } onSaved()
  }
  return (
    <Modal open onClose={onClose} title={`Tutup Buku ${bulan}`} width="max-w-xl">
      <div className="flex flex-col gap-3">
        <p className="text-sm text-[var(--color-ink-soft)]">Masukkan kas fisik / saldo rekening koran per {bulan}. Setelah ditutup, transaksi bertanggal bulan ini terkunci.</p>
        <Table columns={['Rekening', 'Saldo Buku', 'Kas Nyata', 'Selisih']}>
          {kas.map((w) => { const bk = saldoKas(w.id); const ny = Number(nyata[w.id]) || 0; return (
            <Tr key={w.id}><Td>{w.nama}</Td><Td>{formatRupiah(bk)}</Td>
              <Td><Input type="number" value={nyata[w.id]} onChange={(e) => setNyata((s) => ({ ...s, [w.id]: e.target.value }))} /></Td>
              <Td className={ny - bk ? 'text-[var(--color-danger)]' : ''}>{formatRupiah(ny - bk)}</Td></Tr>
          ) })}
        </Table>
        <Textarea label="Catatan (wajib bila ada selisih)" rows={2} value={ket} onChange={(e) => setKet(e.target.value)} />
        {error && <p className="text-sm text-[var(--color-danger)]">{error}</p>}
        <div className="flex justify-end gap-2"><Button variant="outline" onClick={onClose}>Batal</Button><Button onClick={simpan} disabled={saving}>{saving ? 'Menyimpan…' : 'Tutup Bulan'}</Button></div>
      </div>
    </Modal>
  )
}
// =========================================================================
// TAB: PEMANTAUAN BOS (Yayasan) — read-only.
// Konsolidasi aliran & pemakaian dana BOS tiap satuan pendidikan TANPA
// memindahkan dana. Dana BOS tetap di rekening masing-masing sekolah
// (Permendikdasmen 8/2026 Pasal 66: dilarang dipinjamkan/dipindahkan).
// =========================================================================
function PemantauanBosTab() {
  const nowY = new Date().getFullYear()
  const [tahun, setTahun] = useState(String(nowY))
  const [data, setData] = useState(null)
  const [detail, setDetail] = useState(null)

  useEffect(() => {
    let alive = true
    setData(null)
    ;(async () => {
      const a = `${tahun}-01-01`, z = `${tahun}-12-31`
      const [{ data: schools }, { data: ang }, { data: kas }, { data: jur }] = await Promise.all([
        supabase.from('schools').select('id, nama, jenjang').order('jenjang'),
        supabase.from('keu_anggaran').select('*, keu_anggaran_belanja(id, induk_id, komp, vol, harga, buku, snp)').in('sumber', ['BOS', 'BOSK', 'BOSA']).eq('periode', tahun).in('status', ['disahkan', 'diganti']),
        supabase.from('keu_kas').select('id, school_id').eq('grup', 'BOS'),
        supabase.from('keu_jurnal').select('tgl, school_id, keu_jurnal_baris(akun, debit, kredit, kas_id, item_id)').eq('grup', 'BOS'),
      ])
      if (!alive) return
      const jur2 = jur || []
      // garis keturunan rincian: item versi lama dipetakan ke item versi berlaku
      const indukOf = {}
      for (const x of (ang || [])) for (const i of (x.keu_anggaran_belanja || [])) indukOf[i.id] = i.induk_id || i.id
      const rows = (schools || []).map((s) => {
        const sAng = (ang || []).filter((x) => x.school_id === s.id && x.status === 'disahkan')
        const sAll = (ang || []).filter((x) => x.school_id === s.id)
        const reguler = sAng.find((x) => x.sumber === 'BOS') || null
        const alokasi = sAng.reduce((t, x) => t + alokasiBos(x), 0)
        const rencana = sAng.reduce((t, x) => t + totalBelanja(x.keu_anggaran_belanja), 0)
        const kasIds = new Set((kas || []).filter((k) => k.school_id === s.id).map((k) => k.id))
        const itemIds = new Set(sAll.flatMap((x) => (x.keu_anggaran_belanja || []).map((i) => i.id)))
        const aktifByInduk = {}
        for (const x of sAng) for (const i of (x.keu_anggaran_belanja || [])) aktifByInduk[i.induk_id || i.id] = i.id
        const js = jur2.filter((j) => j.school_id === s.id)
        const saldo = js.reduce((t, j) => t + (j.keu_jurnal_baris || []).reduce((u, b) => u + (b.kas_id && kasIds.has(b.kas_id) ? (b.debit || 0) - (b.kredit || 0) : 0), 0), 0)
        const inYear = (j) => j.tgl >= a && j.tgl <= z
        const diterima = js.filter(inYear).reduce((t, j) => t + (j.keu_jurnal_baris || []).reduce((u, b) => u + ((b.akun || '').startsWith('4-2') ? (b.kredit || 0) - (b.debit || 0) : 0), 0), 0)
        const realisasi = js.filter(inYear).reduce((t, j) => t + (j.keu_jurnal_baris || []).reduce((u, b) => u + (b.item_id && itemIds.has(b.item_id) ? (b.debit || 0) - (b.kredit || 0) : 0), 0), 0)
        const keras = reguler ? cekKepatuhan(reguler, reguler.keu_anggaran_belanja || [], []).filter((h) => !h.ok && h.keras) : []
        // realisasi per item untuk rincian komponen
        const realByItem = {}
        for (const j of js) if (inYear(j)) for (const b of (j.keu_jurnal_baris || [])) if (b.item_id && itemIds.has(b.item_id)) { const t = aktifByInduk[indukOf[b.item_id]] || b.item_id; realByItem[t] = (realByItem[t] || 0) + (b.debit || 0) - (b.kredit || 0) }
        return { s, sAng, reguler, alokasi, rencana, saldo, diterima, realisasi, keras, realByItem, ada: sAng.length > 0 || kasIds.size > 0 }
      }).filter((r) => r.ada)
      setData(rows)
    })()
    return () => { alive = false }
  }, [tahun])

  const tot = (data || []).reduce((t, r) => ({ alokasi: t.alokasi + r.alokasi, rencana: t.rencana + r.rencana, diterima: t.diterima + r.diterima, realisasi: t.realisasi + r.realisasi, saldo: t.saldo + r.saldo }), { alokasi: 0, rencana: 0, diterima: 0, realisasi: 0, saldo: 0 })

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-end gap-2">
        <Select label="Tahun Anggaran" containerClassName="w-44" value={tahun} onChange={(e) => setTahun(e.target.value)}>
          {[nowY - 1, nowY, nowY + 1].map((y) => <option key={y} value={String(y)}>{y}</option>)}
        </Select>
      </div>
      <p className="rounded-md bg-[var(--color-navy-50)] px-3 py-2 text-sm text-[var(--color-ink)]">
        Pemantauan ini <b>tidak memindahkan dana</b>. Dana BOS tetap di rekening masing-masing satuan pendidikan dan dikelola sekolah; Yayasan hanya memantau aliran & pemakaiannya (Permendikdasmen 8/2026 Pasal 66 melarang meminjamkan/memindahkan dana BOS).
      </p>

      {data === null ? <FullPageSpinner /> : (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
            <StatCard label="Alokasi BOS" value={formatRupiah(tot.alokasi)} />
            <StatCard label="Rencana (RKAS)" value={formatRupiah(tot.rencana)} />
            <StatCard label="Diterima" value={formatRupiah(tot.diterima)} accent="success" />
            <StatCard label="Realisasi" value={formatRupiah(tot.realisasi)} accent="gold" />
            <StatCard label="Saldo Kas BOS" value={formatRupiah(tot.saldo)} />
          </div>
          <SectionCard title={`Pemantauan BOS per Satuan Pendidikan — Tahun Anggaran ${tahun}`} description="Alokasi & rencana dari RKAS disahkan; diterima, realisasi, dan saldo dari jurnal kas BOS tiap sekolah.">
            {data.length === 0 ? (
              <EmptyState icon={FileBarChart} title="Belum ada data BOS" description="Belum ada RKAS BOS disahkan atau transaksi kas BOS untuk tahun ini." />
            ) : (
              <Table columns={['Sekolah', 'Alokasi', 'Rencana', 'Diterima', 'Realisasi', 'Saldo Kas', '% Serap', 'Kepatuhan', '']}>
                {data.map((r) => (
                  <Tr key={r.s.id}>
                    <Td className="font-medium">{r.s.jenjang} — {r.s.nama}</Td>
                    <Td>{formatRupiah(r.alokasi)}</Td>
                    <Td>{formatRupiah(r.rencana)}</Td>
                    <Td className="text-[var(--color-success)]">{formatRupiah(r.diterima)}</Td>
                    <Td>{formatRupiah(r.realisasi)}</Td>
                    <Td className="font-medium">{formatRupiah(r.saldo)}</Td>
                    <Td>{r.alokasi ? Math.round((r.realisasi / r.alokasi) * 100) : 0}%</Td>
                    <Td>{r.reguler ? <Badge color={r.keras.length ? 'danger' : 'success'}>{r.keras.length ? `${r.keras.length} perlu perbaikan` : 'Memenuhi'}</Badge> : <span className="text-xs text-[var(--color-ink-soft)]">belum ada RKAS</span>}</Td>
                    <Td><button onClick={() => setDetail(r)} className="text-sm font-medium text-[var(--color-navy)] hover:underline">Rincian →</button></Td>
                  </Tr>
                ))}
                <Tr>
                  <Td className="font-semibold">Jumlah</Td>
                  <Td className="font-semibold">{formatRupiah(tot.alokasi)}</Td>
                  <Td className="font-semibold">{formatRupiah(tot.rencana)}</Td>
                  <Td className="font-semibold text-[var(--color-success)]">{formatRupiah(tot.diterima)}</Td>
                  <Td className="font-semibold">{formatRupiah(tot.realisasi)}</Td>
                  <Td className="font-semibold">{formatRupiah(tot.saldo)}</Td>
                  <Td colSpan={3} />
                </Tr>
              </Table>
            )}
          </SectionCard>
        </>
      )}

      {detail && <PemantauanBosDetail row={detail} onClose={() => setDetail(null)} />}
    </div>
  )
}

function PemantauanBosDetail({ row, onClose }) {
  const items = (row.reguler?.keu_anggaran_belanja || [])
  const perKomp = KOMP.filter((k) => !k.smk).map((k) => {
    const its = items.filter((i) => i.komp === k.id)
    const rencana = its.reduce((t, i) => t + jmlItem(i), 0)
    const realisasi = its.reduce((t, i) => t + (row.realByItem[i.id] || 0), 0)
    return { k, rencana, realisasi }
  }).filter((x) => x.rencana || x.realisasi)
  const hasil = row.reguler ? cekKepatuhan(row.reguler, items, []) : []
  return (
    <Modal open onClose={onClose} title={`Pemantauan BOS — ${row.s.jenjang} ${row.s.nama}`} width="max-w-2xl">
      <div className="flex flex-col gap-4">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <StatCard label="Alokasi" value={formatRupiah(row.alokasi)} />
          <StatCard label="Diterima" value={formatRupiah(row.diterima)} accent="success" />
          <StatCard label="Realisasi" value={formatRupiah(row.realisasi)} accent="gold" />
          <StatCard label="Saldo Kas" value={formatRupiah(row.saldo)} />
        </div>
        {!row.reguler ? <EmptyState icon={FileBarChart} title="Belum ada RKAS BOS Reguler disahkan" /> : (
          <>
            <SectionCard title="Rencana vs Realisasi per Komponen" description="Realisasi mencakup seluruh versi revisi RKAS.">
              {perKomp.length === 0 ? <EmptyState icon={FileBarChart} title="Belum ada rincian" /> : (
                <Table columns={['Komp', 'Komponen', 'SNP', 'Rencana', 'Realisasi', '% Serap']}>
                  {perKomp.map(({ k, rencana, realisasi }) => (
                    <Tr key={k.id}>
                      <Td>{k.id}</Td><Td>{k.nama}</Td><Td className="text-xs text-[var(--color-ink-soft)]">{k.snp || '—'}</Td>
                      <Td>{formatRupiah(rencana)}</Td>
                      <Td>{formatRupiah(realisasi)}</Td>
                      <Td>{rencana ? Math.round((realisasi / rencana) * 100) : 0}%</Td>
                    </Tr>
                  ))}
                </Table>
              )}
            </SectionCard>
            <SectionCard title="Uji Kepatuhan RKAS">
              <div className="flex flex-col divide-y divide-[var(--color-border)]">
                {hasil.map((h) => (
                  <div key={h.id} className="flex items-center justify-between gap-3 py-2">
                    <p className="text-[13px] text-[var(--color-ink)]">{h.ok ? '✓' : '✗'} {h.t}{h.dasar ? ` · ${h.dasar}` : ''}</p>
                    <Badge color={h.ok ? 'success' : 'danger'}>{typeof h.p === 'number' && h.batas ? `${h.p.toFixed(1)}%` : (h.ok ? 'OK' : 'Perbaiki')}</Badge>
                  </div>
                ))}
              </div>
            </SectionCard>
          </>
        )}
        <div className="flex justify-end"><Button variant="outline" onClick={onClose}>Tutup</Button></div>
      </div>
    </Modal>
  )
}

// =========================================================================
// TAB: PENGAJUAN BELANJA (rantai lengkap)
// pemohon ajukan → verifikasi (bukti+pajak) → setuju kepala → naik Yayasan
// (bila > ambang, non-BOS) → bayar (posting BK) → LPJ (uang muka).
// =========================================================================
function PengajuanTab({ canSeeAllUnits, canDecide, mySchools }) {
  const { schools } = useUnitFilter(canSeeAllUnits, mySchools)
  const [unit, setUnit] = useState(canSeeAllUnits ? '' : (mySchools[0]?.id || ''))
  const unitOptions = useMemo(() => {
    const base = (schools || []).map((s) => ({ id: s.id, label: `${s.jenjang} — ${s.nama}` }))
    return canSeeAllUnits ? [...base, { id: 'YYS', label: 'Yayasan (pusat)' }] : base
  }, [schools, canSeeAllUnits])
  const managesUnit = (unit === 'YYS' ? canDecide : mySchools.some((s) => s.id === unit)) || canDecide
  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-end gap-2">
        <Select label="Unit" containerClassName="w-56" value={unit} onChange={(e) => setUnit(e.target.value)}>
          {canSeeAllUnits && <option value="">— Pilih unit —</option>}
          {unitOptions.map((u) => <option key={u.id} value={u.id}>{u.label}</option>)}
        </Select>
      </div>
      {canSeeAllUnits && !unit ? <p className="text-sm text-[var(--color-ink-soft)]">Pilih unit lebih dulu.</p>
        : <PengajuanList key={unit} unit={unit} managesUnit={managesUnit} canDecide={canDecide} />}
    </div>
  )
}

function PengajuanList({ unit, managesUnit, canDecide }) {
  const schoolId = unitToSchoolId(unit)
  const [rows, setRows] = useState(null)
  const [filter, setFilter] = useState('aktif')
  const [error, setError] = useState('')
  const [modal, setModal] = useState(null)
  const [arg, setArg] = useState(null)

  const load = useCallback(async () => {
    setError('')
    let q = supabase.from('keu_ajuan').select('*')
    q = schoolId === null ? q.is('school_id', null) : q.eq('school_id', schoolId)
    const { data } = await q.order('tgl', { ascending: false }).order('created_at', { ascending: false })
    setRows(data || [])
  }, [schoolId])
  useEffect(() => { load() }, [load])

  const rpc = async (fn, args) => {
    setError('')
    const { error: err } = await supabase.rpc(fn, args)
    if (err) { setError(errMsg(err)); return false }
    load(); return true
  }
  const tolak = (a) => { const ket = window.prompt('Alasan penolakan:'); if (ket === null) return; if (!ket.trim()) { setError('Alasan wajib diisi.'); return } rpc('keu_ajuan_tolak', { p_id: a.id, p_ket: ket }) }

  if (rows === null) return <FullPageSpinner />
  const tampil = rows.filter((a) => filter === 'semua' ? true : filter === 'selesai' ? ['selesai', 'ditolak', 'dibatalkan'].includes(a.status) : !['selesai', 'ditolak', 'dibatalkan'].includes(a.status))

  const aksiBtns = (a) => {
    if (!(managesUnit || canDecide)) return null
    const B = []
    if (a.status === 'diajukan') B.push(<Button key="v" size="sm" variant="outline" onClick={() => { setArg(a); setModal('verifikasi') }}>Verifikasi</Button>)
    if (a.status === 'diverifikasi') B.push(<Button key="s" size="sm" variant="outline" onClick={() => rpc('keu_ajuan_setuju', { p_id: a.id })}>Setujui</Button>)
    if (a.status === 'naik') B.push(<Button key="y" size="sm" variant="outline" onClick={() => rpc('keu_ajuan_setujuY', { p_id: a.id })}>Setujui (Yayasan)</Button>)
    if (a.status === 'disetujui') B.push(<Button key="b" size="sm" onClick={() => { setArg(a); setModal('bayar') }}>Bayar</Button>)
    if (a.status === 'dibayar') B.push(<Button key="l" size="sm" onClick={() => { setArg(a); setModal('lpj') }}>LPJ</Button>)
    if (['diajukan', 'diverifikasi', 'naik'].includes(a.status)) B.push(<button key="t" onClick={() => tolak(a)} className="text-xs text-[var(--color-danger)] hover:underline">Tolak</button>)
    if (['dibatalkan', 'ditolak'].includes(a.status) && !rows.some((x) => x.ulang_dari === a.id && !['dibatalkan', 'ditolak'].includes(x.status))) B.push(<Button key="u" size="sm" variant="outline" onClick={() => rpc('keu_ajuan_ajukan_ulang', { p_id: a.id })}>Ajukan ulang</Button>)
    return <div className="flex items-center justify-end gap-1.5">{B}</div>
  }

  return (
    <div className="flex flex-col gap-4">
      {error && <p className="rounded-md bg-[var(--color-danger-soft)] px-3 py-2 text-sm text-[var(--color-danger)]">{error}</p>}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex gap-1">
          {[['aktif', 'Berjalan'], ['selesai', 'Selesai/Ditolak'], ['semua', 'Semua']].map(([v, l]) => (
            <button key={v} onClick={() => setFilter(v)} className={`rounded-md px-3 py-1.5 text-[13px] font-medium ${filter === v ? 'bg-[var(--color-navy)] text-white' : 'bg-[var(--color-paper)] text-[var(--color-ink-soft)]'}`}>{l}</button>
          ))}
        </div>
        <Button size="sm" variant="outline" onClick={() => { setArg(null); setModal('buat') }}><Plus className="h-4 w-4" /> Ajukan Belanja</Button>
      </div>
      <SectionCard title="Pengajuan Belanja" description="Realisasi memotong sisa anggaran. Pembayaran menghasilkan jurnal kas keluar (BK). Pengajuan bertanda Otomatis lahir dari Pengadaan DKA, Pemeliharaan Sarpras, atau Penggajian final; revisi/pembatalan RKAS membatalkan pengajuan yang belum dibayar.">
        {tampil.length === 0 ? <EmptyState icon={ClipboardList} title="Belum ada pengajuan" /> : (
          <Table columns={['No. / Tgl', 'Uraian', 'Komponen', 'Nominal', 'Status', managesUnit || canDecide ? '' : null].filter((c) => c !== null)}>
            {tampil.map((a) => (
              <Tr key={a.id} onClick={() => { setArg(a); setModal('detail') }}>
                <Td className="text-xs">{a.no}<span className="block text-[var(--color-ink-soft)]">{formatDate(a.tgl)}</span></Td>
                <Td>{a.uraian}<span className="block text-[11px] text-[var(--color-ink-soft)]">{a.penerima} · {a.jenis === 'UM' ? 'Uang muka' : 'Langsung'} · {a.metode}</span>
                  {a.sumber_modul && <span className="mr-1"><Badge color={(SUMBER_MODUL[a.sumber_modul] || {}).warna || 'navy'}>Otomatis · {(SUMBER_MODUL[a.sumber_modul] || {}).label || a.sumber_modul}</Badge></span>}
                  {!a.item_id && a.status === 'diajukan' && <Badge color="danger">Belum terpetakan ke RKAS</Badge>}
                  {a.status === 'dibatalkan' && a.alasan_batal && <span className="block text-[11px] text-[var(--color-danger)]">{a.alasan_batal}</span>}</Td>
                <Td className="text-xs">{a.komp ? `${a.komp} · ${namaKomp(a.sumber, a.komp)}` : '—'}<span className="block text-[10px] text-[var(--color-ink-soft)]">{a.sumber}</span></Td>
                <Td className="font-medium">{formatRupiah(a.nominal)}</Td>
                <Td><Badge color={STATUS_AJUAN_BADGE[a.status]}>{STATUS_AJUAN[a.status]}</Badge></Td>
                {(managesUnit || canDecide) && <Td className="text-right" onClick={(ev) => ev.stopPropagation()}>{aksiBtns(a)}</Td>}
              </Tr>
            ))}
          </Table>
        )}
      </SectionCard>

      {modal === 'buat' && <BuatAjuanModal schoolId={schoolId} onClose={() => setModal(null)} onSaved={() => { setModal(null); load() }} />}
      {modal === 'verifikasi' && <VerifikasiModal ajuan={arg} schoolId={schoolId} onClose={() => setModal(null)} onSaved={() => { setModal(null); load() }} />}
      {modal === 'bayar' && <BayarModal ajuan={arg} schoolId={schoolId} onClose={() => setModal(null)} onSaved={() => { setModal(null); load() }} />}
      {modal === 'lpj' && <LpjModal ajuan={arg} onClose={() => setModal(null)} onSaved={() => { setModal(null); load() }} />}
      {modal === 'detail' && <DetailAjuanModal ajuan={arg} onClose={() => setModal(null)} />}
    </div>
  )
}

function PajakEditor({ value, onChange }) {
  const list = value || []
  const add = () => onChange([...list, { jenis: 'PPh23', dpp: '', nilai: '' }])
  const set = (i, k, v) => onChange(list.map((r, j) => (j === i ? { ...r, [k]: v } : r)))
  const del = (i) => onChange(list.filter((_, j) => j !== i))
  return (
    <div className="flex flex-col gap-2">
      <p className="text-[13px] font-medium text-[var(--color-ink)]">Potongan pajak / potongan lain (opsional)</p>
      {list.map((r, i) => (
        <div key={i} className="grid grid-cols-[1fr_1fr_1fr_auto] items-center gap-2">
          <Select value={r.jenis} onChange={(e) => { const rate = (PAJAK_JENIS[e.target.value] || [])[1] || 0; set(i, 'jenis', e.target.value); if (r.dpp) set(i, 'nilai', Math.round(Number(r.dpp) * rate / 100)) }}>
            {Object.entries(PAJAK_JENIS).map(([k, v]) => <option key={k} value={k}>{v[0]}</option>)}
          </Select>
          <Input type="number" placeholder="DPP" value={r.dpp} onChange={(e) => { const rate = (PAJAK_JENIS[r.jenis] || [])[1] || 0; set(i, 'dpp', e.target.value); set(i, 'nilai', Math.round(Number(e.target.value) * rate / 100)) }} />
          <Input type="number" placeholder="Nilai potong" value={r.nilai} onChange={(e) => set(i, 'nilai', e.target.value)} />
          <button onClick={() => del(i)} className="text-[var(--color-ink-soft)] hover:text-[var(--color-danger)]"><Trash2 className="h-4 w-4" /></button>
        </div>
      ))}
      <Button size="sm" variant="outline" onClick={add}><Plus className="h-4 w-4" /> Pajak</Button>
    </div>
  )
}

function BuatAjuanModal({ schoolId, onClose, onSaved }) {
  const [opts, setOpts] = useState([])
  const [f, setF] = useState({ item_id: '', tgl: hariIniISO(), nominal: '', uraian: '', penerima: '', jenis: 'LS', metode: 'Penyedia', npwp: '', tautan: '' })
  const [sisa, setSisa] = useState(null)
  const [saving, setSaving] = useState(false); const [error, setError] = useState('')
  useEffect(() => {
    let q = supabase.from('keu_anggaran').select('id, sumber, periode, keu_anggaran_belanja(id, komp, uraian, vol, harga, akun)').eq('status', 'disahkan')
    q = schoolId === null ? q.is('school_id', null) : q.eq('school_id', schoolId)
    q.then(({ data }) => {
      const o = []
      for (const a of (data || [])) for (const i of (a.keu_anggaran_belanja || [])) o.push({ id: i.id, sumber: a.sumber, label: `${a.sumber} · ${i.komp || '-'} · ${i.uraian} (Rp${(Number(i.vol) * Number(i.harga)).toLocaleString('id-ID')})`, uraian: i.uraian })
      setOpts(o)
    })
  }, [schoolId])
  const pilihItem = async (id) => {
    const o = opts.find((x) => x.id === id)
    setF((s) => ({ ...s, item_id: id, uraian: s.uraian || o?.uraian || '' }))
    setSisa(null)
    if (id) { const { data } = await supabase.rpc('keu_item_sisa', { p_item_id: id }); setSisa(Number(data) || 0) }
  }
  const set = (k, v) => setF((s) => ({ ...s, [k]: v }))
  const simpan = async () => {
    if (!f.item_id) { setError('Pilih rincian anggaran.'); return }
    if (!f.uraian.trim() || !f.penerima.trim()) { setError('Uraian dan penerima wajib diisi.'); return }
    setSaving(true); setError('')
    const { error: err } = await supabase.rpc('keu_ajuan_buat', { p_item_id: f.item_id, p_tgl: f.tgl, p_nominal: Number(f.nominal) || 0, p_uraian: f.uraian.trim(), p_penerima: f.penerima.trim(), p_jenis: f.jenis, p_metode: f.metode, p_npwp: f.npwp || null, p_tautan: f.tautan || null })
    setSaving(false); if (err) { setError(errMsg(err)); return } onSaved()
  }
  return (
    <ModalShell title="Ajukan Belanja" onClose={onClose} onSubmit={simpan} saving={saving} error={error}>
      <Select label="Rincian anggaran (disahkan)" value={f.item_id} onChange={(e) => pilihItem(e.target.value)}>
        <option value="">— pilih —</option>
        {opts.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
      </Select>
      {sisa !== null && <p className={`text-xs ${sisa <= 0 ? 'text-[var(--color-danger)]' : 'text-[var(--color-ink-soft)]'}`}>Sisa anggaran rincian ini: <b>{formatRupiah(sisa)}</b></p>}
      <div className="grid grid-cols-2 gap-3">
        <Input label="Tanggal" type="date" value={f.tgl} onChange={(e) => set('tgl', e.target.value)} />
        <Input label="Nominal (Rp)" type="number" value={f.nominal} onChange={(e) => set('nominal', e.target.value)} />
      </div>
      <Input label="Uraian" value={f.uraian} onChange={(e) => set('uraian', e.target.value)} />
      <Input label="Penerima / penyedia" value={f.penerima} onChange={(e) => set('penerima', e.target.value)} />
      <div className="grid grid-cols-3 gap-3">
        <Select label="Jenis" value={f.jenis} onChange={(e) => set('jenis', e.target.value)}><option value="LS">Langsung (LS)</option><option value="UM">Uang muka (UM)</option></Select>
        <Select label="Metode" value={f.metode} onChange={(e) => set('metode', e.target.value)}><option>Penyedia</option><option>SIPLah</option><option>Honor</option></Select>
        <Input label="NPWP (opsional)" value={f.npwp} onChange={(e) => set('npwp', e.target.value)} />
      </div>
      <Input label="Tautan dokumen (opsional)" value={f.tautan} onChange={(e) => set('tautan', e.target.value)} />
    </ModalShell>
  )
}

function VerifikasiModal({ ajuan, schoolId, onClose, onSaved }) {
  const [pajak, setPajak] = useState(ajuan.pajak || [])
  const [bukti, setBukti] = useState(ajuan.bukti || {})
  const [itemId, setItemId] = useState(ajuan.item_id || '')
  const [opts, setOpts] = useState([])
  const [sisa, setSisa] = useState(null)
  const [saving, setSaving] = useState(false); const [error, setError] = useState('')
  useEffect(() => {
    let q = supabase.from('keu_anggaran').select('id, sumber, periode, keu_anggaran_belanja(id, komp, uraian, vol, harga, akun)').eq('status', 'disahkan')
    q = schoolId === null ? q.is('school_id', null) : q.eq('school_id', schoolId)
    q.then(({ data }) => {
      const o = []
      for (const a of (data || [])) for (const i of (a.keu_anggaran_belanja || [])) o.push({ id: i.id, label: `${a.sumber} ${a.periode} · ${i.komp || '-'} · ${i.uraian} (${namaAkun(i.akun)})` })
      setOpts(o)
    })
  }, [schoolId])
  useEffect(() => {
    if (!itemId) { setSisa(null); return }
    supabase.rpc('keu_item_sisa', { p_item_id: itemId }).then(({ data }) => setSisa(Number(data) || 0))
  }, [itemId])
  const simpan = async () => {
    if (!itemId) { setError('Petakan ke rincian anggaran (RKAS disahkan).'); return }
    setSaving(true); setError('')
    const pj = pajak.filter((p) => Number(p.nilai) > 0).map((p) => ({ jenis: p.jenis, dpp: Number(p.dpp) || 0, nilai: Number(p.nilai) || 0 }))
    const { error: err } = await supabase.rpc('keu_ajuan_verifikasi', { p_id: ajuan.id, p_pajak: pj, p_bukti: bukti, p_item_id: itemId !== ajuan.item_id ? itemId : null })
    setSaving(false); if (err) { setError(errMsg(err)); return } onSaved()
  }
  const sisaSetelah = sisa === null ? null : (itemId === ajuan.item_id ? sisa : sisa - Number(ajuan.nominal))
  return (
    <ModalShell title={`Verifikasi — ${ajuan.uraian}`} onClose={onClose} onSubmit={simpan} saving={saving} error={error}>
      <p className="text-sm text-[var(--color-ink-soft)]">Nominal {formatRupiah(ajuan.nominal)} · {ajuan.penerima}{ajuan.sumber_ket ? ` · dari ${ajuan.sumber_ket}` : ''}</p>
      <Select label="Rincian anggaran (RKAS disahkan)" value={itemId} onChange={(e) => setItemId(e.target.value)}>
        <option value="">— pilih —</option>{opts.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
      </Select>
      {sisaSetelah !== null && <p className={`text-xs ${sisaSetelah < 0 ? 'text-[var(--color-danger)]' : 'text-[var(--color-ink-soft)]'}`}>Sisa rincian setelah pengajuan ini: <b>{formatRupiah(sisaSetelah)}</b>{sisaSetelah < 0 ? ' — melebihi anggaran; minta revisi RKAS atau pilih rincian lain.' : ''}</p>}
      <div>
        <p className="mb-1 text-[13px] font-medium text-[var(--color-ink)]">Kelengkapan bukti {ajuan.grup === 'BOS' && <span className="text-[var(--color-ink-soft)]">(BOS: minimal pemeriksaan & kesepakatan)</span>}</p>
        <div className="grid grid-cols-2 gap-1">
          {BUKTI_BELANJA.filter(([k]) => k !== 'bayar').map(([k, l]) => (
            <label key={k} className="flex items-center gap-2 text-sm"><input type="checkbox" checked={!!bukti[k]} onChange={(e) => setBukti((s) => ({ ...s, [k]: e.target.checked }))} /> {l}</label>
          ))}
        </div>
      </div>
      <PajakEditor value={pajak} onChange={setPajak} />
    </ModalShell>
  )
}

function BayarModal({ ajuan, schoolId, onClose, onSaved }) {
  const [kas, setKas] = useState([])
  const [f, setF] = useState({ kasId: '', tgl: hariIniISO() })
  const [saving, setSaving] = useState(false); const [error, setError] = useState('')
  useEffect(() => {
    let q = supabase.from('keu_kas').select('*').eq('grup', ajuan.grup)
    q = schoolId === null ? q.is('school_id', null) : q.eq('school_id', schoolId)
    q.order('jenis').then(({ data }) => { setKas(data || []); setF((s) => ({ ...s, kasId: data?.[0]?.id || '' })) })
  }, [schoolId, ajuan.grup])
  const simpan = async () => {
    if (!f.kasId) { setError('Pilih rekening pembayar.'); return }
    setSaving(true); setError('')
    const { error: err } = await supabase.rpc('keu_ajuan_bayar', { p_id: ajuan.id, p_kas_id: f.kasId, p_tgl: f.tgl })
    setSaving(false); if (err) { setError(errMsg(err)); return } onSaved()
  }
  const pj = (ajuan.pajak || []).reduce((s, p) => s + (Number(p.nilai) || 0), 0)
  return (
    <ModalShell title={`Bayar — ${ajuan.uraian}`} onClose={onClose} onSubmit={simpan} saving={saving} error={error}>
      <p className="text-sm text-[var(--color-ink-soft)]">{ajuan.jenis === 'UM' ? 'Uang muka' : 'Pembayaran langsung'} {formatRupiah(ajuan.nominal)}{pj ? ` · pajak dipotong ${formatRupiah(pj)} → kas keluar ${formatRupiah(ajuan.nominal - pj)}` : ''}</p>
      <Select label="Rekening pembayar" value={f.kasId} onChange={(e) => setF((s) => ({ ...s, kasId: e.target.value }))}>
        <option value="">— pilih —</option>{kas.map((w) => <option key={w.id} value={w.id}>{w.nama} ({w.jenis})</option>)}
      </Select>
      <Input label="Tanggal bayar" type="date" value={f.tgl} onChange={(e) => setF((s) => ({ ...s, tgl: e.target.value }))} />
      {ajuan.grup === 'BOS' && ajuan.metode !== 'Honor' && <p className="text-xs text-[var(--color-ink-soft)]">Dana BOS: pastikan bukti pemeriksaan/penerimaan (dan kesepakatan bila &gt; Rp1 jt) sudah dicentang saat verifikasi.</p>}
    </ModalShell>
  )
}

function LpjModal({ ajuan, onClose, onSaved }) {
  const [f, setF] = useState({ tgl: hariIniISO(), realisasi: String(ajuan.nominal) })
  const [pajak, setPajak] = useState(ajuan.pajak || [])
  const [saving, setSaving] = useState(false); const [error, setError] = useState('')
  const simpan = async () => {
    setSaving(true); setError('')
    const pj = pajak.filter((p) => Number(p.nilai) > 0).map((p) => ({ jenis: p.jenis, dpp: Number(p.dpp) || 0, nilai: Number(p.nilai) || 0 }))
    const { error: err } = await supabase.rpc('keu_ajuan_lpj', { p_id: ajuan.id, p_tgl: f.tgl, p_realisasi: Number(f.realisasi) || 0, p_pajak: pj })
    setSaving(false); if (err) { setError(errMsg(err)); return } onSaved()
  }
  return (
    <ModalShell title={`LPJ Uang Muka — ${ajuan.uraian}`} onClose={onClose} onSubmit={simpan} saving={saving} error={error}>
      <p className="text-sm text-[var(--color-ink-soft)]">Uang muka {formatRupiah(ajuan.nominal)}. Sisa yang tak terpakai dikembalikan ke kas otomatis.</p>
      <div className="grid grid-cols-2 gap-3">
        <Input label="Tanggal LPJ" type="date" value={f.tgl} onChange={(e) => setF((s) => ({ ...s, tgl: e.target.value }))} />
        <Input label="Realisasi (Rp)" type="number" value={f.realisasi} onChange={(e) => setF((s) => ({ ...s, realisasi: e.target.value }))} />
      </div>
      <PajakEditor value={pajak} onChange={setPajak} />
    </ModalShell>
  )
}

function DetailAjuanModal({ ajuan, onClose }) {
  const pj = (ajuan.pajak || []).reduce((s, p) => s + (Number(p.nilai) || 0), 0)
  return (
    <Modal open onClose={onClose} title={`Pengajuan ${ajuan.no}`} width="max-w-2xl">
      <div className="flex flex-col gap-3 text-sm">
        <div className="grid grid-cols-2 gap-2">
          <p><span className="text-[var(--color-ink-soft)]">Tanggal:</span> {formatDate(ajuan.tgl)}</p>
          <p><span className="text-[var(--color-ink-soft)]">Status:</span> <Badge color={STATUS_AJUAN_BADGE[ajuan.status]}>{STATUS_AJUAN[ajuan.status]}</Badge></p>
          <p><span className="text-[var(--color-ink-soft)]">Uraian:</span> {ajuan.uraian}</p>
          <p><span className="text-[var(--color-ink-soft)]">Penerima:</span> {ajuan.penerima}</p>
          <p><span className="text-[var(--color-ink-soft)]">Komponen:</span> {ajuan.komp ? `${ajuan.komp} · ${namaKomp(ajuan.sumber, ajuan.komp)}` : '—'}</p>
          <p><span className="text-[var(--color-ink-soft)]">Akun:</span> {ajuan.akun ? `${ajuan.akun} ${namaAkun(ajuan.akun)}` : '—'}</p>
          <p><span className="text-[var(--color-ink-soft)]">Nominal:</span> <b>{formatRupiah(ajuan.nominal)}</b></p>
          <p><span className="text-[var(--color-ink-soft)]">Jenis/Metode:</span> {ajuan.jenis === 'UM' ? 'Uang muka' : 'Langsung'} · {ajuan.metode}</p>
          {pj > 0 && <p><span className="text-[var(--color-ink-soft)]">Potongan:</span> {(ajuan.pajak || []).map((p) => `${(PAJAK_JENIS[p.jenis] || [p.jenis])[0]} ${formatRupiah(p.nilai)}`).join(' · ')}</p>}
          {ajuan.realisasi != null && <p><span className="text-[var(--color-ink-soft)]">Realisasi LPJ:</span> {formatRupiah(ajuan.realisasi)}</p>}
          {ajuan.sumber_ket && <p><span className="text-[var(--color-ink-soft)]">Asal:</span> Otomatis dari {ajuan.sumber_ket}</p>}
          {ajuan.alasan_batal && <p className="col-span-2 text-[var(--color-danger)]"><span className="text-[var(--color-ink-soft)]">Alasan batal:</span> {ajuan.alasan_batal}</p>}
        </div>
        {Array.isArray(ajuan.log) && ajuan.log.length > 0 && (
          <div className="border-t border-[var(--color-border)] pt-2">
            <p className="mb-1 text-[13px] font-medium text-[var(--color-ink)]">Riwayat</p>
            <ul className="flex flex-col gap-1">{ajuan.log.map((l, i) => <li key={i} className="text-[13px] text-[var(--color-ink-soft)]"><b className="text-[var(--color-ink)]">{l.aksi}</b>{l.ket ? ` — ${l.ket}` : ''} <span className="text-[11px]">{l.waktu ? formatDate(l.waktu) : ''}</span></li>)}</ul>
          </div>
        )}
        <div className="flex justify-end"><Button variant="outline" onClick={onClose}>Tutup</Button></div>
      </div>
    </Modal>
  )
}
