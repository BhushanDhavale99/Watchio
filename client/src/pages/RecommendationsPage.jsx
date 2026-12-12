import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { motion, useReducedMotion } from 'motion/react'
import { CheckCircle2, Compass, Info, RefreshCw, Sparkles } from 'lucide-react'
import { PageContainer } from '@/components/layout/PageContainer'
import { ContentCard } from '@/components/cards/ContentCard'
import { ContentGrid } from '@/components/cards/ContentGrid'
import { Card } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { EmptyState } from '@/components/feedback/EmptyState'
import { ErrorState } from '@/components/feedback/ErrorState'
import { useAuth } from '@/hooks/useAuth'
import { useAsyncData } from '@/hooks/useAsyncData'
import { useCardActions } from '@/hooks/useCardActions'
import { useDecoratedItems } from '@/hooks/useWatchlist'
import { recommendationsService } from '@/services/recommendationsService'
import { mapApiItemToMedia } from '@/lib/mediaMapper'
import { describeApiError } from '@/lib/apiErrors'
import { ROUTES } from '@/config/constants'

const NOTE_COPY = {
  stale: 'Live data is temporarily unavailable, so these are your most recent picks.',
  tmdb_partial: 'Some data sources were unavailable, so this set may be smaller than usual.',
  quality_relaxed: 'Few strong candidates were available, so quality filters were relaxed slightly.',
  small_pool: 'Only a few new titles matched your taste right now.'
}

function Meter({ label, value, goal, to, cta }) {
  const pct = Math.min(100, Math.round((value / goal) * 100))
  const done = value >= goal
  return (
    <li className="space-y-1.5">
      <div className="flex items-center justify-between gap-3 text-sm">
        <span className="flex items-center gap-2 text-[#F8FAFC]">
          {done ? <CheckCircle2 className="h-4 w-4 text-emerald-400" aria-hidden="true" /> : <span className="h-4 w-4 rounded-full border border-white/20" aria-hidden="true" />}
          {label}
        </span>
        <span className="text-xs text-[#A1A1AA]">{Math.min(value, goal)} / {goal}</span>
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-white/10" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={goal} aria-valuenow={Math.min(value, goal)}>
        <div className="h-full rounded-full bg-gradient-to-r from-[#8B5CF6] to-[#38BDF8]" style={{ width: `${pct}%` }} />
      </div>
      {!done && (
        <Link to={to} className="inline-block text-xs font-semibold text-[#38BDF8] hover:underline">
          {cta}
        </Link>
      )}
    </li>
  )
}

function TasteDna({ dna }) {
  if (!dna) return null
  const decade = dna.favoriteDecade ? `${dna.favoriteDecade}s` : null
  return (
    <Card className="mx-auto max-w-4xl space-y-4 p-5" aria-label="Your Taste DNA">
      <div className="flex items-center gap-2">
        <Sparkles className="h-4 w-4 text-[#8B5CF6]" aria-hidden="true" />
        <h2 className="text-base font-bold text-[#F8FAFC]">Your Taste DNA</h2>
        <span className="text-[11px] text-[#9CA3AF]">computed from your own activity</span>
      </div>
      <div className="grid gap-5 sm:grid-cols-2">
        <ul className="space-y-2" aria-label="Genre share">
          {dna.genres.map((g) => (
            <li key={g.key} className="space-y-1">
              <div className="flex justify-between text-xs text-[#E4E4E7]"><span>{g.name}</span><span className="text-[#A1A1AA]">{g.share}%</span></div>
              <div className="h-1.5 overflow-hidden rounded-full bg-white/10"><div className="h-full rounded-full bg-gradient-to-r from-[#8B5CF6] to-[#38BDF8]" style={{ width: `${g.share}%` }} /></div>
            </li>
          ))}
        </ul>
        <div className="space-y-3 text-xs text-[#A1A1AA]">
          {dna.themes.length > 0 && (
            <div className="space-y-1.5">
              <p className="font-semibold uppercase tracking-wide text-[#9CA3AF]">Recurring themes</p>
              <div className="flex flex-wrap gap-1.5">{dna.themes.map((t) => <Badge key={t.key} variant="default">{t.name}</Badge>)}</div>
            </div>
          )}
          {dna.people.length > 0 && (
            <p><span className="font-semibold text-[#9CA3AF]">Names you keep coming back to: </span>{dna.people.map((p) => p.name).join(', ')}</p>
          )}
          <p>
            {decade && <span>Favourite era: <strong className="text-[#E4E4E7]">{decade}</strong> · </span>}
            Movies {dna.format.movie}% · TV {dna.format.tv}%
          </p>
        </div>
      </div>
    </Card>
  )
}

function SlotCard({ slot, item, cardActions, compareSelectedIds, reduced }) {
  const chips = slot.reasons.filter((r) => r.type === 'shared').flatMap((r) => r.labels.map((l) => ({ kind: r.kind, label: l })))
  return (
    <motion.div initial={reduced ? false : { opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.35 }}>
      <Card variant={slot.slot === 'perfect_match' ? 'highlighted' : 'elevated'} className="relative flex h-full flex-col gap-4 overflow-hidden p-5" data-testid={`slot-${slot.slot}`}>
        <div className="mx-auto w-full max-w-[230px]">
          <ContentCard
            item={item}
            compareSelectedIds={compareSelectedIds}
            onWatchlistChange={cardActions.onWatchlistChange}
            onQuickCompare={cardActions.onQuickCompare}
            alwaysShowActions
            disableMotion
          />
        </div>
        {chips.length > 0 && (
          <ul className="flex flex-wrap gap-1.5" aria-label="Shared with your taste">
            {chips.slice(0, 6).map((c) => <li key={`${c.kind}:${c.label}`}><Badge variant="default">{c.label}</Badge></li>)}
          </ul>
        )}
      </Card>
    </motion.div>
  )
}

function Skeletons() {
  // The first set can take several seconds on a cold cache; say so instead of showing blank cards.
  const [slow, setSlow] = useState(false)
  useEffect(() => {
    const timer = setTimeout(() => setSlow(true), 3000)
    return () => clearTimeout(timer)
  }, [])
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3" aria-busy="true" aria-label="Loading recommendations">
        {[0, 1, 2].map((i) => <Skeleton key={i} className="h-[520px] rounded-2xl" />)}
      </div>
      {slow && (
        <p role="status" className="text-center text-sm text-[#A1A1AA]">
          Still analysing your taste — the first set can take up to 15 seconds. Later visits are much faster.
        </p>
      )}
    </div>
  )
}

export default function RecommendationsPage() {
  const { user } = useAuth()
  const userId = user?.id ?? null
  const reduced = useReducedMotion()
  const cardActions = useCardActions()
  const [round, setRound] = useState(0)

  const fetcher = useCallback((signal) => recommendationsService.get(round, signal), [round])
  const state = useAsyncData(fetcher, `recommendations:${userId}:${round}`, { enabled: Boolean(userId) })

  const payload = state.status === 'success' ? state.data?.data : null
  const stale = Boolean(state.data?.meta?.stale)
  const slots = useMemo(() => payload?.slots ?? [], [payload])
  const slotItems = useMemo(() => slots.map((s) => mapApiItemToMedia(s.item)), [slots])
  const starterItems = useMemo(() => (payload?.starterPicks ?? []).map((p) => mapApiItemToMedia(p)), [payload])
  const decoratedSlots = useDecoratedItems(slotItems)
  const decoratedStarters = useDecoratedItems(starterItems)
  const compareSelectedIds = cardActions.compareSelectedIds

  const total = payload?.totalRounds ?? 0
  const notes = useMemo(() => {
    const list = (payload?.notes ?? []).filter((n) => NOTE_COPY[n])
    return stale && !list.includes('stale') ? ['stale', ...list] : list
  }, [payload, stale])

  return (
    <PageContainer className="space-y-8 py-10 sm:py-14">
      <div className="mx-auto max-w-2xl space-y-3 text-center">
        <Badge variant="primary" icon={<Sparkles className="h-3 w-3 shrink-0" aria-hidden="true" />}>Recommendations</Badge>
        <h1 className="text-3xl font-extrabold tracking-tight text-[#F8FAFC] sm:text-4xl">Picked for your taste</h1>
      </div>

      {state.status === 'error' ? (
        <ErrorState title="Unable to load recommendations" message={describeApiError(state.error)} onRetry={state.reload} />
      ) : state.status !== 'success' ? (
        <Skeletons />
      ) : (
        <>
          {notes.length > 0 && (
            <div className="mx-auto flex max-w-4xl flex-col gap-2" role="status">
              {notes.map((n) => (
                <div key={n} className="flex items-start gap-2.5 rounded-xl border border-[#38BDF8]/25 bg-[#0D1020] px-4 py-3 text-xs text-[#A1A1AA]">
                  <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#38BDF8]" aria-hidden="true" />
                  <p>{NOTE_COPY[n]}</p>
                </div>
              ))}
            </div>
          )}

          {payload.mode === 'cold_start' ? (
            <div className="space-y-8">
              <Card className="mx-auto max-w-2xl space-y-4 p-6">
                <div className="flex items-center gap-2"><Compass className="h-5 w-5 text-[#8B5CF6]" aria-hidden="true" /><h2 className="text-lg font-bold text-[#F8FAFC]">Let&apos;s learn your taste</h2></div>
                <p className="text-sm text-[#A1A1AA]">Personal picks start once Watchio has a few real signals from you. Nothing below is personalised yet.</p>
                <ul className="space-y-4">
                  <Meter label="Mark titles as Completed" value={payload.signals.completed} goal={3} to={ROUTES.DISCOVER} cta="Browse Discover" />
                  <Meter label="Choose your Top 3 on your Profile" value={payload.signals.topPicks} goal={1} to={ROUTES.PROFILE} cta="Open Profile" />
                  <Meter label="Compare two titles and pick your favourite" value={payload.signals.preferred} goal={1} to={ROUTES.COMPARE} cta="Open Compare" />
                </ul>
              </Card>
              {decoratedStarters.length > 0 ? (
                <section className="space-y-4" aria-label="Starter picks">
                  <div className="flex items-center gap-2"><h2 className="text-lg font-bold text-[#F8FAFC]">Popular starter picks</h2><Badge variant="secondary">Not personalised yet</Badge></div>
                  <ContentGrid items={decoratedStarters} compareSelectedIds={compareSelectedIds} onWatchlistChange={cardActions.onWatchlistChange} onQuickCompare={cardActions.onQuickCompare} />
                </section>
              ) : (
                <EmptyState icon={<Sparkles className="h-6 w-6" aria-hidden="true" />} title="No starter picks available right now" description="Try again in a moment, or explore Discover to get started." actionLabel="Browse Discover" actionTo={ROUTES.DISCOVER} />
              )}
            </div>
          ) : (
            <div className="space-y-8">
              <TasteDna dna={payload.tasteDna} />
              {payload.mode === 'light' && (
                <div className="mx-auto flex max-w-4xl items-start gap-2.5 rounded-xl border border-[#8B5CF6]/30 bg-[#0D1020] px-4 py-3 text-xs text-[#A1A1AA]" role="status">
                  <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#8B5CF6]" aria-hidden="true" />
                  <p>Light signal: these picks rest on only a few interactions. Complete a few more titles or set your Top 3 for sharper results.</p>
                </div>
              )}
              {slots.length === 0 ? (
                <EmptyState icon={<Sparkles className="h-6 w-6" aria-hidden="true" />} title="No new matches right now" description="You've already saved or seen the best matches we could find. Explore Discover or check back later." actionLabel="Browse Discover" actionTo={ROUTES.DISCOVER} />
              ) : (
                <div className={`grid grid-cols-1 gap-6 ${slots.length >= 3 ? 'lg:grid-cols-3' : slots.length === 2 ? 'lg:grid-cols-2' : 'mx-auto max-w-md'}`}>
                  {slots.map((slot, i) => (
                    <SlotCard key={`${slot.slot}:${slot.item.content_type}:${slot.item.tmdb_id}`} slot={slot} item={decoratedSlots[i]} cardActions={cardActions} compareSelectedIds={compareSelectedIds} reduced={Boolean(reduced)} />
                  ))}
                </div>
              )}
              {total > 1 && (
                <div className="flex justify-center">
                  <Button type="button" variant="outline" onClick={() => setRound((r) => (r + 1) % total)} disabled={state.isLoading}>
                    <RefreshCw className="h-4 w-4" aria-hidden="true" />
                    More
                  </Button>
                </div>
              )}
            </div>
          )}
        </>
      )}
    </PageContainer>
  )
}
