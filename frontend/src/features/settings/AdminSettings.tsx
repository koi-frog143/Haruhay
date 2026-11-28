import { useState } from 'react'
import ResidentDialog from '../../shared/ResidentDialog'
import AdminLayout from '../owner/AdminLayout'
import { AdminHeading, AdminIcon } from '../owner/AdminUI'
import { getSettings, saveSettings, staffPermissions } from './settingsData'
import type { PropertySettings, StaffMember } from './settingsData'
import { getResidents } from '../owner/residentsData'
import { downloadCsv, manilaInputDate } from '../../shared/previewStore'
import { reportRows } from '../reports/adminReports'
import type { ReportKind } from '../reports/adminReports'
import LiveReportDialog from '../reports/LiveReportDialog'
import LivePropertySettings from './LivePropertySettings'
import { isLiveWorkspace } from '../../app/workspaceSession'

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
  if (isLiveWorkspace()) {
    if (props.kind === 'reports') return <LiveReportDialog onClose={props.onClose} onDownload={props.onSaved} />
    const { title, eyebrow } = sections.find(section => section.kind === props.kind)!
    return <LivePropertySettings {...props} kind={props.kind} title={title} eyebrow={eyebrow} />
  }
  return <LocalSettingsDialog {...props} />
}

function LocalSettingsDialog({ kind, onClose, onSaved }: SettingsDialogProps) {
  const section = sections.find(item => item.kind === kind)!
  const [draft, setDraft] = useState(() => structuredClone(getSettings()))
  const [error, setError] = useState('')
  const [report, setReport] = useState<ReportKind>('Payments')
  const [start, setStart] = useState('2026-01-01')
  const [end, setEnd] = useState(() => manilaInputDate().slice(0, 10))
  const validRange = !!start && !!end && start <= end
  const rows = validRange ? reportRows(report, start, end) : [[]]
  function staffUpdate(index: number, values: Partial<StaffMember>) { setDraft({ ...draft, staff: draft.staff.map((member, i) => i === index ? { ...member, ...values } : member) }) }
  return <ResidentDialog title={section.title} eyebrow={section.eyebrow} onClose={onClose}><form className="admin-form" onSubmit={event => {
    event.preventDefault()
    try {
      if (kind === 'reports') { if (!validRange || rows.length <= 1) throw new Error('Choose a date range containing records.'); downloadCsv(`haruhay-${report.toLowerCase().replaceAll(' ', '-')}-${start}-to-${end}.csv`, rows); onSaved('Report downloaded as CSV.'); return }
      const current = getSettings()
      let next: PropertySettings
      if (kind === 'property') {
        const assigned = getResidents().map(resident => resident.room)
        if (assigned.some(room => !draft.property.rooms.includes(room))) throw new Error('Keep rooms that are assigned to residents. Move the residents before removing a room.')
        next = { ...current, property: draft.property }
      } else next = { ...current, [kind]: draft[kind] }
      saveSettings(next)
      onSaved(`${section.title} saved locally.`)
    } catch (error) { setError(error instanceof Error ? error.message : 'Could not save these settings.') }
  }}><div className="dialog-body">
    {kind === 'property' && <><p>Manage room inventory, amenities and house rules. This preview supports one active resident per room.</p><label>Property name<input value={draft.property.name} onChange={event => setDraft({ ...draft, property: { ...draft.property, name: event.target.value } })} maxLength={120} required /></label><label>Contact details<input value={draft.property.contact} onChange={event => setDraft({ ...draft, property: { ...draft.property, contact: event.target.value } })} maxLength={200} required /></label><label>Rooms (one number per line)<textarea value={draft.property.rooms.join('\n')} onChange={event => setDraft({ ...draft, property: { ...draft.property, rooms: event.target.value.split('\n') } })} onBlur={() => setDraft({ ...draft, property: { ...draft.property, rooms: draft.property.rooms.map(room => room.trim()).filter(Boolean) } })} required /></label><label>Amenities<textarea value={draft.property.amenities} onChange={event => setDraft({ ...draft, property: { ...draft.property, amenities: event.target.value } })} maxLength={1000} /></label><label>House rules<textarea value={draft.property.rules} onChange={event => setDraft({ ...draft, property: { ...draft.property, rules: event.target.value } })} maxLength={2000} /></label></>}
    {kind === 'staff' && <><p>Configure local staff roles and permission flags. These are preview records; server authorization is not enforced.</p>{draft.staff.map((member, index) => <fieldset className="admin-panel" key={member.id}><legend>Staff member {index + 1}</legend><label>Name<input value={member.name} required maxLength={100} onChange={event => staffUpdate(index, { name: event.target.value })} /></label><label>Role<select value={member.role} onChange={event => staffUpdate(index, { role: event.target.value as StaffMember['role'] })}><option>Administrator</option><option>Front desk</option><option>Technician</option></select></label><label className="admin-check"><input type="checkbox" checked={member.active} onChange={event => staffUpdate(index, { active: event.target.checked })} />Active staff record</label><fieldset><legend>Permissions (preview)</legend>{staffPermissions.map(permission => <label className="admin-check" key={permission}><input type="checkbox" checked={member.permissions.includes(permission)} onChange={event => staffUpdate(index, { permissions: event.target.checked ? [...member.permissions, permission] : member.permissions.filter(value => value !== permission) })} />{permission}</label>)}</fieldset></fieldset>)}<button type="button" className="admin-secondary" onClick={() => setDraft({ ...draft, staff: [...draft.staff, { id: crypto.randomUUID(), name: '', role: 'Front desk', active: true, permissions: ['Visitors', 'Holding station'] }] })}>Add staff member</button></>}
    {kind === 'billing' && <><p>Manage rates for the selected preview billing period. Historical payment amounts are preserved.</p><label>Billing period<input type="month" value={draft.billing.period} required onChange={event => setDraft({ ...draft, billing: { ...draft.billing, period: event.target.value } })} /></label><label>Monthly rent (PHP)<input type="number" min="0" max="1000000" step="0.01" value={draft.billing.rent} required onChange={event => setDraft({ ...draft, billing: { ...draft.billing, rent: Number(event.target.value) } })} /></label><label>Monthly utilities (PHP)<input type="number" min="0" max="1000000" step="0.01" value={draft.billing.utilities} required onChange={event => setDraft({ ...draft, billing: { ...draft.billing, utilities: Number(event.target.value) } })} /></label><label>Due day (1–28)<input type="number" min="1" max="28" value={draft.billing.dueDay} required onChange={event => setDraft({ ...draft, billing: { ...draft.billing, dueDay: Number(event.target.value) } })} /></label><label>Grace period (days)<input type="number" min="0" max="30" value={draft.billing.graceDays} required onChange={event => setDraft({ ...draft, billing: { ...draft.billing, graceDays: Number(event.target.value) } })} /></label></>}
    {kind === 'notifications' && <><p>Choose which local reminder categories are available to residents. Each resident can also disable their own categories.</p>{(['payments', 'maintenance', 'announcements'] as const).map(key => <label className="admin-check" key={key}><input type="checkbox" checked={draft.notifications[key]} onChange={event => setDraft({ ...draft, notifications: { ...draft.notifications, [key]: event.target.checked } })} />{key === 'payments' ? 'Payment reminders' : key === 'maintenance' ? 'Maintenance updates' : 'Community announcements'}</label>)}<label>Preferred delivery channel<select value={draft.notifications.channel} onChange={event => setDraft({ ...draft, notifications: { ...draft.notifications, channel: event.target.value as PropertySettings['notifications']['channel'] } })}><option>In-app</option><option>In-app and email</option></select></label><p>Email delivery is not connected. This preference does not send any messages.</p></>}
    {kind === 'security' && <><p>Review local access-policy preferences. These settings do not enforce server permissions or automatically delete records.</p><label>Record retention policy (days)<input type="number" min="1" max="3650" value={draft.security.retentionDays} required onChange={event => setDraft({ ...draft, security: { ...draft.security, retentionDays: Number(event.target.value) } })} /></label><label className="admin-check"><input type="checkbox" checked={draft.security.logChanges} onChange={event => setDraft({ ...draft, security: { ...draft.security, logChanges: event.target.checked } })} />Keep a change log (policy preference)</label><label className="admin-check"><input type="checkbox" checked={draft.security.requireIdentity} onChange={event => setDraft({ ...draft, security: { ...draft.security, requireIdentity: event.target.checked } })} />Require identity checks in the planned access policy</label><p>Holding Station release verification remains mandatory regardless of this policy preference.</p></>}
    {kind === 'reports' && <><p>Generate CSV spreadsheets from the current local records. These are not official receipts or PDF documents.</p><label>Report<select value={report} onChange={event => setReport(event.target.value as ReportKind)}>{['Residents', 'Visitors', 'Payments', 'Maintenance', 'Holding station'].map(value => <option key={value}>{value}</option>)}</select></label><label>From<input type="date" value={start} onChange={event => setStart(event.target.value)} required /></label><label>Through<input type="date" value={end} min={start} onChange={event => setEnd(event.target.value)} required /></label><p role="status">{validRange ? `${Math.max(0, rows.length - 1)} matching records` : 'Choose a valid date range.'}</p><p>Dates refer to move-in, visit arrival/check-in, payment, ticket submission or package receipt, depending on the selected report.</p></>}
    </div>{error && <p role="alert" className="admin-error">{error}</p>}<button className="dialog-primary" disabled={kind === 'reports' && (!validRange || rows.length <= 1)}>{kind === 'reports' ? 'Download CSV report' : 'Save settings (preview)'}</button></form></ResidentDialog>
}
export default function AdminSettings() {
  const [dialog, setDialog] = useState<SettingsKind | null>(null)
  const [notice, setNotice] = useState('')
  return <AdminLayout active="Settings" node="18:2872" notice={notice} onDismissNotice={() => setNotice('')}><AdminHeading eyebrow="PROPERTY ADMINISTRATION" title="Settings & permissions" description="Configure Haruhay to keep your house organized and secure." /><div className="admin-settings-grid">{sections.map(section => <section className="admin-panel admin-setting-card" key={section.kind}><span><AdminIcon node="18:2872" name={section.icon} /></span><div><h2>{section.title}</h2><p>{section.description}</p><button className="admin-secondary" onClick={() => setDialog(section.kind)} aria-label={`Manage ${section.title}`}>Manage</button></div></section>)}</div>{dialog && <SettingsDialog kind={dialog} onClose={() => setDialog(null)} onSaved={message => { setDialog(null); setNotice(message) }} />}</AdminLayout>
}
