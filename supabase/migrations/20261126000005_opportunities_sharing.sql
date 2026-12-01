-- Migration: opportunities_sharing
-- 1. Adds share_slug and is_shareable to the opportunities table so each
--    opportunity can have a stable, URL-friendly shareable link.
-- 2. Adds user_id FK to opportunity_applications if not already present.
-- 3. Creates an index on opportunities.share_slug.
-- 4. Updates RLS on opportunities so unauthenticated visitors can browse
--    approved, active, public opportunities without signing in.
-- All changes are additive and idempotent.

-- ───────────────────────────────────────────────────────────────────────────────
-- 1. Extend `opportunities`
-- ───────────────────────────────────────────────────────────────────────────────

ALTER TABLE public.opportunities
  ADD COLUMN IF NOT EXISTS share_slug    TEXT UNIQUE,
  ADD COLUMN IF NOT EXISTS is_shareable  BOOLEAN DEFAULT true;

COMMENT ON COLUMN public.opportunities.share_slug
  IS 'URL-friendly slug used to share a direct link to this opportunity (e.g. /opportunities/slug). Unique across the table.';

COMMENT ON COLUMN public.opportunities.is_shareable
  IS 'When false, the opportunity cannot be shared via a direct link (hides the share button).';

CREATE INDEX IF NOT EXISTS idx_opportunities_share_slug
  ON public.opportunities (share_slug)
  WHERE share_slug IS NOT NULL;

-- ───────────────────────────────────────────────────────────────────────────────
-- 2. Extend `opportunity_applications` with user_id if not present
-- ───────────────────────────────────────────────────────────────────────────────

ALTER TABLE public.opportunity_applications
  ADD COLUMN IF NOT EXISTS user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_opportunity_applications_user_id
  ON public.opportunity_applications (user_id)
  WHERE user_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_opp_applications_unique_opp_user
  ON public.opportunity_applications (opportunity_id, user_id)
  WHERE user_id IS NOT NULL;

COMMENT ON COLUMN public.opportunity_applications.user_id
  IS 'The authenticated user who submitted this application, if any.';

-- ───────────────────────────────────────────────────────────────────────────────
-- 3. RLS on opportunities – allow public (unauthenticated) read of approved,
--    active opportunities
-- ───────────────────────────────────────────────────────────────────────────────

-- Enable RLS if not already enabled (safe to call repeatedly)
ALTER TABLE public.opportunities ENABLE ROW LEVEL SECURITY;

-- Drop any existing public-select policy so we can re-create it cleanly
DROP POLICY IF EXISTS "opportunities_select_public" ON public.opportunities;
DROP POLICY IF EXISTS "opportunities_public_read"   ON public.opportunities;

-- New policy: anyone (anon or authenticated) can read approved + active opportunities
CREATE POLICY "opportunities_public_read"
  ON public.opportunities
  FOR SELECT
  USING (
    is_approved = true
    AND is_active = true
  );

-- Creators can still read their own opportunities regardless of approval status
DROP POLICY IF EXISTS "opportunities_select_own" ON public.opportunities;
CREATE POLICY "opportunities_select_own"
  ON public.opportunities
  FOR SELECT
  USING (auth.uid() = creator_id);

-- Creators can insert their own opportunities
DROP POLICY IF EXISTS "opportunities_insert_own" ON public.opportunities;
CREATE POLICY "opportunities_insert_own"
  ON public.opportunities
  FOR INSERT
  WITH CHECK (auth.uid() = creator_id);

-- Creators can update their own opportunities
DROP POLICY IF EXISTS "opportunities_update_own" ON public.opportunities;
CREATE POLICY "opportunities_update_own"
  ON public.opportunities
  FOR UPDATE
  USING (auth.uid() = creator_id)
  WITH CHECK (auth.uid() = creator_id);

-- Creators can delete their own opportunities
DROP POLICY IF EXISTS "opportunities_delete_own" ON public.opportunities;
CREATE POLICY "opportunities_delete_own"
  ON public.opportunities
  FOR DELETE
  USING (auth.uid() = creator_id);

-- ───────────────────────────────────────────────────────────────────────────────
-- 4. RLS on opportunity_applications – authenticated users see their own
-- ───────────────────────────────────────────────────────────────────────────────

ALTER TABLE public.opportunity_applications ENABLE ROW LEVEL SECURITY;

-- Users can read their own applications
DROP POLICY IF EXISTS "opp_applications_select_own" ON public.opportunity_applications;
CREATE POLICY "opp_applications_select_own"
  ON public.opportunity_applications
  FOR SELECT
  USING (auth.uid() = user_id);

-- Opportunity creators can read all applications for their opportunity
DROP POLICY IF EXISTS "opp_applications_select_creator" ON public.opportunity_applications;
CREATE POLICY "opp_applications_select_creator"
  ON public.opportunity_applications
  FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM public.opportunities o
      WHERE o.id = opportunity_id
        AND o.creator_id = auth.uid()
    )
  );

-- Authenticated users can submit an application
DROP POLICY IF EXISTS "opp_applications_insert" ON public.opportunity_applications;
CREATE POLICY "opp_applications_insert"
  ON public.opportunity_applications
  FOR INSERT
  WITH CHECK (auth.uid() IS NOT NULL);

-- Users can update their own (pending) applications
DROP POLICY IF EXISTS "opp_applications_update_own" ON public.opportunity_applications;
CREATE POLICY "opp_applications_update_own"
  ON public.opportunity_applications
  FOR UPDATE
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);
