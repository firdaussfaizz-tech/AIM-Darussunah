// Piutang Siswa — dibentuk OTOMATIS dari tagihan & pembayaran SPP / Uang
// Pangkal (termasuk Midtrans). Halaman ini hanya-baca: penagihan, keringanan,
// dan pembayaran dikelola di menu SPP & Uang Pangkal.
import { useEffect, useMemo, useState } from 'react'
import { Users, Printer, Download } from 'lucide-react'
import { supabase } from '../../lib/supabaseClient'
import { SectionCard, Button, Badge, Table, Tr, Td, Input, EmptyState, FullPageSpinner, StatCard } from '../../components/ui'
import { formatRupiah } from '../../lib/format'
import { KELOMPOK_UMUR, kelompokUmur } from '../../lib/keuanganLaporan'
import { useUnitFilter, UnitSelect, unitParams, hariIniISO, errMsg, Pesan, cetakElemen, unduhCSV } from './keuShared'

export default function KeuPiutang({ canSeeAllUnits, mySchools }) {
  const { schools } = useUnitFilter(canSeeAllUnits, mySchools)
  const [unit, setUnit] = useState(canSeeAllUnits ? '' : (mySchools[0]?.id || ''))
  const [tgl, setTgl] = useState(hariIniISO())
  const [rows, setRows] = useState(null)
  const [dimuka, setDimuka] = useState(0)
  const [cari, setCari] = useState('')
  const [buka, setBuka] = useState(null)
  const [error, setError] = useState('')

  useEffect(() => {
    let alive = true
    setRows(null); setError('')
    ;(async () => {
      const p = unitParams(unit)
      const [{ data, error: e1 }, { data: sal }] = await Promise.all([
        supabase.rpc('keu_lap_piutang', { ...p, p_tgl: tgl }),
        supabase.rpc('keu_lap_saldo', { ...p, p_grup: 'PEND', p_dari: tgl, p_sampai: tgl }),
      ])
      if (!alive) return
      if (e1) setError(errMsg(e1))
      setRows(data || [])
      const d = (sal || []).find((r) => r.akun === '2-1300')
      setDimuka(d ? -(Number(d.awal) + Number(d.debit) - Number(d.kredit)) : 0)
    })()
    return () => { alive = false }
  }, [unit, tgl])

  const perSiswa = useMemo(() => {
    const m = new Map()
    for (const r of (rows || [])) {
      const k = r.siswa_id || 'x'
      if (!m.has(k)) m.set(k, { siswa_id: k, nama: r.nama || '—', school_id: r.school_id, total: 0, umur: [0, 0, 0, 0], rinci: [] })
      const o = m.get(k); const n = Number(r.sisa)
      o.total += n; o.rinci.push(r)
      const g = kelompokUmur(r.umur_hari); if (g >= 0) o.umur[g] += n
    }
    return [...m.values()].filter((o) => o.total !== 0 && (!cari || o.nama.toLowerCase().includes(cari.toLowerCase()))).sort((a, b) => b.total - a.total)
  }, [rows, cari])

  const namaUnit = (id) => { const s = (schools || []).find((x) => x.id === id); return s ? s.jenjang : 'Yayasan' }
  if (rows === null) return <FullPageSpinner />
  const total = perSiswa.reduce((t, o) => t + o.total, 0)
  const umur = [0, 1, 2, 3].map((i) => perSiswa.reduce((t, o) => t + o.umur[i], 0))
  const perJenis = (rows || []).reduce((m, r) => { m[r.jenis] = (m[r.jenis] || 0) + Number(r.sisa); return m }, {})

  const csv = () => unduhCSV(`Piutang siswa per ${tgl}`, ['Siswa', 'Unit', 'Jenis', 'Periode', 'Sisa', 'Umur (hari)'],
    perSiswa.flatMap((o) => o.rinci.map((r) => [o.nama, namaUnit(r.school_id), r.jenis, r.periode, r.sisa, r.umur_hari])))

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-end gap-2">
        <UnitSelect value={unit} onChange={setUnit} schools={schools} canSeeAllUnits={canSeeAllUnits} allowYayasan={false} />
        <Input label="Per tanggal" type="date" containerClassName="w-44" value={tgl} max={hariIniISO()} onChange={(e) => setTgl(e.target.value)} />
        <Input label="Cari siswa" containerClassName="w-56" value={cari} onChange={(e) => setCari(e.target.value)} />
        <Button variant="outline" onClick={() => cetakElemen('cetak-piutang', 'Daftar Umur Piutang Siswa', `per ${tgl}`)}><Printer className="h-4 w-4" /> Cetak</Button>
        <Button variant="outline" onClick={csv}><Download className="h-4 w-4" /> CSV</Button>
      </div>
      <Pesan error={error} info="Piutang terbentuk otomatis: tagihan SPP diakui setiap awal bulan tagihan, Uang Pangkal saat ditagihkan; keringanan dicatat sebagai beban keringanan; pembayaran (termasuk Midtrans) langsung mengurangi piutang. Kelola tagihan & pembayaran di menu SPP / Uang Pangkal." />

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <StatCard label="Total Piutang" value={formatRupiah(total)} accent="gold" />
        <StatCard label="Siswa Berpiutang" value={perSiswa.length} />
        <StatCard label="Lewat 90 Hari" value={formatRupiah(umur[3])} accent={umur[3] ? 'danger' : undefined} />
        <StatCard label="Dibayar di Muka" value={formatRupiah(dimuka)} sub="SPP bulan mendatang yang sudah dibayar" />
      </div>

      <div id="cetak-piutang" className="flex flex-col gap-5">
        <SectionCard title="Ringkasan Umur Piutang" description="Umur dihitung dari awal bulan tagihan SPP / tanggal tagihan Uang Pangkal.">
          <Table columns={['Kelompok', 'Nilai', 'Porsi']}>
            {KELOMPOK_UMUR.map(([l], i) => <Tr key={l}><Td>{l}</Td><Td className="num">{formatRupiah(umur[i])}</Td><Td>{total ? Math.round((umur[i] / total) * 100) : 0}%</Td></Tr>)}
            {Object.entries(perJenis).map(([j, n]) => <Tr key={j}><Td className="text-[var(--color-ink-soft)]">Jenis: {j}</Td><Td className="num">{formatRupiah(n)}</Td><Td /></Tr>)}
            <Tr><Td className="font-semibold">Jumlah</Td><Td className="num font-semibold">{formatRupiah(total)}</Td><Td /></Tr>
          </Table>
        </SectionCard>

        <SectionCard title="Piutang per Siswa" description="Klik baris untuk melihat rincian tagihan.">
          {perSiswa.length === 0 ? <EmptyState icon={Users} title="Tidak ada piutang" description="Semua tagihan yang sudah jatuh bulan telah lunas." /> : (
            <Table columns={['Siswa', unit === '' ? 'Unit' : null, ...KELOMPOK_UMUR.map(([l]) => l), 'Total'].filter((c) => c !== null)}>
              {perSiswa.map((o) => (
                <FragmentRows key={o.siswa_id} o={o} open={buka === o.siswa_id} onToggle={() => setBuka(buka === o.siswa_id ? null : o.siswa_id)} showUnit={unit === ''} namaUnit={namaUnit} />
              ))}
              <Tr>
                <Td className="font-semibold">Jumlah</Td>{unit === '' && <Td />}
                {umur.map((n, i) => <Td key={i} className="num font-semibold">{formatRupiah(n)}</Td>)}
                <Td className="num font-semibold">{formatRupiah(total)}</Td>
              </Tr>
            </Table>
          )}
        </SectionCard>
      </div>
    </div>
  )
}

function FragmentRows({ o, open, onToggle, showUnit, namaUnit }) {
  return (
    <>
      <Tr onClick={onToggle}>
        <Td className="font-medium">{o.nama}</Td>
        {showUnit && <Td className="text-xs">{namaUnit(o.school_id)}</Td>}
        {o.umur.map((n, i) => <Td key={i} className={`num ${i === 3 && n ? 'text-[var(--color-danger)]' : ''}`}>{n ? formatRupiah(n) : '—'}</Td>)}
        <Td className="num font-medium">{formatRupiah(o.total)}</Td>
      </Tr>
      {open && o.rinci.map((r) => (
        <Tr key={r.tagihan_id || `${o.siswa_id}-${r.periode}`}>
          <Td className="pl-6 text-[13px] text-[var(--color-ink-soft)]" colSpan={showUnit ? 2 : 1}>↳ {r.jenis} {r.periode}</Td>
          <Td colSpan={4} className="text-[13px] text-[var(--color-ink-soft)]">{r.umur_hari} hari <Badge color={r.umur_hari > 90 ? 'danger' : r.umur_hari > 30 ? 'gold' : 'neutral'}>{KELOMPOK_UMUR[Math.max(0, kelompokUmur(r.umur_hari))][0]}</Badge></Td>
          <Td className="num text-[13px]">{formatRupiah(r.sisa)}</Td>
        </Tr>
      ))}
    </>
  )
}
