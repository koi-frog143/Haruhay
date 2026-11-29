import { useState } from 'react'
import AdminLayout from '../owner/AdminLayout'
import { AdminHeading, AdminIcon } from '../owner/AdminUI'
import LiveReportDialog from '../reports/LiveReportDialog'
import LivePropertySettings from './LivePropertySettings'

export type SettingsKind = 'property' | 'staff' | 'billing' | 'notifications' | 'security' | 'reports'
const sections: Array<{ kind: SettingsKind; title: string; description: string; icon: string; eyebrow: string }> = [
  { kind: 'property', title: 'Property setup', description: 'Rooms, amenities, rules and contact details', icon: 'imgIconBuilding', eyebrow: 'PROPERTY ADMINISTRATION' },
  { kind: 'staff', title: 'Staff & permissions', description: 'Staff assignments and authorized access', icon: 'imgIconUsers1', eyebrow: 'PROPERTY ADMINISTRATION' },
  { kind: 'billing', title: 'Monthly billing rules', description: 'Default due dates and grace periods', icon: 'imgIconCalendar', eyebrow: 'FINANCE CONFIGURATION' },
  { kind: 'notifications', title: 'Notification preferences', description: 'Updates that appear in the resident inbox', icon: 'imgIconBell1', eyebrow: 'PROPERTY ADMINISTRATION' },
  { kind: 'security', title: 'Security & records', description: 'Access logs, privacy and data retention', icon: 'imgIconShield1', eyebrow: 'SECURITY MANAGEMENT' },
  { kind: 'reports', title: 'Export & reports', description: 'Resident, payment and visitor summaries', icon: 'imgIconDownload', eyebrow: 'REPORTING TOOLS' },
]
type SettingsDialogProps = { kind: SettingsKind; onClose: () => void; onSaved: (message: string) => void }

export function SettingsDialog(props: SettingsDialogProps) {
  if (props.kind === 'reports') return <LiveReportDialog onClose={props.onClose} onDownload={props.onSaved} />
  const { title, eyebrow } = sections.find(section => section.kind === props.kind)!
  return <LivePropertySettings {...props} kind={props.kind} title={title} eyebrow={eyebrow} />
}
export default function AdminSettings() {
  const [dialog, setDialog] = useState<SettingsKind | null>(null)
  const [notice, setNotice] = useState('')
  return <AdminLayout active="Settings" node="18:2872" notice={notice} onDismissNotice={() => setNotice('')}><AdminHeading eyebrow="PROPERTY ADMINISTRATION" title="Settings & permissions" description="Configure Haruhay to keep your house organized and secure." /><div className="admin-settings-grid">{sections.map(section => <section className="admin-panel admin-setting-card" key={section.kind}><span><AdminIcon node="18:2872" name={section.icon} /></span><div><h2>{section.title}</h2><p>{section.description}</p><button className="admin-secondary" onClick={() => setDialog(section.kind)} aria-label={`Manage ${section.title}`}>Manage</button></div></section>)}</div>{dialog && <SettingsDialog kind={dialog} onClose={() => setDialog(null)} onSaved={message => { setDialog(null); setNotice(message) }} />}</AdminLayout>
}
