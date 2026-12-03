import LoadingSkeleton from '../../shared/LoadingSkeleton'
import { useEffect, useState } from 'react'
import ResidentDialog from '../../shared/ResidentDialog'
import { api } from '../auth/registrationApi'

export default function VisitorApprovalSettings({ property, onClose, onSaved }: {
  property: string
  onClose: () => void
  onSaved: () => void
}) {
  const [required, setRequired] = useState<boolean>()
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  const [busy, setBusy] = useState(false)
  const path = '/logbook/properties/' + encodeURIComponent(property) + '/policy'
  useEffect(() => {
    let active = true
    api<{ requireApproval: boolean }>(path).then(policy => {
      if (active) setRequired(policy.requireApproval)
    }).catch(failure => { if (active) setError(failure.message) })
    return () => { active = false }
  }, [path, attempt])

  return <ResidentDialog title="Visitor approval settings" onClose={onClose} busy={busy} footerNote="">
    <p>Choose how new resident invitations work at this property. Invitations already in the queue still need review.</p>
    {error && <p role="alert">{error}</p>}
    {required === undefined
      ? error ? <button className="admin-secondary" onClick={() => { setError(''); setAttempt(count => count + 1) }}>Retry</button> : <LoadingSkeleton variant="detail" label="Loading visitor settings" />
      : <form className="visitor-form" onSubmit={async event => {
        event.preventDefault()
        setBusy(true); setError('')
        try { await api(path, { requireApproval: required }, 'PUT'); onSaved() }
        catch (failure) { setError(failure instanceof Error ? failure.message : 'Could not save visitor settings.') }
        finally { setBusy(false) }
      }}>
        <label className="visitor-check"><input type="checkbox" checked={required} disabled={busy}
          onChange={event => setRequired(event.target.checked)} />Require visitor approval</label>
        <p>{required ? 'Staff review new visitor invitations before a guest can use the pass.' : 'Residents can share passes immediately. Guards verify ID before admitting the guest.'}</p>
        <button className="admin-primary" disabled={busy}>Save visitor settings</button>
      </form>}
  </ResidentDialog>
}
