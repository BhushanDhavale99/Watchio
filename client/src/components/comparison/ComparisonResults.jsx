import { RotateCcw, Trophy, Heart, Info, Check } from 'lucide-react'
import { Card } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'

function formatDisplayLabel(item) {
  if (!item) return 'Contender'
  if (item.seasonName) {
    return `${item.parentSeriesTitle || item.title} · ${item.seasonName}`
  }
  return item.year ? `${item.title} (${item.year})` : item.title
}

function isFiniteNumber(value) {
  return typeof value === 'number' && Number.isFinite(value)
}

function parseStrictNumber(val) {
  if (typeof val === 'number') return Number.isFinite(val) ? val : null
  if (typeof val === 'string') {
    const trimmed = val.trim()
    if (!trimmed) return null
    const parsed = Number(trimmed)
    return Number.isFinite(parsed) ? parsed : null
  }
  return null
}

function isRenderableFactor(factor) {
  return (
    Boolean(factor) &&
    factor.status === 'available' &&
    isFiniteNumber(factor.score_a) &&
    isFiniteNumber(factor.score_b)
  )
}

function formatRawUnit(factorId, raw) {
  if (!isFiniteNumber(raw)) return null
  if (factorId === 'critics_rotten_tomatoes') return `${raw}%`
  if (factorId === 'critics_metascore') return `${raw} / 100`
  return `${raw} / 10`
}

function formatFactorSide(factorId, score, detail) {
  const rawText = formatRawUnit(factorId, detail?.raw)
  const parts = []
  if (isFiniteNumber(detail?.adjusted) && detail.adjusted !== detail.raw) {
    parts.push(`adj. ${detail.adjusted}/10`)
  }
  if (isFiniteNumber(detail?.votes) && detail.votes >= 0) {
    parts.push(`${detail.votes.toLocaleString()} votes`)
  }
  if (
    isFiniteNumber(detail?.rated_episodes) &&
    detail.rated_episodes >= 0 &&
    isFiniteNumber(detail?.aired_episodes) &&
    detail.aired_episodes >= 0
  ) {
    parts.push(`${detail.rated_episodes}/${detail.aired_episodes} rated episodes`)
  }
  return {
    headline: rawText ? `${rawText} (${score.toFixed(2)} pts)` : `${score.toFixed(2)} / 10`,
    subtext: parts.length ? parts.join(' · ') : null
  }
}

function formatWeightBadge(factor, availableWeight) {
  const weight = isFiniteNumber(factor.weight) && factor.weight >= 0 ? factor.weight : 0
  if (availableWeight > 0) {
    const eff = Math.round((weight / availableWeight) * 100)
    return eff === weight ? `${eff}% weight` : `${eff}% effective (base ${weight}%)`
  }
  return `${weight}% weight`
}

function hasDescriptiveValue(key, val) {
  if (val === null || val === undefined) return false
  if (key === 'runtime' || key === 'release_year') {
    const num = parseStrictNumber(val)
    return num !== null && num > 0
  }
  if (key === 'popularity' || key === 'seasons_count' || key === 'episodes_count' || key === 'genres_count') {
    const num = parseStrictNumber(val)
    return num !== null && num >= 0
  }
  if (typeof val === 'string') {
    const trimmed = val.trim()
    return Boolean(trimmed) && trimmed !== '—' && trimmed.toUpperCase() !== 'N/A'
  }
  return true
}

function formatDescriptiveValue(key, val) {
  if (!hasDescriptiveValue(key, val)) return ''
  if (key === 'runtime') return `${parseStrictNumber(val)} min`
  if (key === 'popularity') return parseStrictNumber(val).toFixed(1)
  if (key === 'seasons_count' || key === 'episodes_count' || key === 'genres_count' || key === 'release_year') {
    return String(parseStrictNumber(val))
  }
  return String(val).trim()
}

function buildSourceAttribution(factors) {
  const seen = new Set()
  const rawSources = []
  for (const factor of factors) {
    const src = typeof factor?.source === 'string' ? factor.source.trim() : ''
    if (!src) continue
    const key = src.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    rawSources.push(src)
  }
  if (rawSources.length === 0) return null

  const orderedTokens = []
  const viaGroups = new Map()
  for (const src of rawSources) {
    const match = /^(.+?)\s+via\s+(.+)$/i.exec(src)
    if (match) {
      const sub = match[1].trim()
      const provider = match[2].trim()
      const providerKey = provider.toLowerCase()
      if (!viaGroups.has(providerKey)) {
        viaGroups.set(providerKey, { provider, subs: [] })
        orderedTokens.push({ type: 'via', key: providerKey })
      }
      const group = viaGroups.get(providerKey)
      if (!group.subs.some((s) => s.toLowerCase() === sub.toLowerCase())) {
        group.subs.push(sub)
      }
    } else {
      orderedTokens.push({ type: 'plain', label: src })
    }
  }

  const formatted = []
  for (const token of orderedTokens) {
    if (token.type === 'plain') {
      formatted.push(token.label)
      continue
    }
    const { provider, subs } = viaGroups.get(token.key)
    if (seen.has(provider.toLowerCase())) {
      formatted.push(...subs)
    } else {
      const joined =
        subs.length === 1
          ? subs[0]
          : subs.length === 2
            ? `${subs[0]} and ${subs[1]}`
            : `${subs.slice(0, -1).join(', ')}, and ${subs[subs.length - 1]}`
      formatted.push(`${joined} via ${provider}`)
    }
  }

  if (formatted.length === 0) return null
  return `Sources used: ${formatted.join('; ')}.`
}

/**
 * Full transparent verdict breakdown, descriptive context, personal preference selector,
 * and Replay / New comparison actions rendered below the BattleArena.
 */
export function ComparisonResults({
  result,
  choiceBusy = false,
  choiceError = null,
  onPersonalChoice,
  onReplay,
  onNewComparison
}) {
  if (!result?.comparison) return null

  const { comparison, items = [] } = result
  const [itemA, itemB] = items
  const labelA = formatDisplayLabel(itemA)
  const labelB = formatDisplayLabel(itemB)

  const breakdown = comparison.factor_breakdown || {}
  // Only render factors with status === 'available' and finite numeric scores for BOTH contenders.
  // Excluded and not-scorable factors remain persisted in factor_breakdown for auditability,
  // but are intentionally hidden from the user-facing comparison.
  const allFactors = Array.isArray(breakdown.factors) ? breakdown.factors : []
  const factors = allFactors.filter(isRenderableFactor)
  const coverage = breakdown.coverage || {}
  const thresholds = breakdown.thresholds || {}
  const descriptive = breakdown.descriptive || {}
  const visibleAttribution = buildSourceAttribution(factors)

  const kind = comparison.calculated_result
  const scoreA = parseStrictNumber(comparison.first_score)
  const scoreB = parseStrictNumber(comparison.second_score)

  const availableWeight = Number(coverage.available_weight ?? 0)
  const coveragePct = Math.round(coverage.percent ?? (coverage.ratio != null ? coverage.ratio * 100 : 0))
  const minCoveragePct = Number(thresholds.min_coverage_percent ?? 40)
  const tieMargin = Number(thresholds.tie_points ?? 1.0)

  const descriptiveFields = [
    { key: 'release_year', label: 'Release Year' },
    { key: 'runtime', label: 'Runtime' },
    { key: 'seasons_count', label: 'Seasons' },
    { key: 'episodes_count', label: 'Episodes' },
    { key: 'genres_count', label: 'Genres' },
    { key: 'popularity', label: 'TMDB Popularity' },
    { key: 'awards', label: 'Awards & Nominations' }
  ].filter(
    (row) =>
      hasDescriptiveValue(row.key, descriptive.a?.[row.key]) &&
      hasDescriptiveValue(row.key, descriptive.b?.[row.key])
  )

  const currentChoice = comparison.user_choice ?? null

  return (
    <div className="space-y-6">
      {/* 1. Overall Watchio Score & Verdict Card */}
      <Card variant="elevated" className="p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2">
              <Trophy className="h-4 w-4 text-[#8B5CF6]" aria-hidden="true" />
              <span className="text-xs font-bold uppercase tracking-wider text-[#A1A1AA]">
                Watchio Verdict · Profile {comparison.scoring_profile_version}
              </span>
            </div>

            {kind === 'insufficient_data' ? (
              <>
                <h2 className="text-xl font-bold text-[#F8FAFC]">No Contest — Insufficient Data</h2>
                <p className="text-sm text-[#A1A1AA]">
                  {breakdown.reason ||
                    `Only ${coveragePct}% of scoring weight had reliable data (minimum ${minCoveragePct}% required).`}
                </p>
              </>
            ) : kind === 'tie' ? (
              <>
                <h2 className="text-xl font-bold text-[#F8FAFC]">Stalemate — Too Close to Call</h2>
                <p className="text-sm text-[#A1A1AA]">
                  Score difference is within the {tieMargin.toFixed(1)}-point tie threshold ({scoreA?.toFixed(1)} vs{' '}
                  {scoreB?.toFixed(1)}).
                </p>
              </>
            ) : (
              <>
                <h2 className="text-xl font-bold text-[#F8FAFC]">
                  {kind === 'a_wins' ? labelA : labelB} Takes the Lead
                </h2>
                <p className="text-sm text-[#A1A1AA]">
                  Watchio score {kind === 'a_wins' ? scoreA?.toFixed(1) : scoreB?.toFixed(1)} vs{' '}
                  {kind === 'a_wins' ? scoreB?.toFixed(1) : scoreA?.toFixed(1)} out of 100 across {coveragePct}% active
                  scoring weight.
                </p>
              </>
            )}
          </div>

          {kind !== 'insufficient_data' && scoreA !== null && scoreB !== null && (
            <div className="flex items-center gap-3">
              <div className="rounded-xl border border-white/[0.08] bg-[#0D1020] px-4 py-2 text-center">
                <p className="text-[10px] font-bold uppercase tracking-wider text-[#C4B5FD]">Score A</p>
                <p className="text-lg font-extrabold tabular-nums text-[#F8FAFC]">{scoreA.toFixed(1)}</p>
              </div>
              <div className="rounded-xl border border-white/[0.08] bg-[#0D1020] px-4 py-2 text-center">
                <p className="text-[10px] font-bold uppercase tracking-wider text-[#7DD3FC]">Score B</p>
                <p className="text-lg font-extrabold tabular-nums text-[#F8FAFC]">{scoreB.toFixed(1)}</p>
              </div>
            </div>
          )}
        </div>
      </Card>

      {/* 2. Factor-by-Factor Breakdown */}
      <Card variant="elevated" className="p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
          <div>
            <h3 className="text-base font-bold text-[#F8FAFC]">Factor Breakdown</h3>
            <p className="text-xs text-[#A1A1AA]">
              Coverage: {coveragePct}% active weight ({minCoveragePct}% minimum required). Scores use only reliable data
              available for both titles. Effective weights are adjusted accordingly.
            </p>
          </div>
          <Badge variant="default">Profile {comparison.scoring_profile_version}</Badge>
        </div>

        <div className="space-y-3">
          {factors.length === 0 ? (
            <p className="rounded-xl border border-white/[0.07] bg-[#0D1020]/70 p-4 text-sm text-[#A1A1AA]">
              No scoring factors have reliable data for both titles.
            </p>
          ) : (
            factors.map((factor) => {
              const sideA = formatFactorSide(factor.id, factor.score_a, factor.detail_a)
              const sideB = formatFactorSide(factor.id, factor.score_b, factor.detail_b)
              return (
                <div
                  key={factor.id}
                  className="rounded-xl border border-white/[0.07] bg-[#0D1020]/70 p-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-[#F8FAFC]">{factor.name || factor.label}</span>
                      <Badge variant="default">{formatWeightBadge(factor, availableWeight)}</Badge>
                    </div>
                    {factor.source && (
                      <span className="text-[11px] text-[#A1A1AA]">Source: {factor.source}</span>
                    )}
                  </div>

                  <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                    <div className="rounded-lg border border-white/[0.05] bg-[#121627] px-3 py-2">
                      <p className="font-semibold text-[#C4B5FD] truncate">{labelA}</p>
                      <p className="mt-0.5 text-[#F8FAFC] tabular-nums">{sideA.headline}</p>
                      {sideA.subtext && <p className="text-[11px] text-[#A1A1AA]">{sideA.subtext}</p>}
                    </div>
                    <div className="rounded-lg border border-white/[0.05] bg-[#121627] px-3 py-2">
                      <p className="font-semibold text-[#7DD3FC] truncate">{labelB}</p>
                      <p className="mt-0.5 text-[#F8FAFC] tabular-nums">{sideB.headline}</p>
                      {sideB.subtext && <p className="text-[11px] text-[#A1A1AA]">{sideB.subtext}</p>}
                    </div>
                  </div>
                </div>
              )
            })
          )}
        </div>
      </Card>

      {/* 3. Descriptive Context (Not Scored) */}
      {descriptiveFields.length > 0 && (
        <Card variant="elevated" className="p-5 sm:p-6">
          <div className="mb-4">
            <h3 className="text-base font-bold text-[#F8FAFC]">Descriptive Metadata (Not Scored)</h3>
            <p className="text-xs text-[#A1A1AA]">
              Descriptive details for side-by-side context — these attributes never influence scores.
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-white/[0.08] text-[#A1A1AA]">
                  <th className="py-2 pr-4 font-semibold">Attribute</th>
                  <th className="py-2 px-4 font-semibold text-[#C4B5FD]">{labelA}</th>
                  <th className="py-2 pl-4 font-semibold text-[#7DD3FC]">{labelB}</th>
                </tr>
              </thead>
              <tbody>
                {descriptiveFields.map((row) => (
                  <tr key={row.key} className="border-b border-white/[0.05] last:border-0">
                    <td className="py-2.5 pr-4 text-[#A1A1AA]">{row.label}</td>
                    <td className="py-2.5 px-4 text-[#F8FAFC]">
                      {formatDescriptiveValue(row.key, descriptive.a?.[row.key])}
                    </td>
                    <td className="py-2.5 pl-4 text-[#F8FAFC]">
                      {formatDescriptiveValue(row.key, descriptive.b?.[row.key])}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* 4. Separate Personal Choice */}
      <Card variant="elevated" className="p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <Heart className="h-4 w-4 text-[#EC4899]" aria-hidden="true" />
              <h3 className="text-base font-bold text-[#F8FAFC]">Which one do you personally prefer?</h3>
            </div>
            <p className="mt-1 text-xs text-[#A1A1AA]">
              Optional personal pick — stored separately and never alters Watchio scores.
            </p>
          </div>
          {currentChoice !== null && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={choiceBusy}
              onClick={() => onPersonalChoice(null)}
            >
              Clear preference
            </Button>
          )}
        </div>

        <div className="mt-4 flex flex-wrap gap-2.5" role="group" aria-label="Personal preference choice">
          {[
            { id: 'a', label: labelA },
            { id: 'tie', label: 'Tie' },
            { id: 'b', label: labelB }
          ].map((opt) => {
            const active = currentChoice === opt.id
            return (
              <Button
                key={opt.id}
                type="button"
                variant={active ? 'primary' : 'outline'}
                size="sm"
                aria-pressed={active}
                disabled={choiceBusy}
                onClick={() => onPersonalChoice(opt.id)}
              >
                {active && <Check className="h-3.5 w-3.5" aria-hidden="true" />}
                {opt.label}
              </Button>
            )
          })}
        </div>

        {choiceError && (
          <p role="alert" className="mt-3 text-xs text-red-300">
            {choiceError}
          </p>
        )}
      </Card>

      {/* 5. Methodology, Attribution & Action Buttons */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 rounded-2xl border border-white/[0.08] bg-[#0D1020]/70 p-4">
        <div className="flex items-start gap-2.5 text-xs text-[#A1A1AA]">
          <Info className="h-4 w-4 shrink-0 text-[#8B5CF6] mt-0.5" aria-hidden="true" />
          <div className="space-y-0.5">
            {visibleAttribution && <p>{visibleAttribution}</p>}
            <p>Confidence adjustment blends low-sample scores toward a 6.5/10 prior.</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <Button type="button" variant="outline" size="sm" onClick={onReplay}>
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            Replay battle
          </Button>
          <Button type="button" variant="primary" size="sm" onClick={onNewComparison}>
            New comparison
          </Button>
        </div>
      </div>
    </div>
  )
}
