import { createContext } from 'react'

export type SkeletonVariant = 'dashboard' | 'list' | 'detail' | 'landing' | 'sign-in' | 'sign-up' | 'photo'
export type NavigationDestination = { step: number; variant: SkeletonVariant; label: string }

export const RouteNavigation = createContext<NavigationDestination | null>(null)
export const NavigationReadiness = createContext<{
  hidden: boolean
  track: () => () => void
} | null>(null)

let immediateRoute = ''
export function replaceRouteImmediately(hash: string) {
  if (window.location.hash === hash) return
  immediateRoute = hash
  window.location.replace(hash)
}

export function takeImmediateRoute(hash: string) {
  const immediate = immediateRoute === hash
  immediateRoute = ''
  return immediate
}

export function navigationPath(hash: string) {
  return hash.startsWith('#/') ? hash : '#/'
}

export function navigationVariant(hash: string): SkeletonVariant {
  const [path, query] = navigationPath(hash).split('?')
  if (path === '#/') return 'landing'
  if (/\/(login|verify|forgot-password|reset-password|verify-email-change)$/.test(path)) return 'sign-in'
  if (path === '#/register' || path === '#/account/register') {
    const params = new URLSearchParams(query)
    return params.get('browse') !== '1' || params.get('apply') === '1' ? 'sign-up' : params.has('room') ? 'detail' : 'list'
  }
  if (/^#\/admin\/?$|\/(dashboard|billing|payments|holding-station)$/.test(path)) return 'dashboard'
  if (/\/profile$|\/(receipt|support|residents|maintenance|jobs|community)\/[^/]+$|^#\/account\/|^#\/visitor-pass/.test(path)) return 'detail'
  return 'list'
}
