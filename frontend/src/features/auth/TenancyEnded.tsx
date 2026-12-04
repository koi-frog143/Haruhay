import { useEffect, useRef, useState } from 'react'
import { getWorkspaceSession, latestEndedStay, signOutWorkspace } from '../../app/workspaceSession'
import { useWorkspaceData } from '../../shared/workspaceStore'
import { PublicHeader } from './PublicHeader'
import './TenancyEnded.css'

const effectiveDate = new Intl.DateTimeFormat('en-PH', { timeZone: 'Asia/Manila', dateStyle: 'long' })

export default function TenancyEnded() {
  const workspace = useWorkspaceData(getWorkspaceSession)
  const stay = workspace && latestEndedStay(workspace.applications)
  const heading = useRef<HTMLHeadingElement>(null)
  const [signingOut, setSigningOut] = useState(false)
  const [error, setError] = useState('')
  const ended = stay?.tenancy_ended_at ? new Date(stay.tenancy_ended_at) : undefined
  const endedOn = ended && Number.isFinite(ended.getTime()) ? effectiveDate.format(ended) : ''

  useEffect(() => {
    document.title = 'Tenancy terminated | Haruhay'
    heading.current?.focus({ preventScroll: true })
  }, [])

  async function signOut() {
    setSigningOut(true)
    setError('')
    try { await signOutWorkspace() }
    catch {
      setError('Could not sign out. Check your connection and try again.')
      setSigningOut(false)
    }
  }

  return <div className="tenancy-ended-page">
    <PublicHeader page="tenancy-ended" />
    <main className="tenancy-ended-card" aria-labelledby="tenancy-ended-title">
      <h1 id="tenancy-ended-title" ref={heading} tabIndex={-1}>Tenancy terminated</h1>
      <p>Resident services and billing are closed for this stay.</p>
      {(stay?.property_name || stay?.room_label || endedOn) && <dl className="tenancy-ended-facts">
        {stay?.property_name && <div><dt>Property</dt><dd>{stay.property_name}</dd></div>}
        {stay?.room_label && <div><dt>Room</dt><dd>{stay.room_label}</dd></div>}
        {endedOn && <div><dt>Effective date</dt><dd><time dateTime={stay?.tenancy_ended_at || undefined}>{endedOn}</time></dd></div>}
      </dl>}
      <p>Contact the property owner about final billing or copies of your records.</p>
      {error && <p className="ux-status" data-tone="error" role="alert">{error}</p>}
      <button className="admin-primary" type="button" disabled={signingOut} onClick={() => void signOut()}>
        {signingOut ? 'Signing out…' : 'Sign out'}
      </button>
    </main>
  </div>
}
