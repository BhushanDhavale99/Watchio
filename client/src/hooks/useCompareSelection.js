import { useContext } from 'react'
import { CompareContext } from '@/context/compareContext'

export function useCompareSelection() {
  const ctx = useContext(CompareContext)
  if (!ctx) throw new Error('useCompareSelection must be used inside <CompareSelectionProvider>.')
  return ctx
}
