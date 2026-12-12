import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Film, Tv, Layers, Swords, AlertCircle } from 'lucide-react'
import { motion, useReducedMotion } from 'motion/react'
import { toast } from 'sonner'
import '@/styles/battle.css'
import RadialRushBackground from '@/components/backgrounds/RadialRushBackground'
import { PageContainer } from '@/components/layout/PageContainer'
import { Button } from '@/components/ui/button'
import { SegmentedControl } from '@/components/ui/tabs'
import { ErrorState } from '@/components/feedback/ErrorState'
import { ComparisonSlot } from '@/components/comparison/ComparisonSlot'
import { SeasonSeriesSelector } from '@/components/comparison/SeasonSeriesSelector'
import { SeasonSlot } from '@/components/comparison/SeasonSlot'
import { BattleArena } from '@/components/comparison/BattleArena'
import { ComparisonResults } from '@/components/comparison/ComparisonResults'
import { COMPARISON_MODES } from '@/config/constants'
import { useCompareSelection } from '@/hooks/useCompareSelection'
import { useBattleSequence } from '@/hooks/useBattleSequence'
import { comparisonService } from '@/services/comparisonService'
import { tmdbService } from '@/services/tmdbService'
import { mapDetailsToMedia } from '@/lib/mediaMapper'
import { resolveMediaUrl } from '@/lib/image'
import { toVerdict } from '@/lib/battleTimeline'
import {
  buildComparisonRunPayload,
  validateComparisonPair
} from '@/lib/comparisonValidation'
import { describeApiError } from '@/lib/apiErrors'
import { WATCHIO_EASE } from '@/lib/motion'

const MODE_ICONS = {
  'movie-vs-movie': <Film className="h-3.5 w-3.5" aria-hidden="true" />,
  'series-vs-series': <Tv className="h-3.5 w-3.5" aria-hidden="true" />,
  'season-vs-season': <Layers className="h-3.5 w-3.5" aria-hidden="true" />
}

const MODE_OPTIONS = COMPARISON_MODES.map((m) => ({
  id: m.id,
  label: m.label,
  icon: MODE_ICONS[m.id] || null
}))

function toFighter(item, season = null, parentSeries = null) {
  if (!item) return null
  if (season && parentSeries) {
    const seasonTitle =
      Number(season.seasonNumber) === 0
        ? 'Specials'
        : season.title || season.seasonName || `Season ${season.seasonNumber}`
    return {
      title: seasonTitle,
      subtitle: `${parentSeries.title}${season.year ? ` · ${season.year}` : ''}`,
      posterUrl: resolveMediaUrl(season.posterUrl || season.posterPath || parentSeries.posterUrl, 'poster', 'md', parentSeries.title)
    }
  }
  const typeLabel = item.contentType || 'Title'
  const rawPoster = item.posterUrl ?? item.posterPath ?? null
  return {
    title: item.title,
    subtitle: `${typeLabel}${item.year ? ` · ${item.year}` : ''}`,
    posterUrl: resolveMediaUrl(rawPoster, 'poster', 'md', item.title)
  }
}

function fromTrayToSlots(selection) {
  const firstType = selection?.[0]?.contentType
  if (firstType === 'TV Series') {
    return {
      mode: 'series-vs-series',
      itemA: selection[0] || null,
      itemB: selection[1] || null
    }
  }
  if (firstType === 'Movie') {
    return {
      mode: 'movie-vs-movie',
      itemA: selection[0] || null,
      itemB: selection[1] || null
    }
  }
  return {
    mode: 'movie-vs-movie',
    itemA: null,
    itemB: null
  }
}

/**
 * Watchio Comparison Engine page:
 * Movie vs Movie, TV Series vs TV Series, and same-series Season vs Season.
 */
export function ComparePage() {
  const reducedMotion = Boolean(useReducedMotion())
  const { selection, setSlot, replaceSelection, clear: clearTray } = useCompareSelection()
  const initialTray = useMemo(() => fromTrayToSlots(selection), []) // eslint-disable-line react-hooks/exhaustive-deps

  const [mode, setMode] = useState(initialTray.mode)
  const [itemA, setItemA] = useState(initialTray.itemA)
  const [itemB, setItemB] = useState(initialTray.itemB)
  const [series, setSeries] = useState(null)
  const [seasonA, setSeasonA] = useState(null)
  const [seasonB, setSeasonB] = useState(null)
  const [loadingSeasons, setLoadingSeasons] = useState(false)
  const [seasonsError, setSeasonsError] = useState(null)

  const [result, setResult] = useState(null)
  const [choiceBusy, setChoiceBusy] = useState(false)
  const [choiceError, setChoiceError] = useState(null)

  const seasonAbortRef = useRef(null)
  const lastLoadedSeriesRef = useRef(null)
  const battle = useBattleSequence({ reducedMotion })

  useEffect(() => {
    return () => {
      seasonAbortRef.current?.abort()
    }
  }, [])

  // Hydrate tray items if user navigated in from Discover/Details while idle
  useEffect(() => {
    if (battle.isBusy || battle.phase !== 'idle') return
    if (mode === 'season-vs-season') return
    if (!selection.length) return

    const expectedType = mode === 'series-vs-series' ? 'TV Series' : 'Movie'
    if (selection.every((s) => s.contentType === expectedType)) {
      if (!itemA && !itemB) {
        setItemA(selection[0] || null)
        setItemB(selection[1] || null)
      }
    }
  }, [battle.isBusy, battle.phase, itemA, itemB, mode, selection])

  const loadSeriesDetails = useCallback(async (chosenSeries) => {
    seasonAbortRef.current?.abort()
    const controller = new AbortController()
    seasonAbortRef.current = controller
    lastLoadedSeriesRef.current = chosenSeries

    setSeries(chosenSeries)
    setSeasonA(null)
    setSeasonB(null)
    setSeasonsError(null)
    setLoadingSeasons(true)
    setResult(null)
    battle.reset()

    try {
      const tmdbId = chosenSeries.tmdbId ?? chosenSeries.id
      const res = await tmdbService.tvDetails(tmdbId, controller.signal)
      if (controller.signal.aborted) return
      const mapped = mapDetailsToMedia(res.data)
      const seasons = [...(mapped.seasons || [])]
        .map((s) => ({ ...s, parentTmdbId: mapped.tmdbId }))
        .sort((a, b) => Number(a.seasonNumber) - Number(b.seasonNumber))
      setSeries({ ...mapped, seasons })
    } catch (err) {
      if (controller.signal.aborted || err?.name === 'AbortError') return
      setSeasonsError(describeApiError(err))
    } finally {
      if (!controller.signal.aborted) setLoadingSeasons(false)
    }
  }, [battle])

  const handleModeChange = (nextMode) => {
    if (battle.isBusy || nextMode === mode) return

    battle.reset()
    setResult(null)
    setChoiceError(null)
    setMode(nextMode)

    if (nextMode === 'movie-vs-movie') {
      setSeries(null)
      setSeasonA(null)
      setSeasonB(null)
      setSeasonsError(null)
      const nextA = itemA?.contentType === 'Movie' ? itemA : null
      const nextB = itemB?.contentType === 'Movie' ? itemB : null
      setItemA(nextA)
      setItemB(nextB)
      replaceSelection([nextA, nextB])
    } else if (nextMode === 'series-vs-series') {
      setSeries(null)
      setSeasonA(null)
      setSeasonB(null)
      setSeasonsError(null)
      const nextA = itemA?.contentType === 'TV Series' ? itemA : null
      const nextB = itemB?.contentType === 'TV Series' ? itemB : null
      setItemA(nextA)
      setItemB(nextB)
      replaceSelection([nextA, nextB])
    } else {
      // Entering Season vs Season: drop movie selections cleanly
      setItemA(null)
      setItemB(null)
      clearTray()
    }
  }

  const handleSelectItemA = (chosen) => {
    if (battle.isBusy) return
    battle.reset()
    setResult(null)
    setChoiceError(null)
    setItemA(chosen)
    setSlot(0, chosen)
  }

  const handleSelectItemB = (chosen) => {
    if (battle.isBusy) return
    battle.reset()
    setResult(null)
    setChoiceError(null)
    setItemB(chosen)
    setSlot(1, chosen)
  }

  const handleClearItemA = () => {
    if (battle.isBusy) return
    battle.reset()
    setResult(null)
    setChoiceError(null)
    setItemA(null)
    replaceSelection([itemB].filter(Boolean))
  }

  const handleClearItemB = () => {
    if (battle.isBusy) return
    battle.reset()
    setResult(null)
    setChoiceError(null)
    setItemB(null)
    replaceSelection([itemA].filter(Boolean))
  }

  const validation = useMemo(
    () => validateComparisonPair({ mode, itemA, itemB, series, seasonA, seasonB }),
    [mode, itemA, itemB, series, seasonA, seasonB]
  )

  const handleStartBattle = () => {
    if (!validation.valid || battle.isBusy || loadingSeasons || seasonsError) return
    const payload = buildComparisonRunPayload({ mode, itemA, itemB, series, seasonA, seasonB })
    if (!payload) return

    setChoiceError(null)
    setResult(null)
    battle.start(async () => {
      const response = await comparisonService.run(payload)
      if (!toVerdict(response)) {
        throw new Error('Comparison response was incomplete.')
      }
      setResult(response)
      return response
    })
  }

  const handlePersonalChoice = async (nextChoice) => {
    const cmpId = result?.comparison?.id
    if (!cmpId || choiceBusy) return

    setChoiceBusy(true)
    setChoiceError(null)
    try {
      const updated = await comparisonService.setPersonalChoice(cmpId, nextChoice)
      setResult((prev) => (prev ? { ...prev, comparison: updated } : prev))
      toast.success(nextChoice === null ? 'Personal preference cleared.' : 'Personal preference saved.')
    } catch (err) {
      setChoiceError(describeApiError(err))
    } finally {
      setChoiceBusy(false)
    }
  }

  const handleNewComparison = () => {
    if (battle.isBusy) return
    battle.reset()
    setResult(null)
    setChoiceError(null)
    setItemA(null)
    setItemB(null)
    setSeries(null)
    setSeasonA(null)
    setSeasonB(null)
    setSeasonsError(null)
    clearTray()
  }

  const arenaFighters = useMemo(() => {
    if (result?.items?.length === 2) {
      const [rA, rB] = result.items
      if (mode === 'season-vs-season' && series) {
        return {
          a: toFighter(series, { seasonNumber: rA.seasonNumber, title: rA.seasonName, year: rA.year, posterUrl: rA.posterPath }, { title: rA.parentSeriesTitle || series.title, posterUrl: series.posterUrl }),
          b: toFighter(series, { seasonNumber: rB.seasonNumber, title: rB.seasonName, year: rB.year, posterUrl: rB.posterPath }, { title: rB.parentSeriesTitle || series.title, posterUrl: series.posterUrl })
        }
      }
      return {
        a: toFighter(rA),
        b: toFighter(rB)
      }
    }

    if (mode === 'season-vs-season') {
      return {
        a: seasonA && series ? toFighter(series, seasonA, series) : null,
        b: seasonB && series ? toFighter(series, seasonB, series) : null
      }
    }

    return {
      a: toFighter(itemA),
      b: toFighter(itemB)
    }
  }, [itemA, itemB, mode, result, seasonA, seasonB, series])

  const hasAnySelection =
    mode === 'season-vs-season' ? Boolean(series || seasonA || seasonB) : Boolean(itemA || itemB)
  const radialRushActive = battle.phase === 'charging' || battle.phase === 'clash'

  return (
    <>
      <RadialRushBackground battle={radialRushActive} stormVignette={false} scrim />
      <div className="relative z-10">
        <PageContainer className="py-6 sm:py-8 space-y-6">
      {/* Header + Mode Switcher */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-[#F8FAFC]">
          Compare Head to Head
        </h1>

        <div className={battle.isBusy ? 'pointer-events-none opacity-60' : undefined}>
          <SegmentedControl options={MODE_OPTIONS} value={mode} onChange={handleModeChange} />
        </div>
      </div>

      {/* Contender Selection Slots */}
      {mode === 'season-vs-season' ? (
        <div className="space-y-5">
          <SeasonSeriesSelector
            series={series}
            loadingSeasons={loadingSeasons}
            loadError={seasonsError}
            disabled={battle.isBusy}
            onSelectSeries={loadSeriesDetails}
            onRetrySeasons={() => lastLoadedSeriesRef.current && loadSeriesDetails(lastLoadedSeriesRef.current)}
            onClearSeries={() => {
              if (battle.isBusy) return
              seasonAbortRef.current?.abort()
              setSeries(null)
              setSeasonA(null)
              setSeasonB(null)
              setSeasonsError(null)
              setResult(null)
              battle.reset()
            }}
          />

          {series && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <SeasonSlot
                slotLabel="Season A"
                accentColor="#8B5CF6"
                series={series}
                seasons={series.seasons || []}
                selectedSeason={seasonA}
                otherSeason={seasonB}
                loading={loadingSeasons}
                disabled={battle.isBusy}
                onSelectSeason={(s) => {
                  if (battle.isBusy) return
                  battle.reset()
                  setResult(null)
                  setSeasonA(s)
                }}
                onClear={() => {
                  if (battle.isBusy) return
                  battle.reset()
                  setResult(null)
                  setSeasonA(null)
                }}
              />
              <SeasonSlot
                slotLabel="Season B"
                accentColor="#38BDF8"
                series={series}
                seasons={series.seasons || []}
                selectedSeason={seasonB}
                otherSeason={seasonA}
                loading={loadingSeasons}
                disabled={battle.isBusy}
                onSelectSeason={(s) => {
                  if (battle.isBusy) return
                  battle.reset()
                  setResult(null)
                  setSeasonB(s)
                }}
                onClear={() => {
                  if (battle.isBusy) return
                  battle.reset()
                  setResult(null)
                  setSeasonB(null)
                }}
              />
            </div>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <ComparisonSlot
            slotLabel="Contender A"
            mode={mode}
            item={itemA}
            otherItem={itemB}
            disabled={battle.isBusy}
            onSelect={handleSelectItemA}
            onClear={handleClearItemA}
          />
          <ComparisonSlot
            slotLabel="Contender B"
            mode={mode}
            item={itemB}
            otherItem={itemA}
            disabled={battle.isBusy}
            onSelect={handleSelectItemB}
            onClear={handleClearItemB}
          />
        </div>
      )}

      {/* Manual Battle Trigger & Validation Hint */}
      <div className="flex flex-col items-center justify-center gap-3 text-center">
        {hasAnySelection && !validation.valid && (
          <p className="inline-flex items-center gap-2 rounded-full border border-white/[0.08] bg-[#121627] px-4 py-1.5 text-xs text-[#A1A1AA]">
            <AlertCircle className="h-3.5 w-3.5 text-[#38BDF8]" aria-hidden="true" />
            <span>{validation.error}</span>
          </p>
        )}

        <Button
          type="button"
          variant="primary"
          size="lg"
          disabled={!validation.valid || battle.isBusy || loadingSeasons || Boolean(seasonsError)}
          onClick={handleStartBattle}
          className="min-w-44"
        >
          <Swords className="h-4 w-4" aria-hidden="true" />
          <span>{battle.isBusy ? 'Battling…' : 'Battle'}</span>
        </Button>
      </div>

      {/* Battle Error State (Retry stays clean, keeps contender selections intact) */}
      {battle.error && (
        <ErrorState
          title="Comparison failed"
          message={describeApiError(battle.error)}
          onRetry={validation.valid ? handleStartBattle : undefined}
          retryLabel="Retry Battle"
        />
      )}

      {/* Animated Two-Contender Battle Arena */}
      {arenaFighters.a && arenaFighters.b && (battle.phase !== 'idle' || validation.valid) && (
        <BattleArena
          fighterA={arenaFighters.a}
          fighterB={arenaFighters.b}
          phase={battle.phase}
          verdict={battle.verdict}
          reducedMotion={reducedMotion}
          onSkip={battle.skip}
          onReplay={battle.replay}
        />
      )}

      {/* Full Breakdown, Context & Personal Choice Revealed After Arena Settles */}
      {battle.phase === 'done' && result && (
        <motion.div
          initial={reducedMotion ? { opacity: 1 } : { opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={reducedMotion ? { duration: 0 } : { duration: 0.3, ease: WATCHIO_EASE }}
        >
          <ComparisonResults
            result={result}
            choiceBusy={choiceBusy}
            choiceError={choiceError}
            onPersonalChoice={handlePersonalChoice}
            onReplay={battle.replay}
            onNewComparison={handleNewComparison}
          />
        </motion.div>
      )}
        </PageContainer>
      </div>
    </>
  )
}

export default ComparePage
