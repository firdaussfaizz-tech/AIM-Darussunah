// Modul Keuangan — Fase 2 BUKU KAS & JURNAL.
// Pembentukan buku kas dari jurnal berpasangan (perhitungan di layar).
import { namaAkun } from './keuanganAnggaran'

export const KODE_JURNAL = {
  SA: 'Saldo awal', BM: 'Penerimaan', BK: 'Pembayaran belanja', PK: 'Pemindahan kas',
  JU: 'Jurnal umum', KR: 'Koreksi', TG: 'Tagihan SPP', SP: 'Setor pajak', PS: 'Penyusutan', LP: 'LPJ',
}
export { namaAkun }

export const GRUP_KAS = { BOS: 'BOS', PEND: 'Pendidikan', TRK: 'Terikat lain' }
export const JENIS_KAS = ['Bank', 'Tunai']
export const AKUN_KAS = { Bank: '1-1200', Tunai: '1-1100' }

const akhirBulan = (ym) => { const [y, m] = ym.split('-').map(Number); return `${ym}-${String(new Date(y, m, 0).getDate()).padStart(2, '0')}` }

// Delta kas sebuah jurnal terhadap sekumpulan rekening (kasIds set).
const deltaKas = (j, kasIds) => (j.keu_jurnal_baris || []).reduce((s, b) => s + (b.kas_id && kasIds.has(b.kas_id) ? (b.debit || 0) - (b.kredit || 0) : 0), 0)

// Saldo seluruh rekening dalam set, sampai tanggal (inklusif) atau semua.
export function saldoKasSet(jurnals, kasIds, sampai) {
  return jurnals.reduce((s, j) => s + ((!sampai || j.tgl <= sampai) ? deltaKas(j, kasIds) : 0), 0)
}

// Buku kas untuk satu bulan (ym) atas rekening dalam set. Mengembalikan
// saldo awal, baris pergerakan kas, dan saldo akhir.
export function bukuKasBulan(jurnals, kasIds, ym) {
  const a = `${ym}-01`, z = akhirBulan(ym)
  const urut = [...jurnals].sort((x, y) => (x.tgl < y.tgl ? -1 : x.tgl > y.tgl ? 1 : (x.waktu || '') < (y.waktu || '') ? -1 : 1))
  let saldo = 0
  for (const j of urut) if (j.tgl < a) saldo += deltaKas(j, kasIds)
  const saldoAwal = saldo
  const baris = []; let masuk = 0, keluar = 0
  const dibalik = new Set(jurnals.filter((j) => j.balik_id).map((j) => j.balik_id))
  for (const j of urut) {
    if (j.tgl < a || j.tgl > z) continue
    const n = deltaKas(j, kasIds)
    if (!n) continue
    saldo += n
    if (n > 0) masuk += n; else keluar -= n
    baris.push({ id: j.id, tgl: j.tgl, no: j.no, kode: j.kode, ref: j.ref_tabel || null, uraian: j.uraian + (j.pihak ? ' — ' + j.pihak : ''), masuk: n > 0 ? n : 0, keluar: n < 0 ? -n : 0, saldo, balikable: !j.balik_id && j.kode !== 'KR' && !j.ref_tabel && !dibalik.has(j.id) })
  }
  return { saldoAwal, baris, masuk, keluar, saldoAkhir: saldo }
}

// Buku pembantu pajak: mutasi akun 2-1200 (dipotong vs disetor).
export function bukuPajakBulan(jurnals, ym) {
  const a = `${ym}-01`, z = akhirBulan(ym)
  const urut = [...jurnals].sort((x, y) => (x.tgl < y.tgl ? -1 : 1))
  const pajakNet = (j) => (j.keu_jurnal_baris || []).reduce((s, b) => s + (b.akun === '2-1200' ? (b.kredit || 0) - (b.debit || 0) : 0), 0)
  let saldo = 0
  for (const j of urut) if (j.tgl < a) saldo += pajakNet(j)
  const saldoAwal = saldo; const baris = []
  for (const j of urut) { if (j.tgl < a || j.tgl > z) continue; const n = pajakNet(j); if (!n) continue; saldo += n; baris.push({ id: j.id, tgl: j.tgl, no: j.no, uraian: j.uraian, potong: n > 0 ? n : 0, setor: n < 0 ? -n : 0, saldo }) }
  return { saldoAwal, baris, saldoAkhir: saldo }
}

// ---- Pengajuan belanja (Fase 3) ----
export const STATUS_AJUAN = {
  diajukan: 'Menunggu verifikasi', diverifikasi: 'Menunggu kepala unit', naik: 'Menunggu Yayasan',
  disetujui: 'Siap dibayar', dibayar: 'Menunggu LPJ', selesai: 'Selesai', ditolak: 'Ditolak', dibatalkan: 'Dibatalkan',
}
export const STATUS_AJUAN_BADGE = {
  diajukan: 'gold', diverifikasi: 'gold', naik: 'gold', disetujui: 'navy', dibayar: 'gold', selesai: 'success', ditolak: 'danger', dibatalkan: 'neutral',
}
export const BUKTI_BELANJA = [
  ['siap', 'Persiapan belanja (perencanaan)'], ['banding', 'Perbandingan harga (≥2 penyedia)'], ['nego', 'Negosiasi'],
  ['sepakat', 'Kesepakatan belanja'], ['terima', 'Pemeriksaan & penerimaan barang/jasa'], ['bayar', 'Pembayaran'],
]
export const PAJAK_JENIS = { PPh21: ['PPh 21', 2.5], PPh23: ['PPh 23 jasa', 2], PPh42S: ['PPh 4(2) sewa tanah/bangunan', 10], PPh42K: ['PPh 4(2) jasa konstruksi', 1.75], POTLAIN: ['Potongan non-pajak (BPJS/pinjaman → titipan)', 0] }

// Asal pengajuan yang dibuat otomatis oleh modul lain.
export const SUMBER_MODUL = {
  dka_pengadaan: { label: 'Pengadaan DKA', warna: 'navy' },
  aset_pemeliharaan: { label: 'Pemeliharaan Sarpras', warna: 'navy' },
  payroll: { label: 'Penggajian', warna: 'navy' },
}

// Asal jurnal otomatis (ref_tabel) — untuk penanda di Buku Kas & laporan.
export const REF_JURNAL = {
  spp_tagihan: 'Tagihan SPP', spp_pembayaran: 'Pembayaran SPP', spp_reklas: 'Reklasifikasi SPP di muka',
  up_tagihan: 'Tagihan Uang Pangkal', up_pembayaran: 'Pembayaran Uang Pangkal', buka_piutang_adj: 'Penyesuaian piutang awal',
  pindahan: 'Saldo pindahan buku lama', pembukaan_piutang: 'Piutang awal', pembukaan_aset: 'Aset awal',
  penyusutan: 'Penyusutan', aset_penghapusan: 'Penghapusan aset', aset_penghapusan_yys: 'Hasil penjualan aset',
  dka_hibah: 'Hibah barang (DKA)', aset_akui: 'Pengakuan aset',
}

export const SUMBER_INTEGRASI = {
  spp_tagihan: 'Tagihan SPP', spp_pembayaran: 'Pembayaran SPP', up_tagihan: 'Tagihan Uang Pangkal', up_pembayaran: 'Pembayaran Uang Pangkal',
  aset_pemeliharaan: 'Pemeliharaan Sarpras', payroll: 'Penggajian', aset_penghapusan: 'Penghapusan aset', dka_pengadaan: 'Pengadaan DKA',
}
