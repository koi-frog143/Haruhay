import NavigationRegion from '../../shared/NavigationRegion'
import LoadingSkeleton from '../../shared/LoadingSkeleton'
import { useEffect, useRef, useState } from 'react'
import { api, ApiError } from '../auth/registrationApi'
import { philippineTime, visitLabels } from './visitorApi'
import type { GuestPass } from './visitorApi'
import WorkspaceBrand from '../../shared/WorkspaceBrand'
import './LiveLogbook.css'

export function VisitorPassCard({ pass }: { pass: GuestPass }) {
  const [image, setImage] = useState<{ token: string; url: string }>()
  const [failed, setFailed] = useState(false)
  const token = pass.token
  useEffect(() => {
    if (!token) return
    let active = true
    import('qrcode').then(({ default: QRCode }) =>
      QRCode.toDataURL(token, { scale: 8, errorCorrectionLevel: 'M', margin: 4 }),
    ).then(url => { if (active) setImage({ token, url }) })
      .catch(() => { if (active) setFailed(true) })
    return () => { active = false }
  }, [token])
  return <div className="visitor-pass">
    {token && (image?.token === token ? <img src={image.url} width="256" height="256" alt="Haruhay visitor QR pass" />
      : failed ? <p role="alert">{'Unable to display the QR. Reload this page or ask the front desk to find your visit.'}</p> : <LoadingSkeleton variant="detail" label="Loading QR code" />
    )}
    <h2>{pass.propertyName}</h2>
    {pass.status && <span className={'visitor-status state-' + pass.status.toLowerCase()} role="status">{visitLabels[pass.status]}</span>}
    {!token && <p>{pass.status === 'PENDING' ? 'This page will show your QR when the visit is approved.' : pass.status === 'CHECKED_OUT' ? 'Your visit is complete.' : pass.status === 'CHECKED_IN' ? 'The front desk can check you out by name.' : 'Contact your host if you need another pass.'}</p>}
    {token && (pass.status === 'CHECKED_IN'
      ? <p>Show this pass at the front desk when you leave.</p>
      : <>
    <p className="visitor-muted">Philippine time</p>
    <dl className="visitor-pass-window">
      <div><dt>{pass.entryWindowEnded ? 'Entry window ended' : 'Valid for entry from'}</dt><dd>{philippineTime(pass.entryWindowEnded ? pass.expiresAt : pass.startsAt)}</dd></div>
      {!pass.entryWindowEnded && <div><dt>Valid until</dt><dd>{philippineTime(pass.expiresAt)}</dd></div>}
    </dl>
    <p>Show this pass and your ID at the front desk.</p>
    </>)}
  </div>
}

export function ShareVisitorLink({ url }: { url: string }) {
  const input = useRef<HTMLInputElement>(null)
  const [notice, setNotice] = useState('')

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(url)
      setNotice('Private link copied.')
    } catch {
      input.current?.focus()
      input.current?.select()
      setNotice('Link selected. Use your device’s copy command.')
    }
  }
  async function shareLink() {
    try {
      await navigator.share({ title: 'Haruhay visitor pass', url })
    } catch (error) {
      if (!(error instanceof DOMException) || error.name !== 'AbortError') await copyLink()
    }
  }
  return <div className="visitor-form visitor-share">
    <label>Private guest link<input ref={input} readOnly value={url} onFocus={event => event.target.select()} /></label>
    <div className="visitor-actions">
      {typeof navigator.share === 'function' && <button className="admin-primary" onClick={() => void shareLink()}>Share link</button>}
      <button className="admin-secondary" onClick={() => void copyLink()}>Copy link</button>
    </div>
    {notice && <p role="status">{notice}</p>}
  </div>
}

export function LiveGuestPass({ shareToken }: { shareToken: string }) {
  const [pass, setPass] = useState<GuestPass>()
  const [error, setError] = useState<{ message: string; unavailable: boolean }>()
  const [retry, setRetry] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    let timer = 0
    const active = new Set(['PENDING','EXPECTED','CHECKED_IN'])
    async function refresh(status?: string) {
      try {
        const path = status ? '/public/visitor-pass/updates?status=' + encodeURIComponent(status) : '/public/visitor-pass'
        const next = await api<GuestPass>(path, { token: shareToken }, 'POST', controller.signal)
        if (controller.signal.aborted) return
        setPass(next); setError(undefined)
        if (next.status && active.has(next.status)) timer = window.setTimeout(() => void refresh(next.status), 300)
      } catch (failure) {
        if (controller.signal.aborted) return
        if (failure instanceof ApiError && [404,410].includes(failure.status)) {
          setPass(undefined); setError({ message: failure.message, unavailable: true })
          return
        }
        setError({ message: failure instanceof Error ? failure.message : 'Unable to refresh the pass.', unavailable: false })
        timer = window.setTimeout(() => void refresh(), failure instanceof ApiError && failure.status === 429 ? 600_000 : 15_000)
      }
    }
    void refresh()
    return () => { controller.abort(); window.clearTimeout(timer) }
  }, [shareToken, retry])

  return <>
    {pass && <VisitorPassCard key={pass.token ?? pass.status} pass={pass} />}
    {error && <div role="alert"><p>{error.message}</p>{error.unavailable
      ? <p>Ask your host whether the visit is still planned and request their latest link.</p>
      : <button className="admin-secondary" onClick={() => { setError(undefined); setRetry(attempt => attempt + 1) }}>Try again</button>}</div>}
    {!pass && !error && <LoadingSkeleton variant="detail" label="Opening your visitor pass" />}
  </>
}

export default function GuestVisitorPass({ shareToken }: { shareToken: string }) {
  useEffect(() => {
    const previousTitle = document.title
    document.title = 'Visitor pass | Haruhay'
    return () => { document.title = previousTitle }
  }, [])
  return <main className="visitor-guest-page">
    <header><WorkspaceBrand /><span>Guest pass</span></header>
    <NavigationRegion variant="detail" label="Opening your visitor pass" className="navigation-guest">
    <section className="visitor-card" aria-labelledby="guest-pass-title">
      <h1 id="guest-pass-title" className="visually-hidden">Visitor pass</h1>
      <LiveGuestPass key={shareToken} shareToken={shareToken} />
    </section>
    </NavigationRegion>
  </main>
}
