import { useCallback, useContext, useLayoutEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import LoadingSkeleton from './LoadingSkeleton'
import { NavigationReadiness, RouteNavigation } from './navigationTiming'
import type { SkeletonVariant } from './navigationTiming'

const READY_NAVIGATION_MS = 500
const LOADING_NAVIGATION_MS = 1500

export default function NavigationRegion({ children, variant, label, step, waiting = false, className = '' }: {
  children: ReactNode
  variant?: SkeletonVariant
  label?: string
  /** Omit to follow the route. Use null for a local panel before its first switch. */
  step?: number | null
  waiting?: boolean
  className?: string
}) {
  const route = useContext(RouteNavigation)
  const outer = useContext(NavigationReadiness)
  const destination = step === undefined ? route?.step ?? null : step
  const [painted, setPainted] = useState<{ step: number; at: number } | null>(null)
  const [revealed, setRevealed] = useState<number | null>(null)
  const [load, setLoad] = useState<{ step: number; pending: number } | null>(null)
  const waitingStep = useRef<number | null>(null)
  const content = useRef<HTMLDivElement>(null)
  const holding = destination !== null && revealed !== destination
  const destinationLoad = load?.step === destination ? load : null
  const track = useCallback(() => {
    if (destination === null) return () => {}
    setLoad(previous => ({
      step: destination,
      pending: previous?.step === destination ? previous.pending + 1 : 1,
    }))
    // Keep the load record after its last request settles so fast fetches still use the loading duration.
    return () => setLoad(previous => previous?.step === destination
      ? { ...previous, pending: previous.pending - 1 }
      : previous)
  }, [destination])

  useLayoutEffect(() => {
    if (waiting && holding) waitingStep.current = destination
  }, [waiting, holding, destination])

  useLayoutEffect(() => {
    if (destination === null) return
    let paint = 0
    // Start measuring after the first frame in which the skeleton can paint.
    const frame = requestAnimationFrame(() => {
      paint = requestAnimationFrame(at => setPainted({ step: destination, at }))
    })
    return () => {
      cancelAnimationFrame(frame)
      cancelAnimationFrame(paint)
    }
  }, [destination])

  useLayoutEffect(() => {
    if (!holding || painted?.step !== destination || waiting || destinationLoad?.pending) return
    const neededLoad = destinationLoad !== null || waitingStep.current === destination
    const minimum = neededLoad ? LOADING_NAVIGATION_MS : READY_NAVIGATION_MS
    let frame = 0
    const timer = window.setTimeout(() => {
      frame = requestAnimationFrame(() => setRevealed(destination))
    }, Math.max(0, painted.at + minimum - performance.now()))
    return () => {
      window.clearTimeout(timer)
      cancelAnimationFrame(frame)
    }
  }, [holding, painted, destination, waiting, destinationLoad])

  useLayoutEffect(() => {
    if (step === undefined && destination !== null && !holding) {
      window.dispatchEvent(new Event('haruhay-navigation-revealed'))
    }
  }, [destination, holding, step])

  useLayoutEffect(() => {
    if (destination === null || holding || document.activeElement !== document.body) return
    const heading = content.current?.querySelector<HTMLElement>('h1, h2')
    if (heading) {
      if (!heading.hasAttribute('tabindex')) heading.tabIndex = -1
      heading.focus({ preventScroll: true })
    } else {
      content.current?.closest<HTMLElement>('[tabindex="-1"]:not(.navigation-content)')?.focus({ preventScroll: true })
    }
  }, [destination, holding])

  const readiness = destination === null ? outer : { hidden: holding || Boolean(outer?.hidden), track }
  return <>
    {holding && <div key={destination} className={`navigation-placeholder ${className}`} data-navigation-skeleton>
      <LoadingSkeleton immediate variant={variant ?? route?.variant ?? 'detail'} label={label ?? route?.label ?? 'Loading section'} heading />
    </div>}
    <div ref={content} className={holding ? 'navigation-content navigation-content-pending' : 'navigation-content'}
      data-navigation-revealed={destination !== null && !holding ? destination : undefined} inert={holding}>
      <RouteNavigation.Provider value={null}>
        <NavigationReadiness.Provider value={readiness}>
          {children}
        </NavigationReadiness.Provider>
      </RouteNavigation.Provider>
    </div>
  </>
}
