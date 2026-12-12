import { isTmdbConfigured } from '../config/env.js'
import { createTmdbClient } from '../services/tmdb/apiClient.js'
import { extractAnimeSignals, isAnime } from '../services/tmdb/animeFilter.js'
import { catalogService } from '../services/tmdb/catalog.service.js'
import { genreService } from '../services/tmdb/genreService.js'
import { resolveGenreIds } from '../services/tmdb/genreUnify.js'
import { NEWEST_MIN_VOTES, RATING_SORT_MIN_VOTES } from '../services/tmdb/discoverQuery.js'

const results = []
function record(name, pass, details) {
  results.push({ name, pass: Boolean(pass), details })
}

async function main() {
  if (!isTmdbConfigured()) {
    console.log('[tmdb:check] SKIPPED: TMDB_API_READ_ACCESS_TOKEN is not configured in .env')
    process.exitCode = 1
    return
  }

  const client = createTmdbClient({ timeoutMs: 8000, maxRetries: 1 })
  const today = new Date().toISOString().slice(0, 10)

  try {
    // 1. Genre OR vs AND (movie: 878 = Sci-Fi, 53 = Thriller)
    const [gOr, gAnd, gSci, gThr] = await Promise.all([
      client.get('/discover/movie', { include_adult: false, language: 'en-US', with_genres: '878|53' }),
      client.get('/discover/movie', { include_adult: false, language: 'en-US', with_genres: '878,53' }),
      client.get('/discover/movie', { include_adult: false, language: 'en-US', with_genres: '878' }),
      client.get('/discover/movie', { include_adult: false, language: 'en-US', with_genres: '53' })
    ])
    const counts = {
      orCount: gOr?.total_results ?? 0,
      andCount: gAnd?.total_results ?? 0,
      sciCount: gSci?.total_results ?? 0,
      thrCount: gThr?.total_results ?? 0
    }
    record(
      'Genre OR vs AND (878|53 vs 878,53)',
      counts.orCount >= Math.max(counts.sciCount, counts.thrCount) &&
        counts.andCount <= Math.min(counts.sciCount, counts.thrCount),
      JSON.stringify(counts)
    )

    // 2. Unified genres
    const idx = await genreService.getUnifiedIndex()
    const keys = ['sci-fi', 'fantasy', 'action', 'war', 'thriller']
    const movieResolved = Object.fromEntries(keys.map((k) => [k, resolveGenreIds(idx, [k], 'movie')]))
    const tvResolved = Object.fromEntries(keys.map((k) => [k, resolveGenreIds(idx, [k], 'tv')]))
    record(
      'Unified genre resolution (movie vs tv)',
      movieResolved['sci-fi']?.length > 0 &&
        tvResolved['sci-fi']?.length > 0 &&
        movieResolved.thriller?.length > 0 &&
        tvResolved.thriller?.length === 0,
      `movie=${JSON.stringify(movieResolved)} tv=${JSON.stringify(tvResolved)}`
    )

    // 3. type=all with genres=sci-fi,thriller
    const combined = await catalogService.discoverContent({
      type: 'all',
      page: 1,
      sort: 'popularity',
      genres: ['sci-fi', 'thriller']
    })
    const combinedUids = combined.data.map((d) => `${d.content_type}:${d.tmdb_id}`)
    const combinedDeduped = new Set(combinedUids).size === combinedUids.length
    const combinedSorted = combined.data.every(
      (d, i, arr) => i === 0 || (arr[i - 1].popularity ?? 0) >= (d.popularity ?? 0)
    )
    record(
      'Discover type=all sci-fi,thriller',
      combined.data.length > 0 && combinedDeduped && combinedSorted,
      `items=${combined.data.length}, deduped=${combinedDeduped}, sorted=${combinedSorted}`
    )

    // 4. Newest (movie & tv) + verify quality threshold
    const [newestMovies, newestTv] = await Promise.all([
      catalogService.discoverContent({ type: 'movie', page: 1, sort: 'newest' }),
      catalogService.discoverContent({ type: 'tv', page: 1, sort: 'newest' })
    ])
    const checkNewest = (res) => {
      const items = res.data
      const noFuture = items.every((i) => !i.release_date || i.release_date <= today)
      const nonIncreasing = items.every((i, idx, a) => {
        if (idx === 0) return true
        const prev = a[idx - 1].release_date || ''
        const curr = i.release_date || ''
        return prev >= curr
      })
      const withPoster = items.filter((i) => Boolean(i.poster_path)).length
      const posterRatio = items.length > 0 ? withPoster / items.length : 0
      return { ok: noFuture && nonIncreasing && items.length >= 12 && posterRatio >= 0.8, count: items.length, posterRatio: Number(posterRatio.toFixed(2)), noFuture, nonIncreasing }
    }
    const nmStats = checkNewest(newestMovies)
    const ntStats = checkNewest(newestTv)
    record(
      `Newest sort (NEWEST_MIN_VOTES=${NEWEST_MIN_VOTES})`,
      nmStats.ok && ntStats.ok,
      `movie=${JSON.stringify(nmStats)} tv=${JSON.stringify(ntStats)}`
    )

    // 5. Highest-rated (vote_count >= 200 & rating desc; allow tiny live TMDB search-index skew <= 0.1)
    const ratedMovies = await catalogService.discoverContent({ type: 'movie', page: 1, sort: 'rating' })
    const minVotes = Math.min(...ratedMovies.data.map((i) => i.vote_count ?? 0))
    const firstRating = ratedMovies.data[0]?.tmdb_rating ?? 0
    const lastRating = ratedMovies.data[ratedMovies.data.length - 1]?.tmdb_rating ?? 0
    const ratedOk =
      ratedMovies.data.length > 0 &&
      ratedMovies.data.every((i) => (i.vote_count ?? 0) >= RATING_SORT_MIN_VOTES) &&
      firstRating >= lastRating &&
      ratedMovies.data.every((i, idx, a) => idx === 0 || (a[idx - 1].tmdb_rating ?? -1) + 0.1 >= (i.tmdb_rating ?? -1))
    record(
      'Highest-rated movies (vote_count >= 200)',
      ratedOk,
      `items=${ratedMovies.data.length}, minVotes=${minVotes}, range=${firstRating}..${lastRating}`
    )

    // 6. Anime exclusion & ordinary animation kept
    const allItems = [...combined.data, ...newestMovies.data, ...newestTv.data, ...ratedMovies.data]
    const anyAnime = allItems.some((i) => isAnime(extractAnimeSignals(i, i.content_type)))
    const animationMovies = await catalogService.discoverContent({
      type: 'movie',
      page: 1,
      sort: 'popularity',
      genres: ['animation']
    })
    record(
      'Anime excluded & ordinary animation preserved',
      !anyAnime && animationMovies.data.length > 0,
      `anyAnime=${anyAnime}, animationCount=${animationMovies.data.length}`
    )
  } catch (err) {
    record('Live TMDB connectivity', false, `${err?.code || err?.name || 'Error'}: ${err?.message}`)
  }

  console.table(results)
  if (results.some((r) => !r.pass)) {
    process.exitCode = 1
  }
}

main()
