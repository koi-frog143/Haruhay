import { Fragment, useEffect, useState, useSyncExternalStore } from 'react'
import type { ReactNode } from 'react'
import { ApiError } from '../features/auth/registrationApi'
import {
  ensureWorkspaceSession, getWorkspaceSession, hasActiveStay, recheckResidentAccess, residentAccessKey,
  subscribeWorkspaceSession, tenancyEndedRoute, workspaceHome,
} from './workspaceSession'
import type { WorkspaceSession } from './workspaceSession'
import LoadingSkeleton from '../shared/LoadingSkeleton'
import WorkspaceBrand from '../shared/WorkspaceBrand'
import { replaceRouteImmediately } from '../shared/navigationTiming'

export type WorkspaceKind = 'account' | 'admin' | 'resident' | 'tenancy-ended' | 'guard' | 'technician'

function skeletonForRoute(route: string) {
  const path = route.split('?')[0].split('/').filter(Boolean)
  const last = path.at(-1)
  if (last === 'dashboard' || path.length === 1) return 'dashboard'
  return path.length > 3 || last === 'tenancy-ended' ? 'detail' : 'list'
}

function workspaceRedirect(workspace: WorkspaceSession, kind: WorkspaceKind, route: string) {
  const { account, applications } = workspace
  const owner = account.role === 'OWNER'
  const home = workspaceHome(workspace)
  if (account.role === 'GUARD' && kind !== 'guard') return '#/guard/logbook'
  if (account.role === 'TECHNICIAN' && kind !== 'technician') return '#/technician/jobs'
  if (kind === 'guard' && account.role !== 'GUARD') return owner ? '#/admin/logbook' : home
  if (kind === 'technician' && account.role !== 'TECHNICIAN') return owner ? '#/admin/maintenance' : home
  if (kind === 'admin' && !owner) return home
  if (kind === 'tenancy-ended') return home === tenancyEndedRoute ? null : home
  if (kind === 'account' && !owner && home === tenancyEndedRoute) return home
  if (kind === 'account' && !owner && route.split('?')[0] === '#/account/status') {
    return home === '#/account/status' ? null : home
  }
  if (kind === 'resident' && (owner || !hasActiveStay(applications))) return home
  return null
}

export default function WorkspaceGate({ kind, route, children }: { kind: WorkspaceKind; route: string; children: ReactNode }) {
  const workspace = useSyncExternalStore(subscribeWorkspaceSession, getWorkspaceSession)
  const [checked, setChecked] = useState(false)
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  const [verifyCachedBilling] = useState(() => kind === 'resident' && !!workspace &&
    hasActiveStay(workspace.applications) && ['#/resident/payments', '#/resident/payments/history'].includes(route.split('?')[0]))
  const resident = workspace?.account.role === 'APPLICANT'
  const redirect = workspace
    ? workspaceRedirect(workspace, kind, route)
    : checked && !error && kind !== 'account' ? '#/login' : null

  useEffect(() => {
    if (redirect) replaceRouteImmediately(redirect)
  }, [redirect])

  useEffect(() => {
    let active = true
    const check = () => {
      ensureWorkspaceSession().then(async () => {
        if (verifyCachedBilling) await recheckResidentAccess()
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
    const onFocus = () => {
      check()
      void recheckResidentAccess().catch(() => {})
    }
    window.addEventListener('focus', onFocus)
    return () => {
      active = false
      window.removeEventListener('focus', onFocus)
    }
  }, [attempt, verifyCachedBilling])

  function retry() {
    setError('')
    setChecked(false)
    setAttempt(value => value + 1)
  }

  if (redirect) return null
  if ((!workspace || verifyCachedBilling) && !checked) return <main className="workspace-initial-loading">
    <header><WorkspaceBrand /></header>
    <LoadingSkeleton variant={skeletonForRoute(route)} heading label="Loading your workspace" />
  </main>
  if (error && (!workspace || verifyCachedBilling)) return <main className="registration-shell">
    <p role="alert">{error}</p>
    <button type="button" className="admin-secondary" onClick={retry}>Try again</button>
    <a href="#/login">Back to sign in</a>
  </main>
  return <>
    {error && <aside className="ux-status" data-tone="warning" role="status">
      {error} <button type="button" className="admin-secondary" onClick={retry}>Retry refresh</button>
    </aside>}
    <Fragment key={workspace ? workspace.account.id + (resident ? ':' + residentAccessKey(workspace.applications) : '') : 'signed-out'}>{children}</Fragment>
  </>
}
