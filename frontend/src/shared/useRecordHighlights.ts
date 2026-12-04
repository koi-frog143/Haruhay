import { useEffect, useRef } from 'react'

export function useRecordHighlights(scope: string | undefined, records: ReadonlyMap<string, string> | null) {
  const root = useRef<HTMLDivElement>(null)
  const previous = useRef<{ scope: string; records: ReadonlyMap<string, string> } | null>(null)

  useEffect(() => {
    if (!scope || !records) {
      previous.current = null
      return
    }

    const before = previous.current
    previous.current = { scope, records }
    if (before?.scope !== scope || !matchMedia('(prefers-reduced-motion: no-preference)').matches) return

    const changed = new Set<string>()
    for (const [id, value] of records) {
      if (value !== before.records.get(id)) changed.add(id)
    }
    if (!changed.size) return

    root.current?.querySelectorAll<HTMLElement>('[data-live-record]').forEach(row => {
      if (!changed.has(row.dataset.liveRecord ?? '') || !row.getClientRects().length) return
      if (row.hasAttribute('data-live-highlight')) {
        row.removeAttribute('data-live-highlight')
        row.getBoundingClientRect()
      }
      row.setAttribute('data-live-highlight', '')
    })
  }, [records, scope])

  return root
}
