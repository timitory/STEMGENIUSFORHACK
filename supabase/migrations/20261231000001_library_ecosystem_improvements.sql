-- Migration: STEM Genius Library Ecosystem Improvements, Bug Fixes & New Features
-- Covers:
--   1.1 Publisher / Book Collections tables & RBAC hardening
--   1.2 Profile avatars & storage bucket for prominent tutor presentation
--   2.1-2.4 NABTEB exam type, academic environment separation & bulk submission linking
--   3.1-3.2 Past question comments, likes, dedicated chat rooms & moderation reports
--   4.1-4.3 PDF AI assistant context columns on ai_conversations
--   5.1-5.2 External video recommendations & moderation
--   6.1-6.3 Personal PDF annotations & reading progress / Recent Reads

-- ═══════════════════════════════════════════════════════════════════════════════
-- 1.1 PUBLISHER / BOOK COLLECTIONS & RBAC HARDENING
-- ═══════════════════════════════════════════════════════════════════════════════

CREATE TABLE IF NOT EXISTS public.publisher_collections (
  id               UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id         UUID        NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  title            TEXT        NOT NULL,
  description      TEXT,
  cover_image_url  TEXT,
  cover_image_path TEXT,
  category         TEXT,
  is_published     BOOLEAN     DEFAULT false,
  display_order    INTEGER     DEFAULT 0,
  created_at       TIMESTAMPTZ DEFAULT now(),
  updated_at       TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.publisher_collection_items (
  id             UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  collection_id  UUID        NOT NULL REFERENCES public.publisher_collections(id) ON DELETE CASCADE,
  submission_id  UUID        REFERENCES public.user_submitted_collections(id) ON DELETE CASCADE,
  display_order  INTEGER     DEFAULT 0,
  added_at       TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_publisher_collections_owner_id
  ON public.publisher_collections (owner_id);
CREATE INDEX IF NOT EXISTS idx_publisher_collections_is_published
  ON public.publisher_collections (is_published) WHERE is_published = true;
CREATE INDEX IF NOT EXISTS idx_publisher_collection_items_collection_id
  ON public.publisher_collection_items (collection_id);
CREATE INDEX IF NOT EXISTS idx_publisher_collection_items_submission_id
  ON public.publisher_collection_items (submission_id);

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

ALTER TABLE public.publisher_collections ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.publisher_collection_items ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "publisher_collections_select_published" ON public.publisher_collections;
CREATE POLICY "publisher_collections_select_published"
  ON public.publisher_collections FOR SELECT
  USING (is_published = true);

DROP POLICY IF EXISTS "publisher_collections_select_own" ON public.publisher_collections;
CREATE POLICY "publisher_collections_select_own"
  ON public.publisher_collections FOR SELECT TO authenticated
  USING (auth.uid() = owner_id OR public.has_role(auth.uid(), 'admin'::public.app_role) OR public.has_role(auth.uid(), 'moderator'::public.app_role));

DROP POLICY IF EXISTS "publisher_collections_insert_own" ON public.publisher_collections;
CREATE POLICY "publisher_collections_insert_own"
  ON public.publisher_collections FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = owner_id OR public.has_role(auth.uid(), 'admin'::public.app_role));

DROP POLICY IF EXISTS "publisher_collections_update_own" ON public.publisher_collections;
CREATE POLICY "publisher_collections_update_own"
  ON public.publisher_collections FOR UPDATE TO authenticated
  USING (auth.uid() = owner_id OR public.has_role(auth.uid(), 'admin'::public.app_role) OR public.has_role(auth.uid(), 'moderator'::public.app_role))
  WITH CHECK (auth.uid() = owner_id OR public.has_role(auth.uid(), 'admin'::public.app_role) OR public.has_role(auth.uid(), 'moderator'::public.app_role));

DROP POLICY IF EXISTS "publisher_collections_delete_own" ON public.publisher_collections;
CREATE POLICY "publisher_collections_delete_own"
  ON public.publisher_collections FOR DELETE TO authenticated
  USING (auth.uid() = owner_id OR public.has_role(auth.uid(), 'admin'::public.app_role));

DROP POLICY IF EXISTS "publisher_collection_items_select_published" ON public.publisher_collection_items;
CREATE POLICY "publisher_collection_items_select_published"
  ON public.publisher_collection_items FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM public.publisher_collections pc
      WHERE pc.id = collection_id
        AND (pc.is_published = true OR pc.owner_id = auth.uid() OR public.has_role(auth.uid(), 'admin'::public.app_role))
    )
  );

DROP POLICY IF EXISTS "publisher_collection_items_insert_own" ON public.publisher_collection_items;
CREATE POLICY "publisher_collection_items_insert_own"
  ON public.publisher_collection_items FOR INSERT TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.publisher_collections pc
      WHERE pc.id = collection_id
        AND (pc.owner_id = auth.uid() OR public.has_role(auth.uid(), 'admin'::public.app_role))
    )
  );

DROP POLICY IF EXISTS "publisher_collection_items_update_own" ON public.publisher_collection_items;
CREATE POLICY "publisher_collection_items_update_own"
  ON public.publisher_collection_items FOR UPDATE TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.publisher_collections pc
      WHERE pc.id = collection_id
        AND (pc.owner_id = auth.uid() OR public.has_role(auth.uid(), 'admin'::public.app_role))
    )
  );

DROP POLICY IF EXISTS "publisher_collection_items_delete_own" ON public.publisher_collection_items;
CREATE POLICY "publisher_collection_items_delete_own"
  ON public.publisher_collection_items FOR DELETE TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.publisher_collections pc
      WHERE pc.id = collection_id
        AND (pc.owner_id = auth.uid() OR public.has_role(auth.uid(), 'admin'::public.app_role))
    )
  );

-- Backfill default 'user' role for any auth user missing a user_roles row
INSERT INTO public.user_roles (user_id, role)
SELECT u.id, 'user'::public.app_role
FROM auth.users u
WHERE NOT EXISTS (
  SELECT 1 FROM public.user_roles ur WHERE ur.user_id = u.id
);

-- Ensure past_question_collections associates creator & uses proper RBAC hierarchy
CREATE OR REPLACE FUNCTION public.set_collection_creator_defaults()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.created_by IS NULL THEN
    NEW.created_by := auth.uid();
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_past_question_collections_creator ON public.past_question_collections;
CREATE TRIGGER trg_past_question_collections_creator
  BEFORE INSERT ON public.past_question_collections
  FOR EACH ROW EXECUTE FUNCTION public.set_collection_creator_defaults();

DROP POLICY IF EXISTS "Authenticated can manage collections" ON public.past_question_collections;
DROP POLICY IF EXISTS "Public can view published collections" ON public.past_question_collections;

CREATE POLICY "Public can view published collections"
  ON public.past_question_collections FOR SELECT
  USING (
    is_published = true
    OR created_by = auth.uid()
    OR public.has_role(auth.uid(), 'admin'::public.app_role)
    OR public.has_role(auth.uid(), 'moderator'::public.app_role)
  );

CREATE POLICY "Authorized users can create collections"
  ON public.past_question_collections FOR INSERT TO authenticated
  WITH CHECK (
    auth.uid() IS NOT NULL
    AND (
      created_by IS NULL
      OR created_by = auth.uid()
      OR public.has_role(auth.uid(), 'admin'::public.app_role)
      OR public.has_role(auth.uid(), 'moderator'::public.app_role)
    )
  );

CREATE POLICY "Creators and admins can update collections"
  ON public.past_question_collections FOR UPDATE TO authenticated
  USING (
    created_by = auth.uid()
    OR public.has_role(auth.uid(), 'admin'::public.app_role)
    OR public.has_role(auth.uid(), 'moderator'::public.app_role)
  )
  WITH CHECK (
    created_by = auth.uid()
    OR public.has_role(auth.uid(), 'admin'::public.app_role)
    OR public.has_role(auth.uid(), 'moderator'::public.app_role)
  );

CREATE POLICY "Creators and admins can delete collections"
  ON public.past_question_collections FOR DELETE TO authenticated
  USING (
    created_by = auth.uid()
    OR public.has_role(auth.uid(), 'admin'::public.app_role)
  );

-- ═══════════════════════════════════════════════════════════════════════════════
-- 1.2 PROFILE AVATARS FOR PROMINENT TUTOR PRESENTATION
-- ═══════════════════════════════════════════════════════════════════════════════

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS avatar_url TEXT;

INSERT INTO storage.buckets (id, name, public, file_size_limit)
VALUES ('avatars', 'avatars', true, 5242880)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "Public can view avatars" ON storage.objects;
CREATE POLICY "Public can view avatars"
  ON storage.objects FOR SELECT
  USING (bucket_id = 'avatars');

DROP POLICY IF EXISTS "Users can upload own avatars" ON storage.objects;
CREATE POLICY "Users can upload own avatars"
  ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'avatars' AND (storage.foldername(name))[1] = auth.uid()::text);

DROP POLICY IF EXISTS "Users can update own avatars" ON storage.objects;
CREATE POLICY "Users can update own avatars"
  ON storage.objects FOR UPDATE TO authenticated
  USING (bucket_id = 'avatars' AND (storage.foldername(name))[1] = auth.uid()::text);

DROP POLICY IF EXISTS "Users can delete own avatars" ON storage.objects;
CREATE POLICY "Users can delete own avatars"
  ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'avatars' AND (storage.foldername(name))[1] = auth.uid()::text);

-- ═══════════════════════════════════════════════════════════════════════════════
-- 2.1 - 2.4 NABTEB, ACADEMIC TAXONOMY SEPARATION & BULK SUBMISSION LINKING
-- ═══════════════════════════════════════════════════════════════════════════════

INSERT INTO public.exam_types (code, name, description, icon, has_institutions, has_levels, default_duration_minutes, display_order, is_active)
VALUES (
  'NABTEB',
  'NABTEB (NBC / NTC)',
  'National Business and Technical Examinations Board past examination papers',
  'FileText',
  false,
  false,
  150,
  4,
  true
)
ON CONFLICT (code) DO UPDATE SET
  is_active = true,
  name = EXCLUDED.name,
  description = EXCLUDED.description;

UPDATE public.exam_types SET display_order = 1 WHERE code = 'JAMB';
UPDATE public.exam_types SET display_order = 2 WHERE code = 'WAEC';
UPDATE public.exam_types SET display_order = 3 WHERE code = 'NECO';
UPDATE public.exam_types SET display_order = 4 WHERE code = 'NABTEB';
UPDATE public.exam_types SET display_order = 5 WHERE code = 'POST_UTME';
UPDATE public.exam_types SET display_order = 6 WHERE code = 'UNIVERSITY';

ALTER TABLE public.past_questions
  ADD COLUMN IF NOT EXISTS submission_id UUID REFERENCES public.user_submitted_collections(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS academic_category TEXT DEFAULT 'secondary';

CREATE INDEX IF NOT EXISTS idx_past_questions_submission_id
  ON public.past_questions (submission_id) WHERE submission_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_past_questions_academic_category
  ON public.past_questions (academic_category);

-- Allow authenticated contributors to submit pending (unpublished/unverified) bulk MCQs tied to their user_id
DROP POLICY IF EXISTS "Contributors can submit pending past questions" ON public.past_questions;
CREATE POLICY "Contributors can submit pending past questions"
  ON public.past_questions FOR INSERT TO authenticated
  WITH CHECK (
    created_by = auth.uid()
    AND is_published = false
    AND is_verified = false
  );

DROP POLICY IF EXISTS "Contributors can attach options to own pending questions" ON public.past_question_options;
CREATE POLICY "Contributors can attach options to own pending questions"
  ON public.past_question_options FOR INSERT TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.past_questions pq
      WHERE pq.id = question_id
        AND pq.created_by = auth.uid()
        AND pq.is_published = false
    )
  );

-- ═══════════════════════════════════════════════════════════════════════════════
-- 3.1 & 3.2 PAST QUESTION COMMENTS & DEDICATED CHAT ROOMS
-- ═══════════════════════════════════════════════════════════════════════════════

CREATE TABLE IF NOT EXISTS public.past_question_comments (
  id                UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  question_id       UUID        NOT NULL REFERENCES public.past_questions(id) ON DELETE CASCADE,
  user_id           UUID        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  parent_comment_id UUID        REFERENCES public.past_question_comments(id) ON DELETE CASCADE,
  content           TEXT        NOT NULL CHECK (char_length(trim(content)) > 0),
  upvotes_count     INTEGER     NOT NULL DEFAULT 0,
  is_edited         BOOLEAN     NOT NULL DEFAULT false,
  is_hidden         BOOLEAN     NOT NULL DEFAULT false,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_pq_comments_question ON public.past_question_comments (question_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_pq_comments_user ON public.past_question_comments (user_id);

DROP TRIGGER IF EXISTS trg_pq_comments_updated_at ON public.past_question_comments;
CREATE TRIGGER trg_pq_comments_updated_at
  BEFORE UPDATE ON public.past_question_comments
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.past_question_comment_likes (
  id         UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  comment_id UUID        NOT NULL REFERENCES public.past_question_comments(id) ON DELETE CASCADE,
  user_id    UUID        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (comment_id, user_id)
);

CREATE OR REPLACE FUNCTION public.sync_pq_comment_likes_count()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    UPDATE public.past_question_comments
    SET upvotes_count = (SELECT count(*) FROM public.past_question_comment_likes WHERE comment_id = NEW.comment_id)
    WHERE id = NEW.comment_id;
    RETURN NEW;
  ELSIF TG_OP = 'DELETE' THEN
    UPDATE public.past_question_comments
    SET upvotes_count = (SELECT count(*) FROM public.past_question_comment_likes WHERE comment_id = OLD.comment_id)
    WHERE id = OLD.comment_id;
    RETURN OLD;
  END IF;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_pq_comment_likes ON public.past_question_comment_likes;
CREATE TRIGGER trg_sync_pq_comment_likes
  AFTER INSERT OR DELETE ON public.past_question_comment_likes
  FOR EACH ROW EXECUTE FUNCTION public.sync_pq_comment_likes_count();

CREATE TABLE IF NOT EXISTS public.past_question_chat_messages (
  id          UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  question_id UUID        NOT NULL REFERENCES public.past_questions(id) ON DELETE CASCADE,
  user_id     UUID        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  reply_to_id UUID        REFERENCES public.past_question_chat_messages(id) ON DELETE SET NULL,
  message     TEXT        NOT NULL CHECK (char_length(trim(message)) > 0),
  is_hidden   BOOLEAN     NOT NULL DEFAULT false,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_pq_chat_question ON public.past_question_chat_messages (question_id, created_at ASC);
CREATE INDEX IF NOT EXISTS idx_pq_chat_user ON public.past_question_chat_messages (user_id);

DROP TRIGGER IF EXISTS trg_pq_chat_updated_at ON public.past_question_chat_messages;
CREATE TRIGGER trg_pq_chat_updated_at
  BEFORE UPDATE ON public.past_question_chat_messages
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.past_question_discussion_reports (
  id          UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  target_type TEXT        NOT NULL CHECK (target_type IN ('comment', 'chat_message', 'video_recommendation')),
  target_id   UUID        NOT NULL,
  reporter_id UUID        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  reason      TEXT        NOT NULL,
  details     TEXT,
  status      TEXT        NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'reviewed', 'resolved', 'dismissed')),
  reviewed_by UUID        REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (target_type, target_id, reporter_id)
);

ALTER TABLE public.past_question_comments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.past_question_comment_likes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.past_question_chat_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.past_question_discussion_reports ENABLE ROW LEVEL SECURITY;

-- Comments RLS (only accessible for published questions, or creator/admins)
CREATE POLICY "Users view visible comments on accessible questions"
  ON public.past_question_comments FOR SELECT TO authenticated
  USING (
    (is_hidden = false OR auth.uid() = user_id OR public.has_role(auth.uid(), 'admin'::public.app_role) OR public.has_role(auth.uid(), 'moderator'::public.app_role))
    AND EXISTS (
      SELECT 1 FROM public.past_questions pq
      WHERE pq.id = question_id
        AND (pq.is_published = true OR pq.created_by = auth.uid() OR public.has_role(auth.uid(), 'admin'::public.app_role))
    )
  );

CREATE POLICY "Users insert own comments on accessible questions"
  ON public.past_question_comments FOR INSERT TO authenticated
  WITH CHECK (
    auth.uid() = user_id
    AND EXISTS (
      SELECT 1 FROM public.past_questions pq
      WHERE pq.id = question_id AND pq.is_published = true
    )
  );

CREATE POLICY "Users update own comments or admins moderate"
  ON public.past_question_comments FOR UPDATE TO authenticated
  USING (auth.uid() = user_id OR public.has_role(auth.uid(), 'admin'::public.app_role) OR public.has_role(auth.uid(), 'moderator'::public.app_role));

CREATE POLICY "Users delete own comments or admins moderate"
  ON public.past_question_comments FOR DELETE TO authenticated
  USING (auth.uid() = user_id OR public.has_role(auth.uid(), 'admin'::public.app_role) OR public.has_role(auth.uid(), 'moderator'::public.app_role));

-- Comment likes RLS
CREATE POLICY "Authenticated view comment likes"
  ON public.past_question_comment_likes FOR SELECT TO authenticated
  USING (true);

CREATE POLICY "Users manage own comment likes"
  ON public.past_question_comment_likes FOR ALL TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

-- Chat messages RLS
CREATE POLICY "Users view visible chat messages on accessible questions"
  ON public.past_question_chat_messages FOR SELECT TO authenticated
  USING (
    (is_hidden = false OR auth.uid() = user_id OR public.has_role(auth.uid(), 'admin'::public.app_role) OR public.has_role(auth.uid(), 'moderator'::public.app_role))
    AND EXISTS (
      SELECT 1 FROM public.past_questions pq
      WHERE pq.id = question_id
        AND (pq.is_published = true OR pq.created_by = auth.uid() OR public.has_role(auth.uid(), 'admin'::public.app_role))
    )
  );

CREATE POLICY "Users send own chat messages on accessible questions"
  ON public.past_question_chat_messages FOR INSERT TO authenticated
  WITH CHECK (
    auth.uid() = user_id
    AND EXISTS (
      SELECT 1 FROM public.past_questions pq
      WHERE pq.id = question_id AND pq.is_published = true
    )
  );

CREATE POLICY "Users update own chat messages or admins moderate"
  ON public.past_question_chat_messages FOR UPDATE TO authenticated
  USING (auth.uid() = user_id OR public.has_role(auth.uid(), 'admin'::public.app_role) OR public.has_role(auth.uid(), 'moderator'::public.app_role));

CREATE POLICY "Users delete own chat messages or admins moderate"
  ON public.past_question_chat_messages FOR DELETE TO authenticated
  USING (auth.uid() = user_id OR public.has_role(auth.uid(), 'admin'::public.app_role) OR public.has_role(auth.uid(), 'moderator'::public.app_role));

-- Reports RLS
CREATE POLICY "Users create discussion reports"
  ON public.past_question_discussion_reports FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = reporter_id);

CREATE POLICY "Users view own reports and admins view all"
  ON public.past_question_discussion_reports FOR SELECT TO authenticated
  USING (auth.uid() = reporter_id OR public.has_role(auth.uid(), 'admin'::public.app_role) OR public.has_role(auth.uid(), 'moderator'::public.app_role));

CREATE POLICY "Admins moderate reports"
  ON public.past_question_discussion_reports FOR UPDATE TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::public.app_role) OR public.has_role(auth.uid(), 'moderator'::public.app_role));

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'past_question_chat_messages'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.past_question_chat_messages;
  END IF;
END $$;

-- ═══════════════════════════════════════════════════════════════════════════════
-- 4.1 - 4.3 PDF AI ASSISTANT CONTEXT ON ai_conversations
-- ═══════════════════════════════════════════════════════════════════════════════

ALTER TABLE public.ai_conversations
  ADD COLUMN IF NOT EXISTS context_type TEXT,
  ADD COLUMN IF NOT EXISTS context_resource_id UUID,
  ADD COLUMN IF NOT EXISTS context_doc_type TEXT;

CREATE INDEX IF NOT EXISTS idx_ai_conversations_context
  ON public.ai_conversations (user_id, context_type, context_resource_id)
  WHERE context_type IS NOT NULL;

-- ═══════════════════════════════════════════════════════════════════════════════
-- 5.1 & 5.2 EXTERNAL VIDEO RECOMMENDATIONS (NO FILE UPLOADS)
-- ═══════════════════════════════════════════════════════════════════════════════

CREATE TABLE IF NOT EXISTS public.library_video_recommendations (
  id                         UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  resource_type              TEXT        NOT NULL CHECK (resource_type IN ('collection', 'submission', 'past_question', 'book')),
  resource_id                UUID        NOT NULL,
  added_by                   UUID        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  video_url                  TEXT        NOT NULL CHECK (video_url ~* '^https?://'),
  platform                   TEXT        NOT NULL DEFAULT 'youtube',
  title                      TEXT,
  description                TEXT,
  is_uploader_recommendation BOOLEAN     NOT NULL DEFAULT false,
  status                     TEXT        NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'hidden')),
  moderated_by               UUID        REFERENCES auth.users(id) ON DELETE SET NULL,
  moderated_at               TIMESTAMPTZ,
  created_at                 TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at                 TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_video_recs_resource ON public.library_video_recommendations (resource_type, resource_id, status);
CREATE INDEX IF NOT EXISTS idx_video_recs_added_by ON public.library_video_recommendations (added_by);

DROP TRIGGER IF EXISTS trg_video_recs_updated_at ON public.library_video_recommendations;
CREATE TRIGGER trg_video_recs_updated_at
  BEFORE UPDATE ON public.library_video_recommendations
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.library_video_recommendations ENABLE ROW LEVEL SECURITY;

CREATE POLICY "View approved or own or admin video recommendations"
  ON public.library_video_recommendations FOR SELECT
  USING (
    status = 'approved'
    OR auth.uid() = added_by
    OR public.has_role(auth.uid(), 'admin'::public.app_role)
    OR public.has_role(auth.uid(), 'moderator'::public.app_role)
  );

CREATE POLICY "Authenticated users recommend external video URLs"
  ON public.library_video_recommendations FOR INSERT TO authenticated
  WITH CHECK (
    auth.uid() = added_by
    AND video_url ~* '^https?://'
    AND (
      status = 'pending'
      OR (is_uploader_recommendation = true AND status = 'approved')
      OR public.has_role(auth.uid(), 'admin'::public.app_role)
      OR public.has_role(auth.uid(), 'moderator'::public.app_role)
    )
  );

CREATE POLICY "Owners and admins update video recommendations"
  ON public.library_video_recommendations FOR UPDATE TO authenticated
  USING (
    auth.uid() = added_by
    OR public.has_role(auth.uid(), 'admin'::public.app_role)
    OR public.has_role(auth.uid(), 'moderator'::public.app_role)
  );

CREATE POLICY "Owners and admins delete video recommendations"
  ON public.library_video_recommendations FOR DELETE TO authenticated
  USING (
    auth.uid() = added_by
    OR public.has_role(auth.uid(), 'admin'::public.app_role)
    OR public.has_role(auth.uid(), 'moderator'::public.app_role)
  );

-- ═══════════════════════════════════════════════════════════════════════════════
-- 6.1 PERSONAL PDF HIGHLIGHTING & ANNOTATIONS (STRICTLY USER-PRIVATE)
-- ═══════════════════════════════════════════════════════════════════════════════

CREATE TABLE IF NOT EXISTS public.pdf_annotations (
  id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         UUID        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  document_key    TEXT        NOT NULL,
  resource_type   TEXT        NOT NULL DEFAULT 'collection',
  resource_id     UUID,
  page_number     INTEGER     NOT NULL CHECK (page_number >= 1),
  annotation_type TEXT        NOT NULL CHECK (annotation_type IN ('highlight', 'underline', 'pen', 'note', 'marker')),
  color           TEXT        NOT NULL DEFAULT '#fde047',
  geometry        JSONB       NOT NULL DEFAULT '{}'::jsonb,
  selected_text   TEXT,
  note_text       TEXT,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_pdf_annotations_user_doc
  ON public.pdf_annotations (user_id, document_key, page_number);

DROP TRIGGER IF EXISTS trg_pdf_annotations_updated_at ON public.pdf_annotations;
CREATE TRIGGER trg_pdf_annotations_updated_at
  BEFORE UPDATE ON public.pdf_annotations
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.pdf_annotations ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users manage own private pdf annotations"
  ON public.pdf_annotations FOR ALL TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

-- ═══════════════════════════════════════════════════════════════════════════════
-- 6.2 & 6.3 READING PROGRESS TRACKING & RECENT READS (STRICTLY USER-PRIVATE)
-- ═══════════════════════════════════════════════════════════════════════════════

CREATE TABLE IF NOT EXISTS public.reading_progress (
  id                  UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id             UUID        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  document_key        TEXT        NOT NULL,
  resource_type       TEXT        NOT NULL CHECK (resource_type IN ('collection', 'book', 'submission', 'past_question_session')),
  resource_id         UUID        NOT NULL,
  title               TEXT        NOT NULL,
  subtitle            TEXT,
  subject             TEXT,
  cover_image_url     TEXT,
  doc_type            TEXT        DEFAULT 'question',
  last_page           INTEGER     NOT NULL DEFAULT 1 CHECK (last_page >= 1),
  total_pages         INTEGER     NOT NULL DEFAULT 1 CHECK (total_pages >= 1),
  scroll_ratio        NUMERIC     NOT NULL DEFAULT 0,
  progress_percentage NUMERIC     GENERATED ALWAYS AS (
    CASE WHEN total_pages > 0
      THEN ROUND(LEAST(100, (last_page::numeric / total_pages::numeric) * 100), 1)
      ELSE 0
    END
  ) STORED,
  last_opened_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, document_key)
);

CREATE INDEX IF NOT EXISTS idx_reading_progress_user_recent
  ON public.reading_progress (user_id, last_opened_at DESC);

DROP TRIGGER IF EXISTS trg_reading_progress_updated_at ON public.reading_progress;
CREATE TRIGGER trg_reading_progress_updated_at
  BEFORE UPDATE ON public.reading_progress
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.reading_progress ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users manage own reading progress"
  ON public.reading_progress FOR ALL TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);
