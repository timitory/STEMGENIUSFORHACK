-- Fix tutor_wallets INSERT RLS for bank account upsert,
-- add tutor_reviews.student_id -> public.profiles(id) FK for PostgREST embedding,
-- and add is_instant flags for instant classes and tutoring sessions.

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'tutor_wallets'
      AND policyname = 'Tutors and admins can create wallet'
  ) THEN
    CREATE POLICY "Tutors and admins can create wallet"
    ON public.tutor_wallets
    FOR INSERT
    TO authenticated
    WITH CHECK (
      EXISTS (
        SELECT 1 FROM public.tutor_profiles tp
        WHERE tp.id = tutor_wallets.tutor_id AND tp.user_id = auth.uid()
      )
      OR EXISTS (
        SELECT 1 FROM public.user_roles ur
        WHERE ur.user_id = auth.uid() AND ur.role = ANY (ARRAY['admin'::public.app_role, 'moderator'::public.app_role])
      )
    );
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'tutor_reviews_student_id_fkey'
      AND conrelid = 'public.tutor_reviews'::regclass
  ) THEN
    ALTER TABLE public.tutor_reviews
      ADD CONSTRAINT tutor_reviews_student_id_fkey
      FOREIGN KEY (student_id)
      REFERENCES public.profiles(id)
      ON DELETE CASCADE;
  END IF;
END $$;

ALTER TABLE public.virtual_classes
  ADD COLUMN IF NOT EXISTS is_instant BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE public.tutor_bookings
  ADD COLUMN IF NOT EXISTS is_instant BOOLEAN NOT NULL DEFAULT false;

NOTIFY pgrst, 'reload schema';
