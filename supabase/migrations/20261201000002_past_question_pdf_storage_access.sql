-- Allow all users (students & visitors) to read/sign PDFs in `past-question-pdfs`
-- that belong to published library collections or approved submissions.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'storage'
      AND tablename = 'objects'
      AND policyname = 'Anyone can read published past question PDFs'
  ) THEN
    CREATE POLICY "Anyone can read published past question PDFs"
    ON storage.objects
    FOR SELECT
    TO anon, authenticated
    USING (
      bucket_id = 'past-question-pdfs'
      AND (
        EXISTS (
          SELECT 1
          FROM public.past_question_collections c
          WHERE c.is_published = true
            AND (
              c.document_url = name
              OR c.answers_document_url = name
              OR c.marking_scheme_document_url = name
            )
        )
        OR EXISTS (
          SELECT 1
          FROM public.user_submitted_collections s
          WHERE s.status IN ('approved', 'published')
            AND (
              s.document_url = name
              OR s.answers_document_url = name
              OR s.marking_scheme_document_url = name
            )
        )
      )
    );
  END IF;
END $$;
