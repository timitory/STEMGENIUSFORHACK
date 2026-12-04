-- Add PostgREST-visible FK from tutor_reviews.student_id to public.profiles(id)
-- (The original tutor_reviews_student_id_fkey references auth.users(id), which PostgREST does not embed.)
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'tutor_reviews_student_profile_fkey'
      AND conrelid = 'public.tutor_reviews'::regclass
  ) THEN
    ALTER TABLE public.tutor_reviews
      ADD CONSTRAINT tutor_reviews_student_profile_fkey
      FOREIGN KEY (student_id)
      REFERENCES public.profiles(id)
      ON DELETE CASCADE;
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';
