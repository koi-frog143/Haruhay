import { useState } from 'react'
import ResidentDialog from '../../shared/ResidentDialog'
import { getResidents } from './residentsData'
import type { ResidentRecord } from './residentsData'
import { getSettings } from '../settings/settingsData'
import { readWorkspaceValue, saveWorkspaceValue } from '../../shared/workspaceStore'
export type ResidentFilters = { name: string; room: string; status: string }
export function ResidentFilterDialog({ initial, onClose, onApply }: { initial: ResidentFilters; onClose: () => void; onApply: (filters: ResidentFilters) => void }) {
  return <ResidentDialog title="Filter residents" eyebrow="RESIDENT DIRECTORY" onClose={onClose}><form className="admin-form" onSubmit={event => { event.preventDefault(); const data = new FormData(event.currentTarget); onApply({ name: String(data.get('name') ?? '').trim(), room: String(data.get('room') ?? ''), status: String(data.get('status') ?? '') }) }}><div className="dialog-body"><p>Refine results by room, status or resident name.</p><label>Resident name<input name="name" defaultValue={initial.name} maxLength={100} /></label><label>Room<select name="room" defaultValue={initial.room}><option value="">All rooms</option>{getSettings().property.rooms.map(room => <option key={room}>{room}</option>)}</select></label><label>Status<select name="status" defaultValue={initial.status}><option value="">All statuses</option><option>Active</option><option>Inactive</option></select></label></div><button className="dialog-primary">Apply filters</button><button className="dialog-secondary" type="button" onClick={() => onApply({ name: '', room: '', status: '' })}>Reset filters</button></form></ResidentDialog>
}
export function ContactResidentDialog({ resident, onClose }: { resident: ResidentRecord; onClose: () => void }) {
  const key = `haruhay-contact-draft-${resident.id}`
  const [draft, setDraft] = useState(() => readWorkspaceValue<string>(key, '', (value): value is string => typeof value === 'string'))
  const [error, setError] = useState('')
  const [saved, setSaved] = useState(false)
  return <ResidentDialog title="Contact resident" eyebrow="COMMUNICATIONS" onClose={onClose}><form className="admin-form" onSubmit={event => { event.preventDefault(); try { if (!draft.trim()) throw new Error('Write a message before saving a draft.'); if (!getResidents().some(row => row.id === resident.id)) throw new Error('Resident not found.'); saveWorkspaceValue(key, draft.trim()); setSaved(true); setError('') } catch (error) { setError(error instanceof Error ? error.message : 'Could not save this draft.') } }}><div className="dialog-body"><p><strong>{resident.fullName}</strong><br />{resident.email}<br />{resident.mobile}</p><p>Use the contact details below or save a message draft in this browser.</p><label>Message draft<textarea maxLength={1000} value={draft} onChange={event => { setDraft(event.target.value); setSaved(false) }} required /></label>{saved && <p role="status">Draft saved locally. No message was sent.</p>}</div>{error && <p className="admin-error" role="alert">{error}</p>}<button className="dialog-primary">Save draft</button><button type="button" className="dialog-secondary" onClick={onClose}>Close</button></form></ResidentDialog>
}
