import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { setWorkspaceMode } from '../../app/workspaceSession'
import { AuthField as Field, WelcomePanel } from './AuthShared'
import type { AuthScreen } from './AuthShared'
import artwork from './auth-artwork.json'

const copy = {
  login: { badge: 'WELCOME HOME', title: 'Welcome back', subtitle: 'Sign in to manage your stay and stay in touch.', action: 'Sign in to Haruhay' },
  register: { badge: 'JOIN OUR COMMUNITY', title: 'Create your account', subtitle: 'Just a few details and you will be right at home.', action: 'Create an account' },
  reset: { badge: 'RESET ACCESS', title: 'Forgot your password?', subtitle: "We'll email a secure reset link so you can regain access.", action: 'Send reset link' },
}

function AuthForm({ screen }: { screen: AuthScreen }) {
  const art = artwork[screen]
  const content = copy[screen]
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    document.title = content.title + ' | Haruhay'
    if (window.location.hash) heading.current?.focus()
  }, [content.title])

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    setNotice('')
    setError('')
    if (screen === 'register' && !String(data.get('fullName')).trim()) {
      setError('Please enter your full name.')
      event.currentTarget.querySelector<HTMLInputElement>('#full-name')?.focus()
      return
    }
    setWorkspaceMode('sample')
    // UI preview only: never send, save, or log credentials.
    setNotice(screen === 'login'
      ? 'Login preview complete. Your form is valid; no sign-in request was sent.'
      : screen === 'register'
        ? 'Registration preview complete. Your form is valid; no account was created.'
        : 'Reset preview complete. Your email is valid; no reset email was sent.')
    const password = event.currentTarget.elements.namedItem('password')
    if (password instanceof HTMLInputElement) password.value = ''
    if (screen === 'login') window.location.hash = '/resident/dashboard'
  }

  return <section className={'form-panel ' + screen} aria-labelledby="auth-title">
    <div className="auth-content">
      <header className="auth-header">
        <span className="badge">{content.badge}</span>
        <h1 id="auth-title" ref={heading} tabIndex={-1}>{content.title}</h1>
        <p>{content.subtitle}</p>
      </header>
      <form onSubmit={submit} className="auth-form">
        {screen === 'register' && <Field id="full-name" name="fullName" label="Full name" icon={artwork.register.IconUser} placeholder="Andrea Santos" autoComplete="name" maxLength={100} />}
        <Field id="email" name="email" label="Email address" icon={art.IconMail} type="email" placeholder="you@example.com" autoComplete="email" maxLength={254} />
        {screen !== 'reset' && <Field id="password" name="password" label="Password" icon={artwork[screen].IconLock} type="password" placeholder={screen === 'register' ? 'Create a secure password' : 'Enter your password'} autoComplete={screen === 'register' ? 'new-password' : 'current-password'} minLength={screen === 'register' ? 8 : undefined} title={screen === 'register' ? 'Use at least 8 characters.' : undefined} />}
        {screen === 'register' && <div className="form-field">
          <label htmlFor="property">Dormitory / property</label>
          <div className="input-wrap">
            <img className="field-icon" src={artwork.register.IconBuilding} alt="" />
            <select id="property" name="property" defaultValue="" required>
              <option value="" disabled>Choose your boarding house</option>
              <option value="demo">Haruhay boarding house (preview)</option>
            </select>
          </div>
        </div>}
        {screen === 'login' && <a className="forgot-link" href="#/preview/forgot-password">Forgot password?</a>}
        {error && <p className="form-error" role="alert">{error}</p>}
        <button className="primary-button" type="submit">{content.action}</button>
        <div className="form-notice" role="status" aria-live="polite">{notice}</div>
      </form>
      <nav className="auth-nav" aria-label="Account">
        <a href="#/account/login">Registration & owner approval</a>
        {screen === 'login' ? <a href="#/preview/register">New here? <strong>Create an account</strong></a>
          : screen === 'register' ? <a href="#/preview/login">Already registered? <strong>Log in</strong></a>
            : <a href="#/preview/login">Back to log in <span aria-hidden="true"> →</span></a>}
      </nav>
      {screen === 'login' && <footer className="auth-footer">
        <button type="button" className="admin-preview" onClick={() => { setWorkspaceMode('sample'); window.location.hash = '/admin/dashboard' }}>Preview administrator workspace</button>
        <p><img src={artwork.login.IconShield1} alt="" />Safe, private and made for your community.</p>
      </footer>}
    </div>
  </section>
}

export default function AuthPreview({ screen }: { screen: AuthScreen }) {
  return <main className="auth-shell">
    <WelcomePanel screen={screen} />
    <AuthForm key={screen} screen={screen} />
  </main>
}
