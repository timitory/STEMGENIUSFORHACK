import "https://deno.land/x/xhr@0.1.0/mod.ts";
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { encode as base64Encode } from "https://deno.land/std@0.168.0/encoding/base64.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const REQUEST_TIMEOUT = 55000; // 55 seconds
const MAX_DOCUMENT_CHARS = 48000; // Grounded extraction window
const MAX_RETRIES = 2;

async function fetchWithTimeout(
  url: string,
  options: RequestInit & { timeout?: number } = {}
): Promise<Response> {
  const timeout = options.timeout || REQUEST_TIMEOUT;
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeout);

  try {
    return await fetch(url, {
      ...options,
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timeoutId);
  }
}

function sampleDocumentText(text: string, maxChars = MAX_DOCUMENT_CHARS): string {
  const clean = text.trim();
  if (clean.length <= maxChars) return clean;
  // Sample evenly from beginning, middle, and end so questions span the full document
  const third = Math.floor(maxChars / 3);
  const midStart = Math.max(third, Math.floor((clean.length - third) / 2));
  const endStart = Math.max(midStart + third, clean.length - third);
  return [
    clean.slice(0, third),
    "\n\n[...middle section of document...]\n\n",
    clean.slice(midStart, midStart + third),
    "\n\n[...later section of document...]\n\n",
    clean.slice(endStart),
  ].join("");
}

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const {
      subject,
      topic,
      section,
      difficulty,
      numberOfQuestions,
      documentText,
      pdfUrl,
      questionFormat = "mcq",
      documentTitle,
    } = await req.json();

    const GEMINI_API_KEY = Deno.env.get("GEMINI_API_KEY");
    if (!GEMINI_API_KEY) {
      throw new Error("GEMINI_API_KEY is not configured");
    }

    const requestedCount = Math.min(50, Math.max(1, Number(numberOfQuestions) || 10));
    const fmt = ["mcq", "theory", "mixed"].includes(String(questionFormat))
      ? String(questionFormat)
      : "mcq";
    const defaultPts = difficulty === "easy" ? 10 : difficulty === "hard" ? 30 : 20;

    const formatRules =
      fmt === "theory"
        ? `Generate ONLY structured/theory questions (questionFormat: "theory").
For each theory question:
- "options": []
- "correctAnswer": 0
- "modelAnswer": "Complete, step-by-step authoritative model answer based strictly on the document"
- "markingGuide": "Key points and mark breakdown"
- "explanation": "Clear summary explaining why the answer follows from the source material"`
        : fmt === "mixed"
        ? `Generate a balanced mix of Multiple-Choice Questions (questionFormat: "mcq") and Theory/Structured Questions (questionFormat: "theory").
For MCQ questions: provide exactly 4 options (A-D), integer "correctAnswer" (0-3), and "explanation".
For Theory questions: set "options": [], "correctAnswer": 0, and provide "modelAnswer", "markingGuide", and "explanation".`
        : `Generate ONLY Multiple-Choice Questions (questionFormat: "mcq").
Each question must have:
- Exactly 4 distinct options (A, B, C, D)
- Only one unambiguous correct answer ("correctAnswer": integer 0-3)
- A clear 1-3 sentence "explanation" citing the concept/fact from the source material.`;

    const jsonSchemaPrompt = `Return ONLY valid JSON (no markdown fences, no commentary) matching this exact shape:
{
  "questions": [
    {
      "questionFormat": "mcq",
      "question": "Question text here?",
      "options": ["Option A", "Option B", "Option C", "Option D"],
      "correctAnswer": 0,
      "modelAnswer": null,
      "markingGuide": null,
      "explanation": "Concise explanation grounded in the document",
      "sourceReference": "Page/section reference if known",
      "points": ${defaultPts}
    }
  ]
}`;

    let systemPrompt = "";
    let requestBody: Record<string, unknown>;

    if (documentText && typeof documentText === "string") {
      const trimmed = documentText.trim();
      if (trimmed.length < 30) {
        return new Response(
          JSON.stringify({
            error:
              "The uploaded document contains too little readable text (it may be empty, encrypted, or an un-OCR'd scan). Please upload a readable PDF/document or paste the study text.",
          }),
          { status: 422, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const sampledText = sampleDocumentText(trimmed);

      systemPrompt = `You are an expert STEM and medical educator creating ${requestedCount} ${difficulty || "medium"} examination questions strictly grounded in the uploaded document${documentTitle ? ` ("${documentTitle}")` : ""}.

CRITICAL GROUNDING RULES:
1. Every question, option, answer, and explanation MUST be directly derived from facts, definitions, formulas, mechanisms, or examples present in the provided document text below.
2. NEVER invent generic questions unrelated to the provided document.
3. Include a brief "sourceReference" (e.g. "Page 3" or section heading from the document) whenever visible in the text.
4. ${formatRules}

${jsonSchemaPrompt}

<document_content>
${sampledText}
</document_content>`;

      requestBody = {
        systemInstruction: { parts: [{ text: systemPrompt }] },
        contents: [
          {
            parts: [
              {
                text: `Create exactly ${requestedCount} ${difficulty || "medium"} ${fmt} question(s) strictly from the document content provided.`,
              },
            ],
          },
        ],
        generationConfig: {
          temperature: 0.35,
          responseMimeType: "application/json",
        },
      };
    } else if (pdfUrl) {
      systemPrompt = `You are an expert STEM and medical educator. Analyze the attached PDF document and generate exactly ${requestedCount} ${difficulty || "medium"} questions strictly grounded ONLY in the PDF's actual content.

CRITICAL GROUNDING RULES:
1. Base every question on specific facts, concepts, figures, or examples in this PDF.
2. Do NOT generate generic questions unrelated to the PDF.
3. Cite the page/section in "sourceReference".
4. ${formatRules}

${jsonSchemaPrompt}`;

      let pdfBase64 = "";
      let retries = 0;
      let lastError: unknown = null;

      while (retries < MAX_RETRIES) {
        try {
          const pdfResponse = await fetchWithTimeout(pdfUrl, { timeout: REQUEST_TIMEOUT });
          if (!pdfResponse.ok) {
            throw new Error(`Failed to fetch PDF (HTTP ${pdfResponse.status})`);
          }
          const pdfBuffer = await pdfResponse.arrayBuffer();
          const MAX_INLINE_PDF_BYTES = 18 * 1024 * 1024; // Gemini inline_data limit
          if (pdfBuffer.byteLength === 0) {
            throw new Error("Uploaded PDF file is empty.");
          }
          if (pdfBuffer.byteLength > MAX_INLINE_PDF_BYTES) {
            throw new Error(
              "PDF exceeds 18 MB for direct server ingestion. Please extract text client-side or upload a smaller PDF."
            );
          }
          pdfBase64 = base64Encode(new Uint8Array(pdfBuffer));
          break;
        } catch (error) {
          lastError = error;
          retries++;
          if (retries < MAX_RETRIES) {
            await new Promise((r) => setTimeout(r, 800 * retries));
          }
        }
      }

      if (!pdfBase64) {
        const msg = lastError instanceof Error ? lastError.message : "Could not read PDF";
        return new Response(JSON.stringify({ error: msg }), {
          status: 422,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      requestBody = {
        systemInstruction: { parts: [{ text: systemPrompt }] },
        contents: [
          {
            parts: [
              {
                text: `Analyze this PDF document and generate ${requestedCount} ${difficulty || "medium"} ${fmt} questions strictly based on its content.`,
              },
              {
                inline_data: {
                  mime_type: "application/pdf",
                  data: pdfBase64,
                },
              },
            ],
          },
        ],
        generationConfig: {
          temperature: 0.35,
          responseMimeType: "application/json",
        },
      };
    } else {
      if (!subject && !topic) {
        return new Response(
          JSON.stringify({ error: "Provide a subject/topic, documentText, or pdfUrl." }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      systemPrompt = `You are an expert STEM educator creating ${requestedCount} ${difficulty || "medium"} questions.
- Subject: ${subject || topic}
${topic ? `- Topic: ${topic}` : ""}
${section ? `- Section/Chapter: ${section}` : ""}

${formatRules}
${jsonSchemaPrompt}`;

      requestBody = {
        systemInstruction: { parts: [{ text: systemPrompt }] },
        contents: [
          {
            parts: [
              {
                text: `Generate ${requestedCount} ${difficulty || "medium"} ${fmt} questions about ${subject || topic}${topic ? ` focusing on ${topic}` : ""}${section ? ` in ${section}` : ""}.`,
              },
            ],
          },
        ],
        generationConfig: {
          temperature: 0.5,
          responseMimeType: "application/json",
        },
      };
    }

    let response: Response | undefined;
    let retries = 0;
    let lastError: unknown = null;

    while (retries < MAX_RETRIES) {
      try {
        response = await fetchWithTimeout(
          `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${GEMINI_API_KEY}`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(requestBody),
            timeout: REQUEST_TIMEOUT,
          }
        );
        if (response.ok || (response.status >= 400 && response.status < 500 && response.status !== 429)) {
          break;
        }
        lastError = new Error(`AI status ${response.status}`);
      } catch (error) {
        lastError = error;
      }
      retries++;
      if (retries < MAX_RETRIES) {
        await new Promise((r) => setTimeout(r, 800 * retries));
      }
    }

    if (!response?.ok) {
      const errorText = response ? await response.text().catch(() => "") : String(lastError || "timeout");
      console.error("AI Gateway error:", response?.status, errorText);

      if (response?.status === 429) {
        return new Response(JSON.stringify({ error: "AI rate limit exceeded. Please wait a moment and try again." }), {
          status: 429,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      if (response?.status === 402) {
        return new Response(JSON.stringify({ error: "AI service credits exhausted. Please try again later." }), {
          status: 402,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      throw new Error(`AI question generation failed (${response?.status || "timeout"}). Please verify the PDF is readable and try fewer questions.`);
    }

    const data = await response.json();
    const content = data.candidates?.[0]?.content?.parts?.[0]?.text;

    if (!content) {
      throw new Error("The AI model returned an empty response. Please try again with a clearer document.");
    }

    let parsed: any;
    try {
      const cleaned = content.replace(/```json\s*/gi, "").replace(/```\s*/g, "").trim();
      const jsonMatch = cleaned.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        parsed = JSON.parse(jsonMatch[0]);
      } else {
        throw new Error("No JSON object found in AI response");
      }
    } catch (parseError) {
      console.error("Parse error:", parseError, "Content snippet:", content.slice(0, 400));
      throw new Error("Could not parse AI-generated questions. Please try again.");
    }

    const rawQuestions = Array.isArray(parsed?.questions) ? parsed.questions : [];
    if (rawQuestions.length === 0) {
      throw new Error("No questions could be generated from this document. Ensure the PDF contains readable text.");
    }

    const normalizedQuestions = rawQuestions.map((q: any) => {
      const qFmt =
        q?.questionFormat === "theory" || (!Array.isArray(q?.options) || q.options.length === 0)
          ? "theory"
          : "mcq";

      if (qFmt === "theory") {
        const modelAns = String(q?.modelAnswer || q?.model_answer || q?.explanation || "").trim();
        return {
          questionFormat: "theory" as const,
          question: String(q?.question || "").trim(),
          options: [] as string[],
          correctAnswer: 0,
          modelAnswer: modelAns || "Refer to the source section for the complete derivation/explanation.",
          markingGuide: q?.markingGuide ? String(q.markingGuide).trim() : null,
          explanation: String(q?.explanation || modelAns || "").trim(),
          sourceReference: q?.sourceReference ? String(q.sourceReference).trim() : null,
          points: Number(q?.points) || defaultPts,
        };
      }

      const options: string[] = Array.isArray(q?.options) ? q.options.map((o: any) => String(o ?? "")) : [];
      const rawAns = q?.correctAnswer ?? q?.correct_answer ?? 0;
      let correctIdx = 0;

      if (typeof rawAns === "number" && Number.isFinite(rawAns)) {
        correctIdx = Math.max(0, Math.min(Math.max(0, options.length - 1), Math.floor(rawAns)));
      } else if (typeof rawAns === "string") {
        const trimmed = rawAns.trim();
        if (/^[0-9]+$/.test(trimmed)) {
          correctIdx = Math.max(0, Math.min(Math.max(0, options.length - 1), parseInt(trimmed, 10)));
        } else {
          const letterMatch = trimmed.match(/^(?:option\s*)?([A-Da-d])(?:[.)\s]|$)/i);
          if (letterMatch) {
            correctIdx = Math.max(0, Math.min(Math.max(0, options.length - 1), letterMatch[1].toUpperCase().charCodeAt(0) - 65));
          } else {
            const matchedOptIdx = options.findIndex((o) => o.trim().toLowerCase() === trimmed.toLowerCase());
            if (matchedOptIdx >= 0) correctIdx = matchedOptIdx;
          }
        }
      }

      const correctText = options[correctIdx] || "the selected option";
      const rawExplanation = typeof q?.explanation === "string" ? q.explanation.trim() : "";
      const explanation =
        rawExplanation || `The correct answer is "${correctText}", based on the document content.`;

      return {
        questionFormat: "mcq" as const,
        question: String(q?.question || "").trim(),
        options,
        correctAnswer: correctIdx,
        modelAnswer: null,
        markingGuide: null,
        explanation,
        sourceReference: q?.sourceReference ? String(q.sourceReference).trim() : null,
        points: Number(q?.points) || defaultPts,
      };
    });

    return new Response(JSON.stringify({ questions: normalizedQuestions }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (error: unknown) {
    console.error("Error in generate-quiz function:", error);
    const errorMessage = error instanceof Error ? error.message : "Unknown error";
    return new Response(JSON.stringify({ error: errorMessage }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
