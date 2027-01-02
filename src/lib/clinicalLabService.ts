import { supabase } from "@/integrations/supabase/client";
import { isClinicalPracticalEligibleSubject } from "./academicTaxonomy";
import {
  ClinicalAttemptBundle,
  ClinicalCaseInvestigationItem,
  ClinicalCorrectAnswerPayload,
  ClinicalExamMode,
  ClinicalExamParticipant,
  ClinicalExamRoom,
  ClinicalExamType,
  ClinicalMatchingOptions,
  ClinicalRubricEvaluation,
  ClinicalSkillSubmission,
  ClinicalStationMedia,
  ClinicalStudentAnalytics,
  ClinicalTemplate,
  ConversationTurn,
  ImageCropRect,
  ImagePinAnnotation,
  OsceMediaRevealTiming,
  PatientPersonality,
  RubricBreakdownItem,
  StationSubAnswer,
  StationSubQuestion,
} from "@/types/clinicalLab";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

export function getClinicalErrorMessage(err: unknown, fallback = "Unexpected error"): string {
  if (err instanceof Error && err.message) return err.message;
  if (typeof err === "string" && err) return err;
  return fallback;
}

export async function speakClinicalText(text: string, voiceId = "zainab"): Promise<void> {
  if (!text?.trim()) return;
  try {
    const { data, error } = await supabase.functions.invoke("text-to-speech", {
      body: { text: text.slice(0, 1200), voice: voiceId },
    });
    if (!error && data?.audioContent) {
      const audio = new Audio(`data:audio/mp3;base64,${data.audioContent}`);
      await audio.play();
      return;
    }
  } catch {
    // Fall back to browser speech synthesis below
  }

  if (typeof window !== "undefined" && "speechSynthesis" in window) {
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.rate = 0.98;
    window.speechSynthesis.speak(utterance);
  }
}

export async function checkIsClinicalEducator(): Promise<boolean> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return false;
  const { data, error } = await db.rpc("is_clinical_educator", { _user_id: user.id });
  if (error) return false;
  return Boolean(data);
}

export async function checkIsClinicalAdmin(): Promise<boolean> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return false;
  const { data, error } = await db.rpc("is_clinical_admin", { _user_id: user.id });
  if (error) return false;
  return Boolean(data);
}

export async function fetchActiveInProgressAttempt(userId: string): Promise<{
  id: string;
  title: string;
  exam_type: ClinicalExamType;
  expires_at: string;
} | null> {
  const { data } = await db
    .from("clinical_exam_attempts")
    .select("id, title, exam_type, expires_at")
    .eq("user_id", userId)
    .eq("status", "in_progress")
    .gt("expires_at", new Date().toISOString())
    .order("started_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  return data || null;
}

export async function fetchPublishedTemplates(examType?: ClinicalExamType): Promise<ClinicalTemplate[]> {
  let query = db
    .from("clinical_exam_templates")
    .select("*")
    .eq("is_published", true)
    .eq("approval_status", "approved")
    .order("created_at", { ascending: false });

  if (examType) {
    query = query.eq("exam_type", examType);
  }

  const { data, error } = await query;
  if (error) {
    console.error("fetchPublishedTemplates error:", error);
    return [];
  }
  return (data || []) as ClinicalTemplate[];
}

export async function fetchEducatorTemplates(): Promise<ClinicalTemplate[]> {
  const { data, error } = await db
    .from("clinical_exam_templates")
    .select("*")
    .order("updated_at", { ascending: false });

  if (error) {
    console.error("fetchEducatorTemplates error:", error);
    return [];
  }
  return (data || []) as ClinicalTemplate[];
}

export async function fetchAvailableSubjectsAndTopics(): Promise<{
  subjects: string[];
  topicsBySubject: Record<string, string[]>;
}> {
  const { data } = await db
    .from("clinical_exam_stations")
    .select("subject, topic")
    .eq("is_published", true)
    .eq("approval_status", "approved");

  const subjectsSet = new Set<string>();
  const topicsBySubject: Record<string, Set<string>> = {};

  ((data || []) as Array<{ subject?: string; topic?: string }>).forEach((row) => {
    if (!row.subject) return;
    if (!isClinicalPracticalEligibleSubject(row.subject)) return;
    subjectsSet.add(row.subject);
    if (!topicsBySubject[row.subject]) topicsBySubject[row.subject] = new Set<string>();
    if (row.topic) topicsBySubject[row.subject].add(row.topic);
  });

  const mapped: Record<string, string[]> = {};
  Object.entries(topicsBySubject).forEach(([k, v]) => {
    mapped[k] = Array.from(v).sort();
  });

  // Sort with Anatomy / Human Anatomy prioritised at the top
  const sortedSubjects = Array.from(subjectsSet).sort((a, b) => {
    const aIsAnat = a.toLowerCase().includes("anatomy") ? 0 : 1;
    const bIsAnat = b.toLowerCase().includes("anatomy") ? 0 : 1;
    if (aIsAnat !== bIsAnat) return aIsAnat - bIsAnat;
    return a.localeCompare(b);
  });

  return {
    subjects: sortedSubjects,
    topicsBySubject: mapped,
  };
}

export interface StartClinicalAttemptParams {
  templateId?: string | null;
  roomId?: string | null;
  examType?: ClinicalExamType;
  mode?: ClinicalExamMode;
  subject?: string;
  topic?: string;
  difficulty?: string;
  stationCount?: number;
  stationSeconds?: number;
  allowRevisit?: boolean | null;
  revealAnswersAfter?: boolean | null;
}

export async function startClinicalExamAttempt(
  params: StartClinicalAttemptParams
): Promise<ClinicalAttemptBundle> {
  const { data, error } = await db.rpc("start_clinical_exam_attempt", {
    p_template_id: params.templateId ?? null,
    p_room_id: params.roomId ?? null,
    p_exam_type: params.examType ?? "steeplechase",
    p_mode: params.mode ?? "practice",
    p_subject: params.subject ?? null,
    p_topic: params.topic ?? null,
    p_difficulty: params.difficulty ?? null,
    p_station_count: params.stationCount ?? 10,
    p_station_seconds: params.stationSeconds ?? 60,
    p_allow_revisit: params.allowRevisit ?? null,
    p_reveal_answers_after: params.revealAnswersAfter ?? null,
  });

  if (error) throw new Error(error.message || "Failed to start clinical examination");
  return data as ClinicalAttemptBundle;
}

export async function recoverClinicalAttempt(attemptId: string): Promise<ClinicalAttemptBundle> {
  const { data, error } = await db.rpc("get_clinical_attempt_state", {
    p_attempt_id: attemptId,
  });
  if (error) throw new Error(error.message || "Failed to load exam attempt");
  return data as ClinicalAttemptBundle;
}

export async function revealOsceStationMedia(params: {
  attemptId: string;
  stationId: string;
  mediaId?: string | null;
  requestText?: string | null;
}): Promise<ClinicalStationMedia[]> {
  const { data, error } = await db.rpc("reveal_osce_station_media", {
    p_attempt_id: params.attemptId,
    p_station_id: params.stationId,
    p_media_id: params.mediaId ?? null,
    p_request_text: params.requestText ?? null,
  });
  if (error) throw new Error(error.message || "Failed to check or reveal OSCE station media");
  return (data || []) as ClinicalStationMedia[];
}

export async function saveClinicalStationResponse(params: {
  attemptId: string;
  stationId: string;
  stationIndex: number;
  responsePayload: Record<string, unknown>;
  timeSpentSeconds?: number;
  nextStationIndex?: number | null;
}): Promise<void> {
  const { error } = await db.rpc("save_clinical_station_response", {
    p_attempt_id: params.attemptId,
    p_station_id: params.stationId,
    p_station_index: params.stationIndex,
    p_response_payload: params.responsePayload,
    p_time_spent_seconds: params.timeSpentSeconds ?? 0,
    p_next_station_index: params.nextStationIndex ?? null,
  });
  if (error) throw new Error(error.message || "Failed to save response");
}

export async function submitClinicalExamAttempt(attemptId: string): Promise<ClinicalAttemptBundle> {
  const { data, error } = await db.rpc("submit_clinical_exam_attempt", {
    p_attempt_id: attemptId,
  });
  if (error) throw new Error(error.message || "Failed to submit clinical examination");
  return data as ClinicalAttemptBundle;
}

export async function sendOSCEPatientMessage(params: {
  attemptId: string;
  stationId: string;
  message: string;
}): Promise<{ reply: string; voice_id: string; conversation_history: ConversationTurn[] }> {
  const { data, error } = await supabase.functions.invoke("clinical-ai-patient", {
    body: {
      action: "osce_turn",
      attemptId: params.attemptId,
      stationId: params.stationId,
      message: params.message,
    },
  });
  if (error) throw new Error(error.message || "Simulated patient request failed");
  if (data?.error) throw new Error(data.error);
  return data;
}

export async function sendVivaTurn(params: {
  attemptId: string;
  stationId: string;
  message: string;
  vivaMode?: "progressive" | "rapid_fire";
}): Promise<{ reply: string; conversation_history: ConversationTurn[] }> {
  const { data, error } = await supabase.functions.invoke("clinical-ai-patient", {
    body: {
      action: "viva_turn",
      attemptId: params.attemptId,
      stationId: params.stationId,
      message: params.message,
      vivaMode: params.vivaMode || "progressive",
    },
  });
  if (error) throw new Error(error.message || "Viva examiner request failed");
  if (data?.error) throw new Error(data.error);
  return data;
}

export async function requestCaseInvestigation(params: {
  attemptId: string;
  stationId: string;
  investigationId: string;
}): Promise<{
  investigation: ClinicalCaseInvestigationItem;
  revealed_investigations: ClinicalCaseInvestigationItem[];
}> {
  const { data, error } = await supabase.functions.invoke("clinical-ai-patient", {
    body: {
      action: "request_investigation",
      attemptId: params.attemptId,
      stationId: params.stationId,
      investigationId: params.investigationId,
    },
  });
  if (error) throw new Error(error.message || "Failed to order investigation");
  if (data?.error) throw new Error(data.error);
  return data;
}

export async function evaluateOSCEOrVivaWithAI(params: {
  attemptId: string;
  stationId: string;
  studentSummary?: string;
}): Promise<{
  score: number;
  maxMarks: number;
  grading_status: string;
  rubric_breakdown: RubricBreakdownItem[];
  feedback: Record<string, unknown>;
}> {
  const { data, error } = await supabase.functions.invoke("clinical-ai-examiner", {
    body: {
      action: "grade_encounter",
      attemptId: params.attemptId,
      stationId: params.stationId,
      studentSummary: params.studentSummary || "",
    },
  });
  if (error) throw new Error(error.message || "AI examiner grading failed");
  if (data?.error) throw new Error(data.error);
  return data;
}

export async function fetchStudentClinicalAnalytics(): Promise<ClinicalStudentAnalytics> {
  const { data, error } = await db.rpc("get_clinical_student_analytics");
  if (error) throw new Error(error.message || "Failed to load analytics");
  return data as ClinicalStudentAnalytics;
}

export async function fetchMySkillSubmissions(): Promise<ClinicalSkillSubmission[]> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return [];
  const { data, error } = await db
    .from("clinical_skill_submissions")
    .select("*")
    .eq("user_id", user.id)
    .order("created_at", { ascending: false });
  if (error) return [];
  return (data || []) as ClinicalSkillSubmission[];
}

export async function submitProceduralSkill(params: {
  procedureKey: string;
  procedureName: string;
  checklistSelfEval: Array<{ step: string; completed: boolean }>;
  notes?: string;
  videoFile?: File | null;
}): Promise<ClinicalSkillSubmission> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error("Sign in required");

  let storagePath: string | null = null;
  let signedUrl: string | null = null;

  if (params.videoFile) {
    const ext = params.videoFile.name.split(".").pop() || "webm";
    storagePath = `procedure-submissions/${user.id}/${Date.now()}-${params.procedureKey}.${ext}`;
    const { error: upErr } = await supabase.storage
      .from("clinical-lab-media")
      .upload(storagePath, params.videoFile, { upsert: false });
    if (upErr) throw new Error(`Video upload failed: ${upErr.message}`);

    const { data: urlData } = await supabase.storage
      .from("clinical-lab-media")
      .createSignedUrl(storagePath, 60 * 60 * 24 * 7);
    signedUrl = urlData?.signedUrl || null;
  }

  const { data: inserted, error } = await db
    .from("clinical_skill_submissions")
    .insert({
      user_id: user.id,
      procedure_key: params.procedureKey,
      procedure_name: params.procedureName,
      video_storage_path: storagePath,
      video_url: signedUrl,
      checklist_self_eval: params.checklistSelfEval,
      notes: params.notes || null,
      status: "submitted",
    })
    .select()
    .single();

  if (error || !inserted) throw new Error(error?.message || "Failed to save procedural submission");

  try {
    await supabase.functions.invoke("clinical-ai-examiner", {
      body: {
        action: "review_procedure_notes",
        submissionId: inserted.id,
        procedureName: params.procedureName,
        checklistSelfEval: params.checklistSelfEval,
        notes: params.notes || "",
      },
    });
  } catch {
    // Non-fatal: human educator review remains available
  }

  const { data: refreshed } = await db
    .from("clinical_skill_submissions")
    .select("*")
    .eq("id", inserted.id)
    .single();

  return (refreshed || inserted) as ClinicalSkillSubmission;
}

function generateRoomCode(): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let code = "";
  for (let i = 0; i < 6; i++) code += chars[Math.floor(Math.random() * chars.length)];
  return code;
}

export async function fetchPublicClinicalRooms(): Promise<ClinicalExamRoom[]> {
  const { data, error } = await db
    .from("clinical_exam_rooms")
    .select("*")
    .in("status", ["lobby", "active"])
    .order("created_at", { ascending: false })
    .limit(20);
  if (error) return [];
  return (data || []) as ClinicalExamRoom[];
}

export async function fetchRoomParticipants(roomId: string): Promise<ClinicalExamParticipant[]> {
  const { data } = await db
    .from("clinical_exam_participants")
    .select("*")
    .eq("room_id", roomId)
    .order("score", { ascending: false });
  return (data || []) as ClinicalExamParticipant[];
}

export async function activateClinicalRoom(roomId: string): Promise<void> {
  await db
    .from("clinical_exam_rooms")
    .update({ status: "active", started_at: new Date().toISOString() })
    .eq("id", roomId);
}

export async function createClinicalRoom(params: {
  title: string;
  templateId: string;
  examType: string;
  isPublic: boolean;
  stationDurationSeconds: number;
}): Promise<ClinicalExamRoom> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error("Sign in required");

  const { data: stations } = await db
    .from("clinical_exam_stations")
    .select("id")
    .eq("template_id", params.templateId)
    .eq("is_published", true)
    .order("station_order", { ascending: true });

  const stationIds = ((stations || []) as Array<{ id: string }>).map((s) => s.id);
  const roomCode = generateRoomCode();

  const { data: room, error } = await db
    .from("clinical_exam_rooms")
    .insert({
      room_code: roomCode,
      title: params.title,
      template_id: params.templateId,
      host_id: user.id,
      exam_type: params.examType,
      is_public: params.isPublic,
      status: "lobby",
      station_ids: stationIds,
      station_duration_seconds: params.stationDurationSeconds,
    })
    .select()
    .single();

  if (error || !room) throw new Error(error?.message || "Failed to create room");
  return room as ClinicalExamRoom;
}

export async function joinClinicalRoomByCode(roomCode: string, displayName: string): Promise<{
  room: ClinicalExamRoom;
  participants: ClinicalExamParticipant[];
}> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error("Sign in required");

  const { data: room, error } = await db
    .from("clinical_exam_rooms")
    .select("*")
    .eq("room_code", roomCode.trim().toUpperCase())
    .single();

  if (error || !room) throw new Error("Examination room not found");

  await db.from("clinical_exam_participants").upsert(
    {
      room_id: room.id,
      user_id: user.id,
      display_name: displayName || user.email?.split("@")[0] || "Candidate",
      is_ready: true,
    },
    { onConflict: "room_id,user_id" }
  );

  const participants = await fetchRoomParticipants(room.id);
  return {
    room: room as ClinicalExamRoom,
    participants,
  };
}

export async function generateAIDraftExam(params: {
  title?: string;
  subject: string;
  topic?: string;
  learningObjectives?: string;
  examType: ClinicalExamType;
  numStations: number;
  difficulty: string;
  referenceMaterial?: string;
}): Promise<{ template: ClinicalTemplate; stationsCount: number }> {
  const { data, error } = await supabase.functions.invoke("clinical-ai-examiner", {
    body: { action: "generate_exam_draft", ...params },
  });
  if (error) throw new Error(error.message || "AI draft generation failed");
  if (data?.error) throw new Error(data.error);
  return data;
}

export async function educatorSaveTemplate(
  payload: Partial<ClinicalTemplate> & { title: string; exam_type: ClinicalExamType; subject: string }
): Promise<ClinicalTemplate> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error("Sign in required");

  if (payload.id) {
    const { data, error } = await db
      .from("clinical_exam_templates")
      .update({ ...payload, updated_at: new Date().toISOString() })
      .eq("id", payload.id)
      .select()
      .single();
    if (error) throw new Error(error.message);
    return data as ClinicalTemplate;
  }

  const { data, error } = await db
    .from("clinical_exam_templates")
    .insert({
      ...payload,
      created_by: user.id,
      approval_status: payload.approval_status || "draft",
      is_published: Boolean(payload.is_published),
    })
    .select()
    .single();
  if (error) throw new Error(error.message);
  return data as ClinicalTemplate;
}

export async function educatorSubmitTemplateForReview(templateId: string): Promise<void> {
  const { data: { user } } = await supabase.auth.getUser();
  const now = new Date().toISOString();

  const { error } = await db
    .from("clinical_exam_templates")
    .update({
      is_published: false,
      approval_status: "pending_review",
      updated_at: now,
    })
    .eq("id", templateId);
  if (error) throw new Error(error.message);

  await db
    .from("clinical_exam_stations")
    .update({ is_published: false, approval_status: "pending_review", updated_at: now })
    .eq("template_id", templateId);

  if (user) {
    await db.from("clinical_audit_logs").insert({
      actor_id: user.id,
      action: "submit_clinical_template_for_review",
      entity_type: "clinical_exam_templates",
      entity_id: templateId,
    });
  }
}

export async function educatorPublishTemplate(templateId: string, publish: boolean): Promise<void> {
  const { data: { user } } = await supabase.auth.getUser();
  const status = publish ? "approved" : "draft";
  const now = new Date().toISOString();

  const { error } = await db
    .from("clinical_exam_templates")
    .update({
      is_published: publish,
      approval_status: status,
      reviewed_by: user?.id || null,
      reviewed_at: now,
      updated_at: now,
    })
    .eq("id", templateId);
  if (error) throw new Error(error.message);

  await db
    .from("clinical_exam_stations")
    .update({ is_published: publish, approval_status: status, updated_at: now })
    .eq("template_id", templateId);

  if (user) {
    await db.from("clinical_audit_logs").insert({
      actor_id: user.id,
      action: publish ? "publish_clinical_template" : "unpublish_clinical_template",
      entity_type: "clinical_exam_templates",
      entity_id: templateId,
    });
  }
}

export async function educatorCreateStationWithKey(params: {
  templateId: string;
  stationOrder: number;
  stationType: Exclude<ClinicalExamType, "mock_exam">;
  title: string;
  subject: string;
  topic?: string;
  difficulty: "easy" | "medium" | "hard";
  durationSeconds: number;
  candidateInstructions?: string;
  questionPrompt: string;
  questionFormat: string;
  options?: string[] | ClinicalMatchingOptions;
  maxMarks?: number;
  correctAnswer: ClinicalCorrectAnswerPayload;
  explanation?: string;
  modelAnswer?: string;
  examinerInstructions?: string;
  mediaFile?: File | null;
  mediaType?: string;
  imageAssetId?: string | null;
  pins?: ImagePinAnnotation[];
  cropRect?: ImageCropRect | null;
  subQuestions?: StationSubQuestion[];
  subAnswers?: StationSubAnswer[];
  anatomyModelKey?: string | null;
  anatomyAssetKey?: string | null;
  osceMediaAttachments?: Array<{
    imageAssetId?: string;
    publicUrl?: string | null;
    storagePath?: string | null;
    mediaType?: string;
    mediaCategory?: string;
    title?: string;
    revealTiming?: OsceMediaRevealTiming;
    revealLabel?: string;
    revealTriggerKeywords?: string[];
    autoRevealSeconds?: number;
  }>;
  patientProfile?: {
    patient_name: string;
    age: number;
    gender: string;
    occupation?: string;
    presenting_complaint: string;
    personality: PatientPersonality;
    opening_statement?: string;
    symptom_history?: Record<string, unknown>;
    past_medical_history?: Record<string, unknown>;
    medication_history?: string[];
    allergies?: string[];
    family_history?: Record<string, unknown>;
    social_history?: Record<string, unknown>;
    hidden_information?: string[];
  };
  rubrics?: Array<{
    category: string;
    criterion_text: string;
    max_marks: number;
    is_critical_safety?: boolean;
  }>;
}) {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error("Sign in required");

  const { data: station, error: stErr } = await db
    .from("clinical_exam_stations")
    .insert({
      template_id: params.templateId,
      station_order: params.stationOrder,
      station_type: params.stationType,
      title: params.title,
      subject: params.subject,
      topic: params.topic || null,
      difficulty: params.difficulty,
      duration_seconds: params.durationSeconds,
      candidate_instructions: params.candidateInstructions || "",
      question_prompt: params.questionPrompt,
      question_format: params.questionFormat,
      options: params.options || [],
      pins_or_hotspots: params.pins || [],
      sub_questions: params.subQuestions || [],
      linked_image_asset_id: params.imageAssetId || null,
      anatomy_model_key: params.anatomyModelKey || null,
      anatomy_asset_key: params.anatomyAssetKey || null,
      max_marks: params.maxMarks || 10,
      is_published: false,
      approval_status: "draft",
      created_by: user.id,
    })
    .select()
    .single();

  if (stErr || !station) throw new Error(stErr?.message || "Failed to create station");

  await db.from("clinical_station_answer_keys").insert({
    station_id: station.id,
    correct_answer: params.correctAnswer || {},
    sub_answers: params.subAnswers || [],
    explanation: params.explanation || "",
    model_answer: params.modelAnswer || "",
    examiner_instructions: params.examinerInstructions || "",
  });

  if (params.imageAssetId) {
    const { data: imgAsset } = await db
      .from("clinical_image_assets")
      .select("storage_path, external_source_url, title, modality")
      .eq("id", params.imageAssetId)
      .maybeSingle();
    if (imgAsset) {
      await db.from("clinical_station_media").insert({
        station_id: station.id,
        image_asset_id: params.imageAssetId,
        media_type: params.mediaType || "image",
        media_category: imgAsset.modality || "gross_anatomy",
        title: imgAsset.title || params.title,
        storage_path: imgAsset.storage_path || null,
        public_url: imgAsset.external_source_url || null,
        annotations: params.pins || [],
        crop_rect: params.cropRect || null,
        reveal_timing: "immediate",
        created_by: user.id,
      });
    }
  }

  if (params.osceMediaAttachments && params.osceMediaAttachments.length > 0) {
    await db.from("clinical_station_media").insert(
      params.osceMediaAttachments.map((att, idx) => ({
        station_id: station.id,
        image_asset_id: att.imageAssetId || null,
        media_type: att.mediaType || "image",
        media_category: att.mediaCategory || "general",
        title: att.title || "Clinical Investigation Image",
        storage_path: att.storagePath || null,
        public_url: att.publicUrl || null,
        reveal_timing: att.revealTiming || "on_request",
        reveal_label: att.revealLabel || att.title || "Investigation Image",
        reveal_trigger_keywords: att.revealTriggerKeywords || [],
        display_metadata: att.autoRevealSeconds
          ? { auto_reveal_after_seconds: att.autoRevealSeconds }
          : {},
        display_order: idx + 1,
        created_by: user.id,
      }))
    );
  }

  if (params.mediaFile) {
    const ext = params.mediaFile.name.split(".").pop() || "png";
    const path = `station-media/${station.id}/${Date.now()}.${ext}`;
    const { error: upErr } = await supabase.storage
      .from("clinical-lab-media")
      .upload(path, params.mediaFile, { upsert: true });
    if (!upErr) {
      const { data: urlData } = await supabase.storage
        .from("clinical-lab-media")
        .createSignedUrl(path, 60 * 60 * 24 * 365);
      await db.from("clinical_station_media").insert({
        station_id: station.id,
        media_type: params.mediaType || "image",
        title: params.title,
        storage_path: path,
        public_url: urlData?.signedUrl || null,
        annotations: params.pins || [],
        crop_rect: params.cropRect || null,
        reveal_timing: "immediate",
        created_by: user.id,
      });
    }
  }

  if (params.patientProfile) {
    await db.from("clinical_patient_profiles").insert({
      station_id: station.id,
      ...params.patientProfile,
    });
  }

  if (params.rubrics && params.rubrics.length > 0) {
    await db.from("clinical_assessment_rubrics").insert(
      params.rubrics.map((r, idx) => ({
        station_id: station.id,
        category: r.category,
        criterion_text: r.criterion_text,
        max_marks: r.max_marks,
        is_critical_safety: Boolean(r.is_critical_safety),
        check_type: "ai_semantic",
        display_order: idx + 1,
      }))
    );
  }

  return station;
}

export async function fetchEducatorReviewQueue(): Promise<{
  flaggedResponses: ClinicalRubricEvaluation[];
  skillSubmissions: ClinicalSkillSubmission[];
}> {
  const [respRes, skillRes] = await Promise.all([
    db
      .from("clinical_station_responses")
      .select("id, attempt_id, station_id, score_awarded, max_marks, grading_status, clinical_exam_stations(title, subject, station_type)")
      .in("grading_status", ["flagged_for_review", "ai_graded"])
      .order("created_at", { ascending: false })
      .limit(30),
    db
      .from("clinical_skill_submissions")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(30),
  ]);

  return {
    flaggedResponses: (respRes.data || []) as ClinicalRubricEvaluation[],
    skillSubmissions: (skillRes.data || []) as ClinicalSkillSubmission[],
  };
}

export async function educatorOverrideStationGrade(
  responseId: string,
  newScore: number,
  notes: string
) {
  const { data, error } = await db.rpc("educator_override_station_grade", {
    p_response_id: responseId,
    p_new_score: newScore,
    p_notes: notes,
  });
  if (error) throw new Error(error.message);
  return data;
}

export async function educatorReviewSkillSubmission(params: {
  submissionId: string;
  status: "passed" | "needs_practice" | "reviewed";
  score: number;
  feedback: string;
}) {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error("Sign in required");

  const { error } = await db
    .from("clinical_skill_submissions")
    .update({
      status: params.status,
      reviewer_id: user.id,
      reviewer_score: params.score,
      reviewer_feedback: params.feedback,
      reviewed_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    })
    .eq("id", params.submissionId);
  if (error) throw new Error(error.message);
}
