import { RoomPicker, RoomManager, Terms } from '../rooms/RoomFlow'
import type { RoomTerms } from '../rooms/RoomFlow'
import { publicRoomHref, usePublicRoomData } from '../rooms/publicRoomData'
import { applicantRent, canApplyForRoom, fixedMonthly, knownMoveIn, money } from '../rooms/roomPricing'
import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { FormEvent, ReactNode } from 'react'
import { AuthField } from './AuthShared'
import { PublicHeader } from './PublicHeader'
import { AdminHeading, AdminIcon, AdminMetrics, AdminStatus, AdminTable } from '../owner/AdminUI'
import { api, ApiError, deliveryText } from './registrationApi'
import type { Account, Admission, Delivery, Property, Room } from './registrationApi'
import { publicAuthError } from './publicAuthErrors'
import artwork from './auth-artwork.json'
import './RegistrationFlow.css'
import './Onboarding.css'
import './PublicApplication.css'
import AdminLayout from '../owner/AdminLayout'
import WorkspaceBrand from '../../shared/WorkspaceBrand'
import ResidentDialog from '../../shared/ResidentDialog'
import LoadingSkeleton from '../../shared/LoadingSkeleton'
import NavigationRegion from '../../shared/NavigationRegion'
import { useFormFeedback } from '../../shared/FormFeedback'
import { loadWorkspaceSession, clearWorkspaceSession, getWorkspaceSession, hasActiveStay, signOutWorkspace, subscribeWorkspaceSession, workspaceHome } from '../../app/workspaceSession'

const node = '18:1809'
const label = (status: string) => ({ AWAITING_EMAIL: 'Verify email', PENDING_APPROVAL: 'Pending owner approval', APPROVED: 'Active tenancy', CORRECTIONS_REQUESTED: 'Corrections requested', REJECTED: 'Rejected', CANCELLED: 'Cancelled' }[status] || status)
const errorText = (error: unknown) => error instanceof Error ? error.message : 'Unable to save. Please try again.'
const applicationFields: Record<string, { label: string; message: string }> = {
  fullName: { label: 'Full name', message: 'Enter your full name.' },
  contact: { label: 'Contact number', message: 'Enter a contact number the property owner can use.' },
  email: { label: 'Email address', message: 'Enter a valid email address you can access.' },
  password: { label: 'Password', message: 'Use at least 12 characters. Shorten the password if it includes many symbols or emoji.' },
  acceptedTerms: { label: 'Room terms', message: 'Review and accept the room terms before applying.' },
}
const approvalDelivery = (result: Delivery) => result.delivery === 'LOCAL_FILE'
  ? 'Local delivery mode: no welcome email was sent.'
  : result.delivery === 'FAILED' ? 'Approval is saved and the tenancy is active, but the notification email could not be sent.' : result.delivery === 'SMTP_ACCEPTED' ? 'The email server accepted the approval notification for the resident’s email address.' : ''
type Tools = { busy: boolean; run: (action: () => Promise<void>) => Promise<void>; notice: (value: string) => void; refresh: () => void }
type Review = { app: Admission; action: 'offer' | 'approve' | 'corrections' | 'reject' | 'release' }

function ApplicationActions({ app, busy, onReview }: { app: Admission; busy: boolean; onReview: (review: Review) => void }) {
  if (app.status === 'PENDING_APPROVAL') {
    return <div className="onboarding-row-actions"><button type="button" className="admin-primary" disabled={busy}
      onClick={() => onReview({ app, action: 'approve' })}>Review</button></div>
  }
  if (app.status === 'CORRECTIONS_REQUESTED' || app.reservation_status === 'HELD') {
    const action = app.status === 'CORRECTIONS_REQUESTED' ? 'offer' : 'release'
    return <div className="onboarding-row-actions"><button type="button" className="admin-secondary" disabled={busy}
      onClick={() => onReview({ app, action })}>{action === 'offer' ? 'Propose revised terms' : 'Cancel & release place'}</button></div>
  }
  return null
}

function Dialog({ title, children, close, error, busy }: { title: string; children: ReactNode; close: () => void; error: string; busy: boolean }) {
  return <ResidentDialog title={title} onClose={close} dismissOnBackdrop={false} footerNote="" busy={busy}>
    {error && <p className="form-error" role="alert">{error}</p>}
    {children}
  </ResidentDialog>
}

function Workspace({ account, children, message, dismiss }: { account: Account; children: ReactNode; message:string; dismiss:()=>void }) {
  const [signOutError, setSignOutError] = useState('')
  return account.role === 'OWNER'
    ? <AdminLayout notice={message} onDismissNotice={dismiss} active={window.location.hash.includes('/property') ? 'Property & rooms' : 'Applications'} node={node}>{children}</AdminLayout>
    : <div className="applicant-workspace">
      <header className="editorial-account-header">
        <WorkspaceBrand href="#/account/status" />
        <nav aria-label="Applicant account">
          <a href="#/account/status" aria-current="page">Application status</a>
          <button type="button" className="ux-quiet" onClick={() => void signOutWorkspace().catch(error => setSignOutError(errorText(error)))}>Sign out</button>
        </nav>
      </header>
      <main className="applicant-main" data-design-node="176:326">
        {signOutError && <p className="ux-status" data-tone="error" role="alert">{signOutError}</p>}
        <NavigationRegion variant="detail">{children}</NavigationRegion>
      </main>
    </div>
}

function SelectedRoom({ room, type, viewTerms }: { room: RoomTerms; type: string; viewTerms: () => void }) {
  return <aside className="room-review-summary application-room-summary" aria-labelledby="selected-room-title">
    <p className="application-eyebrow">Your selected room</p>
    <h2 id="selected-room-title">{room.label}</h2>
    <p>{room.property_name}</p>
    <dl>
      <div><dt>Fixed monthly cost</dt><dd>{money(fixedMonthly(room))}</dd></div>
      <div><dt>{room.estimate_incomplete ? 'Known move-in subtotal' : 'Estimated move-in total'}</dt><dd>{money(knownMoveIn(room))}</dd></div>
    </dl>
    <p>Usage-based and unconfirmed costs are separate.</p>
    <div className="application-room-actions">
      <button className="admin-link-button" type="button" onClick={viewTerms}>View terms</button>
      <a href={publicRoomHref(room.property_id, type)}>Change room</a>
    </div>
  </aside>
}

export default function RegistrationFlow({ workspace = false }: { workspace?: boolean }) {
  const route = window.location.hash.split('?')[0]
  const params = new URLSearchParams(window.location.hash.split('?')[1])
  const token = params.get('token') || ''
  const signup = route === '#/register' || route === '#/account/register'
  const browseEntry = signup && params.get('browse') === '1'
  const directRoom = browseEntry ? params.get('room') || '' : ''
  const verify = route === '#/account/verify'
  const session = useSyncExternalStore(subscribeWorkspaceSession, getWorkspaceSession)
  const [signedInAccount, setAccount] = useState<Account | null>(null)
  const account = workspace ? session?.account ?? null : signedInAccount
  const [loading, setLoading] = useState(!workspace)
  const [propertyChoice,setPropertyChoice] = useState('')
  const [inlineRoom, chooseRoom] = useState<RoomTerms | null>(null)
  const roomDetails = usePublicRoomData<RoomTerms>(directRoom ? '/public/rooms/' + encodeURIComponent(directRoom) : '')
  const chosenRoom = directRoom ? roomDetails.data : inlineRoom
  const [showTerms, setShowTerms] = useState(false)
  const applicationAvailable = !directRoom || Boolean(chosenRoom && canApplyForRoom(chosenRoom) && applicantRent(chosenRoom) != null)
  const [properties, setProperties] = useState<Property[]>([])
  const [propertyLoad, setPropertyLoad] = useState<'loading'|'ready'|'error'>('loading')
  const [propertyRetry, setPropertyRetry] = useState(0)
  const [error, setError] = useState('')
  const [errorCode, setErrorCode] = useState('')
  const [notice, setNotice] = useState(() => route === '#/login' && params.get('password-reset') === 'complete'
    ? 'Password updated. Sign in with your new password.' : '')
  const [busy, setBusy] = useState(false)
  const [submitted, setSubmitted] = useState(false)
  const [verified, setVerified] = useState(false)
  const [version, setVersion] = useState(0)
  const heading = useRef<HTMLHeadingElement>(null)
  const verificationRecovery = useRef<HTMLAnchorElement>(null)
  const unavailableVerification = verify && ['EXPIRED_VERIFICATION', 'USED_VERIFICATION', 'INVALID_VERIFICATION'].includes(errorCode)
  const feedback = useFormFeedback()
  useEffect(() => {
    let active = true
    document.title = (verify ? 'Verify your email' : signup ? 'Create your account' : 'Welcome home') + ' | Haruhay'
    if (workspace) return
    api<Account>('/account').then(async a => {
      if (!active) return
      if (!signup && !verify) await loadWorkspaceSession(a)
      if (active) setAccount(a)
    }).catch(e => {
      if (!active) return
      if (e instanceof ApiError && e.status === 401) clearWorkspaceSession()
      else setError(publicAuthError(e, 'Could not check your session. Try again.'))
    }).finally(() => { if (active) setLoading(false) })

    return () => { active = false }
  }, [signup, verify, workspace])
  useEffect(() => {
    if (!signup || directRoom) return
    let active = true
    api<Property[]>('/public/properties').then(list => {
      if (active) { setProperties(list); setPropertyLoad('ready') }
    }).catch(() => { if (active) setPropertyLoad('error') })
    return () => { active = false }
  }, [signup, directRoom, propertyRetry])
  useEffect(() => {
    if (!workspace && !directRoom) heading.current?.focus({ preventScroll: true })
  }, [directRoom, workspace, submitted])
  useEffect(() => {
    if (directRoom) heading.current?.focus({ preventScroll: true })
  }, [directRoom, chosenRoom?.id, submitted])
  useEffect(() => {
    if (unavailableVerification) verificationRecovery.current?.focus()
  }, [unavailableVerification])
  async function run(action: () => Promise<void>) {
    setBusy(true); setError(''); setErrorCode(''); setNotice('')
    try { await action() } catch (e) {
      if (e instanceof ApiError) setErrorCode(e.code || '')
      setError(workspace && account?.role === 'OWNER' ? errorText(e) : publicAuthError(e,
        workspace ? 'We could not update your application. Please try again.'
          : verify ? 'We could not verify your email. Use the latest link in your inbox.'
            : signup ? 'We could not submit your application. Check your details and try again.' : 'We could not open your account. Try signing in again.',
        !workspace && !signup && !verify))
    } finally { setBusy(false) }
  }
  function refresh() {
    setVersion(v => v + 1)
    loadWorkspaceSession().then(s=>setAccount(s.account)).catch(e => { if (e instanceof ApiError && e.status === 401) setAccount(null); else setError(errorText(e)) })
  }
  const tools: Tools = { run, busy, notice: setNotice, refresh }
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = e.currentTarget
    const d = new FormData(form)
    const extra = signup ? ['fullName', 'contact'].filter(name => !String(d.get(name) ?? '').trim())
      .map(name => ({ name, ...applicationFields[name] })) : []
    if (signup && new TextEncoder().encode(String(d.get('password') ?? '')).length > 72)
      extra.push({ name: 'password', ...applicationFields.password })
    if (!applicationAvailable || loading || busy || !feedback.validate(form, extra)) return
    await run(async () => {
      if (signup) {
        try {
          const result = await api<Delivery>('/public/accounts/signup', { email: String(d.get('email')), fullName: String(d.get('fullName')), contact: String(d.get('contact')), password: account ? undefined : String(d.get('password')), propertyId: String(d.get('propertyId')), roomId: chosenRoom?.id, roomVersion: chosenRoom?.terms_version, acceptedTerms:d.has('acceptedTerms') })
          setNotice(deliveryText(result)); setSubmitted(true); form.reset()
        } catch (failure) {
          const names = failure instanceof ApiError
            ? [...new Set(failure.code === 'PASSWORD' ? ['password'] : failure.fields.map(field => field.field))] : []
          const issues = names.filter(name => Object.hasOwn(applicationFields, name) && form.elements.namedItem(name))
            .map(name => ({ name, ...applicationFields[name] }))
          if (!issues.length) throw failure
          feedback.report(form, issues)
        }
      } else {
        await api('/auth/login', new URLSearchParams({ username: String(d.get('email')), password: String(d.get('password')) }))
        const identity = await api<Account>('/account')
        const workspace = await loadWorkspaceSession(identity)
        setAccount(identity)
        window.location.hash = workspaceHome(workspace)
      }
    })
  }
  const signingIn = !signup && !verify
  if (!account || signup || verify) return <div className={'auth-shell live-auth'+(signup?' live-signup':'')}>
    <PublicHeader page={signingIn ? 'login' : 'application'} />
    <NavigationRegion variant={signup ? 'sign-up' : 'sign-in'} label={signup ? 'Loading sign up' : signingIn ? 'Loading sign in' : 'Loading verification'} className="navigation-auth" waiting={loading}>
    <main className={'form-panel ' + (signup && !submitted ? 'register public-application-panel' : 'editorial-auth-form')
      + (signingIn ? ' sign-in-panel' : '') + (submitted ? ' application-confirmation' : '')}
      aria-labelledby="live-auth-title" data-design-node={verify ? '176:284' : submitted ? '247:3265' : directRoom ? '247:3184' : signup ? '18:158' : '251:3067'}><div className="auth-content">
      <header className="auth-header">
        {(verify || (signup && !submitted)) && <p className="application-eyebrow">Room application</p>}
        <h1 ref={heading} id="live-auth-title" tabIndex={-1}>{verify ? 'Verify your email' : submitted ? 'Your application is on its way' : chosenRoom && directRoom ? 'Apply for ' + chosenRoom.label : signup ? 'Create your account' : 'Sign in to Haruhay'}</h1>
        <p>{verify ? 'Verify your email so the property owner can review your application.'
          : submitted ? 'Verify your email, then sign in to follow your application. Your owner will review the room assignment and approval.'
            : chosenRoom ? 'After you apply, verify your email so the owner can review your application.'
              : signup ? 'Review the room terms, then enter your details.' : 'Access your application or workspace.'}</p>
      </header>
      {signup && account && <div className="form-notice"><p>You are signed in as <strong>{account.email}</strong>. Apply with this account, or sign out to register someone else.</p><button className="admin-secondary" type="button" disabled={busy} onClick={() => run(async () => { await api('/auth/logout', {}); clearWorkspaceSession(); setAccount(null); setSubmitted(false); setNotice('You can now create a new account with a different email address.'); })}>Create account with another email</button></div>}
      {error && <div role="alert" className="form-error">
        {error}
        {signup && ['ROOM_CHANGED', 'ROOM_FULL', 'ROOM_UNAVAILABLE', 'PROPERTY_UNAVAILABLE'].includes(errorCode) &&
          <div><a href={errorCode === 'ROOM_CHANGED' && chosenRoom
            ? publicRoomHref(chosenRoom.property_id, params.get('type') || '', chosenRoom.id)
            : publicRoomHref(params.get('property') || '', params.get('type') || '')}>{errorCode === 'ROOM_CHANGED' ? 'Review the latest room terms' : 'Find an available room'}</a></div>}
        {signup && errorCode === 'ACCOUNT_EXISTS' && <div><a href="#/login">Go to sign in</a></div>}
      </div>}{notice && <p role="status" className="form-notice">{notice}</p>}
      {verify ? <div className="onboarding-auth-status">
        {verified ? <><h2>Email verified</h2><p>Your application is now pending owner approval. Owner approval will automatically activate your tenancy.</p></>
          : token && !unavailableVerification ? <button className="primary-button" disabled={loading || busy} onClick={() => run(async () => { await api('/public/email/verify', { token }); setVerified(true); setNotice('Your email has been verified.'); if (account) refresh() })}>Verify my email</button>
            : !token && <p>The verification link is missing. Sign in to request a new one.</p>}
        <a ref={verificationRecovery} href="#/account/status">{unavailableVerification || !token ? 'Go to Application status' : 'Continue to my account'}</a>
      </div>
        : submitted ? <a className="admin-primary" href="#/login">Continue to sign in</a>
          : !applicationAvailable ? <div className="public-room-panel" aria-busy={roomDetails.loading}>
            {roomDetails.loading && <LoadingSkeleton variant="detail" label="Loading the selected room" />}
            {roomDetails.error && <p className="form-error" role="alert">{roomDetails.error}</p>}
            {chosenRoom && <p role="status">{canApplyForRoom(chosenRoom) ? 'Ask the property owner to confirm monthly rent before applying.' : 'This room is currently unavailable for applications.'}</p>}
            <div className="editorial-links">
              <a className="ux-quiet" href={publicRoomHref(params.get('property') || '', params.get('type') || '')}>Back to rooms</a>
              {roomDetails.error && !roomDetails.unavailable && <button className="admin-secondary" type="button" onClick={roomDetails.retry}>Try again</button>}
            </div>
          </div>
          : <form key={account?.id || 'new-account'} className={signup ? 'auth-form public-application-form' : 'auth-form'} noValidate onChange={e => { if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) feedback.clear(e.target.name) }} onSubmit={submit} aria-label={signup ? 'Create your account' : 'Sign in to your account'}>
            {feedback.summary}
            {directRoom && chosenRoom && <input type="hidden" name="propertyId" value={chosenRoom.property_id} />}
            {signup && !directRoom && <section className="application-room-picker">
              <div className="ux-form-header"><h2>Choose a property and room</h2><p>See availability, fees and house rules before you apply.</p></div>
              <div className="form-field"><label htmlFor="live-property">Dormitory / property</label><div className="input-wrap"><img className="field-icon" src={artwork.register.IconBuilding} alt="" /><select id="live-property" name="propertyId" {...feedback.fieldProps('propertyId')} required disabled={propertyLoad !== 'ready'} value={propertyChoice} onChange={e=>{setPropertyChoice(e.target.value);chooseRoom(null)}}><option value="" disabled>Choose your boarding house</option>{properties.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></div>{feedback.fieldError('propertyId')}{propertyLoad === 'loading' && <LoadingSkeleton variant="list" label="Loading properties" />}
              {propertyLoad === 'error' && <p className="ux-status" data-tone="error" role="alert">Properties could not be loaded. <button className="admin-secondary" type="button" onClick={() => { setPropertyLoad('loading'); setPropertyRetry(n => n + 1) }}>Try again</button></p>}
              {propertyLoad === 'ready' && !properties.length && <p className="onboarding-hint">No properties are accepting applications yet. Check back later or contact the property owner.</p>}</div>
              {propertyChoice && <RoomPicker key={propertyChoice} property={propertyChoice} onChoose={chooseRoom} />}
            </section>}
            <div className={signup ? 'public-application-columns' : undefined}>
            {signup && chosenRoom && <SelectedRoom room={chosenRoom} type={params.get('type') || ''} viewTerms={() => setShowTerms(true)} />}
            <div className={'editorial-account-fields' + (signup ? ' application-details-card' : '')}>
            {signup && <h2 className="application-details-title">Your details</h2>}
            {signup && <div className="application-contact-fields"><AuthField id="live-full-name" name="fullName" {...feedback.fieldProps('fullName')} error={feedback.fieldError('fullName')} label="Full name" icon={artwork.register.IconUser} placeholder="Your full name" defaultValue={account?.full_name} autoComplete="name" maxLength={100} /><AuthField id="live-contact" name="contact" {...feedback.fieldProps('contact')} error={feedback.fieldError('contact')} label="Contact number" icon={artwork.register.IconUser} placeholder="Your contact number" defaultValue={account?.contact} type="tel" autoComplete="tel" maxLength={100} /></div>}
            <AuthField id="live-email" name="email" {...feedback.fieldProps('email')} error={feedback.fieldError('email')} label="Email address" icon={artwork.login.IconMail} placeholder="you@example.com" type="email" autoComplete={signingIn ? 'username' : 'email'} defaultValue={account?.email} readOnly={Boolean(account) || (loading && signup)} maxLength={254} />
            {!(signup && account) && <AuthField id="live-password" name="password" {...feedback.fieldProps('password')} error={feedback.fieldError('password')} label={signup ? 'Password (at least 12 characters)' : 'Password'} icon={artwork.login.IconLock} type="password" placeholder={signup ? 'Create a password' : 'Enter your password'} autoComplete={signup ? 'new-password' : 'current-password'} minLength={signup ? 12 : undefined} maxLength={72}
            />}
            {signup ? <>
              {chosenRoom && (
              <div className="public-room-acceptance">
                <label className="room-check"><input type="checkbox" name="acceptedTerms" {...feedback.fieldProps('acceptedTerms')} required key={chosenRoom.id + chosenRoom.terms_version} />I’ve reviewed the room costs and house rules and accept the terms.</label>
                {feedback.fieldError('acceptedTerms')}
              </div>)}
              <button className="admin-primary" disabled={loading || busy || !chosenRoom} aria-busy={busy}>{busy ? 'Submitting…' : account ? 'Submit my application' : 'Create account & apply'}</button>
              {!account && <p className="public-auth-switch">Already registered? <a href="#/login">Sign in</a></p>}
            </> : <>
              <button className="admin-primary" disabled={loading || busy} aria-busy={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
              <p className="public-auth-switch"><a href="#/forgot-password">Forgot password?</a></p>
            </>}
            </div>
            </div>
          </form>}
      {showTerms && chosenRoom && <ResidentDialog className="editorial-room-dialog" title="Room terms" onClose={() => setShowTerms(false)}><Terms room={chosenRoom} compact /></ResidentDialog>}
      {signingIn && <p className="signup-entry public-auth-switch">New to Haruhay? <a href={publicRoomHref()}>Sign up</a></p>}
    </div></main>
    </NavigationRegion>
  </div>
  return <Workspace account={account} message={notice} dismiss={()=>setNotice('')}><div className="onboarding-content">
    {error && <p role="alert" className="form-error">{error}</p>}{notice && account.role!=='OWNER' && <p role="status" className="form-notice">{notice}</p>}
    {account.role === 'OWNER' ? <Owner key={route} {...tools} error={error} rooms={session?.rooms ?? []} properties={session?.properties ?? []} apps={session?.applications ?? []} focusId={params.get('application') ?? ''} setup={route === '#/account/property' || route === '#/admin/property'} /> : <Applicant version={version} {...tools} account={account} error={error} />}
  </div></Workspace>
}

function Owner({ run, busy, notice, refresh, error, setup, rooms, properties, apps, focusId }: Tools & {
  error: string; setup: boolean; rooms: Room[]; properties: Property[]; apps: Admission[]; focusId: string
}) {
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState(() => new URLSearchParams(window.location.hash.split('?')[1]).get('status') === 'PENDING_APPROVAL' ? 'PENDING_APPROVAL' : '')
  const [proposal,setProposal]=useState<RoomTerms|null>(null)
  const [review, setReview] = useState<Review | null>(() => {
    const app = apps.find(item => item.id === focusId && item.status === 'PENDING_APPROVAL')
    return app ? { app, action: 'approve' } : null
  })
  function closeReview() {
    if (focusId) history.replaceState(history.state, '', '#/admin/applications')
    setReview(null)
    setProposal(null)
  }
  function switchReview(action: Review['action'], control: HTMLElement) {
    const heading = control.closest('dialog')?.querySelector('h2')
    setProposal(null)
    setReview(current => current && { ...current, action })
    requestAnimationFrame(() => heading?.focus({ preventScroll: true }))
  }
  if (setup) return <>
    <AdminHeading eyebrow="YOUR PROPERTY" title="Property & rooms" description="Set up your property, rooms, and occupancy limits." />
    <div className="onboarding-setup-grid"><section className="admin-panel"><h2>Add a property</h2><form className="registration-form" onSubmit={e => { e.preventDefault(); const name = String(new FormData(e.currentTarget).get('name')); run(async () => { await api('/owner/properties', { name }); notice('Property added. You can now add rooms.'); refresh() }) }}><label>Property name<input name="name" required maxLength={160} placeholder="Your property name" /></label><button className="admin-primary" disabled={busy}>Add property</button></form></section>
      <section className="admin-panel"><h2>Add a room</h2>{!properties.length ? <p>Add your property first, then enter its rooms.</p> : <form className="registration-form" onSubmit={e => { e.preventDefault(); const d = new FormData(e.currentTarget); run(async () => { await api('/owner/rooms', { propertyId: String(d.get('propertyId')), label: String(d.get('label')), capacity: Number(d.get('capacity')) }); notice('Room added with its available occupancy places.'); refresh() }) }}><label>Property<select name="propertyId" required>{properties.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label><label>Room name / number<input name="label" required maxLength={80} placeholder="Room name or number" /></label><label>Occupant capacity<input name="capacity" type="number" min={1} max={100} required placeholder="1 for a private room" /></label><button className="admin-primary" disabled={busy}>Add room</button></form>}</section></div>
    <RoomManager rooms={rooms as unknown as RoomTerms[]} onSaved={refresh}/><section className="onboarding-section"><h2>Your rooms</h2><AdminTable columns={['Property', 'Room', 'Capacity', 'Held', 'Active']} empty="No rooms yet. Add your first room above." rows={rooms.map(r => ({ key: r.id, cells: [r.property_name, r.label, r.capacity, r.held, r.active] }))} /></section>
  </>
  const pending = apps.filter(a => a.status === 'PENDING_APPROVAL')
  const shown = apps.filter(a => (!filter || (filter === 'APPROVED' ? a.tenancy_status === 'ACTIVE' : a.status === filter)) && (a.full_name + ' ' + a.email + ' ' + a.property_name).toLowerCase().includes(query.toLowerCase().trim()))
  return <>
    <AdminHeading eyebrow="COMMUNITY DIRECTORY" title="Resident applications" description="Review each application and confirm the accepted room and terms. Approval opens the resident portal." action={<button className="admin-secondary" onClick={refresh}>Refresh records</button>} />
    <AdminMetrics node={node} items={[{ label: 'Awaiting owner approval', value: pending.length, icon: 'imgIconUsers1' }, { label: 'Awaiting email verification', value: apps.filter(a => a.status === 'AWAITING_EMAIL').length, icon: 'imgIconClock' }, { label: 'Held places', value: rooms.reduce((n, r) => n + r.held, 0), icon: 'imgIconBuilding' }, { label: 'Active tenancies', value: rooms.reduce((n, r) => n + r.active, 0), icon: 'imgIconCheck', tone: 'mint' }]} />
    {!properties.length && <section className="admin-panel onboarding-section"><h2>Welcome to your empty workspace</h2><p>Add your property and rooms before residents apply.</p><a className="admin-primary" href="#/account/property">Set up my property</a></section>}
    <ul className="ux-queue-links" aria-label="Application queues">{[
      { value: '', label: 'All', count: apps.length },
      { value: 'PENDING_APPROVAL', label: 'Needs review', count: pending.length },
      { value: 'AWAITING_EMAIL', label: 'Awaiting email', count: apps.filter(a => a.status === 'AWAITING_EMAIL').length },
      { value: 'APPROVED', label: 'Active', count: apps.filter(a => a.tenancy_status === 'ACTIVE').length },
    ].map(queue => <li key={queue.value}><button type="button" aria-pressed={filter === queue.value} onClick={() => setFilter(queue.value)}>{queue.label} <strong>{queue.count}</strong></button></li>)}</ul>
    <div className="onboarding-toolbar"><label className="admin-search"><AdminIcon node={node} name="imgIconSearch1" /><input aria-label="Search applications" type="search" placeholder="Search by name, email or property…" value={query} onChange={e => setQuery(e.target.value)} /></label><label>Show<select aria-label="Filter applications" value={filter} onChange={e => setFilter(e.target.value)}><option value="">All applications</option>{['PENDING_APPROVAL', 'AWAITING_EMAIL', 'CORRECTIONS_REQUESTED', 'REJECTED', 'APPROVED', 'CANCELLED'].map(s => <option key={s} value={s}>{label(s)}</option>)}</select></label></div>
    <p className="ux-results-count" role="status">{shown.length} of {apps.length} applications {(query || filter) && <button type="button" className="admin-link-button" onClick={() => { setQuery(''); setFilter('') }}>Clear filters</button>}</p>
    <AdminTable columns={['Applicant', 'Property / room', 'Status', 'Actions']} empty={apps.length ? 'No applications match your search.' : 'No applications yet. Residents can apply through Sign up.'} rows={shown.map(a => ({ key: a.id, cells: [
      <div><strong>{a.full_name}</strong><small>{a.email}</small><small>{a.contact}</small></div>,
      <div>{a.property_name}<small>{a.room_label || a.offers?.[0]?.terms.label || 'Room terms not selected'}</small></div>,
      <div><AdminStatus>{label(a.status)}</AdminStatus>{a.reservation_status === 'HELD' && <small className="onboarding-held">Reservation still held</small>}{a.review_reason && <small>{a.review_reason}</small>}</div>,
      <ApplicationActions app={a} busy={busy} onReview={setReview} />,
    ] }))} />
    {review && <Dialog busy={busy} title={review.action === 'offer' ? 'Propose revised room terms' : review.action === 'approve' ? 'Approve room assignment' : review.action === 'release' ? 'Cancel and release reserved place' : review.action === 'reject' ? 'Reject application' : 'Request corrections'} error={error} close={closeReview}>
      <p>{review.app.full_name} · {review.app.email}</p><p>{review.action === 'approve' ? 'Confirm the selected room and accepted agreement. Approval starts their tenancy and opens resident services.' : review.action === 'release' ? 'This explicitly frees the held place and cancels the application.' : 'Any existing reservation stays held until you explicitly release it.'}</p>
      <form className="registration-form" onSubmit={e => { e.preventDefault(); const d = new FormData(e.currentTarget); run(async () => { const result = await api<Delivery & { message: string }>('/owner/admissions/' + review.app.id + '/' + review.action, { reason: String(d.get('reason')), ...(review.action === 'offer' ? {roomId:String(d.get('roomId')),roomVersion:Number(d.get('roomVersion')),quote:d.get('quote')===''?null:Number(d.get('quote'))} : {}), ...(review.action === 'approve' ? { roomId: String(d.get('roomId')) } : {}) }); closeReview(); notice((review.action==='approve'?review.app.full_name+' approved. '+(review.app.offers?.[0]?.terms.label||'The room')+' tenancy is active.':result.message) + (result.delivery ? ' ' + (review.action==='approve'?approvalDelivery(result):result.delivery==='FAILED'?'Update saved, but notification email delivery failed.':result.delivery==='LOCAL_FILE'?'No email sent: the update is in the local development mail folder.':'The mail server accepted the update notification.') : '')); refresh() }) }}>
        {review.app.offers?.[0] && (rooms as unknown as RoomTerms[]).find(r=>r.id===review.app.offers?.[0].room_id)?.terms_version!==review.app.offers?.[0]?.room_version && <p className="room-note">The listing has changed since this offer. Send a revised offer and obtain acceptance before approval.</p>}{review.app.offers?.[0] && <details className="room-agreement"><summary>Accepted room terms / Offer {review.app.offers[0].version} / {review.app.offers[0].accepted_at?'Accepted':'Awaiting acceptance'}</summary><Terms compact room={review.app.offers[0].terms}/></details>}
        {review.action === 'offer' && <><label>Room<select name="roomId" required onChange={e=>{const input=e.currentTarget.form?.elements.namedItem('roomVersion') as HTMLInputElement;const room=(rooms as unknown as RoomTerms[]).find(r=>r.id===e.target.value);setProposal(room||null);if(input)input.value=String(room?.terms_version)}} defaultValue=""><option value="" disabled>Choose proposed room</option>{(rooms as unknown as RoomTerms[]).filter(r=>r.property_id===review.app.property_id).map(r=><option value={r.id} key={r.id}>{r.label} / Listing version {r.terms_version}</option>)}</select></label><input name="roomVersion" type="hidden"/>{proposal&&<Terms room={proposal}/>}<label>Applicant monthly quote (PHP; leave blank to use listing)<input name="quote" type="number" min="0" step="0.01"/></label><p>Changes require the applicant to accept the exact new offer before final approval. No place is reserved.</p></>}
        {review.action === 'approve' && <><input type="hidden" name="roomId" value={review.app.offers?.[0]?.room_id||''}/><section className="approval-room"><span>CONFIRMED ROOM</span><strong>{review.app.offers?.[0]?.terms.label||'No room selected'}</strong>{review.app.offers?.[0] && <p>Monthly rent: {(review.app.offers[0].terms.applicant_monthly_rent == null ? 'To be confirmed' : new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP' }).format(review.app.offers[0].terms.applicant_monthly_rent))}</p>}<p>Approval uses only the latest room and terms accepted by the applicant. To change them, send a revised offer first.</p>{!review.app.offers?.[0]?.accepted_at&&<p role="alert">The applicant must accept the latest offer before approval.</p>}</section></>}
        <label>Reason / review notes<textarea name="reason" required rows={4} maxLength={1000} /></label>
        <div className="onboarding-review-actions">
          <button className="admin-primary" disabled={busy || (review.action === 'approve' && !review.app.offers?.[0]?.accepted_at)}>{review.action === 'approve' ? 'Approve & start tenancy' : review.action === 'release' ? 'Confirm cancel & release' : 'Save review'}</button>
          {review.action === 'approve' && <button type="button" className="admin-secondary" disabled={busy}
            onClick={event => switchReview('corrections', event.currentTarget)}>Request corrections</button>}
          {review.action !== 'approve' && review.app.status === 'PENDING_APPROVAL' && <button type="button" className="ux-quiet" disabled={busy}
            onClick={event => switchReview('approve', event.currentTarget)}>Back to review</button>}
        </div>
        {(review.action === 'approve' || (review.action === 'offer' && review.app.reservation_status === 'HELD' && review.app.status !== 'PENDING_APPROVAL')) && <details className="onboarding-more-actions">
          <summary>More actions</summary>
          <div className="onboarding-action-options">
            {review.action === 'approve' && <>
              <button type="button" disabled={busy} onClick={event => switchReview('offer', event.currentTarget)}>Propose revised terms</button>
              <button type="button" disabled={busy} onClick={event => switchReview('reject', event.currentTarget)}>Reject application</button>
            </>}
            {review.app.reservation_status === 'HELD' && <button type="button" disabled={busy}
              onClick={event => switchReview('release', event.currentTarget)}>Cancel & release place</button>}
          </div>
        </details>}
      </form>
    </Dialog>}
  </>
}

function Applicant({ account, run, busy, notice, refresh, error, version }: Tools & { account: Account; error: string; version: number }) {
  const [apps, setApps] = useState<Admission[] | null>(null)
  const [loadError, setLoadError] = useState('')
  const [editing, setEditing] = useState<Admission | null>(null)
  useEffect(() => {
    let active = true
    let checking = false
    async function checkStatus() {
      if (checking) return
      checking = true
      try {
        const applications = await api<Admission[]>('/account/admissions')
        if (!active) return
        if (hasActiveStay(applications)) {
          await loadWorkspaceSession()
          if (active) window.location.replace('#/resident/dashboard')
          return
        }
        setApps(applications.filter(a => a.status !== 'APPROVED')); setLoadError('')
      } catch (e) { if (active) setLoadError(errorText(e)) }
      finally { checking = false }
    }
    const checkVisible = () => { if (document.visibilityState === 'visible') void checkStatus() }
    void checkStatus()
    const interval = window.setInterval(checkVisible, 15000)
    window.addEventListener('focus', checkVisible)
    document.addEventListener('visibilitychange', checkVisible)
    return () => { active = false; window.clearInterval(interval); window.removeEventListener('focus', checkVisible); document.removeEventListener('visibilitychange', checkVisible) }
  }, [version])
  const verified = account.email_verified || Boolean(apps?.some(a => a.email_verified))
  const resend = () => run(async () => {
    const result = await api<Delivery>('/account/verification', {})
    notice(deliveryText(result))
    refresh()
  })
  const primary = apps?.length === 1 ? apps[0] : undefined
  const waiting = primary?.status === 'PENDING_APPROVAL'
  return <div className="application-page resident-content">
    <header className="application-heading resident-page-heading">
      <p className="public-room-eyebrow">Application status</p>
      <h1>{waiting ? 'Waiting for owner approval' : 'Your application'}</h1>
      <p>{waiting ? 'Your email is verified. The owner will review your application.' : 'Check what’s complete and whether you need to take action.'}</p>
    </header>
    {loadError && <div className="application-error" role="alert"><p>{loadError}</p><button className="admin-secondary" onClick={refresh}>Try again</button></div>}
    {!apps && !loadError && <LoadingSkeleton variant="detail" label="Loading your application" />}
    <div className="application-columns"><div className="application-main">
      {apps?.length === 0 && <section className="application-card"><img className="application-status-icon" src="./assets/dashboard/icon-home.svg" alt="" /><h2>Your place is waiting</h2><p>Choose your property to submit an application using this account.</p><a className="admin-primary" href="#/register">Apply to a property</a></section>}
      {apps?.map(a => {
        const correction = a.status === 'CORRECTIONS_REQUESTED'
        const closed = ['REJECTED', 'CANCELLED'].includes(a.status)
        const currentStep = a.email_verified ? 2 : 1
        const title = a.status === 'AWAITING_EMAIL' ? 'Check your inbox' : correction ? 'A few details to update' : a.status === 'REJECTED' ? 'An update from your owner' : a.status === 'CANCELLED' ? 'Application closed' : 'Waiting for owner review'
        const description = a.status === 'AWAITING_EMAIL' ? 'Verify your email address so your property owner can review your application.' : correction ? 'Your owner needs a few corrections before continuing the review. Update your details below.' : a.status === 'REJECTED' ? 'Your owner could not approve this application. Please review their feedback below.' : a.status === 'CANCELLED' ? 'Your owner has cancelled this application. Any reserved place has been released.' : 'Your email is verified. Your property owner will review your details and confirm the room and terms you selected.'
        const room = a.room_label || a.offers?.[0]?.terms.label
        const steps = [
          { title: 'Application submitted', detail: room ? a.property_name + ' · ' + room : a.property_name },
          { title: 'Email verification', detail: a.email },
          { title: 'Owner review', detail: closed ? 'Check your application details below.' : 'We’ll update your status here.' },
        ]
        return <section className={'application-card application-status-card' + (closed || correction ? ' application-needs-attention' : '')} key={a.id} aria-label={label(a.status)}>
          {primary?.id !== a.id || !waiting ? <><span className="application-status-pill">{label(a.status)}</span><h2>{title}</h2><p>{description}</p></> : null}
          <ol className="applicant-timeline" aria-label="Application progress">{steps.map((step, index) => {
            const complete = index < currentStep
            const current = !closed && index === currentStep
            return <li key={step.title} aria-current={current ? 'step' : undefined}>
              <div><strong>{step.title}</strong><small>{step.detail}</small></div>
              <span className="editorial-label" data-tone={complete ? 'mint' : current ? 'warm' : undefined}>
                {complete ? 'Complete' : closed ? 'Not completed' : correction ? 'Changes needed' : index === 1 ? 'Action needed' : a.email_verified ? 'Pending owner approval' : 'Up next'}
              </span>
            </li>
          })}</ol>
          {a.status === 'AWAITING_EMAIL' && <div className="application-verify-action">
            <p>Check your inbox and spam folder for the verification link. If it hasn’t arrived, you can request a new link here.</p>
            <button className="admin-primary" disabled={busy} onClick={resend}>{busy ? 'Sending...' : 'Resend verification email'}</button>
          </div>}
          <ApplicantOffers app={a} run={run} refresh={refresh} busy={busy}/>
          {a.review_reason && <div className="application-feedback"><h3>A note from your owner</h3><p>{a.review_reason}</p></div>}
          {a.reservation_status === 'HELD' && <p className="application-reservation">Your place is still reserved. Only your owner can release it.</p>}
          {correction && <button className="admin-primary" disabled={busy} onClick={() => setEditing(a)}>Edit and resubmit</button>}
          {primary?.id === a.id && <div className="application-refresh"><button className="admin-secondary" disabled={busy} onClick={refresh}>Refresh status</button></div>}
        </section>
      })}
      {apps && !primary && <div className="application-refresh"><span><span className="application-live-dot" aria-hidden="true" />Status updates automatically</span><button className="admin-secondary" disabled={busy} onClick={refresh}>Refresh status</button></div>}
    </div><aside className="application-side">
      <section className="application-card application-account"><h2>Your account</h2><span className={'application-email-state' + (verified ? ' is-verified' : '')}>{verified ? 'Email verified' : 'Verification needed'}</span><dl><dt>Full name</dt><dd>{account.full_name}</dd><dt>Email address</dt><dd>{account.email}</dd><dt>Contact number</dt><dd>{account.contact || 'Not provided'}</dd></dl>{!verified && !apps?.some(a => a.status === 'AWAITING_EMAIL') && <button className="admin-secondary" disabled={busy} onClick={resend}>Resend verification email</button>}</section>
    </aside></div>
    {editing && <Dialog busy={busy} title="Correct application details" close={() => setEditing(null)} error={error}><form className="registration-form" onSubmit={e => { e.preventDefault(); const d = new FormData(e.currentTarget); run(async () => { await api('/account/admissions/' + editing.id + '/corrections', { fullName: String(d.get('fullName')), contact: String(d.get('contact')) }); setEditing(null); notice('Corrections submitted for owner review.'); refresh() }) }}><label>Full name<input name="fullName" required maxLength={100} defaultValue={editing.full_name} /></label><label>Contact number<input name="contact" type="tel" required maxLength={100} defaultValue={editing.contact} /></label><button className="admin-primary" disabled={busy}>Submit corrections</button></form></Dialog>}
  </div>
}

function ApplicantOffers({ app, run, refresh, busy }: { app: Admission; run: Tools['run']; refresh: () => void; busy: boolean }) {
  const [offer, ...previousOffers] = app.offers ?? []
  if (!offer) return <p>Your owner will send room terms for your acceptance before final approval.</p>

  return <section className="room-agreement">
    <details>
      <summary>{offer.accepted_at ? 'Your accepted room agreement' : 'Review the revised room offer'} · Version {offer.version}</summary>
      {offer.reason && <p>{offer.reason}</p>}
      {previousOffers[0] && <>
        <OfferChanges previous={previousOffers[0].terms} current={offer.terms} />
        <p className="room-note">Review the updated room, costs, inclusions, and rules below. Acceptance applies to version {offer.version}.</p>
      </>}
      <Terms room={offer.terms} />
      {previousOffers.map(previous => <details key={previous.id}>
        <summary>Previous offer {previous.version} ({previous.accepted_at ? 'accepted' : 'superseded'})</summary>
        <Terms room={previous.terms} />
      </details>)}
    </details>
    {!offer.accepted_at && <form className="room-offer-actions" onSubmit={event => {
      event.preventDefault()
      void run(async () => {
        await api('/account/admissions/' + app.id + '/accept-offer', { offerId: offer.id })
        refresh()
      })
    }}>
      <label className="room-check"><input type="checkbox" required />I accept this room and pricing offer. Owner approval is still required.</label>
      <button className="admin-primary" disabled={busy} aria-busy={busy}>Accept revised offer</button>
    </form>}
  </section>
}

function OfferChanges({previous,current}:{previous:RoomTerms;current:RoomTerms}){const fields: [keyof RoomTerms,string][]=[['label','Room'],['applicant_monthly_rent','Your monthly rent'],['monthly_rent','Advertised rent'],['security_deposit','Deposit'],['advance_months','Advance months'],['charges','Additional charges'],['inclusions','Inclusions'],['house_rules','House rules']];const changed=fields.filter(([key])=>JSON.stringify(previous[key])!==JSON.stringify(current[key]));return <div className="application-feedback"><h4>Changes from the previous offer</h4>{changed.length?<ul>{changed.map(([key,label])=><li key={key}>{label}: {typeof current[key]==='object'?'Updated; review the breakdown below':String(previous[key]??'Unconfirmed')+' to '+String(current[key]??'Unconfirmed')}</li>)}</ul>:<p>Terms were reissued with no listed field changes.</p>}</div>}
