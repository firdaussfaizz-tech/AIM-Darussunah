import { Navigate, useLocation } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { FullPageSpinner, EmptyState } from './ui'
import { ShieldAlert } from 'lucide-react'

// butuhPeran (default true): akun yang BELUM punya peran (login pertama, selain
// Yayasan) diarahkan ke Pengaturan Akun untuk memilih unit & peran, lalu
// menunggu persetujuan Yayasan. Halaman Pengaturan Akun sendiri memakai
// butuhPeran={false}.
export function RequireAuth({ children, butuhPeran = true }) {
  const { session, loading, roles } = useAuth()
  const location = useLocation()
  if (loading) return <FullPageSpinner />
  if (!session) return <Navigate to="/login" replace state={{ from: location.pathname }} />
  if (butuhPeran && roles.length === 0) return <Navigate to="/pengaturan-akun" replace />
  if (!butuhPeran && roles.length > 0) return <Navigate to="/akun" replace />
  return children
}

// Gerbang rute "akses penuh". Secara default hanya Admin Yayasan/HR
// (hasFullAccess). Namun bila diberi prop `modul`, gerbang ini menjadi
// SADAR-MATRIKS (aditif): peran mana pun yang dicentang `<modul>:lihat` di
// Pengguna & Peran juga boleh masuk — konsisten dengan tampilnya menu di
// Sidebar (lihat Layout.navGroupsFor: fullOf). Fallback ke peran lama bila
// RPC izin (my_permissions) belum siap pada DB lama. Penegakan data tetap
// di RLS tiap tabel.
export function RequireFullAccess({ children, modul }) {
  const { hasFullAccess, can, permsReady, loading } = useAuth()
  if (loading) return <FullPageSpinner />
  const boleh = hasFullAccess || (modul ? permsReady && can(modul, 'lihat') : false)
  if (!boleh) {
    return (
      <EmptyState
        icon={ShieldAlert}
        title="Akses terbatas"
        description="Halaman ini hanya dapat diakses oleh Admin Yayasan atau HR, atau peran yang diberi izin modul ini lewat Pengguna & Peran."
      />
    )
  }
  return children
}
