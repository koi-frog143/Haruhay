import { useEffect, useState } from 'react'
import ResidentDialog from '../../shared/ResidentDialog'
import { PublicHeader } from '../auth/PublicHeader'
import NavigationRegion from '../../shared/NavigationRegion'
import LoadingSkeleton from '../../shared/LoadingSkeleton'
import './LandingPage.css'

export default function LandingPage() {
  const [contactOpen, setContactOpen] = useState(false)
  const [photoState, setPhotoState] = useState<'loading' | 'ready' | 'unavailable'>('loading')

  useEffect(() => {
    document.title = 'Haruhay | Find a room'
    const scrollToSection = () => {
      const id = window.location.hash.slice(1)
      if (['haruhay-way', 'features', 'community'].includes(id)) {
        document.getElementById(id)?.scrollIntoView({ block: 'start' })
      }
    }
    scrollToSection()
    window.addEventListener('hashchange', scrollToSection)
    return () => window.removeEventListener('hashchange', scrollToSection)
  }, [])

  return <div className="landing-page">
    <a className="ux-skip" href="#haruhay-way">Skip to room search</a>
    <PublicHeader page="home" />
    <main className="landing-main">
      <NavigationRegion variant="landing" label="Loading Haruhay">
      <section id="haruhay-way" className="landing-hero" aria-labelledby="landing-title">
        <div className="landing-intro">
          <p className="landing-eyebrow">Boarding houses &amp; dormitories</p>
          <h1 id="landing-title">Find a room. <span>Feel at home.</span></h1>
          <p className="landing-description">Compare living spaces, see the full cost, and find a place that fits.</p>
          <div className="landing-cta">
            <a className="landing-button landing-button-primary" href="#/register?browse=1">Browse rooms</a>
          </div>
        </div>
        <figure className="landing-photograph">
          <div className="landing-photo-frame" data-photo-ready={photoState === 'ready' || undefined}>
            {photoState !== 'unavailable' && <img src="./assets/landing/reference-room.jpg" width="1600" height="1108" fetchPriority="high"
              alt="A single bed and a wooden study desk in a compact room" hidden={photoState !== 'ready'}
              onLoad={() => setPhotoState('ready')} onError={() => setPhotoState('unavailable')} />}
            {photoState === 'loading' && <LoadingSkeleton variant="photo" label="Loading room photograph" />}
            {photoState === 'unavailable' && <div className="landing-photo-unavailable">Reference room photo unavailable</div>}
          </div>
          <figcaption>Reference room photo</figcaption>
        </figure>
      </section>
      <section id="features" className="landing-costs" aria-label="Costs before applying">
        <div><h2>Monthly costs</h2><p>See rent, inclusions, and fixed charges together.</p></div>
        <div><h2>Move-in costs</h2><p>Check deposits and advance payments before you apply.</p></div>
      </section>
      </NavigationRegion>
    </main>
    <footer id="community" className="landing-footer">
      <button type="button" className="admin-link-button" onClick={() => setContactOpen(true)}>Contact Haruhay</button>
    </footer>
    {contactOpen && <ResidentDialog title="Contact Haruhay" onClose={() => setContactOpen(false)}>
      <p>For help with your stay, please contact your boarding house’s front desk.</p>
      <button type="button" className="admin-secondary" onClick={() => setContactOpen(false)}>Close</button>
    </ResidentDialog>}
  </div>
}
