-- Align live schema with PDF annotations, AI conversations, video recommendations, reading progress, and shared collections

-- 1. Ensure ai_conversations supports subject metadata
ALTER TABLE public.ai_conversations
  ADD COLUMN IF NOT EXISTS subject text;

-- 2. Ensure pdf_annotations includes doc_type alongside document_key/geometry
ALTER TABLE public.pdf_annotations
  ADD COLUMN IF NOT EXISTS doc_type text DEFAULT 'question';

CREATE INDEX IF NOT EXISTS idx_pdf_annotations_user_doc_type
  ON public.pdf_annotations(user_id, resource_type, resource_id, doc_type);

-- 3. Ensure reading_progress stores document_url cleanly and indexes recent reads
ALTER TABLE public.reading_progress
  ADD COLUMN IF NOT EXISTS document_url text;

-- 4. Allow video recommendations submitted by readers with valid external URLs to be published & moderated cleanly
ALTER TABLE public.library_video_recommendations
  ADD COLUMN IF NOT EXISTS is_hidden boolean NOT NULL DEFAULT false;

DROP POLICY IF EXISTS "View approved or own or admin video recommendations" ON public.library_video_recommendations;
CREATE POLICY "View approved or own or admin video recommendations"
ON public.library_video_recommendations
FOR SELECT
USING (
  (is_hidden = false AND status = 'approved')
  OR auth.uid() = added_by
  OR public.has_role(auth.uid(), 'admin'::public.app_role)
  OR public.has_role(auth.uid(), 'moderator'::public.app_role)
);

DROP POLICY IF EXISTS "Authenticated users recommend external video URLs" ON public.library_video_recommendations;
CREATE POLICY "Authenticated users recommend external video URLs"
ON public.library_video_recommendations
FOR INSERT
WITH CHECK (
  auth.uid() = added_by
  AND video_url ~* '^https?://'
  AND status IN ('pending', 'approved')
);

-- 5. Allow publisher_collection_items to link approved books/textbooks & past question collections from across the library
ALTER TABLE public.publisher_collection_items
  ADD COLUMN IF NOT EXISTS book_id uuid REFERENCES public.books(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS past_question_collection_id uuid REFERENCES public.past_question_collections(id) ON DELETE CASCADE;

CREATE INDEX IF NOT EXISTS idx_pci_book_id ON public.publisher_collection_items(book_id) WHERE book_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_pci_pq_coll_id ON public.publisher_collection_items(past_question_collection_id) WHERE past_question_collection_id IS NOT NULL;

-- Reload PostgREST schema cache so newly added columns are immediately visible
NOTIFY pgrst, 'reload schema';
