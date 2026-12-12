import { useContext } from 'react'
import { TopPicksContext } from '@/context/topPicksContext'

export function useTopPicks() {
  const ctx = useContext(TopPicksContext)
  if (!ctx) throw new Error('useTopPicks must be used inside <TopPicksProvider>.')
  return ctx
}
