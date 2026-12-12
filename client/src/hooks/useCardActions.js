import { useCallback } from 'react'
import { useNavigate } from 'react-router-dom'
import { toast } from 'sonner'
import { ROUTES } from '@/config/constants'
import { useCompareSelection } from '@/hooks/useCompareSelection'
import { useWatchlist } from '@/hooks/useWatchlist'

export function useCardActions() {
  const navigate = useNavigate()
  const { setStatus } = useWatchlist()
  const { selectedUids, toggle } = useCompareSelection()

  const onWatchlistChange = useCallback(
    (item, nextApiStatus) => setStatus(item, nextApiStatus),
    [setStatus]
  )

  const onQuickCompare = useCallback(
    (item) => {
      const result = toggle(item)
      if (result === 'rejected_type') {
        toast.error('Cannot mix Movies and TV Series', {
          description: 'Compare Movies with Movies, or TV Series with TV Series.'
        })
      } else if (result === 'replaced') {
        toast.info('Replaced the oldest selection', {
          description: `${item.title} is now selected (2/2).`,
          action: {
            label: 'Open Compare',
            onClick: () => navigate(ROUTES.COMPARE)
          }
        })
      } else if (result === 'added') {
        const isFull = selectedUids.length === 1
        toast.success(
          isFull ? 'Ready to compare (2/2)' : `Added "${item.title}" for comparison (1/2)`,
          isFull
            ? {
                action: {
                  label: 'Open Compare',
                  onClick: () => navigate(ROUTES.COMPARE)
                }
              }
            : undefined
        )
      } else if (result === 'removed') {
        toast.info(`Removed "${item.title}" from compare selection`)
      }
      return result
    },
    [navigate, selectedUids.length, toggle]
  )

  return {
    onWatchlistChange,
    onQuickCompare,
    compareSelectedIds: selectedUids
  }
}
