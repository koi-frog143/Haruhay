import type { ReactNode } from 'react'
import AdminLayout from '../owner/AdminLayout'
import ResidentLayout from '../resident/ResidentLayout'

export default function HoldingWorkspace({ admin, notice, onNotice, onDismissNotice, children }: { admin: boolean; notice: string; onNotice: (message: string) => void; onDismissNotice: () => void; children: ReactNode }) {
  return admin ? <AdminLayout active="Holding station" node="18:2419" notice={notice} onDismissNotice={onDismissNotice}>{children}</AdminLayout> : <ResidentLayout activeSection="Holding station" breadcrumb="Holding station" notice={notice} onNotice={onNotice} onDismissNotice={onDismissNotice}>{children}</ResidentLayout>
}
