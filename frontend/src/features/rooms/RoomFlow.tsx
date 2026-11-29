import { workspaceStorageKey } from '../../app/workspaceSession'
import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { api } from '../auth/registrationApi'
import ResidentDialog from '../../shared/ResidentDialog'
import './RoomFlow.css'

export type Charge = { name:string; basis:string; amount:number|null; notes:string }
export type RoomTerms = { id:string; property_id:string; property_name:string; label:string; capacity:number; room_type:string; terms_version:number; description:string; published:boolean; accepting_applications:boolean; pricing_basis:string; monthly_rent:number|null; applicant_monthly_quote:number|null; applicant_monthly_rent?:number|null; security_deposit:number|null; advance_months:number|null; inclusions:string; house_rules:string; charges:Charge[]; available:number; move_in_known_subtotal?:number; estimate_incomplete?:boolean }
export type RoomOffer = { id:string; version:number; room_version:number; room_id:string; accepted_at:string|null; reason:string; terms:RoomTerms }
const money=(n:number|null|undefined)=>n==null?'To be confirmed':new Intl.NumberFormat('en-PH',{style:'currency',currency:'PHP'}).format(n)
const basis = (value: string) => ({ PRIVATE: 'Private', SHARED: 'Shared', PER_PERSON: 'Per person', PER_ROOM: 'Per room', INCLUDED: 'Included in rent', FIXED_MONTHLY: 'Fixed monthly charge', FIXED_MOVE_IN: 'One-time move-in charge', USAGE_BASED: 'Based on usage', TO_CONFIRM: 'To be confirmed' }[value] || value)
function applicantRent(room: RoomTerms) {
  if (room.applicant_monthly_rent !== undefined) return room.applicant_monthly_rent
  return room.applicant_monthly_quote ?? (room.pricing_basis === 'PER_PERSON' || room.capacity === 1 ? room.monthly_rent : null)
}

function knownMoveIn(room: RoomTerms) {
  const fixed = room.charges.filter(charge => ['FIXED_MOVE_IN', 'FIXED_MONTHLY'].includes(charge.basis))
    .reduce((total, charge) => total + (charge.amount ?? 0), 0)
  return room.move_in_known_subtotal ?? (room.security_deposit ?? 0) + (applicantRent(room) ?? 0) * (room.advance_months ?? 0) + fixed
}

export function Terms({ room, compact = false }: { room: RoomTerms; compact?: boolean }) {
  const monthly = applicantRent(room)
  return <div className={'room-terms editorial-room-terms' + (compact ? ' compact' : '')}>
    <div className="editorial-room-description">
      {!compact && <div className="room-placeholder"><img src="./assets/dashboard/icon-home.svg" width="32" height="32" alt="" /><span>Room photos not yet available</span></div>}
      <h3>{room.label}</h3>
      <p>{room.property_name} · {basis(room.room_type)} · Capacity {room.capacity}</p>
      {room.description && <p className="room-multiline">{room.description}</p>}
      <h4>Inclusions</h4>
      <p className="room-multiline">{room.inclusions || 'Confirm inclusions with the property owner.'}</p>
      <h4>House rules</h4>
      <p className="room-multiline">{room.house_rules || 'Confirm house rules with the property owner.'}</p>
    </div>
    <section className="editorial-room-costs">
      <h4>Rent and move-in costs</h4>
      <dl>
        <div><dt>Advertised monthly rent ({basis(room.pricing_basis).toLowerCase()})</dt><dd>{money(room.monthly_rent)}</dd></div>
        <div><dt>Your monthly rent</dt><dd>{money(monthly)}</dd></div>
        <div><dt>Security deposit</dt><dd>{money(room.security_deposit)}</dd></div>
        <div><dt>Advance rent{room.advance_months == null ? '' : ' (' + room.advance_months + ' months)'}</dt><dd>{money(monthly == null || room.advance_months == null ? null : monthly * room.advance_months)}</dd></div>
        {room.charges.map((charge, index) => <div className="room-charge" key={index}>
          <dt>{charge.name}<small>{basis(charge.basis)}{charge.notes ? ' · ' + charge.notes : ''}</small></dt>
          <dd>{charge.basis === 'INCLUDED' ? 'Included' : charge.amount == null ? basis(charge.basis) : money(charge.amount)}</dd>
        </div>)}
        <div className="editorial-cost-total"><dt>Known move-in subtotal</dt><dd>{money(knownMoveIn(room))}</dd></div>
      </dl>
      <p className="room-note">This estimate excludes usage-based and unconfirmed charges. It includes fixed monthly charges once.</p>
    </section>
  </div>
}

export function RoomPicker({ property, onChoose, browse }: { property: string; onChoose: (room: RoomTerms | null) => void; browse: boolean }) {
  const [rooms, setRooms] = useState<RoomTerms[]>([])
  const [error, setError] = useState('')
  const [view, setView] = useState<RoomTerms | null>(null)
  const [selected, setSelected] = useState('')
  const [roomType, setRoomType] = useState('')
  const [loading, setLoading] = useState(true)
  const [reload, setReload] = useState(0)
  useEffect(() => {
    let active = true
    api<RoomTerms[]>('/public/rooms?propertyId=' + encodeURIComponent(property))
      .then(records => { if (active) setRooms(records) })
      .catch(error => { if (active) setError(error.message) })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [property, reload])
  const visible = rooms.filter(room => !roomType || room.room_type === roomType)
  function choose(room: RoomTerms) {
    setSelected(room.id)
    onChoose(room)
    setView(null)
  }

  return <section className="room-picker">
    {!browse && <><h3>Find your place</h3><p>Applying does not reserve a place.</p></>}
    {browse && <label className="editorial-room-filter">Room type<select value={roomType} onChange={event => setRoomType(event.target.value)}>
      <option value="">All room types</option><option value="PRIVATE">Private</option><option value="SHARED">Shared</option>
    </select></label>}
    {loading && <p role="status">Loading rooms...</p>}
    {error && <div role="alert" className="ux-status" data-tone="error">{error} <button type="button" className="admin-secondary" onClick={() => { setError(''); setLoading(true); setReload(value => value + 1) }}>Retry loading rooms</button></div>}
    {!loading && !error && !visible.length && <p>{rooms.length ? 'No rooms match this filter.' : 'No published rooms yet. Please contact your property owner.'}</p>}
    <div className="room-cards editorial-room-cards">{visible.map(room => {
      const open = room.accepting_applications && room.available > 0
      return <article key={room.id} className={'room-card' + (selected === room.id ? ' selected' : '')}>
        {browse && <div className="room-placeholder"><img src="./assets/dashboard/icon-home.svg" width="28" height="28" alt="" /><span>Room photo unavailable</span></div>}
        <div className="editorial-room-card-heading"><h4>{room.label}</h4><span className="editorial-label" data-tone={open ? 'blue' : 'warm'}>{open ? room.available + (room.available === 1 ? ' place available' : ' places available') : room.available === 0 ? 'Currently full' : 'Applications closed'}</span></div>
        <p>{room.property_name} · {basis(room.room_type)}</p>
        <strong>{room.monthly_rent == null ? 'Rent to be confirmed' : money(room.monthly_rent) + ' / month'}</strong>
        <p>{basis(room.pricing_basis)} · Capacity {room.capacity}</p>
        <p>{room.inclusions || 'Inclusions to be confirmed'}</p>
        {room.move_in_known_subtotal != null && <p>Known move-in costs: <strong>{money(room.move_in_known_subtotal)}</strong></p>}
        <div className="editorial-links">
          <button type="button" className={browse ? 'admin-primary' : 'admin-secondary'} onClick={() => setView(room)}>{browse ? 'See room details' : 'View details'}</button>
          {!browse && <button type="button" className="admin-primary" aria-pressed={selected === room.id} disabled={!open} onClick={() => choose(room)}>{selected === room.id ? 'Selected' : 'Choose room'}</button>}
        </div>
      </article>
    })}</div>
    {view && <ResidentDialog className="editorial-room-dialog" footerNote="" title="Room details" onClose={() => setView(null)}>
      <Terms room={view} />
      <div className="editorial-room-actions"><p>Applying does not reserve a place.</p><button type="button" className="dialog-primary" disabled={!view.accepting_applications || view.available === 0} onClick={() => choose(view)}>{browse ? 'Apply for this room' : 'Choose this room'}</button></div>
    </ResidentDialog>}
  </section>
}
type ListingDraft = { version:number; fields:Record<string,string>; charges:Charge[] }
function readListingDraft(id:string):ListingDraft|null {
  try {
    const draft=JSON.parse(sessionStorage.getItem(workspaceStorageKey('room-listing-draft:'+id))||'null')
    if(!draft||!Number.isInteger(draft.version)||draft.version<1||!draft.fields||typeof draft.fields!=='object'||Array.isArray(draft.fields)||!Object.values(draft.fields).every(v=>typeof v==='string')||!Array.isArray(draft.charges)||!draft.charges.every((c:Charge)=>c&&typeof c.name==='string'&&typeof c.basis==='string'&&typeof c.notes==='string'&&(c.amount===null||typeof c.amount==='number')))return null
    return draft
  }catch{return null}
}
export function RoomManager({rooms,onSaved}:{rooms:RoomTerms[];onSaved:()=>void}) {
  const [editing,setEditing]=useState<RoomTerms|null>(null),[error,setError]=useState(''),[busy,setBusy]=useState(false)
  const form=useRef<HTMLFormElement>(null)
  const charges=useRef<Charge[]>([])
  const [draft,setDraft]=useState<ListingDraft|null>(null)
  const [draftNotice,setDraftNotice]=useState('')
  const [editorKey,setEditorKey]=useState(0)
  const stale=Boolean(editing && rooms.find(r=>r.id===editing.id)?.terms_version!==editing.terms_version)
  const initial=(name:string,fallback:string|number|null)=>draft?.fields[name]??fallback??''
  function open(room:RoomTerms,discard=false){
    const saved=discard?null:readListingDraft(room.id)
    setDraft(saved);charges.current=saved?.charges||room.charges
    setEditing({...room,terms_version:saved?.version??room.terms_version});setError('');setDraftNotice(saved?'Restored your unfinished draft.':'');setEditorKey(k=>k+1)
  }
  function persistDraft(nextCharges=charges.current){
    if(!editing||!form.current)return false
    try{
      const data=new FormData(form.current)
      const fields=Object.fromEntries([...data.entries()].filter(([key])=>key!=='charges').map(([key,value])=>[key,String(value)]))
      fields.published=data.has('published')?'on':'';fields.acceptingApplications=data.has('acceptingApplications')?'on':''
      sessionStorage.setItem(workspaceStorageKey('room-listing-draft:'+editing.id),JSON.stringify({version:editing.terms_version,fields,charges:nextCharges}))
      setDraftNotice('Draft saved in this browser tab. Save listing to update property records.');return true
    }catch{setError('Could not keep your draft. Allow browser storage before closing, or save the listing.');return false}
  }
  function close(){if(!busy&&persistDraft())setEditing(null)}
  function discard(){if(!editing)return;try{sessionStorage.removeItem(workspaceStorageKey('room-listing-draft:'+editing.id));const latest=rooms.find(r=>r.id===editing.id);if(latest)open(latest,true)}catch{setError('Could not discard the draft. Please allow browser storage and try again.')}}
  async function save(e:FormEvent<HTMLFormElement>){e.preventDefault();if(!editing||stale)return;setBusy(true);setError('');const d=new FormData(e.currentTarget);const num=(k:string)=>d.get(k)===''?null:Number(d.get(k));try{const charges=JSON.parse(String(d.get('charges')));await api('/owner/rooms/'+editing.id+'/details',{version:editing.terms_version,label:d.get('label'),capacity:num('capacity'),roomType:d.get('roomType'),description:d.get('description'),published:d.has('published'),acceptingApplications:d.has('acceptingApplications'),pricingBasis:d.get('pricingBasis'),monthlyRent:num('monthlyRent'),applicantMonthlyQuote:num('applicantMonthlyQuote'),securityDeposit:num('securityDeposit'),advanceMonths:num('advanceMonths'),inclusions:d.get('inclusions'),houseRules:d.get('houseRules'),charges});try{sessionStorage.removeItem(workspaceStorageKey('room-listing-draft:'+editing.id))}catch{/* The saved backend version makes a leftover draft stale. */}setEditing(null);onSaved()}catch(e){setError(e instanceof Error?e.message:'Could not save room.')}finally{setBusy(false)}}
  return <section className="onboarding-section"><h2>Room listings & pricing</h2><div className="room-cards">{rooms.map(r=><article className="room-card" key={r.id}><h3>{r.label}</h3><p>{r.published?'Published':'Draft'} · Version {r.terms_version}</p><strong>{money(r.monthly_rent)} / month</strong><p>{r.available} available places</p><button className="admin-secondary" onClick={()=>open(r)}>Edit listing & pricing</button></article>)}</div>{editing&&<ResidentDialog dismissOnBackdrop={false} preserveDraftOnClose busy={busy} footerNote="Drafts stay in this browser tab. Save listing to update property records." eyebrow="ROOMS & PRICING" title="Edit room listing" onClose={close}><form key={editorKey} ref={form} className="registration-form room-editor" onSubmit={save} onChange={()=>persistDraft()}><p>Empty amounts mean “to be confirmed.” Enter 0 only when no charge applies.</p>{draftNotice&&<p role="status" className="room-note ux-status" data-tone="success">{draftNotice}</p>}{stale&&<p role="alert" className="room-note">This listing changed after your draft began. Your draft is preserved; discard it to load the current listing before saving.</p>}{error&&<p role="alert" className="form-error">{error}</p>}<fieldset className="room-editor-section"><legend>Room details</legend><label>Room name<input name="label" required defaultValue={initial('label',editing.label)}/></label><label>Room type<select name="roomType" defaultValue={initial('roomType',editing.room_type)}><option value="PRIVATE">Private</option><option value="SHARED">Shared</option></select></label><label>Capacity<input name="capacity" type="number" min="1" max="100" required defaultValue={initial('capacity',editing.capacity)}/></label><label>Description<textarea name="description" maxLength={4000} defaultValue={initial('description',editing.description)}/></label></fieldset><fieldset className="room-editor-section"><legend>Rent and move-in costs</legend><label>Rent pricing basis<select name="pricingBasis" defaultValue={initial('pricingBasis',editing.pricing_basis)}><option value="PER_PERSON">Per person</option><option value="PER_ROOM">Per room</option></select></label>{(['monthlyRent','applicantMonthlyQuote','securityDeposit','advanceMonths'] as const).map((key,i)=><label key={key}>{['Advertised monthly rent (PHP)','Explicit monthly rent per applicant (PHP; optional)','Security deposit (PHP)','Advance rent (months)'][i]}<input name={key} type="number" min="0" step={key==='advanceMonths'?'1':'0.01'} max={key==='advanceMonths'?24:9999999999} defaultValue={initial(key,[editing.monthly_rent,editing.applicant_monthly_quote,editing.security_deposit,editing.advance_months][i])}/></label>)}</fieldset><fieldset className="room-editor-section"><legend>Inclusions and rules</legend><label>Inclusions<textarea name="inclusions" maxLength={4000} defaultValue={initial('inclusions',editing.inclusions)}/></label><label>House rules<textarea name="houseRules" maxLength={4000} defaultValue={initial('houseRules',editing.house_rules)}/></label></fieldset><ChargeEditor initial={draft?.charges??editing.charges} onChange={next=>{charges.current=next;persistDraft(next)}}/><fieldset className="room-editor-section"><legend>Availability and publishing</legend><label className="room-check"><input type="checkbox" name="published" defaultChecked={draft?draft.fields.published==='on':editing.published}/><span>Publish room</span></label><label className="room-check"><input type="checkbox" name="acceptingApplications" defaultChecked={draft?draft.fields.acceptingApplications==='on':editing.accepting_applications}/><span>Accept applications</span></label></fieldset><div className="room-editor-actions"><button type="button" className="admin-secondary" disabled={busy} title="Reload the saved listing and remove unfinished changes" onClick={discard}>Discard draft</button><button className="dialog-primary" disabled={busy||stale}>{busy?'Saving...':'Save listing'}</button></div></form></ResidentDialog>}</section>
}
function ChargeEditor({initial,onChange}:{initial:Charge[];onChange:(value:Charge[])=>void}){const[charges,setCharges]=useState(initial);function update(value:Charge[]){setCharges(value);onChange(value)}return <fieldset><legend>Additional charges</legend><input type="hidden" name="charges" value={JSON.stringify(charges)}/>{charges.map((c,i)=><div className="room-charge-editor" key={i}><label>Charge name<input required maxLength={120} value={c.name} onChange={e=>update(charges.map((r,n)=>n===i?{...r,name:e.target.value}:r))}/></label><label>Billing basis<select value={c.basis} onChange={e=>update(charges.map((r,n)=>n===i?{...r,basis:e.target.value,amount:null}:r))}>{['INCLUDED','FIXED_MONTHLY','FIXED_MOVE_IN','USAGE_BASED','TO_CONFIRM'].map(b=><option key={b} value={b}>{{INCLUDED:'Included in rent',FIXED_MONTHLY:'Fixed monthly charge',FIXED_MOVE_IN:'One-time move-in charge',USAGE_BASED:'Based on usage',TO_CONFIRM:'To be confirmed'}[b]}</option>)}</select></label>{c.basis.startsWith('FIXED_')&&<label>Amount (PHP)<input type="number" min="0" step="0.01" required value={c.amount??''} onChange={e=>update(charges.map((r,n)=>n===i?{...r,amount:e.target.value===''?null:Number(e.target.value)}:r))}/></label>}<label>Explanation<input maxLength={500} required={['TO_CONFIRM','USAGE_BASED'].includes(c.basis)} value={c.notes} onChange={e=>update(charges.map((r,n)=>n===i?{...r,notes:e.target.value}:r))}/></label><button type="button" className="admin-secondary" onClick={()=>update(charges.filter((_,n)=>n!==i))}>Remove charge</button></div>)}<button type="button" className="admin-secondary" onClick={()=>update([...charges,{name:'',basis:'TO_CONFIRM',amount:null,notes:''}])}>Add charge</button></fieldset>}

export function ConfirmedAgreement(){const [offers,setOffers]=useState<RoomOffer[]>([]),[error,setError]=useState('');useEffect(()=>{let active=true;api<RoomOffer[]>('/resident/agreements').then(r=>{if(active)setOffers(r)}).catch(e=>{if(active)setError(e.message)});return()=>{active=false}},[]);return <section className="application-card room-agreement"><h2>Your confirmed room agreement</h2>{error&&<p role="alert">{error}</p>}{offers.map(o=><details key={o.id}><summary>{o.terms.label} / Accepted offer {o.version}</summary><Terms room={o.terms}/></details>)}{!error&&!offers.length&&<p>No digital room terms are recorded for this tenancy.</p>}</section>}
