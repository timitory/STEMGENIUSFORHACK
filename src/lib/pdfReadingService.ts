import type { PDFDocumentProxy } from "pdfjs-dist";
import { supabase } from "@/integrations/supabase/client";

export const MAX_FULL_AI_PDF_BYTES = 50 * 1024 * 1024; // 50 MB limit for full indexing

export type PdfResourceType = "collection" | "book" | "submission" | "external";
export type AnnotationTool = "select" | "highlight" | "underline" | "pen" | "note" | "marker" | "eraser";
export type AnnotationType = "highlight" | "underline" | "pen" | "note" | "marker";

export interface NormalizedRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface AnnotationPayload {
  rects?: NormalizedRect[];
  selectedText?: string;
  path?: Array<{ x: number; y: number }>;
  strokeWidth?: number;
  x?: number;
  y?: number;
  noteText?: string;
  markerLabel?: string;
}

export interface PdfAnnotationRecord {
  id: string;
  user_id: string;
  resource_type: PdfResourceType;
  resource_id: string;
  doc_type: string;
  page_number: number;
  annotation_type: AnnotationType;
  color: string;
  payload: AnnotationPayload;
  created_at: string;
  updated_at: string;
}

export interface ReadingProgressRecord {
  id: string;
  user_id: string;
  resource_type: PdfResourceType;
  resource_id: string;
  doc_type: string;
  resource_title: string;
  resource_subtitle: string | null;
  subject: string | null;
  cover_image_url: string | null;
  document_url: string | null;
  last_page: number;
  total_pages: number;
  scroll_offset_ratio: number;
  progress_percentage: number;
  last_opened_at: string;
}

export interface VideoRecommendationRecord {
  id: string;
  resource_type: string;
  resource_id: string;
  contributor_id: string | null;
  contributor_name?: string | null;
  contributor_avatar_url?: string | null;
  video_url: string;
  platform: string;
  title: string | null;
  description: string | null;
  is_approved: boolean;
  is_hidden: boolean;
  created_at: string;
}

const db = supabase as any;

// ─── Personal PDF Annotations (Strictly User-Private) ────────────────────────

export async function fetchPdfAnnotations(params: {
  userId: string;
  resourceType: PdfResourceType;
  resourceId: string;
  docType: string;
}): Promise<PdfAnnotationRecord[]> {
  const documentKey = `${params.resourceType}:${params.resourceId}:${params.docType}`;
  const { data, error } = await db
    .from("pdf_annotations")
    .select("*")
    .eq("user_id", params.userId)
    .eq("document_key", documentKey)
    .order("created_at", { ascending: true });

  if (error) {
    console.error("Error loading PDF annotations:", error);
    return [];
  }
  return ((data || []) as any[]).map((row) => ({
    id: row.id,
    user_id: row.user_id,
    resource_type: row.resource_type,
    resource_id: row.resource_id,
    doc_type: row.doc_type || params.docType,
    page_number: row.page_number,
    annotation_type: row.annotation_type,
    color: row.color,
    payload: {
      ...(row.geometry && typeof row.geometry === "object" ? row.geometry : {}),
      selectedText: row.selected_text || undefined,
      noteText: row.note_text || undefined,
    },
    created_at: row.created_at,
    updated_at: row.updated_at,
  }));
}

export async function createPdfAnnotation(params: {
  userId: string;
  resourceType: PdfResourceType;
  resourceId: string;
  docType: string;
  pageNumber: number;
  annotationType: AnnotationType;
  color: string;
  payload: AnnotationPayload;
}): Promise<PdfAnnotationRecord> {
  const documentKey = `${params.resourceType}:${params.resourceId}:${params.docType}`;
  const { selectedText, noteText, ...geometryFields } = params.payload || {};

  const { data, error } = await db
    .from("pdf_annotations")
    .insert({
      user_id: params.userId,
      document_key: documentKey,
      resource_type: params.resourceType,
      resource_id: params.resourceId,
      doc_type: params.docType,
      page_number: params.pageNumber,
      annotation_type: params.annotationType,
      color: params.color,
      geometry: geometryFields,
      selected_text: selectedText || null,
      note_text: noteText || null,
    })
    .select("*")
    .single();

  if (error) throw new Error(error.message || "Failed to save annotation");
  return {
    id: data.id,
    user_id: data.user_id,
    resource_type: data.resource_type,
    resource_id: data.resource_id,
    doc_type: data.doc_type || params.docType,
    page_number: data.page_number,
    annotation_type: data.annotation_type,
    color: data.color,
    payload: params.payload,
    created_at: data.created_at,
    updated_at: data.updated_at,
  };
}

export async function updatePdfAnnotation(
  annotationId: string,
  updates: { color?: string; payload?: AnnotationPayload }
): Promise<void> {
  const updateBody: Record<string, any> = {
    updated_at: new Date().toISOString(),
  };
  if (updates.color) updateBody.color = updates.color;
  if (updates.payload) {
    const { selectedText, noteText, ...geometryFields } = updates.payload;
    if (Object.keys(geometryFields).length > 0) updateBody.geometry = geometryFields;
    if (selectedText !== undefined) updateBody.selected_text = selectedText || null;
    if (noteText !== undefined) updateBody.note_text = noteText || null;
  }

  const { error } = await db
    .from("pdf_annotations")
    .update(updateBody)
    .eq("id", annotationId);

  if (error) throw new Error(error.message || "Failed to update annotation");
}

export async function deletePdfAnnotation(annotationId: string): Promise<void> {
  const { error } = await db.from("pdf_annotations").delete().eq("id", annotationId);
  if (error) throw new Error(error.message || "Failed to remove annotation");
}

// ─── Reading Progress & Recent Reads ─────────────────────────────────────────

export async function getReadingProgress(params: {
  userId: string;
  resourceType: PdfResourceType;
  resourceId: string;
  docType: string;
}): Promise<ReadingProgressRecord | null> {
  const documentKey = `${params.resourceType}:${params.resourceId}:${params.docType}`;
  const { data, error } = await db
    .from("reading_progress")
    .select("*")
    .eq("user_id", params.userId)
    .eq("document_key", documentKey)
    .maybeSingle();

  if (error || !data) return null;
  return {
    id: data.id,
    user_id: data.user_id,
    resource_type: data.resource_type,
    resource_id: data.resource_id,
    doc_type: data.doc_type || params.docType,
    resource_title: data.title,
    resource_subtitle: data.subtitle,
    subject: data.subject,
    cover_image_url: data.cover_image_url,
    document_url: data.document_url || null,
    last_page: data.last_page,
    total_pages: data.total_pages,
    scroll_offset_ratio: Number(data.scroll_ratio || 0),
    progress_percentage: Number(data.progress_percentage || 0),
    last_opened_at: data.last_opened_at,
  };
}

export async function saveReadingProgress(params: {
  userId: string;
  resourceType: PdfResourceType;
  resourceId: string;
  docType: string;
  resourceTitle: string;
  resourceSubtitle?: string | null;
  subject?: string | null;
  coverImageUrl?: string | null;
  documentUrl?: string | null;
  lastPage: number;
  totalPages: number;
  scrollOffsetRatio?: number;
}): Promise<void> {
  if (!params.userId || !params.resourceId) return;
  const documentKey = `${params.resourceType}:${params.resourceId}:${params.docType}`;
  const safeTotal = Math.max(1, params.totalPages || 1);
  const safePage = Math.max(1, Math.min(safeTotal, params.lastPage || 1));

  const { error } = await db.from("reading_progress").upsert(
    {
      user_id: params.userId,
      document_key: documentKey,
      resource_type: params.resourceType,
      resource_id: params.resourceId,
      doc_type: params.docType,
      title: params.resourceTitle || "Untitled Document",
      subtitle: params.resourceSubtitle || null,
      subject: params.subject || null,
      cover_image_url: params.coverImageUrl || null,
      document_url: params.documentUrl || null,
      last_page: safePage,
      total_pages: safeTotal,
      scroll_ratio: Math.max(0, Math.min(1, params.scrollOffsetRatio || 0)),
      last_opened_at: new Date().toISOString(),
    },
    { onConflict: "user_id,document_key" }
  );

  if (error) {
    console.warn("Could not save reading progress:", error.message);
  }
}

export async function fetchRecentReads(userId: string, limit = 8): Promise<ReadingProgressRecord[]> {
  const { data, error } = await db
    .from("reading_progress")
    .select("*")
    .eq("user_id", userId)
    .order("last_opened_at", { ascending: false })
    .limit(limit);

  if (error) {
    console.error("Error loading recent reads:", error);
    return [];
  }
  return ((data || []) as any[]).map((row) => ({
    id: row.id,
    user_id: row.user_id,
    resource_type: row.resource_type,
    resource_id: row.resource_id,
    doc_type: row.doc_type || "question",
    resource_title: row.title,
    resource_subtitle: row.subtitle,
    subject: row.subject,
    cover_image_url: row.cover_image_url,
    document_url: row.document_url || null,
    last_page: row.last_page,
    total_pages: row.total_pages,
    scroll_offset_ratio: Number(row.scroll_ratio || 0),
    progress_percentage: Number(row.progress_percentage || 0),
    last_opened_at: row.last_opened_at,
  }));
}

// ─── Document Size & Full-Document AI Indexing (<= 50 MB) ────────────────────

export async function detectPdfByteSize(
  pdfBytes: Uint8Array | null,
  directUrl: string
): Promise<number | null> {
  if (pdfBytes && pdfBytes.byteLength > 0) {
    return pdfBytes.byteLength;
  }
  if (!directUrl) return null;
  try {
    const res = await fetch(directUrl, { method: "HEAD" });
    const header = res.headers.get("content-length");
    if (header) {
      const parsed = parseInt(header, 10);
      if (Number.isFinite(parsed) && parsed > 0) return parsed;
    }
  } catch {
    // Ignore CORS or network HEAD failures
  }
  return null;
}

/**
 * Ensures an `ai_conversations` record exists for this PDF & user, and for PDFs <= 50 MB
 * extracts & indexes page chunks into `ai_documents` / `ai_document_chunks` once.
 * PDFs > 50 MB skip heavy indexing while preserving selection-based AI questions.
 */
export async function ensurePdfAIConversationAndIndex(params: {
  userId: string;
  resourceType: PdfResourceType;
  resourceId: string;
  docType: string;
  title: string;
  subject?: string;
  pdfDoc: PDFDocumentProxy | null;
  isLargePdf: boolean;
  onProgress?: (msg: string) => void;
}): Promise<{
  conversationId: string;
  indexedDocumentId: string | null;
  indexedPagesCount: number;
  skippedDueToSize: boolean;
}> {
  // 1. Find or create scoped conversation for this document + user
  const { data: existingConv } = await db
    .from("ai_conversations")
    .select("id")
    .eq("user_id", params.userId)
    .eq("context_type", "pdf_reader")
    .eq("context_resource_id", params.resourceId)
    .eq("context_doc_type", params.docType)
    .order("updated_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  let conversationId: string = existingConv?.id;
  if (!conversationId) {
    const { data: createdConv, error: convErr } = await db
      .from("ai_conversations")
      .insert({
        user_id: params.userId,
        title: `PDF: ${params.title.slice(0, 72)}`,
        subject: params.subject || "Library Document",
        context_type: "pdf_reader",
        context_resource_id: params.resourceId,
        context_doc_type: params.docType,
      })
      .select("id")
      .single();

    if (convErr || !createdConv?.id) {
      throw new Error(convErr?.message || "Could not initialize AI reading assistant session.");
    }
    conversationId = createdConv.id;
  }

  // 2. For large PDFs (> 50 MB), skip full indexing intentionally
  if (params.isLargePdf || !params.pdfDoc) {
    return {
      conversationId,
      indexedDocumentId: null,
      indexedPagesCount: 0,
      skippedDueToSize: params.isLargePdf,
    };
  }

  // 3. Check if already indexed
  const { data: existingDoc } = await db
    .from("ai_documents")
    .select("id, processing_status, page_count")
    .eq("conversation_id", conversationId)
    .eq("processing_status", "ready")
    .limit(1)
    .maybeSingle();

  if (existingDoc?.id) {
    return {
      conversationId,
      indexedDocumentId: existingDoc.id,
      indexedPagesCount: existingDoc.page_count || params.pdfDoc.numPages,
      skippedDueToSize: false,
    };
  }

  // 4. Extract page text client-side using already-loaded pdfDoc (up to 160 pages for fast indexing)
  const total = params.pdfDoc.numPages;
  const maxPagesToIndex = Math.min(total, 160);
  const pageChunks: Array<{ pageNumber: number; text: string }> = [];

  for (let p = 1; p <= maxPagesToIndex; p++) {
    params.onProgress?.(`Indexing page ${p} of ${maxPagesToIndex}...`);
    try {
      const page = await params.pdfDoc.getPage(p);
      const tc = await page.getTextContent();
      const text = tc.items
        .map((item) => ("str" in item ? item.str : ""))
        .join(" ")
        .replace(/\s+/g, " ")
        .trim();
      if (text.length > 0) {
        pageChunks.push({ pageNumber: p, text });
      }
    } catch {
      // Skip unreadable page without failing the whole index
    }
  }

  const combinedChars = pageChunks.reduce((acc, c) => acc + c.text.length, 0);
  const preparedChunks: Array<{
    chunk_index: number;
    page_number: number;
    section_heading: string;
    content: string;
    token_estimate: number;
  }> = [];

  let chunkIdx = 0;
  for (const p of pageChunks) {
    const CHUNK_LEN = 1600;
    for (let offset = 0; offset < p.text.length; offset += CHUNK_LEN) {
      const slice = p.text.slice(offset, offset + CHUNK_LEN).trim();
      if (!slice) continue;
      const content = `[Page ${p.pageNumber}] ${slice}`;
      preparedChunks.push({
        chunk_index: chunkIdx++,
        page_number: p.pageNumber,
        section_heading: `Page ${p.pageNumber}`,
        content,
        token_estimate: Math.max(1, Math.ceil(content.length / 4)),
      });
    }
  }

  const { data: docRow, error: docErr } = await db
    .from("ai_documents")
    .insert({
      conversation_id: conversationId,
      user_id: params.userId,
      file_name: `${params.title}.pdf`,
      mime_type: "application/pdf",
      file_size: combinedChars,
      storage_path: `library/${params.resourceType}/${params.resourceId}/${params.docType}`,
      processing_status: "ready",
      page_count: pageChunks.length,
      total_chunks: preparedChunks.length,
      extraction_method: "pdfjs-client",
    })
    .select("id")
    .single();

  if (docErr || !docRow?.id) {
    throw new Error(docErr?.message || "Failed to register PDF for AI retrieval.");
  }

  // 5. Batch insert prepared chunks into ai_document_chunks with required token_estimate
  for (let i = 0; i < preparedChunks.length; i += 40) {
    const batch = preparedChunks.slice(i, i + 40).map((ch) => ({
      ...ch,
      document_id: docRow.id,
      conversation_id: conversationId,
      user_id: params.userId,
    }));
    const { error: chunkErr } = await db.from("ai_document_chunks").insert(batch);
    if (chunkErr) {
      console.warn("Chunk insert notice:", chunkErr.message);
    }
  }

  return {
    conversationId,
    indexedDocumentId: docRow.id,
    indexedPagesCount: pageChunks.length,
    skippedDueToSize: false,
  };
}

// ─── External Video URL Validation & Community Recommendations ───────────────

export function parseAndValidateExternalVideoUrl(rawUrl: string): {
  valid: boolean;
  normalizedUrl?: string;
  platform?: string;
  embedUrl?: string;
  error?: string;
} {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return { valid: false, error: "Please enter a video URL." };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed.startsWith("http") ? trimmed : `https://${trimmed}`);
  } catch {
    return { valid: false, error: "Please enter a valid external video link (e.g. https://youtu.be/...)." };
  }

  if (!["http:", "https:"].includes(parsed.protocol)) {
    return { valid: false, error: "Only http and https video links are supported." };
  }

  const host = parsed.hostname.toLowerCase().replace(/^www\./, "");

  // Reject private/local links and direct video file uploads disguised as URLs aren't platform URLs
  if (host === "localhost" || host.startsWith("127.") || host.startsWith("192.168.")) {
    return { valid: false, error: "Please use a public educational video platform URL." };
  }

  // YouTube
  if (host === "youtube.com" || host === "m.youtube.com" || host === "youtu.be") {
    let videoId = "";
    if (host === "youtu.be") {
      videoId = parsed.pathname.split("/").filter(Boolean)[0] || "";
    } else if (parsed.pathname.startsWith("/shorts/")) {
      videoId = parsed.pathname.split("/")[2] || "";
    } else if (parsed.pathname.startsWith("/embed/")) {
      videoId = parsed.pathname.split("/")[2] || "";
    } else {
      videoId = parsed.searchParams.get("v") || "";
    }
    if (!videoId) {
      return { valid: false, error: "Could not find a valid YouTube video ID in that link." };
    }
    return {
      valid: true,
      normalizedUrl: `https://www.youtube.com/watch?v=${videoId}`,
      platform: "youtube",
      embedUrl: `https://www.youtube.com/embed/${videoId}`,
    };
  }

  // Vimeo
  if (host === "vimeo.com" || host === "player.vimeo.com") {
    const seg = parsed.pathname.split("/").filter(Boolean).pop() || "";
    if (!/^\d+$/.test(seg)) {
      return { valid: false, error: "Could not find a valid Vimeo video ID." };
    }
    return {
      valid: true,
      normalizedUrl: `https://vimeo.com/${seg}`,
      platform: "vimeo",
      embedUrl: `https://player.vimeo.com/video/${seg}`,
    };
  }

  // Other recognised educational/video platforms
  const RECOGNISED_HOSTS = [
    "khanacademy.org",
    "dailymotion.com",
    "dai.ly",
    "loom.com",
    "ted.com",
    "coursera.org",
    "edx.org",
    "osmosis.org",
    "kenhub.com",
    "teachmeanatomy.info",
    "lecturio.com",
  ];
  const matchedPlatform = RECOGNISED_HOSTS.find((h) => host === h || host.endsWith(`.${h}`));
  if (matchedPlatform) {
    return {
      valid: true,
      normalizedUrl: parsed.toString(),
      platform: matchedPlatform.split(".")[0],
    };
  }

  return {
    valid: false,
    error:
      "Please provide an external video link from YouTube, Vimeo, Khan Academy, Loom, TED, Dailymotion, Osmosis, Kenhub, or Coursera. File uploads are not permitted.",
  };
}

export async function fetchVideoRecommendations(
  resourceType: string,
  resourceId: string
): Promise<VideoRecommendationRecord[]> {
  const { data, error } = await db
    .from("library_video_recommendations")
    .select("*")
    .eq("resource_type", resourceType)
    .eq("resource_id", resourceId)
    .eq("is_hidden", false)
    .eq("status", "approved")
    .order("created_at", { ascending: false });

  if (error) {
    console.error("Error fetching video recommendations:", error);
    return [];
  }

  const rawRows = (data || []) as any[];
  const userIds = Array.from(new Set(rawRows.map((r) => r.added_by).filter(Boolean) as string[]));
  const profileMap = new Map<string, { name: string; avatar_url: string | null }>();
  if (userIds.length > 0) {
    const { data: profs } = await supabase
      .from("profiles")
      .select("id, name, avatar_url")
      .in("id", userIds);
    for (const p of (profs || []) as any[]) {
      profileMap.set(p.id, { name: p.name || "Contributor", avatar_url: p.avatar_url || null });
    }
  }

  return rawRows.map((r) => {
    const prof = r.added_by ? profileMap.get(r.added_by) : undefined;
    return {
      id: r.id,
      resource_type: r.resource_type,
      resource_id: r.resource_id,
      contributor_id: r.added_by || null,
      contributor_name: prof?.name || "STEM Genius User",
      contributor_avatar_url: prof?.avatar_url || null,
      video_url: r.video_url,
      platform: r.platform,
      title: r.title,
      description: r.description,
      is_approved: r.status === "approved",
      is_hidden: Boolean(r.is_hidden),
      created_at: r.created_at,
    };
  });
}

export async function addVideoRecommendation(params: {
  resourceType: string;
  resourceId: string;
  contributorId: string;
  videoUrl: string;
  title?: string;
  description?: string;
  isUploaderRecommendation?: boolean;
}): Promise<VideoRecommendationRecord> {
  const validation = parseAndValidateExternalVideoUrl(params.videoUrl);
  if (!validation.valid || !validation.normalizedUrl) {
    throw new Error(validation.error || "Invalid video URL.");
  }

  const { data, error } = await db
    .from("library_video_recommendations")
    .insert({
      resource_type: params.resourceType,
      resource_id: params.resourceId,
      added_by: params.contributorId,
      video_url: validation.normalizedUrl,
      platform: validation.platform || "other",
      title: params.title?.trim() || null,
      description: params.description?.trim() || null,
      is_uploader_recommendation: Boolean(params.isUploaderRecommendation),
      status: "approved",
    })
    .select("*")
    .single();

  if (error) throw new Error(error.message || "Failed to add video recommendation.");
  return {
    id: data.id,
    resource_type: data.resource_type,
    resource_id: data.resource_id,
    contributor_id: data.added_by || null,
    video_url: data.video_url,
    platform: data.platform,
    title: data.title,
    description: data.description,
    is_approved: data.status === "approved",
    is_hidden: Boolean(data.is_hidden),
    created_at: data.created_at,
  };
}

export async function deleteVideoRecommendation(id: string): Promise<void> {
  const { error } = await db.from("library_video_recommendations").delete().eq("id", id);
  if (error) throw new Error(error.message || "Failed to delete recommendation.");
}

export async function hideVideoRecommendation(id: string): Promise<void> {
  const { error } = await db
    .from("library_video_recommendations")
    .update({ is_hidden: true })
    .eq("id", id);
  if (error) throw new Error(error.message || "Failed to hide recommendation.");
}
