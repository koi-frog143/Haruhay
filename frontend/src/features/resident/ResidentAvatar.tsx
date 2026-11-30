import { useState } from 'react'
import { profileInitials } from './profileData'

export default function ResidentAvatar({ name, source = '' }: { name: string; source?: string }) {
  const [failed, setFailed] = useState('')
  return <span className="resident-avatar" aria-hidden="true">
    {source && failed !== source ? <img src={source} alt="" onError={() => setFailed(source)} /> : profileInitials(name)}
  </span>
}
