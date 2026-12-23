import "https://deno.land/x/xhr@0.1.0/mod.ts";
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.7.1";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

async function callGeminiJson(systemPrompt: string, userPrompt: string) {
  const GEMINI_API_KEY = Deno.env.get("GEMINI_API_KEY");
  if (!GEMINI_API_KEY) throw new Error("GEMINI_API_KEY is not configured");

  const resp = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${GEMINI_API_KEY}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemPrompt }] },
        contents: [{ role: "user", parts: [{ text: userPrompt }] }],
        generationConfig: {
          temperature: 0.2,
          maxOutputTokens: 4096,
          responseMimeType: "application/json",
        },
      }),
    }
  );

  if (!resp.ok) {
    const detail = await resp.text().catch(() => "");
    throw new Error(`Gemini API error (${resp.status}): ${detail.slice(0, 240)}`);
  }

  const data = await resp.json();
  const raw = data.candidates?.[0]?.content?.parts?.[0]?.text || "";
  const cleaned = raw.replace(/```json\s*/gi, "").replace(/```\s*/g, "").trim();
  const match = cleaned.match(/\{[\s\S]*\}/);
  if (!match) throw new Error("Invalid JSON returned by AI examiner");
  return JSON.parse(match[0]);
}

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunk = 8192;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function isBlockedHost(hostname: string): boolean {
  const h = hostname.toLowerCase();
  if (h === "localhost" || h === "::1" || h.endsWith(".local") || h.endsWith(".internal")) return true;
  if (/^127\./.test(h) || /^10\./.test(h) || /^192\.168\./.test(h) || /^169\.254\./.test(h)) return true;
  if (/^172\.(1[6-9]|2\d|3[0-1])\./.test(h)) return true;
  return false;
}

async function callGeminiVisionJson(
  systemPrompt: string,
  userPrompt: string,
  base64Data: string,
  mimeType: string
) {
  const GEMINI_API_KEY = Deno.env.get("GEMINI_API_KEY");
  if (!GEMINI_API_KEY) throw new Error("GEMINI_API_KEY is not configured");

  const resp = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${GEMINI_API_KEY}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemPrompt }] },
        contents: [
          {
            role: "user",
            parts: [
              { text: userPrompt },
              { inlineData: { mimeType, data: base64Data } },
            ],
          },
        ],
        generationConfig: {
          temperature: 0.2,
          maxOutputTokens: 4096,
          responseMimeType: "application/json",
        },
      }),
    }
  );

  if (!resp.ok) {
    const detail = await resp.text().catch(() => "");
    throw new Error(`Gemini Vision API error (${resp.status}): ${detail.slice(0, 240)}`);
  }

  const data = await resp.json();
  const raw = data.candidates?.[0]?.content?.parts?.[0]?.text || "";
  const cleaned = raw.replace(/```json\s*/gi, "").replace(/```\s*/g, "").trim();
  const match = cleaned.match(/\{[\s\S]*\}/);
  if (!match) throw new Error("Invalid JSON returned by AI Vision analyzer");
  return JSON.parse(match[0]);
}

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const authHeader = req.headers.get("Authorization") || "";
    const token = authHeader.replace(/^Bearer\s+/i, "").trim();
    if (!token) {
      return new Response(JSON.stringify({ error: "Missing authorization token" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const adminClient = createClient(supabaseUrl, serviceKey);

    const { data: userData, error: userErr } = await adminClient.auth.getUser(token);
    if (userErr || !userData?.user) {
      return new Response(JSON.stringify({ error: "Invalid session" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    const userId = userData.user.id;

    const body = await req.json();
    const { action } = body;

    // ─── ACTION A: AI EXAM DRAFT GENERATOR (EDUCATORS/ADMINS ONLY) ─────────
    if (action === "generate_exam_draft") {
      const { data: isEd } = await adminClient.rpc("is_clinical_educator", { _user_id: userId });
      if (!isEd) {
        return new Response(JSON.stringify({ error: "Educator or admin privileges required" }), {
          status: 403,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      const { subject, topic, learningObjectives, examType, numStations, difficulty, referenceMaterial, title } = body;
      const count = Math.max(1, Math.min(Number(numStations) || 4, 15));

      const systemPrompt = `You are a senior medical school examination committee chair. Generate a draft ${examType || "steeplechase"} practical examination in JSON format.
CRITICAL QUALITY & SAFETY RULES:
1. All medical content must be accurate, evidence-based, and suitable for undergraduate/clinical medical education.
2. Never fabricate patient identities; use realistic fictional clinical scenarios.
3. Return ONLY valid JSON matching this schema:
{
  "title": "string",
  "description": "string",
  "stations": [
    {
      "title": "string",
      "topic": "string",
      "difficulty": "easy" | "medium" | "hard",
      "duration_seconds": 60,
      "candidate_instructions": "string",
      "question_prompt": "string",
      "question_format": "mcq" | "short_answer" | "multiple_response" | "numerical" | "clinical_interpretation",
      "options": ["string"],
      "correct_answer": { "selectedIndex": 0, "text": "string", "aliases": ["string"] },
      "explanation": "string",
      "model_answer": "string",
      "max_marks": 10
    }
  ]
}`;

      const userPrompt = `Create ${count} draft ${examType || "steeplechase"} stations.
Title hint: ${title || `${subject} - ${topic || "Practical"}`}
Subject: ${subject}
Topic: ${topic || "General"}
Difficulty: ${difficulty || "medium"}
Learning Objectives: ${learningObjectives || "Core practical identification and clinical reasoning"}
Reference Material: ${String(referenceMaterial || "").slice(0, 6000)}`;

      const generated = await callGeminiJson(systemPrompt, userPrompt);

      // Save as UNPUBLISHED DRAFT requiring educator approval!
      const { data: tpl, error: tplErr } = await adminClient
        .from("clinical_exam_templates")
        .insert({
          title: generated.title || title || `${subject} Draft Practical`,
          description: generated.description || "AI-assisted draft awaiting educator review",
          exam_type: examType || "steeplechase",
          subject: subject || "Gross Anatomy",
          topic: topic || null,
          difficulty: difficulty || "medium",
          total_stations: (generated.stations || []).length,
          default_station_seconds: examType === "osce" ? 420 : 60,
          total_duration_seconds: (generated.stations || []).length * (examType === "osce" ? 420 : 60),
          is_published: false,
          is_ai_generated: true,
          approval_status: "pending_review",
          created_by: userId,
        })
        .select()
        .single();

      if (tplErr || !tpl) throw new Error(tplErr?.message || "Failed to save draft template");

      const stations = Array.isArray(generated.stations) ? generated.stations : [];
      for (let i = 0; i < stations.length; i++) {
        const st = stations[i];
        const { data: stRow, error: stErr } = await adminClient
          .from("clinical_exam_stations")
          .insert({
            template_id: tpl.id,
            station_order: i + 1,
            station_type: examType === "mock_exam" ? "steeplechase" : (examType || "steeplechase"),
            title: st.title || `Station ${i + 1}`,
            subject: subject || "Gross Anatomy",
            topic: st.topic || topic || null,
            difficulty: st.difficulty || difficulty || "medium",
            duration_seconds: Number(st.duration_seconds) || 60,
            candidate_instructions: st.candidate_instructions || "",
            question_prompt: st.question_prompt || "Identify the structure or clinical finding.",
            question_format: st.question_format || "mcq",
            options: Array.isArray(st.options) ? st.options : [],
            max_marks: Number(st.max_marks) || 10,
            is_published: false,
            is_ai_generated: true,
            approval_status: "pending_review",
            created_by: userId,
          })
          .select()
          .single();

        if (!stErr && stRow) {
          await adminClient.from("clinical_station_answer_keys").insert({
            station_id: stRow.id,
            correct_answer: st.correct_answer || {},
            explanation: st.explanation || "",
            model_answer: st.model_answer || "",
          });
        }
      }

      await adminClient.from("clinical_audit_logs").insert({
        actor_id: userId,
        action: "ai_generate_exam_draft",
        entity_type: "clinical_exam_templates",
        entity_id: tpl.id,
        details: { station_count: stations.length, subject, topic },
      });

      return new Response(JSON.stringify({ template: tpl, stationsCount: stations.length }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // ─── ACTION B: PRELIMINARY PROCEDURE NOTES REVIEW ─────────────────────
    if (action === "review_procedure_notes") {
      const { submissionId, procedureName, checklistSelfEval, notes } = body;
      const systemPrompt = `You are a clinical skills instructor reviewing a student's self-reported procedural checklist and reflection notes.
IMPORTANT: You cannot see physical technique directly from text/uninspected video. Clearly state what can and cannot be verified, highlight safety steps, and give constructive feedback. Never certify real-world clinical competence.
Return ONLY JSON:
{
  "summary": "string",
  "strengths": ["string"],
  "safety_reminders": ["string"],
  "requires_human_video_review": true
}`;
      const evalJson = await callGeminiJson(
        systemPrompt,
        `Procedure: ${procedureName}\nChecklist completed: ${JSON.stringify(checklistSelfEval)}\nStudent notes: ${notes || "None"}`
      );

      if (submissionId) {
        await adminClient
          .from("clinical_skill_submissions")
          .update({
            status: "ai_prechecked",
            ai_preliminary_observations: evalJson,
            updated_at: new Date().toISOString(),
          })
          .eq("id", submissionId)
          .eq("user_id", userId);
      }

      return new Response(JSON.stringify({ observations: evalJson }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // ─── ACTION B2: CONTROLLED EXTERNAL IMAGE URL IMPORT ──────────────────
    if (action === "import_external_image") {
      const {
        url,
        title,
        modality,
        anatomicalRegion,
        anatomicalTopic,
        linkedModelKey,
        copyrightOwner,
        licenseType,
        attributionText,
        intendedUse,
        redistributionPermitted,
        privacyConfirmed,
        visibility,
      } = body;

      if (!url || typeof url !== "string") {
        throw new Error("A valid HTTPS image URL is required.");
      }
      const parsedUrl = new URL(url.trim());
      if (parsedUrl.protocol !== "https:") {
        throw new Error("Only secure https:// image URLs are permitted.");
      }
      if (isBlockedHost(parsedUrl.hostname)) {
        throw new Error("Target host is restricted.");
      }

      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 12000);
      const imgResp = await fetch(parsedUrl.toString(), {
        signal: controller.signal,
        headers: { "User-Agent": "StemGeniusClinicalImporter/1.0" },
      });
      clearTimeout(timeout);

      if (!imgResp.ok) {
        throw new Error(`Remote image fetch failed with status ${imgResp.status}`);
      }
      const contentType = (imgResp.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
      if (!["image/jpeg", "image/jpg", "image/png", "image/webp"].includes(contentType)) {
        throw new Error(`Unsupported remote content-type (${contentType}). Only JPG, PNG, and WebP are accepted.`);
      }

      const buf = new Uint8Array(await imgResp.arrayBuffer());
      if (buf.byteLength > 12 * 1024 * 1024) {
        throw new Error("Remote image exceeds the 12 MB limit.");
      }

      const ext = contentType === "image/png" ? "png" : contentType === "image/webp" ? "webp" : "jpg";
      const storagePath = `user-images/${userId}/${crypto.randomUUID()}.${ext}`;
      const { error: upErr } = await adminClient.storage
        .from("clinical-lab-media")
        .upload(storagePath, buf, { contentType, upsert: false });
      if (upErr) throw upErr;

      const { data: isEd } = await adminClient.rpc("is_clinical_educator", { _user_id: userId });
      const reqVis = visibility || "private";
      const safeVisibility = isEd
        ? reqVis
        : reqVis === "community_approved" || reqVis === "institutional"
          ? "shared_review"
          : reqVis;
      const safeApproval = safeVisibility === "shared_review" ? "pending_review" : "private";

      const { data: asset, error: insErr } = await adminClient
        .from("clinical_image_assets")
        .insert({
          title: String(title || "Imported Anatomical Image").trim(),
          modality: modality || "gross_anatomy",
          anatomical_region: anatomicalRegion || "Other",
          anatomical_topic: anatomicalTopic || null,
          linked_model_key: linkedModelKey || null,
          source_type: "external_url",
          external_source_url: parsedUrl.toString(),
          storage_bucket: "clinical-lab-media",
          storage_path: storagePath,
          mime_type: contentType,
          file_size_bytes: buf.byteLength,
          copyright_owner: copyrightOwner || null,
          license_type: licenseType || "private_study",
          attribution_text: attributionText || null,
          permission_status: ["cc_by_4", "cc_by_sa_4", "cc0_public_domain"].includes(licenseType)
            ? "open_license"
            : licenseType === "private_study"
              ? "private_only"
              : "permission_declared",
          intended_use: intendedUse || "personal_steeplechase",
          redistribution_permitted: Boolean(redistributionPermitted),
          privacy_confirmed: Boolean(privacyConfirmed),
          metadata_stripped: false,
          visibility: safeVisibility,
          approval_status: safeApproval,
          uploaded_by: userId,
        })
        .select("*")
        .single();
      if (insErr) throw insErr;

      return new Response(JSON.stringify({ asset }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // ─── ACTION B3: AI-ASSISTED IMAGE QUESTION GENERATION (DRAFT ONLY) ─────
    if (action === "analyze_clinical_image") {
      const { imageAssetId, imageUrl, imageBase64, mimeType, subject, topic, modality } = body;

      let resolvedBase64 = typeof imageBase64 === "string" ? imageBase64 : "";
      let resolvedMime = typeof mimeType === "string" ? mimeType : "image/jpeg";

      if (!resolvedBase64 && imageAssetId) {
        const { data: assetRow } = await adminClient
          .from("clinical_image_assets")
          .select("*")
          .eq("id", imageAssetId)
          .single();

        if (!assetRow) throw new Error("Image asset not found");
        const { data: isEd } = await adminClient.rpc("is_clinical_educator", { _user_id: userId });
        const canAccess =
          assetRow.uploaded_by === userId ||
          Boolean(isEd) ||
          (["community_approved", "institutional"].includes(assetRow.visibility) &&
            assetRow.approval_status === "approved");
        if (!canAccess) {
          return new Response(JSON.stringify({ error: "Access denied to this private image asset" }), {
            status: 403,
            headers: { ...corsHeaders, "Content-Type": "application/json" },
          });
        }

        if (assetRow.storage_path) {
          const { data: signed } = await adminClient.storage
            .from(assetRow.storage_bucket || "clinical-lab-media")
            .createSignedUrl(assetRow.storage_path, 120);
          if (signed?.signedUrl) {
            const dl = await fetch(signed.signedUrl);
            if (dl.ok) {
              resolvedMime = dl.headers.get("content-type")?.split(";")[0] || assetRow.mime_type || "image/jpeg";
              resolvedBase64 = uint8ToBase64(new Uint8Array(await dl.arrayBuffer()));
            }
          }
        } else if (assetRow.external_source_url) {
          const dl = await fetch(assetRow.external_source_url, {
            headers: { "User-Agent": "StemGeniusVisionAnalyzer/1.0" },
          });
          if (dl.ok) {
            resolvedMime = dl.headers.get("content-type")?.split(";")[0] || "image/jpeg";
            resolvedBase64 = uint8ToBase64(new Uint8Array(await dl.arrayBuffer()));
          }
        }
      } else if (!resolvedBase64 && imageUrl && typeof imageUrl === "string") {
        const parsed = new URL(imageUrl);
        if (parsed.protocol === "https:" && !isBlockedHost(parsed.hostname)) {
          const dl = await fetch(parsed.toString());
          if (dl.ok) {
            resolvedMime = dl.headers.get("content-type")?.split(";")[0] || "image/jpeg";
            resolvedBase64 = uint8ToBase64(new Uint8Array(await dl.arrayBuffer()));
          }
        }
      }

      if (!resolvedBase64) {
        throw new Error("Could not load image pixels for AI visual inspection.");
      }

      const systemPrompt = `You are a cautious senior medical anatomy & clinical imaging educator preparing DRAFT practical examination questions from an uploaded medical image.
STRICT SAFETY & ACCURACY RULES:
1. Inspect ONLY what is genuinely visible in the image. NEVER fabricate structures, pathology, labels, or anatomical details that cannot be reliably seen.
2. Explicitly state uncertainty whenever image resolution, dissection plane, lighting, staining contrast, or orientation makes identification ambiguous.
3. All outputs are UNPUBLISHED DRAFTS requiring educator verification before student examination use.
4. Return ONLY valid JSON matching:
{
  "suggested_region": "string",
  "suggested_modality": "cadaveric_dissection" | "specimen_photo" | "gross_anatomy" | "histology" | "pathology" | "radiology_cxr" | "radiology_mri" | "ecg" | "other",
  "image_quality_note": "string",
  "uncertainty_level": "low" | "moderate" | "high",
  "uncertainty_warnings": ["string"],
  "visible_structures": [
    { "name": "string", "confidence": "low" | "moderate" | "high", "rationale": "string" }
  ],
  "suggested_pins": [
    {
      "label": "Pin A",
      "structure_name": "string",
      "x": 50,
      "y": 50,
      "confidence": "low" | "moderate" | "high",
      "question_prompt": "string",
      "suggested_answer": "string"
    }
  ],
  "draft_questions": [
    {
      "prompt": "string",
      "format": "short_answer" | "mcq",
      "difficulty": "easy" | "medium" | "hard",
      "options": ["string"],
      "suggested_answer": "string",
      "explanation": "string",
      "suggested_marks": 2
    }
  ],
  "suggested_rubric_criteria": ["string"],
  "disclaimer": "AI-generated draft only — must be verified by a qualified medical educator before examination publishing."
}`;

      const userPrompt = `Context metadata (may be partial):
Subject: ${subject || "Anatomy / Clinical Medicine"}
Topic: ${topic || "Unspecified"}
Reported Modality: ${modality || "Unknown"}
Generate up to 3 high-yield draft questions with answer keys, explanations, approximate normalized (0-100) x/y suggested pin coordinates if structures are clearly identifiable, and explicit uncertainty notes where applicable.`;

      const analysis = await callGeminiVisionJson(systemPrompt, userPrompt, resolvedBase64, resolvedMime);
      analysis.analyzed_at = new Date().toISOString();

      if (imageAssetId) {
        await adminClient
          .from("clinical_image_assets")
          .update({ ai_analysis_draft: analysis, updated_at: new Date().toISOString() })
          .eq("id", imageAssetId);
      }

      return new Response(JSON.stringify({ analysis }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // ─── ACTION B4: ARENA MULTIPLAYER VIVA ADVISORY SCORING ───────────────
    if (action === "score_arena_viva_advisory") {
      const { roomId, stationId, candidateUserId, transcript } = body;
      if (!roomId || !stationId || !candidateUserId) {
        return new Response(JSON.stringify({ error: "roomId, stationId, candidateUserId required" }), {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      const { data: isHost } = await adminClient.rpc("is_arena_host", { p_room_id: roomId, p_uid: userId });
      if (!isHost && userId !== candidateUserId) {
        return new Response(JSON.stringify({ error: "Forbidden" }), {
          status: 403,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      const [{ data: station }, { data: ak }] = await Promise.all([
        adminClient.from("clinical_exam_stations").select("*").eq("id", stationId).single(),
        adminClient.from("clinical_station_answer_keys").select("*").eq("station_id", stationId).maybeSingle(),
      ]);
      if (!station) throw new Error("Station not found");

      const maxMarks = Number(station.max_marks || 10);
      const advisoryPrompt = `You are an impartial medical Viva Voce Examiner advisor.
Analyze the candidate's ACTUAL spoken/written transcript ONLY against the examiner rubric and expected answer.
Your assessment is strictly advisory; the human examiner retains final scoring authority.
Return ONLY valid JSON:
{
  "rubric_scores": {
    "knowledge_accuracy": number (0-2),
    "completeness": number (0-2),
    "clinical_reasoning": number (0-2),
    "communication": number (0-2),
    "relevance": number (0-2)
  },
  "suggested_score": number (0 to ${maxMarks}),
  "key_concepts_mentioned": ["string"],
  "missing_concepts": ["string"],
  "suggested_follow_up": "string",
  "advisory_feedback": "string",
  "disclaimer": "AI advisory only — examiner holds final grading authority."
}`;
      const advisory = await callGeminiJson(
        advisoryPrompt,
        `Question: ${station.question_prompt}\nExpected / Model Answer: ${ak?.model_answer || ak?.explanation || "Standard medical curriculum knowledge"}\nCandidate Transcript: ${transcript || "(Empty response)"}`
      );
      return new Response(JSON.stringify({ advisory }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // ─── ACTION B5: AI ARENA QUESTION DRAFT HELPER FOR ANY HOST ───────────
    if (action === "generate_arena_questions") {
      const { subject, topic, examMode, count, difficulty } = body;
      const qCount = Math.max(1, Math.min(Number(count) || 3, 10));
      const draftSys = `You are a medical education faculty author creating LIVE multiplayer ${examMode || "steeplechase"} questions.
Return ONLY valid JSON:
{
  "questions": [
    {
      "title": "string",
      "question_prompt": "string",
      "question_format": "mcq" | "short_answer",
      "options": ["string", "string", "string", "string"],
      "selectedIndex": 0,
      "answer_text": "string",
      "explanation": "string",
      "learning_objectives": "string",
      "difficulty": "easy" | "medium" | "hard",
      "duration_seconds": 45,
      "max_marks": 10
    }
  ]
}`;
      const resJson = await callGeminiJson(
        draftSys,
        `Create ${qCount} high-yield ${examMode || "steeplechase"} questions for Subject: ${subject || "Anatomy"}, Topic: ${topic || "General"}, Difficulty: ${difficulty || "medium"}.`
      );
      return new Response(JSON.stringify(resJson), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // ─── ACTION C: OSCE / VIVA AI EXAMINER GRADING ENGINE ───────────────────
    const { attemptId, stationId, studentSummary } = body;
    if (!attemptId || !stationId) {
      return new Response(JSON.stringify({ error: "attemptId and stationId are required" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const { data: attempt } = await adminClient
      .from("clinical_exam_attempts")
      .select("*")
      .eq("id", attemptId)
      .single();

    if (!attempt || attempt.user_id !== userId) {
      return new Response(JSON.stringify({ error: "Attempt not found or unauthorized" }), {
        status: 403,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const [{ data: station }, { data: respRow }, { data: rubrics }, { data: answerKey }] = await Promise.all([
      adminClient.from("clinical_exam_stations").select("*").eq("id", stationId).single(),
      adminClient
        .from("clinical_station_responses")
        .select("*")
        .eq("attempt_id", attemptId)
        .eq("station_id", stationId)
        .maybeSingle(),
      adminClient
        .from("clinical_assessment_rubrics")
        .select("*")
        .eq("station_id", stationId)
        .order("display_order", { ascending: true }),
      adminClient
        .from("clinical_station_answer_keys")
        .select("*")
        .eq("station_id", stationId)
        .maybeSingle(),
    ]);

    if (!station) {
      return new Response(JSON.stringify({ error: "Station not found" }), {
        status: 404,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const history = Array.isArray(respRow?.conversation_history) ? respRow.conversation_history : [];
    const studentTurns = history.filter((t: any) => t.role === "student");
    const studentTextAll = studentTurns.map((t: any) => t.text).join("\n");

    // 1. Deterministic baseline checks
    const deterministicChecks = {
      has_conversation: studentTurns.length > 0,
      turn_count: studentTurns.length,
      greeted_or_introduced: /\b(hello|hi|good morning|good afternoon|dr\.|doctor|medical student|my name|introduce)\b/i.test(
        studentTurns[0]?.text || ""
      ),
      checked_allergies: /\b(allerg|nkda|reactions? to medication|react to any)\b/i.test(studentTextAll),
      checked_medications: /\b(medic|tablet|pill|drug|prescription|taking anything|inhaler)\b/i.test(studentTextAll),
      closed_encounter: /\b(thank|any questions|next step|summarise|summary|explain|plan)\b/i.test(
        studentTurns.slice(-2).map((t: any) => t.text).join(" ")
      ),
    };

    if (studentTurns.length === 0 && !studentSummary) {
      const zeroFeedback = {
        confidence: 1,
        flagged_for_review: false,
        objective_summary: "No student conversation or clinical summary was recorded.",
        strengths: [],
        omitted_questions: (rubrics || []).map((r: any) => r.criterion_text),
        communication_feedback: "No interaction took place.",
        clinical_reasoning_feedback: "Unable to assess reasoning without student input.",
        suggested_improvements: ["Begin by introducing yourself, confirming patient identity, and exploring the presenting complaint."],
        recommended_topics: [station.topic || station.subject],
        model_structure: answerKey?.model_answer || "",
      };

      await adminClient.from("clinical_station_responses").upsert(
        {
          attempt_id: attemptId,
          station_id: stationId,
          user_id: userId,
          station_index: Math.max(0, (attempt.station_ids || []).indexOf(stationId)),
          response_payload: { ...(respRow?.response_payload || {}), studentSummary: studentSummary || "" },
          score_awarded: 0,
          max_marks: station.max_marks || 100,
          is_correct: false,
          grading_status: "ai_graded",
          rubric_breakdown: (rubrics || []).map((r: any) => ({
            rubric_id: r.id,
            category: r.category,
            criterion_text: r.criterion_text,
            max_marks: r.max_marks,
            awarded_marks: 0,
            achieved: false,
            is_critical_safety: r.is_critical_safety,
            evidence: "No student questions recorded.",
          })),
          ai_feedback: zeroFeedback,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "attempt_id,station_id" }
      );

      return new Response(JSON.stringify({ score: 0, maxMarks: station.max_marks || 100, feedback: zeroFeedback }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const rubricList = (rubrics && rubrics.length > 0)
      ? rubrics
      : [
          { id: "r1", category: "Clinical Accuracy", criterion_text: "Demonstrates accurate medical knowledge and structured reasoning", max_marks: station.max_marks || 25, is_critical_safety: false },
        ];

    const systemPrompt = `You are an impartial senior medical OSCE / Viva Voce Examiner grading a candidate's ACTUAL transcript.

CRITICAL ANTI-HALLUCINATION & FAIRNESS RULES:
1. Evaluate ONLY what the student ACTUALLY asked or wrote in the transcript and summary. NEVER fabricate things the student did not say.
2. Evaluate SEMANTIC CLINICAL MEANING, NOT exact keyword matching (e.g., "Do you take any regular tablets?" equals asking medication history; "What brings you in?" explores presenting complaint).
3. Clearly distinguish objective rubric criteria met/missed from interpretive communication/reasoning commentary.
4. If the transcript is borderline, ambiguous, or a critical safety criterion is unclear, set "flagged_for_review": true and confidence < 0.7.
5. Award marks strictly within [0, criterion.max_marks].

Return ONLY valid JSON:
{
  "confidence": 0.0 to 1.0,
  "flagged_for_review": boolean,
  "flag_reason": "string or null",
  "rubric_scores": [
    {
      "rubric_id": "string",
      "awarded_marks": number,
      "achieved": boolean,
      "evidence": "Exact brief quote or factual note from the transcript, or 'Not addressed by candidate'"
    }
  ],
  "strengths": ["string"],
  "omitted_questions": ["string"],
  "communication_feedback": "string",
  "clinical_reasoning_feedback": "string",
  "suggested_improvements": ["string"],
  "recommended_topics": ["string"]
}`;

    const { data: stationMediaRows } = await adminClient
      .from("clinical_station_media")
      .select("id, title, media_category, reveal_timing")
      .eq("station_id", stationId);

    const revealedSet = new Set<string>(Array.isArray(respRow?.revealed_media_ids) ? respRow.revealed_media_ids : []);
    const revealedMediaSummary = (stationMediaRows || [])
      .filter((m: any) => m.reveal_timing === "immediate" || revealedSet.has(m.id))
      .map((m: any) => `${m.title} (${m.media_category}, ${m.reveal_timing})`)
      .join("; ");

    const transcriptText = history
      .map((t: any, i: number) => `${i + 1}. [${String(t.role).toUpperCase()}]: ${t.text}`)
      .join("\n");

    const userPrompt = `STATION: ${station.title} (${station.station_type})
SUBJECT/TOPIC: ${station.subject} - ${station.topic || ""}
CANDIDATE INSTRUCTIONS: ${station.candidate_instructions || ""}
REVEALED CLINICAL IMAGES AVAILABLE TO CANDIDATE: ${revealedMediaSummary || "None"}
EXAMINER NOTES: ${answerKey?.examiner_instructions || "Assess systematically."}
MODEL ANSWER: ${answerKey?.model_answer || ""}
DETERMINISTIC CHECKS: ${JSON.stringify(deterministicChecks)}

RUBRIC CRITERIA TO SCORE:
${JSON.stringify(rubricList.map((r: any) => ({ id: r.id, category: r.category, criterion_text: r.criterion_text, max_marks: r.max_marks, is_critical_safety: r.is_critical_safety })))}

ACTUAL ENCOUNTER TRANSCRIPT:
${transcriptText || "(No dialogue turns)"}

CANDIDATE'S WRITTEN SUMMARY / IMPRESSION:
${studentSummary || respRow?.response_payload?.studentSummary || "(None submitted)"}`;

    const aiEval = await callGeminiJson(systemPrompt, userPrompt);

    const breakdown = rubricList.map((r: any) => {
      const match = (aiEval.rubric_scores || []).find((s: any) => s.rubric_id === r.id);
      const rawMarks = Number(match?.awarded_marks ?? 0);
      const clamped = Math.max(0, Math.min(Number(r.max_marks), Number.isFinite(rawMarks) ? rawMarks : 0));
      return {
        rubric_id: r.id,
        category: r.category,
        criterion_text: r.criterion_text,
        max_marks: Number(r.max_marks),
        awarded_marks: Math.round(clamped * 10) / 10,
        achieved: Boolean(match?.achieved ?? clamped >= Number(r.max_marks) * 0.5),
        is_critical_safety: Boolean(r.is_critical_safety),
        evidence: match?.evidence || "Evaluated from transcript",
      };
    });

    const totalAwarded = Math.round(breakdown.reduce((acc: number, b: any) => acc + b.awarded_marks, 0) * 10) / 10;
    const totalMax = breakdown.reduce((acc: number, b: any) => acc + b.max_marks, 0) || Number(station.max_marks || 100);
    const flagged = Boolean(aiEval.flagged_for_review) || Number(aiEval.confidence ?? 0.85) < 0.7;

    const feedbackPayload = {
      confidence: Number(aiEval.confidence ?? 0.85),
      flagged_for_review: flagged,
      flag_reason: aiEval.flag_reason || null,
      deterministic_checks: deterministicChecks,
      strengths: Array.isArray(aiEval.strengths) ? aiEval.strengths : [],
      omitted_questions: Array.isArray(aiEval.omitted_questions) ? aiEval.omitted_questions : [],
      communication_feedback: aiEval.communication_feedback || "",
      clinical_reasoning_feedback: aiEval.clinical_reasoning_feedback || "",
      suggested_improvements: Array.isArray(aiEval.suggested_improvements) ? aiEval.suggested_improvements : [],
      recommended_topics: Array.isArray(aiEval.recommended_topics) ? aiEval.recommended_topics : [station.topic || station.subject],
      model_structure: answerKey?.model_answer || answerKey?.explanation || "",
    };

    await adminClient.from("clinical_station_responses").upsert(
      {
        attempt_id: attemptId,
        station_id: stationId,
        user_id: userId,
        station_index: Math.max(0, (attempt.station_ids || []).indexOf(stationId)),
        response_payload: { ...(respRow?.response_payload || {}), studentSummary: studentSummary || respRow?.response_payload?.studentSummary || "" },
        score_awarded: totalAwarded,
        max_marks: totalMax,
        is_correct: totalAwarded >= totalMax * 0.5,
        grading_status: flagged ? "flagged_for_review" : "ai_graded",
        rubric_breakdown: breakdown,
        ai_feedback: feedbackPayload,
        submitted_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      },
      { onConflict: "attempt_id,station_id" }
    );

    return new Response(
      JSON.stringify({
        score: totalAwarded,
        maxMarks: totalMax,
        grading_status: flagged ? "flagged_for_review" : "ai_graded",
        rubric_breakdown: breakdown,
        feedback: feedbackPayload,
      }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (err: any) {
    console.error("clinical-ai-examiner error:", err);
    return new Response(JSON.stringify({ error: err?.message || "Internal error" }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
