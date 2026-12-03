import { useContext, useLayoutEffect } from 'react'
import { NavigationReadiness } from './navigationTiming'
import type { SkeletonVariant } from './navigationTiming'
import './styles/LoadingSkeleton.css'

function Lines({ count }: { count: number }) {
  return Array.from({ length: count }, (_, index) => <span className="skeleton-line" key={index} />)
}

function FormSkeleton({ signUp }: { signUp: boolean }) {
  const field = <div className="skeleton-field"><Lines count={2} /></div>
  return <div className="skeleton-form-grid">
    {signUp && <div className="skeleton-heading skeleton-application-heading"><Lines count={3} /></div>}
    <div className="skeleton-panel skeleton-form">
      {signUp ? <>
        <span className="skeleton-line skeleton-form-title" />
        <div className="skeleton-contact-fields">{field}{field}</div>
      </> : <div className="skeleton-heading"><Lines count={2} /></div>}
      {field}{field}
      {signUp && <span className="skeleton-line skeleton-terms" />}
      <span className="skeleton-line skeleton-cta" />
      {!signUp && <div className="skeleton-form-links"><Lines count={2} /></div>}
    </div>
    {signUp && <div className="skeleton-panel skeleton-room"><Lines count={4} /></div>}
  </div>
}

export default function LoadingSkeleton({ variant, label, heading = false, immediate = false }: {
  variant: SkeletonVariant; label: string; heading?: boolean; immediate?: boolean
}) {
  const track = useContext(NavigationReadiness)?.track
  useLayoutEffect(() => !immediate ? track?.() : undefined, [immediate, track])
  const form = variant === 'sign-in' || variant === 'sign-up'
  return <>
    <span className="visually-hidden" role="status">{label}</span>
    <div className="loading-skeleton" data-variant={variant} data-immediate={immediate || undefined} aria-busy="true">
    <div className="skeleton-layout" aria-hidden="true">
      {heading && !form && variant !== 'landing' && <div className="skeleton-heading"><Lines count={2} /></div>}
      {variant === 'landing' ? <div className="skeleton-landing">
        <div className="skeleton-landing-copy"><Lines count={4} /></div><div className="skeleton-landing-image skeleton-line" />
      </div> : variant === 'photo' ? <div className="skeleton-landing-image skeleton-line" />
      : form ? <FormSkeleton signUp={variant === 'sign-up'} />
      : variant === 'list' ? <div className="skeleton-panel skeleton-list">
        {Array.from({ length: 4 }, (_, index) => <div className="skeleton-row" key={index}><Lines count={3} /></div>)}
      </div> : <>
        <div className="skeleton-panels">
          <div className="skeleton-panel"><Lines count={variant === 'detail' ? 4 : 3} /></div>
          <div className="skeleton-panel"><Lines count={variant === 'detail' ? 2 : 3} /></div>
        </div>
        {variant === 'dashboard' && <div className="skeleton-panel skeleton-activity"><Lines count={4} /></div>}
      </>}
    </div>
    </div>
  </>
}
