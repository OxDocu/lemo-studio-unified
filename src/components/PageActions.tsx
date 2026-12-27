import type { ReactNode } from 'react'

interface PageActionsProps {
  action: ReactNode
}

/**
 * Tombol aksi di atas panel kerja halaman.
 * Judul halaman sudah tampil di breadcrumb/sidebar, jadi tidak diulang
 * sebagai teks header besar di dalam halaman.
 */
export function PageActions({ action }: PageActionsProps) {
  return <div className="page-actions">{action}</div>
}
