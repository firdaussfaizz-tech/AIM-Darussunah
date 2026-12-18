// Komponen & utilitas bersama halaman Manajemen Keuangan.
import { useEffect, useState } from 'react'
import { supabase } from '../../lib/supabaseClient'
import { Button, Modal, Select } from '../../components/ui'

// Unit yang boleh dilihat pengguna + pemilihan unit aktif.
// canSeeAllUnits = Yayasan / Bendahara (RLS: is_yayasan_admin() or is_bendahara()).
export function useUnitFilter(canSeeAllUnits, mySchools) {
  const [schools, setSchools] = useState([])
  const [schoolId, setSchoolId] = useState(canSeeAllUnits ? '' : (mySchools[0]?.id || ''))
  useEffect(() => {
    if (canSeeAllUnits) {
      supabase.from('schools').select('id, nama, jenjang').order('jenjang').then(({ data }) => setSchools(data || []))
    } else {
      setSchools(mySchools)
      if (!schoolId && mySchools.length) setSchoolId(mySchools[0].id)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canSeeAllUnits])
  return { schools, schoolId, setSchoolId }
}

export const unitToSchoolId = (u) => (u === 'YYS' || u === '' ? null : u)
export const hariIniISO = () => new Date().toISOString().slice(0, 10)
export const bulanIniISO = () => new Date().toISOString().slice(0, 7)
export const errMsg = (err) => (err?.message || String(err || '')).replace(/^.*0001: /, '')

// Pilihan unit: '' = semua unit (konsolidasi, hanya Yayasan/Bendahara), 'YYS' = Yayasan pusat.
export function UnitSelect({ value, onChange, schools, canSeeAllUnits, allowAll = true, allowYayasan = true, label = 'Unit', className = 'w-56' }) {
  return (
    <Select label={label} containerClassName={className} value={value} onChange={(e) => onChange(e.target.value)}>
      {canSeeAllUnits && allowAll && <option value="">Semua unit (konsolidasi)</option>}
      {canSeeAllUnits && !allowAll && <option value="">— Pilih unit —</option>}
      {(schools || []).map((s) => <option key={s.id} value={s.id}>{s.jenjang} — {s.nama}</option>)}
      {canSeeAllUnits && allowYayasan && <option value="YYS">Yayasan (pusat)</option>}
    </Select>
  )
}

// Parameter RPC laporan dari pilihan unit.
export const unitParams = (unit) => (unit === '' ? { p_school: null, p_semua: true } : { p_school: unitToSchoolId(unit), p_semua: false })

export function ModalShell({ title, onClose, children, onSubmit, saving, error, submitLabel = 'Simpan', width = 'max-w-xl' }) {
  return (
    <Modal open onClose={onClose} title={title} width={width}>
      <div className="flex flex-col gap-3">
        {children}
        {error && <p className="text-sm text-[var(--color-danger)]">{error}</p>}
        <div className="flex justify-end gap-2"><Button variant="outline" onClick={onClose}>Batal</Button><Button onClick={onSubmit} disabled={saving}>{saving ? 'Menyimpan…' : submitLabel}</Button></div>
      </div>
    </Modal>
  )
}

export function Pesan({ error, info }) {
  if (error) return <p className="rounded-md bg-[var(--color-danger-soft)] px-3 py-2 text-sm text-[var(--color-danger)]">{error}</p>
  if (info) return <p className="rounded-md bg-[var(--color-navy-50)] px-3 py-2 text-sm text-[var(--color-ink)]">{info}</p>
  return null
}

// Cetak isi sebuah elemen (laporan) di jendela baru dengan kop sederhana.
export function cetakElemen(id, judul, subjudul = '') {
  const el = document.getElementById(id)
  if (!el) return
  const w = window.open('', '_blank', 'width=1000,height=800')
  if (!w) return
  w.document.write(`<!DOCTYPE html><html><head><meta charset="utf-8"><title>${judul}</title>
<style>
 body{font-family:Arial,Helvetica,sans-serif;font-size:11px;color:#111;margin:24px}
 h1{font-size:15px;margin:0} h2{font-size:12px;margin:2px 0 12px;font-weight:normal;color:#444}
 table{width:100%;border-collapse:collapse;margin:6px 0 14px} th,td{border:1px solid #999;padding:4px 6px;text-align:left;vertical-align:top}
 th{background:#eee} .num,td:has(> .num){text-align:right} button,.no-print{display:none!important}
 .kop{border-bottom:2px solid #000;margin-bottom:10px;padding-bottom:6px}
 .ttd{display:flex;justify-content:space-between;margin-top:36px} .ttd div{width:40%;text-align:center}
</style></head><body>
<div class="kop"><h1>YAYASAN PENDIDIKAN ISLAM DARUSSUNAH CIBARUSAH</h1><h2>${judul}${subjudul ? ' — ' + subjudul : ''}</h2></div>
${el.innerHTML}
</body></html>`)
  w.document.close()
  w.focus()
  setTimeout(() => w.print(), 300)
}

// Unduh tabel sebagai CSV (pemisah ; agar terbaca Excel lokal Indonesia).
export function unduhCSV(nama, header, rows) {
  const esc = (v) => { const t = v === null || v === undefined ? '' : String(v); return /[;"\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t }
  const csv = [header, ...rows].map((r) => r.map(esc).join(';')).join('\n')
  const blob = new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = `${nama.replace(/[^A-Za-z0-9 _.-]/g, '').trim() || 'laporan'}.csv`
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}
