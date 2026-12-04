import { useEffect, useRef, useState } from 'react'
import { PublicHeader } from '../auth/PublicHeader'
import LoadingSkeleton from '../../shared/LoadingSkeleton'
import NavigationRegion from '../../shared/NavigationRegion'
import { WebIcon } from '../../shared/WebIcon'
import type { Property } from '../auth/registrationApi'
import type { RoomTerms } from './RoomFlow'
import { publicRoomHref, usePublicRoomData } from './publicRoomData'
import { applicantRent, canApplyForRoom, fixedMonthly, knownMoveIn, money } from './roomPricing'
import './PublicRoomPages.css'

const roomTypeLabel = (type: string) => type === 'PRIVATE' ? 'Private room' : 'Shared room'

function Availability({ room }: { room: RoomTerms }) {
  const open = canApplyForRoom(room)
  return <span className="public-room-availability" data-open={open}>
    {open ? `${room.available} ${room.available === 1 ? 'place' : 'places'} open` : room.available === 0 ? 'Currently full' : 'Applications closed'}
  </span>
}

function RoomPhotoPlaceholder() {
  return <div className="public-room-placeholder"><img src="./assets/landing/room-listing-symbol.svg" alt="" width="38" height="38" /><span>Room photo unavailable</span></div>
}

export default function PublicRoomPages({ query }: { query: URLSearchParams }) {
  const roomId = query.get('room') || ''
  const property = query.get('property') || ''
  const type = query.get('type') || ''
  const titleRef = useRef<HTMLHeadingElement>(null)
  const { data: room, error, unavailable, loading, retry } = usePublicRoomData<RoomTerms>(roomId ? '/public/rooms/' + encodeURIComponent(roomId) : '')
  const includedCharges = room?.charges.filter(charge => charge.basis === 'INCLUDED') ?? []
  useEffect(() => {
    document.title = (room?.label || (roomId ? 'Room details' : 'Find a room')) + ' | Haruhay'
    window.scrollTo(0, 0)
    titleRef.current?.focus({ preventScroll: true })
  }, [room?.label, roomId])

  return <div className="public-rooms">
    <PublicHeader page="rooms" />
    <NavigationRegion variant={roomId ? 'detail' : 'list'} label={roomId ? 'Loading room details' : 'Loading room listings'} className="navigation-public-rooms">
    {roomId ? <main className="public-room-layout public-room-detail" data-design-node="279:87">
      <a href={publicRoomHref(property, type)} className="ux-quiet">Back to rooms</a>
      {room ? <>
        <header className="public-room-detail-heading">
          <h1 ref={titleRef} tabIndex={-1}>{room.label}</h1>
          <p>{room.property_name} · {roomTypeLabel(room.room_type)} · Capacity {room.capacity}</p>
        </header>
        <div className="public-room-detail-grid">
        <RoomCosts room={room} type={type} />
        <section className="public-room-panel public-room-about">
          <RoomPhotoPlaceholder />
          <section className="public-room-spaces">
            <h2>Room and shared spaces</h2>
            {room.description && <p>{room.description}</p>}
            <h3>Inclusions</h3>
            {room.inclusions && <p>{room.inclusions}</p>}
            {includedCharges.length > 0 && <ul>{includedCharges.map((charge, index) =>
              <li key={index}>{charge.name}{charge.notes ? ' · ' + charge.notes : ''}</li>,
            )}</ul>}
            {!room.inclusions && !includedCharges.length && <p>Confirm inclusions with the property owner.</p>}
            <h3>House rules</h3>
            <p>{room.house_rules || 'Confirm house rules with the property owner.'}</p>
          </section>
        </section>
        </div>
      </> : loading ? <LoadingSkeleton variant="detail" heading label="Loading room details" /> : <section className="public-room-panel">
        <h1 ref={titleRef} tabIndex={-1}>Room details</h1>
        {unavailable ? <div className="ux-status public-room-error" data-tone="warning">
          <p role="status">{error}</p>
          <a className="admin-secondary" href={publicRoomHref(property, type)}>Browse rooms</a>
        </div> : error && <RoomLoadError message={error} retry={retry} />}
      </section>}
    </main> : <RoomBrowse initialProperty={property} initialType={type} titleRef={titleRef} />}
    </NavigationRegion>
  </div>
}

function RoomLoadError({ message, retry }: { message: string; retry: () => void }) {
  return <div className="ux-status public-room-error" data-tone="error" role="alert">
    <p>{message}</p><button className="admin-secondary" type="button" onClick={retry}>Try again</button>
  </div>
}

function RoomBrowse({ initialProperty, initialType, titleRef }: {
  initialProperty: string; initialType: string; titleRef: React.RefObject<HTMLHeadingElement | null>
}) {
  const [selectedProperty, setProperty] = useState(initialProperty)
  const [type, setType] = useState(['PRIVATE', 'SHARED'].includes(initialType) ? initialType : '')
  const properties = usePublicRoomData<Property[]>('/public/properties')
  const property = properties.data?.find(record => record.id === selectedProperty)?.id || properties.data?.[0]?.id || ''
  const propertyName = properties.data?.find(record => record.id === property)?.name
  const rooms = usePublicRoomData<RoomTerms[]>(property ? '/public/rooms?propertyId=' + encodeURIComponent(property) : '')
  const listings = rooms.data?.filter(room => !type || room.room_type === type) ?? []

  function updateFilters(nextProperty: string, nextType: string) {
    setProperty(nextProperty)
    setType(nextType)
    history.replaceState(history.state, '', publicRoomHref(nextProperty, nextType))
  }

  return <main className="public-room-layout" data-design-node="279:12">
    <header className="public-room-heading">
      <div>
        <p className="public-room-eyebrow">Boarding houses &amp; dormitories</p>
        <h1 ref={titleRef} tabIndex={-1}>Find a room that fits.</h1>
        <p>Compare monthly rent and move-in costs before you apply.</p>
      </div>
      <aside className="public-room-before">
        <h2>Before you apply</h2><p>The owner reviews your application before confirming your room.</p>
      </aside>
    </header>
    <div className="public-room-filters">
      <label><span className="web-icon-label"><WebIcon name="property" />Property</span><select disabled={!properties.data?.length} value={property} onChange={event => updateFilters(event.target.value, type)}>
        {!property && <option value="">{properties.loading ? 'Loading properties…' : 'No properties available'}</option>}
        {properties.data?.map(record => <option key={record.id} value={record.id}>{record.name}</option>)}
      </select></label>
      <label><span className="web-icon-label"><WebIcon name="home" />Room type</span><select value={type} onChange={event => updateFilters(property, event.target.value)}>
        <option value="">All room types</option><option value="PRIVATE">Private room</option><option value="SHARED">Shared room</option>
      </select></label>
    </div>
      <section className="public-room-results" aria-label="Available listings" aria-busy={properties.loading || rooms.loading}>
        {propertyName && <header className="public-room-results-heading">
          <h2>{propertyName} rooms</h2>
          {rooms.data && <p>{listings.length} {listings.length === 1 ? 'room' : 'rooms'} · {listings.filter(canApplyForRoom).length} accepting applications</p>}
        </header>}
        {(properties.loading || rooms.loading) && <LoadingSkeleton variant="list" label="Loading room listings" />}
        {properties.error && <RoomLoadError message={properties.error} retry={properties.retry} />}
        {properties.data?.length === 0 && <p className="public-room-panel">No properties are accepting applications yet.</p>}
        {rooms.error && <RoomLoadError message={rooms.error} retry={rooms.retry} />}
        {rooms.data && !listings.length && <div className="public-room-panel" role="status">
          <p>{type ? 'No rooms match this filter.' : 'This property has no published rooms yet.'}</p>
          {type && <button className="ux-quiet" type="button" onClick={() => updateFilters(property, '')}>Show all room types</button>}
        </div>}
        {listings.length > 0 && <div className="public-room-browse-grid">
        {listings.map(room => <article className="public-room-panel public-room-listing" key={room.id}>
          <RoomPhotoPlaceholder />
          <div className="public-room-listing-title"><h2>{room.label}</h2><Availability room={room} /></div>
          <p>{room.property_name} · {roomTypeLabel(room.room_type)}</p>
          <div className="public-room-listing-actions">
            <dl className="public-room-listing-costs">
              <div><dt>Monthly rent</dt><dd>{listingPrice(room)}</dd></div>
              <div><dt>{room.estimate_incomplete ? 'Known move-in subtotal' : 'Estimated move-in'}</dt><dd>{money(knownMoveIn(room))}</dd></div>
            </dl>
            <a className="admin-secondary" href={publicRoomHref(property, type, room.id)} aria-label={`See room details for ${room.label}`}>See room details</a>
          </div>
        </article>)}
        </div>}
      </section>
    <a className="ux-quiet public-room-home" href="#/">Back to Haruhay</a>
  </main>
}

function listingPrice(room: RoomTerms) {
  const rent = applicantRent(room)
  if (rent != null) return money(rent)
  return room.monthly_rent == null ? 'To be confirmed' : money(room.monthly_rent) + ' per room'
}

function RoomCosts({ room, type }: { room: RoomTerms; type: string }) {
  const rent = applicantRent(room)
  const recurring = room.charges.filter(charge => charge.basis === 'FIXED_MONTHLY')
  const moveIn = room.charges.filter(charge => charge.basis === 'FIXED_MOVE_IN')
  const other = room.charges.filter(charge => charge.basis === 'USAGE_BASED' || charge.basis === 'TO_CONFIRM')
  return <section className="public-room-panel public-room-cost">
    <h2 className="web-icon-label"><WebIcon name="wallet" tile />Rent and move-in costs</h2>
    <dl>
      <div><dt>Monthly rent{room.capacity > 1 ? ' per place' : ''}</dt><dd>{money(rent)}</dd></div>
      {room.pricing_basis === 'PER_ROOM' && room.capacity > 1 && <div><dt>Advertised rent per room</dt><dd>{money(room.monthly_rent)}</dd></div>}
      {recurring.map((charge, index) => <div key={index}><dt>{charge.name}{charge.notes && <small>{charge.notes}</small>}</dt><dd>{money(charge.amount)}</dd></div>)}
      <div className="public-room-total"><dt>Total fixed monthly</dt><dd>{money(fixedMonthly(room))}</dd></div>
      <div><dt>Security deposit</dt><dd>{money(room.security_deposit)}</dd></div>
      <div><dt>Advance rent{room.advance_months == null ? '' : ` (${room.advance_months} ${room.advance_months === 1 ? 'month' : 'months'})`}</dt><dd>{money(rent == null || room.advance_months == null ? null : rent * room.advance_months)}</dd></div>
      {[...recurring, ...moveIn].map((charge, index) => <div key={index}><dt>{charge.name} at move-in{charge.basis === 'FIXED_MOVE_IN' && charge.notes && <small>{charge.notes}</small>}</dt><dd>{money(charge.amount)}</dd></div>)}
      <div className="public-room-total"><dt>{room.estimate_incomplete ? 'Known move-in subtotal' : 'Estimated move-in total'}</dt><dd>{money(knownMoveIn(room))}</dd></div>
    </dl>
    {other.map((charge, index) => <p className="public-room-cost-note" key={index}>{charge.name}: {charge.notes || (charge.basis === 'USAGE_BASED' ? 'Billed based on usage.' : 'Confirm with the property owner.')}</p>)}
    <p className="public-room-cost-note">The estimate excludes usage-based and unconfirmed costs.</p>
    {canApplyForRoom(room) && rent != null
      ? <a className="admin-primary" href={publicRoomHref(room.property_id, type, room.id, true)}>Continue to application</a>
      : <p className="ux-status" data-tone="warning">{canApplyForRoom(room) ? 'Ask the property owner to confirm monthly rent before applying.' : 'This room is currently unavailable for applications.'}</p>}
  </section>
}
