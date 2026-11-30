import { useState, useSyncExternalStore } from 'react'
import AdminLayout from '../owner/AdminLayout'
import { AdminHeading } from '../owner/AdminUI'
import { getWorkspaceSession, subscribeWorkspaceSession } from '../../app/workspaceSession'
import LiveReportDialog from '../reports/LiveReportDialog'
import LivePropertySettings from './LivePropertySettings'

export type SettingsKind = 'property' | 'staff' | 'billing' | 'notifications' | 'security' | 'reports'
const sections: Array<{ kind: SettingsKind; title: string; description: string; eyebrow: string }> = [
  { kind: 'property', title: 'Property setup', description: 'Contact, amenities and house rules', eyebrow: 'PROPERTY ADMINISTRATION' },
  { kind: 'staff', title: 'Staff & permissions', description: 'Staff assignments and visitor review access', eyebrow: 'PROPERTY ADMINISTRATION' },
  { kind: 'billing', title: 'Monthly billing rules', description: 'Due dates, grace periods and automatic posting', eyebrow: 'FINANCE CONFIGURATION' },
  { kind: 'notifications', title: 'Notification preferences', description: 'Updates in the property’s resident inbox', eyebrow: 'PROPERTY ADMINISTRATION' },
  { kind: 'security', title: 'Security & records', description: 'Safeguards and audit history', eyebrow: 'SECURITY MANAGEMENT' },
  { kind: 'reports', title: 'Export & reports', description: 'Preview and export saved records', eyebrow: 'REPORTING TOOLS' },
]
type SettingsDialogProps = { kind: SettingsKind; initialProperty?: string; onClose: () => void; onSaved: (message: string) => void }

export function SettingsDialog(props: SettingsDialogProps) {
  if (props.kind === 'reports') return <LiveReportDialog initialProperty={props.initialProperty} onClose={props.onClose} onDownload={props.onSaved} />
  const { title, eyebrow } = sections.find(section => section.kind === props.kind)!
  return <LivePropertySettings {...props} kind={props.kind} title={title} eyebrow={eyebrow} />
}
export default function AdminSettings() {
  const workspace = useSyncExternalStore(subscribeWorkspaceSession, getWorkspaceSession)
  const properties = workspace?.properties.filter(property => !property.sample) ?? []
  const [selectedProperty, setSelectedProperty] = useState('')
  const property = properties.find(record => record.id === selectedProperty) ?? properties[0]
  const [dialog, setDialog] = useState<SettingsKind | null>(null)
  const [notice, setNotice] = useState('')
  return <AdminLayout active="Settings" node="18:2872" notice={notice} onDismissNotice={() => setNotice('')}>
    <div data-design-node="199:1046">
      <AdminHeading eyebrow={property ? property.name + ' · Owner workspace' : 'Owner workspace'} title="Settings & permissions" description="Manage defaults and permissions for your property." />
      {property ? <label className="editorial-settings-property">Property
        <select value={property.id} onChange={event => setSelectedProperty(event.target.value)}>
          {properties.map(record => <option key={record.id} value={record.id}>{record.name}</option>)}
        </select>
      </label> : <p className="ux-status"><a href="#/admin/property">Add a property</a> to manage its settings.</p>}
      <div className="admin-settings-grid">
        {sections.map(section => <section className="admin-panel admin-setting-card" key={section.kind}>
          <h2>{section.title}</h2><p>{section.description}</p>
          <button className="admin-secondary" onClick={() => setDialog(section.kind)} aria-label={`Manage ${section.title}`}>Open</button>
        </section>)}
      </div>
    </div>
    {dialog && <SettingsDialog initialProperty={property?.id} kind={dialog} onClose={() => setDialog(null)} onSaved={message => { setDialog(null); setNotice(message) }} />}
  </AdminLayout>
}
