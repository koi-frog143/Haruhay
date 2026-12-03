import LoadingSkeleton from '../../shared/LoadingSkeleton'
import { useEffect, useState } from 'react'
import ResidentLayout from '../resident/ResidentLayout'
import './CommunityBoard.css'
import ResidentDialog from '../../shared/ResidentDialog'
import { announcementDate, announcementLink, categories, loadResidentNotices, residentAnnouncements, useNoticeList } from './announcementApi'
import type { ResidentNoticeDetail } from './announcementApi'
import { ApiError, api } from '../auth/registrationApi'
import { getWorkspaceSession } from '../../app/workspaceSession'
import { useLiveRecordRefresh } from '../notifications/useLiveInbox'

const asset = (name: string) => `./assets/dashboard/${name}`
const liveIcons = { GENERAL: 'billing-calendar.svg', MAINTENANCE: 'community-droplet.svg', COMMUNITY: 'community-heart-card.svg' }
export default function CommunityBoard({ announcementId }: { announcementId?: string }) {
  const { rows, loading, error, refresh, refreshQuietly } = useNoticeList(loadResidentNotices)
  useLiveRecordRefresh('ANNOUNCEMENT', refreshQuietly)
  const showProperty = new Set(getWorkspaceSession()?.applications.filter(app => app.tenancy_status === 'ACTIVE').map(app => app.property_id)).size > 1
  const announcements = rows.map(row => ({
    id: row.id, title: row.title, description: row.summary, date: announcementDate(row.publishedAt),
    icon: liveIcons[row.category], category: categories[row.category], property: showProperty ? row.propertyName : undefined,
  }))
  const [notice, setNotice] = useState('')
  const [allOpen, setAllOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState('')
  const matching = announcements.filter(item => (!category || item.category === category) &&
    `${item.title} ${item.description} ${item.property ?? ''}`.toLowerCase().includes(query.trim().toLowerCase()))
  const featured = announcements[0]

  useEffect(() => {
    document.title = 'Community announcements | Haruhay'
  }, [])

  return <ResidentLayout
    activeSection="Community"
    breadcrumb="Community"
    notice={notice}
    onNotice={setNotice}
    onDismissNotice={() => setNotice('')}
  >
    <div className="resident-content community-content">
      <header className="resident-page-heading">
        <span>HOME TOGETHER</span>
        <h1>Community announcements</h1>
        <p>The little updates that make sharing a space easier.</p>
      </header>

      {loading && <LoadingSkeleton variant="list" label="Loading announcements" />}
      {error && <div className="resident-pending-requests" role="alert"><p>{error}</p><button className="admin-secondary" onClick={refresh}>Try again</button></div>}
      {!loading && !error && (featured ? <section className="community-featured live-featured" aria-labelledby="community-featured-title">
        <span className="community-notice-badge">{featured.category}</span>
        <h2 id="community-featured-title">{featured.title}</h2>
        <p>{featured.description}</p>
        <small>{featured.date} · {featured.property ?? 'Management'}</small>
        <span className="community-featured-icon"><img src={asset(featured.icon)} width="26" height="26" alt="" /></span>
        <a className="admin-secondary" href={announcementLink(featured.id)}>Read announcement</a>
      </section> : <p className="resident-pending-requests">No published announcements yet.</p>)}

      {!loading && !error && announcements.length > 0 && <section className="community-recent" aria-labelledby="community-recent-title">
        <div className="community-section-heading">
          <h2 id="community-recent-title">Recent announcements</h2>
          <button type="button" onClick={() => { setQuery(''); setCategory(''); setAllOpen(true) }}>View all <span aria-hidden="true">→</span></button>
        </div>

        <div className="community-card-grid">
          {announcements.slice(1, 4).map(announcement => {
            const content = <>
              <span className="community-card-icon"><img src={asset(announcement.icon)} width="26" height="26" alt="" /></span>
              <h3>{announcement.title}</h3>
              <p>{announcement.description}</p>
              <small>{announcement.category} · {announcement.property ? announcement.property + ' · ' : ''}{announcement.date}</small>
            </>
            return <a href={announcementLink(announcement.id)} className="community-card community-card-open live-community-card" key={announcement.id}>{content}</a>
          })}
        </div>
      </section>}

    </div>
    {allOpen && <ResidentDialog title="Community announcements" eyebrow="HOME TOGETHER" onClose={() => setAllOpen(false)}>
      <div className="dialog-body">
        <label>Find an announcement<input type="search" value={query} onChange={event => setQuery(event.target.value)} /></label>
        <label>Category<select value={category} onChange={event => setCategory(event.target.value)}>
          <option value="">All categories</option>{Object.values(categories).map(value => <option key={value}>{value}</option>)}
        </select></label>
        <p role="status">{matching.length} {matching.length === 1 ? 'announcement' : 'announcements'}</p>
        <ul className="dialog-list">{matching.map(item => <li key={item.id}>
          <strong><a href={announcementLink(item.id)}>{item.title}</a></strong>
          <small>{item.date} · {item.property ?? item.category}</small>
          <p>{item.description}</p>
        </li>)}</ul>
        {!matching.length && <><p>No announcements match your search.</p><button className="admin-secondary" type="button" onClick={() => { setQuery(''); setCategory('') }}>Clear filters</button></>}
      </div>
    </ResidentDialog>}
    {announcementId !== undefined && <LiveAnnouncementDetail id={announcementId} />}
  </ResidentLayout>
}

function LiveAnnouncementDetail({ id }: { id: string }) {
  const validId = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/iu.test(id)
  const [detail, setDetail] = useState<ResidentNoticeDetail | null>(null)
  const [error, setError] = useState('')
  const [retry, setRetry] = useState(0)
  const [unavailable, setUnavailable] = useState(false)
  const close = () => { window.location.hash = '/resident/community' }

  useEffect(() => {
    if (!validId) return
    let active = true
    api<ResidentNoticeDetail>(residentAnnouncements + '/' + id).then(data => {
      if (active) setDetail(data)
    }).catch(error => {
      if (!active) return
      if (error instanceof ApiError && [401, 403, 404].includes(error.status)) setUnavailable(true)
      else setError(error instanceof Error ? error.message : 'Could not load the announcement.')
    })
    return () => { active = false }
  }, [id, retry, validId])

  return <ResidentDialog title={detail?.announcement.title ?? 'Announcement'} eyebrow="COMMUNITY NOTICE" footerNote="" onClose={close}>
    <div className="dialog-body">
      {!validId || unavailable ? <p role="alert">This announcement is unavailable.</p>
        : error ? <><p role="alert">{error}</p><button className="admin-secondary" onClick={() => { setError(''); setRetry(retry + 1) }}>Try again</button></>
        : detail ? <>
          <small>{detail.announcement.propertyName} · {categories[detail.announcement.category]} · {announcementDate(detail.announcement.publishedAt)}</small>
          <p>{detail.announcement.summary}</p><p className="announcement-message">{detail.message}</p>
        </> : <LoadingSkeleton variant="detail" label="Loading announcement" />}
    </div>
    <a className="dialog-primary" href="#/resident/community">Back to community board</a>
  </ResidentDialog>
}
