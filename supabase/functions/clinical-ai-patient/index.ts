import "https://deno.land/x/xhr@0.1.0/mod.ts";
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.7.1";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

interface TurnMessage {
  role: "student" | "patient" | "examiner" | "system";
  text: string;
  timestamp: string;
}

const PERSONALITY_BEHAVIOR: Record<string, string> = {
  cooperative:
    "You are calm, polite, and answer the medical student's questions directly and clearly.",
  anxious:
    "You are noticeably worried and anxious about your symptoms and what they might mean. You speak with mild urgency and appreciate reassurance and empathy, but do not volunteer unasked medical history.",
  confused:
    "You feel overwhelmed or slightly confused about medical terms and instructions. Ask clarifying questions when jargon is used, and express your misconceptions naturally until gently corrected.",
  reluctant:
    "You are somewhat guarded or embarrassed about certain lifestyle habits or non-adherence. Give brief answers initially and only disclose sensitive details if the student asks respectfully and specifically.",
  talkative:
    "You are chatty and warm, occasionally adding brief everyday context, while still waiting for the student to ask about specific medical history domains before revealing them.",
  communication_difficulty:
    "You speak slowly and occasionally struggle to find the exact medical words, describing sensations in simple everyday language.",
};

async function callGemini(systemPrompt: string, contents: Array<{ role: string; parts: Array<{ text: string }> }>) {
  const GEMINI_API_KEY = Deno.env.get("GEMINI_API_KEY");
  if (!GEMINI_API_KEY) throw new Error("GEMINI_API_KEY is not configured");

  const resp = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${GEMINI_API_KEY}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemPrompt }] },
        contents,
        generationConfig: { temperature: 0.4, maxOutputTokens: 1024 },
      }),
    }
  );

  if (!resp.ok) {
    const detail = await resp.text().catch(() => "");
    throw new Error(`Gemini API error (${resp.status}): ${detail.slice(0, 240)}`);
  }

  const data = await resp.json();
  const text = data.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!text) throw new Error("Empty response from AI model");
  return text.trim();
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
    const { action, attemptId, stationId, message, investigationId, vivaMode } = body;

    if (!attemptId || !stationId) {
      return new Response(JSON.stringify({ error: "attemptId and stationId are required" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Verify attempt ownership & active state
    const { data: attempt, error: attErr } = await adminClient
      .from("clinical_exam_attempts")
      .select("*")
      .eq("id", attemptId)
      .single();

    if (attErr || !attempt) {
      return new Response(JSON.stringify({ error: "Attempt not found" }), {
        status: 404,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    if (attempt.user_id !== userId) {
      return new Response(JSON.stringify({ error: "Forbidden" }), {
        status: 403,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    if (attempt.status !== "in_progress") {
      return new Response(JSON.stringify({ error: "Examination attempt is no longer in progress" }), {
        status: 409,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const { data: station } = await adminClient
      .from("clinical_exam_stations")
      .select("*")
      .eq("id", stationId)
      .single();

    if (!station) {
      return new Response(JSON.stringify({ error: "Station not found" }), {
        status: 404,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Ensure response row exists
    const stationIdx = Math.max(0, (attempt.station_ids || []).indexOf(stationId));
    const { data: existingResp } = await adminClient
      .from("clinical_station_responses")
      .select("*")
      .eq("attempt_id", attemptId)
      .eq("station_id", stationId)
      .maybeSingle();

    const history: TurnMessage[] = Array.isArray(existingResp?.conversation_history)
      ? existingResp.conversation_history
      : [];

    // ─── ACTION 1: CLINICAL CASE INVESTIGATION ORDER ───────────────────────
    if (action === "request_investigation") {
      if (!investigationId) {
        return new Response(JSON.stringify({ error: "investigationId required" }), {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      const { data: scenario } = await adminClient
        .from("clinical_case_scenarios")
        .select("*")
        .eq("station_id", stationId)
        .single();

      if (!scenario) {
        return new Response(JSON.stringify({ error: "Clinical case scenario not found" }), {
          status: 404,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      const catalog = Array.isArray(scenario.available_investigations)
        ? scenario.available_investigations
        : [];
      const inv = catalog.find((item: any) => item.id === investigationId);
      if (!inv) {
        return new Response(JSON.stringify({ error: "Investigation not found in case catalog" }), {
          status: 404,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      const existingRevealed: any[] = Array.isArray(existingResp?.revealed_investigations)
        ? existingResp.revealed_investigations
        : [];

      const already = existingRevealed.find((r: any) => r.id === investigationId);
      const updatedRevealed = already
        ? existingRevealed
        : [...existingRevealed, { ...inv, ordered_at: new Date().toISOString() }];

      await adminClient.from("clinical_station_responses").upsert(
        {
          attempt_id: attemptId,
          station_id: stationId,
          user_id: userId,
          station_index: stationIdx,
          revealed_investigations: updatedRevealed,
          max_marks: station.max_marks || 20,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "attempt_id,station_id" }
      );

      return new Response(
        JSON.stringify({ investigation: inv, revealed_investigations: updatedRevealed }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // ─── ACTION 2: VIVA VOCE ORAL EXAMINER TURN ────────────────────────────
    if (action === "viva_turn") {
      const { data: answerKey } = await adminClient
        .from("clinical_station_answer_keys")
        .select("model_answer, explanation, examiner_instructions")
        .eq("station_id", stationId)
        .maybeSingle();

      const seedQuestions: string[] = Array.isArray(station.clinical_data?.seedQuestions)
        ? station.clinical_data.seedQuestions
        : [];

      const isOpening = !message || String(message).trim() === "__START_VIVA__";
      const nowIso = new Date().toISOString();

      const workingHistory: TurnMessage[] = isOpening
        ? history
        : [...history, { role: "student", text: String(message).trim(), timestamp: nowIso }];

      const systemPrompt = `You are a senior medical school Viva Voce oral examiner examining a candidate on:
Subject: ${station.subject}
Topic: ${station.topic || station.title}
Difficulty: ${station.difficulty}
Viva Mode: ${vivaMode === "rapid_fire" ? "Rapid-fire (short crisp factual questions, move briskly)" : "Progressive questioning (build depth with targeted follow-ups)"}
Reference seed questions: ${JSON.stringify(seedQuestions)}
Reference model knowledge (DO NOT reveal answers prematurely during the exam unless giving brief acknowledgement before moving on): ${answerKey?.model_answer || ""} ${answerKey?.explanation || ""}

STRICT RULES:
1. Ask ONE clear, focused question at a time.
2. Briefly acknowledge the candidate's previous answer neutrally ("Thank you", "Noted", "Good—let's explore that further") WITHOUT giving away the entire answer key mid-exam.
3. Ask a relevant follow-up or advance to the next core concept based on what the student actually said.
4. Keep each examiner turn concise (1-3 sentences).
5. Stay strictly medically accurate.`;

      const geminiContents =
        workingHistory.length === 0
          ? [{ role: "user", parts: [{ text: "Start the Viva Voce examination with your first question." }] }]
          : workingHistory.map((m) => ({
              role: m.role === "student" ? "user" : "model",
              parts: [{ text: m.text }],
            }));

      const examinerReply = await callGemini(systemPrompt, geminiContents);
      const finalHistory: TurnMessage[] = [
        ...workingHistory,
        { role: "examiner", text: examinerReply, timestamp: new Date().toISOString() },
      ];

      await adminClient.from("clinical_station_responses").upsert(
        {
          attempt_id: attemptId,
          station_id: stationId,
          user_id: userId,
          station_index: stationIdx,
          conversation_history: finalHistory,
          response_payload: { ...(existingResp?.response_payload || {}), turnCount: finalHistory.length },
          max_marks: station.max_marks || 25,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "attempt_id,station_id" }
      );

      return new Response(
        JSON.stringify({ reply: examinerReply, conversation_history: finalHistory }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // ─── ACTION 3: OSCE SIMULATED PATIENT TURN (DEFAULT) ────────────────────
    if (!message || typeof message !== "string" || !message.trim()) {
      return new Response(JSON.stringify({ error: "message is required" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const { data: profile, error: profErr } = await adminClient
      .from("clinical_patient_profiles")
      .select("*")
      .eq("station_id", stationId)
      .single();

    if (profErr || !profile) {
      return new Response(JSON.stringify({ error: "Simulated patient profile not found" }), {
        status: 404,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const behaviorGuide = PERSONALITY_BEHAVIOR[profile.personality] || PERSONALITY_BEHAVIOR.cooperative;

    const systemPrompt = `You are roleplaying as a real patient in a medical school OSCE station.

PATIENT PROFILE (GROUND TRUTH - NEVER CONTRADICT OR INVENT NEW FACTS):
- Name: ${profile.patient_name}
- Age / Gender: ${profile.age} years old, ${profile.gender}
- Occupation: ${profile.occupation || "Not specified"}
- Presenting Complaint: ${profile.presenting_complaint}
- Demographics: ${JSON.stringify(profile.demographics)}
- Symptom History: ${JSON.stringify(profile.symptom_history)}
- Past Medical History: ${JSON.stringify(profile.past_medical_history)}
- Medications: ${JSON.stringify(profile.medication_history)}
- Allergies: ${JSON.stringify(profile.allergies)}
- Family History: ${JSON.stringify(profile.family_history)}
- Social History: ${JSON.stringify(profile.social_history)}
- Risk Factors: ${JSON.stringify(profile.risk_factors)}
- Conditional / Hidden Details (ONLY reveal if the student asks about that topic or shows empathy): ${JSON.stringify(profile.hidden_information)}

PERSONALITY & COMMUNICATION STYLE:
${behaviorGuide}

STRICT CLINICAL CONSISTENCY RULES:
1. Stay 100% consistent with the profile above. NEVER invent symptoms, diagnoses, medications, allergies, or family history not in the profile.
2. NEVER volunteer information the student has NOT asked about, except your opening complaint or natural brief emotional reactions.
3. If the student asks something unrelated or not in your profile, answer naturally as a patient (e.g. "No, I haven't had that" or "I'm not sure, doctor").
4. Speak in first person as the patient using everyday, non-jargon language (do not use medical diagnoses like "STEMI" or "SOCRATES" unless the patient profile explicitly mentions knowing a condition).
5. Keep replies realistic and conversational (1-4 sentences).`;

    const cleanMsg = message.trim();
    const workingHistory: TurnMessage[] = [
      ...history,
      { role: "student", text: cleanMsg, timestamp: new Date().toISOString() },
    ];

    const geminiContents = workingHistory.map((m) => ({
      role: m.role === "student" ? "user" : "model",
      parts: [{ text: m.text }],
    }));

    const patientReply = await callGemini(systemPrompt, geminiContents);
    const finalHistory: TurnMessage[] = [
      ...workingHistory,
      { role: "patient", text: patientReply, timestamp: new Date().toISOString() },
    ];

    await adminClient.from("clinical_station_responses").upsert(
      {
        attempt_id: attemptId,
        station_id: stationId,
        user_id: userId,
        station_index: stationIdx,
        conversation_history: finalHistory,
        response_payload: { ...(existingResp?.response_payload || {}), messageCount: finalHistory.length },
        max_marks: station.max_marks || 100,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "attempt_id,station_id" }
    );

    return new Response(
      JSON.stringify({
        reply: patientReply,
        voice_id: profile.voice_id || "zainab",
        conversation_history: finalHistory,
      }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (err: any) {
    console.error("clinical-ai-patient error:", err);
    return new Response(JSON.stringify({ error: err?.message || "Internal error" }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
