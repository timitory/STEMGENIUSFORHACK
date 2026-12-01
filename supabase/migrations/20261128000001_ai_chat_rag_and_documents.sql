-- Migration: ai_chat_rag_and_documents
-- Enables pgvector, creates ai_documents and ai_document_chunks tables,
-- sets up hybrid vector + keyword retrieval RPC, and creates the private
-- ai-chat-documents storage bucket with user-scoped RLS policies.

-- 1. Enable pgvector extension
CREATE EXTENSION IF NOT EXISTS vector;

-- 2. Extend ai_conversations with optional session settings
ALTER TABLE public.ai_conversations
  ADD COLUMN IF NOT EXISTS settings JSONB DEFAULT '{}'::jsonb;

-- 3. Create ai_documents table
CREATE TABLE IF NOT EXISTS public.ai_documents (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id           UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  conversation_id   UUID REFERENCES public.ai_conversations(id) ON DELETE CASCADE,
  file_name         TEXT NOT NULL,
  mime_type         TEXT NOT NULL,
  file_size         BIGINT NOT NULL DEFAULT 0,
  storage_path      TEXT,
  file_hash         TEXT,
  processing_status TEXT NOT NULL DEFAULT 'uploading'
                    CHECK (processing_status IN ('uploading', 'extracting', 'chunking', 'ready', 'failed')),
  error_message     TEXT,
  page_count        INTEGER DEFAULT 0,
  total_chunks      INTEGER DEFAULT 0,
  is_scanned        BOOLEAN DEFAULT false,
  extraction_method TEXT,
  extracted_summary TEXT,
  metadata          JSONB DEFAULT '{}'::jsonb,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_ai_documents_user_conv
  ON public.ai_documents (user_id, conversation_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_ai_documents_hash_user
  ON public.ai_documents (user_id, file_hash)
  WHERE file_hash IS NOT NULL AND processing_status = 'ready';

ALTER TABLE public.ai_documents ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can view own ai_documents" ON public.ai_documents;
CREATE POLICY "Users can view own ai_documents"
  ON public.ai_documents FOR SELECT
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can insert own ai_documents" ON public.ai_documents;
CREATE POLICY "Users can insert own ai_documents"
  ON public.ai_documents FOR INSERT
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can update own ai_documents" ON public.ai_documents;
CREATE POLICY "Users can update own ai_documents"
  ON public.ai_documents FOR UPDATE
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can delete own ai_documents" ON public.ai_documents;
CREATE POLICY "Users can delete own ai_documents"
  ON public.ai_documents FOR DELETE
  USING (auth.uid() = user_id);

-- 4. Create ai_document_chunks table
CREATE TABLE IF NOT EXISTS public.ai_document_chunks (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  document_id     UUID NOT NULL REFERENCES public.ai_documents(id) ON DELETE CASCADE,
  user_id         UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  conversation_id UUID REFERENCES public.ai_conversations(id) ON DELETE CASCADE,
  chunk_index     INTEGER NOT NULL DEFAULT 0,
  page_number     INTEGER,
  section_heading TEXT,
  content         TEXT NOT NULL,
  token_estimate  INTEGER NOT NULL DEFAULT 0,
  embedding       vector(768),
  metadata        JSONB DEFAULT '{}'::jsonb,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_ai_document_chunks_doc
  ON public.ai_document_chunks (document_id, chunk_index);

CREATE INDEX IF NOT EXISTS idx_ai_document_chunks_conv
  ON public.ai_document_chunks (user_id, conversation_id);

CREATE INDEX IF NOT EXISTS idx_ai_document_chunks_fts
  ON public.ai_document_chunks USING GIN (to_tsvector('english', content));

CREATE INDEX IF NOT EXISTS idx_ai_document_chunks_embedding_hnsw
  ON public.ai_document_chunks USING hnsw (embedding vector_cosine_ops);

ALTER TABLE public.ai_document_chunks ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can view own ai_document_chunks" ON public.ai_document_chunks;
CREATE POLICY "Users can view own ai_document_chunks"
  ON public.ai_document_chunks FOR SELECT
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can insert own ai_document_chunks" ON public.ai_document_chunks;
CREATE POLICY "Users can insert own ai_document_chunks"
  ON public.ai_document_chunks FOR INSERT
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can delete own ai_document_chunks" ON public.ai_document_chunks;
CREATE POLICY "Users can delete own ai_document_chunks"
  ON public.ai_document_chunks FOR DELETE
  USING (auth.uid() = user_id);

-- 5. Hybrid Vector + Full-Text Search RPC
CREATE OR REPLACE FUNCTION public.match_ai_document_chunks(
  query_embedding       vector(768),
  query_text            TEXT,
  match_conversation_id UUID,
  match_user_id         UUID,
  target_document_ids   UUID[] DEFAULT NULL,
  match_count           INTEGER DEFAULT 12
)
RETURNS TABLE (
  id              UUID,
  document_id     UUID,
  file_name       TEXT,
  mime_type       TEXT,
  page_number     INTEGER,
  section_heading TEXT,
  chunk_index     INTEGER,
  content         TEXT,
  similarity      FLOAT,
  keyword_rank    FLOAT,
  combined_score  FLOAT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  tsq tsquery;
BEGIN
  IF query_text IS NOT NULL AND length(trim(query_text)) > 0 THEN
    tsq := websearch_to_tsquery('english', query_text);
  ELSE
    tsq := NULL;
  END IF;

  RETURN QUERY
  SELECT
    c.id,
    c.document_id,
    d.file_name,
    d.mime_type,
    c.page_number,
    c.section_heading,
    c.chunk_index,
    c.content,
    CASE
      WHEN query_embedding IS NOT NULL AND c.embedding IS NOT NULL
        THEN 1.0 - (c.embedding <=> query_embedding)::float
      ELSE 0.0
    END AS similarity,
    CASE
      WHEN tsq IS NOT NULL
        THEN ts_rank_cd(to_tsvector('english', c.content), tsq)::float
      ELSE 0.0
    END AS keyword_rank,
    (
      CASE
        WHEN query_embedding IS NOT NULL AND c.embedding IS NOT NULL
          THEN (1.0 - (c.embedding <=> query_embedding)::float) * 0.72
        ELSE 0.0
      END
      +
      CASE
        WHEN tsq IS NOT NULL
          THEN LEAST(ts_rank_cd(to_tsvector('english', c.content), tsq)::float, 1.0) * 0.28
        ELSE 0.0
      END
    ) AS combined_score
  FROM public.ai_document_chunks c
  JOIN public.ai_documents d ON d.id = c.document_id
  WHERE c.user_id = match_user_id
    AND c.conversation_id = match_conversation_id
    AND d.processing_status = 'ready'
    AND (target_document_ids IS NULL OR c.document_id = ANY(target_document_ids))
  ORDER BY combined_score DESC, c.page_number ASC NULLS LAST, c.chunk_index ASC
  LIMIT match_count;
END;
$$;

-- 6. Storage bucket for AI chat documents (private, 50MB limit)
INSERT INTO storage.buckets (id, name, public, file_size_limit)
VALUES ('ai-chat-documents', 'ai-chat-documents', false, 52428800)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "Users can upload own ai chat docs" ON storage.objects;
CREATE POLICY "Users can upload own ai chat docs"
  ON storage.objects FOR INSERT
  WITH CHECK (
    bucket_id = 'ai-chat-documents'
    AND auth.uid()::text = (storage.foldername(name))[1]
  );

DROP POLICY IF EXISTS "Users can view own ai chat docs" ON storage.objects;
CREATE POLICY "Users can view own ai chat docs"
  ON storage.objects FOR SELECT
  USING (
    bucket_id = 'ai-chat-documents'
    AND auth.uid()::text = (storage.foldername(name))[1]
  );

DROP POLICY IF EXISTS "Users can delete own ai chat docs" ON storage.objects;
CREATE POLICY "Users can delete own ai chat docs"
  ON storage.objects FOR DELETE
  USING (
    bucket_id = 'ai-chat-documents'
    AND auth.uid()::text = (storage.foldername(name))[1]
  );
