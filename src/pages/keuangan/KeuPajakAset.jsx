// Pajak & Aset:
//  • Pajak terutang (dipotong saat pembayaran pengajuan) → Setor dengan NTPN.
//  • Dana titipan (potongan non-pajak penggajian: BPJS, pinjaman, dll.) → setor.
//  • Register aset tetap (dari Sarpras) + penyusutan; aset Sarpras yang belum
//    tercatat → tautkan ke pembayaran / akui sebagai hibah / koreksi saldo awal.
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Receipt, Landmark, Package, Printer, Download } from 'lucide-react'
import { supabase } from '../../lib/supabaseClient'
import { SectionCard, Button, Badge, Table, Tr, Td, Input, Select, EmptyState, FullPageSpinner, StatCard } from '../../components/ui'
import { formatRupiah, formatDate } from '../../lib/format'
import { GRUP_KAS, PAJAK_JENIS } from '../../lib/keuanganBukuKas'
import { namaAkun } from '../../lib/keuanganAnggaran'
import { akumPenyusutan } from '../../lib/keuanganLaporan'
import { useUnitFilter, UnitSelect, unitToSchoolId, hariIniISO, errMsg, Pesan, ModalShell, cetakElemen, unduhCSV } from './keuShared'

export default function KeuPajakAset({ canSeeAllUnits, canDecide, mySchools }) {
  const { schools } = useUnitFilter(canSeeAllUnits, mySchools)
  const [unit, setUnit] = useState(canSeeAllUnits ? '' : (mySchools[0]?.id || ''))
  const [tab, setTab] = useState('pajak')
  const managesUnit = canDecide || mySchools.some((s) => s.id === unit)

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-end gap-2">
        <UnitSelect value={unit} onChange={setUnit} schools={schools} canSeeAllUnits={canSeeAllUnits} allowAll={false} />
        <div className="flex gap-1">
          {[['pajak', 'Pajak', Receipt], ['titipan', 'Dana Titipan', Landmark], ['aset', 'Aset Tetap', Package]].map(([v, l, Icon]) => (
            <button key={v} onClick={() => setTab(v)} className={`flex items-center gap-1.5 rounded-md px-3 py-2 text-[13px] font-medium ${tab === v ? 'bg-[var(--color-navy)] text-white' : 'bg-[var(--color-paper)] text-[var(--color-ink-soft)]'}`}><Icon className="h-4 w-4" />{l}</button>
          ))}
        </div>
      </div>
      {canSeeAllUnits && !unit ? <p className="text-sm text-[var(--color-ink-soft)]">Pilih unit lebih dulu.</p> : (
        <>
          {tab === 'pajak' && <PajakTab key={unit} unit={unit} managesUnit={managesUnit} />}
          {tab === 'titipan' && <TitipanTab key={unit} unit={unit} managesUnit={managesUnit} />}
          {tab === 'aset' && <AsetTab key={unit} unit={unit} canDecide={canDecide} />}
        </>
      )}
    </div>
  )
}

// ---------------------------------------------------------------- PAJAK
function PajakTab({ unit, managesUnit }) {
  const schoolId = unitToSchoolId(unit)
  const [rows, setRows] = useState(null)
  const [setor, setSetor] = useState([])
  const [pilih, setPilih] = useState(new Set())
  const [modal, setModal] = useState(false)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    setError('')
    let qs = supabase.from('keu_jurnal').select('id, no, tgl, grup, ntpn, uraian, setor, keu_jurnal_baris(debit)').eq('kode', 'SP').order('tgl', { ascending: false }).limit(50)
    qs = schoolId === null ? qs.is('school_id', null) : qs.eq('school_id', schoolId)
    const [{ data, error: e1 }, { data: s }] = await Promise.all([
      supabase.rpc('keu_pajak_terutang', { p_school: schoolId, p_semua: false }), qs,
    ])
    if (e1) setError(errMsg(e1))
    setRows(data || []); setSetor(s || []); setPilih(new Set())
  }, [schoolId])
  useEffect(() => { load() }, [load])

  if (rows === null) return <FullPageSpinner />
  const total = rows.reduce((t, r) => t + Number(r.nilai), 0)
  const terpilih = rows.filter((r) => pilih.has(r.baris_id))
  const grupPilih = [...new Set(terpilih.map((r) => r.grup))]
  const perJenis = rows.reduce((m, r) => { m[r.jenis] = (m[r.jenis] || 0) + Number(r.nilai); return m }, {})
  const toggle = (id) => setPilih((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n })

  return (
    <div className="flex flex-col gap-5">
      <Pesan error={error} info="Pajak dipotong otomatis saat pengajuan belanja dibayar. Setor ke kas negara (e-Billing), lalu catat di sini dengan NTPN 16 karakter dari bukti penerimaan negara." />
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <StatCard label="Pajak Belum Disetor" value={formatRupiah(total)} accent={total ? 'danger' : 'success'} />
        {Object.entries(perJenis).map(([j, n]) => <StatCard key={j} label={(PAJAK_JENIS[j] || [j])[0]} value={formatRupiah(n)} />)}
      </div>
      <SectionCard title="Pajak Terutang" description="Pilih pemotongan yang disetor bersama (satu sumber dana per setoran)."
        actions={managesUnit ? <Button size="sm" disabled={!terpilih.length || grupPilih.length > 1} onClick={() => setModal(true)}>Setor {terpilih.length ? formatRupiah(terpilih.reduce((t, r) => t + Number(r.nilai), 0)) : ''}</Button> : null}>
        {rows.length === 0 ? <EmptyState icon={Receipt} title="Tidak ada pajak terutang" /> : (
          <Table columns={[managesUnit ? '' : null, 'Tanggal', 'No. Bukti', 'Uraian', 'Jenis', 'Dana', 'DPP', 'Pajak'].filter((c) => c !== null)}>
            {rows.map((r) => (
              <Tr key={r.baris_id} onClick={managesUnit ? () => toggle(r.baris_id) : undefined}>
                {managesUnit && <Td><input type="checkbox" checked={pilih.has(r.baris_id)} onChange={() => toggle(r.baris_id)} onClick={(e) => e.stopPropagation()} /></Td>}
                <Td>{formatDate(r.tgl)}</Td><Td className="text-xs">{r.no}</Td><Td>{r.uraian}</Td>
                <Td className="text-xs">{(PAJAK_JENIS[r.jenis] || [r.jenis])[0]}</Td><Td className="text-xs">{GRUP_KAS[r.grup]}</Td>
                <Td className="num">{r.dpp ? formatRupiah(r.dpp) : '—'}</Td><Td className="num font-medium">{formatRupiah(r.nilai)}</Td>
              </Tr>
            ))}
          </Table>
        )}
        {grupPilih.length > 1 && <p className="mt-2 text-xs text-[var(--color-danger)]">Pilihan mencampur sumber dana — setor per sumber dana.</p>}
      </SectionCard>
      <SectionCard title="Riwayat Setoran Pajak">
        {setor.length === 0 ? <EmptyState icon={Receipt} title="Belum ada setoran" /> : (
          <Table columns={['Tanggal', 'No.', 'Uraian', 'Dana', 'NTPN', 'Nilai']}>
            {setor.map((s) => <Tr key={s.id}><Td>{formatDate(s.tgl)}</Td><Td className="text-xs">{s.no}</Td><Td>{s.uraian}</Td><Td className="text-xs">{GRUP_KAS[s.grup]}</Td><Td className="font-mono text-xs">{s.ntpn}</Td><Td className="num">{formatRupiah((s.keu_jurnal_baris || []).reduce((t, b) => t + Number(b.debit || 0), 0))}</Td></Tr>)}
          </Table>
        )}
      </SectionCard>
      {modal && <SetorPajakModal schoolId={schoolId} grup={grupPilih[0]} baris={terpilih} onClose={() => setModal(false)} onSaved={() => { setModal(false); load() }} />}
    </div>
  )
}

function SetorPajakModal({ schoolId, grup, baris, onClose, onSaved }) {
  const [kas, setKas] = useState([])
  const [f, setF] = useState({ kasId: '', tgl: hariIniISO(), ntpn: '' })
  const [saving, setSaving] = useState(false); const [error, setError] = useState('')
  useEffect(() => {
    let q = supabase.from('keu_kas').select('*').eq('grup', grup).eq('aktif', true)
    q = schoolId === null ? q.is('school_id', null) : q.eq('school_id', schoolId)
    q.order('utama', { ascending: false }).then(({ data }) => { setKas(data || []); setF((s) => ({ ...s, kasId: data?.[0]?.id || '' })) })
  }, [schoolId, grup])
  const total = baris.reduce((t, r) => t + Number(r.nilai), 0)
  const simpan = async () => {
    setSaving(true); setError('')
    const { error: err } = await supabase.rpc('keu_setor_pajak', { p_kas_id: f.kasId, p_tgl: f.tgl, p_ntpn: f.ntpn.trim().toUpperCase(), p_baris: baris.map((r) => r.baris_id) })
    setSaving(false); if (err) { setError(errMsg(err)); return } onSaved()
  }
  return (
    <ModalShell title={`Setor Pajak — ${formatRupiah(total)}`} onClose={onClose} onSubmit={simpan} saving={saving} error={error} submitLabel="Catat Setoran">
      <Select label="Rekening pembayar" value={f.kasId} onChange={(e) => setF((s) => ({ ...s, kasId: e.target.value }))}>{kas.map((w) => <option key={w.id} value={w.id}>{w.nama}</option>)}</Select>
      <div className="grid grid-cols-2 gap-3">
        <Input label="Tanggal setor" type="date" value={f.tgl} onChange={(e) => setF((s) => ({ ...s, tgl: e.target.value }))} />
        <Input label="NTPN (16 karakter)" value={f.ntpn} maxLength={16} onChange={(e) => setF((s) => ({ ...s, ntpn: e.target.value }))} />
      </div>
    </ModalShell>
  )
}

// ---------------------------------------------------------------- TITIPAN
function TitipanTab({ unit, managesUnit }) {
  const schoolId = unitToSchoolId(unit)
  const [saldo, setSaldo] = useState(null)
  const [hist, setHist] = useState([])
  const [modal, setModal] = useState(false)
  const [error, setError] = useState('')
  const load = useCallback(async () => {
    const today = hariIniISO()
    const [{ data: s, error: e1 }, { data: bb }] = await Promise.all([
      supabase.rpc('keu_lap_saldo', { p_school: schoolId, p_semua: false, p_grup: null, p_dari: today, p_sampai: today }),
      supabase.rpc('keu_lap_buku_besar', { p_school: schoolId, p_semua: false, p_grup: null, p_akun: '2-1400', p_dari: '2000-01-01', p_sampai: today }),
    ])
    if (e1) setError(errMsg(e1))
    const r = (s || []).find((x) => x.akun === '2-1400')
    setSaldo(r ? -(Number(r.awal) + Number(r.debit) - Number(r.kredit)) : 0)
    setHist((bb || []).slice(-30).reverse())
  }, [schoolId])
  useEffect(() => { load() }, [load])
  if (saldo === null) return <FullPageSpinner />
  return (
    <div className="flex flex-col gap-5">
      <Pesan error={error} info="Potongan gaji non-pajak (BPJS, pinjaman koperasi, dll.) ditahan sebagai dana titipan saat gaji dibayar dari pengajuan Penggajian. Setor ke pihak penerima di sini." />
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <StatCard label="Saldo Dana Titipan" value={formatRupiah(saldo)} accent={saldo ? 'gold' : undefined} />
      </div>
      <SectionCard title="Mutasi Dana Titipan" actions={managesUnit && saldo > 0 ? <Button size="sm" onClick={() => setModal(true)}>Setor Titipan</Button> : null}>
        {hist.length === 0 ? <EmptyState icon={Landmark} title="Belum ada mutasi" /> : (
          <Table columns={['Tanggal', 'No.', 'Uraian', 'Ditahan', 'Disetor']}>
            {hist.map((h, i) => <Tr key={i}><Td>{formatDate(h.tgl)}</Td><Td className="text-xs">{h.no}</Td><Td>{h.uraian}</Td><Td className="num">{h.kredit ? formatRupiah(h.kredit) : ''}</Td><Td className="num">{h.debit ? formatRupiah(h.debit) : ''}</Td></Tr>)}
          </Table>
        )}
      </SectionCard>
      {modal && <SetorTitipanModal schoolId={schoolId} saldo={saldo} onClose={() => setModal(false)} onSaved={() => { setModal(false); load() }} />}
    </div>
  )
}

function SetorTitipanModal({ schoolId, saldo, onClose, onSaved }) {
  const [kas, setKas] = useState([])
  const [f, setF] = useState({ kasId: '', tgl: hariIniISO(), nominal: String(saldo), penerima: '' })
  const [saving, setSaving] = useState(false); const [error, setError] = useState('')
  useEffect(() => {
    let q = supabase.from('keu_kas').select('*').eq('grup', 'PEND').eq('aktif', true)
    q = schoolId === null ? q.is('school_id', null) : q.eq('school_id', schoolId)
    q.order('utama', { ascending: false }).then(({ data }) => { setKas(data || []); setF((s) => ({ ...s, kasId: data?.[0]?.id || '' })) })
  }, [schoolId])
  const simpan = async () => {
    const w = kas.find((x) => x.id === f.kasId); const n = Number(f.nominal) || 0
    if (!w) { setError('Pilih rekening.'); return }
    if (!f.penerima.trim()) { setError('Isi penerima (mis. BPJS Kesehatan, Koperasi).'); return }
    setSaving(true); setError('')
    const { error: err } = await supabase.rpc('keu_jurnal_umum', { p_unit: schoolId, p_grup: 'PEND', p_tgl: f.tgl, p_uraian: `Setor dana titipan potongan gaji — ${f.penerima.trim()}`,
      p_baris: [{ akun: '2-1400', debit: n, kredit: 0 }, { akun: w.akun, debit: 0, kredit: n, kas_id: w.id }] })
    setSaving(false); if (err) { setError(errMsg(err)); return } onSaved()
  }
  return (
    <ModalShell title="Setor Dana Titipan" onClose={onClose} onSubmit={simpan} saving={saving} error={error} submitLabel="Catat Setoran">
      <Select label="Rekening (Dana Pendidikan)" value={f.kasId} onChange={(e) => setF((s) => ({ ...s, kasId: e.target.value }))}>{kas.map((w) => <option key={w.id} value={w.id}>{w.nama}</option>)}</Select>
      <div className="grid grid-cols-2 gap-3">
        <Input label="Tanggal" type="date" value={f.tgl} onChange={(e) => setF((s) => ({ ...s, tgl: e.target.value }))} />
        <Input label="Nominal (Rp)" type="number" value={f.nominal} onChange={(e) => setF((s) => ({ ...s, nominal: e.target.value }))} />
      </div>
      <Input label="Disetor kepada" value={f.penerima} onChange={(e) => setF((s) => ({ ...s, penerima: e.target.value }))} placeholder="mis. BPJS Ketenagakerjaan" />
    </ModalShell>
  )
}

// ---------------------------------------------------------------- ASET
function AsetTab({ unit, canDecide }) {
  const schoolId = unitToSchoolId(unit)
  const [reg, setReg] = useState(null)
  const [belum, setBelum] = useState([])
  const [ajuanAset, setAjuanAset] = useState([])
  const [tgl, setTgl] = useState(hariIniISO())
  const [error, setError] = useState(''); const [info, setInfo] = useState('')
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    if (schoolId === null) { setReg([]); setBelum([]); return }
    const [{ data: r, error: e1 }, { data: a }, { data: aj }] = await Promise.all([
      supabase.from('keu_aset_akui').select('*, aset!aset_id(nama, kode_aset, status, kondisi)').eq('school_id', schoolId).order('tgl_perolehan'),
      supabase.from('aset').select('id, nama, kode_aset, nilai_perolehan, tanggal_perolehan, tahun_perolehan, sumber_dana').eq('school_id', schoolId).eq('status', 'aktif').gt('nilai_perolehan', 0),
      supabase.from('keu_ajuan').select('id, no, uraian, nominal, realisasi, akun, tgl_bayar').eq('school_id', schoolId).eq('status', 'selesai').is('aset_id', null).like('akun', '1-2%'),
    ])
    if (e1) setError(errMsg(e1))
    const ada = new Set((r || []).map((x) => x.aset_id))
    setReg(r || []); setBelum((a || []).filter((x) => !ada.has(x.id))); setAjuanAset(aj || [])
  }, [schoolId])
  useEffect(() => { load() }, [load])

  const rpc = async (fn, args, ok) => {
    setBusy(true); setError(''); setInfo('')
    const { error: err } = await supabase.rpc(fn, args)
    setBusy(false); if (err) { setError(errMsg(err)); return } setInfo(ok); load()
  }

  const baris = useMemo(() => (reg || []).map((a) => {
    const akum = a.dihapus_at ? 0 : akumPenyusutan(a, tgl)
    return { ...a, akum, buku: a.dihapus_at ? 0 : Number(a.nilai) - akum }
  }), [reg, tgl])

  if (schoolId === null) return <p className="text-sm text-[var(--color-ink-soft)]">Aset tetap dicatat per sekolah — pilih unit sekolah.</p>
  if (reg === null) return <FullPageSpinner />
  const aktif = baris.filter((b) => !b.dihapus_at)
  const tot = aktif.reduce((t, b) => ({ nilai: t.nilai + Number(b.nilai), akum: t.akum + b.akum, buku: t.buku + b.buku }), { nilai: 0, akum: 0, buku: 0 })

  return (
    <div className="flex flex-col gap-5">
      <Pesan error={error} info={info || 'Register aset bersumber dari Inventaris Sarpras. Aset dari pengadaan DKA tercatat otomatis saat pembayarannya; hibah barang langsung diakui. Penyusutan garis lurus sesuai umur ekonomis golongan (Sarpras) dibukukan otomatis tiap bulan.'} />
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <StatCard label="Nilai Perolehan" value={formatRupiah(tot.nilai)} />
        <StatCard label="Akumulasi Penyusutan" value={formatRupiah(tot.akum)} accent="gold" />
        <StatCard label="Nilai Buku" value={formatRupiah(tot.buku)} accent="navy" />
        <StatCard label="Belum Tercatat di Keuangan" value={belum.length} accent={belum.length ? 'danger' : 'success'} />
      </div>

      <div id="cetak-aset">
        <SectionCard title="Register Aset Tetap & Penyusutan" description={`Posisi per ${tgl}.`}
          actions={<div className="no-print flex items-center gap-2"><Input type="date" containerClassName="w-40" value={tgl} onChange={(e) => setTgl(e.target.value)} />
            <Button size="sm" variant="outline" onClick={() => cetakElemen('cetak-aset', 'Register Aset Tetap & Penyusutan', `per ${tgl}`)}><Printer className="h-4 w-4" /></Button>
            <Button size="sm" variant="outline" onClick={() => unduhCSV(`Register aset ${tgl}`, ['Kode', 'Aset', 'Akun', 'Perolehan', 'Nilai', 'Umur (bln)', 'Akumulasi', 'Nilai buku', 'Status'], baris.map((b) => [b.aset?.kode_aset, b.aset?.nama, b.akun, b.tgl_perolehan, b.nilai, b.umur_bulan || '-', b.akum, b.buku, b.dihapus_at ? `Dihapus ${b.dihapus_at}` : 'Aktif']))}><Download className="h-4 w-4" /></Button></div>}>
          {baris.length === 0 ? <EmptyState icon={Package} title="Belum ada aset tercatat" description="Aset tercatat saat Pembukaan Buku, pembayaran pengadaan, atau hibah." /> : (
            <Table columns={['Aset', 'Akun', 'Perolehan', 'Nilai', 'Umur', 'Akumulasi', 'Nilai Buku', 'Asal']}>
              {baris.map((b) => (
                <Tr key={b.aset_id}>
                  <Td>{b.aset?.nama || '—'}<span className="block text-[11px] text-[var(--color-ink-soft)]">{b.aset?.kode_aset || ''}{b.dihapus_at ? ` · dihapus ${formatDate(b.dihapus_at)}` : ''}</span></Td>
                  <Td className="text-xs">{namaAkun(b.akun)}</Td>
                  <Td className="text-xs">{formatDate(b.tgl_perolehan)}</Td>
                  <Td className="num">{formatRupiah(b.nilai)}</Td>
                  <Td className="text-xs">{b.umur_bulan ? `${b.umur_bulan / 12} th` : 'tidak disusutkan'}</Td>
                  <Td className="num">{formatRupiah(b.akum)}</Td>
                  <Td className="num font-medium">{formatRupiah(b.buku)}</Td>
                  <Td><Badge color={b.sumber === 'hibah' ? 'gold' : b.sumber === 'beli' ? 'navy' : 'neutral'}>{{ pembukaan: 'Saldo awal', beli: 'Pembelian', hibah: 'Hibah', manual: 'Koreksi' }[b.sumber]}</Badge></Td>
                </Tr>
              ))}
              <Tr><Td colSpan={3} className="font-semibold">Jumlah (aktif)</Td><Td className="num font-semibold">{formatRupiah(tot.nilai)}</Td><Td /><Td className="num font-semibold">{formatRupiah(tot.akum)}</Td><Td className="num font-semibold">{formatRupiah(tot.buku)}</Td><Td /></Tr>
            </Table>
          )}
        </SectionCard>
      </div>

      {belum.length > 0 && (
        <SectionCard title="Aset Sarpras Belum Tercatat di Keuangan" description="Aset aktif di Inventaris yang belum masuk neraca. Pilih: tautkan ke pembayaran pengajuan (bila dibeli lewat pengajuan manual), akui sebagai hibah barang, atau koreksi saldo awal (aset lama yang terlewat).">
          <Table columns={['Aset', 'Perolehan', 'Nilai', 'Sumber dana', canDecide ? 'Tindakan' : null].filter((c) => c !== null)}>
            {belum.map((a) => (
              <Tr key={a.id}>
                <Td>{a.nama}<span className="block text-[11px] text-[var(--color-ink-soft)]">{a.kode_aset || ''}</span></Td>
                <Td className="text-xs">{a.tanggal_perolehan ? formatDate(a.tanggal_perolehan) : a.tahun_perolehan || '—'}</Td>
                <Td className="num">{formatRupiah(a.nilai_perolehan)}</Td>
                <Td className="text-xs">{a.sumber_dana || '—'}</Td>
                {canDecide && <Td><div className="flex flex-wrap items-center gap-1.5">
                  {ajuanAset.length > 0 && (
                    <select className="rounded border border-[var(--color-border)] px-2 py-1 text-xs" defaultValue="" disabled={busy}
                      onChange={(e) => e.target.value && rpc('keu_aset_tautkan', { p_aset: a.id, p_ajuan: e.target.value }, `${a.nama} ditautkan ke pembayarannya.`)}>
                      <option value="">Tautkan ke pembayaran…</option>
                      {ajuanAset.map((j) => <option key={j.id} value={j.id}>{j.no} · {j.uraian} · {formatRupiah(j.realisasi ?? j.nominal)}</option>)}
                    </select>
                  )}
                  <Button size="sm" variant="outline" disabled={busy} onClick={() => window.confirm(`Akui ${a.nama} sebagai hibah/donasi barang senilai ${formatRupiah(a.nilai_perolehan)}?`) && rpc('keu_aset_akui_manual', { p_aset: a.id, p_sumber: 'hibah', p_tgl: hariIniISO() }, `${a.nama} diakui sebagai hibah.`)}>Hibah</Button>
                  <Button size="sm" variant="outline" disabled={busy} onClick={() => window.confirm(`Catat ${a.nama} sebagai koreksi saldo awal (aset lama yang terlewat)?`) && rpc('keu_aset_akui_manual', { p_aset: a.id, p_sumber: 'koreksi', p_tgl: hariIniISO() }, `${a.nama} dicatat sebagai koreksi saldo awal.`)}>Koreksi saldo awal</Button>
                </div></Td>}
              </Tr>
            ))}
          </Table>
        </SectionCard>
      )}
    </div>
  )
}
