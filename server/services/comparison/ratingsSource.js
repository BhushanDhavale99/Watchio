const toNum = (v) => {
  if (v === undefined || v === null) return null
  const s = String(v).replace(/,/g, '').trim()
  if (s === '' || s.toUpperCase() === 'N/A') return null
  const n = Number(s)
  return Number.isFinite(n) ? n : null
}

/** Parses an OMDb title response into the neutral shape used by the scoring engine. Never throws. */
export function parseOmdbRatings(json) {
  if (!json || typeof json !== 'object' || json.Response === 'False') {
    return { imdb: null, metascore: null, rtCritics: null, awardsText: null }
  }
  const imdbRating = toNum(json.imdbRating)
  const imdbVotes = toNum(json.imdbVotes)
  const rtEntry = Array.isArray(json.Ratings) ? json.Ratings.find((r) => r?.Source === 'Rotten Tomatoes') : null
  const rt = rtEntry ? toNum(String(rtEntry.Value).replace('%', '')) : null
  const metascore = toNum(json.Metascore)
  const awards = typeof json.Awards === 'string' && json.Awards.toUpperCase() !== 'N/A' ? json.Awards.slice(0, 200) : null
  return {
    imdb: imdbRating !== null && imdbRating >= 0 && imdbRating <= 10 ? { rating: imdbRating, votes: imdbVotes ?? 0 } : null,
    metascore: metascore !== null && metascore >= 0 && metascore <= 100 ? metascore : null,
    rtCritics: rt !== null && rt >= 0 && rt <= 100 ? rt : null,
    awardsText: awards
  }
}

/** Aggregates TMDB season-endpoint episodes. Aggregate only: individual episodes are never stored or tracked. */
export function summarizeEpisodes(episodes, { minVotes = 3, today = new Date().toISOString().slice(0, 10) } = {}) {
  const list = Array.isArray(episodes) ? episodes : []
  const aired = list.filter((e) => typeof e?.air_date === 'string' && e.air_date <= today)
  const rated = aired.filter((e) => typeof e.vote_average === 'number' && typeof e.vote_count === 'number' && e.vote_count >= minVotes && e.vote_average > 0)
  const mean = rated.length ? rated.reduce((s, e) => s + e.vote_average, 0) / rated.length : null
  return { airedCount: aired.length, ratedCount: rated.length, mean }
}
