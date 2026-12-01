-- Migration: library_cover_images
-- Adds optional cover-image columns to user_submitted_collections so that
-- each library submission can have a visual cover (book cover style).
-- Idempotent: uses ADD COLUMN IF NOT EXISTS.

-- ───────────────────────────────────────────────────────────────────────────────
-- 1. Extend `user_submitted_collections` with cover-image columns
-- ───────────────────────────────────────────────────────────────────────────────

ALTER TABLE public.user_submitted_collections
  ADD COLUMN IF NOT EXISTS cover_image_url  TEXT,
  ADD COLUMN IF NOT EXISTS cover_image_path TEXT;

ALTER TABLE public.past_question_collections
  ADD COLUMN IF NOT EXISTS cover_image_url  TEXT,
  ADD COLUMN IF NOT EXISTS cover_image_path TEXT;

-- Ensure the `book-covers` storage bucket exists and is public for cover display
INSERT INTO storage.buckets (id, name, public)
VALUES ('book-covers', 'book-covers', true)
ON CONFLICT (id) DO NOTHING;

-- Ensure storage policies exist on `book-covers` (user-scoped folder: <user_id>/...)
DROP POLICY IF EXISTS "Public can view book covers" ON storage.objects;
CREATE POLICY "Public can view book covers"
  ON storage.objects FOR SELECT
  USING (bucket_id = 'book-covers');

DROP POLICY IF EXISTS "Users can upload own book covers" ON storage.objects;
CREATE POLICY "Users can upload own book covers"
  ON storage.objects FOR INSERT
  WITH CHECK (bucket_id = 'book-covers' AND auth.uid()::text = (storage.foldername(name))[1]);

DROP POLICY IF EXISTS "Users can update own book covers" ON storage.objects;
CREATE POLICY "Users can update own book covers"
  ON storage.objects FOR UPDATE
  USING (bucket_id = 'book-covers' AND auth.uid()::text = (storage.foldername(name))[1]);

DROP POLICY IF EXISTS "Users can delete own book covers" ON storage.objects;
CREATE POLICY "Users can delete own book covers"
  ON storage.objects FOR DELETE
  USING (bucket_id = 'book-covers' AND auth.uid()::text = (storage.foldername(name))[1]);

-- ───────────────────────────────────────────────────────────────────────────────
-- Comments
-- ───────────────────────────────────────────────────────────────────────────────

COMMENT ON COLUMN public.user_submitted_collections.cover_image_url
  IS 'Public URL of the uploaded book/collection cover image (served from storage).';

COMMENT ON COLUMN public.user_submitted_collections.cover_image_path
  IS 'Storage object path for the cover image – used to delete the file when the submission is removed.';
