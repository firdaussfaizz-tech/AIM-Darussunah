// Modul Keuangan — Fase 6 LAPORAN.
// Fungsi murni penyusun laporan dari hasil RPC keu_lap_saldo / keu_lap_arus_kas.
// Format mengikuti ISAK 335 (entitas berorientasi nonlaba): posisi keuangan,
// penghasilan komprehensif (aktivitas), perubahan aset neto, arus kas, CALK.
// Pembatasan dana: BOS & Dana Terikat Lain = "dengan pembatasan";
// Dana Pendidikan = "tanpa pembatasan".
import { AKUN, namaAkun } from './keuanganAnggaran'

const TIPE = Object.fromEntries(AKUN.map((a) => [a.kode, a.tipe]))
export const tipeAkun = (k) => TIPE[k] || ({ 1: 'A', 2: 'L', 3: 'N', 4: 'P', 5: 'B' })[String(k || '')[0]] || 'A'
const debitNormal = (k) => ['A', 'B'].includes(tipeAkun(k))
export { namaAkun }

// rows: [{akun, awal, debit, kredit}] -> saldo akhir bertanda "normal" akun.
export const saldoNormal = (r) => {
  const net = Number(r.awal || 0) + Number(r.debit || 0) - Number(r.kredit || 0)
  return debitNormal(r.akun) ? net : -net
}
const mutasiNormal = (r) => (debitNormal(r.akun) ? Number(r.debit || 0) - Number(r.kredit || 0) : Number(r.kredit || 0) - Number(r.debit || 0))

export function neracaSaldo(rows) {
  const out = rows.map((r) => {
    const akhir = Number(r.awal || 0) + Number(r.debit || 0) - Number(r.kredit || 0)
    return { akun: r.akun, nama: namaAkun(r.akun), awal: Number(r.awal || 0), debit: Number(r.debit || 0), kredit: Number(r.kredit || 0), sd: akhir > 0 ? akhir : 0, sk: akhir < 0 ? -akhir : 0 }
  }).filter((r) => r.awal || r.debit || r.kredit)
  const tot = out.reduce((t, r) => ({ debit: t.debit + r.debit, kredit: t.kredit + r.kredit, sd: t.sd + r.sd, sk: t.sk + r.sk }), { debit: 0, kredit: 0, sd: 0, sk: 0 })
  return { baris: out, tot }
}

// Aset neto sebuah grup = aset - liabilitas (setara 3-x + surplus kumulatif).
// (nilai bersih debit: aset positif, liabilitas negatif → dijumlah langsung)
const asetNeto = (rows, pakai) => rows.reduce((t, r) => {
  const tp = tipeAkun(r.akun)
  return t + (tp === 'A' || tp === 'L' ? pakai(r) : 0)
}, 0)
const akhirNet = (r) => Number(r.awal || 0) + Number(r.debit || 0) - Number(r.kredit || 0)
const awalNet = (r) => Number(r.awal || 0)

// perGrup: { BOS: rows, PEND: rows, TRK: rows } dari keu_lap_saldo
export function posisiKeuangan(perGrup) {
  const all = [...(perGrup.BOS || []), ...(perGrup.PEND || []), ...(perGrup.TRK || [])]
  const sum = (pred) => {
    const m = {}
    for (const r of all) if (pred(r.akun)) m[r.akun] = (m[r.akun] || 0) + saldoNormal(r)
    return Object.entries(m).filter(([, v]) => v).map(([akun, v]) => ({ akun, nama: namaAkun(akun), nilai: v })).sort((a, b) => (a.akun < b.akun ? -1 : 1))
  }
  const lancar = sum((k) => k.startsWith('1-1'))
  const tetap = sum((k) => k.startsWith('1-2'))
  const liab = sum((k) => k.startsWith('2-'))
  const t = (xs) => xs.reduce((s, x) => s + x.nilai, 0)
  const netoTanpa = asetNeto(perGrup.PEND || [], akhirNet)
  const netoDengan = asetNeto([...(perGrup.BOS || []), ...(perGrup.TRK || [])], akhirNet)
  return { lancar, tetap, liab, totLancar: t(lancar), totTetap: t(tetap), totAset: t(lancar) + t(tetap), totLiab: t(liab), netoTanpa, netoDengan, totNeto: netoTanpa + netoDengan }
}

// Penghasilan komprehensif (aktivitas) periode: pendapatan & beban per akun,
// kolom tanpa / dengan pembatasan.
export function aktivitas(perGrup) {
  const tanpa = perGrup.PEND || []; const dengan = [...(perGrup.BOS || []), ...(perGrup.TRK || [])]
  const kumpul = (tp) => {
    const m = {}
    for (const r of tanpa) if (tipeAkun(r.akun) === tp) { m[r.akun] = m[r.akun] || { tanpa: 0, dengan: 0 }; m[r.akun].tanpa += mutasiNormal(r) }
    for (const r of dengan) if (tipeAkun(r.akun) === tp) { m[r.akun] = m[r.akun] || { tanpa: 0, dengan: 0 }; m[r.akun].dengan += mutasiNormal(r) }
    return Object.entries(m).filter(([, v]) => v.tanpa || v.dengan).map(([akun, v]) => ({ akun, nama: namaAkun(akun), ...v, total: v.tanpa + v.dengan })).sort((a, b) => (a.akun < b.akun ? -1 : 1))
  }
  const pend = kumpul('P'); const beban = kumpul('B')
  const s = (xs, k) => xs.reduce((t, x) => t + x[k], 0)
  return {
    pend, beban,
    pendTanpa: s(pend, 'tanpa'), pendDengan: s(pend, 'dengan'), bebanTanpa: s(beban, 'tanpa'), bebanDengan: s(beban, 'dengan'),
    surplusTanpa: s(pend, 'tanpa') - s(beban, 'tanpa'), surplusDengan: s(pend, 'dengan') - s(beban, 'dengan'),
  }
}

export function perubahanAsetNeto(perGrup) {
  const tanpa = perGrup.PEND || []; const dengan = [...(perGrup.BOS || []), ...(perGrup.TRK || [])]
  const awalT = asetNeto(tanpa, awalNet); const akhirT = asetNeto(tanpa, akhirNet)
  const awalD = asetNeto(dengan, awalNet); const akhirD = asetNeto(dengan, akhirNet)
  // mutasi langsung ke aset neto (saldo awal / pindahan / koreksi) selain surplus
  const langsung = (rows) => rows.filter((r) => tipeAkun(r.akun) === 'N').reduce((t, r) => t + (Number(r.kredit || 0) - Number(r.debit || 0)), 0)
  return { awalT, akhirT, awalD, akhirD, langsungT: langsung(tanpa), langsungD: langsung(dengan) }
}

// Arus kas — rows {akun, masuk, keluar} dari keu_lap_arus_kas
export const KELOMPOK_ARUS = { operasi: 'Aktivitas operasi', investasi: 'Aktivitas investasi', pendanaan: 'Aktivitas pendanaan & antarunit' }
export const kelompokArus = (akun) => (akun.startsWith('1-2') || akun === '4-1900' ? 'investasi' : (akun.startsWith('3-') || akun === '1-1900') ? 'pendanaan' : 'operasi')
export function arusKas(rows, saldoAwalKas) {
  const g = { operasi: [], investasi: [], pendanaan: [] }
  // '_SA' = saldo awal/pindahan kas yang dibukukan di dalam periode → kas awal
  const sa = rows.filter((r) => r.akun === '_SA').reduce((t, r) => t + Number(r.masuk || 0), 0)
  saldoAwalKas += sa
  for (const r of rows.filter((x) => x.akun !== '_SA')) g[kelompokArus(r.akun)].push({ akun: r.akun, nama: namaAkun(r.akun), masuk: Number(r.masuk || 0), keluar: Number(r.keluar || 0), neto: Number(r.masuk || 0) - Number(r.keluar || 0) })
  const neto = (xs) => xs.reduce((t, x) => t + x.neto, 0)
  const nOp = neto(g.operasi), nIn = neto(g.investasi), nPd = neto(g.pendanaan)
  return { g, nOp, nIn, nPd, kenaikan: nOp + nIn + nPd, awal: saldoAwalKas, akhir: saldoAwalKas + nOp + nIn + nPd }
}
export const saldoKasAwal = (rows) => rows.filter((r) => /^1-1[12]/.test(r.akun)).reduce((t, r) => t + Number(r.awal || 0), 0)
export const saldoKasAkhir = (rows) => rows.filter((r) => /^1-1[12]/.test(r.akun)).reduce((t, r) => t + akhirNet(r), 0)

// Rencana kas bulanan dari rincian (bulan[] = bulan pelaksanaan; kosong =
// dibagi rata sepanjang periode). Urutan bulan mengikuti siklus.
export function rencanaKasBulanan(items, siklus) {
  const urut = siklus === 'TA' ? [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] : [7, 8, 9, 10, 11, 12, 1, 2, 3, 4, 5, 6]
  const per = Object.fromEntries(urut.map((m) => [m, 0]))
  for (const i of items) {
    const jml = Math.round(Number(i.vol || 0) * Number(i.harga || 0))
    const bl = (i.bulan && i.bulan.length) ? i.bulan : urut
    const bagi = Math.floor(jml / bl.length); let sisa = jml - bagi * bl.length
    for (const m of bl) { per[m] += bagi + (sisa > 0 ? 1 : 0); if (sisa > 0) sisa-- }
  }
  return urut.map((m) => ({ bulan: m, nilai: per[m] }))
}

// Rekap per SNP (8 standar) untuk rincian BOS.
export function rekapSnp(items, realisasiById = {}) {
  const m = {}
  for (const i of items) {
    const k = i.snp || '(belum diisi)'
    m[k] = m[k] || { snp: k, anggaran: 0, realisasi: 0 }
    m[k].anggaran += Math.round(Number(i.vol || 0) * Number(i.harga || 0))
    m[k].realisasi += Number(realisasiById[i.id] || 0)
  }
  return Object.values(m)
}

// Umur piutang
export const KELOMPOK_UMUR = [['0–30 hari', 0, 30], ['31–60 hari', 31, 60], ['61–90 hari', 61, 90], ['> 90 hari', 91, 1e9]]
export const kelompokUmur = (h) => KELOMPOK_UMUR.findIndex(([, a, b]) => h >= a && h <= b)

// Akumulasi penyusutan garis lurus (sama dengan keu_aset_akum di server).
export function akumPenyusutan(a, tgl) {
  if (!a.umur_bulan) return 0
  const [y, m] = tgl.split('-').map(Number); const [py, pm] = a.tgl_perolehan.split('-').map(Number)
  const bln = Math.max(0, (y * 12 + m) - (py * 12 + pm))
  return Math.round(Number(a.nilai) * (1 - Number(a.residu_persen || 0) / 100) * Math.min(1, bln / a.umur_bulan))
}
