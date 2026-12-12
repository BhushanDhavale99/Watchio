import { useState } from 'react'
import { Trophy, Plus, RotateCcw, AlertCircle } from 'lucide-react'
import { AnimatePresence, useReducedMotion } from 'motion/react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { TopPickSlot } from '@/components/top-picks/TopPickSlot'
import { TopPickPicker } from '@/components/top-picks/TopPickPicker'
import { useTopPicks } from '@/hooks/useTopPicks'

/**
 * Combined Top 3 Picks (Movies & TV Series) section rendered on ProfilePage.
 */
export function TopPicksSection() {
  const reducedMotion = Boolean(useReducedMotion())
  const { picks, status, error, pendingKey, count, isFull, refresh, remove, move } = useTopPicks()
  const [pickerState, setPickerState] = useState({ open: false, mode: 'add', rank: 1 })

  const openAdd = (nextRank = Math.min(3, count + 1)) =>
    setPickerState({ open: true, mode: 'add', rank: nextRank })
  const openReplace = (rank) => setPickerState({ open: true, mode: 'replace', rank })

  return (
    <section aria-label="Top 3 Picks" className="space-y-4">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#38BDF8]">
            <Trophy className="h-4 w-4 text-amber-400" aria-hidden="true" />
            <span>Featured Favorites</span>
            {status === 'ready' && <Badge variant="default">{count} / 3 picked</Badge>}
          </div>
          <h2 className="mt-1 text-2xl font-extrabold text-[#F8FAFC]">Top 3 Picks</h2>
        </div>

        <div className="flex items-center gap-3">
          <p className="text-xs text-[#A1A1AA]">
            One combined list for your favorite Movies and TV Series.
          </p>
          {status === 'ready' && !isFull && count > 0 && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={Boolean(pendingKey)}
              onClick={() => openAdd()}
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Add pick</span>
            </Button>
          )}
        </div>
      </div>

      {status === 'loading' || status === 'idle' ? (
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-3" aria-label="Loading Top 3 Picks">
          {[1, 2, 3].map((rank) => (
            <div key={rank} className="h-[340px] animate-pulse rounded-2xl bg-white/[0.04]" />
          ))}
        </div>
      ) : status === 'error' ? (
        <Card role="alert" className="flex flex-col items-center justify-center gap-3 p-8 text-center border-red-500/25">
          <AlertCircle className="h-6 w-6 text-red-400" aria-hidden="true" />
          <p className="text-sm font-semibold text-[#F8FAFC]">Unable to load your Top 3 Picks</p>
          <p className="text-xs text-[#A1A1AA]">{error || 'Please try again.'}</p>
          <Button type="button" variant="outline" size="sm" onClick={refresh}>
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Retry</span>
          </Button>
        </Card>
      ) : (
        <div className="space-y-4">
          {count === 0 && (
            <Card className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-[#8B5CF6]/25 bg-[#0D1020] p-4">
              <div className="space-y-0.5">
                <p className="text-sm font-semibold text-[#F8FAFC]">No Top 3 Picks yet</p>
                <p className="text-xs text-[#A1A1AA]">
                  Your personal Top 3 holds up to three Movies or TV Series together and guides future recommendations.
                </p>
              </div>
              <Button
                type="button"
                variant="primary"
                size="sm"
                disabled={Boolean(pendingKey)}
                onClick={() => openAdd(1)}
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Add Pick</span>
              </Button>
            </Card>
          )}

          <div className="grid grid-cols-1 gap-5 sm:grid-cols-3">
            <AnimatePresence initial={false} mode="popLayout">
              {[1, 2, 3].map((rank) => {
                const pick = picks.find((p) => p.rank === rank) || null
                const canAddEmpty = !pick && rank === count + 1
                return (
                  <TopPickSlot
                    key={pick ? pick.contentId : `empty-${rank}`}
                    rank={rank}
                    pick={pick}
                    totalCount={count}
                    canAddEmpty={canAddEmpty}
                    pendingKey={pendingKey}
                    reducedMotion={reducedMotion}
                    onOpenAdd={() => openAdd(rank)}
                    onOpenReplace={openReplace}
                    onRemove={remove}
                    onMove={move}
                  />
                )
              })}
            </AnimatePresence>
          </div>
        </div>
      )}

      <TopPickPicker
        open={pickerState.open}
        mode={pickerState.mode}
        rank={pickerState.rank}
        onOpenChange={(open) => setPickerState((prev) => ({ ...prev, open }))}
      />
    </section>
  )
}
