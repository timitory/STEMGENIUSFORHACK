import { supabase } from "@/integrations/supabase/client";
import type {
  ArenaAnswerSubmissionResult,
  ArenaAudioSettings,
  ArenaChartVisibilityMode,
  ArenaClickTarget,
  ArenaJoinBundle,
  ArenaLeaderboardMode,
  ArenaMode,
  ArenaOsceAssessment,
  ArenaParticipant,
  ArenaPrivacyMode,
  ArenaProgressionMode,
  ArenaQuestionDistribution,
  ArenaQuestionOrderMode,
  ArenaRevealAnswersMode,
  ArenaRoom,
  ArenaScoringConfig,
  ArenaSessionReport,
  ArenaStation,
  ArenaVivaAssessment,
  ArenaVivaParticipationMode,
} from "@/types/clinicalArena";

const db = supabase as any;

function generateArenaRoomCode(): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let out = "";
  for (let i = 0; i < 6; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

export const DEFAULT_ARENA_SCORING: ArenaScoringConfig = {
  correct_points: 100,
  wrong_penalty: 0,
  unanswered_points: 0,
  speed_bonus_max: 30,
  station_bonus: 25,
  reject_late: true,
};

export const DEFAULT_ARENA_AUDIO: ArenaAudioSettings = {
  sfx_enabled: true,
  disabled_sfx: {},
  music_enabled: false,
  music_track: "calm_focus",
  music_volume: 0.35,
  loop_music: true,
  duck_during_speech: true,
  play_in_lobby: true,
  play_in_countdown: true,
  play_in_exam: true,
  play_in_leaderboard: true,
  custom_sfx: {},
  custom_music_url: null,
};

export interface CreateArenaRoomInput {
  id?: string;
  title: string;
  description?: string;
  subject: string;
  academicLevel?: string;
  category?: string;
  instructions?: string;
  arenaMode: ArenaMode;
  templateId?: string | null;
  stationIds: string[];
  perQuestionDurations: Record<string, number>;
  defaultDurationSeconds: number;
  countdownSeconds: number;
  transitionSeconds: number;
  maxParticipants: number;
  isPublic: boolean;
  questionOrderMode: ArenaQuestionOrderMode;
  randomizeOptions: boolean;
  allowLateJoin: boolean;
  allowLateBetweenStations: boolean;
  allowReconnect: boolean;
  allowPausing: boolean;
  allowReviewPrevious: boolean;
  progressionMode: ArenaProgressionMode;
  chartVisibilityMode: ArenaChartVisibilityMode;
  revealAnswersMode: ArenaRevealAnswersMode;
  leaderboardMode: ArenaLeaderboardMode;
  privacyMode: ArenaPrivacyMode;
  vivaParticipationMode: ArenaVivaParticipationMode;
  allowOpenDiscussion: boolean;
  scheduledStart?: string | null;
  scoringConfig: ArenaScoringConfig;
  audioSettings: ArenaAudioSettings;
  saveAsDraft?: boolean;
}

export async function createOrUpdateArenaRoom(input: CreateArenaRoomInput): Promise<ArenaRoom> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error("Sign in required");

  const payload = {
    title: input.title.trim(),
    description: input.description?.trim() || null,
    subject: input.subject.trim(),
    academic_level: input.academicLevel?.trim() || null,
    category: input.category?.trim() || null,
    instructions: input.instructions?.trim() || null,
    template_id: input.templateId || null,
    host_id: user.id,
    exam_type: input.arenaMode,
    arena_mode: input.arenaMode,
    is_public: input.isPublic,
    status: input.saveAsDraft ? "draft" : "lobby",
    phase: input.saveAsDraft ? "draft" : "lobby",
    station_ids: input.stationIds,
    station_duration_seconds: Math.max(15, input.defaultDurationSeconds || 45),
    per_question_durations: input.perQuestionDurations || {},
    countdown_seconds: Math.max(3, input.countdownSeconds || 5),
    transition_seconds: Math.max(2, input.transitionSeconds || 5),
    max_participants: Math.max(2, Math.min(500, input.maxParticipants || 100)),
    question_order_mode: input.questionOrderMode,
    randomize_options: input.randomizeOptions,
    allow_late_join: input.allowLateJoin,
    allow_late_between_stations: input.allowLateBetweenStations,
    allow_reconnect: input.allowReconnect,
    allow_pausing: input.allowPausing,
    allow_review_previous: input.allowReviewPrevious,
    progression_mode: input.progressionMode,
    chart_visibility_mode: input.chartVisibilityMode,
    reveal_answers_mode: input.revealAnswersMode,
    leaderboard_mode: input.leaderboardMode,
    privacy_mode: input.privacyMode,
    viva_participation_mode: input.vivaParticipationMode,
    allow_open_discussion: input.allowOpenDiscussion,
    scheduled_start: input.scheduledStart || null,
    scoring_config: input.scoringConfig,
    audio_settings: input.audioSettings,
    updated_at: new Date().toISOString(),
  };

  if (input.id) {
    const { data, error } = await db
      .from("clinical_exam_rooms")
      .update(payload)
      .eq("id", input.id)
      .select("*")
      .single();
    if (error || !data) throw new Error(error?.message || "Could not update Clinical Arena room");
    return data as ArenaRoom;
  }

  const { data, error } = await db
    .from("clinical_exam_rooms")
    .insert({ ...payload, room_code: generateArenaRoomCode() })
    .select("*")
    .single();
  if (error || !data) throw new Error(error?.message || "Could not create Clinical Arena room");
  return data as ArenaRoom;
}

export async function duplicateArenaRoom(source: ArenaRoom): Promise<ArenaRoom> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error("Sign in required");

  const { data, error } = await db
    .from("clinical_exam_rooms")
    .insert({
      room_code: generateArenaRoomCode(),
      title: `${source.title} (Copy)`,
      description: source.description,
      subject: source.subject,
      academic_level: source.academic_level,
      category: source.category,
      instructions: source.instructions,
      template_id: source.template_id,
      host_id: user.id,
      exam_type: source.arena_mode,
      arena_mode: source.arena_mode,
      is_public: source.is_public,
      status: "lobby",
      phase: "lobby",
      station_ids: source.station_ids,
      station_duration_seconds: source.station_duration_seconds,
      per_question_durations: source.per_question_durations,
      countdown_seconds: source.countdown_seconds,
      transition_seconds: source.transition_seconds,
      max_participants: source.max_participants,
      question_order_mode: source.question_order_mode,
      randomize_options: source.randomize_options,
      allow_late_join: source.allow_late_join,
      allow_late_between_stations: source.allow_late_between_stations,
      allow_reconnect: source.allow_reconnect,
      allow_pausing: source.allow_pausing,
      allow_review_previous: source.allow_review_previous,
      progression_mode: source.progression_mode,
      chart_visibility_mode: source.chart_visibility_mode,
      reveal_answers_mode: source.reveal_answers_mode,
      leaderboard_mode: source.leaderboard_mode,
      privacy_mode: source.privacy_mode,
      viva_participation_mode: source.viva_participation_mode,
      allow_open_discussion: source.allow_open_discussion,
      scoring_config: source.scoring_config,
      audio_settings: source.audio_settings,
    })
    .select("*")
    .single();
  if (error || !data) throw new Error(error?.message || "Could not duplicate examination");
  return data as ArenaRoom;
}

export async function fetchArenaLobbyList(): Promise<{
  publicRooms: ArenaRoom[];
  myRooms: ArenaRoom[];
}> {
  const { data: { user } } = await supabase.auth.getUser();
  const [pubRes, myRes] = await Promise.all([
    db
      .from("clinical_exam_rooms")
      .select("*")
      .eq("is_public", true)
      .in("status", ["lobby", "active"])
      .order("created_at", { ascending: false })
      .limit(20),
    user
      ? db
          .from("clinical_exam_rooms")
          .select("*")
          .eq("host_id", user.id)
          .order("created_at", { ascending: false })
          .limit(30)
      : Promise.resolve({ data: [] }),
  ]);
  return {
    publicRooms: (pubRes.data || []) as ArenaRoom[],
    myRooms: (myRes.data || []) as ArenaRoom[],
  };
}

export async function fetchPublishedStationsCatalog(stationType?: string): Promise<ArenaStation[]> {
  let query = db
    .from("clinical_exam_stations")
    .select("id, station_order, station_type, title, subject, topic, difficulty, duration_seconds, candidate_instructions, question_prompt, question_format, options, pins_or_hotspots, anatomy_model_key, anatomy_asset_key, sub_questions, clinical_data, max_marks, learning_objectives")
    .eq("is_published", true)
    .eq("approval_status", "approved")
    .order("subject", { ascending: true });

  if (stationType && stationType !== "all") {
    query = query.eq("station_type", stationType);
  }
  const { data } = await query.limit(150);
  return ((data || []) as any[]).map((r) => ({
    ...r,
    has_click_target: false,
    media: [],
    rubrics: [],
  }));
}

export async function createArenaCustomStation(params: {
  stationOrder: number;
  stationType: ArenaMode;
  title: string;
  subject: string;
  topic?: string;
  difficulty: "easy" | "medium" | "hard";
  durationSeconds: number;
  candidateInstructions?: string;
  questionPrompt: string;
  questionFormat: string;
  options?: string[];
  correctAnswer: Record<string, unknown>;
  explanation?: string;
  modelAnswer?: string;
  examinerInstructions?: string;
  maxMarks?: number;
  learningObjectives?: string;
  imageAssetId?: string | null;
  imageUrl?: string | null;
  storagePath?: string | null;
  anatomyModelKey?: string | null;
  anatomyAssetKey?: string | null;
  clinicalData?: Record<string, unknown>;
  pins?: Array<{ id: string; label: string; x: number; y: number; hint?: string }>;
  clickTarget?: ArenaClickTarget | null;
  rubrics?: Array<{
    category: string;
    criterion_text: string;
    max_marks: number;
    is_critical_safety?: boolean;
  }>;
  isAiGenerated?: boolean;
}): Promise<{ id: string; title: string; station_type: string; subject: string; duration_seconds: number }> {
  const { data, error } = await db.rpc("arena_create_custom_station", {
    p_payload: {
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
      correct_answer: params.correctAnswer,
      explanation: params.explanation || "",
      model_answer: params.modelAnswer || "",
      examiner_instructions: params.examinerInstructions || "",
      max_marks: params.maxMarks || 10,
      learning_objectives: params.learningObjectives || "",
      image_asset_id: params.imageAssetId || null,
      image_url: params.imageUrl || null,
      storage_path: params.storagePath || null,
      anatomy_model_key: params.anatomyModelKey || null,
      anatomy_asset_key: params.anatomyAssetKey || null,
      clinical_data: params.clinicalData || {},
      pins_or_hotspots: params.pins || [],
      arena_click_target: params.clickTarget || null,
      rubrics: params.rubrics || [],
      is_ai_generated: Boolean(params.isAiGenerated),
    },
  });
  if (error) throw new Error(error.message || "Could not create question station");
  return data;
}

export async function publishArenaToMockBank(
  roomId: string,
  title?: string,
  description?: string
): Promise<{ template_id: string; title: string; total_stations: number }> {
  const { data, error } = await db.rpc("arena_publish_to_mock_bank", {
    p_room_id: roomId,
    p_title: title?.trim() || null,
    p_description: description?.trim() || null,
  });
  if (error) throw new Error(error.message || "Could not publish quiz to Mock Examination Centre");
  return data;
}

export async function fetchArenaCandidateAnswersForHost(
  roomId: string
): Promise<Array<{ user_id: string; station_id: string; response_payload: Record<string, unknown>; submitted_at?: string }>> {
  const { data } = await db
    .from("clinical_arena_answers")
    .select("user_id, station_id, response_payload, created_at")
    .eq("room_id", roomId);
  return (data || []) as any[];
}

export async function generateArenaAiQuestions(params: {
  subject: string;
  topic?: string;
  examMode: ArenaMode;
  count?: number;
  difficulty?: string;
}) {
  const { data, error } = await supabase.functions.invoke("clinical-ai-examiner", {
    body: {
      action: "generate_arena_questions",
      subject: params.subject,
      topic: params.topic,
      examMode: params.examMode,
      count: params.count || 3,
      difficulty: params.difficulty || "medium",
    },
  });
  if (error) throw new Error(error.message || "AI generation failed");
  if (data?.error) throw new Error(data.error);
  return (data?.questions || []) as Array<{
    title: string;
    question_prompt: string;
    question_format: "mcq" | "short_answer";
    options: string[];
    selectedIndex: number;
    answer_text: string;
    explanation: string;
    learning_objectives: string;
    difficulty: "easy" | "medium" | "hard";
    duration_seconds: number;
    max_marks: number;
  }>;
}

export async function uploadArenaAudioFile(file: File): Promise<string> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error("Sign in required");
  if (file.size > 15 * 1024 * 1024) throw new Error("Audio file must be under 15 MB");
  const ext = file.name.split(".").pop()?.toLowerCase() || "mp3";
  if (!["mp3", "wav", "ogg", "m4a", "webm"].includes(ext)) {
    throw new Error("Supported audio formats: MP3, WAV, OGG");
  }
  const path = `arena-audio/${user.id}/${crypto.randomUUID()}.${ext}`;
  const { error } = await supabase.storage
    .from("clinical-lab-media")
    .upload(path, file, { contentType: file.type || "audio/mpeg", upsert: false });
  if (error) throw new Error(error.message);
  const { data: signed } = await supabase.storage
    .from("clinical-lab-media")
    .createSignedUrl(path, 60 * 60 * 24 * 30);
  if (!signed?.signedUrl) throw new Error("Could not sign uploaded audio URL");
  return signed.signedUrl;
}

export async function joinArenaRoom(roomCode: string, displayName?: string): Promise<ArenaJoinBundle> {
  const { data, error } = await db.rpc("arena_join_room", {
    p_room_code: roomCode.trim().toUpperCase(),
    p_display_name: displayName?.trim() || null,
  });
  if (error) throw new Error(error.message || "Could not join examination room");
  return data as ArenaJoinBundle;
}

export async function fetchArenaRoomById(roomId: string): Promise<ArenaJoinBundle> {
  const { data: room, error } = await db
    .from("clinical_exam_rooms")
    .select("*")
    .eq("id", roomId)
    .single();
  if (error || !room) throw new Error(error?.message || "Examination room not found");
  return joinArenaRoom(room.room_code);
}

export async function fetchArenaStations(roomId: string): Promise<ArenaStation[]> {
  const { data, error } = await db.rpc("arena_get_room_stations", { p_room_id: roomId });
  if (error) throw new Error(error.message);
  return (data || []) as ArenaStation[];
}

export async function fetchArenaParticipants(roomId: string): Promise<ArenaParticipant[]> {
  const { data, error } = await db
    .from("clinical_exam_participants")
    .select("*")
    .eq("room_id", roomId)
    .eq("is_removed", false)
    .order("score", { ascending: false })
    .order("total_response_time_ms", { ascending: true });
  if (error) return [];
  return (data || []) as ArenaParticipant[];
}

export async function toggleParticipantReady(roomId: string, userId: string, ready: boolean): Promise<void> {
  await db
    .from("clinical_exam_participants")
    .update({ is_ready: ready, last_seen_at: new Date().toISOString(), connection_status: "connected" })
    .eq("room_id", roomId)
    .eq("user_id", userId);
}

export async function requestParticipantMic(roomId: string, userId: string, requested: boolean): Promise<void> {
  await db
    .from("clinical_exam_participants")
    .update({ mic_requested: requested, last_seen_at: new Date().toISOString() })
    .eq("room_id", roomId)
    .eq("user_id", userId);
}

export async function updateParticipantConnectionStatus(
  roomId: string,
  userId: string,
  status: "connected" | "reconnecting" | "disconnected"
): Promise<void> {
  await db
    .from("clinical_exam_participants")
    .update({ connection_status: status, last_seen_at: new Date().toISOString() })
    .eq("room_id", roomId)
    .eq("user_id", userId);
}

export async function hostControlArenaRoom(
  roomId: string,
  action:
    | "start_countdown"
    | "activate_question"
    | "reveal_stage"
    | "start_transition"
    | "pause"
    | "resume"
    | "extend_timer"
    | "toggle_lock"
    | "set_speaker"
    | "kick_participant"
    | "complete",
  payload: Record<string, unknown> = {}
): Promise<ArenaRoom> {
  const { data, error } = await db.rpc("arena_host_control", {
    p_room_id: roomId,
    p_action: action,
    p_payload: payload,
  });
  if (error) throw new Error(error.message || "Host control action failed");
  return data as ArenaRoom;
}

export async function submitArenaAnswer(params: {
  roomId: string;
  stationId: string;
  questionIndex: number;
  responsePayload: Record<string, unknown>;
}): Promise<ArenaAnswerSubmissionResult> {
  const { data, error } = await db.rpc("arena_submit_answer", {
    p_room_id: params.roomId,
    p_station_id: params.stationId,
    p_question_index: params.questionIndex,
    p_response_payload: params.responsePayload,
  });
  if (error) throw new Error(error.message || "Could not submit answer");
  return data as ArenaAnswerSubmissionResult;
}

export async function fetchQuestionDistribution(
  roomId: string,
  stationId: string
): Promise<ArenaQuestionDistribution> {
  const { data, error } = await db.rpc("arena_get_question_distribution", {
    p_room_id: roomId,
    p_station_id: stationId,
  });
  if (error) throw new Error(error.message);
  return data as ArenaQuestionDistribution;
}

export async function fetchMyArenaAnswers(roomId: string, userId: string): Promise<Record<string, Record<string, unknown>>> {
  const { data } = await db
    .from("clinical_arena_answers")
    .select("*")
    .eq("room_id", roomId)
    .eq("user_id", userId);
  const map: Record<string, Record<string, unknown>> = {};
  (data || []).forEach((row: any) => {
    map[row.station_id] = row;
  });
  return map;
}

export async function submitArenaOsceGrade(params: {
  roomId: string;
  stationId: string;
  candidateUserId: string;
  checklistScores: ArenaOsceAssessment["checklist_scores"];
  globalRating: ArenaOsceAssessment["global_rating"];
  criticalFail: boolean;
  totalMarks: number;
  maxMarks: number;
  comments?: string;
}): Promise<ArenaOsceAssessment> {
  const { data, error } = await db.rpc("arena_submit_osce_grade", {
    p_room_id: params.roomId,
    p_station_id: params.stationId,
    p_candidate_user_id: params.candidateUserId,
    p_checklist_scores: params.checklistScores,
    p_global_rating: params.globalRating,
    p_critical_fail: params.criticalFail,
    p_total_marks: params.totalMarks,
    p_max_marks: params.maxMarks,
    p_comments: params.comments || null,
  });
  if (error) throw new Error(error.message || "Could not save OSCE assessment");
  return data as ArenaOsceAssessment;
}

export async function fetchArenaOsceAssessments(roomId: string): Promise<ArenaOsceAssessment[]> {
  const { data } = await db
    .from("clinical_arena_osce_assessments")
    .select("*")
    .eq("room_id", roomId);
  return (data || []) as ArenaOsceAssessment[];
}

export async function submitArenaVivaEntry(params: {
  roomId: string;
  stationId: string;
  candidateUserId: string;
  responseMode?: "voice" | "text" | "hybrid";
  transcript?: string;
  rubricScores?: ArenaVivaAssessment["rubric_scores"];
  totalScore?: number;
  maxMarks?: number;
  feedback?: string;
  followUp?: string;
  aiAdvisory?: Record<string, unknown> | null;
}): Promise<ArenaVivaAssessment> {
  const { data, error } = await db.rpc("arena_submit_viva_entry", {
    p_room_id: params.roomId,
    p_station_id: params.stationId,
    p_candidate_user_id: params.candidateUserId,
    p_response_mode: params.responseMode || "text",
    p_transcript: params.transcript || null,
    p_rubric_scores: params.rubricScores || null,
    p_total_score: params.totalScore ?? null,
    p_max_marks: params.maxMarks || 10,
    p_feedback: params.feedback || null,
    p_follow_up: params.followUp || null,
    p_ai_advisory: params.aiAdvisory || null,
  });
  if (error) throw new Error(error.message || "Could not save Viva entry");
  return data as ArenaVivaAssessment;
}

export async function fetchArenaVivaAssessments(roomId: string): Promise<ArenaVivaAssessment[]> {
  const { data } = await db
    .from("clinical_arena_viva_assessments")
    .select("*")
    .eq("room_id", roomId);
  return (data || []) as ArenaVivaAssessment[];
}

export async function requestAiVivaAdvisory(params: {
  roomId: string;
  stationId: string;
  candidateUserId: string;
  transcript: string;
}) {
  const { data, error } = await supabase.functions.invoke("clinical-ai-examiner", {
    body: { action: "score_arena_viva_advisory", ...params },
  });
  if (error) throw new Error(error.message || "AI advisory failed");
  if (data?.error) throw new Error(data.error);
  return data.advisory;
}

export async function fetchArenaSessionReport(roomId: string): Promise<ArenaSessionReport> {
  const { data, error } = await db.rpc("arena_get_session_report", { p_room_id: roomId });
  if (error) throw new Error(error.message || "Could not load session report");
  return data as ArenaSessionReport;
}

export function exportArenaReportCsv(report: ArenaSessionReport) {
  const rows = [
    ["Rank", "Candidate", "Score", "Accuracy %", "Correct", "Incorrect", "Avg Response (s)"],
    ...report.leaderboard.map((p, idx) => {
      const answered = Math.max(1, p.correct_count + p.incorrect_count);
      const avgSec = ((p.total_response_time_ms || 0) / answered / 1000).toFixed(2);
      return [
        String(idx + 1),
        `"${(p.display_name || "").replace(/"/g, '""')}"`,
        String(p.score),
        String(p.percentage),
        String(p.correct_count),
        String(p.incorrect_count),
        avgSec,
      ];
    }),
  ];
  const csv = rows.map((r) => r.join(",")).join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `clinical-arena-${report.room.room_code}-results.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
