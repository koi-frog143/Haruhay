import { getCurrentResident } from '../owner/residentsData'

export function getResidentProfile() {
  const { fullName, email, mobile } = getCurrentResident()
  return { fullName, email, mobile }
}

export function profileInitials(name: string) {
  return name.trim().split(/\s+/u).filter(Boolean).map(part => Array.from(part)[0]).slice(0, 2).join('').toUpperCase()
}
