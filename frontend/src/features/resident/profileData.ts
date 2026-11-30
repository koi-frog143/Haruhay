import { getCurrentResident } from '../owner/residentsData'
import { getWorkspaceSession } from '../../app/workspaceSession'

export function getResidentProfile() {
  const { fullName, email, mobile } = getCurrentResident()
  const account = getWorkspaceSession()?.account
  return { fullName, email, mobile, nickname: account?.nickname || '', photoVersion: account?.photo_version || '' }
}

export const residentPhotoUrl = (version: string) => version ? '/api/resident/profile/photo?v=' + encodeURIComponent(version) : ''

export function profileInitials(name: string) {
  return name.trim().split(/\s+/u).filter(Boolean).map(part => Array.from(part)[0]).slice(0, 2).join('').toUpperCase()
}
