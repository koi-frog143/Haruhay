import { getWorkspaceSession, residentAccessKey } from '../../app/workspaceSession'
import { api } from '../auth/registrationApi'
import { useCallback, useEffect, useState } from 'react'

import { getResidents } from '../owner/residentsData'
import { useVisitorUpdates } from '../visitors/useVisitorUpdates'

export type ResidentId = string
export function getHoldingResidents(): Record<string, { name: string; room: string; propertyId?: string }> {
  const properties = new Map<string, string>()
  getWorkspaceSession()?.applications.forEach(application => properties.set(application.id, application.property_id))
  return Object.fromEntries(getResidents().map(resident => [resident.id, {
    name: resident.fullName, room: resident.room, propertyId: properties.get(resident.id),
  }]))
}
export const HOLDING_SLOTS = ['A-1', 'A-2', 'A-3', 'A-4', 'B-1', 'B-2']
export const HOLDING_CATEGORIES = ['Parcel', 'Letter / document', 'Food delivery', 'Other']
export type HoldingItem = {
  id: number
  code: string
  category: string
  description: string
  sender: string
  depositor: string
  tracking: string
  residentId: ResidentId
  slot: string
  received: string
  pin: string | null
  status: 'Ready' | 'Claimed'
  claimed?: string
  history: string[]
  residentName?: string
  room?: string
  propertyId?: string
}
export type HoldingInquiry = {
  id: string
  time: string
  name: string
  identity: string
  lookingFor: string
  purpose: string
  result: string
}
export type HoldingState = { items: HoldingItem[]; inquiries: HoldingInquiry[] }
const EVENT = 'haruhay-holding-updated'
const EMPTY: HoldingState = { items: [], inquiries: [] }
let liveState = EMPTY
let liveScope = ''
let generation = 0
let request = 0
function holdingScope() {
  const workspace = getWorkspaceSession()
  if (!workspace) return 'signed-out'
  const { account, applications } = workspace
  return `${account.role}:${account.id}:${account.role === 'APPLICANT' ? residentAccessKey(applications) : ''}`
}
function syncScope() {
  const scope = holdingScope()
  if (scope !== liveScope) {
    liveScope = scope
    liveState = EMPTY
    generation++
  }
  return scope
}
window.addEventListener('haruhay-workspace-changed', syncScope)
export function getHoldingState(): HoldingState {
  syncScope()
  return liveState
}

export async function fetchHoldingState(): Promise<HoldingState> {
  const session = getWorkspaceSession()
  if (!session) throw new Error('Sign in to load Holding Station records.')
  const scope = syncScope()
  const requestGeneration = generation
  const version = ++request
  const owner = session.account.role === 'OWNER'
  let result: [HoldingItem[], HoldingInquiry[]]
  try { result = await Promise.all([
    api<HoldingItem[]>(owner ? '/owner/holding-items' : '/resident/holding-items'),
    owner ? api<HoldingInquiry[]>('/owner/holding-inquiries') : Promise.resolve([]),
  ]) } catch (error) {
    if (syncScope() !== scope || generation !== requestGeneration || version !== request) return getHoldingState()
    throw error
  }
  if (syncScope() !== scope || generation !== requestGeneration || version !== request) return getHoldingState()
  const [items, inquiries] = result
  const rows = items.map(item => ({
    ...item,
    residentId: owner ? item.residentId : session.account.id,
    history: Array.isArray(item.history) ? item.history : [],
  }))
  liveState = { items: rows, inquiries }
  window.dispatchEvent(new Event(EVENT))
  return liveState
}

export function useHoldingState() {
  const snapshot = () => ({ scope: syncScope(), generation, value: getHoldingState() })
  const [state, setState] = useState(snapshot)
  const [loadError, setLoadError] = useState('')
  const refresh = useCallback(async () => {
    const scope = syncScope()
    const requestGeneration = generation
    try {
      const current = await fetchHoldingState()
      if (syncScope() === scope && generation === requestGeneration) {
        setState({ scope, generation, value: current })
        setLoadError('')
      }
      return current
    } catch (error) {
      if (syncScope() === scope && generation === requestGeneration)
        setLoadError('Holding Station could not refresh. Check your connection and try again.')
      throw error
    }
  }, [])
  useEffect(() => {
    const update = () => setState({ scope: syncScope(), generation, value: getHoldingState() })
    const workspaceChanged = () => {
      update()
      setLoadError('')
      refresh().catch(() => {})
    }
    window.addEventListener(EVENT, update)
    window.addEventListener('haruhay-workspace-changed', workspaceChanged)
    const timer = window.setTimeout(() => refresh().catch(() => {}), 0)
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener(EVENT, update)
      window.removeEventListener('haruhay-workspace-changed', workspaceChanged)
    }
  }, [refresh])
  const scope = holdingScope()
  useVisitorUpdates(scope !== 'signed-out', () => { void refresh().catch(() => {}) }, 20_000, 'holding')
  const value = state.scope === scope && state.generation === generation ? state.value : getHoldingState()
  return { state: value, scope, loading: value === EMPTY && !loadError, loadError, refresh }
}

