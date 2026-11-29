import { manilaInputDate } from '../../shared/workspaceStore'
import { liveVisitorRecords } from './visitorApi'

const localDate = (stamp: string | null) => stamp ? manilaInputDate(new Date(stamp)) : ''

export function getVisitorRequests() {
  return liveVisitorRecords().map(record => ({
    id: record.id,
    fullName: record.full_name,
    purpose: record.purpose,
    status: record.status === 'PENDING' ? 'Pending review' : record.status === 'APPROVED' ? 'Registered' : record.status === 'DECLINED' ? 'Declined' : 'Cancelled',
  }))
}

export function getAllVisits() {
  return liveVisitorRecords().filter(record => record.visit_id && record.visit_status !== 'CANCELLED' && !record.voided)
    .map(record => ({
      id: record.visit_id,
      fullName: record.full_name,
      checkedIn: localDate(record.checked_in),
      status: record.visit_status === 'CHECKED_IN' ? 'Checked in' : record.visit_status === 'CHECKED_OUT' ? 'Checked out' : 'Expected',
    }))
}

export function getVisitorEntries() {
  return getAllVisits().filter(visit => visit.status !== 'Expected')
}
