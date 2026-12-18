import { useEffect, useState, useCallback } from 'react'
import { History, Eye } from 'lucide-react'
import { supabase } from '../../lib/supabaseClient'
import { PageHeader, Card, Table, Tr, Td, Badge, EmptyState, FullPageSpinner, Modal, Select } from '../../components/ui'

// Label ramah untuk tiap tabel yang diaudit (seluruh modul). Tabel yang
// belum tercantum di sini tetap tampil memakai nama tabelnya.
const TABLE_LABELS = {
  // Kepegawaian & payroll
  employees: 'Data Pegawai',
  employee_documents: 'Dokumen Pegawai',
  employee_education: 'Pendidikan Pegawai',
  employee_work_history: 'Riwayat Kerja Pegawai',
  employee_salary: 'Komponen Gaji Pegawai',
  employee_tugas_tambahan: 'Tugas Tambahan Pegawai',
  employee_beban_kerja: 'Beban Kerja Pegawai',
  employment_contracts: 'Kontrak Kerja',
  tugas_tambahan: 'Master Tugas Tambahan',
  attendance: 'Presensi Pegawai',
  leave_requests: 'Pengajuan Cuti/Izin',
  leave_types: 'Jenis Cuti',
  trainings: 'Pelatihan',
  training_participants: 'Peserta Pelatihan',
  payroll_runs: 'Periode Penggajian',
  payroll_details: 'Slip Gaji',
  payroll_settings: 'Pengaturan Penggajian',
  beban_kerja_settings: 'Pengaturan Beban Kerja',
  // Kinerja / OKR-KPI
  performance_periods: 'Periode Penilaian Kinerja',
  performance_reviews: 'Penilaian Kinerja',
  performance_review_kpi_scores: 'Skor KPI Penilaian',
  performance_index: 'Indeks Kinerja',
  kpi_indicators: 'Indikator KPI Individu',
  kpi_lembaga_indikator: 'Indikator KPI Lembaga',
  kpi_lembaga_pengukuran: 'Pengukuran KPI Lembaga',
  okr_objectives: 'OKR — Objective',
  okr_key_results: 'OKR — Key Result',
  // Organisasi & akses
  schools: 'Satuan Pendidikan',
  positions: 'Jabatan',
  departments: 'Departemen',
  roles: 'Peran',
  user_roles: 'Penetapan Peran Pengguna',
  role_permissions: 'Matriks Izin Peran',
  profiles: 'Profil Pengguna',
  modules: 'Modul',
  app_settings: 'Pengaturan Aplikasi',
  school_holidays: 'Kalender Libur',
  // Kesiswaan
  siswa: 'Data Siswa',
  siswa_dokumen: 'Dokumen Siswa',
  rombel: 'Rombel / Kelas',
  tahun_ajaran: 'Tahun Ajaran',
  riwayat_siswa: 'Riwayat Kelas Siswa',
  presensi_siswa: 'Presensi Siswa',
  spp_tarif: 'Tarif SPP',
  spp_tagihan: 'Tagihan SPP',
  spp_pembayaran: 'Pembayaran SPP',
  nilai_siswa: 'Nilai Siswa',
  rapor_catatan: 'Catatan Rapor',
  kurikulum_kkm: 'Kurikulum / KKM',
  ppdb_pendaftar: 'Pendaftar PPDB',
  // Akademik / pembelajaran
  mata_pelajaran: 'Mata Pelajaran',
  mapel_pengampu: 'Pengampu Mata Pelajaran',
  penugasan_mengajar: 'Penugasan Mengajar',
  jadwal_pelajaran: 'Jadwal Pelajaran',
  jurnal_kbm: 'Jurnal KBM',
  kalender_akademik: 'Kalender Akademik',
  ekstrakurikuler: 'Ekstrakurikuler',
  ekskul_peserta: 'Peserta Ekstrakurikuler',
  perangkat_ajar: 'Perangkat Ajar',
  // Sarana & prasarana
  aset: 'Aset / Inventaris',
  aset_kategori: 'Kategori Aset',
  aset_klasifikasi: 'Klasifikasi Aset',
  aset_golongan: 'Golongan Aset',
  ruangan: 'Ruangan',
  aset_penggunaan: 'Penggunaan Aset',
  aset_pemeliharaan_log: 'Pemeliharaan Aset',
  aset_penyaluran: 'Penyaluran Aset',
  aset_opname: 'Opname Aset',
  aset_opname_item: 'Item Opname Aset',
  aset_penghapusan: 'Penghapusan Aset',
  aset_penghapusan_item: 'Item Penghapusan Aset',
  barang_habis_pakai: 'Barang Habis Pakai',
  bhp_transaksi: 'Transaksi BHP',
  dka_standar_aset: 'DKA — Standar Aset',
  dka_standar_harga: 'DKA — Standar Harga',
  dka_standar_kebutuhan: 'DKA — Standar Kebutuhan',
  dka_usulan: 'DKA — Usulan Kebutuhan',
  dka_usulan_item: 'DKA — Item Usulan',
  dka_pengadaan_proses: 'DKA — Proses Pengadaan',
  dka_pemeliharaan_item: 'DKA — Item Pemeliharaan',
  // Keuangan
  rkas_anggaran: 'RKAS lama (arsip) — Anggaran',
  rkas_pendapatan_item: 'RKAS lama (arsip) — Pendapatan',
  rkas_belanja_item: 'RKAS lama (arsip) — Belanja',
  buku_kas_transaksi: 'Buku Kas lama (arsip)',
  buku_kas_transaksi_arsip: 'Buku Kas lama (arsip)',
  keu_anggaran: 'Keuangan — RKAS / Anggaran',
  keu_anggaran_belanja: 'Keuangan — Rincian Belanja',
  keu_anggaran_pendapatan: 'Keuangan — Rincian Pendapatan',
  keu_kas: 'Keuangan — Rekening Kas',
  keu_jurnal: 'Keuangan — Jurnal',
  keu_ajuan: 'Keuangan — Pengajuan Belanja',
  keu_tutup: 'Keuangan — Tutup Buku',
  keu_setelan: 'Keuangan — Setelan',
}

const ACTION_BADGE = { INSERT: 'success', UPDATE: 'gold', DELETE: 'danger' }
const ACTION_LABEL = { INSERT: 'Dibuat', UPDATE: 'Diubah', DELETE: 'Dihapus' }

function formatWaktu(ts) {
  if (!ts) return '—'
  return new Date(ts).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' })
}

// Bandingkan old_data vs new_data, kembalikan hanya kolom yang benar-benar
// berubah (mengabaikan kolom teknis seperti id/created_at/updated_at yang
// selalu ikut berubah tapi tidak berarti apa-apa bagi admin yang membaca log).
const IGNORED_KEYS = new Set(['id', 'created_at', 'updated_at'])
function diffFields(oldData, newData) {
  // Selalu kembalikan triple [key, oldVal, newVal] — untuk INSERT oldVal
  // kosong, untuk DELETE newVal kosong, supaya pemanggil tidak perlu tahu
  // aksi apa yang terjadi untuk membaca nilainya dengan benar.
  if (!oldData) return Object.entries(newData || {}).filter(([k]) => !IGNORED_KEYS.has(k)).map(([k, v]) => [k, undefined, v])
  if (!newData) return Object.entries(oldData).filter(([k]) => !IGNORED_KEYS.has(k)).map(([k, v]) => [k, v, undefined])
  const keys = new Set([...Object.keys(oldData), ...Object.keys(newData)])
  const out = []
  keys.forEach((k) => {
    if (IGNORED_KEYS.has(k)) return
    const ov = JSON.stringify(oldData[k])
    const nv = JSON.stringify(newData[k])
    if (ov !== nv) out.push([k, oldData[k], newData[k]])
  })
  return out
}

export default function ActivityLog() {
  const [rows, setRows] = useState([])
  const [loading, setLoading] = useState(true)
  const [tableFilter, setTableFilter] = useState('')
  const [detailRow, setDetailRow] = useState(null)

  const load = useCallback(async () => {
    setLoading(true)
    let query = supabase
      .from('activity_log')
      .select('*, employees(nama)')
      .order('changed_at', { ascending: false })
      .limit(200)
    if (tableFilter) query = query.eq('table_name', tableFilter)
    const { data, error } = await query
    if (error) { alert('Gagal memuat log aktivitas: ' + error.message); setRows([]); setLoading(false); return }
    setRows(data || [])
    setLoading(false)
  }, [tableFilter])

  useEffect(() => { load() }, [load])

  return (
    <div>
      <PageHeader
        title="Log Aktivitas"
        description="Riwayat seluruh perubahan data di aplikasi (ditambah, diubah, dihapus) — lintas modul: Kepegawaian, Kesiswaan, Akademik, Sarpras, Keuangan, dan lainnya. 200 perubahan terbaru."
        actions={
          <Select value={tableFilter} onChange={(e) => setTableFilter(e.target.value)} containerClassName="w-56">
            <option value="">Semua Jenis Data</option>
            {Object.entries(TABLE_LABELS).sort((a, b) => a[1].localeCompare(b[1])).map(([k, label]) => <option key={k} value={k}>{label}</option>)}
          </Select>
        }
      />

      <Card padded={false}>
        <div className="p-5">
          {loading ? (
            <FullPageSpinner />
          ) : rows.length === 0 ? (
            <EmptyState icon={History} title="Belum ada aktivitas tercatat" description="Setiap penambahan, perubahan, dan penghapusan data di seluruh modul aplikasi akan muncul di sini." />
          ) : (
            <Table columns={['Waktu', 'Jenis Data', 'Aksi', 'Pegawai Terkait', 'Diubah Oleh', '']}>
              {rows.map((r) => (
                <Tr key={r.id}>
                  <Td className="whitespace-nowrap text-[var(--color-ink-soft)]">{formatWaktu(r.changed_at)}</Td>
                  <Td className="font-medium text-[var(--color-ink)]">{TABLE_LABELS[r.table_name] || r.table_name}</Td>
                  <Td><Badge color={ACTION_BADGE[r.action] || 'neutral'}>{ACTION_LABEL[r.action] || r.action}</Badge></Td>
                  <Td>{r.employees?.nama || '—'}</Td>
                  <Td className="text-[var(--color-ink-soft)]">{r.changed_by_email || '—'}</Td>
                  <Td className="text-right">
                    <button onClick={() => setDetailRow(r)} className="text-[var(--color-navy)] hover:text-[var(--color-navy-light)]" aria-label="Lihat rincian">
                      <Eye className="h-4 w-4" />
                    </button>
                  </Td>
                </Tr>
              ))}
            </Table>
          )}
        </div>
      </Card>

      <Modal open={!!detailRow} onClose={() => setDetailRow(null)} title="Rincian Perubahan">
        {detailRow && <ActivityDetailBody row={detailRow} />}
      </Modal>
    </div>
  )
}

function ActivityDetailBody({ row }) {
  const fields = diffFields(row.old_data, row.new_data)
  return (
    <div className="flex flex-col gap-4 text-sm">
      <div className="grid grid-cols-2 gap-3 text-xs text-[var(--color-ink-soft)]">
        <div><span className="font-medium text-[var(--color-ink)]">Jenis Data:</span> {TABLE_LABELS[row.table_name] || row.table_name}</div>
        <div><span className="font-medium text-[var(--color-ink)]">Aksi:</span> {ACTION_LABEL[row.action] || row.action}</div>
        <div><span className="font-medium text-[var(--color-ink)]">Waktu:</span> {formatWaktu(row.changed_at)}</div>
        <div><span className="font-medium text-[var(--color-ink)]">Diubah Oleh:</span> {row.changed_by_email || '—'}</div>
        {row.employees?.nama && <div className="col-span-2"><span className="font-medium text-[var(--color-ink)]">Pegawai Terkait:</span> {row.employees.nama}</div>}
      </div>

      {fields.length === 0 ? (
        <p className="text-[var(--color-ink-soft)]">Tidak ada kolom yang berubah (hanya kolom teknis seperti id/waktu).</p>
      ) : (
        <div className="flex flex-col gap-2">
          {fields.map(([key, oldVal, newVal]) => (
            <div key={key} className="rounded-md border border-[var(--color-border)] p-2.5">
              <p className="text-xs font-medium text-[var(--color-ink-soft)]">{key}</p>
              {row.action === 'UPDATE' ? (
                <p className="mt-0.5">
                  <span className="text-[var(--color-danger)] line-through">{String(oldVal ?? '—')}</span>
                  {' → '}
                  <span className="font-medium text-[var(--color-success)]">{String(newVal ?? '—')}</span>
                </p>
              ) : (
                <p className="mt-0.5 text-[var(--color-ink)]">{String((row.action === 'DELETE' ? oldVal : newVal) ?? '—')}</p>
              )}

            </div>
          ))}
        </div>
      )}
    </div>
  )
}
