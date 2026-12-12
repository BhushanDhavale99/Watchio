import { ArrowUp, ArrowDown, RefreshCw, Trash2, Plus, Trophy, Sparkles } from 'lucide-react'
import { motion } from 'motion/react'
import { ContentCard } from '@/components/cards/ContentCard'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { cn } from '@/lib/utils'
import { WATCHIO_EASE } from '@/lib/motion'

const RANK_STYLES = {
  1: {
    frame: 'border-[#8B5CF6]/65 shadow-[0_0_28px_rgba(139,92,246,0.22)] ring-1 ring-[#8B5CF6]/30',
    badge: 'bg-[#8B5CF6] text-white border-[#C4B5FD]/50',
    empty: 'border-[#8B5CF6]/35 bg-[#12162A]'
  },
  2: {
    frame: 'border-[#38BDF8]/45 shadow-[0_0_18px_rgba(56,189,248,0.12)]',
    badge: 'bg-[#0D1020]/95 text-[#7DD3FC] border-[#38BDF8]/45',
    empty: 'border-white/[0.12] bg-[#0F1324]'
  },
  3: {
    frame: 'border-white/[0.12]',
    badge: 'bg-[#080912]/90 text-[#F8FAFC] border-white/20',
    empty: 'border-white/[0.08] bg-[#0D1020]'
  }
}

/**
 * Single ranked slot (#1, #2, #3) for a user's combined Top 3 Picks list.
 */
export function TopPickSlot({
  rank,
  pick,
  totalCount,
  canAddEmpty = false,
  pendingKey = null,
  reducedMotion = false,
  onOpenAdd,
  onOpenReplace,
  onRemove,
  onMove
}) {
  const styles = RANK_STYLES[rank] || RANK_STYLES[3]
  const isBusy = Boolean(pendingKey)

  const content = pick ? (
    <div
      data-testid={`top-pick-slot-${rank}`}
      className={cn(
        'relative flex h-full flex-col rounded-2xl border p-2.5 bg-[#121627]/80 transition-colors',
        styles.frame
      )}
    >
      <div className="relative flex-1">
        <div
          className={cn(
            'absolute left-3 top-3 z-20 inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-black shadow-md',
            styles.badge
          )}
        >
          {rank === 1 && <Trophy className="h-3 w-3 text-amber-300" aria-hidden="true" />}
          <span>#{rank} Pick</span>
        </div>

        <ContentCard item={pick} showCompletedBadge={false} disableMotion className="h-full" />
      </div>

      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-1.5 px-1 pt-1 border-t border-white/[0.06]">
        <div className="flex items-center gap-1">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={isBusy || rank === 1}
            onClick={() => onMove(rank, -1)}
            aria-label={`Move ${pick.title} up`}
            className="h-8 px-2 text-xs"
          >
            <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={isBusy || rank >= totalCount}
            onClick={() => onMove(rank, 1)}
            aria-label={`Move ${pick.title} down`}
            className="h-8 px-2 text-xs"
          >
            <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
          </Button>
        </div>

        <div className="flex items-center gap-1">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={isBusy}
            onClick={() => onOpenReplace(rank)}
            aria-label={`Replace #${rank} ${pick.title}`}
            className="h-8 px-2.5 text-xs"
          >
            <RefreshCw className="h-3 w-3" aria-hidden="true" />
            <span>Replace</span>
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={isBusy}
            onClick={() => onRemove(rank)}
            aria-label={`Remove #${rank} ${pick.title}`}
            className="h-8 px-2 text-xs text-red-300 hover:text-red-200 hover:bg-red-500/10"
          >
            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
          </Button>
        </div>
      </div>
    </div>
  ) : (
    <Card
      data-testid={`top-pick-slot-${rank}`}
      className={cn(
        'flex h-full min-h-[300px] flex-col items-center justify-center gap-3 border-dashed p-5 text-center',
        styles.empty
      )}
    >
      <Badge variant={rank === 1 ? 'primary' : 'default'}>
        {rank === 1 && <Sparkles className="h-3 w-3" aria-hidden="true" />}
        <span>#{rank} Pick</span>
      </Badge>
      <p className="text-sm font-semibold text-[#F8FAFC]">Empty position</p>
      <p className="text-xs text-[#A1A1AA] max-w-[14rem]">
        {canAddEmpty
          ? 'Add a favorite Movie or TV Series to fill this spot.'
          : `Fill position #${rank - 1} first to unlock this slot.`}
      </p>
      {canAddEmpty && (
        <Button
          type="button"
          variant={rank === 1 ? 'primary' : 'outline'}
          size="sm"
          disabled={isBusy}
          onClick={onOpenAdd}
          aria-label={`Add #${rank} pick`}
        >
          <Plus className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Add pick</span>
        </Button>
      )}
    </Card>
  )

  if (reducedMotion) {
    return <div className="h-full">{content}</div>
  }

  return (
    <motion.div
      layout="position"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.2, ease: WATCHIO_EASE }}
      className="h-full"
    >
      {content}
    </motion.div>
  )
}
