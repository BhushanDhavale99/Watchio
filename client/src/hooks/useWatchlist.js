import { useContext, useEffect, useMemo } from 'react'
import { WatchlistContext } from '@/context/watchContext'
import { API_STATUS_TO_UI } from '@/lib/mediaMapper'

export function useWatchlist() {
  const ctx = useContext(WatchlistContext)
  if (!ctx) throw new Error('useWatchlist must be used inside <WatchlistProvider>.')
  return ctx
}

/** Requests statuses for the given items in ONE batched call and returns them decorated for ContentCard. */
export function useDecoratedItems(items) {
  const { ensure, getStatus, busy } = useWatchlist()
  useEffect(() => {
    ensure(items)
  }, [items, ensure])

  const statusKey = items
    .map((it) => `${it.uid}:${getStatus(it.uid) || ''}:${busy.has(it.uid) ? '1' : '0'}`)
    .join('|')

  return useMemo(() => {
    void statusKey
    return items.map((it) => ({
      ...it,
      watchlistStatus: API_STATUS_TO_UI[getStatus(it.uid)] || null,
      watchlistBusy: busy.has(it.uid)
    }))
    // eslint-disable-next-line react-hooks/exhaustive-deps -- statusKey captures getStatus(uid) & busy.has(uid) per item
  }, [items, statusKey])
}
