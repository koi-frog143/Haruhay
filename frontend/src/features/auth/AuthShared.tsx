import { useState } from 'react'
import type { InputHTMLAttributes, ReactNode } from 'react'
import WorkspaceBrand from '../../shared/WorkspaceBrand'
import './AuthLayout.css'

export type AuthScreen = 'login' | 'register' | 'reset' | 'room-details'

type FieldProps = InputHTMLAttributes<HTMLInputElement> & { label: string; icon: string; error?: ReactNode }
export function AuthField({ label, icon, error, id, type = 'text', ...props }: FieldProps) {
  const [visible, setVisible] = useState(false)
  const password = type === 'password'
  return <div className="form-field">
    <label htmlFor={id}>{label}</label>
    <div className="input-wrap">
      <img src={icon} alt="" aria-hidden="true" className="field-icon" />
      <input {...props} id={id} type={password && visible ? 'text' : type} required />
      {password && <button className="password-toggle" type="button" onClick={() => setVisible(!visible)} aria-label={visible ? 'Hide password' : 'Show password'} aria-pressed={visible}>{visible ? 'Hide' : 'Show'}</button>}
    </div>
    {error}
  </div>
}

export function WelcomePanel({ screen }: { screen: AuthScreen }) {
  return <header className="editorial-account-header">
    <WorkspaceBrand />
    <nav aria-label="Public pages">
      {screen !== 'register' && <a className={screen === 'room-details' ? 'ux-quiet room-details-nav' : undefined} href="#/register?browse=1">{screen === 'room-details' ? 'Find a room' : 'Browse rooms'}</a>}
      {screen !== 'login' && <a className={screen === 'room-details' ? 'admin-secondary' : undefined} href="#/login">Sign in</a>}
    </nav>
  </header>
}
