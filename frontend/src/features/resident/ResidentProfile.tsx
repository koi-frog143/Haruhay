import { ConfirmedAgreement } from '../rooms/RoomFlow'
import { loadWorkspaceSession } from '../../app/workspaceSession'
import { api } from '../auth/registrationApi'
import type { Account, Delivery } from '../auth/registrationApi'
import { ResidentTransferOffers } from './ResidentTenancy'
import ResidentDialog from '../../shared/ResidentDialog'
import ResidentPreferencesDialog from '../notifications/ResidentPreferencesDialog'
import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import ResidentLayout from './ResidentLayout'
import { getResidentProfile, residentPhotoUrl } from './profileData'
import ResidentAvatar from './ResidentAvatar'
import './ResidentProfile.css'
import { getCurrentResident } from '../owner/residentsData'
import { useWorkspaceData } from '../../shared/workspaceStore'

export default function ResidentProfile() {
  const profile = useWorkspaceData(getResidentProfile)
  const resident = useWorkspaceData(getCurrentResident)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [editing, setEditing] = useState(false)
  const [photo, setPhoto] = useState<File>()
  const [removePhoto, setRemovePhoto] = useState(false)
  const [preview, setPreview] = useState('')
  const [changeEmail, setChangeEmail] = useState(false)
  const [livePreferences, setLivePreferences] = useState(false)
  useEffect(() => { document.title = 'My profile | Haruhay' }, [])
  useEffect(() => {
    if (!photo) return
    return () => { URL.revokeObjectURL(preview) }
  }, [photo, preview])

  function openDialog() {
    setError('')
    setPhoto(undefined)
    setRemovePhoto(false)
    setPreview('')
    setEditing(true)
  }

  function closeDialog() {
    if (busy) return
    setError('')
    setPhoto(undefined)
    setPreview('')
    setEditing(false)
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    const fullName = String(data.get('fullName') ?? '').trim()
    const mobile = String(data.get('mobile') ?? '').trim()
    if (!fullName) {
      setError('Please enter your full name.')
      event.currentTarget.querySelector<HTMLInputElement>('[name="fullName"]')?.focus()
      return
    }
    if (!/^\+?[\d\s()-]{7,25}$/u.test(mobile)) {
      setError('Enter a valid mobile number using 7–15 digits.')
      event.currentTarget.querySelector<HTMLInputElement>('[name="mobile"]')?.focus()
      return
    }
    const digits = mobile.replace(/\D/gu, '').length
    if (digits < 7 || digits > 15) {
      setError('Enter a valid mobile number using 7–15 digits.')
      return
    }
    try {
      setBusy(true)
      setError('')
      const profileFields = { fullName, mobile, nickname: String(data.get('nickname') ?? '').trim() }
      const request = new FormData()
      request.append('profile', new Blob([JSON.stringify(profileFields)], { type: 'application/json' }))
      if (photo) request.append('photo', photo)
      if (removePhoto) request.append('removePhoto', 'true')
      const account = await api<Account>('/resident/profile', request, 'PUT')
      await loadWorkspaceSession(account)
      window.dispatchEvent(new Event('haruhay-profile-updated'))
      setEditing(false)
      setPhoto(undefined)
      setPreview('')
      setNotice('Your profile was saved.')
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Could not save your changes. Try again.')
    } finally {
      setBusy(false)
    }
  }

  return <ResidentLayout activeSection="My profile" breadcrumb="My profile" notice={notice} onNotice={setNotice} onDismissNotice={() => setNotice('')}>
    <div className="resident-content profile-content" data-design-node="197:964">
      <header className="resident-page-heading">
        <span>{resident.property || 'Resident workspace'}</span>
        <h1>My profile</h1>
        <p>Manage your contact details and notification preferences.</p>
      </header>

      <div className="profile-grid">
        <section className="profile-panel profile-account" aria-labelledby="profile-account-title">
          <div className="profile-account-heading">
            <div>
              <h2 id="profile-account-title">Resident account</h2>
              {profile.nickname && <p>Nickname · {profile.nickname}</p>}
              <span className="editorial-label" data-tone={resident.verified ? 'success' : 'warning'}>{resident.verified ? 'Email verified' : 'Email verification needed'}</span>
            </div>
            <div className="profile-avatar" aria-hidden="true">
              <ResidentAvatar name={profile.nickname || profile.fullName} source={residentPhotoUrl(profile.photoVersion)} />
            </div>
          </div>
          <dl className="profile-facts">
            <div><dt>Name</dt><dd>{profile.fullName}</dd></div>
            <div><dt>Sign-in email</dt><dd>{profile.email}</dd></div>
            <div><dt>Mobile number</dt><dd>{profile.mobile || 'Not provided'}</dd></div>
            <div><dt>Current stay</dt><dd>{[resident.property, resident.room].filter(Boolean).join(' · ') || 'Unavailable'}</dd></div>
            <div><dt>Move-in date</dt><dd><time dateTime={resident.moveIn}>{resident.moveIn}</time></dd></div>
          </dl>
          <div className="editorial-links">
            <button className="admin-primary" type="button" onClick={openDialog}>Edit profile</button>
            <button className="admin-secondary" type="button" onClick={() => setChangeEmail(true)}>Change sign-in email</button>
          </div>
        </section>
        <section className="profile-panel profile-preferences" aria-labelledby="profile-preferences-title">
          <h2 id="profile-preferences-title">Notification preferences</h2>
          <p>Manage announcements, maintenance updates, and payment notices.</p>
          <button className="admin-secondary" type="button" onClick={() => setLivePreferences(true)}>Manage preferences</button>
        </section>
      </div>
      <ResidentTransferOffers />
      <ConfirmedAgreement />
    </div>

    {editing && <ResidentDialog title="Edit my profile" onClose={closeDialog} busy={busy} dismissOnBackdrop={false} footerNote="">
      <form className="registration-form" onSubmit={save}>
        <div className="profile-photo-editor">
          <ResidentAvatar name={profile.nickname || profile.fullName} source={preview || (!removePhoto ? residentPhotoUrl(profile.photoVersion) : '')} />
          <label>Profile picture <small>JPEG or PNG, up to 5 MB.</small>
            <input type="file" accept="image/jpeg,image/png" disabled={busy} onChange={event => {
              const selected = event.target.files?.[0]
              if (!selected) return
              if (!['image/jpeg','image/png'].includes(selected.type) || selected.size > 5 * 1024 * 1024) {
                setError('Choose a JPEG or PNG photo up to 5 MB.')
                event.target.value = ''
                return
              }
              setPhoto(selected); setPreview(URL.createObjectURL(selected)); setRemovePhoto(false); setError('')
            }} />
          </label>
          {(preview || profile.photoVersion && !removePhoto) && <button className="admin-secondary" type="button" disabled={busy} onClick={() => {
            setPhoto(undefined); setPreview(''); setRemovePhoto(true); setError('')
          }}>Remove photo</button>}
        </div>
        <div className="profile-form-fields">
          <label>Nickname (optional)<input name="nickname" autoComplete="nickname" defaultValue={profile.nickname} maxLength={40} /></label>
          <label>Full name<input name="fullName" autoComplete="name" defaultValue={profile.fullName} maxLength={100} required /></label>
          <label>Mobile number<input name="mobile" type="tel" autoComplete="tel" defaultValue={profile.mobile} maxLength={25} required /></label>
        </div>
        {error && <p className="profile-form-error" role="alert">{error}</p>}
        <div className="editorial-links">
          <button type="submit" className="admin-primary" disabled={busy} aria-busy={busy}>{busy ? 'Saving…' : 'Save profile'}</button>
        </div>
      </form>
    </ResidentDialog>}
    {changeEmail && <EmailChangeDialog onClose={() => setChangeEmail(false)} onSaved={message => { setNotice(message); setChangeEmail(false) }} />}
    {livePreferences && <ResidentPreferencesDialog onClose={() => setLivePreferences(false)}
      onSaved={() => { setNotice('Your notification preferences were saved.'); setLivePreferences(false) }} />}
  </ResidentLayout>
}

function EmailChangeDialog({ onClose, onSaved }: { onClose: () => void; onSaved: (message: string) => void }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  return <ResidentDialog title="Change sign-in email" eyebrow="RESIDENT ACCOUNT" busy={busy} dismissOnBackdrop={false} onClose={onClose} footerNote="">
    <p>Keep signing in with your current email until you confirm the new address.</p>
    <form className="registration-form" onSubmit={async event => {
      event.preventDefault()
      const data = new FormData(event.currentTarget)
      setBusy(true); setError('')
      try {
        const result = await api<Delivery>('/resident/profile/email', { email: String(data.get('email')).trim(), currentPassword: data.get('password') })
        onSaved(result.delivery === 'LOCAL_FILE' ? 'Verification link written to the local development mail folder. No email was sent.' : 'Check the new inbox for your confirmation link.')
      } catch (error) { setError(error instanceof Error ? error.message : 'Could not send verification. Try again.') }
      finally { setBusy(false) }
    }}>
      <label>New email address<input name="email" type="email" autoComplete="email" maxLength={254} required /></label>
      <label>Current password<input name="password" type="password" autoComplete="current-password" maxLength={72} required /></label>
      {error && <p className="admin-error" role="alert">{error}</p>}
      <button className="dialog-primary" disabled={busy}>{busy ? 'Sending…' : 'Send confirmation link'}</button>
    </form>
  </ResidentDialog>
}

