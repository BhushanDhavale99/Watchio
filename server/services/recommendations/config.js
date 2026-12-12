/**
 * Watchio recommendation model "rec_v1": every number that shapes a recommendation lives here.
 * Changing any value changes results, so bump REC_MODEL_VERSION (it is part of the cache fingerprint).
 */
export const REC_MODEL_VERSION = 'rec_v1'

export const REC_CONFIG = Object.freeze({
  // ---- Signal weights (product rules from the Watchlist / Comparison / Top 3 phases) ----
  seedWeights: Object.freeze({
    completed: 1, // Completed = positive signal
    topPick: 5, // Top 3 pick = weight 5 (Phase 8 contract, TOP_PICK_SIGNAL_WEIGHT)
    comparisonInterest: 0.5, // being compared = interest in BOTH titles
    comparisonPreferred: 3 // ONLY an explicit personal choice (a|b); tie / null add nothing
  }),
  seedCap: 8, // one title can never dominate the profile
  recencyHalfLifeDays: 365,
  recencyFloor: 0.5, // old tastes fade but never vanish (weight multiplier 0.5 .. 1.0)
  comparedOnlyPenalty: 0.85, // a title the user only compared (not saved) may be recommended, slightly demoted

  limits: Object.freeze({
    watchlistRows: 5000,
    comparisonRows: 200,
    maxProfileSeeds: 150, // strongest seeds shape the profile; bounds CPU for huge histories
    seedsForGraph: 6, // TMDB /recommendations calls
    discoverQueries: 4,
    prefilter: 24, // candidates enriched with full metadata
    enrichConcurrency: 8,
    enrichBudgetMs: 6000,
    starterPicks: 6,
    maxRounds: 5,
    maxGraphRank: 20
  }),

  // ---- Feature blocks (relative influence on taste similarity; dims are IDF-weighted per request) ----
  blocks: Object.freeze({
    genre: 0.3,
    keyword: 0.3,
    people: 0.2,
    format: 0.1,
    language: 0.05,
    era: 0.05
  }),
  maxKeywords: 30,
  castWeight: 0.5,
  writerWeight: 0.5,
  castCount: 5,

  // ---- Final score = relative similarity + relative co-watch graph + rating quality ----
  score: Object.freeze({ similarity: 0.55, graph: 0.3, quality: 0.15 }),
  graphRankDecay: 0.1, // weight 1 / (1 + 0.1 * rank) for TMDB "viewers also liked" lists
  bayes: Object.freeze({ priorMean: 6.5, priorVotes: 300 }),

  // ---- Eligibility gates (relaxed step by step only when the pool is too small) ----
  gates: Object.freeze([
    Object.freeze({ minVotes: 150, minAdjRating: 6.0, requirePoster: true }),
    Object.freeze({ minVotes: 50, minAdjRating: 5.5, requirePoster: true }),
    Object.freeze({ minVotes: 20, minAdjRating: 5.0, requirePoster: false })
  ]),

  // ---- Diversity + wildcard ----
  mmrLambda: 0.7,
  minSlotOverlap: 0.12, // Perfect (rounds 2+) and Strong picks must have real taste overlap; otherwise the slot stays empty
  minSeedCosine: 0.15, // a seed is only cited as a reason when it is genuinely related
  wildcard: Object.freeze({
    minDeepOverlap: 0.08, // must share real themes / people with the user's taste
    maxGenreFamiliarity: 0.6, // but sit outside the user's core genres
    minAdjRating: 7.0,
    relaxedMinDeepOverlap: 0.03,
    relaxedMaxGenreFamiliarity: 0.8
  }),

  // ---- Modes / confidence ----
  lightSeedWeight: 3, // total seed weight below this = "light" signal banner
  confidence: Object.freeze({ highOverlap: 0.45, mediumOverlap: 0.25, highSeedWeight: 6 }),
  cache: Object.freeze({ resultTtlMs: 15 * 60 * 1000, seedRecsTtlMs: 6 * 60 * 60 * 1000, maxResults: 500 })
})
