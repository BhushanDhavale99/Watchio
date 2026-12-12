-- =============================================================================
-- Migration: 202612030001_initial_schema.sql
-- Phase 2: Watchio PostgreSQL Core Schema, Constraints, Foreign Keys & Indexes
-- Supported content types: 'movie' and 'tv' exclusively (no anime type).
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- -----------------------------------------------------------------------------
-- A. profiles (1:1 with auth.users)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  username text NOT NULL,
  avatar_url text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_profiles_username UNIQUE (username),
  CONSTRAINT chk_profiles_username_nonempty CHECK (char_length(trim(username)) >= 2)
);

CREATE INDEX IF NOT EXISTS idx_profiles_username_lower
  ON public.profiles (lower(username));

-- -----------------------------------------------------------------------------
-- B. content (Shared cached TMDB Movie & TV Series metadata)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.content (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tmdb_id integer NOT NULL CHECK (tmdb_id > 0),
  content_type text NOT NULL CHECK (content_type IN ('movie', 'tv')),
  title text NOT NULL CHECK (char_length(trim(title)) > 0),
  overview text NOT NULL DEFAULT '',
  release_date date,
  poster_path text,
  backdrop_path text,
  original_language text,
  tmdb_rating numeric(4, 2) CHECK (tmdb_rating IS NULL OR (tmdb_rating >= 0 AND tmdb_rating <= 10)),
  vote_count integer NOT NULL DEFAULT 0 CHECK (vote_count >= 0),
  popularity numeric(10, 3) NOT NULL DEFAULT 0 CHECK (popularity >= 0),
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  metadata_updated_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_content_type_tmdb_id UNIQUE (content_type, tmdb_id)
);

CREATE INDEX IF NOT EXISTS idx_content_tmdb_id ON public.content (tmdb_id);
CREATE INDEX IF NOT EXISTS idx_content_type ON public.content (content_type);
CREATE INDEX IF NOT EXISTS idx_content_title_lower ON public.content (lower(title));
CREATE INDEX IF NOT EXISTS idx_content_title_trgm ON public.content USING gin (title gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_content_release_date ON public.content (release_date DESC NULLS LAST);
CREATE INDEX IF NOT EXISTS idx_content_type_popularity ON public.content (content_type, popularity DESC);
CREATE INDEX IF NOT EXISTS idx_content_type_rating ON public.content (content_type, tmdb_rating DESC NULLS LAST);
CREATE INDEX IF NOT EXISTS idx_content_metadata_gin ON public.content USING gin (metadata);

-- -----------------------------------------------------------------------------
-- C. genres (Normalized per TMDB content_type namespace)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.genres (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tmdb_genre_id integer NOT NULL CHECK (tmdb_genre_id > 0),
  content_type text NOT NULL CHECK (content_type IN ('movie', 'tv')),
  name text NOT NULL CHECK (char_length(trim(name)) > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_genres_type_tmdb_id UNIQUE (content_type, tmdb_genre_id)
);

CREATE INDEX IF NOT EXISTS idx_genres_content_type_name ON public.genres (content_type, lower(name));

-- -----------------------------------------------------------------------------
-- D. content_genres (Many-to-Many bridge)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.content_genres (
  content_id uuid NOT NULL REFERENCES public.content(id) ON DELETE CASCADE,
  genre_id uuid NOT NULL REFERENCES public.genres(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT pk_content_genres PRIMARY KEY (content_id, genre_id)
);

CREATE INDEX IF NOT EXISTS idx_content_genres_genre_id ON public.content_genres (genre_id);

-- -----------------------------------------------------------------------------
-- E. keywords & content_keywords (Recommendation keyword metadata)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.keywords (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tmdb_keyword_id integer NOT NULL CHECK (tmdb_keyword_id > 0),
  name text NOT NULL CHECK (char_length(trim(name)) > 0),
  source text NOT NULL DEFAULT 'tmdb',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_keywords_source_tmdb_id UNIQUE (source, tmdb_keyword_id)
);

CREATE INDEX IF NOT EXISTS idx_keywords_name_lower ON public.keywords (lower(name));

CREATE TABLE IF NOT EXISTS public.content_keywords (
  content_id uuid NOT NULL REFERENCES public.content(id) ON DELETE CASCADE,
  keyword_id uuid NOT NULL REFERENCES public.keywords(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT pk_content_keywords PRIMARY KEY (content_id, keyword_id)
);

CREATE INDEX IF NOT EXISTS idx_content_keywords_keyword_id ON public.content_keywords (keyword_id);

-- -----------------------------------------------------------------------------
-- F. seasons (TV Series season metadata only; no episode-wise tracking)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.seasons (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  content_id uuid NOT NULL REFERENCES public.content(id) ON DELETE CASCADE,
  season_number integer NOT NULL CHECK (season_number >= 0),
  name text NOT NULL CHECK (char_length(trim(name)) > 0),
  overview text NOT NULL DEFAULT '',
  poster_path text,
  air_date date,
  episode_count integer NOT NULL DEFAULT 0 CHECK (episode_count >= 0),
  tmdb_rating numeric(4, 2) CHECK (tmdb_rating IS NULL OR (tmdb_rating >= 0 AND tmdb_rating <= 10)),
  metadata_updated_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_seasons_content_number UNIQUE (content_id, season_number),
  CONSTRAINT uq_seasons_id_content UNIQUE (id, content_id)
);

CREATE INDEX IF NOT EXISTS idx_seasons_content_id ON public.seasons (content_id, season_number);

-- -----------------------------------------------------------------------------
-- G. user_watchlist (Strictly 'completed' or 'plan_to_watch' — no ratings/notes)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.user_watchlist (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  content_id uuid NOT NULL REFERENCES public.content(id) ON DELETE CASCADE,
  status text NOT NULL CHECK (status IN ('completed', 'plan_to_watch')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_user_watchlist_user_content UNIQUE (user_id, content_id)
);

CREATE INDEX IF NOT EXISTS idx_user_watchlist_user_id ON public.user_watchlist (user_id);
CREATE INDEX IF NOT EXISTS idx_user_watchlist_content_id ON public.user_watchlist (content_id);
CREATE INDEX IF NOT EXISTS idx_user_watchlist_user_status ON public.user_watchlist (user_id, status);

-- -----------------------------------------------------------------------------
-- H. comparisons (Movie vs Movie, TV vs TV, same-series Season vs Season)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.comparisons (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  comparison_type text NOT NULL CHECK (
    comparison_type IN ('movie_vs_movie', 'tv_vs_tv', 'season_vs_season')
  ),
  content_type text NOT NULL CHECK (content_type IN ('movie', 'tv')),
  first_content_id uuid NOT NULL REFERENCES public.content(id) ON DELETE CASCADE,
  second_content_id uuid NOT NULL REFERENCES public.content(id) ON DELETE CASCADE,
  first_season_id uuid REFERENCES public.seasons(id) ON DELETE CASCADE,
  second_season_id uuid REFERENCES public.seasons(id) ON DELETE CASCADE,
  first_score numeric(6, 2) NOT NULL DEFAULT 0,
  second_score numeric(6, 2) NOT NULL DEFAULT 0,
  factor_breakdown jsonb NOT NULL DEFAULT '{}'::jsonb,
  scoring_weights jsonb NOT NULL DEFAULT '{}'::jsonb,
  user_choice text CHECK (user_choice IS NULL OR user_choice IN ('a', 'b', 'tie')),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_comparisons_mode_shape CHECK (
    (
      comparison_type = 'movie_vs_movie'
      AND content_type = 'movie'
      AND first_content_id <> second_content_id
      AND first_season_id IS NULL
      AND second_season_id IS NULL
    )
    OR (
      comparison_type = 'tv_vs_tv'
      AND content_type = 'tv'
      AND first_content_id <> second_content_id
      AND first_season_id IS NULL
      AND second_season_id IS NULL
    )
    OR (
      comparison_type = 'season_vs_season'
      AND content_type = 'tv'
      AND first_content_id = second_content_id
      AND first_season_id IS NOT NULL
      AND second_season_id IS NOT NULL
      AND first_season_id <> second_season_id
    )
  )
);

CREATE INDEX IF NOT EXISTS idx_comparisons_user_id ON public.comparisons (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_comparisons_content_pair ON public.comparisons (first_content_id, second_content_id);

-- -----------------------------------------------------------------------------
-- I. user_top_picks (Max 3 combined Movie + TV Picks per user, ranked 1..3)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.user_top_picks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  content_id uuid NOT NULL REFERENCES public.content(id) ON DELETE CASCADE,
  rank smallint NOT NULL CHECK (rank BETWEEN 1 AND 3),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_user_top_picks_user_content UNIQUE (user_id, content_id),
  CONSTRAINT uq_user_top_picks_user_rank UNIQUE (user_id, rank)
);

CREATE INDEX IF NOT EXISTS idx_user_top_picks_user_rank ON public.user_top_picks (user_id, rank);
