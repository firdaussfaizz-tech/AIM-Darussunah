// Laporan Keuangan (skema keu_*). Semua angka dari jurnal berpasangan;
// agregasi di server (keu_lap_*). Setiap laporan dapat dicetak & diunduh CSV.
import { useEffect, useMemo, useState } from 'react'
import { Printer, Download, FileBarChart } from 'lucide-react'
import { supabase } from '../../lib/supabaseClient'
import { SectionCard, Button, Table, Tr, Td, Input, Select, EmptyState, FullPageSpinner } from '../../components/ui'
import { formatRupiah, formatDate } from '../../lib/format'
import { AKUN, SUMBER, grupDana, siklusDana, opsiPeriode, namaPeriode, grupAnggaran, BULAN_PENDEK, jmlItem } from '../../lib/keuanganAnggaran'
import { KODE_JURNAL, GRUP_KAS, REF_JURNAL } from '../../lib/keuanganBukuKas'
import { kategoriRekening } from '../../lib/arkasKode'
import { neracaSaldo, posisiKeuangan, aktivitas, perubahanAsetNeto, arusKas, saldoKasAwal, KELOMPOK_ARUS, rencanaKasBulanan, rekapSnp, namaAkun } from '../../lib/keuanganLaporan'
import { useUnitFilter, UnitSelect, unitParams, unitToSchoolId, hariIniISO, errMsg, Pesan, cetakElemen, unduhCSV } from './keuShared'

const JENIS = [
  ['isak', 'Laporan Keuangan (ISAK 335)'], ['ns', 'Neraca Saldo'], ['bb', 'Buku Besar'], ['jurnal', 'Daftar Jurnal'],
  ['rkas', 'RKAS / RAPB (cetak)'], ['lra', 'Realisasi Anggaran (LRA, BOS: SPTJM)'], ['tutup', 'Register Penutupan Kas'],
]
const rp = (n) => formatRupiah(Math.round(Number(n || 0)))
const rentang = (periode) => {
  if (/^\d{4}$/.test(periode)) return [`${periode}-01-01`, `${periode}-12-31`]
  const y = Number(String(periode).split('/')[0]); return [`${y}-07-01`, `${y + 1}-06-30`]
}
const minTgl = (a, b) => (a < b ? a : b)

export default function KeuLaporan({ canSeeAllUnits, mySchools }) {
  const { schools } = useUnitFilter(canSeeAllUnits, mySchools)
  const [unit, setUnit] = useState(canSeeAllUnits ? '' : (mySchools[0]?.id || ''))
  const [jenis, setJenis] = useState('isak')
  const y = new Date().getFullYear()
  const [dari, setDari] = useState(`${y}-01-01`)
  const [sampai, setSampai] = useState(hariIniISO())
  const [grup, setGrup] = useState('')
  const unitLabel = unit === '' ? 'Konsolidasi seluruh unit' : unit === 'YYS' ? 'Yayasan (pusat)' : (() => { const s = schools.find((x) => x.id === unit); return s ? `${s.jenjang} ${s.nama}` : '' })()
  const pakaiPeriode = ['isak', 'ns', 'bb', 'jurnal'].includes(jenis)
  const butuhUnit = ['rkas', 'lra', 'tutup'].includes(jenis)

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-end gap-2">
        <Select label="Laporan" containerClassName="w-72" value={jenis} onChange={(e) => setJenis(e.target.value)}>
          {JENIS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </Select>
        <UnitSelect value={unit} onChange={setUnit} schools={schools} canSeeAllUnits={canSeeAllUnits} allowAll={!butuhUnit} />
        {pakaiPeriode && <>
          <Input label="Dari" type="date" containerClassName="w-40" value={dari} onChange={(e) => setDari(e.target.value)} />
          <Input label="Sampai" type="date" containerClassName="w-40" value={sampai} onChange={(e) => setSampai(e.target.value)} />
          {jenis !== 'isak' && <Select label="Sumber dana" containerClassName="w-40" value={grup} onChange={(e) => setGrup(e.target.value)}>
            <option value="">Semua</option>{Object.entries(GRUP_KAS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </Select>}
        </>}
      </div>
      {butuhUnit && canSeeAllUnits && unit === '' ? <p className="text-sm text-[var(--color-ink-soft)]">Pilih unit lebih dulu.</p> : (
        <>
          {jenis === 'isak' && <LapIsak key={`${unit}${dari}${sampai}`} unit={unit} unitLabel={unitLabel} dari={dari} sampai={sampai} />}
          {jenis === 'ns' && <LapNeracaSaldo key={`${unit}${dari}${sampai}${grup}`} unit={unit} unitLabel={unitLabel} dari={dari} sampai={sampai} grup={grup} />}
          {jenis === 'bb' && <LapBukuBesar unit={unit} unitLabel={unitLabel} dari={dari} sampai={sampai} grup={grup} />}
          {jenis === 'jurnal' && <LapJurnal key={`${unit}${dari}${sampai}${grup}`} unit={unit} unitLabel={unitLabel} dari={dari} sampai={sampai} grup={grup} />}
          {jenis === 'rkas' && <LapAnggaran mode="rkas" unit={unit} unitLabel={unitLabel} />}
          {jenis === 'lra' && <LapAnggaran mode="lra" unit={unit} unitLabel={unitLabel} />}
          {jenis === 'tutup' && <LapTutup key={unit} unit={unit} unitLabel={unitLabel} />}
        </>
      )}
    </div>
  )
}

function Alat({ id, judul, sub, csv }) {
  return (
    <div className="flex gap-2">
      <Button size="sm" variant="outline" onClick={() => cetakElemen(id, judul, sub)}><Printer className="h-4 w-4" /> Cetak</Button>
      {csv && <Button size="sm" variant="outline" onClick={csv}><Download className="h-4 w-4" /> CSV</Button>}
    </div>
  )
}

function Ttd({ kiri = 'Bendahara', kanan = 'Kepala Sekolah / Ketua Yayasan' }) {
  return (
    <div className="ttd mt-8 hidden justify-between print:flex">
      <div><p>{kiri}</p><br /><br /><br /><p>(______________________)</p></div>
      <div><p>{kanan}</p><br /><br /><br /><p>(______________________)</p></div>
    </div>
  )
}

// ------------------------------------------------------------ ISAK 335
function LapIsak({ unit, unitLabel, dari, sampai }) {
  const [d, setD] = useState(null); const [error, setError] = useState('')
  useEffect(() => {
    let alive = true
    ;(async () => {
      const p = unitParams(unit)
      const call = (g) => supabase.rpc('keu_lap_saldo', { ...p, p_grup: g, p_dari: dari, p_sampai: sampai })
      const [b, pe, t, ak, semua] = await Promise.all([call('BOS'), call('PEND'), call('TRK'),
        supabase.rpc('keu_lap_arus_kas', { ...p, p_grup: null, p_dari: dari, p_sampai: sampai }), call(null)])
      if (!alive) return
      const e = [b, pe, t, ak, semua].find((x) => x.error); if (e) setError(errMsg(e.error))
      const perGrup = { BOS: b.data || [], PEND: pe.data || [], TRK: t.data || [] }
      setD({ pos: posisiKeuangan(perGrup), akt: aktivitas(perGrup), pan: perubahanAsetNeto(perGrup), arus: arusKas(ak.data || [], saldoKasAwal(semua.data || [])) })
    })()
    return () => { alive = false }
  }, [unit, dari, sampai])
  if (!d) return <FullPageSpinner />
  const { pos, akt, pan, arus } = d
  const sub = `${unitLabel} · ${formatDate(dari)} – ${formatDate(sampai)}`
  return (
    <div className="flex flex-col gap-4">
      <Pesan error={error} />
      <div className="flex justify-end"><Alat id="cetak-isak" judul="Laporan Keuangan (ISAK 335)" sub={sub} /></div>
      <div id="cetak-isak" className="flex flex-col gap-5">
        <SectionCard title={`1. Laporan Posisi Keuangan per ${formatDate(sampai)}`} description={unitLabel}>
          <Table columns={['Pos', 'Jumlah']}>
            <Tr><Td className="font-semibold" colSpan={2}>ASET</Td></Tr>
            <Tr><Td className="pl-3 font-medium" colSpan={2}>Aset lancar</Td></Tr>
            {pos.lancar.map((x) => <Tr key={x.akun}><Td className="pl-6">{x.nama}</Td><Td className="num">{rp(x.nilai)}</Td></Tr>)}
            <Tr><Td className="pl-3">Jumlah aset lancar</Td><Td className="num font-medium">{rp(pos.totLancar)}</Td></Tr>
            <Tr><Td className="pl-3 font-medium" colSpan={2}>Aset tidak lancar</Td></Tr>
            {pos.tetap.map((x) => <Tr key={x.akun}><Td className="pl-6">{x.nama}</Td><Td className="num">{rp(x.nilai)}</Td></Tr>)}
            <Tr><Td className="pl-3">Jumlah aset tidak lancar</Td><Td className="num font-medium">{rp(pos.totTetap)}</Td></Tr>
            <Tr><Td className="font-semibold">JUMLAH ASET</Td><Td className="num font-semibold">{rp(pos.totAset)}</Td></Tr>
            <Tr><Td className="font-semibold" colSpan={2}>LIABILITAS</Td></Tr>
            {pos.liab.map((x) => <Tr key={x.akun}><Td className="pl-6">{x.nama}</Td><Td className="num">{rp(x.nilai)}</Td></Tr>)}
            <Tr><Td className="pl-3">Jumlah liabilitas</Td><Td className="num font-medium">{rp(pos.totLiab)}</Td></Tr>
            <Tr><Td className="font-semibold" colSpan={2}>ASET NETO</Td></Tr>
            <Tr><Td className="pl-6">Tanpa pembatasan dari pemberi sumber daya</Td><Td className="num">{rp(pos.netoTanpa)}</Td></Tr>
            <Tr><Td className="pl-6">Dengan pembatasan dari pemberi sumber daya (BOS & dana terikat)</Td><Td className="num">{rp(pos.netoDengan)}</Td></Tr>
            <Tr><Td className="pl-3">Jumlah aset neto</Td><Td className="num font-medium">{rp(pos.totNeto)}</Td></Tr>
            <Tr><Td className="font-semibold">JUMLAH LIABILITAS DAN ASET NETO</Td><Td className="num font-semibold">{rp(pos.totLiab + pos.totNeto)}</Td></Tr>
          </Table>
          {Math.abs(pos.totAset - pos.totLiab - pos.totNeto) > 1 && <p className="mt-2 text-xs text-[var(--color-danger)]">Selisih {rp(pos.totAset - pos.totLiab - pos.totNeto)} — periksa jurnal pada sumber dana berbeda.</p>}
        </SectionCard>

        <SectionCard title="2. Laporan Penghasilan Komprehensif" description={`${formatDate(dari)} – ${formatDate(sampai)}`}>
          <Table columns={['Pos', 'Tanpa pembatasan', 'Dengan pembatasan', 'Jumlah']}>
            <Tr><Td className="font-semibold" colSpan={4}>PENDAPATAN</Td></Tr>
            {akt.pend.map((x) => <Tr key={x.akun}><Td className="pl-6">{x.nama}</Td><Td className="num">{rp(x.tanpa)}</Td><Td className="num">{rp(x.dengan)}</Td><Td className="num">{rp(x.total)}</Td></Tr>)}
            <Tr><Td className="pl-3">Jumlah pendapatan</Td><Td className="num font-medium">{rp(akt.pendTanpa)}</Td><Td className="num font-medium">{rp(akt.pendDengan)}</Td><Td className="num font-medium">{rp(akt.pendTanpa + akt.pendDengan)}</Td></Tr>
            <Tr><Td className="font-semibold" colSpan={4}>BEBAN</Td></Tr>
            {akt.beban.map((x) => <Tr key={x.akun}><Td className="pl-6">{x.nama}</Td><Td className="num">{rp(x.tanpa)}</Td><Td className="num">{rp(x.dengan)}</Td><Td className="num">{rp(x.total)}</Td></Tr>)}
            <Tr><Td className="pl-3">Jumlah beban</Td><Td className="num font-medium">{rp(akt.bebanTanpa)}</Td><Td className="num font-medium">{rp(akt.bebanDengan)}</Td><Td className="num font-medium">{rp(akt.bebanTanpa + akt.bebanDengan)}</Td></Tr>
            <Tr><Td className="font-semibold">SURPLUS (DEFISIT)</Td><Td className="num font-semibold">{rp(akt.surplusTanpa)}</Td><Td className="num font-semibold">{rp(akt.surplusDengan)}</Td><Td className="num font-semibold">{rp(akt.surplusTanpa + akt.surplusDengan)}</Td></Tr>
            <Tr><Td className="text-[13px] text-[var(--color-ink-soft)]" colSpan={4}>Penghasilan komprehensif lain: nihil. Belanja aset tetap tidak dibebankan; dicatat sebagai aset dan disusutkan.</Td></Tr>
          </Table>
        </SectionCard>

        <SectionCard title="3. Laporan Perubahan Aset Neto">
          <Table columns={['Pos', 'Tanpa pembatasan', 'Dengan pembatasan', 'Jumlah']}>
            <Tr><Td>Saldo awal ({formatDate(dari)})</Td><Td className="num">{rp(pan.awalT)}</Td><Td className="num">{rp(pan.awalD)}</Td><Td className="num">{rp(pan.awalT + pan.awalD)}</Td></Tr>
            <Tr><Td>Surplus (defisit) periode</Td><Td className="num">{rp(akt.surplusTanpa)}</Td><Td className="num">{rp(akt.surplusDengan)}</Td><Td className="num">{rp(akt.surplusTanpa + akt.surplusDengan)}</Td></Tr>
            <Tr><Td>Saldo awal/pindahan & koreksi langsung ke aset neto</Td><Td className="num">{rp(pan.langsungT)}</Td><Td className="num">{rp(pan.langsungD)}</Td><Td className="num">{rp(pan.langsungT + pan.langsungD)}</Td></Tr>
            <Tr><Td className="font-semibold">Saldo akhir ({formatDate(sampai)})</Td><Td className="num font-semibold">{rp(pan.akhirT)}</Td><Td className="num font-semibold">{rp(pan.akhirD)}</Td><Td className="num font-semibold">{rp(pan.akhirT + pan.akhirD)}</Td></Tr>
          </Table>
        </SectionCard>

        <SectionCard title="4. Laporan Arus Kas (metode langsung)">
          <Table columns={['Pos', 'Masuk', 'Keluar', 'Neto']}>
            {Object.entries(KELOMPOK_ARUS).map(([k, l]) => (
              <FragmentArus key={k} label={l} rows={arus.g[k]} neto={k === 'operasi' ? arus.nOp : k === 'investasi' ? arus.nIn : arus.nPd} />
            ))}
            <Tr><Td className="font-semibold">Kenaikan (penurunan) kas</Td><Td /><Td /><Td className="num font-semibold">{rp(arus.kenaikan)}</Td></Tr>
            <Tr><Td>Kas awal periode</Td><Td /><Td /><Td className="num">{rp(arus.awal)}</Td></Tr>
            <Tr><Td className="font-semibold">Kas akhir periode</Td><Td /><Td /><Td className="num font-semibold">{rp(arus.akhir)}</Td></Tr>
          </Table>
        </SectionCard>

        <SectionCard title="5. Catatan atas Laporan Keuangan (ringkas)">
          <ol className="list-decimal space-y-1 pl-5 text-[13px] text-[var(--color-ink)]">
            <li>Laporan disusun berdasarkan ISAK 335 (Penyajian Laporan Keuangan Entitas Berorientasi Nonlaba) dengan basis akrual, dari jurnal berpasangan seluruh unit ({unitLabel}).</li>
            <li>Aset neto <b>dengan pembatasan</b> mencakup dana BOS (Reguler/Kinerja/Afirmasi) yang penggunaannya dibatasi Juknis (Permendikdasmen 8/2026) serta hibah/donasi terikat; dana pendidikan dari peserta didik dan donasi tidak terikat disajikan <b>tanpa pembatasan</b>.</li>
            <li>Pendapatan SPP diakui setiap awal bulan tagihan dan Uang Pangkal saat ditagihkan; keringanan/beasiswa disajikan sebagai beban. Pembayaran sebelum bulan tagihan disajikan sebagai pendapatan diterima di muka.</li>
            <li>Aset tetap dicatat sebesar biaya perolehan (hibah barang sebesar nilai wajar) dan disusutkan garis lurus sesuai umur ekonomis golongan aset Sarpras; tanah dan konstruksi dalam pengerjaan tidak disusutkan.</li>
            <li>Pajak yang dipotong dan potongan gaji non-pajak disajikan sebagai liabilitas sampai disetor. Saldo antarunit (rekening koran) saling hapus dalam laporan konsolidasi.</li>
          </ol>
        </SectionCard>
        <Ttd kiri="Bendahara Yayasan" kanan="Ketua Yayasan" />
      </div>
    </div>
  )
}

function FragmentArus({ label, rows, neto }) {
  return (
    <>
      <Tr><Td className="font-semibold" colSpan={4}>{label}</Td></Tr>
      {rows.map((x) => <Tr key={x.akun}><Td className="pl-6">{x.nama}</Td><Td className="num">{x.masuk ? rp(x.masuk) : ''}</Td><Td className="num">{x.keluar ? rp(x.keluar) : ''}</Td><Td className="num">{rp(x.neto)}</Td></Tr>)}
      <Tr><Td className="pl-3">Kas neto {label.toLowerCase()}</Td><Td /><Td /><Td className="num font-medium">{rp(neto)}</Td></Tr>
    </>
  )
}

// ------------------------------------------------------------ NERACA SALDO
function LapNeracaSaldo({ unit, unitLabel, dari, sampai, grup }) {
  const [ns, setNs] = useState(null); const [error, setError] = useState('')
  useEffect(() => {
    supabase.rpc('keu_lap_saldo', { ...unitParams(unit), p_grup: grup || null, p_dari: dari, p_sampai: sampai }).then(({ data, error: e }) => { if (e) setError(errMsg(e)); setNs(neracaSaldo(data || [])) })
  }, [unit, dari, sampai, grup])
  if (!ns) return <FullPageSpinner />
  const sub = `${unitLabel}${grup ? ' · ' + GRUP_KAS[grup] : ''} · ${formatDate(dari)} – ${formatDate(sampai)}`
  const csv = () => unduhCSV(`Neraca saldo ${dari} ${sampai}`, ['Akun', 'Nama', 'Saldo awal', 'Debit', 'Kredit', 'Saldo debit', 'Saldo kredit'], ns.baris.map((r) => [r.akun, r.nama, r.awal, r.debit, r.kredit, r.sd, r.sk]))
  return (
    <SectionCard title="Neraca Saldo" description={sub} actions={<Alat id="cetak-ns" judul="Neraca Saldo" sub={sub} csv={csv} />}>
      <Pesan error={error} />
      <div id="cetak-ns">
        <Table columns={['Akun', 'Nama', 'Saldo awal', 'Mutasi debit', 'Mutasi kredit', 'Saldo debit', 'Saldo kredit']}>
          {ns.baris.map((r) => <Tr key={r.akun}><Td className="text-xs">{r.akun}</Td><Td>{r.nama}</Td><Td className="num">{rp(r.awal)}</Td><Td className="num">{rp(r.debit)}</Td><Td className="num">{rp(r.kredit)}</Td><Td className="num">{r.sd ? rp(r.sd) : ''}</Td><Td className="num">{r.sk ? rp(r.sk) : ''}</Td></Tr>)}
          <Tr><Td colSpan={3} className="font-semibold">Jumlah</Td><Td className="num font-semibold">{rp(ns.tot.debit)}</Td><Td className="num font-semibold">{rp(ns.tot.kredit)}</Td><Td className="num font-semibold">{rp(ns.tot.sd)}</Td><Td className="num font-semibold">{rp(ns.tot.sk)}</Td></Tr>
        </Table>
        {ns.tot.sd !== ns.tot.sk && !grup && <p className="mt-2 text-xs text-[var(--color-danger)]">Saldo tidak seimbang — hubungi pengembang.</p>}
      </div>
    </SectionCard>
  )
}

// ------------------------------------------------------------ BUKU BESAR
function LapBukuBesar({ unit, unitLabel, dari, sampai, grup }) {
  const [akun, setAkun] = useState('1-1200')
  const [rows, setRows] = useState(null); const [awal, setAwal] = useState(0); const [error, setError] = useState('')
  useEffect(() => {
    let alive = true; setRows(null)
    const p = { ...unitParams(unit), p_grup: grup || null }
    Promise.all([
      supabase.rpc('keu_lap_buku_besar', { ...p, p_akun: akun, p_dari: dari, p_sampai: sampai }),
      supabase.rpc('keu_lap_saldo', { ...p, p_dari: dari, p_sampai: sampai }),
    ]).then(([a, b]) => {
      if (!alive) return
      if (a.error) setError(errMsg(a.error))
      setRows(a.data || []); setAwal(Number((b.data || []).find((x) => x.akun === akun)?.awal || 0))
    })
    return () => { alive = false }
  }, [unit, dari, sampai, grup, akun])
  const baris = useMemo(() => { let s = awal; return (rows || []).map((r) => { s += Number(r.debit) - Number(r.kredit); return { ...r, saldo: s } }) }, [rows, awal])
  const sub = `${akun} ${namaAkun(akun)} · ${unitLabel} · ${formatDate(dari)} – ${formatDate(sampai)}`
  return (
    <SectionCard title="Buku Besar" description={sub} actions={<div className="flex items-end gap-2">
      <Select containerClassName="w-72" value={akun} onChange={(e) => setAkun(e.target.value)}>{AKUN.map((a) => <option key={a.kode} value={a.kode}>{a.kode} {a.nama}</option>)}</Select>
      <Alat id="cetak-bb" judul="Buku Besar" sub={sub} csv={() => unduhCSV(`Buku besar ${akun}`, ['Tanggal', 'No', 'Uraian', 'Debit', 'Kredit', 'Saldo'], baris.map((r) => [r.tgl, r.no, r.uraian, r.debit, r.kredit, r.saldo]))} /></div>}>
      <Pesan error={error} />
      {rows === null ? <FullPageSpinner /> : (
        <div id="cetak-bb">
          <Table columns={['Tanggal', 'No.', 'Uraian', 'Debit', 'Kredit', 'Saldo (D−K)']}>
            <Tr><Td colSpan={5} className="font-medium">Saldo awal</Td><Td className="num font-medium">{rp(awal)}</Td></Tr>
            {baris.map((r, i) => <Tr key={i}><Td>{formatDate(r.tgl)}</Td><Td className="text-xs">{r.no}<span className="block text-[10px] text-[var(--color-ink-soft)]">{KODE_JURNAL[r.kode] || r.kode}</span></Td><Td>{r.uraian}</Td><Td className="num">{r.debit ? rp(r.debit) : ''}</Td><Td className="num">{r.kredit ? rp(r.kredit) : ''}</Td><Td className="num">{rp(r.saldo)}</Td></Tr>)}
            <Tr><Td colSpan={5} className="font-semibold">Saldo akhir</Td><Td className="num font-semibold">{rp(baris.length ? baris[baris.length - 1].saldo : awal)}</Td></Tr>
          </Table>
        </div>
      )}
    </SectionCard>
  )
}

// ------------------------------------------------------------ JURNAL
function LapJurnal({ unit, unitLabel, dari, sampai, grup }) {
  const [rows, setRows] = useState(null)
  useEffect(() => {
    let q = supabase.from('keu_jurnal').select('*, keu_jurnal_baris(*)').gte('tgl', dari).lte('tgl', sampai)
    const p = unitParams(unit)
    if (!p.p_semua) q = p.p_school === null ? q.is('school_id', null) : q.eq('school_id', p.p_school)
    if (grup) q = q.eq('grup', grup)
    q.order('tgl').order('waktu').limit(1000).then(({ data }) => setRows(data || []))
  }, [unit, dari, sampai, grup])
  if (rows === null) return <FullPageSpinner />
  const sub = `${unitLabel} · ${formatDate(dari)} – ${formatDate(sampai)}`
  const csv = () => unduhCSV(`Jurnal ${dari} ${sampai}`, ['Tanggal', 'No', 'Kode', 'Uraian', 'Akun', 'Nama akun', 'Debit', 'Kredit'],
    rows.flatMap((j) => (j.keu_jurnal_baris || []).sort((a, b) => a.urutan - b.urutan).map((b) => [j.tgl, j.no, j.kode, j.uraian, b.akun, namaAkun(b.akun), b.debit, b.kredit])))
  return (
    <SectionCard title="Daftar Jurnal" description={`${sub}${rows.length >= 1000 ? ' · ditampilkan 1.000 jurnal pertama, persempit periode' : ''}`} actions={<Alat id="cetak-jurnal" judul="Daftar Jurnal" sub={sub} csv={csv} />}>
      {rows.length === 0 ? <EmptyState icon={FileBarChart} title="Tidak ada jurnal" /> : (
        <div id="cetak-jurnal">
          <Table columns={['Tanggal / No.', 'Uraian', 'Akun', 'Debit', 'Kredit']}>
            {rows.map((j) => (j.keu_jurnal_baris || []).sort((a, b) => a.urutan - b.urutan).map((b, i) => (
              <Tr key={b.id}>
                <Td className="text-xs">{i === 0 ? <>{formatDate(j.tgl)}<span className="block">{j.no}</span></> : ''}</Td>
                <Td className="text-[13px]">{i === 0 ? <>{j.uraian}{j.ref_tabel ? <span className="block text-[10px] text-[var(--color-ink-soft)]">Otomatis: {REF_JURNAL[j.ref_tabel] || j.ref_tabel}</span> : null}</> : ''}</Td>
                <Td className={`text-[13px] ${b.kredit ? 'pl-6' : ''}`}>{b.akun} {namaAkun(b.akun)}</Td>
                <Td className="num">{b.debit ? rp(b.debit) : ''}</Td><Td className="num">{b.kredit ? rp(b.kredit) : ''}</Td>
              </Tr>
            )))}
          </Table>
        </div>
      )}
    </SectionCard>
  )
}

// ------------------------------------------------------------ RKAS & LRA
function LapAnggaran({ mode, unit, unitLabel }) {
  const schoolId = unitToSchoolId(unit)
  const [sumber, setSumber] = useState(unit === 'YYS' ? 'PEND' : 'BOS')
  const opts = useMemo(() => opsiPeriode(sumber), [sumber])
  const [periode, setPeriode] = useState(opts[1])
  useEffect(() => { setPeriode(opsiPeriode(sumber)[1]) }, [sumber])
  const [d, setD] = useState(null)

  useEffect(() => {
    let alive = true; setD(null)
    ;(async () => {
      let q = supabase.from('keu_anggaran').select('*').eq('sumber', sumber).eq('periode', periode).not('status', 'in', '(diganti,dibatalkan)')
      q = schoolId === null ? q.is('school_id', null) : q.eq('school_id', schoolId)
      const { data: a } = await q.order('versi', { ascending: false }).limit(1).maybeSingle()
      if (!a) { if (alive) setD({ a: null }); return }
      const [z0, z1] = rentang(periode); const z = minTgl(z1, hariIniISO())
      const reqs = [
        supabase.from('keu_anggaran_belanja').select('*').eq('anggaran_id', a.id).order('komp').order('urutan'),
        supabase.from('keu_anggaran_pendapatan').select('*').eq('anggaran_id', a.id).order('urutan'),
      ]
      if (mode === 'lra') {
        reqs.push(supabase.rpc('keu_lap_realisasi', { p_anggaran: a.id }))
        reqs.push(supabase.rpc('keu_lap_saldo', { p_school: schoolId, p_semua: false, p_grup: grupDana(sumber), p_dari: z0, p_sampai: z }))
        const qa = supabase.from('keu_ajuan').select('no, tgl_bayar, uraian, penerima, nominal, realisasi, akun, metode, sumber_modul, item_id').eq('status', 'selesai').eq('sumber', sumber).eq('periode', periode)
        reqs.push((schoolId === null ? qa.is('school_id', null) : qa.eq('school_id', schoolId)).order('tgl_bayar'))
      }
      const res = await Promise.all(reqs)
      if (!alive) return
      setD({ a, items: res[0].data || [], pend: res[1].data || [], real: res[2]?.data || [], saldo: res[3]?.data || [], ajuan: (res[4]?.data || []), z0, z })
    })()
    return () => { alive = false }
  }, [mode, schoolId, sumber, periode])

  const sumberOpts = unit === 'YYS' ? ['PEND', 'TRK'] : ['BOS', 'BOSK', 'BOSA', 'PEND', 'TRK']
  const bos = grupDana(sumber) === 'BOS'
  const id = `cetak-${mode}`
  const judul = mode === 'rkas' ? (bos ? 'Rencana Kegiatan dan Anggaran Sekolah (RKAS)' : 'Rencana Anggaran Pendapatan dan Belanja (RAPB)') : 'Laporan Realisasi Anggaran'
  const sub = `${unitLabel} · ${SUMBER[sumber].nama} · ${namaPeriode(periode)}`

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end gap-2">
        <Select label="Sumber dana" containerClassName="w-48" value={sumber} onChange={(e) => setSumber(e.target.value)}>{sumberOpts.map((s) => <option key={s} value={s}>{SUMBER[s].nama}</option>)}</Select>
        <Select label={siklusDana(sumber) === 'TA' ? 'Tahun anggaran' : 'Tahun ajaran'} containerClassName="w-44" value={periode} onChange={(e) => setPeriode(e.target.value)}>{opts.map((p) => <option key={p} value={p}>{p}</option>)}</Select>
        {d?.a && <Alat id={id} judul={judul} sub={sub} />}
      </div>
      {d === null ? <FullPageSpinner /> : !d.a ? <EmptyState icon={FileBarChart} title="Belum ada anggaran" description="Belum ada RKAS untuk pilihan ini." /> : (
        <div id={id} className="flex flex-col gap-5">
          {d.a.status !== 'disahkan' && <Pesan info={`Status anggaran: ${d.a.status} (versi ${d.a.versi}) — belum disahkan.`} />}
          {mode === 'rkas' ? <IsiRkas d={d} sumber={sumber} bos={bos} /> : <IsiLra d={d} sumber={sumber} bos={bos} unitLabel={unitLabel} periode={periode} />}
          <Ttd kiri={bos ? 'Bendahara BOS' : 'Bendahara'} kanan={bos ? 'Kepala Sekolah' : 'Kepala Sekolah'} />
          <div className="ttd mt-6 hidden justify-center print:flex"><div><p>Mengesahkan, Ketua Yayasan</p><br /><br /><br /><p>(______________________)</p></div></div>
        </div>
      )}
    </div>
  )
}

function IsiRkas({ d, sumber, bos }) {
  const grupList = grupAnggaran(sumber)
  const kas = rencanaKasBulanan(d.items, siklusDana(sumber))
  const snp = bos ? rekapSnp(d.items) : []
  const totB = d.items.reduce((t, i) => t + jmlItem(i), 0)
  const totP = d.pend.reduce((t, i) => t + jmlItem(i), 0)
  return (
    <>
      {!bos && d.pend.length > 0 && (
        <SectionCard title="A. Rencana Pendapatan">
          <Table columns={['Akun', 'Uraian', 'Volume', 'Harga', 'Jumlah']}>
            {d.pend.map((i) => <Tr key={i.id}><Td className="text-xs">{i.akun} {namaAkun(i.akun)}</Td><Td>{i.uraian}</Td><Td>{Number(i.vol)} {i.satuan || ''}</Td><Td className="num">{rp(i.harga)}</Td><Td className="num">{rp(jmlItem(i))}</Td></Tr>)}
            <Tr><Td colSpan={4} className="font-semibold">Jumlah pendapatan</Td><Td className="num font-semibold">{rp(totP)}</Td></Tr>
          </Table>
        </SectionCard>
      )}
      <SectionCard title={bos ? 'Rincian Belanja per Komponen BOS' : 'B. Rencana Belanja per Program'}>
        <Table columns={[bos ? 'Komp.' : 'Prog.', bos ? 'Kode ARKAS' : null, 'Uraian', bos ? 'SNP' : null, 'Akun', 'Volume', 'Harga', 'Jumlah'].filter((c) => c !== null)}>
          {grupList.map((k) => {
            const its = d.items.filter((i) => i.komp === k.id); if (!its.length) return null
            return [
              <Tr key={k.id}><Td className="font-semibold">{k.id}</Td><Td className="font-semibold" colSpan={bos ? 6 : 4}>{k.nama}</Td><Td className="num font-semibold">{rp(its.reduce((t, i) => t + jmlItem(i), 0))}</Td></Tr>,
              ...its.map((i) => <Tr key={i.id}><Td />{bos && <Td className="text-xs font-mono">{i.kode_keg || '—'}</Td>}<Td className="text-[13px]">{i.uraian}{bos && i.kegiatan && i.kegiatan.toLowerCase() !== String(i.uraian || '').toLowerCase() ? <span className="block text-[10px] text-[var(--color-ink-soft)]">{i.kegiatan}</span> : null}</Td>{bos && <Td className="text-xs">{i.snp || '—'}</Td>}<Td className="text-xs">{i.akun}{bos ? <span className="block text-[10px] text-[var(--color-ink-soft)]">{kategoriRekening(i.akun)}</span> : null}</Td><Td className="text-[13px]">{Number(i.vol)} {i.satuan || ''}</Td><Td className="num text-[13px]">{rp(i.harga)}</Td><Td className="num text-[13px]">{rp(jmlItem(i))}</Td></Tr>),
            ]
          })}
          <Tr><Td colSpan={bos ? 7 : 5} className="font-semibold">Jumlah belanja</Td><Td className="num font-semibold">{rp(totB)}</Td></Tr>
        </Table>
      </SectionCard>
      {bos && (
        <SectionCard title="Rekapitulasi per Standar Nasional Pendidikan (SNP)">
          <Table columns={['SNP', 'Jumlah', 'Porsi']}>
            {snp.map((s) => <Tr key={s.snp}><Td>{s.snp}</Td><Td className="num">{rp(s.anggaran)}</Td><Td>{totB ? ((s.anggaran / totB) * 100).toFixed(1) : 0}%</Td></Tr>)}
            <Tr><Td className="font-semibold">Jumlah</Td><Td className="num font-semibold">{rp(totB)}</Td><Td /></Tr>
          </Table>
        </SectionCard>
      )}
      <SectionCard title="Rencana Penggunaan Kas Bulanan" description="Dari bulan pelaksanaan tiap rincian (tanpa bulan = dibagi rata).">
        <Table columns={kas.map((k) => BULAN_PENDEK[k.bulan - 1])}>
          <Tr>{kas.map((k) => <Td key={k.bulan} className="num text-[12px]">{rp(k.nilai)}</Td>)}</Tr>
        </Table>
      </SectionCard>
    </>
  )
}

function IsiLra({ d, sumber, bos, unitLabel, periode }) {
  const grupList = grupAnggaran(sumber)
  const realById = Object.fromEntries((d.real || []).map((r) => [r.item_id, Number(r.realisasi)]))
  const R = Object.fromEntries((d.real || []).map((r) => [r.item_id, r]))
  const tot = (d.real || []).reduce((t, r) => ({ ang: t.ang + Number(r.anggaran), r1: t.r1 + Number(r.real_1), r2: t.r2 + Number(r.real_2), real: t.real + Number(r.realisasi), kom: t.kom + Number(r.komitmen) }), { ang: 0, r1: 0, r2: 0, real: 0, kom: 0 })
  const pendReal = (d.saldo || []).filter((r) => r.akun.startsWith('4-')).map((r) => ({ akun: r.akun, nilai: Number(r.kredit) - Number(r.debit) })).filter((x) => x.nilai)
  const totPendReal = pendReal.reduce((t, x) => t + x.nilai, 0)
  const kasAkhir = (d.saldo || []).filter((r) => /^1-1[12]/.test(r.akun)).reduce((t, r) => t + Number(r.awal) + Number(r.debit) - Number(r.kredit), 0)
  const snp = bos ? rekapSnp(d.items, realById) : []
  const t1 = siklusDana(sumber) === 'TA' ? 'Tahap I (Jan–Jun)' : 'Semester 1 (Jul–Des)'
  const t2 = siklusDana(sumber) === 'TA' ? 'Tahap II (Jul–Des)' : 'Semester 2 (Jan–Jun)'
  const itemIds = new Set(d.items.map((i) => i.id))
  const pengadaan = (d.ajuan || []).filter((a) => String(a.akun || '').startsWith('1-2') || a.sumber_modul === 'dka_pengadaan' || (itemIds.has(a.item_id) && /^5-2[56]/.test(a.akun || '')))
  return (
    <>
      <SectionCard title="A. Realisasi Penerimaan" description={`${formatDate(d.z0)} – ${formatDate(d.z)}`}>
        <Table columns={['Akun', 'Realisasi']}>
          {pendReal.map((x) => <Tr key={x.akun}><Td>{x.akun} {namaAkun(x.akun)}</Td><Td className="num">{rp(x.nilai)}</Td></Tr>)}
          <Tr><Td className="font-semibold">Jumlah penerimaan</Td><Td className="num font-semibold">{rp(totPendReal)}</Td></Tr>
        </Table>
      </SectionCard>
      <SectionCard title={`B. Realisasi Belanja per ${bos ? 'Komponen' : 'Program'}`} description="Realisasi dihitung lintas seluruh versi revisi anggaran.">
        <Table columns={['Kode', 'Uraian', 'Anggaran', t1, t2, 'Realisasi', '%', 'Dalam proses', 'Sisa']}>
          {grupList.map((k) => {
            const its = d.items.filter((i) => i.komp === k.id); if (!its.length) return null
            const s = its.reduce((t, i) => { const r = R[i.id] || {}; return { a: t.a + jmlItem(i), r1: t.r1 + Number(r.real_1 || 0), r2: t.r2 + Number(r.real_2 || 0), re: t.re + Number(r.realisasi || 0), ko: t.ko + Number(r.komitmen || 0), si: t.si + Number(r.sisa || 0) } }, { a: 0, r1: 0, r2: 0, re: 0, ko: 0, si: 0 })
            return [
              <Tr key={k.id}><Td className="font-semibold">{k.id}</Td><Td className="font-semibold">{k.nama}</Td><Td className="num font-semibold">{rp(s.a)}</Td><Td className="num font-semibold">{rp(s.r1)}</Td><Td className="num font-semibold">{rp(s.r2)}</Td><Td className="num font-semibold">{rp(s.re)}</Td><Td className="font-semibold">{s.a ? Math.round((s.re / s.a) * 100) : 0}%</Td><Td className="num font-semibold">{rp(s.ko)}</Td><Td className="num font-semibold">{rp(s.si)}</Td></Tr>,
              ...its.map((i) => { const r = R[i.id] || {}; return <Tr key={i.id}><Td className="font-mono text-[11px]">{bos ? (i.kode_keg || '') : ''}</Td><Td className="text-[13px]">{i.uraian}{bos && i.snp ? <span className="block text-[10px] text-[var(--color-ink-soft)]">SNP {i.snp}</span> : null}</Td><Td className="num text-[13px]">{rp(jmlItem(i))}</Td><Td className="num text-[13px]">{rp(r.real_1)}</Td><Td className="num text-[13px]">{rp(r.real_2)}</Td><Td className="num text-[13px]">{rp(r.realisasi)}</Td><Td className="text-[13px]">{jmlItem(i) ? Math.round((Number(r.realisasi || 0) / jmlItem(i)) * 100) : 0}%</Td><Td className="num text-[13px]">{rp(r.komitmen)}</Td><Td className="num text-[13px]">{rp(r.sisa)}</Td></Tr> }),
            ]
          })}
          <Tr><Td colSpan={2} className="font-semibold">Jumlah</Td><Td className="num font-semibold">{rp(tot.ang)}</Td><Td className="num font-semibold">{rp(tot.r1)}</Td><Td className="num font-semibold">{rp(tot.r2)}</Td><Td className="num font-semibold">{rp(tot.real)}</Td><Td className="font-semibold">{tot.ang ? Math.round((tot.real / tot.ang) * 100) : 0}%</Td><Td className="num font-semibold">{rp(tot.kom)}</Td><Td /></Tr>
        </Table>
      </SectionCard>
      {bos && (
        <SectionCard title="C. Realisasi per Standar Nasional Pendidikan">
          <Table columns={['SNP', 'Anggaran', 'Realisasi', '%']}>
            {snp.map((s) => <Tr key={s.snp}><Td>{s.snp}</Td><Td className="num">{rp(s.anggaran)}</Td><Td className="num">{rp(s.realisasi)}</Td><Td>{s.anggaran ? Math.round((s.realisasi / s.anggaran) * 100) : 0}%</Td></Tr>)}
          </Table>
        </SectionCard>
      )}
      <SectionCard title={bos ? 'D. Sisa Dana BOS' : 'C. Posisi Kas'}>
        <Table columns={['Pos', 'Jumlah']}>
          <Tr><Td>Penerimaan periode</Td><Td className="num">{rp(totPendReal)}</Td></Tr>
          <Tr><Td>Realisasi belanja periode</Td><Td className="num">{rp(tot.real)}</Td></Tr>
          <Tr><Td className="font-semibold">Saldo kas {GRUP_KAS[grupDana(sumber)]} per {formatDate(d.z)} (termasuk SiLPA)</Td><Td className="num font-semibold">{rp(kasAkhir)}</Td></Tr>
        </Table>
      </SectionCard>
      {pengadaan.length > 0 && (
        <SectionCard title={bos ? 'E. Daftar Pengadaan Barang/Jasa' : 'D. Daftar Pengadaan'}>
          <Table columns={['No.', 'Tgl bayar', 'Uraian', 'Penyedia', 'Metode', 'Nilai']}>
            {pengadaan.map((a) => <Tr key={a.no}><Td className="text-xs">{a.no}</Td><Td className="text-xs">{a.tgl_bayar ? formatDate(a.tgl_bayar) : ''}</Td><Td>{a.uraian}</Td><Td>{a.penerima}</Td><Td className="text-xs">{a.metode}</Td><Td className="num">{rp(a.realisasi ?? a.nominal)}</Td></Tr>)}
          </Table>
        </SectionCard>
      )}
      {bos && (
        <SectionCard title="SURAT PERNYATAAN TANGGUNG JAWAB MUTLAK (SPTJM)">
          <div className="text-[13px] leading-relaxed text-[var(--color-ink)]">
            <p>Yang bertanda tangan di bawah ini, Kepala {unitLabel}, menyatakan bertanggung jawab secara formal dan material atas kebenaran realisasi penerimaan dan penggunaan dana {SUMBER[sumber].nama} tahun anggaran {periode} sebagai berikut:</p>
            <ol className="my-2 list-decimal pl-5">
              <li>Jumlah penerimaan: <b>{rp(totPendReal)}</b></li>
              <li>Jumlah realisasi penggunaan: <b>{rp(tot.real)}</b></li>
              <li>Saldo dana per {formatDate(d.z)}: <b>{rp(kasAkhir)}</b></li>
            </ol>
            <p>Bukti-bukti atas belanja tersebut disimpan pada satuan pendidikan untuk keperluan audit. Penggunaan dana telah sesuai ketentuan Petunjuk Teknis Pengelolaan Dana BOSP (Permendikdasmen 8/2026). Apabila di kemudian hari terdapat kerugian negara akibat kesalahan penggunaan dana, kami bersedia menyetorkan kerugian tersebut ke kas negara.</p>
          </div>
        </SectionCard>
      )}
    </>
  )
}

// ------------------------------------------------------------ TUTUP KAS
function LapTutup({ unit, unitLabel }) {
  const schoolId = unitToSchoolId(unit)
  const [rows, setRows] = useState(null)
  useEffect(() => {
    let q = supabase.from('keu_tutup').select('*')
    q = schoolId === null ? q.is('school_id', null) : q.eq('school_id', schoolId)
    q.order('ym', { ascending: false }).then(({ data }) => setRows(data || []))
  }, [schoolId])
  if (rows === null) return <FullPageSpinner />
  return (
    <SectionCard title="Register Penutupan Kas" description={unitLabel} actions={<Alat id="cetak-tutup" judul="Register Penutupan Kas" sub={unitLabel} />}>
      {rows.length === 0 ? <EmptyState icon={FileBarChart} title="Belum ada penutupan" /> : (
        <div id="cetak-tutup">
          <Table columns={['Bulan', 'Dana', 'Rekening', 'Saldo buku', 'Kas nyata', 'Selisih', 'Catatan', 'Status']}>
            {rows.flatMap((t) => (t.rinci || []).map((r, i) => (
              <Tr key={`${t.id}-${i}`}>
                <Td>{i === 0 ? t.ym : ''}</Td><Td className="text-xs">{i === 0 ? GRUP_KAS[t.grup] : ''}</Td><Td>{r.nama}</Td>
                <Td className="num">{rp(r.buku)}</Td><Td className="num">{rp(r.nyata)}</Td><Td className={`num ${r.selisih ? 'text-[var(--color-danger)]' : ''}`}>{rp(r.selisih)}</Td>
                <Td className="text-xs">{i === 0 ? (t.ket || '') : ''}</Td><Td className="text-xs">{i === 0 ? (t.dibuka ? `Dibuka kembali: ${t.alasan_buka || ''}` : 'Ditutup') : ''}</Td>
              </Tr>
            )))}
          </Table>
        </div>
      )}
    </SectionCard>
  )
}
