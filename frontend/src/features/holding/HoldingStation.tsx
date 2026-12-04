import NavigationRegion from '../../shared/NavigationRegion'
import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import HoldingWorkspace from './HoldingWorkspace'
import ResidentDialog from '../../shared/ResidentDialog'
import { AdminHeading, AdminMetrics } from '../owner/AdminUI'
import { getResident } from '../owner/residentsData'
import { useWorkspaceData } from '../../shared/workspaceStore'
import LoadingSkeleton from '../../shared/LoadingSkeleton'
import { HOLDING_CATEGORIES, getHoldingResidents, HOLDING_SLOTS, getHoldingState, useHoldingState } from './holdingData'
import type { HoldingItem, ResidentId } from './holdingData'
import { api, ApiError } from '../auth/registrationApi'
import { useFormFeedback } from '../../shared/FormFeedback'
import { useRecordHighlights } from '../../shared/useRecordHighlights'
import './HoldingStation.css'

type Tab = 'records' | 'inquiry'
type Modal = { mode: 'pickup' | 'details' | 'edit' | 'release' | 'delete'; id: number } | { mode: 'all' | 'history' }
type Visitor = { name: string; idNumber: string }
const asset = (name: string) => './assets/dashboard/' + name

function residentName(id: ResidentId) {
  return getHoldingResidents()[id]?.name ?? id
}
function value(data: FormData, key: string) { return String(data.get(key) ?? '').trim() }
const fieldMessages: Record<string, { label: string; message: string }> = {
  residentId: { label: 'Held for (resident)', message: 'Choose an active resident receiving the package.' },
  description: { label: 'Item description', message: 'Describe the item in 150 characters or fewer.' },
  slot: { label: 'Storage slot', message: 'Choose an available shelf. The selected shelf may have been taken.' },
  idType: { label: 'ID type presented', message: 'Select the type of ID the claimant presented.' },
  idLastFour: { label: 'Last four characters of ID', message: 'Enter exactly four letters or numbers from the end of the ID.' },
  idNumber: { label: 'Last four characters of ID', message: 'Enter exactly four letters or numbers from the end of the ID.' },
  visitorName: { label: 'Visitor name', message: 'Enter the visitor’s name.' },
  claimedBy: { label: 'Claimed by', message: 'Enter the name of the person collecting the package.' },
  pickupCode: { label: 'Pickup code', message: 'Enter the six-digit pickup code shown in the resident’s Holding Station.' },
  verifiedId: { label: 'ID checked', message: 'Confirm you checked the claimant’s ID.' },
  authorized: { label: 'Resident authorization', message: 'Confirm the resident authorized this representative.' },
  signed: { label: 'Receipt confirmed', message: 'Confirm the claimant received the package.' },
}

function holdingMessage(error: unknown, fallback: string) {
  if (!(error instanceof ApiError) || error.status >= 500) return 'We could not reach Holding Station. Check your connection and try again.'
  if (error.code === 'ITEM_NOT_READY') return 'This package has already been collected. Open Collection history for the release details.'
  if (error.status === 404) return 'This record is no longer available. Close the dialog and refresh Holding Station.'
  if (error.status === 401 || error.status === 403) return 'Your session could not be verified. Sign in again to continue.'
  return fallback
}

type HoldingFeedback = ReturnType<typeof useFormFeedback>
function reportHoldingFields(error: unknown, form: HTMLFormElement, feedback: HoldingFeedback) {
  if (!(error instanceof ApiError)) return false
  if (error.code === 'INVALID_PICKUP_CODE') {
    feedback.report(form, [{ name: 'pickupCode', label: 'Pickup code', message: 'This code does not match the package. Ask the resident to open its pickup details and check the code.' }])
    return true
  }
  const nameByCode: Record<string, string> = {
    SLOT_OCCUPIED: 'slot', RESIDENT_NOT_FOUND: 'residentId', ID_NOT_VERIFIED: 'verifiedId',
    AUTHORIZATION_REQUIRED: 'authorized', RECEIPT_REQUIRED: 'signed',
  }
  const names = error.code && nameByCode[error.code] ? [nameByCode[error.code]] : error.fields.map(field => field.field === 'applicationId' ? 'residentId'
    : field.field === 'idLastFour' && form.elements.namedItem('idNumber') ? 'idNumber' : field.field)
  const issues = [...new Set(names)].filter(name => Object.hasOwn(fieldMessages, name) && form.elements.namedItem(name))
    .map(name => ({ name, ...fieldMessages[name] }))
  if (issues.length) feedback.report(form, issues)
  return issues.length > 0
}
function Status({ item }: { item: HoldingItem }) {
  return <span className={'hs-tag ' + (item.status === 'Ready' ? 'hs-ready' : 'hs-collected')}>{item.status === 'Ready' ? 'Ready for pickup' : 'Collected'}</span>
}

export default function HoldingStation({ admin = false }: { admin?: boolean }) {
  const { state, scope, loadError, loading, refresh } = useHoldingState()
  const records = useRecordHighlights(scope, loading || loadError ? null : new Map(
    state.items.map(item => [String(item.id), JSON.stringify([item.status, item.slot, item.description])]),
  ))
  const residents = useWorkspaceData(getHoldingResidents)
  const itemRoom = (item: HoldingItem) => item.room || residents[item.residentId]?.room || '—'
  const [registerOpen, setRegisterOpen] = useState(false)
  const [registrationResidentId, setRegistrationResidentId] = useState('')
  const [tab, setTab] = useState<Tab>('records')
  const [tabStep, setTabStep] = useState<number | null>(null)
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState('all')
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const recordFeedback = useFormFeedback()
  const releaseFeedback = useFormFeedback()
  const inquiryFeedback = useFormFeedback()
  const [dark, setDark] = useState(false)
  const [modal, setModal] = useState<Modal | null>(null)
  const [matches, setMatches] = useState<number[] | null>(null)
  const [visitor, setVisitor] = useState<Visitor | null>(null)
  const selected = modal && 'id' in modal ? state.items.find(item => item.id === modal.id) : undefined
  const selectedCollected = modal?.mode === 'release' && selected?.status === 'Claimed'
  const ready = state.items.filter(item => item.status === 'Ready')
  const collected = state.items.filter(item => item.status === 'Claimed').reverse()
  const held = ready.length
  const registrationPropertyId = residents[registrationResidentId]?.propertyId
  const occupied = state.items.filter(item => item.status === 'Ready' &&
    (!registrationPropertyId || item.propertyId === registrationPropertyId)).map(item => item.slot)
  const selectedPropertyOccupied = state.items.filter(item => item.status === 'Ready' &&
    (!selected?.propertyId || item.propertyId === selected.propertyId)).map(item => item.slot)
  const visible = state.items.filter(item => (filter === 'all' || item.status === filter) &&
    [item.code, item.description, residentName(item.residentId), item.tracking, itemRoom(item), item.slot].join(' ').toLowerCase().includes(query.trim().toLowerCase()))
  const matchItems = state.items.filter(item => matches?.includes(item.id) && item.status === 'Ready')

  useEffect(() => { document.title = 'Holding station | Haruhay' }, [])

  function open(next: Modal) { setError(''); releaseFeedback.reset(); setModal(next) }

  async function addItem(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    setError('')
    const form = event.currentTarget
    const data = new FormData(form)
    const current = getHoldingState()
    const residentId = value(data, 'residentId') as ResidentId
    const description = value(data, 'description')
    const slot = value(data, 'slot')
    const propertyId = residents[residentId]?.propertyId
    const invalid = [
      ...(getResident(residentId)?.status !== 'Active' ? ['residentId'] : []),
      ...(!description ? ['description'] : []),
      ...(!HOLDING_SLOTS.includes(slot) || current.items.some(item => item.status === 'Ready' &&
        (!propertyId || item.propertyId === propertyId) && item.slot === slot) ? ['slot'] : []),
    ]
    if (!recordFeedback.validate(form, invalid.map(name => ({ name, ...fieldMessages[name] })))) return
    setBusy(true)
    try {
      await api('/owner/holding-items', {
        applicationId: residentId,
        description,
        slot,
        category: value(data, 'category'),
        depositor: value(data, 'depositor'),
        sender: value(data, 'sender'),
        tracking: value(data, 'tracking'),
      })
      void refresh().catch(() => {})
      setNotice('Holding record saved. Ready for pickup.')
      setTab('records')
      setRegisterOpen(false)
      setRegistrationResidentId('')
      setQuery('')
      setFilter('all')
    } catch (error) {
      if (!reportHoldingFields(error, form, recordFeedback)) setError(holdingMessage(error, 'The package could not be recorded. Check the details and try again.'))
    } finally { setBusy(false) }
  }

  async function searchInquiry(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    setError('')
    const form = event.currentTarget
    const data = new FormData(form)
    const name = value(data, 'visitorName')
    const idNumber = value(data, 'idNumber')
    const residentId = value(data, 'residentId')
    const tracking = value(data, 'tracking')
    const invalid = [
      ...(!name ? [{ name: 'visitorName', ...fieldMessages.visitorName }] : []),
      ...(!residentId && !tracking ? [{ name: 'residentId', label: 'Looking for (resident)', message: 'Choose a resident or enter a tracking number.' }] : []),
    ]
    if (!inquiryFeedback.validate(form, invalid)) return
    setBusy(true)
    try {
      const result = await api<{ matches: HoldingItem[] }>('/owner/holding-inquiries', {
        visitorName: name,
        idType: value(data, 'idType'),
        idLastFour: idNumber.slice(-4),
        applicationId: residentId || null,
        tracking,
        purpose: value(data, 'purpose'),
      })
      void refresh().catch(() => {})
      setMatches(result.matches.map(item => item.id))
      setVisitor({ name, idNumber: idNumber.slice(-4) })
    } catch (error) {
      if (!reportHoldingFields(error, form, inquiryFeedback))
        setError(holdingMessage(error, 'We could not search for the package. Check the resident or tracking number and try again.'))
    } finally { setBusy(false) }
  }

  async function saveModal(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy || selectedCollected) return
    setError('')
    if (!selected || !modal) return
    const form = event.currentTarget
    const data = new FormData(form)
    const current = getHoldingState()
    const item = current.items.find(entry => entry.id === selected.id)
    if (!item) { setError('This item is no longer available. Close this dialog and refresh the records.'); return }
    const missingAuthorization = value(data, 'relationship') === 'Authorized representative' && !data.has('authorized')
    if (!releaseFeedback.validate(form, missingAuthorization ? [{ name: 'authorized', ...fieldMessages.authorized }] : [])) return
    setBusy(true)
    try {
      if (modal.mode === 'edit') {
        const description = value(data, 'description')
        const slot = value(data, 'slot')
        if (!description) { setError('Description is required.'); return }
        await api(`/owner/holding-items/${item.id}/edit`, { description, slot })
      } else if (modal.mode === 'release') {
        const relationship = value(data, 'relationship')
        await api(`/owner/holding-items/${item.id}/release`, {
          claimedBy: value(data, 'claimedBy'),
          relationship,
          idType: value(data, 'idType'),
          idLastFour: value(data, 'idLastFour'),
          pickupCode: value(data, 'pickupCode') || null,
          verifiedId: true,
          authorized: data.has('authorized'),
          signed: true,
        })
      } else if (modal.mode === 'delete') {
        await api(`/owner/holding-items/${item.id}/delete`, {})
      }
      void refresh().catch(() => {})
      setNotice(modal.mode === 'release' ? 'Item released and transaction recorded.' : modal.mode === 'delete' ? 'Record archived. Its history was retained.' : 'Record updated.')
      setModal(null)
      setVisitor(null)
    } catch (error) {
      if (!reportHoldingFields(error, form, releaseFeedback)) setError(holdingMessage(error, 'The package could not be updated. Check the details and try again.'))
    } finally { setBusy(false) }
  }

  function pickupCard(item: HoldingItem) {
    const isLetter = item.category === 'Letter / document'
    return <article className="hs-card hs-pickup-card" key={item.id} data-live-record={item.id}>
      <h3>{item.description}</h3>
      <p className="hs-meta"><img src={asset(isLetter ? 'holding-file.svg' : 'holding-box-card.svg')} width={isLetter ? 34 : 38} height={isLetter ? 34 : 38} alt="" /><span>Received {item.received}</span></p>
      <div className="hs-card-footer"><span className="hs-tag">Shelf {item.slot}</span><button className="hs-button" type="button" onClick={() => open({ mode: 'pickup', id: item.id })}>View pickup details</button></div>
    </article>
  }

  const recordForm = <form className="hs-form" onSubmit={addItem} noValidate onChange={event => {
    if (event.target instanceof HTMLInputElement || event.target instanceof HTMLSelectElement) recordFeedback.clear(event.target.name)
  }}>
          {recordFeedback.summary && <div className="hs-full">{recordFeedback.summary}</div>}
          <label>Held for (resident)<select name="residentId" {...recordFeedback.fieldProps('residentId')} required defaultValue="" onChange={event => setRegistrationResidentId(event.target.value)}><option value="" disabled>Select resident</option>{Object.entries(residents).map(([id, resident]) => <option key={id} value={id}>{residentName(id as ResidentId)} • Room {resident.room}</option>)}</select>{recordFeedback.fieldError('residentId')}</label>
          <label>Category<select name="category">{HOLDING_CATEGORIES.map(category => <option key={category}>{category}</option>)}</select></label>
          <label className="hs-full">Item description<input name="description" {...recordFeedback.fieldProps('description')} placeholder="e.g. Parcel in a medium box" maxLength={150} required />{recordFeedback.fieldError('description')}</label>
          <label>Dropped off by<select name="depositor"><option>Courier / sender</option><option>Visitor</option><option>Resident</option></select></label>
          <label>Sender / carrier name<input name="sender" maxLength={100} /></label>
          <label>Tracking number (optional)<input name="tracking" maxLength={100} /></label>
          <label>Storage slot<select name="slot" {...recordFeedback.fieldProps('slot')} required defaultValue=""><option value="" disabled>Select an available shelf</option>{HOLDING_SLOTS.map(slot => <option key={slot} value={slot} disabled={occupied.includes(slot)}>{slot}{occupied.includes(slot) ? ' (occupied)' : ''}</option>)}</select>{recordFeedback.fieldError('slot')}</label>
          {occupied.length >= HOLDING_SLOTS.length && <p className="hs-warning hs-full">All shelves are occupied. Release an item before recording another delivery.</p>}
          <div className="hs-actions hs-full hs-form-actions"><button type="button" className="hs-button" disabled={busy} onClick={event => event.currentTarget.closest('dialog')?.requestClose()}>Cancel</button><button className="hs-button hs-primary" type="submit" disabled={busy || occupied.length >= HOLDING_SLOTS.length}>{busy ? 'Saving package…' : 'Save holding record'}</button></div>
        </form>

  return <HoldingWorkspace admin={admin} notice={notice} onNotice={setNotice} onDismissNotice={() => setNotice('')}>
    <div ref={records} className={'resident-content hs-content' + (dark ? ' hs-dark' : '')}>
      {!admin ? <header className="resident-page-heading hs-heading">
        <div><span>YOUR DELIVERIES</span><h1>Holding station</h1><p>Every item is kept safely until you are ready to collect.</p></div>
        <div className="hs-view-controls">
          <button className="hs-button" type="button" aria-pressed={dark} onClick={() => setDark(!dark)}>{dark ? 'Light' : 'Dark'}</button>
        </div>
      </header> : <AdminHeading eyebrow="DELIVERIES AND SAFEKEEPING" title="Holding station management" description="Know what arrived, where it is stored, and who collected it." action={<button className="admin-primary" onClick={() => { setError(''); setRegistrationResidentId(''); setRegisterOpen(true) }}>Register package</button>} />}
      {loadError && <div className="hs-error" role="alert">{loadError} <button className="hs-button" type="button" onClick={() => void refresh().catch(() => {})}>Try again</button></div>}

      {loading ? <LoadingSkeleton variant="dashboard" label="Loading packages" /> : <>
      {!admin ? <section className="hs-hero" aria-label="Holding station summary">
        <img src={asset('holding-box-hero.svg')} width="39" height="39" alt="" />
        <div><h2>{loadError ? 'Pickup status unavailable' : ready.length ? 'Pick up at the front desk' : 'Nothing waiting right now'}</h2>
          <p>{loadError ? 'Try refreshing your delivery records.' : ready.length
            ? 'Show your resident ID or pickup code when you collect a package.'
            : 'New deliveries will appear here when the front desk records them.'}</p>
          {!loadError && <dl className="hs-summary-counts">
            <div><dt>Ready for pickup</dt><dd>{ready.length}</dd></div>
            <div><dt>Collected</dt><dd>{collected.length}</dd></div>
          </dl>}
        </div>
      </section> : <><AdminMetrics node="18:2419" items={[{ value: held, label: 'Pending pickups', icon: 'imgIconBox1' }, { value: state.items.filter(item => item.status === 'Claimed').length, label: 'Collected items', icon: 'imgIconCheck', tone: 'mint' }, { value: state.items.length, label: 'Recorded items', icon: 'imgIconUpload' }]} /><div className="admin-section-heading"><h2>Received items</h2><button className="admin-link-button" onClick={() => open({ mode: 'history' })}>View history →</button></div></>}

      {!admin ? <>
        <section aria-labelledby="hs-ready-title">
          <div className="hs-section-heading"><h2 id="hs-ready-title">Ready for pickup</h2><button type="button" onClick={() => open({ mode: 'all' })}>View all <span aria-hidden="true">→</span></button></div>
          <div className="hs-pickup-grid">{ready.length ? ready.slice(0, 2).map(pickupCard) : <p className="hs-empty">No items to collect. Your next delivery will appear here.</p>}</div>
        </section>
        <section aria-labelledby="hs-collected-title">
          <div className="hs-section-heading hs-history-heading"><h2 id="hs-collected-title">Recently collected</h2><button type="button" onClick={() => open({ mode: 'history' })}>History <span aria-hidden="true">→</span></button></div>
          {collected.length ? collected.slice(0, 3).map(item => <article className="hs-card hs-collected-card" key={item.id} data-live-record={item.id}><div><h3>{item.description}</h3><span className="hs-tag hs-collected">Collected {item.claimed}</span></div><p>{item.code} • {itemRoom(item)} • Front desk</p></article>) : <p className="hs-empty">Nothing collected yet.</p>}
        </section>
      </> : <>
        <nav className="hs-tabs" aria-label="Front desk sections">{([['records', 'Holding records'], ['inquiry', 'Walk-in inquiries']] as const).map(([id, title]) => <button key={id} type="button" aria-current={tab === id ? 'page' : undefined} onClick={() => { if (tab !== id) { setTab(id); setTabStep(step => (step ?? 0) + 1); setError('') } }}>{title}</button>)}</nav>
        <NavigationRegion step={tabStep} variant={tab === 'records' ? 'list' : 'detail'} label={tab === 'records' ? 'Loading holding records' : 'Loading walk-in inquiries'}>
        {error && !modal && !registerOpen && <p className="hs-error" role="alert">{error}</p>}
        {tab === 'records' && <>
          <div className="hs-toolbar"><label>Find a package<input type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder="Code, item, resident or tracking number" /></label><label>Status<select value={filter} onChange={event => setFilter(event.target.value)}><option value="all">All statuses</option><option value="Ready">Ready for pickup</option><option value="Claimed">Collected</option></select></label><button type="button" className="hs-button hs-primary" onClick={() => { setRegistrationResidentId(''); recordFeedback.reset(); setRegisterOpen(true); setError('') }}>Record held item</button></div>
          <p className="ux-results-count hs-status-summary" role="status">{visible.length} of {state.items.length} holding records</p><div className="hs-table-wrap"><table className="hs-table" role="table"><caption className="hs-sr-only">Holding station records</caption><thead role="rowgroup"><tr role="row"><th role="columnheader" scope="col">Item</th><th role="columnheader" scope="col">Held for</th><th role="columnheader" scope="col">Shelf</th><th role="columnheader" scope="col">Received</th><th role="columnheader" scope="col">Status</th><th role="columnheader" scope="col">Actions</th></tr></thead><tbody role="rowgroup">
            {visible.map(item => <tr role="row" key={item.id} data-live-record={item.id}><th scope="row" role="rowheader" data-label="Item">{item.description}<small>{item.code}{item.tracking && ' • ' + item.tracking}</small></th><td role="cell" data-label="Recipient">{residentName(item.residentId)}<small>{itemRoom(item)}</small></td><td role="cell" data-label="Storage slot">{item.slot}</td><td role="cell" data-label="Received">{item.received}</td><td role="cell" data-label="Status"><Status item={item} /></td><td role="cell" data-label="Actions"><div className="hs-actions">{item.status === 'Ready' && <button className="hs-button hs-primary" type="button" onClick={() => { setVisitor(null); open({ mode: 'release', id: item.id }) }}>Release</button>}<button className="hs-button" type="button" onClick={() => open({ mode: 'details', id: item.id })}>Details</button><button className="hs-button" type="button" onClick={() => open({ mode: 'edit', id: item.id })}>Edit</button><button className="hs-button hs-danger" type="button" onClick={() => open({ mode: 'delete', id: item.id })}>Delete</button></div></td></tr>)}
            {!visible.length && <tr><td colSpan={6} className="hs-empty">{query || filter !== 'all' ? <>No packages match these filters. <button type="button" className="admin-link-button" onClick={() => { setQuery(''); setFilter('all') }}>Clear filters</button></> : 'No packages recorded yet.'}</td></tr>}
          </tbody></table></div>
        </>}
        {tab === 'inquiry' && <>
          <section className="hs-card"><h2>Walk-in inquiry</h2><p className="hs-subtitle">Record the visitor’s details and look for a held item.</p><form className="hs-form" onSubmit={searchInquiry} noValidate onChange={event => {
            if (event.target instanceof HTMLInputElement || event.target instanceof HTMLSelectElement) inquiryFeedback.clear(event.target.name === 'tracking' ? 'residentId' : event.target.name)
          }}>
            {inquiryFeedback.summary && <div className="hs-full">{inquiryFeedback.summary}</div>}
            <label>Visitor name<input name="visitorName" {...inquiryFeedback.fieldProps('visitorName')} maxLength={100} required />{inquiryFeedback.fieldError('visitorName')}</label><label>ID type<select name="idType" {...inquiryFeedback.fieldProps('idType')}><option>Student ID</option><option>Driver’s license</option><option>UMID</option><option>National ID</option></select>{inquiryFeedback.fieldError('idType')}</label>
            <label>Last four characters of ID<input name="idNumber" {...inquiryFeedback.fieldProps('idNumber')} maxLength={4} pattern="[A-Za-z0-9]{4}" required />{inquiryFeedback.fieldError('idNumber')}</label><label>Purpose<select name="purpose"><option>Pick up item</option><option>Ask about a delivery</option></select></label>
            <label>Looking for (resident)<select name="residentId" {...inquiryFeedback.fieldProps('residentId')} defaultValue=""><option value="">Not sure</option>{Object.keys(residents).map(id => <option value={id} key={id}>{residentName(id as ResidentId)}</option>)}</select>{inquiryFeedback.fieldError('residentId')}</label>
            <label>Tracking number<input name="tracking" placeholder="Optional when resident is selected" maxLength={100} /></label>
            <div className="hs-actions hs-full hs-form-actions"><button type="submit" className="hs-button hs-primary" disabled={busy}>Search holding records</button></div>
          </form></section>
          {matches !== null && <section aria-label="Inquiry results" aria-live="polite"><p className={matchItems.length ? 'hs-success' : 'hs-warning'}>{matchItems.length ? matchItems.length + ' matching item' + (matchItems.length === 1 ? '' : 's') + ' ready for pickup.' : 'No matching items are ready for pickup. Check the resident or tracking number.'}</p>{matchItems.map(item => <article className="hs-card hs-match" key={item.id}><div><h3>{item.description}</h3><p>{item.code} • {residentName(item.residentId)} • {itemRoom(item)} • Shelf {item.slot}</p></div><button className="hs-button hs-primary" type="button" onClick={() => open({ mode: 'release', id: item.id })}>Release</button></article>)}</section>}
          <div className="hs-section-heading"><h2>Inquiry log</h2></div><div className="hs-table-wrap"><table className="hs-table"><caption className="hs-sr-only">Walk-in inquiry log</caption><thead><tr><th>Time</th><th>Visitor</th><th>ID</th><th>Looking for</th><th>Purpose</th><th>Result</th></tr></thead><tbody>{state.inquiries.map(entry => <tr key={entry.id}><td>{entry.time}</td><td>{entry.name}</td><td>{entry.identity}</td><td>{entry.lookingFor}</td><td>{entry.purpose}</td><td>{entry.result}</td></tr>)}{!state.inquiries.length && <tr><td colSpan={6} className="hs-empty">No inquiries yet.</td></tr>}</tbody></table></div>
        </>}
        </NavigationRegion>
      </>}
      </>}
      {admin && registerOpen && <ResidentDialog title="Register a package" eyebrow="HOLDING STATION" busy={busy} onClose={() => { setRegisterOpen(false); setRegistrationResidentId(''); setError('') }}>{error && <p className="hs-error" role="alert">{error}</p>}{recordForm}</ResidentDialog>}
      {modal && <ResidentDialog className="hs-dialog" busy={busy} onClose={() => { setModal(null); setError('') }} footerNote="" title={modal.mode === 'all' ? 'All items ready for pickup' : modal.mode === 'history' ? 'Collection history' : modal.mode === 'delete' ? 'Delete this record?' : modal.mode === 'release' ? 'Release held item' : modal.mode === 'edit' ? 'Edit holding record' : modal.mode === 'pickup' ? 'Pickup details' : 'Holding record details'}>
          {error && <p className="hs-error" role="alert">{error}</p>}
          {'id' in modal && !selected && <p className="hs-warning" role="status">This package is no longer listed. Close this dialog to return to the current records.</p>}
          {(modal.mode === 'all' || modal.mode === 'history') && <div className="hs-dialog-list">{(modal.mode === 'all' ? ready : collected).map(item => <article key={item.id} className="hs-list-item"><h3>{item.description}</h3><p>{item.code} • Shelf {item.slot}</p><p>{modal.mode === 'all' ? 'Received ' + item.received : 'Collected ' + item.claimed}</p><button className="hs-button" type="button" onClick={() => open({ mode: modal.mode === 'all' ? 'pickup' : 'details', id: item.id })}>View details</button></article>)}{!(modal.mode === 'all' ? ready : collected).length && <p className="hs-empty">No items to show.</p>}</div>}
          {selected && <>
            <h3 className="hs-dialog-item">{selected.description}</h3><p className="hs-subtitle">{selected.code} • Shelf {selected.slot} • {itemRoom(selected)}</p>
            {modal.mode === 'pickup' && (selected.status === 'Claimed'
              ? <p className="hs-warning" role="status">This package has already been collected. Open Collection history for details.</p>
              : selected.pin ? <><p>Show this pickup code or your resident ID at the front desk.</p><div className="hs-pickup-code" aria-label={'Pickup code ' + selected.pin}>{selected.pin}</div><p className="hs-subtitle">Received {selected.received}{selected.sender && ' • From ' + selected.sender}</p></>
                : <p className="hs-warning" role="status">The pickup code is unavailable. Show your resident ID at the front desk.</p>)}
            {modal.mode === 'details' && <><dl className="hs-detail-list"><div><dt>Held for</dt><dd>{residentName(selected.residentId)}</dd></div><div><dt>Category</dt><dd>{selected.category}</dd></div><div><dt>Dropped off by</dt><dd>{selected.sender || 'Not provided'} • {selected.depositor}</dd></div><div><dt>Tracking number</dt><dd>{selected.tracking || 'Not provided'}</dd></div><div><dt>Status</dt><dd><Status item={selected} /></dd></div></dl><h3>Status history</h3><ul className="hs-log">{selected.history.map((line, index) => <li key={index}>{line}</li>)}</ul></>}
            {selectedCollected && <p className="hs-warning" role="status">This package has already been collected. Open Collection history for details.</p>}
            {(modal.mode === 'edit' || modal.mode === 'release' || modal.mode === 'delete') && <form className="hs-form hs-modal-form" key={modal.mode + selected.id} onSubmit={saveModal} noValidate onChange={event => {
              if (event.target instanceof HTMLInputElement || event.target instanceof HTMLSelectElement) releaseFeedback.clear(event.target.name)
            }}>
              {releaseFeedback.summary && <div className="hs-full">{releaseFeedback.summary}</div>}
              {modal.mode === 'edit' && <>
                <label>Item description<input name="description" {...releaseFeedback.fieldProps('description')} defaultValue={selected.description} maxLength={150} required />{releaseFeedback.fieldError('description')}</label>
                <label>Storage slot<select name="slot" {...releaseFeedback.fieldProps('slot')} defaultValue={selected.slot} required>{HOLDING_SLOTS.map(slot => <option value={slot} key={slot} disabled={selected.status === 'Ready' && slot !== selected.slot && selectedPropertyOccupied.includes(slot)}>{slot}{selected.status === 'Ready' && slot !== selected.slot && selectedPropertyOccupied.includes(slot) ? ' (occupied)' : ''}</option>)}</select>{releaseFeedback.fieldError('slot')}</label>
              </>}
              {modal.mode === 'release' && <>
                <label>ID type presented<select name="idType" {...releaseFeedback.fieldProps('idType')} required defaultValue=""><option value="" disabled>Select ID type</option><option>Student ID</option><option>Driver's license</option><option>UMID</option><option>National ID</option><option>Passport</option><option>Other government ID</option></select>{releaseFeedback.fieldError('idType')}</label>
                <label>Last four characters of ID presented<input name="idLastFour" {...releaseFeedback.fieldProps('idLastFour')} defaultValue={visitor?.idNumber ?? ''} placeholder="e.g. 1234" maxLength={4} pattern="[A-Za-z0-9]{4}" required />{releaseFeedback.fieldError('idLastFour')}</label>
                <label>Claimed by<input name="claimedBy" {...releaseFeedback.fieldProps('claimedBy')} defaultValue={visitor?.name ?? residentName(selected.residentId)} maxLength={100} required />{releaseFeedback.fieldError('claimedBy')}</label>
                <label>Relationship to resident<select name="relationship"><option value="Owner">Resident</option><option>Authorized representative</option></select></label>
                <label>Pickup code (optional)<input name="pickupCode" {...releaseFeedback.fieldProps('pickupCode')} inputMode="numeric" autoComplete="off" pattern="[0-9]{6}" maxLength={6} />{releaseFeedback.fieldError('pickupCode')}</label>
                <label className="hs-checkbox"><input name="verifiedId" {...releaseFeedback.fieldProps('verifiedId')} type="checkbox" required /><span>I checked the presented ID and confirmed it matches the claimant{releaseFeedback.fieldError('verifiedId')}</span></label>
                <label className="hs-checkbox"><input name="authorized" {...releaseFeedback.fieldProps('authorized')} type="checkbox" /><span>Resident authorization checked (required for a representative){releaseFeedback.fieldError('authorized')}</span></label>
                <label className="hs-checkbox"><input name="signed" {...releaseFeedback.fieldProps('signed')} type="checkbox" required /><span>Claimant confirmed receipt{releaseFeedback.fieldError('signed')}</span></label>
              </>}
                {modal.mode === 'delete' && <p>{'This archives the holding record and keeps its transaction history for accountability.'}</p>}
              <div className="hs-actions hs-form-actions"><button type="button" className="hs-button" disabled={busy} onClick={event => event.currentTarget.closest('dialog')?.requestClose()}>Cancel</button><button type="submit" disabled={busy || selectedCollected} className={'hs-button ' + (modal.mode === 'delete' ? 'hs-delete' : 'hs-primary')}>{modal.mode === 'edit' ? 'Save changes' : modal.mode === 'release' ? 'Confirm release' : 'Delete record'}</button></div>
            </form>}
          </>}
          {(modal.mode === 'all' || modal.mode === 'history' || modal.mode === 'pickup' || modal.mode === 'details') && <div className="hs-actions hs-form-actions"><button className="hs-button hs-primary" type="button" onClick={() => setModal(null)}>Done</button></div>}
      </ResidentDialog>}
    </div>
  </HoldingWorkspace>
}

