// Modul Keuangan — Fase 1 ANGGARAN (dua siklus).
// Konstanta & aturan diadaptasi dari referensi keuangan yayasan:
//  - Bagan akun (COA) standar laporan keuangan yayasan (ISAK 335).
//  - Komponen BOS Reguler: Pasal 42 ayat (1) Permendikdasmen 8/2026.
//  - Program dana pendidikan/yayasan.
// Semua fungsi murni (tanpa efek samping), dipakai UI & perhitungan layar.
// Penegakan keras (pengajuan/pengesahan) juga dilakukan di RPC server.

// Sumber dana → grup (BOS mencakup semua varian) & siklus anggaran.
export const SUMBER = {
  BOS: { nama: 'BOS Reguler', grup: 'BOS', siklus: 'TA', terikat: true, akun: '4-2100' },
  BOSK: { nama: 'BOS Kinerja', grup: 'BOS', siklus: 'TA', terikat: true, akun: '4-2200' },
  BOSA: { nama: 'BOS Afirmasi', grup: 'BOS', siklus: 'TA', terikat: true, akun: '4-2300' },
  PEND: { nama: 'Dana Pendidikan', grup: 'PEND', siklus: 'TP', terikat: false, akun: '4-1100' },
  TRK: { nama: 'Dana Terikat Lain', grup: 'TRK', siklus: 'TP', terikat: true, akun: '4-2400' },
}
export const SUMBER_LIST = Object.entries(SUMBER).map(([id, v]) => ({ id, ...v }))
export const GRUP_LABEL = { BOS: 'BOS', PEND: 'Pendidikan', TRK: 'Terikat lain' }
export const grupDana = (s) => (SUMBER[s] || {}).grup || 'PEND'
export const siklusDana = (s) => (SUMBER[s] || {}).siklus || 'TP'

// Bagan akun (kode, nama, tipe A/L/N/P/B).
export const AKUN = [
  ['1-1100', 'Kas tunai', 'A'], ['1-1200', 'Bank', 'A'], ['1-1300', 'Piutang SPP dan iuran', 'A'], ['1-1400', 'Uang muka kegiatan', 'A'],
  ['1-1900', 'Rekening koran antarunit', 'A'], ['1-2100', 'Tanah', 'A'], ['1-2200', 'Gedung dan bangunan', 'A'], ['1-2300', 'Peralatan dan mesin', 'A'],
  ['1-2400', 'Buku perpustakaan dan aset tetap lainnya', 'A'], ['1-2900', 'Akumulasi penyusutan', 'A'],
  ['2-1100', 'Utang belanja', 'L'], ['2-1200', 'Utang pajak', 'L'], ['2-1300', 'Pendapatan diterima di muka', 'L'], ['2-1400', 'Dana titipan siswa', 'L'],
  ['3-1000', 'Aset neto tanpa pembatasan', 'N'], ['3-2000', 'Aset neto dengan pembatasan', 'N'],
  ['4-1100', 'SPP', 'P'], ['4-1200', 'Uang pangkal', 'P'], ['4-1300', 'Daftar ulang dan kegiatan', 'P'], ['4-1400', 'Iuran boarding', 'P'],
  ['4-1500', 'Donasi tidak terikat', 'P'], ['4-1900', 'Jasa giro dan pendapatan lain', 'P'],
  ['4-2100', 'BOS Reguler', 'P'], ['4-2200', 'BOS Kinerja', 'P'], ['4-2300', 'BOS Afirmasi', 'P'], ['4-2400', 'Hibah dan donasi terikat', 'P'], ['4-2900', 'Jasa giro dana terikat', 'P'],
  ['5-1100', 'Gaji dan honor pendidik', 'B'], ['5-1200', 'Gaji dan honor tenaga kependidikan', 'B'], ['5-1300', 'Tunjangan dan jaminan sosial', 'B'],
  ['5-2100', 'Pembelajaran dan ekstrakurikuler', 'B'], ['5-2200', 'Asesmen dan evaluasi', 'B'], ['5-2300', 'Penerimaan murid baru dan promosi', 'B'],
  ['5-2400', 'Pengembangan guru dan tenaga kependidikan', 'B'], ['5-2500', 'Perpustakaan dan buku habis pakai', 'B'], ['5-2600', 'Administrasi dan alat tulis', 'B'],
  ['5-2700', 'Langganan daya dan jasa', 'B'], ['5-2800', 'Pemeliharaan sarana dan prasarana', 'B'], ['5-2900', 'Konsumsi dan kebutuhan asrama', 'B'],
  ['5-3000', 'Program keagamaan dan kekhasan', 'B'], ['5-4100', 'Penyusutan aset tetap', 'B'], ['5-9000', 'Beban lain', 'B'], ['5-9100', 'Administrasi bank dan pajak', 'B'], ['5-9200', 'Keringanan dan beasiswa siswa', 'B'],
].map(([kode, nama, tipe]) => ({ kode, nama, tipe }))
const AKUN_MAP = Object.fromEntries(AKUN.map((a) => [a.kode, a]))
export const namaAkun = (k) => (AKUN_MAP[k] || {}).nama || k || '—'
// Akun yang boleh dipakai di rincian belanja (beban operasional + aset tetap).
export const AKUN_BELANJA = AKUN.filter((a) => (a.tipe === 'B' && !['5-4100', '5-9200'].includes(a.kode)) || ['1-2200', '1-2300', '1-2400'].includes(a.kode))
// Akun pendapatan (untuk rincian pendapatan dana pendidikan/terikat).
export const AKUN_PENDAPATAN = AKUN.filter((a) => a.tipe === 'P')

// Komponen BOS Reguler — Pasal 42 ayat (1) Permendikdasmen 8/2026.
// snp = Standar Nasional Pendidikan yang paling terkait (acuan pemetaan RKAS/ARKAS).
export const KOMP = [
  ['a', 'Penerimaan murid baru', '5-2300', 'Pengelolaan'],
  ['b', 'Pengembangan perpustakaan', '1-2400', 'Sarana dan Prasarana'],
  ['c', 'Pembelajaran dan ekstrakurikuler', '5-2100', 'Proses'],
  ['d', 'Asesmen dan evaluasi pembelajaran', '5-2200', 'Penilaian Pendidikan'],
  ['e', 'Administrasi kegiatan sekolah', '5-2600', 'Pengelolaan'],
  ['f', 'Pengembangan profesi guru dan tenaga kependidikan', '5-2400', 'Pendidik dan Tenaga Kependidikan'],
  ['g', 'Langganan daya dan jasa', '5-2700', 'Pengelolaan'],
  ['h', 'Pemeliharaan sarana dan prasarana', '5-2800', 'Sarana dan Prasarana'],
  ['i', 'Penyediaan alat multimedia pembelajaran', '1-2300', 'Sarana dan Prasarana'],
  ['j', 'Peningkatan kompetensi keahlian (khusus SMK/SMALB)', '5-2100', 'Kompetensi Lulusan', 1],
  ['k', 'Keterserapan lulusan (khusus SMK/SMALB)', '5-2100', 'Kompetensi Lulusan', 1],
  ['l', 'Pembayaran honor', '5-1100', 'Pembiayaan'],
].map(([id, nama, akun, snp, smk]) => ({ id, nama, akun, snp, smk: !!smk }))
export const snpKomp = (id) => (KOMP.find((k) => k.id === id) || {}).snp || ''
// 8 Standar Nasional Pendidikan (urutan ARKAS) — pilihan SNP per rincian.
export const SNP_LIST = ['Kompetensi Lulusan', 'Isi', 'Proses', 'Pendidik dan Tenaga Kependidikan', 'Sarana dan Prasarana', 'Pengelolaan', 'Pembiayaan', 'Penilaian Pendidikan']

// Program belanja dana pendidikan / yayasan.
export const PROG = [
  ['01', 'Gaji dan kesejahteraan pegawai', '5-1100'], ['02', 'Pembelajaran dan kurikulum', '5-2100'], ['03', 'Tahfidz dan program kekhasan', '5-3000'],
  ['04', 'Kesiswaan dan ekstrakurikuler', '5-2100'], ['05', 'Asesmen dan mutu', '5-2200'], ['06', 'Penerimaan murid baru dan promosi', '5-2300'],
  ['07', 'Pengembangan guru dan pegawai', '5-2400'], ['08', 'Administrasi, daya, dan jasa', '5-2600'], ['09', 'Pemeliharaan sarana', '5-2800'],
  ['10', 'Investasi sarana dan prasarana', '1-2300'], ['11', 'Asrama dan konsumsi', '5-2900'], ['12', 'Operasional yayasan', '5-2600'],
].map(([id, nama, akun]) => ({ id, nama, akun }))

export const grupAnggaran = (s) => (grupDana(s) === 'BOS' ? KOMP : PROG)
export const namaKomp = (s, id) => (grupAnggaran(s).find((x) => x.id === id) || {}).nama || id || '—'
export const akunKomp = (s, id) => (grupAnggaran(s).find((x) => x.id === id) || {}).akun || ''

// Larangan penggunaan BOS (peringatan lunak saat mengisi rincian) —
// Pasal 66 ayat (1) Permendikdasmen 8/2026.
export const LARANGAN = [
  [/bangun(an)? (gedung|ruang|kelas)|gedung baru|ruang(an)? baru/i, 'Membangun gedung atau ruangan baru'],
  [/rusak (sedang|berat)|rehab(ilitasi)? (sedang|berat)/i, 'Memelihara prasarana yang rusak sedang atau berat'],
  [/(software|aplikasi|perangkat lunak).*(lapor|keuangan|bos)/i, 'Membeli perangkat lunak pelaporan keuangan BOSP'],
  [/\biuran\b/i, 'Membiayai kegiatan dengan mekanisme iuran'],
  [/pinjam|talang/i, 'Meminjamkan dana kepada pihak lain'],
  [/seragam|pakaian|parsel|thr\b|bingkisan/i, 'Membiayai kebutuhan pribadi pendidik, tenaga kependidikan, atau murid'],
  [/deposito|saham|obligasi|investasi|emas/i, 'Membeli instrumen investasi'],
]
export const cekLarangan = (teks) => { const m = LARANGAN.find((x) => x[0].test(teks || '')); return m ? m[1] : null }

export const BULAN = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember']
export const BULAN_PENDEK = BULAN.map((b) => b.slice(0, 3))

export const STATUS_ANGGARAN = { draf: 'Draf', diajukan: 'Menunggu telaah', ditelaah: 'Menunggu pengesahan', disahkan: 'Disahkan', diganti: 'Diganti revisi', dibatalkan: 'Dibatalkan Yayasan' }
export const STATUS_ANGGARAN_BADGE = { draf: 'neutral', diajukan: 'gold', ditelaah: 'gold', disahkan: 'success', diganti: 'navy', dibatalkan: 'danger' }

// ---- perhitungan ----
export const num = (v) => Math.round(Number(v) || 0)
export const jmlItem = (i) => num(num(i.vol) * num(i.harga))
export const alokasiBos = (a) => (a.sumber === 'BOS' ? num(a.siswa) * num(a.satuan) : num(a.pagu_manual))
export const totalPendapatan = (pend) => (pend || []).reduce((s, i) => s + jmlItem(i), 0)
export const pagu = (a, pend) => (grupDana(a.sumber) === 'BOS' ? alokasiBos(a) : totalPendapatan(pend)) + num(a.silpa)
export const totalBelanja = (items) => (items || []).reduce((s, i) => s + jmlItem(i), 0)

// Siklus periode: TA = '2026' (Jan–Des); TP = '2026/2027' (Jul–Jun).
export const rentangPeriode = (periode) =>
  periode.includes('/') ? [periode.slice(0, 4) + '-07-01', periode.slice(5) + '-06-30'] : [periode + '-01-01', periode + '-12-31']
export const namaPeriode = (periode) => (periode.includes('/') ? 'Tahun Ajaran ' + periode : 'Tahun Anggaran ' + periode)
const tambahBulan = (ym, n) => { const t = +ym.slice(0, 4) * 12 + +ym.slice(5, 7) - 1 + n; return Math.floor(t / 12) + '-' + String((t % 12) + 1).padStart(2, '0') }
export const bulanPeriode = (periode) => { const a = rentangPeriode(periode)[0].slice(0, 7); return Array.from({ length: 12 }, (_, i) => tambahBulan(a, i)) }

// Sebar nilai item ke bulan terpilih (sisa pembulatan ke bulan terakhir).
export function sebarBulan(item, periode) {
  const b = bulanPeriode(periode)
  const pil = b.filter((ym) => (item.bulan || []).includes(+ym.slice(5)))
  const p = pil.length ? pil : [b[0]]
  const t = jmlItem(item), r = Math.floor(t / p.length), o = {}
  p.forEach((ym, n) => { o[ym] = n === p.length - 1 ? t - r * (p.length - 1) : r })
  return o
}

// ---- kepatuhan (tampilan layar; penegakan keras juga di RPC) ----
const pct = (a, b) => (b ? (a / b) * 100 : 0)
export function cekKepatuhan(a, items, pend) {
  const H = []
  const p = pagu(a, pend), b = totalBelanja(items), bos = grupDana(a.sumber) === 'BOS'
  H.push({ id: 'pagu', ok: b <= p, keras: true, t: 'Belanja tidak melebihi pagu', n: b, batas: p, p: pct(b, p), arah: 'maks', dasar: bos ? 'Penggunaan sesuai RKAS' : 'Anggaran berimbang' })
  if (a.sumber === 'BOS') {
    const alok = alokasiBos(a)
    const s = (f) => (items || []).filter(f).reduce((x, i) => x + jmlItem(i), 0)
    const buku = s((i) => i.komp === 'b' && i.buku), pel = s((i) => i.komp === 'h'), hon = s((i) => i.komp === 'l')
    H.push({ id: 'buku', ok: alok > 0 && buku >= alok * 0.1, keras: true, t: 'Penyediaan buku minimal 10%', n: buku, batas: alok * 0.1, p: pct(buku, alok), arah: 'min', dasar: 'Pasal 42 ayat (2)', saran: alok * 0.1 - buku })
    H.push({ id: 'pelihara', ok: pel <= alok * 0.2, keras: true, t: 'Pemeliharaan sarpras maksimal 20%', n: pel, batas: alok * 0.2, p: pct(pel, alok), arah: 'maks', dasar: 'Pasal 42 ayat (3)', saran: pel - alok * 0.2 })
    H.push({ id: 'honor', ok: hon <= alok * 0.4, keras: true, t: 'Honor maksimal 40% (sekolah swasta)', n: hon, batas: alok * 0.4, p: pct(hon, alok), arah: 'maks', dasar: 'Pasal 42 ayat (4)', saran: hon - alok * 0.4 })
    // Komponen khusus SMK/SMALB tidak boleh dipakai sekolah umum.
    for (const i of items || []) if ((KOMP.find((k) => k.id === i.komp) || {}).smk) H.push({ id: 'smk-' + i.id, ok: false, keras: true, t: `"${i.uraian}" memakai komponen khusus SMK/SMALB`, dasar: 'Pasal 42 ayat (1) huruf j dan k' })
  }
  // Kode kegiatan ARKAS wajib untuk setiap rincian BOS/BOSK/BOSA.
  if (bos) {
    const tanpa = (items || []).filter((i) => !i.kode_keg).length
    H.push({ id: 'arkas', ok: tanpa === 0, keras: true, t: tanpa ? `${tanpa} rincian belum memiliki kode kegiatan ARKAS` : 'Semua rincian memiliki kode kegiatan ARKAS', dasar: 'Kode Referensi Kegiatan ARKAS 4 (TA 2026)' })
  }
  // Rincian kosong.
  if ((items || []).some((i) => !i.uraian || !jmlItem(i))) H.push({ id: 'kosong', ok: false, keras: true, t: 'Ada rincian tanpa uraian atau bernilai nol', dasar: 'Kelengkapan rincian' })
  return H
}
export const pelanggaranKeras = (a, items, pend) => cekKepatuhan(a, items, pend).filter((h) => !h.ok && h.keras)

// Pilihan periode: tahun anggaran (TA) sekitar tahun berjalan; tahun ajaran (TP).
export function opsiPeriode(sumber, tahunRef) {
  const y = tahunRef || new Date().getFullYear()
  if (siklusDana(sumber) === 'TA') return [y - 1, y, y + 1].map((t) => String(t))
  return [y - 1, y, y + 1].map((t) => `${t}/${t + 1}`)
}
