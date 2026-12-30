import type { ClinicalStationMedia, ImagePinAnnotation, QuestionFormat } from "./clinicalLab";

export type ArenaMode = "steeplechase" | "osce" | "viva_voce";
export type ArenaRoomStatus = "draft" | "lobby" | "active" | "completed" | "cancelled";
export type ArenaPhase =
  | "draft"
  | "lobby"
  | "countdown"
  | "question_active"
  | "reveal"
  | "transition"
  | "paused"
  | "completed";

export type ArenaQuestionOrderMode =
  | "synchronized"
  | "individual_randomized"
  | "pool_randomized"
  | "station_randomized";

export type ArenaProgressionMode = "auto_timer" | "all_submitted" | "host_manual";
export type ArenaChartVisibilityMode = "live_after_submit" | "delayed" | "host_controlled" | "hidden";
export type ArenaRevealAnswersMode = "after_question" | "host_controlled" | "after_exam";
export type ArenaLeaderboardMode = "after_question" | "after_station" | "final_only" | "none";
export type ArenaPrivacyMode = "full_name" | "display_name" | "anonymous";
export type ArenaVivaParticipationMode =
  | "host_picks"
  | "volunteer"
  | "random"
  | "predefined_order"
  | "private_individual";

export interface ArenaScoringConfig {
  correct_points: number;
  wrong_penalty: number;
  unanswered_points: number;
  speed_bonus_max: number;
  station_bonus: number;
  reject_late: boolean;
}

export type ArenaSfxEvent =
  | "starting_bell"
  | "countdown_tick"
  | "start_signal"
  | "question_transition"
  | "station_transition"
  | "time_warning"
  | "time_up"
  | "correct"
  | "incorrect"
  | "leaderboard_reveal"
  | "victory";

export interface ArenaAudioSettings {
  sfx_enabled: boolean;
  disabled_sfx?: Partial<Record<ArenaSfxEvent, boolean>>;
  music_enabled: boolean;
  music_track: "calm_focus" | "competitive_pulse" | "clinical_ambient" | "custom";
  music_volume: number; // 0..1
  loop_music: boolean;
  duck_during_speech: boolean;
  play_in_lobby: boolean;
  play_in_countdown: boolean;
  play_in_exam: boolean;
  play_in_leaderboard: boolean;
  custom_sfx: Partial<Record<ArenaSfxEvent, string>>;
  custom_music_url: string | null;
}

export interface ArenaRoom {
  id: string;
  room_code: string;
  title: string;
  description?: string | null;
  subject?: string | null;
  academic_level?: string | null;
  category?: string | null;
  instructions?: string | null;
  template_id?: string | null;
  host_id: string;
  co_host_ids: string[];
  exam_type: string;
  arena_mode: ArenaMode;
  is_public: boolean;
  is_locked: boolean;
  status: ArenaRoomStatus;
  phase: ArenaPhase;
  station_ids: string[];
  station_duration_seconds: number;
  max_participants: number;
  current_question_index: number;
  current_station_index: number;
  countdown_seconds: number;
  transition_seconds: number;
  scheduled_start?: string | null;
  started_at?: string | null;
  ended_at?: string | null;
  question_started_at?: string | null;
  question_ends_at?: string | null;
  countdown_ends_at?: string | null;
  transition_ends_at?: string | null;
  pause_remaining_seconds?: number | null;
  question_order_mode: ArenaQuestionOrderMode;
  randomize_options: boolean;
  allow_late_join: boolean;
  allow_late_between_stations: boolean;
  allow_reconnect: boolean;
  allow_pausing: boolean;
  allow_review_previous: boolean;
  progression_mode: ArenaProgressionMode;
  chart_visibility_mode: ArenaChartVisibilityMode;
  reveal_answers_mode: ArenaRevealAnswersMode;
  chart_revealed: boolean;
  answer_revealed: boolean;
  explanation_revealed: boolean;
  leaderboard_mode: ArenaLeaderboardMode;
  privacy_mode: ArenaPrivacyMode;
  active_speaker_id?: string | null;
  allow_open_discussion: boolean;
  viva_participation_mode: ArenaVivaParticipationMode;
  per_question_durations: Record<string, number>;
  scoring_config: ArenaScoringConfig;
  audio_settings: ArenaAudioSettings;
  created_at: string;
  updated_at?: string;
}

export interface ArenaParticipant {
  id: string;
  room_id: string;
  user_id: string;
  display_name: string;
  anonymous_alias?: string | null;
  is_ready: boolean;
  connection_status: "connected" | "reconnecting" | "disconnected" | "removed";
  last_seen_at: string;
  score: number;
  percentage: number;
  correct_count: number;
  incorrect_count: number;
  unanswered_count: number;
  total_response_time_ms: number;
  streak: number;
  current_question_idx: number;
  is_removed: boolean;
  is_co_host: boolean;
  mic_requested: boolean;
  mic_approved: boolean;
  joined_at: string;
  completed_at?: string | null;
}

export interface ArenaRubricItem {
  id: string;
  category: string;
  criterion_text: string;
  max_marks: number;
  is_critical_safety: boolean;
}

export interface ArenaClickTarget {
  x: number;
  y: number;
  radius: number;
  label?: string;
}

export interface ArenaStation {
  id: string;
  station_order: number;
  station_type: string;
  title: string;
  subject: string;
  topic?: string | null;
  difficulty: string;
  duration_seconds: number;
  candidate_instructions?: string | null;
  question_prompt: string;
  question_format: QuestionFormat | string;
  options: string[];
  pins_or_hotspots: ImagePinAnnotation[];
  anatomy_model_key?: string | null;
  anatomy_asset_key?: string | null;
  sub_questions?: unknown[];
  clinical_data: Record<string, unknown>;
  max_marks: number;
  learning_objectives?: string | null;
  has_click_target: boolean;
  arena_click_target?: ArenaClickTarget | null;
  media: ClinicalStationMedia[];
  rubrics: ArenaRubricItem[];
  answer_key?: {
    correct_answer?: Record<string, unknown>;
    explanation?: string;
    model_answer?: string;
    examiner_instructions?: string;
  } | null;
}

export interface ArenaAnswerSubmissionResult {
  id: string;
  submitted: boolean;
  response_time_ms: number;
  is_correct: boolean | null;
  points_awarded: number | null;
}

export interface ArenaQuestionDistribution {
  can_view_chart: boolean;
  has_submitted: boolean;
  total_participants: number;
  submitted_count: number;
  distribution: Array<{
    option_index: number;
    count: number;
    percentage: number;
  }>;
}

export interface ArenaOsceAssessment {
  id: string;
  room_id: string;
  station_id: string;
  candidate_user_id: string;
  examiner_user_id?: string | null;
  checklist_scores: Array<{
    rubric_id: string;
    criterion_text: string;
    awarded: number;
    max_marks: number;
    met: boolean;
  }>;
  global_rating: "clear_fail" | "borderline_fail" | "borderline_pass" | "clear_pass" | "distinction";
  critical_fail: boolean;
  total_marks: number;
  max_marks: number;
  examiner_comments?: string | null;
  updated_at: string;
}

export interface ArenaVivaAssessment {
  id: string;
  room_id: string;
  station_id: string;
  candidate_user_id: string;
  examiner_user_id?: string | null;
  response_mode: "voice" | "text" | "hybrid";
  transcript_text?: string | null;
  follow_up_prompt?: string | null;
  rubric_scores: {
    knowledge_accuracy: number;
    completeness: number;
    clinical_reasoning: number;
    communication: number;
    relevance: number;
  };
  ai_advisory?: Record<string, unknown> | null;
  total_score: number;
  max_marks: number;
  examiner_feedback?: string | null;
  status: "pending" | "in_progress" | "graded";
  updated_at: string;
}

export interface ArenaJoinBundle {
  room: ArenaRoom;
  participant: ArenaParticipant;
  is_host: boolean;
  server_now: string;
  stations: ArenaStation[];
}

export interface ArenaSessionReport {
  room: ArenaRoom;
  is_host: boolean;
  leaderboard: Array<{
    user_id: string;
    display_name: string;
    score: number;
    percentage: number;
    correct_count: number;
    incorrect_count: number;
    total_response_time_ms: number;
    streak: number;
    connection_status: string;
  }>;
  my_answers: Array<Record<string, unknown>>;
  all_answers: Array<Record<string, unknown>>;
  question_stats: Array<{
    station_id: string;
    total_attempts: number;
    correct_count: number;
    accuracy_pct: number;
    avg_response_ms: number;
  }>;
  osce_assessments: ArenaOsceAssessment[];
  viva_assessments: ArenaVivaAssessment[];
  stations: ArenaStation[];
}
