import { Fragment, useEffect, useState, useSyncExternalStore } from 'react'
import type { ReactNode } from 'react'
import { ApiError } from '../features/auth/registrationApi'
import {
  ensureWorkspaceSession, getWorkspaceSession, hasActiveStay, hasEndedStay, hasPendingApplication,
  subscribeWorkspaceSession,
} from './workspaceSession'
import type { WorkspaceSession } from './workspaceSession'

export type WorkspaceKind = 'account' | 'admin' | 'resident' | 'resident-billing' | 'guard' | 'technician'

function workspaceRedirect({ account, applications }: WorkspaceSession, kind: WorkspaceKind, route: string) {
  const owner = account.role === 'OWNER'
  if (account.role === 'GUARD' && kind !== 'guard') return '#/guard/logbook'
  if (account.role === 'TECHNICIAN' && kind !== 'technician') return '#/technician/jobs'
  if (kind === 'guard' && account.role !== 'GUARD') return owner ? '#/admin/logbook' : '#/account/status'
  if (kind === 'technician' && account.role !== 'TECHNICIAN') return owner ? '#/admin/maintenance' : '#/account/status'
  if (kind === 'admin' && !owner) return '#/account/status'

  const activeStay = hasActiveStay(applications)
  const endedStay = hasEndedStay(applications)
  if (kind === 'account' && !owner && route.split('?')[0] === '#/account/status') {
    if (activeStay) return '#/resident/dashboard'
    if (endedStay && !hasPendingApplication(applications)) return '#/resident/payments'
  }
  if (kind === 'resident' || kind === 'resident-billing') {
    if (owner) return '#/admin/dashboard'
    if (!activeStay && !(kind === 'resident-billing' && endedStay)) {
      return endedStay ? '#/resident/payments' : '#/account/status'
    }
  }
  return null
}

export default function WorkspaceGate({ kind, route, children }: { kind: WorkspaceKind; route: string; children: ReactNode }) {
  const workspace = useSyncExternalStore(subscribeWorkspaceSession, getWorkspaceSession)
  const [checked, setChecked] = useState(false)
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  const redirect = workspace
    ? workspaceRedirect(workspace, kind, route)
    : checked && !error && kind !== 'account' ? '#/login' : null

  useEffect(() => {
    if (redirect) window.location.replace(redirect)
  }, [redirect])

  useEffect(() => {
    let active = true
    const check = () => {
      ensureWorkspaceSession().then(() => {
        if (active) { setChecked(true); setError('') }
      }).catch(error => {
        if (!active) return
        setChecked(true)
        setError(error instanceof ApiError && error.status === 401
          ? ''
          : error instanceof Error ? error.message : 'Could not refresh your workspace.')
      })
    }
    check()
    window.addEventListener('focus', check)
    return () => {
      active = false
      window.removeEventListener('focus', check)
    }
  }, [attempt])

  function retry() {
    setError('')
    setChecked(false)
    setAttempt(value => value + 1)
  }

  if (redirect || (!workspace && !checked)) return <main className="onboarding-loading" role="status">Loading your workspace…</main>
  if (error && !workspace) return <main className="registration-shell">
    <p role="alert">{error}</p>
    <button type="button" className="admin-secondary" onClick={retry}>Try again</button>
    <a href="#/login">Back to sign in</a>
  </main>
  return <>
    {error && <aside className="ux-status" data-tone="warning" role="status">
      {error} <button type="button" className="admin-secondary" onClick={retry}>Retry refresh</button>
    </aside>}
    <Fragment key={workspace?.account.id ?? 'signed-out'}>{children}</Fragment>
  </>
}
