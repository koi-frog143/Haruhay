import type { RoomTerms } from './RoomFlow'

const pesos = new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP', minimumFractionDigits: 0, maximumFractionDigits: 2 })

export function money(amount: number | null | undefined) {
  return amount == null ? 'To be confirmed' : pesos.format(amount)
}

export function applicantRent(room: RoomTerms) {
  if (room.applicant_monthly_rent !== undefined) return room.applicant_monthly_rent
  return room.applicant_monthly_quote ?? (room.pricing_basis === 'PER_PERSON' || room.capacity === 1 ? room.monthly_rent : null)
}

export function knownMoveIn(room: RoomTerms) {
  const fixed = room.charges.filter(charge => ['FIXED_MOVE_IN', 'FIXED_MONTHLY'].includes(charge.basis))
    .reduce((total, charge) => total + (charge.amount ?? 0), 0)
  return room.move_in_known_subtotal ?? (room.security_deposit ?? 0) + (applicantRent(room) ?? 0) * (room.advance_months ?? 0) + fixed
}

export function fixedMonthly(room: RoomTerms) {
  const rent = applicantRent(room)
  const charges = room.charges.filter(charge => charge.basis === 'FIXED_MONTHLY')
  return rent == null || charges.some(charge => charge.amount == null)
    ? null : rent + charges.reduce((total, charge) => total + (charge.amount ?? 0), 0)
}

export function canApplyForRoom(room: RoomTerms) {
  return room.accepting_applications && room.available > 0
}
