// TMDB keyword 210024 ("anime") confirmed via live GET /keyword/210024; Animation genre 16 + ja + JP heuristic.
export const ANIME_KEYWORD_IDS = Object.freeze([210024])
export const ANIMATION_GENRE_ID = 16

/**
 * Determines whether a TMDB title represents anime so Watchio keeps discovery
 * and details strictly focused on Movies and TV Series without dropping normal animation.
 *
 * @param {object} [params]
 * @param {number[]} [params.genreIds]
 * @param {string|null|undefined} [params.originalLanguage]
 * @param {string[]|null|undefined} [params.originCountry]
 * @param {number[]} [params.keywordIds]
 * @returns {boolean}
 */
export function isAnime({
  genreIds = [],
  originalLanguage,
  originCountry,
  keywordIds = []
} = {}) {
  if (
    Array.isArray(keywordIds) &&
    keywordIds.some((id) => ANIME_KEYWORD_IDS.includes(Number(id)))
  ) {
    return true
  }

  const animated =
    Array.isArray(genreIds) && genreIds.some((id) => Number(id) === ANIMATION_GENRE_ID)
  const japanese = originalLanguage === 'ja'
  const fromJapan =
    !Array.isArray(originCountry) ||
    originCountry.length === 0 ||
    originCountry.includes('JP')

  return animated && japanese && fromJapan
}

/**
 * Extracts normalized anime detection inputs from a raw TMDB movie or TV payload.
 *
 * @param {object} raw
 * @param {'movie'|'tv'} contentType
 */
export function extractAnimeSignals(raw, contentType) {
  const genreIds = Array.isArray(raw?.genres)
    ? raw.genres.map((g) => Number(g?.id)).filter(Number.isInteger)
    : Array.isArray(raw?.genre_ids)
      ? raw.genre_ids.map((id) => Number(id)).filter(Number.isInteger)
      : []

  const keywordList =
    contentType === 'tv' ? raw?.keywords?.results : raw?.keywords?.keywords
  const keywordIds = Array.isArray(keywordList)
    ? keywordList.map((k) => Number(k?.id)).filter(Number.isInteger)
    : []

  let originCountry
  if (Array.isArray(raw?.origin_country) && raw.origin_country.length > 0) {
    originCountry = raw.origin_country
      .map((c) => (typeof c === 'string' ? c.trim().toUpperCase() : ''))
      .filter(Boolean)
  } else if (
    Array.isArray(raw?.production_countries) &&
    raw.production_countries.length > 0
  ) {
    originCountry = raw.production_countries
      .map((c) => (typeof c?.iso_3166_1 === 'string' ? c.iso_3166_1.trim().toUpperCase() : ''))
      .filter(Boolean)
  }

  return {
    genreIds,
    originalLanguage:
      typeof raw?.original_language === 'string'
        ? raw.original_language.trim().toLowerCase()
        : undefined,
    originCountry,
    keywordIds
  }
}
