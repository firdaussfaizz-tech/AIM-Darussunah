import { Fragment } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import { Button } from './ui'
import { RichTextEditor, RichTextView, htmlKosong } from './RichTextEditor'

// ============================================================================
// Editor/penampil bagian kurikulum berbentuk TABEL (+ isi teks Word-like).
// Disimpan sebagai JSON di kolom `konten` (tanpa migrasi).
//
//  A. STRUKTUR (tipe:'struktur') — tabel PER FASE/SEGMEN, gaya Permendikdasmen 13/2025.
//     Tiap jenjang dipecah per FASE; FASE yang kelasnya BEDA minggu efektif
//     dipecah lagi per kelas (SEGMEN): SD → A (I–II), B (III–IV), C→V & C→VI;
//     SMP → D→VII–VIII & D→IX; SMA → E (X), F→XI & F→XII. Tiap segmen = satu
//     tabel; baris mapel dikelompokkan Wajib / Islam Plus / Pilihan / Muatan Lokal.
//     Alokasi diisi MANUAL PER TAHUN (Intrakurikuler + Kokurikuler/Projek P5),
//     persis kolom Lampiran II. Total JP/tahun otomatis. JP per MINGGU otomatis
//     = alokasi/tahun ÷ minggu efektif (per segmen; 36 umum, 32 kelas akhir).
//     { v:4, jenjang:[...], tabel:{ '<jenjang>':{ '<segKey>':{ minggu, mapel:[{nama,kelompok,intra,koku}] } } }, teks:'<html>' }
//     (segKey: A/B/C1/C2/D1/D2/E/F1/F2; intra/koku = JP per TAHUN)
//
//  B. BEBAN BELAJAR (tipe:'beban') — tabel beban belajar + isi teks.
//     { v:1, rows:[{label,menit,jpMinggu,mingguEfektif,jamTahun,jam60}], teks:'<html>' }
//
// Angka alokasi mapel = Jam Pelajaran (JP) per MINGGU; per tahun dihitung otomatis.
// ============================================================================

export const JENJANG_KELAS = {
  'SD': ['I', 'II', 'III', 'IV', 'V', 'VI'],
  'SMP': ['VII', 'VIII', 'IX'],
  'SMA': ['X', 'XI', 'XII'],
  'Boarding SMP': ['VII', 'VIII', 'IX'],
  'Boarding SMA': ['X', 'XI', 'XII'],
}
export const JENJANG_ORDER = ['SD', 'SMP', 'SMA', 'Boarding SMP', 'Boarding SMA']

// Fase & SEGMEN kelas per jenjang (Kurikulum Merdeka / Permendikdasmen 13/2025).
// Fase yang kelasnya BEDA jumlah minggu dipecah per kelas (C→V/VI, D→VII-VIII/IX,
// F→XI/XII) agar alokasi & JP/minggu tiap kelas tepat. Minggu efektif default
// mengikuti Lampiran: 36 (umum), 32 (kelas akhir VI/IX/XII).
export const JENJANG_SEGMEN = {
  'SD': [
    { key: 'A', fase: 'A', kelas: 'I–II', minggu: 36 },
    { key: 'B', fase: 'B', kelas: 'III–IV', minggu: 36 },
    { key: 'C1', fase: 'C', kelas: 'V', minggu: 36 },
    { key: 'C2', fase: 'C', kelas: 'VI', minggu: 32 },
  ],
  'SMP': [
    { key: 'D1', fase: 'D', kelas: 'VII–VIII', minggu: 36 },
    { key: 'D2', fase: 'D', kelas: 'IX', minggu: 32 },
  ],
  'SMA': [
    { key: 'E', fase: 'E', kelas: 'X', minggu: 36 },
    { key: 'F1', fase: 'F', kelas: 'XI', minggu: 36 },
    { key: 'F2', fase: 'F', kelas: 'XII', minggu: 32 },
  ],
  'Boarding SMP': [
    { key: 'D1', fase: 'D', kelas: 'VII–VIII', minggu: 36 },
    { key: 'D2', fase: 'D', kelas: 'IX', minggu: 32 },
  ],
  'Boarding SMA': [
    { key: 'E', fase: 'E', kelas: 'X', minggu: 36 },
    { key: 'F1', fase: 'F', kelas: 'XI', minggu: 36 },
    { key: 'F2', fase: 'F', kelas: 'XII', minggu: 32 },
  ],
}
const segmenList = (j) => JENJANG_SEGMEN[j] || []

// Kelompok mata pelajaran mengacu Permendikdasmen 13/2025 (+ kekhasan Islam Plus).
export const STRUKTUR_KELOMPOK = [
  { key: 'wajib', label: 'Mata Pelajaran Wajib' },
  { key: 'islam_plus', label: 'Mata Pelajaran Islam Plus' },
  { key: 'pilihan', label: 'Mata Pelajaran Pilihan' },
  { key: 'mulok', label: 'Muatan Lokal' },
]
const KELOMPOK_ORDER = STRUKTUR_KELOMPOK.map((k) => k.key)
const KELOMPOK_LABEL = Object.fromEntries(STRUKTUR_KELOMPOK.map((k) => [k.key, k.label]))
const KELOMPOK_SET = new Set(KELOMPOK_ORDER)

// Catatan asumsi alokasi (JP per tahun) sesuai Lampiran II Permendikdasmen 13/2025.
const STRUKTUR_CATATAN = {
  'SD': 'Alokasi JP per tahun (1 JP = 35 menit; kelas I–V = 36 minggu, kelas VI = 32 minggu). Kolom: Intrakurikuler + Kokurikuler (Projek P5).',
  'SMP': 'Alokasi JP per tahun (1 JP = 40 menit; kelas VII–VIII = 36 minggu, kelas IX = 32 minggu). Kolom: Intrakurikuler + Kokurikuler (Projek P5).',
  'SMA': 'Alokasi JP per tahun (1 JP = 45 menit). Kolom: Intrakurikuler + Kokurikuler (Projek P5).',
  'Boarding SMP': 'Alokasi JP per tahun (1 JP = 40 menit). Kolom: Intrakurikuler + Kokurikuler (Projek P5).',
  'Boarding SMA': 'Alokasi JP per tahun (1 JP = 45 menit). Kolom: Intrakurikuler + Kokurikuler (Projek P5).',
}

const DEFAULT_MINGGU = 36 // minggu efektif per tahun (default; kelas VI/IX/XII umumnya 32)
const emptySeg = (seg) => ({ minggu: seg.minggu, mapel: [] })
const emptySegTabel = (j) => Object.fromEntries(segmenList(j).map((s) => [s.key, emptySeg(s)]))
const emptyTabel = () => Object.fromEntries(JENJANG_ORDER.map((j) => [j, emptySegTabel(j)]))
const DEFAULT_STRUKTUR = { v: 4, jenjang: [...JENJANG_ORDER], tabel: emptyTabel(), teks: '' }

const numJP = (v) => { const n = Number(v); return Number.isFinite(n) && n > 0 ? Math.round(n) : 0 }
const showJP = (n) => (n ? Number(n).toLocaleString('id-ID') : '')
const mingguOf = (t) => (numJP(t?.minggu) || DEFAULT_MINGGU) // minggu efektif, fallback 36
// JP per minggu (otomatis) = alokasi per tahun ÷ minggu efektif, dibulatkan 2 desimal.
const showMgg = (tahun, minggu) => {
  const th = numJP(tahun); if (!th) return ''
  const mgg = numJP(minggu) || DEFAULT_MINGGU
  return (Math.round((th / mgg) * 100) / 100).toLocaleString('id-ID')
}
// Normalisasi satu jenjang → {segKey: {minggu, mapel}}, seluruh segmen terjamin ada.
// Mendukung migrasi dari model fase lama (kunci = huruf fase) → segmen PERTAMA
// tiap fase; segmen berikutnya (mis. C2/kelas VI) mulai kosong dgn minggu default.
const normSegTabel = (raw, j) => {
  const out = {}
  const faseDipakai = new Set()
  for (const seg of segmenList(j)) {
    let t = raw?.[seg.key]
    if (!t && !faseDipakai.has(seg.fase)) t = raw?.[seg.fase] // migrasi kunci fase lama
    faseDipakai.add(seg.fase)
    out[seg.key] = {
      minggu: (t && t.minggu != null) ? mingguOf(t) : seg.minggu,
      mapel: Array.isArray(t?.mapel) ? t.mapel.map(normMapel) : [],
    }
  }
  return out
}

// Tebak kelompok dari nama mapel (dipakai saat migrasi dari model lama).
function guessKelompok(nama) {
  const s = (nama || '').toLowerCase()
  if (/(muatan lokal|mulok|bahasa sunda|bahasa daerah|bahasa jawa)/.test(s)) return 'mulok'
  if (/(tahfiz|tahfidz|qur'?an|quran|hadis|hadits|aqidah|akidah|akhlak|fikih|fiqh|fiqih|bahasa arab|ke-?islam|kemuhammadiyah|ismuba|al-?islam|tarikh|dirosah|diniyah|aswaja|ibadah|tauhid|pai plus|\bbta\b)/.test(s)) return 'islam_plus'
  if (/(koding|kecerdasan artif|informatika pilihan|mata pelajaran pilihan|\bpilihan\b)/.test(s)) return 'pilihan'
  return 'wajib'
}

const normMapel = (m) => ({
  nama: (m?.nama || '').toString(),
  kelompok: KELOMPOK_SET.has(m?.kelompok) ? m.kelompok : guessKelompok(m?.nama),
  intra: numJP(m?.intra),
  koku: numJP(m?.koku),
})

// ---------------------------------------------------------------- STRUKTUR ---
export function parseStruktur(konten) {
  if (!konten) return null
  let o
  try { o = JSON.parse(konten) } catch { return null }
  if (!o || typeof o !== 'object') return null

  const pickJenjang = (arr, fallback) => (Array.isArray(arr) && arr.length ? JENJANG_ORDER.filter((j) => arr.includes(j)) : fallback)

  // v4 (per segmen kelas; termasuk migrasi dari v4-lama berkunci fase A/B/C/…)
  if (o.v === 4 && o.tabel && typeof o.tabel === 'object') {
    const jenjang = pickJenjang(o.jenjang, [...JENJANG_ORDER])
    const tabel = {}
    for (const j of JENJANG_ORDER) tabel[j] = normSegTabel(o.tabel[j], j)
    return { v: 4, jenjang, tabel, teks: o.teks || '' }
  }

  // v3 (per jenjang: {minggu, mapel}) / v2 (per jenjang: {mapel:[{nama,jp}]}) →
  // migrasi: mapel jenjang dipindah ke SEGMEN PERTAMA jenjang tsb. Angka v2 direset
  // (model baru memisahkan Intra/Koku); v3 (sudah intra/koku) dibawa apa adanya.
  if (o.tabel && typeof o.tabel === 'object') {
    const jenjang = pickJenjang(o.jenjang, [...JENJANG_ORDER])
    const tabel = {}
    for (const j of JENJANG_ORDER) {
      const jt = o.tabel[j]
      tabel[j] = emptySegTabel(j)
      const k0 = segmenList(j)[0]?.key
      if (k0) {
        const mapel = Array.isArray(jt?.mapel) ? jt.mapel.filter((m) => (m?.nama || '').trim()).map(normMapel) : []
        tabel[j][k0] = { minggu: (jt && jt.minggu != null) ? mingguOf(jt) : segmenList(j)[0].minggu, mapel }
      }
    }
    return { v: 4, jenjang, tabel, teks: o.teks || '' }
  }

  // v1 (mapel datar) → segmen pertama SD/SMP/SMA
  if (Array.isArray(o.mapel)) {
    const jenjang = pickJenjang(o.jenjang, ['SD', 'SMP', 'SMA'])
    const tabel = {}
    for (const j of JENJANG_ORDER) {
      tabel[j] = emptySegTabel(j)
      const k0 = segmenList(j)[0]?.key
      if (k0 && jenjang.includes(j)) {
        tabel[j][k0] = { minggu: segmenList(j)[0].minggu, mapel: o.mapel.filter((m) => (m?.nama || '').trim()).map((m) => ({ nama: m.nama, kelompok: guessKelompok(m.nama), intra: 0, koku: 0 })) }
      }
    }
    return { v: 4, jenjang, tabel, teks: o.catatan || '' }
  }
  return null
}

const eachSegMapel = function* (data) {
  for (const j of JENJANG_ORDER) for (const s of segmenList(j)) for (const m of (data.tabel?.[j]?.[s.key]?.mapel || [])) yield { j, seg: s, m }
}

export function strukturKosong(data) {
  if (!data) return true
  let ada = false
  for (const { m } of eachSegMapel(data)) { if ((m.nama || '').trim() || numJP(m.intra) || numJP(m.koku)) { ada = true; break } }
  return !ada && htmlKosong(data.teks)
}

export function ringkasStruktur(konten) {
  const d = parseStruktur(konten)
  if (!d) return null
  let n = 0
  for (const _ of eachSegMapel(d)) n++ // eslint-disable-line no-unused-vars
  return `Tabel struktur · jenjang: ${d.jenjang.join(', ') || '—'} · ${n} baris mapel`
}

// Daftar mata pelajaran untuk INTEGRASI ke modul Mata Pelajaran: SATU baris per
// (fase, nama), dengan `alokasi` = rincian PER KELAS/segmen (kelas, minggu,
// intra, koku). Fase yang terpecah (C/D/F) menghasilkan >1 entri alokasi.
export function strukturMapelRows(konten) {
  const d = parseStruktur(konten)
  if (!d) return []
  const out = []
  for (const j of JENJANG_ORDER) {
    const byNama = new Map(); const order = []
    for (const seg of segmenList(j)) {
      const t = d.tabel[j]?.[seg.key]
      const mgg = mingguOf(t)
      for (const m of (t?.mapel || [])) {
        const nama = (m.nama || '').trim()
        if (!nama) continue
        const key = `${seg.fase}::${nama.toLowerCase()}`
        if (!byNama.has(key)) { byNama.set(key, { nama, fase: seg.fase, kelompok: KELOMPOK_SET.has(m.kelompok) ? m.kelompok : 'wajib', alokasi: [] }); order.push(key) }
        byNama.get(key).alokasi.push({ kelas: seg.kelas, minggu: mgg, intra: numJP(m.intra), koku: numJP(m.koku) })
      }
    }
    for (const k of order) out.push(byNama.get(k))
  }
  return out
}

// Susun mapel jadi kelompok (urut KELOMPOK_ORDER) + subtotal & total.
// Tiap item menyimpan indeks aslinya (i) agar editor mengubah baris yang tepat.
function groupStruktur(mapel, { includeEmpty = false } = {}) {
  const indexed = (mapel || []).map((m, i) => ({ m, i }))
  const groups = KELOMPOK_ORDER
    .map((key) => ({ key, label: KELOMPOK_LABEL[key], items: indexed.filter(({ m }) => (KELOMPOK_SET.has(m.kelompok) ? m.kelompok : 'wajib') === key) }))
    .filter((g) => includeEmpty || g.items.length > 0)
  const sub = (items) => items.reduce((a, { m }) => ({ intra: a.intra + numJP(m.intra), koku: a.koku + numJP(m.koku) }), { intra: 0, koku: 0 })
  const total = (mapel || []).reduce((a, m) => ({ intra: a.intra + numJP(m.intra), koku: a.koku + numJP(m.koku) }), { intra: 0, koku: 0 })
  return { groups, sub, total }
}

const Th = ({ children, className = '' }) => <th className={`border border-[var(--color-border)] px-2 py-1.5 ${className}`}>{children}</th>
const Cell = 'border border-[var(--color-border)] px-2 py-1.5'

function SegTabelView({ seg, entry }) {
  const mgg = mingguOf(entry)
  const mapel = entry.mapel || []
  const { groups, sub, total } = groupStruktur(mapel)
  return (
    <div>
      <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
        <p className="text-[13px] font-semibold text-[var(--color-ink)]">Fase {seg.fase} <span className="font-normal text-[var(--color-ink-soft)]">· kelas {seg.kelas}</span></p>
        <span className="text-[12px] text-[var(--color-ink-soft)]">Minggu efektif: <b>{mgg}</b>/tahun</span>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[560px] table-fixed border-collapse text-[13px]">
          <colgroup>
            <col />
            <col className="w-[88px]" /><col className="w-[88px]" /><col className="w-[76px]" />
            <col className="w-[60px]" /><col className="w-[60px]" />
          </colgroup>
          <thead>
            <tr className="align-bottom text-[var(--color-ink-soft)]">
              <Th className="text-left">Mata Pelajaran</Th>
              <Th className="text-center leading-tight">Intrakurikuler<br />/ tahun</Th>
              <Th className="text-center leading-tight">Kokurikuler<br />/ tahun</Th>
              <Th className="text-center leading-tight">Total JP<br />/ tahun</Th>
              <Th className="text-center leading-tight">Intra<br />/ mgg</Th>
              <Th className="text-center leading-tight">Koku<br />/ mgg</Th>
            </tr>
          </thead>
          <tbody>
            {groups.map((g) => {
              const s = sub(g.items)
              return (
                <Fragment key={g.key}>
                  <tr><td colSpan={6} className="border border-[var(--color-border)] bg-[var(--color-paper)] px-2 py-1 text-[12px] font-semibold uppercase tracking-wide text-[var(--color-ink-soft)]">{g.label}</td></tr>
                  {g.items.map(({ m, i }) => {
                    const it = numJP(m.intra); const kk = numJP(m.koku)
                    return (
                      <tr key={i}>
                        <td className={Cell}>{m.nama || '—'}</td>
                        <td className={`${Cell} text-center`}>{showJP(it)}</td>
                        <td className={`${Cell} text-center`}>{showJP(kk)}</td>
                        <td className={`${Cell} text-center font-medium`}>{showJP(it + kk)}</td>
                        <td className={`${Cell} text-center text-[var(--color-ink-soft)]`}>{showMgg(it, mgg)}</td>
                        <td className={`${Cell} text-center text-[var(--color-ink-soft)]`}>{showMgg(kk, mgg)}</td>
                      </tr>
                    )
                  })}
                  <tr className="font-medium">
                    <td className={`${Cell} text-right text-[12px] text-[var(--color-ink-soft)]`}>Subtotal {g.label}</td>
                    <td className={`${Cell} bg-[var(--color-paper)] text-center`}>{showJP(s.intra)}</td>
                    <td className={`${Cell} bg-[var(--color-paper)] text-center`}>{showJP(s.koku)}</td>
                    <td className={`${Cell} bg-[var(--color-paper)] text-center`}>{showJP(s.intra + s.koku)}</td>
                    <td className={`${Cell} bg-[var(--color-paper)] text-center`}>{showMgg(s.intra, mgg)}</td>
                    <td className={`${Cell} bg-[var(--color-paper)] text-center`}>{showMgg(s.koku, mgg)}</td>
                  </tr>
                </Fragment>
              )
            })}
            <tr className="font-semibold">
              <td className={`${Cell} text-right`}>Total JP Keseluruhan</td>
              <td className={`${Cell} bg-[var(--color-navy-50)] text-center`}>{showJP(total.intra)}</td>
              <td className={`${Cell} bg-[var(--color-navy-50)] text-center`}>{showJP(total.koku)}</td>
              <td className={`${Cell} bg-[var(--color-navy-50)] text-center`}>{showJP(total.intra + total.koku)}</td>
              <td className={`${Cell} bg-[var(--color-navy-50)] text-center`}>{showMgg(total.intra, mgg)}</td>
              <td className={`${Cell} bg-[var(--color-navy-50)] text-center`}>{showMgg(total.koku, mgg)}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  )
}

export function StrukturKurikulumView({ konten }) {
  const data = parseStruktur(konten)
  if (!data) return <p className="whitespace-pre-wrap text-[14px] leading-relaxed text-[var(--color-ink)]">{konten || '—'}</p>
  const aktif = data.jenjang
    .map((j) => ({ j, segs: segmenList(j).filter((s) => (data.tabel[j]?.[s.key]?.mapel || []).length > 0) }))
    .filter((x) => x.segs.length > 0)
  return (
    <div className="flex flex-col gap-5">
      {aktif.length === 0
        ? <p className="text-[13px] text-[var(--color-ink-soft)]">Tabel belum berisi mata pelajaran.</p>
        : aktif.map(({ j, segs }) => (
            <div key={j} className="flex flex-col gap-3">
              <p className="text-[13px] font-semibold text-[var(--color-navy)]">{j}</p>
              {segs.map((s) => <SegTabelView key={s.key} seg={s} entry={data.tabel[j][s.key]} />)}
              {STRUKTUR_CATATAN[j] && <p className="text-[11px] text-[var(--color-ink-soft)]">{STRUKTUR_CATATAN[j]}</p>}
            </div>
          ))}
      {!htmlKosong(data.teks) && (
        <div>
          <p className="mb-1 text-[12px] font-semibold uppercase tracking-wide text-[var(--color-ink-soft)]">Isi Bagian</p>
          <RichTextView html={data.teks} />
        </div>
      )}
    </div>
  )
}

const inpNum = 'w-full rounded-[6px] border border-transparent bg-transparent px-1 py-1 text-center text-[13px] focus:border-[var(--color-navy)] focus:bg-white focus:outline-none'

// Satu tabel editor untuk SATU segmen (fase/kelas): kelompok + subtotal + total.
function SegEditorTable({ jenjang, seg, entry, api }) {
  const mapel = entry.mapel || []
  const mgg = numJP(entry.minggu) || DEFAULT_MINGGU
  const { groups, sub, total } = groupStruktur(mapel, { includeEmpty: true })
  const K = seg.key
  return (
    <div className="rounded-[12px] border border-[var(--color-border)] p-3">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <p className="text-[13px] font-semibold text-[var(--color-ink)]">Fase {seg.fase} <span className="font-normal text-[var(--color-ink-soft)]">· kelas {seg.kelas}</span></p>
        <label className="flex items-center gap-1.5 text-[12px] text-[var(--color-ink-soft)]">
          Minggu efektif/tahun
          <input type="number" min="1" inputMode="numeric" value={entry.minggu ?? ''} onChange={(e) => api.setMinggu(jenjang, K, e.target.value)}
            className="w-16 rounded-[6px] border border-[var(--color-border)] bg-white px-2 py-1 text-center text-[13px] focus:border-[var(--color-navy)] focus:outline-none" />
        </label>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[600px] table-fixed border-collapse text-[13px]">
          <colgroup>
            <col />
            <col className="w-[92px]" /><col className="w-[92px]" /><col className="w-[76px]" />
            <col className="w-[60px]" /><col className="w-[60px]" />
            <col className="w-[40px]" />
          </colgroup>
          <thead>
            <tr className="align-bottom text-[var(--color-ink-soft)]">
              <Th className="text-left">Mata Pelajaran</Th>
              <Th className="text-center leading-tight">Intrakurikuler<br />/ tahun</Th>
              <Th className="text-center leading-tight">Kokurikuler<br />/ tahun</Th>
              <Th className="text-center leading-tight">Total JP<br />/ tahun</Th>
              <Th className="text-center leading-tight">Intra<br />/ mgg</Th>
              <Th className="text-center leading-tight">Koku<br />/ mgg</Th>
              <th className="border border-[var(--color-border)] px-1 py-1.5" />
            </tr>
          </thead>
          <tbody>
            {groups.map((g) => {
              const s = sub(g.items)
              return (
                <Fragment key={g.key}>
                  <tr>
                    <td colSpan={7} className="border border-[var(--color-border)] bg-[var(--color-paper)] px-2 py-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[12px] font-semibold uppercase tracking-wide text-[var(--color-ink-soft)]">{g.label}</span>
                        <button type="button" onClick={() => api.addMapel(jenjang, K, g.key)} className="btn-press inline-flex items-center gap-1 text-[12px] font-medium text-[var(--color-navy)] hover:underline"><Plus className="h-3.5 w-3.5" /> Tambah</button>
                      </div>
                    </td>
                  </tr>
                  {g.items.length === 0 && (
                    <tr><td colSpan={7} className="border border-[var(--color-border)] px-2 py-1.5 text-[12px] text-[var(--color-ink-soft)]">Belum ada mapel pada kelompok ini.</td></tr>
                  )}
                  {g.items.map(({ m, i }) => {
                    const it = numJP(m.intra); const kk = numJP(m.koku)
                    return (
                      <tr key={i}>
                        <td className="border border-[var(--color-border)] p-1">
                          <input value={m.nama} onChange={(e) => api.setNama(jenjang, K, i, e.target.value)} placeholder="Nama mapel…"
                            className="w-full rounded-[8px] border border-transparent bg-transparent px-2 py-1 text-[13px] focus:border-[var(--color-navy)] focus:bg-white focus:outline-none" />
                        </td>
                        <td className="border border-[var(--color-border)] p-0.5 text-center">
                          <input type="number" min="0" inputMode="numeric" value={m.intra || ''} onChange={(e) => api.setJP(jenjang, K, i, 'intra', e.target.value)} className={inpNum} />
                        </td>
                        <td className="border border-[var(--color-border)] p-0.5 text-center">
                          <input type="number" min="0" inputMode="numeric" value={m.koku || ''} onChange={(e) => api.setJP(jenjang, K, i, 'koku', e.target.value)} className={inpNum} />
                        </td>
                        <td className="border border-[var(--color-border)] px-2 text-center font-medium text-[var(--color-ink)]">{showJP(it + kk) || '—'}</td>
                        <td className="border border-[var(--color-border)] px-2 text-center text-[var(--color-ink-soft)]">{showMgg(it, mgg)}</td>
                        <td className="border border-[var(--color-border)] px-2 text-center text-[var(--color-ink-soft)]">{showMgg(kk, mgg)}</td>
                        <td className="border border-[var(--color-border)] px-1 text-center">
                          <button type="button" onClick={() => api.delMapel(jenjang, K, i)} title="Hapus" className="btn-press rounded-full p-1 text-[var(--color-danger)] hover:bg-[var(--color-danger-soft)]"><Trash2 className="h-3.5 w-3.5" /></button>
                        </td>
                      </tr>
                    )
                  })}
                  {g.items.length > 0 && (
                    <tr className="font-medium">
                      <td className="border border-[var(--color-border)] px-2 py-1 text-right text-[12px] text-[var(--color-ink-soft)]">Subtotal {g.label}</td>
                      <td className="border border-[var(--color-border)] bg-[var(--color-paper)] px-2 py-1 text-center">{showJP(s.intra)}</td>
                      <td className="border border-[var(--color-border)] bg-[var(--color-paper)] px-2 py-1 text-center">{showJP(s.koku)}</td>
                      <td className="border border-[var(--color-border)] bg-[var(--color-paper)] px-2 py-1 text-center">{showJP(s.intra + s.koku)}</td>
                      <td className="border border-[var(--color-border)] bg-[var(--color-paper)] px-2 py-1 text-center">{showMgg(s.intra, mgg)}</td>
                      <td className="border border-[var(--color-border)] bg-[var(--color-paper)] px-2 py-1 text-center">{showMgg(s.koku, mgg)}</td>
                      <td className="border border-[var(--color-border)]" />
                    </tr>
                  )}
                </Fragment>
              )
            })}
            <tr className="font-semibold">
              <td className="border border-[var(--color-border)] px-2 py-1.5 text-right">Total JP Keseluruhan</td>
              <td className="border border-[var(--color-border)] bg-[var(--color-navy-50)] px-2 py-1.5 text-center">{showJP(total.intra)}</td>
              <td className="border border-[var(--color-border)] bg-[var(--color-navy-50)] px-2 py-1.5 text-center">{showJP(total.koku)}</td>
              <td className="border border-[var(--color-border)] bg-[var(--color-navy-50)] px-2 py-1.5 text-center">{showJP(total.intra + total.koku)}</td>
              <td className="border border-[var(--color-border)] bg-[var(--color-navy-50)] px-2 py-1.5 text-center">{showMgg(total.intra, mgg)}</td>
              <td className="border border-[var(--color-border)] bg-[var(--color-navy-50)] px-2 py-1.5 text-center">{showMgg(total.koku, mgg)}</td>
              <td className="border border-[var(--color-border)]" />
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  )
}

export function StrukturKurikulumEditor({ value, onChange, editorKey }) {
  const data = value && value.tabel ? value : DEFAULT_STRUKTUR
  const emit = (next) => onChange(next)

  const toggleJenjang = (j) => {
    const next = data.jenjang.includes(j) ? data.jenjang.filter((x) => x !== j) : [...data.jenjang, j]
    emit({ ...data, jenjang: JENJANG_ORDER.filter((x) => next.includes(x)) })
  }
  const mutSeg = (j, k, patch) => {
    const jt = data.tabel[j] || emptySegTabel(j)
    const cur = jt[k] || { minggu: DEFAULT_MINGGU, mapel: [] }
    emit({ ...data, tabel: { ...data.tabel, [j]: { ...jt, [k]: { ...cur, ...patch } } } })
  }
  const mutMapel = (j, k, fn) => mutSeg(j, k, { mapel: fn(data.tabel[j]?.[k]?.mapel || []) })
  const api = {
    setMinggu: (j, k, val) => mutSeg(j, k, { minggu: (val === '' ? '' : Math.max(1, Number(val) || 0)) }),
    setNama: (j, k, i, nama) => mutMapel(j, k, (arr) => arr.map((m, idx) => (idx === i ? { ...m, nama } : m))),
    setJP: (j, k, i, key, val) => mutMapel(j, k, (arr) => arr.map((m, idx) => (idx === i ? { ...m, [key]: (val === '' ? '' : Math.max(0, Number(val) || 0)) } : m))),
    addMapel: (j, k, kelompok) => mutMapel(j, k, (arr) => [...arr, { nama: '', kelompok, intra: '', koku: '' }]),
    delMapel: (j, k, i) => mutMapel(j, k, (arr) => arr.filter((_, idx) => idx !== i)),
  }
  const setTeks = (html) => emit({ ...data, teks: html })

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-[13px] font-medium text-[var(--color-ink)]">Jenjang:</span>
        {JENJANG_ORDER.map((j) => (
          <label key={j} className="flex cursor-pointer items-center gap-1.5 rounded-full border border-[var(--color-border)] bg-white px-3 py-1 text-[13px]">
            <input type="checkbox" checked={data.jenjang.includes(j)} onChange={() => toggleJenjang(j)} />
            {j}
          </label>
        ))}
      </div>

      {data.jenjang.length === 0 && <p className="rounded-[10px] bg-[var(--color-paper)] p-3 text-[13px] text-[var(--color-ink-soft)]">Pilih minimal satu jenjang.</p>}

      {data.jenjang.map((j) => {
        const jt = data.tabel[j] || emptySegTabel(j)
        return (
          <div key={j} className="flex flex-col gap-3 rounded-[12px] border border-[var(--color-border)] bg-[var(--color-paper)]/40 p-3">
            <p className="text-[13px] font-semibold text-[var(--color-navy)]">{j} — struktur per fase/kelas</p>
            {segmenList(j).map((s) => (
              <SegEditorTable key={s.key} jenjang={j} seg={s} entry={jt[s.key] || { minggu: s.minggu, mapel: [] }} api={api} />
            ))}
            {STRUKTUR_CATATAN[j] && <p className="text-[11px] text-[var(--color-ink-soft)]">{STRUKTUR_CATATAN[j]}</p>}
          </div>
        )
      })}

      <div>
        <p className="mb-1.5 text-[13px] font-medium text-[var(--color-ink)]">Isi Bagian (khusus teks)</p>
        <RichTextEditor key={editorKey} value={data.teks} onChange={setTeks} placeholder="Penjelasan naratif struktur kurikulum…" />
      </div>
    </div>
  )
}

// ------------------------------------------------------------ BEBAN BELAJAR ---
const BEBAN_COLS = [
  { key: 'label', label: 'Jenjang, kelas', w: 'min-w-[120px]' },
  { key: 'menit', label: 'Satu jam pelajaran (menit)' },
  { key: 'jpMinggu', label: 'Jumlah jam Per/minggu' },
  { key: 'mingguEfektif', label: 'Minggu Efektif Per/tahun' },
  { key: 'jamTahun', label: 'Jumlah jam pelajaran Per/tahun', w: 'min-w-[150px]', calc: true },
  { key: 'jam60', label: 'Jumlah jam per/Tahun (@60 menit)', calc: true },
]
const DEFAULT_BEBAN = { v: 1, rows: [], teks: '' }
const emptyBebanRow = () => ({ label: '', menit: '', jpMinggu: '', mingguEfektif: '', jamTahun: '', jam60: '' })

// Kolom jamTahun & jam60 dihitung otomatis (seperti formula Excel):
//   jamTahun = jam per minggu × minggu efektif
//   jam60    = jamTahun × menit per JP ÷ 60  (dikonversi ke jam @60 menit)
// Jika input belum lengkap, pakai nilai manual lama (bila ada) sebagai cadangan.
const angkaBeban = (v) => { const n = parseFloat(String(v ?? '').replace(',', '.').trim()); return Number.isFinite(n) ? n : null }
const fmtBeban = (n) => (n == null ? '' : String(Math.round(n * 100) / 100))
export function hitungBeban(r) {
  const menit = angkaBeban(r.menit); const jpm = angkaBeban(r.jpMinggu); const mgg = angkaBeban(r.mingguEfektif)
  const jamTahun = (jpm != null && mgg != null) ? jpm * mgg : null
  const jam60 = (jamTahun != null && menit != null) ? (jamTahun * menit) / 60 : null
  return {
    jamTahun: jamTahun != null ? fmtBeban(jamTahun) : String(r.jamTahun || ''),
    jam60: jam60 != null ? fmtBeban(jam60) : String(r.jam60 || ''),
  }
}

export function parseBeban(konten) {
  if (!konten) return null
  let o
  try { o = JSON.parse(konten) } catch { return null }
  if (!o || !Array.isArray(o.rows)) return null
  return { v: 1, rows: o.rows.map((r) => ({ ...emptyBebanRow(), ...r })), teks: o.teks || '' }
}
export function bebanKosong(data) {
  if (!data) return true
  const adaRow = (data.rows || []).some((r) => BEBAN_COLS.some((c) => String(r[c.key] || '').trim()))
  return !adaRow && htmlKosong(data.teks)
}
export function ringkasBeban(konten) {
  const d = parseBeban(konten)
  if (!d) return null
  return `Tabel beban belajar · ${d.rows.length} baris`
}

export function BebanBelajarView({ konten }) {
  const data = parseBeban(konten)
  if (!data) return <p className="whitespace-pre-wrap text-[14px] leading-relaxed text-[var(--color-ink)]">{konten || '—'}</p>
  return (
    <div className="flex flex-col gap-4">
      {data.rows.length === 0 ? (
        <p className="text-[13px] text-[var(--color-ink-soft)]">Tabel beban belajar belum diisi.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-[13px]">
            <thead>
              <tr className="text-[var(--color-ink-soft)]">
                {BEBAN_COLS.map((c) => <th key={c.key} className="border border-[var(--color-border)] bg-[var(--color-paper)] px-2 py-1.5 text-center">{c.label}</th>)}
              </tr>
            </thead>
            <tbody>
              {data.rows.map((r, i) => {
                const comp = hitungBeban(r)
                return (
                  <tr key={i}>
                    {BEBAN_COLS.map((c) => <td key={c.key} className="border border-[var(--color-border)] px-2 py-1.5 text-center">{(c.calc ? comp[c.key] : r[c.key]) || ''}</td>)}
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
      {!htmlKosong(data.teks) && (
        <div>
          <p className="mb-1 text-[12px] font-semibold uppercase tracking-wide text-[var(--color-ink-soft)]">Isi Bagian</p>
          <RichTextView html={data.teks} />
        </div>
      )}
    </div>
  )
}

export function BebanBelajarEditor({ value, onChange, editorKey }) {
  const data = value && Array.isArray(value.rows) ? value : DEFAULT_BEBAN
  const emit = (next) => onChange(next)
  const setCell = (i, key, val) => emit({ ...data, rows: data.rows.map((r, idx) => (idx === i ? { ...r, [key]: val } : r)) })
  const addRow = () => emit({ ...data, rows: [...data.rows, emptyBebanRow()] })
  const delRow = (i) => emit({ ...data, rows: data.rows.filter((_, idx) => idx !== i) })
  const setTeks = (html) => emit({ ...data, teks: html })

  return (
    <div className="flex flex-col gap-4">
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-[13px]">
          <thead>
            <tr className="text-[var(--color-ink-soft)]">
              {BEBAN_COLS.map((c) => <th key={c.key} className="border border-[var(--color-border)] bg-[var(--color-paper)] px-2 py-1.5 text-center align-bottom">{c.label}</th>)}
              <th className="border border-[var(--color-border)] px-1 py-1.5" />
            </tr>
          </thead>
          <tbody>
            {data.rows.map((r, i) => {
              const comp = hitungBeban(r)
              return (
              <tr key={i}>
                {BEBAN_COLS.map((c) => (
                  <td key={c.key} className="border border-[var(--color-border)] p-0.5">
                    {c.calc ? (
                      <div className={`w-full ${c.w || 'min-w-[90px]'} rounded-[6px] bg-[var(--color-paper)] px-1.5 py-1 text-center text-[13px] font-medium text-[var(--color-ink)]`} title="Dihitung otomatis">
                        {comp[c.key] || '—'}
                      </div>
                    ) : (
                      <input value={r[c.key]} onChange={(e) => setCell(i, c.key, e.target.value)} inputMode="decimal"
                        className={`w-full ${c.w || 'min-w-[90px]'} rounded-[6px] border border-transparent bg-transparent px-1.5 py-1 text-center text-[13px] focus:border-[var(--color-navy)] focus:bg-white focus:outline-none`} />
                    )}
                  </td>
                ))}
                <td className="border border-[var(--color-border)] px-1 text-center">
                  <button type="button" onClick={() => delRow(i)} title="Hapus" className="btn-press rounded-full p-1 text-[var(--color-danger)] hover:bg-[var(--color-danger-soft)]"><Trash2 className="h-3.5 w-3.5" /></button>
                </td>
              </tr>
            )})}
            {data.rows.length === 0 && (
              <tr><td colSpan={BEBAN_COLS.length + 1} className="border border-[var(--color-border)] px-2 py-3 text-center text-[13px] text-[var(--color-ink-soft)]">Belum ada baris. Klik "Tambah Baris".</td></tr>
            )}
          </tbody>
        </table>
      </div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <Button size="sm" variant="outline" onClick={addRow}><Plus className="h-4 w-4" /> Tambah Baris</Button>
        <p className="text-[12px] text-[var(--color-ink-soft)]">Kolom <b>jam/tahun</b> &amp; <b>@60 menit</b> terisi otomatis: jam/tahun = jam per minggu × minggu efektif; @60 menit = jam/tahun × menit ÷ 60.</p>
      </div>

      <div>
        <p className="mb-1.5 text-[13px] font-medium text-[var(--color-ink)]">Isi Bagian (khusus teks)</p>
        <RichTextEditor key={editorKey} value={data.teks} onChange={setTeks} placeholder="Penjelasan naratif beban belajar…" />
      </div>
    </div>
  )
}

// ---- Helper matriks untuk ekspor (dipakai docxExport) ----
// Struktur → daftar tabel per jenjang: { caption, columns, rows } + teks.
export function strukturToTables(konten) {
  const d = parseStruktur(konten)
  if (!d) return { tables: [], teks: '' }
  const tables = []
  const st = (n) => String(n || '')
  for (const j of d.jenjang) {
    for (const seg of segmenList(j)) {
      const mapel = d.tabel[j]?.[seg.key]?.mapel || []
      if (!mapel.length) continue
      const mgg = mingguOf(d.tabel[j]?.[seg.key])
      const { groups, sub, total } = groupStruktur(mapel)
      const columns = ['Mata Pelajaran', 'Intrakurikuler/th', 'Kokurikuler/th', 'Total JP/th', 'Intra/mgg', 'Koku/mgg']
      const rows = []
      for (const g of groups) {
        rows.push([g.label, '', '', '', '', ''])
        for (const { m } of g.items) {
          const it = numJP(m.intra); const kk = numJP(m.koku)
          rows.push([m.nama || '', st(it), st(kk), st(it + kk), showMgg(it, mgg), showMgg(kk, mgg)])
        }
        const s = sub(g.items)
        rows.push([`Subtotal ${g.label}`, st(s.intra), st(s.koku), st(s.intra + s.koku), showMgg(s.intra, mgg), showMgg(s.koku, mgg)])
      }
      rows.push(['Total JP Keseluruhan', st(total.intra), st(total.koku), st(total.intra + total.koku), showMgg(total.intra, mgg), showMgg(total.koku, mgg)])
      tables.push({ caption: `${j} · Fase ${seg.fase} · Kelas ${seg.kelas} (minggu efektif ${mgg})`, columns, rows })
    }
  }
  return { tables, teks: d.teks || '' }
}

// Beban belajar → satu tabel { columns, rows } + teks.
export function bebanToTable(konten) {
  const d = parseBeban(konten)
  if (!d) return { table: null, teks: '' }
  const columns = BEBAN_COLS.map((c) => c.label)
  const rows = d.rows.map((r) => { const comp = hitungBeban(r); return BEBAN_COLS.map((c) => String((c.calc ? comp[c.key] : r[c.key]) || '')) })
  return { table: rows.length ? { columns, rows } : null, teks: d.teks || '' }
}

// ============================================================================
// C. STANDAR KOMPETENSI LULUSAN (tipe:'skl') — per jenjang, 3 dimensi utama.
//    { v:1, jenjang:[...], skl:{ '<jenjang>':{ sikap:'<html>', pengetahuan:'<html>', keterampilan:'<html>' } } }
//    Dimensi Pengetahuan dapat memuat sub (Faktual/Konseptual/Prosedural/
//    Metakognitif/Suprarasional) sebagai daftar di dalam teks kaya.
// ============================================================================
export const SKL_DIMENSI = [
  { key: 'sikap', label: 'Dimensi Sikap' },
  { key: 'pengetahuan', label: 'Dimensi Pengetahuan' },
  { key: 'keterampilan', label: 'Dimensi Keterampilan' },
]
const emptySkl = () => Object.fromEntries(JENJANG_ORDER.map((j) => [j, { sikap: '', pengetahuan: '', keterampilan: '' }]))
const DEFAULT_SKL = { v: 1, jenjang: [...JENJANG_ORDER], skl: emptySkl() }

export function parseSkl(konten) {
  if (!konten) return null
  let o
  try { o = JSON.parse(konten) } catch { return null }
  if (!o || !o.skl || typeof o.skl !== 'object') return null
  const jenjang = Array.isArray(o.jenjang) && o.jenjang.length ? JENJANG_ORDER.filter((j) => o.jenjang.includes(j)) : [...JENJANG_ORDER]
  const skl = {}
  for (const j of JENJANG_ORDER) {
    const d = o.skl[j] || {}
    skl[j] = { sikap: d.sikap || '', pengetahuan: d.pengetahuan || '', keterampilan: d.keterampilan || '' }
  }
  return { v: 1, jenjang, skl }
}
const jenjangBerisi = (data, j) => SKL_DIMENSI.some((dm) => !htmlKosong(data.skl?.[j]?.[dm.key]))
export function sklKosong(data) {
  if (!data) return true
  return !JENJANG_ORDER.some((j) => jenjangBerisi(data, j))
}
export function ringkasSkl(konten) {
  const d = parseSkl(konten)
  if (!d) return null
  const n = JENJANG_ORDER.filter((j) => jenjangBerisi(d, j)).length
  return `SKL · jenjang: ${d.jenjang.join(', ') || '—'} · terisi ${n} jenjang`
}

export function SklView({ konten }) {
  const data = parseSkl(konten)
  if (!data) return <p className="whitespace-pre-wrap text-[14px] leading-relaxed text-[var(--color-ink)]">{konten || '—'}</p>
  const aktif = data.jenjang.filter((j) => jenjangBerisi(data, j))
  if (aktif.length === 0) return <p className="text-[13px] text-[var(--color-ink-soft)]">SKL belum diisi.</p>
  return (
    <div className="flex flex-col gap-4">
      {aktif.map((j) => (
        <div key={j}>
          <p className="mb-1.5 text-[13px] font-semibold text-[var(--color-ink)]">{j}</p>
          <div className="overflow-hidden rounded-[12px] border border-[var(--color-border)]">
            {SKL_DIMENSI.map((dm) => (
              <div key={dm.key} className="border-b border-[var(--color-border)] last:border-0">
                <div className="bg-[var(--color-paper)] px-3 py-1.5 text-[12px] font-semibold uppercase tracking-wide text-[var(--color-ink-soft)]">{dm.label}</div>
                <div className="px-3 py-2"><RichTextView html={data.skl[j][dm.key]} /></div>
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  )
}

export function SklEditor({ value, onChange, editorKey }) {
  const data = value && value.skl ? value : DEFAULT_SKL
  const emit = (next) => onChange(next)
  const toggleJenjang = (j) => {
    const next = data.jenjang.includes(j) ? data.jenjang.filter((x) => x !== j) : [...data.jenjang, j]
    emit({ ...data, jenjang: JENJANG_ORDER.filter((x) => next.includes(x)) })
  }
  const setDim = (j, key, html) => emit({ ...data, skl: { ...data.skl, [j]: { ...(data.skl[j] || { sikap: '', pengetahuan: '', keterampilan: '' }), [key]: html } } })

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-[13px] font-medium text-[var(--color-ink)]">Jenjang:</span>
        {JENJANG_ORDER.map((j) => (
          <label key={j} className="flex cursor-pointer items-center gap-1.5 rounded-full border border-[var(--color-border)] bg-white px-3 py-1 text-[13px]">
            <input type="checkbox" checked={data.jenjang.includes(j)} onChange={() => toggleJenjang(j)} />
            {j}
          </label>
        ))}
      </div>
      {data.jenjang.length === 0 && <p className="rounded-[10px] bg-[var(--color-paper)] p-3 text-[13px] text-[var(--color-ink-soft)]">Pilih minimal satu jenjang.</p>}

      {data.jenjang.map((j) => (
        <div key={j} className="rounded-[12px] border border-[var(--color-border)] p-3">
          <p className="mb-2 text-[13px] font-semibold text-[var(--color-ink)]">{j}</p>
          <div className="flex flex-col gap-3">
            {SKL_DIMENSI.map((dm) => (
              <div key={dm.key}>
                <p className="mb-1 text-[12px] font-semibold uppercase tracking-wide text-[var(--color-ink-soft)]">{dm.label}</p>
                <RichTextEditor
                  key={`${editorKey}:${j}:${dm.key}`}
                  value={data.skl[j]?.[dm.key] || ''}
                  onChange={(html) => setDim(j, dm.key, html)}
                  placeholder={`Rumusan ${dm.label} untuk ${j}…`}
                />
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  )
}
