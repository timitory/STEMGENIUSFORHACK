-- Migration: publisher_collections
-- Creates two new tables that allow a publisher/admin to group library
-- submissions into named collections (like shelves or volumes).
--
-- Design notes:
--   • Deleting a publisher_collection cascades only to publisher_collection_items
--     (the junction), NOT to user_submitted_collections – submissions are safe.
--   • Deleting a user_submitted_collections row cascades to its junction rows
--     (ON DELETE CASCADE on the FK from publisher_collection_items.submission_id).
--   • RLS: owners can fully CRUD their own collections; everyone can read published ones.

-- ───────────────────────────────────────────────────────────────────────────────
-- 1. publisher_collections
-- ───────────────────────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.publisher_collections (
  id             UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id       UUID        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  title          TEXT        NOT NULL,
  description    TEXT,
  cover_image_url  TEXT,
  cover_image_path TEXT,
  category       TEXT,
  is_published   BOOLEAN     DEFAULT false,
  display_order  INTEGER     DEFAULT 0,
  created_at     TIMESTAMPTZ DEFAULT now(),
  updated_at     TIMESTAMPTZ DEFAULT now()
);

COMMENT ON TABLE public.publisher_collections
  IS 'Named collections (shelves) that group library submissions created by a publisher.';

COMMENT ON COLUMN public.publisher_collections.is_published
  IS 'When true, the collection is visible to all users; otherwise only the owner can see it.';

-- ───────────────────────────────────────────────────────────────────────────────
-- 2. publisher_collection_items  (junction table)
-- ───────────────────────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.publisher_collection_items (
  id             UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  collection_id  UUID        NOT NULL REFERENCES public.publisher_collections(id) ON DELETE CASCADE,
  submission_id  UUID        REFERENCES public.user_submitted_collections(id) ON DELETE CASCADE,
  display_order  INTEGER     DEFAULT 0,
  added_at       TIMESTAMPTZ DEFAULT now()
);

COMMENT ON TABLE public.publisher_collection_items
  IS 'Junction table linking publisher_collections to user_submitted_collections entries.';

-- ───────────────────────────────────────────────────────────────────────────────
-- 3. Indexes
-- ───────────────────────────────────────────────────────────────────────────────

CREATE INDEX IF NOT EXISTS idx_publisher_collections_owner_id
  ON public.publisher_collections (owner_id);

CREATE INDEX IF NOT EXISTS idx_publisher_collections_is_published
  ON public.publisher_collections (is_published)
  WHERE is_published = true;

CREATE INDEX IF NOT EXISTS idx_publisher_collection_items_collection_id
  ON public.publisher_collection_items (collection_id);

CREATE INDEX IF NOT EXISTS idx_publisher_collection_items_submission_id
  ON public.publisher_collection_items (submission_id);

-- ───────────────────────────────────────────────────────────────────────────────
-- 4. Auto-update updated_at trigger for publisher_collections
-- ───────────────────────────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_publisher_collections_updated_at ON public.publisher_collections;
CREATE TRIGGER trg_publisher_collections_updated_at
  BEFORE UPDATE ON public.publisher_collections
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ───────────────────────────────────────────────────────────────────────────────
-- 5. Row Level Security – publisher_collections
-- ───────────────────────────────────────────────────────────────────────────────

ALTER TABLE public.publisher_collections ENABLE ROW LEVEL SECURITY;

-- Public can read published collections
DROP POLICY IF EXISTS "publisher_collections_select_published" ON public.publisher_collections;
CREATE POLICY "publisher_collections_select_published"
  ON public.publisher_collections
  FOR SELECT
  USING (is_published = true);

-- Owner can read ALL their own collections (including unpublished)
DROP POLICY IF EXISTS "publisher_collections_select_own" ON public.publisher_collections;
CREATE POLICY "publisher_collections_select_own"
  ON public.publisher_collections
  FOR SELECT
  USING (auth.uid() = owner_id);

-- Owner can insert their own collections
DROP POLICY IF EXISTS "publisher_collections_insert_own" ON public.publisher_collections;
CREATE POLICY "publisher_collections_insert_own"
  ON public.publisher_collections
  FOR INSERT
  WITH CHECK (auth.uid() = owner_id);

-- Owner can update their own collections
DROP POLICY IF EXISTS "publisher_collections_update_own" ON public.publisher_collections;
CREATE POLICY "publisher_collections_update_own"
  ON public.publisher_collections
  FOR UPDATE
  USING (auth.uid() = owner_id)
  WITH CHECK (auth.uid() = owner_id);

-- Owner can delete their own collections (submissions are NOT deleted – only junction rows)
DROP POLICY IF EXISTS "publisher_collections_delete_own" ON public.publisher_collections;
CREATE POLICY "publisher_collections_delete_own"
  ON public.publisher_collections
  FOR DELETE
  USING (auth.uid() = owner_id);

-- ───────────────────────────────────────────────────────────────────────────────
-- 6. Row Level Security – publisher_collection_items
-- ───────────────────────────────────────────────────────────────────────────────

ALTER TABLE public.publisher_collection_items ENABLE ROW LEVEL SECURITY;

-- Anyone can read items belonging to published collections
DROP POLICY IF EXISTS "publisher_collection_items_select_published" ON public.publisher_collection_items;
CREATE POLICY "publisher_collection_items_select_published"
  ON public.publisher_collection_items
  FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM public.publisher_collections pc
      WHERE pc.id = collection_id
        AND (pc.is_published = true OR pc.owner_id = auth.uid())
    )
  );

-- Only the collection owner can insert items
DROP POLICY IF EXISTS "publisher_collection_items_insert_own" ON public.publisher_collection_items;
CREATE POLICY "publisher_collection_items_insert_own"
  ON public.publisher_collection_items
  FOR INSERT
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.publisher_collections pc
      WHERE pc.id = collection_id
        AND pc.owner_id = auth.uid()
    )
  );

-- Only the collection owner can update items
DROP POLICY IF EXISTS "publisher_collection_items_update_own" ON public.publisher_collection_items;
CREATE POLICY "publisher_collection_items_update_own"
  ON public.publisher_collection_items
  FOR UPDATE
  USING (
    EXISTS (
      SELECT 1 FROM public.publisher_collections pc
      WHERE pc.id = collection_id
        AND pc.owner_id = auth.uid()
    )
  );

-- Only the collection owner can delete items
DROP POLICY IF EXISTS "publisher_collection_items_delete_own" ON public.publisher_collection_items;
CREATE POLICY "publisher_collection_items_delete_own"
  ON public.publisher_collection_items
  FOR DELETE
  USING (
    EXISTS (
      SELECT 1 FROM public.publisher_collections pc
      WHERE pc.id = collection_id
        AND pc.owner_id = auth.uid()
    )
  );
