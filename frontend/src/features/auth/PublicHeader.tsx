import WorkspaceBrand from '../../shared/WorkspaceBrand'
import { publicRoomHref } from '../rooms/publicRoomData'
import './PublicHeader.css'

export function PublicHeader({ page }: { page: 'home' | 'login' | 'rooms' | 'application' | 'recovery' | 'tenancy-ended' }) {
  const home = page === 'home'
  const browse = home || page === 'login'
  const rooms = publicRoomHref()

  return <header className="public-header">
    <div className="public-header-inner">
      <WorkspaceBrand />
      {page !== 'tenancy-ended' && <nav aria-label="Public navigation">
        {browse && <a className={home ? 'ux-quiet public-header-home-browse' : 'ux-quiet'} href={rooms}>Browse rooms</a>}
        {page !== 'login' && <a className="admin-secondary" href="#/login">Sign in</a>}
        {home && <a className="admin-primary" href={rooms}>Sign up</a>}
      </nav>}
    </div>
  </header>
}
