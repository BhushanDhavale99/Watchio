import { Link, useLocation } from 'react-router-dom'
import { Scale, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { useCompareSelection } from '@/hooks/useCompareSelection'
import { ROUTES } from '@/config/constants'

export function CompareTray() {
  const { selection, clear } = useCompareSelection()
  const { pathname } = useLocation()

  // On the Compare page the slots already show the selection; the tray would only cover the arena.
  if (selection.length === 0 || pathname === ROUTES.COMPARE) return null

  return (
    <aside
      aria-label="Compare selection tray"
      className="fixed bottom-4 left-1/2 z-40 w-[calc(100%-2rem)] max-w-2xl -translate-x-1/2 rounded-2xl border border-[#38BDF8]/40 bg-[#0D1020]/95 p-3.5 shadow-[0_20px_50px_rgba(0,0,0,0.8)] backdrop-blur-md"
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-center gap-2.5">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#38BDF8]/35 bg-[#38BDF8]/15 text-[#38BDF8]">
            <Scale className="h-4 w-4" aria-hidden="true" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold text-[#F8FAFC]">
                Compare {selection[0]?.contentType}
              </span>
              <Badge variant="secondary">{selection.length}/2</Badge>
            </div>
            <p className="truncate text-xs text-[#A1A1AA]">
              {selection.map((s) => s.title).join(' vs ')}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <Button asChild variant="brand" size="sm">
            <Link to={ROUTES.COMPARE}>Open Compare</Link>
          </Button>
          <Button type="button" variant="ghost" size="sm" onClick={clear} aria-label="Clear compare selection">
            <X className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Clear</span>
          </Button>
        </div>
      </div>
    </aside>
  )
}
