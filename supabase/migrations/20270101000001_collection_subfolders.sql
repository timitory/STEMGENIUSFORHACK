-- Enable hierarchical Folder -> Subfolder collections in publisher_collections
ALTER TABLE public.publisher_collections
  ADD COLUMN IF NOT EXISTS parent_collection_id uuid REFERENCES public.publisher_collections(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS institution_id uuid REFERENCES public.institutions(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS programme_id uuid REFERENCES public.academic_programmes(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS institution_tag text,
  ADD COLUMN IF NOT EXISTS academic_level text,
  ADD COLUMN IF NOT EXISTS instruction_note text;

CREATE INDEX IF NOT EXISTS idx_publisher_collections_parent
  ON public.publisher_collections(parent_collection_id);

CREATE INDEX IF NOT EXISTS idx_publisher_collections_institution
  ON public.publisher_collections(institution_id);

-- Allow Past Question Library to hold standalone textbooks/slides + instruction notes
ALTER TABLE public.past_question_collections
  ADD COLUMN IF NOT EXISTS instruction_note text,
  ADD COLUMN IF NOT EXISTS resource_kind text DEFAULT 'past_question';

UPDATE storage.buckets
SET file_size_limit = 52428800,
    allowed_mime_types = ARRAY[
      'application/pdf',
      'application/vnd.openxmlformats-officedocument.presentationml.presentation',
      'application/vnd.ms-powerpoint',
      'application/octet-stream'
    ]
WHERE id = 'past-question-pdfs';

NOTIFY pgrst, 'reload schema';
