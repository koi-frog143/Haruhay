import { useState } from 'react'
import ResidentDialog from '../../shared/ResidentDialog'
import { getSearchEntries, residentServices } from './residentToolsData'
import { useWorkspaceData } from '../../shared/workspaceStore'

type Props = { mode: 'search' | 'services'; initialQuery?: string; onClose: () => void }

export default function ResidentTools({ mode, initialQuery = '', onClose }: Props) {
  const [query, setQuery] = useState(initialQuery)
  const searchEntries = useWorkspaceData(getSearchEntries)
  const terms = query.trim().toLowerCase().split(/\s+/u).filter(Boolean)
  const results = terms.length ? searchEntries.filter(item => terms.every(term => `${item.title} ${item.description}`.toLowerCase().includes(term))) : []
  const search = mode === 'search'
  const entries = search ? results : residentServices
  return <ResidentDialog title={search ? 'Search Haruhay' : 'All services'} onClose={onClose}>
    <div className="dialog-body">
      {search && <>
        <label>Search pages and your records<input type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder="Try plumbing, package or visitor…" /></label>
        <p role="status">{terms.length ? `${results.length} results` : 'Enter a search term to find services, tickets, packages, payments and visitor requests.'}</p>
      </>}
      <ul className="dialog-list">{entries.map((item, index) => <li key={`${item.href}-${index}`}>
        <a href={item.href} onClick={onClose}>{item.title}</a><small>{item.description}</small>
      </li>)}</ul>
      {search && terms.length > 0 && !results.length && <p>No matches. Try a name, ticket number or service such as payments.</p>}
    </div>
  </ResidentDialog>
}
