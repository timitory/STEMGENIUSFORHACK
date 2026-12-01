import "https://deno.land/x/xhr@0.1.0/mod.ts";
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.7.1";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

interface IncomingPage {
  pageNumber: number;
  sectionHeading?: string;
  text?: string;
  imageBase64?: string; // data URL or raw base64 for scanned pages / diagrams
}

interface NormalizedChunk {
  chunkIndex: number;
  pageNumber: number | null;
  sectionHeading: string | null;
  content: string;
  tokenEstimate: number;
}

function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4);
}

function splitIntoSemanticChunks(
  pages: { pageNumber: number; sectionHeading?: string; text: string }[],
  targetChars = 1100,
  overlapChars = 160
): NormalizedChunk[] {
  const chunks: NormalizedChunk[] = [];
  let globalIdx = 0;

  for (const page of pages) {
    const cleanText = (page.text || "").replace(/\r\n/g, "\n").trim();
    if (!cleanText) continue;

    // Detect heading from first markdown heading or uppercase line if not provided
    let activeHeading = page.sectionHeading?.trim() || null;
    if (!activeHeading) {
      const headingMatch = cleanText.match(/^#{1,4}\s+(.+)$/m);
      if (headingMatch) activeHeading = headingMatch[1].trim().slice(0, 120);
    }

    if (cleanText.length <= targetChars) {
      chunks.push({
        chunkIndex: globalIdx++,
        pageNumber: page.pageNumber || null,
        sectionHeading: activeHeading,
        content: cleanText,
        tokenEstimate: estimateTokens(cleanText),
      });
      continue;
    }

    // Split by double newline (paragraphs / tables) first
    const blocks = cleanText.split(/\n{2,}/);
    let current = "";

    for (const block of blocks) {
      const trimmedBlock = block.trim();
      if (!trimmedBlock) continue;

      const blockHeading = trimmedBlock.match(/^#{1,4}\s+(.+)$/m);
      if (blockHeading) {
        activeHeading = blockHeading[1].trim().slice(0, 120);
      }

      if ((current + "\n\n" + trimmedBlock).length <= targetChars) {
        current = current ? `${current}\n\n${trimmedBlock}` : trimmedBlock;
      } else {
        if (current) {
          chunks.push({
            chunkIndex: globalIdx++,
            pageNumber: page.pageNumber || null,
            sectionHeading: activeHeading,
            content: current,
            tokenEstimate: estimateTokens(current),
          });
        }

        // If a single block is huge, split by sentences/lines
        if (trimmedBlock.length > targetChars) {
          let start = 0;
          while (start < trimmedBlock.length) {
            let end = Math.min(start + targetChars, trimmedBlock.length);
            if (end < trimmedBlock.length) {
              const lastBreak = Math.max(
                trimmedBlock.lastIndexOf(". ", end),
                trimmedBlock.lastIndexOf("\n", end)
              );
              if (lastBreak > start + targetChars * 0.5) {
                end = lastBreak + 1;
              }
            }
            const slice = trimmedBlock.slice(start, end).trim();
            if (slice) {
              chunks.push({
                chunkIndex: globalIdx++,
                pageNumber: page.pageNumber || null,
                sectionHeading: activeHeading,
                content: slice,
                tokenEstimate: estimateTokens(slice),
              });
            }
            if (end >= trimmedBlock.length) break;
            start = Math.max(end - overlapChars, start + 1);
          }
          current = "";
        } else {
          const tail = current ? current.slice(-overlapChars) : "";
          current = tail ? `${tail}\n\n${trimmedBlock}` : trimmedBlock;
        }
      }
    }

    if (current.trim()) {
      chunks.push({
        chunkIndex: globalIdx++,
        pageNumber: page.pageNumber || null,
        sectionHeading: activeHeading,
        content: current.trim(),
        tokenEstimate: estimateTokens(current.trim()),
      });
    }
  }

  return chunks;
}

function parseBase64Image(input: string, fallbackMime = "image/jpeg"): { mimeType: string; data: string } | null {
  if (!input) return null;
  const match = input.match(/^data:([^;]+);base64,(.+)$/);
  if (match) {
    return { mimeType: match[1] || fallbackMime, data: match[2] };
  }
  return { mimeType: fallbackMime, data: input };
}

async function runGeminiVisionOCR(
  apiKey: string,
  imageBase64: string,
  mimeType: string,
  contextLabel: string,
  isStandaloneImage: boolean
): Promise<string> {
  const parsed = parseBase64Image(imageBase64, mimeType);
  if (!parsed) return "";

  const prompt = isStandaloneImage
    ? `Analyze this student-uploaded academic image (${contextLabel}) carefully.
1. Transcribe ALL visible text, questions, labels, numbers, equations (use LaTeX $...$ or $$...$$), and tables (use Markdown tables) verbatim.
2. If it is a scientific diagram, histology slide, anatomy illustration, graph, flowchart, or chemistry structure, describe the visible structures, axes, pathways, and relationships accurately.
3. CRITICAL: Only report labels, structures, or text that you can clearly see. If parts are blurry or illegible, explicitly state "[illegible]" rather than guessing.`
    : `Perform accurate OCR and structural transcription on this document page (${contextLabel}).
- Transcribe all printed or handwritten text verbatim, preserving headings and paragraph breaks.
- Convert any tables into clean Markdown tables.
- Convert mathematical or chemical formulas into LaTeX ($...$ / $$...$$).
- Briefly describe any diagrams/figures and list their visible labels.
- Do NOT invent or guess illegible text.`;

  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${apiKey}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [
          {
            parts: [
              { text: prompt },
              { inlineData: { mimeType: parsed.mimeType, data: parsed.data } },
            ],
          },
        ],
        generationConfig: { temperature: 0.1, maxOutputTokens: 3000 },
      }),
    }
  );

  if (!res.ok) {
    const errText = await res.text();
    console.warn(`Vision OCR failed (${res.status}) for ${contextLabel}:`, errText);
    return "";
  }

  const data = await res.json();
  return data.candidates?.[0]?.content?.parts?.[0]?.text?.trim() || "";
}

async function generateEmbeddingsBatch(
  apiKey: string,
  texts: string[]
): Promise<(number[] | null)[]> {
  if (texts.length === 0) return [];
  const models = ["text-embedding-004", "gemini-embedding-001"];

  for (const model of models) {
    try {
      const requests = texts.map((t) => ({
        model: `models/${model}`,
        content: { parts: [{ text: t.slice(0, 6000) }] },
        outputDimensionality: 768,
      }));

      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:batchEmbedContents?key=${apiKey}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ requests }),
        }
      );

      if (!res.ok) {
        const errText = await res.text();
        console.warn(`Embedding model ${model} returned ${res.status}:`, errText.slice(0, 300));
        continue;
      }

      const data = await res.json();
      if (Array.isArray(data.embeddings)) {
        return data.embeddings.map((e: any) =>
          Array.isArray(e?.values) && e.values.length === 768 ? e.values : null
        );
      }
    } catch (err) {
      console.warn(`Embedding batch error for ${model}:`, err);
    }
  }

  return texts.map(() => null);
}

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
  const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const supabase = createClient(supabaseUrl, supabaseServiceKey);

  let activeDocId: string | null = null;

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) {
      return new Response(JSON.stringify({ error: "Missing authorization header" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const token = authHeader.replace("Bearer ", "");
    const { data: { user }, error: userError } = await supabase.auth.getUser(token);
    if (userError || !user) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const body = await req.json();
    const {
      documentId,
      conversationId,
      fileName,
      mimeType,
      fileSize = 0,
      storagePath = null,
      fileHash = null,
      isScanned = false,
      extractionMethod = "client",
      pages = [],
      imageBase64 = null,
    } = body as {
      documentId?: string;
      conversationId?: string;
      fileName: string;
      mimeType: string;
      fileSize?: number;
      storagePath?: string | null;
      fileHash?: string | null;
      isScanned?: boolean;
      extractionMethod?: string;
      pages?: IncomingPage[];
      imageBase64?: string | null;
    };

    if (!fileName || !mimeType || !conversationId) {
      return new Response(
        JSON.stringify({ error: "fileName, mimeType, and conversationId are required" }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // Verify conversation ownership
    const { data: conv } = await supabase
      .from("ai_conversations")
      .select("id, user_id")
      .eq("id", conversationId)
      .single();

    if (!conv || conv.user_id !== user.id) {
      return new Response(JSON.stringify({ error: "Conversation not found or forbidden" }), {
        status: 403,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Create or update ai_documents row
    if (documentId) {
      activeDocId = documentId;
      await supabase
        .from("ai_documents")
        .update({ processing_status: "extracting", updated_at: new Date().toISOString() })
        .eq("id", documentId)
        .eq("user_id", user.id);
    } else {
      const { data: createdDoc, error: createErr } = await supabase
        .from("ai_documents")
        .insert({
          user_id: user.id,
          conversation_id: conversationId,
          file_name: fileName,
          mime_type: mimeType,
          file_size: fileSize,
          storage_path: storagePath,
          file_hash: fileHash,
          is_scanned: isScanned,
          extraction_method: extractionMethod,
          processing_status: "extracting",
        })
        .select()
        .single();

      if (createErr || !createdDoc) {
        throw new Error(createErr?.message || "Failed to create document record");
      }
      activeDocId = createdDoc.id;
    }

    // Check cache by fileHash for this user (reuse existing ready chunks & embeddings)
    if (fileHash) {
      const { data: cachedDoc } = await supabase
        .from("ai_documents")
        .select("id, page_count, total_chunks, extracted_summary, is_scanned, extraction_method")
        .eq("user_id", user.id)
        .eq("file_hash", fileHash)
        .eq("processing_status", "ready")
        .neq("id", activeDocId)
        .limit(1)
        .maybeSingle();

      if (cachedDoc && cachedDoc.total_chunks > 0) {
        const { data: cachedChunks } = await supabase
          .from("ai_document_chunks")
          .select("chunk_index, page_number, section_heading, content, token_estimate, embedding, metadata")
          .eq("document_id", cachedDoc.id)
          .order("chunk_index", { ascending: true });

        if (cachedChunks && cachedChunks.length > 0) {
          // Clear any old chunks for activeDocId
          await supabase.from("ai_document_chunks").delete().eq("document_id", activeDocId);

          const cloned = cachedChunks.map((c: any) => ({
            document_id: activeDocId,
            user_id: user.id,
            conversation_id: conversationId,
            chunk_index: c.chunk_index,
            page_number: c.page_number,
            section_heading: c.section_heading,
            content: c.content,
            token_estimate: c.token_estimate,
            embedding: c.embedding,
            metadata: c.metadata || {},
          }));

          for (let i = 0; i < cloned.length; i += 100) {
            await supabase.from("ai_document_chunks").insert(cloned.slice(i, i + 100));
          }

          const { data: updatedDoc } = await supabase
            .from("ai_documents")
            .update({
              processing_status: "ready",
              page_count: cachedDoc.page_count,
              total_chunks: cloned.length,
              is_scanned: cachedDoc.is_scanned,
              extraction_method: `${cachedDoc.extraction_method || extractionMethod} (cached)`,
              extracted_summary: cachedDoc.extracted_summary,
              updated_at: new Date().toISOString(),
            })
            .eq("id", activeDocId)
            .select()
            .single();

          return new Response(
            JSON.stringify({ document: updatedDoc, chunksCreated: cloned.length, cached: true }),
            { headers: { ...corsHeaders, "Content-Type": "application/json" } }
          );
        }
      }
    }

    const GEMINI_API_KEY = Deno.env.get("GEMINI_API_KEY");
    if (!GEMINI_API_KEY) {
      throw new Error("GEMINI_API_KEY is not configured");
    }

    const processedPages: { pageNumber: number; sectionHeading?: string; text: string }[] = [];
    let usedVisionOcr = false;

    // Case 1: Standalone image upload
    if (mimeType.startsWith("image/") && imageBase64) {
      usedVisionOcr = true;
      const visionText = await runGeminiVisionOCR(
        GEMINI_API_KEY,
        imageBase64,
        mimeType,
        fileName,
        true
      );
      processedPages.push({
        pageNumber: 1,
        sectionHeading: `Image: ${fileName}`,
        text: visionText || `[Image uploaded: ${fileName}]`,
      });
    } else if (Array.isArray(pages) && pages.length > 0) {
      // Case 2: Multi-page document (PDF, DOCX, PPTX, XLSX, TXT, etc.)
      // Process pages that need OCR in batches of 3
      const ocrIndices: number[] = [];
      for (let i = 0; i < pages.length; i++) {
        const p = pages[i];
        const hasEnoughText = (p.text || "").trim().length >= 30;
        if (p.imageBase64 && !hasEnoughText) {
          ocrIndices.push(i);
        }
      }

      const ocrResults: Record<number, string> = {};
      for (let i = 0; i < ocrIndices.length; i += 3) {
        const batch = ocrIndices.slice(i, i + 3);
        const results = await Promise.all(
          batch.map((idx) =>
            runGeminiVisionOCR(
              GEMINI_API_KEY,
              pages[idx].imageBase64!,
              "image/png",
              `${fileName}, Page ${pages[idx].pageNumber}`,
              false
            )
          )
        );
        batch.forEach((idx, bIdx) => {
          ocrResults[idx] = results[bIdx];
        });
        usedVisionOcr = true;
      }

      for (let i = 0; i < pages.length; i++) {
        const p = pages[i];
        const combinedText = [p.text?.trim(), ocrResults[i]?.trim()].filter(Boolean).join("\n\n");
        if (combinedText) {
          processedPages.push({
            pageNumber: p.pageNumber || i + 1,
            sectionHeading: p.sectionHeading,
            text: combinedText,
          });
        }
      }
    }

    if (processedPages.length === 0) {
      throw new Error(
        "No readable text or visual content could be extracted from this file. If this is a password-protected or corrupted file, please unlock or convert it to PDF/PNG and try again."
      );
    }

    // Update status to chunking
    await supabase
      .from("ai_documents")
      .update({ processing_status: "chunking", updated_at: new Date().toISOString() })
      .eq("id", activeDocId);

    const chunks = splitIntoSemanticChunks(processedPages);
    if (chunks.length === 0) {
      throw new Error("Extracted content was empty after normalization.");
    }

    // Generate embeddings in batches of 40
    const allEmbeddings: (number[] | null)[] = [];
    for (let i = 0; i < chunks.length; i += 40) {
      const batchTexts = chunks.slice(i, i + 40).map((c) => {
        const prefix = `${fileName}${c.pageNumber ? ` (Page ${c.pageNumber})` : ""}${c.sectionHeading ? ` - ${c.sectionHeading}` : ""}:\n`;
        return prefix + c.content;
      });
      const batchEmbeddings = await generateEmbeddingsBatch(GEMINI_API_KEY, batchTexts);
      allEmbeddings.push(...batchEmbeddings);
    }

    // Clear old chunks if retrying
    await supabase.from("ai_document_chunks").delete().eq("document_id", activeDocId);

    const chunkRows = chunks.map((c, idx) => ({
      document_id: activeDocId,
      user_id: user.id,
      conversation_id: conversationId,
      chunk_index: c.chunkIndex,
      page_number: c.pageNumber,
      section_heading: c.sectionHeading,
      content: c.content,
      token_estimate: c.tokenEstimate,
      embedding: allEmbeddings[idx] ? `[${allEmbeddings[idx]!.join(",")}]` : null,
      metadata: { file_name: fileName },
    }));

    for (let i = 0; i < chunkRows.length; i += 80) {
      const { error: insertErr } = await supabase
        .from("ai_document_chunks")
        .insert(chunkRows.slice(i, i + 80));
      if (insertErr) {
        console.error("Chunk insert error:", insertErr);
        throw new Error("Failed to store document index chunks");
      }
    }

    const summaryPreview = processedPages
      .slice(0, 2)
      .map((p) => p.text.slice(0, 300))
      .join(" ")
      .slice(0, 500);

    const { data: finalDoc, error: updateErr } = await supabase
      .from("ai_documents")
      .update({
        processing_status: "ready",
        page_count: processedPages.length,
        total_chunks: chunks.length,
        is_scanned: isScanned || usedVisionOcr,
        extraction_method: usedVisionOcr ? `${extractionMethod}+vision_ocr` : extractionMethod,
        extracted_summary: summaryPreview,
        error_message: null,
        updated_at: new Date().toISOString(),
      })
      .eq("id", activeDocId)
      .select()
      .single();

    if (updateErr) throw updateErr;

    return new Response(
      JSON.stringify({ document: finalDoc, chunksCreated: chunks.length, cached: false }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (err: any) {
    console.error("process-document error:", err);
    if (activeDocId) {
      await supabase
        .from("ai_documents")
        .update({
          processing_status: "failed",
          error_message: err.message || "Document processing failed",
          updated_at: new Date().toISOString(),
        })
        .eq("id", activeDocId);
    }

    return new Response(
      JSON.stringify({ error: err.message || "Failed to process document" }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});
