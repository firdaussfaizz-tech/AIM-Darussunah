// Dashboard Keuangan (skema keu_*): posisi kas, piutang, kewajiban, tindak
// lanjut, Pembukaan Buku (Yayasan), dan antrean integrasi lintas modul.
import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Wallet, AlertTriangle, RefreshCw, BookOpen, CheckCircle2 } from 'lucide-react'
import { supabase } from '../../lib/supabaseClient'
import { SectionCard, Button, Badge, Table, Tr, Td, Input, EmptyState, FullPageSpinner, StatCard } from '../../components/ui'
import { formatRupiah, formatDate } from '../../lib/format'
import { KODE_JURNAL, REF_JURNAL, SUMBER_INTEGRASI, GRUP_KAS } from '../../lib/keuanganBukuKas'
import { useUnitFilter, UnitSelect, unitParams, errMsg, hariIniISO, Pesan } from './keuShared'

export default function KeuDashboard({ canSeeAllUnits, mySchools, isYayasan, canDecide }) {
  const { schools } = useUnitFilter(canSeeAllUnits, mySchools)
  const [unit, setUnit] = useState(canSeeAllUnits ? '' : (mySchools[0]?.id || ''))
  const [r, setR] = useState(null)
  const [setelan, setSetelan] = useState(null)
  const [recent, setRecent] = useState([])
  const [gagal, setGagal] = useState([])
  const [error, setError] = useState('')
  const [info, setInfo] = useState('')
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    setError('')
    const p = unitParams(unit)
    let qj = supabase.from('keu_jurnal').select('id, no, kode, tgl, uraian, pihak, grup, ref_tabel, school_id, schools!school_id(jenjang)').order('tgl', { ascending: false }).order('waktu', { ascending: false }).limit(10)
    let qg = supabase.from('keu_integrasi').select('*').eq('status', 'gagal').order('updated_at', { ascending: false }).limit(50)
    if (!p.p_semua) {
      qj = p.p_school === null ? qj.is('school_id', null) : qj.eq('school_id', p.p_school)
      qg = p.p_school === null ? qg.is('school_id', null) : qg.eq('school_id', p.p_school)
    }
    const [{ data: ring, error: e1 }, { data: st }, { data: j }, { data: g }] = await Promise.all([
      supabase.rpc('keu_ringkasan', p), supabase.from('keu_setelan').select('*').eq('id', 1).maybeSingle(), qj, qg,
    ])
    if (e1) setError(errMsg(e1))
    setR(ring || {}); setSetelan(st || null); setRecent(j || []); setGagal(g || [])
  }, [unit])
  useEffect(() => { load() }, [load])

  const rpc = async (fn, args, pesanOk) => {
    setBusy(true); setError(''); setInfo('')
    const { data, error: err } = await supabase.rpc(fn, args)
    setBusy(false)
    if (err) { setError(errMsg(err)); return null }
    if (pesanOk) setInfo(typeof pesanOk === 'function' ? pesanOk(data) : pesanOk)
    load(); return data ?? true
  }

  if (r === null) return <FullPageSpinner />
  const dibuka = !!setelan?.dibuka_at
  const v = (k) => Number(r[k] || 0)
  const tl = [
    ['ajuan_verifikasi', 'Pengajuan menunggu verifikasi', '/keuangan/pengajuan'],
    ['ajuan_belum_peta', '…di antaranya belum terpetakan ke RKAS (dari modul lain)', '/keuangan/pengajuan'],
    ['ajuan_setuju', 'Pengajuan menunggu persetujuan', '/keuangan/pengajuan'],
    ['ajuan_bayar', 'Pengajuan siap dibayar', '/keuangan/pengajuan'],
    ['ajuan_lpj', 'Uang muka menunggu LPJ', '/keuangan/pengajuan'],
    ['rkas_menunggu', 'RKAS menunggu telaah/pengesahan', '/keuangan/rkas'],
    ['rkas_revisi_diminta', 'RKAS diminta direvisi oleh Yayasan', '/keuangan/rkas'],
    ['integrasi_gagal', 'Integrasi gagal (lihat di bawah)', null],
  ].filter(([k]) => v(k) > 0)

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-end gap-2">
        <UnitSelect value={unit} onChange={setUnit} schools={schools} canSeeAllUnits={canSeeAllUnits} />
        <Button variant="outline" onClick={() => rpc('keu_sinkron_sekarang', {}, (d) => `Sinkron selesai — ${d?.tagihan_diakui || 0} tagihan diakui, ${d?.diulang || 0} integrasi diulang.`)} disabled={busy}><RefreshCw className="h-4 w-4" /> Sinkronkan</Button>
      </div>
      <Pesan error={error} info={info} />

      {!dibuka && (
        <p className="rounded-md bg-[var(--color-gold-soft,#fff7e0)] px-3 py-2 text-sm text-[var(--color-ink)]">
          <b>Buku keuangan belum dibuka.</b> Pengajuan & Buku Kas sudah dapat dipakai, tetapi pencatatan otomatis SPP/Uang Pangkal (piutang), aset & penyusutan baru berjalan setelah <b>Pembukaan Buku</b> oleh Pengurus Yayasan (panel di bawah).
        </p>
      )}

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <StatCard label="Kas BOS" value={formatRupiah(v('kas_bos'))} accent="navy" />
        <StatCard label="Kas Dana Pendidikan" value={formatRupiah(v('kas_pend'))} accent="navy" />
        <StatCard label="Kas Terikat Lain" value={formatRupiah(v('kas_trk'))} />
        <StatCard label="Piutang Siswa" value={formatRupiah(v('piutang'))} accent="gold" sub={v('dimuka') ? `Dibayar di muka ${formatRupiah(v('dimuka'))}` : undefined} />
        <StatCard label="Pajak Belum Disetor" value={formatRupiah(v('pajak'))} accent={v('pajak') ? 'danger' : undefined} />
        <StatCard label="Dana Titipan (potongan gaji)" value={formatRupiah(v('titipan'))} />
        <StatCard label="Pendapatan Bulan Ini" value={formatRupiah(v('pendapatan_bulan'))} accent="success" />
        <StatCard label="Beban Bulan Ini" value={formatRupiah(v('beban_bulan'))} accent="danger" />
      </div>

      <SectionCard title="Perlu Tindak Lanjut" description="Ringkasan pekerjaan yang menunggu di modul keuangan.">
        {tl.length === 0 ? <p className="flex items-center gap-2 text-sm text-[var(--color-success)]"><CheckCircle2 className="h-4 w-4" /> Tidak ada yang menunggu.</p> : (
          <ul className="flex flex-col divide-y divide-[var(--color-border)]">
            {tl.map(([k, l, to]) => (
              <li key={k} className="flex items-center justify-between py-2 text-sm">
                <span>{l}</span>
                <span className="flex items-center gap-3"><Badge color={k === 'integrasi_gagal' ? 'danger' : 'gold'}>{v(k)}</Badge>{to && <Link to={to} className="text-[13px] font-medium text-[var(--color-navy)] hover:underline">Buka →</Link>}</span>
              </li>
            ))}
          </ul>
        )}
      </SectionCard>

      {gagal.length > 0 && (
        <SectionCard title="Integrasi Gagal" description="Transaksi di modul asal tetap tersimpan; pencatatan keuangannya tertunda. Perbaiki penyebabnya (mis. buat rekening), lalu proses ulang. Sinkron harian juga mengulang otomatis.">
          <Table columns={['Sumber', 'Pesan', 'Percobaan', 'Terakhir', canDecide ? '' : null].filter((c) => c !== null)}>
            {gagal.map((q) => (
              <Tr key={q.id}>
                <Td className="text-xs">{SUMBER_INTEGRASI[q.sumber] || q.sumber}</Td>
                <Td className="text-[13px]">{q.pesan}</Td>
                <Td>{q.percobaan}</Td>
                <Td className="text-xs">{formatDate(q.updated_at)}</Td>
                {canDecide && <Td className="text-right"><Button size="sm" variant="outline" disabled={busy} onClick={() => rpc('keu_integrasi_ulang', { p_id: q.id }, (d) => `Hasil proses ulang: ${d}`)}>Proses ulang</Button></Td>}
              </Tr>
            ))}
          </Table>
        </SectionCard>
      )}

      <SectionCard title="Transaksi Terbaru" description="Jurnal terakhir — termasuk yang dibuat otomatis dari SPP, Uang Pangkal, Sarpras, dan Penggajian.">
        {recent.length === 0 ? <EmptyState icon={Wallet} title="Belum ada transaksi" /> : (
          <Table columns={['Tanggal', 'No.', 'Uraian', 'Dana', 'Asal']}>
            {recent.map((j) => (
              <Tr key={j.id}>
                <Td>{formatDate(j.tgl)}</Td>
                <Td className="text-xs">{j.no}<span className="block text-[10px] text-[var(--color-ink-soft)]">{KODE_JURNAL[j.kode] || j.kode}</span></Td>
                <Td>{j.uraian}{j.pihak ? ` — ${j.pihak}` : ''}{unit === '' && <span className="block text-[11px] text-[var(--color-ink-soft)]">{j.schools?.jenjang || 'Yayasan'}</span>}</Td>
                <Td className="text-xs">{GRUP_KAS[j.grup] || j.grup}</Td>
                <Td>{j.ref_tabel ? <Badge color="navy">{REF_JURNAL[j.ref_tabel] || 'Otomatis'}</Badge> : <span className="text-xs text-[var(--color-ink-soft)]">Manual</span>}</Td>
              </Tr>
            ))}
          </Table>
        )}
      </SectionCard>

      {(isYayasan || canDecide) && <SetelanPembukaan setelan={setelan} isYayasan={isYayasan} rpc={rpc} busy={busy} schools={schools} onSaved={load} setError={setError} />}
    </div>
  )
}

function SetelanPembukaan({ setelan, isYayasan, rpc, busy, schools, onSaved, setError }) {
  const namaUnit = (id) => { if (id === 'YYS') return 'Yayasan'; const s = (schools || []).find((x) => x.id === id); return s ? `${s.jenjang} ${s.nama}` : `Unit ${id.slice(0, 8)}` }
  const [tgl, setTgl] = useState(() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01` })
  const [pratinjau, setPratinjau] = useState(null)
  const [f, setF] = useState({ ambang: setelan?.ambang_yayasan ?? 5000000, hari: setelan?.hari_lpj ?? 14 })
  const [ym, setYm] = useState(() => { const d = new Date(); d.setMonth(d.getMonth() - 1); return d.toISOString().slice(0, 7) })
  const dibuka = !!setelan?.dibuka_at

  useEffect(() => {
    if (dibuka) return
    let alive = true
    ;(async () => {
      const [{ data: arsip }, { count: nAset }, { count: nSpp }] = await Promise.all([
        supabase.rpc('keu_pratinjau_pindahan', { p_tgl: tgl }),
        supabase.from('aset').select('id', { count: 'exact', head: true }).eq('status', 'aktif').gt('nilai_perolehan', 0),
        supabase.from('spp_tagihan').select('id', { count: 'exact', head: true }).neq('status', 'lunas'),
      ])
      if (!alive) return
      const m = {}
      for (const t of (arsip || [])) m[`${t.school_id || 'YYS'}|${t.grup}`] = Number(t.neto)
      setPratinjau({ saldo: m, nAset: nAset || 0, nSpp: nSpp || 0, adaArsip: Array.isArray(arsip) })
    })()
    return () => { alive = false }
  }, [tgl, dibuka])

  const simpanSetelan = async () => {
    const { error } = await supabase.from('keu_setelan').update({ ambang_yayasan: Number(f.ambang) || 0, hari_lpj: Number(f.hari) || 0 }).eq('id', 1)
    if (error) setError(errMsg(error)); else onSaved()
  }
  const buka = async () => {
    if (!window.confirm(`Buka buku keuangan per ${tgl}? Langkah ini dilakukan SEKALI: saldo pindahan buku kas lama, piutang siswa, dan aset Sarpras per tanggal tersebut akan dibukukan, lalu semua transaksi SPP/Uang Pangkal sejak tanggal itu disinkronkan.`)) return
    await rpc('keu_pembukaan', { p_tgl: tgl }, (d) => `Pembukaan selesai: ${d?.saldo_pindahan || 0} saldo pindahan, ${d?.piutang_unit || 0} unit piutang awal, ${d?.aset || 0} aset, ${d?.sinkron || 0} transaksi disinkronkan.`)
  }
  const ring = setelan?.ringkasan_buka

  return (
    <SectionCard title="Setelan & Pembukaan Buku" description="Parameter persetujuan, pembukaan buku (sekali), dan penyusutan.">
      <div className="flex flex-col gap-5">
        <div className="flex flex-wrap items-end gap-3">
          <Input label="Ambang persetujuan Yayasan (Rp)" type="number" containerClassName="w-60" value={f.ambang} disabled={!isYayasan} onChange={(e) => setF((s) => ({ ...s, ambang: e.target.value }))} />
          <Input label="Batas LPJ uang muka (hari)" type="number" containerClassName="w-48" value={f.hari} disabled={!isYayasan} onChange={(e) => setF((s) => ({ ...s, hari: e.target.value }))} />
          {isYayasan && <Button variant="outline" onClick={simpanSetelan}>Simpan setelan</Button>}
        </div>

        {!dibuka ? (
          <div className="flex flex-col gap-3 rounded-md border border-[var(--color-border)] p-4">
            <p className="flex items-center gap-2 font-medium text-[var(--color-ink)]"><BookOpen className="h-4 w-4" /> Pembukaan Buku Keuangan</p>
            <p className="text-[13px] text-[var(--color-ink-soft)]">Pilih tanggal mulai pembukuan (disarankan awal bulan / awal tahun ajaran). Sistem akan: (1) memindahkan saldo buku kas lama per unit & sumber dana (BOS dipisah dari Dana Pendidikan) — rekening dibuat otomatis bila belum ada; (2) mencatat piutang SPP & Uang Pangkal yang belum lunas serta pembayaran di muka; (3) mencatat aset tetap Sarpras beserta akumulasi penyusutannya; (4) menyinkronkan semua tagihan & pembayaran sejak tanggal mulai. Buku kas lama tetap tersimpan sebagai arsip.</p>
            {pratinjau && (
              <div className="text-[13px]">
                <p className="mb-1 font-medium">Pratinjau saldo pindahan (buku kas lama s.d. sehari sebelum tanggal mulai):</p>
                {Object.keys(pratinjau.saldo).length === 0 ? <p className="text-[var(--color-ink-soft)]">Tidak ada saldo buku kas lama.</p> : (
                  <ul className="list-disc pl-5">{Object.entries(pratinjau.saldo).map(([k, n]) => <li key={k} className={n < 0 ? 'text-[var(--color-danger)]' : ''}>{namaUnit(k.split('|')[0])} · {k.split('|')[1] === 'BOS' ? 'BOS' : 'Dana Pendidikan'}: {formatRupiah(n)}{n < 0 ? ' (minus — tidak dipindahkan)' : ''}</li>)}</ul>
                )}
                <p className="mt-1 text-[var(--color-ink-soft)]">{pratinjau.nAset} aset Sarpras bernilai · {pratinjau.nSpp} tagihan SPP belum lunas.</p>
              </div>
            )}
            {isYayasan ? (
              <div className="flex flex-wrap items-end gap-2">
                <Input label="Tanggal mulai" type="date" containerClassName="w-48" value={tgl} max={hariIniISO()} onChange={(e) => setTgl(e.target.value)} />
                <Button onClick={buka} disabled={busy}>Buka Buku</Button>
              </div>
            ) : <p className="text-[13px] text-[var(--color-ink-soft)]">Pembukaan buku dilakukan oleh Pengurus Yayasan.</p>}
          </div>
        ) : (
          <div className="rounded-md border border-[var(--color-border)] p-4 text-[13px]">
            <p className="font-medium text-[var(--color-ink)]">Buku dibuka per {formatDate(setelan.tanggal_mulai)}</p>
            {ring && <p className="text-[var(--color-ink-soft)]">{ring.saldo_pindahan} saldo pindahan · {ring.piutang_unit} unit piutang awal · {ring.aset} aset · {ring.sinkron} transaksi disinkronkan.</p>}
            {Array.isArray(ring?.catatan) && ring.catatan.length > 0 && (
              <ul className="mt-1 list-disc pl-5">{ring.catatan.map((c, i) => <li key={i} className={c.jenis === 'peringatan' ? 'text-[var(--color-danger)]' : 'text-[var(--color-ink-soft)]'}>{c.pesan}</li>)}</ul>
            )}
          </div>
        )}

        {dibuka && (
          <div className="flex flex-wrap items-end gap-2">
            <Input label="Bukukan penyusutan s.d. bulan" type="month" containerClassName="w-56" value={ym} onChange={(e) => setYm(e.target.value)} />
            <Button variant="outline" disabled={busy} onClick={() => rpc('keu_penyusutan_jalankan', { p_ym: ym }, (n) => `Penyusutan s.d. ${ym} dibukukan untuk ${n} unit (otomatis menyesuaikan bila dijalankan ulang).`)}>Bukukan Penyusutan</Button>
            <span className="flex items-center gap-1 text-xs text-[var(--color-ink-soft)]"><AlertTriangle className="h-3.5 w-3.5" /> Penyusutan bulan lalu juga dibukukan otomatis setiap hari.</span>
          </div>
        )}
      </div>
    </SectionCard>
  )
}
