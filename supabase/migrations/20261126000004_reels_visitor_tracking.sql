-- Migration: reels_visitor_tracking
-- Creates the anonymous_reel_views table to track which reels an anonymous
-- (unauthenticated) session has watched, keyed by a client-generated session_token.
-- This powers the "watch N reels free, then sign up" gate on the frontend.
--
-- RLS notes:
--   • INSERT is allowed for anyone (anon role) – the session_token comes from
--     the client; validation is done application-side.
--   • SELECT is open to anyone – the app filters by session_token client-side.
--   • No UPDATE or DELETE policies – records are append-only from the app.

-- ───────────────────────────────────────────────────────────────────────────────
-- 1. Create the table
-- ───────────────────────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.anonymous_reel_views (
  id             UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  session_token  TEXT        NOT NULL,
  reel_id        UUID        NOT NULL,
  watched_at     TIMESTAMPTZ DEFAULT now(),
  UNIQUE (session_token, reel_id)
);

COMMENT ON TABLE public.anonymous_reel_views
  IS 'Tracks which reels an anonymous visitor has watched, keyed by a browser-generated session token. Used to enforce the free-view limit before sign-up.';

COMMENT ON COLUMN public.anonymous_reel_views.session_token
  IS 'A UUID generated and stored in localStorage by the client for the anonymous session.';

COMMENT ON COLUMN public.anonymous_reel_views.reel_id
  IS 'The reel that was watched. Not a FK so that deleted reels do not break history.';

-- ───────────────────────────────────────────────────────────────────────────────
-- 2. Indexes
-- ───────────────────────────────────────────────────────────────────────────────

CREATE INDEX IF NOT EXISTS idx_anon_reel_views_token
  ON public.anonymous_reel_views (session_token);

CREATE INDEX IF NOT EXISTS idx_anon_reel_views_reel_id
  ON public.anonymous_reel_views (reel_id);

-- ───────────────────────────────────────────────────────────────────────────────
-- 3. Row Level Security
-- ───────────────────────────────────────────────────────────────────────────────

ALTER TABLE public.anonymous_reel_views ENABLE ROW LEVEL SECURITY;

-- Allow anyone (anon or authenticated) to insert a view record.
DROP POLICY IF EXISTS "anon_reel_views_insert" ON public.anonymous_reel_views;
CREATE POLICY "anon_reel_views_insert"
  ON public.anonymous_reel_views
  FOR INSERT
  WITH CHECK (true);

-- Allow anyone to read view records (app filters by session_token in the query).
DROP POLICY IF EXISTS "anon_reel_views_select" ON public.anonymous_reel_views;
CREATE POLICY "anon_reel_views_select"
  ON public.anonymous_reel_views
  FOR SELECT
  USING (true);

-- ───────────────────────────────────────────────────────────────────────────────
-- 4. Server-side RPC helpers for reliable anonymous view tracking
-- ───────────────────────────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.record_anonymous_reel_view(
  p_session_token TEXT,
  p_reel_id UUID
)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_count INTEGER;
BEGIN
  IF p_session_token IS NULL OR length(trim(p_session_token)) < 8 THEN
    RETURN 0;
  END IF;

  -- Only record if the reel is actually public
  IF NOT EXISTS (SELECT 1 FROM public.reels WHERE id = p_reel_id AND is_public = true) THEN
    SELECT COUNT(DISTINCT reel_id)::INTEGER INTO v_count
    FROM public.anonymous_reel_views
    WHERE session_token = p_session_token;
    RETURN COALESCE(v_count, 0);
  END IF;

  INSERT INTO public.anonymous_reel_views (session_token, reel_id)
  VALUES (p_session_token, p_reel_id)
  ON CONFLICT (session_token, reel_id) DO NOTHING;

  SELECT COUNT(DISTINCT reel_id)::INTEGER INTO v_count
  FROM public.anonymous_reel_views
  WHERE session_token = p_session_token;

  RETURN COALESCE(v_count, 0);
END;
$$;

CREATE OR REPLACE FUNCTION public.get_anonymous_reel_view_count(
  p_session_token TEXT
)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_count INTEGER;
BEGIN
  IF p_session_token IS NULL OR length(trim(p_session_token)) < 8 THEN
    RETURN 0;
  END IF;

  SELECT COUNT(DISTINCT reel_id)::INTEGER INTO v_count
  FROM public.anonymous_reel_views
  WHERE session_token = p_session_token;

  RETURN COALESCE(v_count, 0);
END;
$$;

GRANT EXECUTE ON FUNCTION public.record_anonymous_reel_view(TEXT, UUID) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_anonymous_reel_view_count(TEXT) TO anon, authenticated;

-- Ensure public reels are readable by anonymous visitors as well as authenticated users
DROP POLICY IF EXISTS "Public reels are viewable by everyone" ON public.reels;
CREATE POLICY "Public reels are viewable by everyone"
  ON public.reels
  FOR SELECT
  USING (is_public = true OR auth.uid() = user_id);
