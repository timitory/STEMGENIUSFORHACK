import { supabase } from "@/integrations/supabase/client";
import type {
  ArenaAudioSettings,
  ArenaQuestionDistribution,
} from "@/types/clinicalArena";

export type LiveQuizPhase =
  | "lobby"
  | "countdown"
  | "question_active"
  | "reveal"
  | "transition"
  | "paused"
  | "completed";

export type LiveQuizFormat =
  | "mcq"
  | "true_false"
  | "multiple_response"
  | "short_answer";

export type LiveQuizProgressionMode =
  | "auto_timer"
  | "all_submitted"
  | "host_manual";

export type LiveQuizChartVisibilityMode =
  | "after_answer"
  | "live"
  | "after_reveal"
  | "hidden";

export type LiveQuizRevealMode = "after_question" | "end_of_quiz";
export type LiveQuizLeaderboardMode = "after_question" | "end_of_quiz" | "none";

export interface LiveQuizScoringConfig {
  correct_points: number;
  speed_bonus_max: number;
  streak_bonus: number;
  wrong_penalty: number;
  reject_late: boolean;
}

export const DEFAULT_LIVE_QUIZ_SCORING: LiveQuizScoringConfig = {
  correct_points: 1000,
  speed_bonus_max: 500,
  streak_bonus: 100,
  wrong_penalty: 0,
  reject_late: true,
};

export const DEFAULT_LIVE_QUIZ_AUDIO: ArenaAudioSettings = {
  sfx_enabled: true,
  disabled_sfx: {},
  music_enabled: true,
  music_track: "competitive_pulse",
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

export interface LiveQuizRoom {
  id: string;
  creator_id: string;
  title: string;
  description: string | null;
  subject: string | null;
  invite_code: string;
  max_participants: number;
  questions_count: number;
  status: string;
  phase: LiveQuizPhase;
  is_public: boolean;
  is_locked: boolean;
  current_question_index: number;
  time_per_question: number;
  total_time: number;
  countdown_seconds: number;
  transition_seconds: number;
  countdown_ends_at: string | null;
  transition_ends_at: string | null;
  question_started_at: string | null;
  question_ends_at: string | null;
  pause_remaining_seconds: number | null;
  progression_mode: LiveQuizProgressionMode;
  reveal_answers_mode: LiveQuizRevealMode;
  leaderboard_mode: LiveQuizLeaderboardMode;
  chart_visibility_mode: LiveQuizChartVisibilityMode;
  randomize_options: boolean;
  allow_late_join: boolean;
  allow_pausing: boolean;
  chart_revealed: boolean;
  answer_revealed: boolean;
  explanation_revealed: boolean;
  scoring_config: LiveQuizScoringConfig;
  audio_settings: ArenaAudioSettings;
  created_at: string;
  updated_at: string;
  started_at: string | null;
  ended_at: string | null;
}

export interface LiveQuizQuestion {
  id: string;
  quiz_id: string;
  question_text: string;
  question_format: LiveQuizFormat;
  options: string[];
  correct_answer: number | null;
  correct_indices?: number[] | null;
  accepted_answers?: string[] | null;
  points: number;
  order_index: number;
  duration_seconds: number;
  explanation: string | null;
  image_url: string | null;
  audio_url: string | null;
  tts_prompt: string | null;
}

export interface LiveQuizParticipant {
  id: string;
  quiz_id: string;
  user_id: string;
  username: string;
  is_ready: boolean;
  ready_at: string | null;
  joined_at: string;
  left_at: string | null;
  final_score: number;
  rank: number | null;
  score: number;
  correct_count: number;
  incorrect_count: number;
  streak: number;
  total_response_time_ms: number;
  percentage: number;
  connection_status: "connected" | "reconnecting" | "disconnected" | "removed";
  last_seen_at: string;
  is_removed: boolean;
}

export interface LiveQuizAnswerRecord {
  id: string;
  quiz_id: string;
  participant_id: string;
  user_id: string | null;
  question_id: string;
  question_index: number | null;
  selected_answer: number | null;
  selected_indices: number[];
  response_text: string | null;
  is_correct: boolean;
  base_points: number;
  speed_bonus: number;
  points_earned: number;
  response_time_ms: number | null;
  answered_at: string;
}

export interface LiveQuizQuestionStat {
  question_id: string;
  question_text: string;
  order_index: number;
  attempts: number;
  correct: number;
  accuracy_pct: number;
  avg_response_ms: number;
}

export interface LiveQuizSessionReport {
  quiz: LiveQuizRoom;
  is_host: boolean;
  questions: LiveQuizQuestion[];
  leaderboard: LiveQuizParticipant[];
  question_stats: LiveQuizQuestionStat[];
  my_answers: LiveQuizAnswerRecord[];
}

export interface CreateLiveQuizQuestionInput {
  question_text: string;
  question_format: LiveQuizFormat;
  options: string[];
  correct_answer: number;
  correct_indices?: number[];
  accepted_answers?: string[];
  points?: number;
  duration_seconds?: number;
  explanation?: string;
  image_url?: string | null;
  audio_url?: string | null;
  tts_prompt?: string | null;
}

export interface CreateLiveQuizRoomInput {
  title: string;
  description?: string;
  subject?: string;
  max_participants?: number;
  time_per_question?: number;
  is_public?: boolean;
  progression_mode?: LiveQuizProgressionMode;
  reveal_answers_mode?: LiveQuizRevealMode;
  leaderboard_mode?: LiveQuizLeaderboardMode;
  chart_visibility_mode?: LiveQuizChartVisibilityMode;
  randomize_options?: boolean;
  allow_late_join?: boolean;
  allow_pausing?: boolean;
  countdown_seconds?: number;
  transition_seconds?: number;
  scoring_config?: Partial<LiveQuizScoringConfig>;
  audio_settings?: Partial<ArenaAudioSettings>;
  questions: CreateLiveQuizQuestionInput[];
}

const PIN_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export function generateLiveQuizPin(length = 6): string {
  let code = "";
  for (let i = 0; i < length; i++) {
    code += PIN_CHARS[Math.floor(Math.random() * PIN_CHARS.length)];
  }
  return code;
}

/**
 * Compute server - local clock offset in milliseconds so countdown bars stay synchronized
 * even when players are in different timezones or have clock drift.
 */
export function computeServerClockOffsetMs(serverNowIso?: string | null): number {
  if (!serverNowIso) return 0;
  const parsed = Date.parse(serverNowIso);
  if (Number.isNaN(parsed)) return 0;
  return parsed - Date.now();
}

/**
 * Deterministic Fisher-Yates option shuffle keyed by (quiz/user + questionId) so that
 * multiple players receive independent option permutations while answers remain canonical.
 */
export function getDeterministicOptionIndices(
  seedKey: string,
  optionCount: number,
  enabled: boolean
): number[] {
  const indices = Array.from({ length: optionCount }, (_, i) => i);
  if (!enabled || optionCount <= 1) return indices;

  let hash = 2166136261;
  for (let i = 0; i < seedKey.length; i++) {
    hash ^= seedKey.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const nextRand = () => {
    hash ^= hash << 13;
    hash ^= hash >>> 17;
    hash ^= hash << 5;
    return (hash >>> 0) / 4294967296;
  };

  for (let i = indices.length - 1; i > 0; i--) {
    const j = Math.floor(nextRand() * (i + 1));
    [indices[i], indices[j]] = [indices[j], indices[i]];
  }
  return indices;
}

/** Upload an optional question sound clip (MP3/WAV/OGG/WebM) or image to live-quiz-media */
export async function uploadLiveQuizMedia(
  fileOrBlob: File | Blob,
  kind: "audio" | "image",
  fallbackExt?: string
): Promise<string> {
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) throw new Error("Please sign in to upload quiz media.");

  const fileName = "name" in fileOrBlob ? fileOrBlob.name : "";
  const rawExt =
    fileName.split(".").pop()?.toLowerCase() ||
    fallbackExt ||
    (kind === "audio" ? "webm" : "png");
  const safeExt = rawExt.replace(/[^a-z0-9]/g, "") || (kind === "audio" ? "webm" : "png");
  const path = `${user.id}/${kind}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${safeExt}`;

  const { error: uploadError } = await supabase.storage
    .from("live-quiz-media")
    .upload(path, fileOrBlob, {
      contentType: fileOrBlob.type || (kind === "audio" ? `audio/${safeExt}` : `image/${safeExt}`),
      upsert: false,
    });

  if (uploadError) throw uploadError;

  const { data } = supabase.storage.from("live-quiz-media").getPublicUrl(path);
  return data.publicUrl;
}

export async function createLiveQuizRoom(
  input: CreateLiveQuizRoomInput
): Promise<LiveQuizRoom> {
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) throw new Error("Please sign in to create a live quiz.");
  if (!input.questions.length) {
    throw new Error("Add at least 1 question to create a live quiz.");
  }

  let inviteCode = generateLiveQuizPin(6);
  for (let attempt = 0; attempt < 5; attempt++) {
    const { data: existing } = await supabase
      .from("live_quizzes")
      .select("id")
      .eq("invite_code", inviteCode)
      .maybeSingle();
    if (!existing) break;
    inviteCode = generateLiveQuizPin(6);
  }

  const defaultDuration = Math.max(5, Number(input.time_per_question ?? 30));
  const totalTime = input.questions.reduce(
    (sum, q) => sum + Math.max(5, Number(q.duration_seconds ?? defaultDuration)),
    0
  );

  const scoringConfig: LiveQuizScoringConfig = {
    ...DEFAULT_LIVE_QUIZ_SCORING,
    ...(input.scoring_config ?? {}),
  };

  const audioSettings: ArenaAudioSettings = {
    ...DEFAULT_LIVE_QUIZ_AUDIO,
    ...(input.audio_settings ?? {}),
  };

  const { data: quiz, error: quizError } = await supabase
    .from("live_quizzes")
    .insert({
      creator_id: user.id,
      title: input.title.trim(),
      description: input.description?.trim() || null,
      subject: input.subject?.trim() || "General STEM",
      invite_code: inviteCode,
      max_participants: Math.max(2, Number(input.max_participants ?? 100)),
      questions_count: input.questions.length,
      status: "waiting",
      phase: "lobby",
      is_public: Boolean(input.is_public ?? true),
      time_per_question: defaultDuration,
      total_time: totalTime,
      countdown_seconds: Math.max(3, Number(input.countdown_seconds ?? 5)),
      transition_seconds: Math.max(2, Number(input.transition_seconds ?? 4)),
      progression_mode: input.progression_mode ?? "auto_timer",
      reveal_answers_mode: input.reveal_answers_mode ?? "after_question",
      leaderboard_mode: input.leaderboard_mode ?? "after_question",
      chart_visibility_mode: input.chart_visibility_mode ?? "after_answer",
      randomize_options: Boolean(input.randomize_options ?? false),
      allow_late_join: input.allow_late_join ?? true,
      allow_pausing: input.allow_pausing ?? true,
      scoring_config: scoringConfig as unknown as Record<string, unknown>,
      audio_settings: audioSettings as unknown as Record<string, unknown>,
    } as never)
    .select()
    .single();

  if (quizError) throw quizError;

  const questionRows = input.questions.map((q, index) => ({
    quiz_id: quiz.id,
    question_text: q.question_text.trim(),
    question_format: q.question_format || "mcq",
    options:
      q.question_format === "true_false"
        ? ["True", "False"]
        : q.question_format === "short_answer"
          ? (q.accepted_answers?.length ? q.accepted_answers : q.options)
          : q.options,
    correct_answer: q.correct_answer ?? 0,
    correct_indices: q.correct_indices ?? (q.correct_answer !== undefined ? [q.correct_answer] : []),
    accepted_answers: q.accepted_answers ?? [],
    points: q.points ?? scoringConfig.correct_points ?? 1000,
    duration_seconds: Math.max(5, Number(q.duration_seconds ?? defaultDuration)),
    explanation: q.explanation?.trim() || null,
    image_url: q.image_url?.trim() || null,
    audio_url: q.audio_url?.trim() || null,
    tts_prompt: q.tts_prompt?.trim() || null,
    order_index: index,
  }));

  const { error: qErr } = await supabase
    .from("live_quiz_questions")
    .insert(questionRows as never);

  if (qErr) {
    await supabase.from("live_quizzes").delete().eq("id", quiz.id);
    throw qErr;
  }

  // Register host via synchronized RPC
  await supabase.rpc("live_quiz_join_room" as never, {
    p_invite_code: inviteCode,
  } as never);

  return quiz as unknown as LiveQuizRoom;
}

export async function duplicateLiveQuizRoom(quizId: string): Promise<LiveQuizRoom> {
  const [{ data: room, error: rErr }, questions] = await Promise.all([
    supabase.from("live_quizzes").select("*").eq("id", quizId).single(),
    fetchLiveQuizQuestions(quizId),
  ]);
  if (rErr || !room) throw rErr ?? new Error("Quiz not found");

  const typed = room as unknown as LiveQuizRoom;
  return createLiveQuizRoom({
    title: `${typed.title} (Rematch)`,
    description: typed.description ?? undefined,
    subject: typed.subject ?? undefined,
    max_participants: typed.max_participants,
    time_per_question: typed.time_per_question,
    is_public: typed.is_public,
    progression_mode: typed.progression_mode,
    reveal_answers_mode: typed.reveal_answers_mode,
    leaderboard_mode: typed.leaderboard_mode,
    chart_visibility_mode: typed.chart_visibility_mode,
    randomize_options: typed.randomize_options,
    allow_late_join: typed.allow_late_join,
    allow_pausing: typed.allow_pausing,
    countdown_seconds: typed.countdown_seconds,
    transition_seconds: typed.transition_seconds,
    scoring_config: typed.scoring_config,
    audio_settings: typed.audio_settings,
    questions: questions.map((q) => ({
      question_text: q.question_text,
      question_format: q.question_format || "mcq",
      options: q.options || [],
      correct_answer: q.correct_answer ?? 0,
      correct_indices: q.correct_indices ?? undefined,
      accepted_answers: q.accepted_answers ?? undefined,
      points: q.points,
      duration_seconds: q.duration_seconds,
      explanation: q.explanation ?? undefined,
      image_url: q.image_url,
      audio_url: q.audio_url,
      tts_prompt: q.tts_prompt,
    })),
  });
}

export async function joinLiveQuizByCode(
  inviteCode: string,
  displayName?: string
): Promise<{
  quiz: LiveQuizRoom;
  participant: LiveQuizParticipant;
  is_host: boolean;
  server_now: string;
}> {
  const { data, error } = await supabase.rpc("live_quiz_join_room" as never, {
    p_invite_code: inviteCode.trim().toUpperCase(),
    p_display_name: displayName?.trim() || null,
  } as never);
  if (error) throw error;
  return data as unknown as {
    quiz: LiveQuizRoom;
    participant: LiveQuizParticipant;
    is_host: boolean;
    server_now: string;
  };
}

export async function fetchLiveQuizRoom(quizId: string): Promise<{
  quiz: LiveQuizRoom;
  is_host: boolean;
}> {
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const { data, error } = await supabase
    .from("live_quizzes")
    .select("*")
    .eq("id", quizId)
    .single();
  if (error || !data) throw error ?? new Error("Live quiz not found");
  const quiz = data as unknown as LiveQuizRoom;
  return {
    quiz,
    is_host: Boolean(user && quiz.creator_id === user.id),
  };
}

export async function fetchLiveQuizQuestions(
  quizId: string
): Promise<LiveQuizQuestion[]> {
  const { data, error } = await supabase.rpc("live_quiz_get_questions" as never, {
    p_quiz_id: quizId,
  } as never);
  if (error) throw error;
  return (Array.isArray(data) ? data : []) as unknown as LiveQuizQuestion[];
}

export async function fetchLiveQuizParticipants(
  quizId: string
): Promise<LiveQuizParticipant[]> {
  const { data, error } = await supabase
    .from("live_quiz_participants")
    .select("*")
    .eq("quiz_id", quizId)
    .eq("is_removed", false)
    .order("score", { ascending: false })
    .order("total_response_time_ms", { ascending: true })
    .order("joined_at", { ascending: true });
  if (error) throw error;
  return (data ?? []) as unknown as LiveQuizParticipant[];
}

export async function fetchLiveQuizHubLists(userId: string): Promise<{
  publicRooms: LiveQuizRoom[];
  hostedRooms: LiveQuizRoom[];
  joinedRooms: LiveQuizRoom[];
}> {
  const [{ data: publicRows }, { data: hostedRows }, { data: partRows }] =
    await Promise.all([
      supabase
        .from("live_quizzes")
        .select("*")
        .eq("is_public", true)
        .neq("phase", "completed")
        .order("created_at", { ascending: false })
        .limit(20),
      supabase
        .from("live_quizzes")
        .select("*")
        .eq("creator_id", userId)
        .order("created_at", { ascending: false })
        .limit(20),
      supabase
        .from("live_quiz_participants")
        .select("quiz_id")
        .eq("user_id", userId)
        .eq("is_removed", false)
        .order("joined_at", { ascending: false })
        .limit(20),
    ]);

  const joinedIds = Array.from(
    new Set((partRows ?? []).map((r) => r.quiz_id).filter(Boolean))
  );
  let joinedRooms: LiveQuizRoom[] = [];
  if (joinedIds.length > 0) {
    const { data } = await supabase
      .from("live_quizzes")
      .select("*")
      .in("id", joinedIds)
      .neq("creator_id", userId)
      .order("created_at", { ascending: false });
    joinedRooms = (data ?? []) as unknown as LiveQuizRoom[];
  }

  return {
    publicRooms: (publicRows ?? []) as unknown as LiveQuizRoom[],
    hostedRooms: (hostedRows ?? []) as unknown as LiveQuizRoom[],
    joinedRooms,
  };
}

export async function hostControlLiveQuiz(
  quizId: string,
  action:
    | "start_countdown"
    | "activate_question"
    | "reveal_stage"
    | "start_transition"
    | "pause"
    | "resume"
    | "extend_timer"
    | "toggle_lock"
    | "kick_participant"
    | "complete",
  payload: Record<string, unknown> = {}
): Promise<LiveQuizRoom> {
  const { data, error } = await supabase.rpc("live_quiz_host_control" as never, {
    p_quiz_id: quizId,
    p_action: action,
    p_payload: payload,
  } as never);
  if (error) throw error;
  return data as unknown as LiveQuizRoom;
}

export async function submitLiveQuizAnswer(
  quizId: string,
  questionId: string,
  questionIndex: number,
  payload: {
    selectedIndex?: number;
    selectedIndices?: number[];
    text?: string;
    elapsed_ms?: number;
  }
): Promise<{
  id: string;
  submitted: boolean;
  response_time_ms: number;
  is_correct: boolean | null;
  points_earned: number | null;
}> {
  const { data, error } = await supabase.rpc("live_quiz_submit_answer" as never, {
    p_quiz_id: quizId,
    p_question_id: questionId,
    p_question_index: questionIndex,
    p_payload: payload,
  } as never);
  if (error) throw error;
  return data as unknown as {
    id: string;
    submitted: boolean;
    response_time_ms: number;
    is_correct: boolean | null;
    points_earned: number | null;
  };
}

export async function fetchLiveQuizDistribution(
  quizId: string,
  questionId: string
): Promise<ArenaQuestionDistribution> {
  const { data, error } = await supabase.rpc("live_quiz_get_distribution" as never, {
    p_quiz_id: quizId,
    p_question_id: questionId,
  } as never);
  if (error) throw error;
  return data as unknown as ArenaQuestionDistribution;
}

export async function fetchLiveQuizSessionReport(
  quizId: string
): Promise<LiveQuizSessionReport> {
  const { data, error } = await supabase.rpc("live_quiz_get_session_report" as never, {
    p_quiz_id: quizId,
  } as never);
  if (error) throw error;
  return data as unknown as LiveQuizSessionReport;
}

export async function toggleLiveQuizReady(
  quizId: string,
  isReady: boolean
): Promise<void> {
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return;
  const { error } = await supabase
    .from("live_quiz_participants")
    .update({
      is_ready: isReady,
      ready_at: isReady ? new Date().toISOString() : null,
      last_seen_at: new Date().toISOString(),
    } as never)
    .eq("quiz_id", quizId)
    .eq("user_id", user.id);
  if (error) throw error;
}

export async function heartbeatLiveQuizParticipant(quizId: string): Promise<void> {
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return;
  await supabase
    .from("live_quiz_participants")
    .update({
      connection_status: "connected",
      left_at: null,
      last_seen_at: new Date().toISOString(),
    } as never)
    .eq("quiz_id", quizId)
    .eq("user_id", user.id);
}

export async function leaveLiveQuizRoom(quizId: string): Promise<void> {
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return;
  await supabase
    .from("live_quiz_participants")
    .update({
      left_at: new Date().toISOString(),
      connection_status: "disconnected",
    } as never)
    .eq("quiz_id", quizId)
    .eq("user_id", user.id);
}

export function exportLiveQuizReportCsv(report: LiveQuizSessionReport): void {
  const header = [
    "Rank",
    "Player",
    "Score",
    "Accuracy (%)",
    "Correct",
    "Incorrect",
    "Max Streak",
    "Total Response Time (ms)",
  ];
  const rows = report.leaderboard.map((p, idx) => [
    String(idx + 1),
    `"${(p.username || "Player").replace(/"/g, '""')}"`,
    String(p.score ?? 0),
    String(p.percentage ?? 0),
    String(p.correct_count ?? 0),
    String(p.incorrect_count ?? 0),
    String(p.streak ?? 0),
    String(p.total_response_time_ms ?? 0),
  ]);

  const csvContent = [header.join(","), ...rows.map((r) => r.join(","))].join("\n");
  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `${report.quiz.title.replace(/[^a-z0-9]/gi, "_")}_results.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function speakQuizPrompt(
  text: string,
  onStart?: () => void,
  onEnd?: () => void
): boolean {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) {
    return false;
  }
  const clean = text.trim();
  if (!clean) return false;
  try {
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(clean);
    utterance.rate = 0.98;
    utterance.pitch = 1;
    utterance.onstart = () => onStart?.();
    utterance.onend = () => onEnd?.();
    utterance.onerror = () => onEnd?.();
    window.speechSynthesis.speak(utterance);
    return true;
  } catch {
    onEnd?.();
    return false;
  }
}

export function stopQuizSpeech(): void {
  if (typeof window !== "undefined" && "speechSynthesis" in window) {
    try {
      window.speechSynthesis.cancel();
    } catch {
      // ignore
    }
  }
}
