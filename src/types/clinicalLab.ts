export type JsonValue = string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue };
export type JsonObject = Record<string, unknown>;

export interface UserProfileHeader {
  id?: string;
  name?: string | null;
  is_premium?: boolean | null;
}

export interface ClinicalMatchingOptions {
  left?: string[];
  right?: string[];
}

export interface ClinicalRubricEvaluation {
  id: string;
  attempt_id: string;
  station_id: string;
  score_awarded: number;
  max_marks: number;
  grading_status: string;
  clinical_exam_stations?: {
    title?: string;
    subject?: string;
    station_type?: string;
  } | null;
}

export interface ClinicalCorrectAnswerPayload {
  selectedIndex?: number;
  selectedIndices?: string[];
  text?: string;
  aliases?: string[];
  numericValue?: number;
  tolerance?: number;
  pairs?: Record<string, string>;
  structureId?: string;
  diagnosis?: string;
}

export type ClinicalExamType =
  | "steeplechase"
  | "osce"
  | "clinical_case"
  | "viva_voce"
  | "anatomy_3d"
  | "interpretation"
  | "procedural"
  | "mock_exam";

export type ClinicalExamMode = "practice" | "mock_exam" | "challenge" | "institutional";

export type QuestionFormat =
  | "mcq"
  | "single_answer"
  | "multiple_response"
  | "short_answer"
  | "image_id"
  | "diagram_label"
  | "clinical_interpretation"
  | "matching"
  | "numerical"
  | "structured"
  | "osce_encounter"
  | "case_simulation"
  | "viva_oral"
  | "anatomy_3d_pin"
  | "procedural_checklist";

export type PatientPersonality =
  | "cooperative"
  | "anxious"
  | "confused"
  | "reluctant"
  | "talkative"
  | "communication_difficulty";

export interface ClinicalTemplate {
  id: string;
  title: string;
  slug?: string | null;
  description: string | null;
  exam_type: ClinicalExamType;
  mode_default: ClinicalExamMode;
  faculty?: string | null;
  programme_id?: string | null;
  institution_id?: string | null;
  course_id?: string | null;
  source_collection_id?: string | null;
  subject: string;
  course_discipline?: string | null;
  topic?: string | null;
  subtopic?: string | null;
  difficulty: string;
  total_stations: number;
  default_station_seconds: number;
  total_duration_seconds: number;
  pass_mark_percent: number;
  allow_revisit: boolean;
  allow_skip: boolean;
  allow_early_submit: boolean;
  reveal_answers_after: boolean;
  shuffle_stations: boolean;
  is_published: boolean;
  is_ai_generated: boolean;
  approval_status: "draft" | "pending_review" | "approved" | "archived";
  scheduled_start?: string | null;
  scheduled_end?: string | null;
  created_by?: string | null;
  created_at: string;
}

export type ClinicalImageModality =
  | "cadaveric_dissection"
  | "specimen_photo"
  | "gross_anatomy"
  | "histology"
  | "pathology"
  | "radiology_cxr"
  | "radiology_ct"
  | "radiology_mri"
  | "radiology_ultrasound"
  | "radiology_axr"
  | "ecg"
  | "clinical_photo"
  | "dermatology"
  | "ophthalmology"
  | "lab_result"
  | "diagram"
  | "other";

export type ClinicalImageSourceType =
  | "file_upload"
  | "camera_capture"
  | "university_library"
  | "institutional_collection"
  | "external_url";

export type ClinicalImageLicenseType =
  | "private_study"
  | "cc_by_4"
  | "cc_by_sa_4"
  | "cc0_public_domain"
  | "institutional_licensed"
  | "educational_fair_use_pending"
  | "copyrighted_permission_granted";

export type ClinicalImageVisibility =
  | "private"
  | "personal_practice"
  | "shared_review"
  | "institutional"
  | "community_approved";

export type OsceMediaRevealTiming = "immediate" | "on_request" | "examiner_controlled";

export interface ImageCropRect {
  x: number;
  y: number;
  width: number;
  height: number;
  rotation?: 0 | 90 | 180 | 270;
}

export interface ImagePinAnnotation {
  id: string;
  label: string;
  x: number;
  y: number;
  hint?: string;
}

export interface StationSubQuestion {
  id: string;
  pin_id?: string | null;
  pin_label?: string | null;
  order: number;
  prompt: string;
  format: "short_answer" | "single_answer" | "mcq" | "image_id" | "clinical_interpretation";
  options?: string[];
  marks: number;
  hint?: string;
}

export interface StationSubAnswer {
  question_id: string;
  pin_id?: string | null;
  format: StationSubQuestion["format"];
  marks: number;
  correct_answer: ClinicalCorrectAnswerPayload;
  explanation?: string;
}

export interface AiImageAnalysisDraft {
  suggested_region?: string;
  suggested_modality?: ClinicalImageModality;
  image_quality_note?: string;
  uncertainty_level?: "low" | "moderate" | "high";
  uncertainty_warnings?: string[];
  visible_structures?: Array<{
    name: string;
    confidence: "low" | "moderate" | "high";
    rationale: string;
  }>;
  draft_questions?: Array<{
    prompt: string;
    format: "short_answer" | "mcq";
    difficulty: "easy" | "medium" | "hard";
    options?: string[];
    suggested_answer: string;
    explanation: string;
    suggested_marks: number;
  }>;
  suggested_rubric_criteria?: string[];
  disclaimer?: string;
  analyzed_at?: string;
}

export interface ClinicalAnatomyAsset {
  id: string;
  asset_key: string;
  name: string;
  anatomical_system: string;
  anatomical_region: string;
  description?: string | null;
  glb_url: string;
  fallback_glb_urls: string[];
  file_size_bytes?: number | null;
  mesh_count?: number | null;
  layer_order: number;
  layer_name: string;
  camera_target: [number, number, number];
  camera_position: [number, number, number];
  structure_keywords: string[];
  supported_features: Record<string, boolean>;
  source_name: string;
  source_url: string;
  license_name: string;
  license_url: string;
  attribution_text: string;
  availability_status: "available" | "cached" | "maintenance" | "unavailable";
  is_active: boolean;
}

export interface ClinicalImageAsset {
  id: string;
  title: string;
  description?: string | null;
  modality: ClinicalImageModality;
  anatomical_region?: string | null;
  anatomical_topic?: string | null;
  linked_model_key?: string | null;
  source_type: ClinicalImageSourceType;
  external_source_url?: string | null;
  storage_bucket: string;
  storage_path?: string | null;
  thumbnail_path?: string | null;
  original_filename?: string | null;
  mime_type?: string | null;
  width?: number | null;
  height?: number | null;
  file_size_bytes?: number | null;
  is_labelled: boolean;
  annotations: ImagePinAnnotation[];
  copyright_owner?: string | null;
  license_type: ClinicalImageLicenseType;
  attribution_text?: string | null;
  permission_status: "private_only" | "permission_declared" | "verified_institutional" | "open_license" | "rejected";
  intended_use: "personal_study" | "personal_steeplechase" | "shared_collection" | "institutional_exam" | "community_publication";
  redistribution_permitted: boolean;
  privacy_confirmed: boolean;
  metadata_stripped: boolean;
  visibility: ClinicalImageVisibility;
  approval_status: "private" | "pending_review" | "approved" | "rejected";
  review_notes?: string | null;
  ai_analysis_draft?: AiImageAnalysisDraft | null;
  uploaded_by: string;
  created_at: string;
  signed_url?: string | null;
  thumbnail_signed_url?: string | null;
}

export interface OscePendingMediaTrigger {
  id: string;
  media_category: string;
  reveal_timing: OsceMediaRevealTiming;
  reveal_label: string;
}

export interface ClinicalStationMedia {
  id: string;
  image_asset_id?: string | null;
  media_type: "image" | "diagram" | "ecg" | "radiology" | "histology" | "pathology" | "video" | "audio" | "model_3d";
  media_category?: string | null;
  title?: string | null;
  caption?: string | null;
  public_url?: string | null;
  storage_path?: string | null;
  angle_label?: string | null;
  annotations?: ImagePinAnnotation[];
  reveal_timing?: OsceMediaRevealTiming;
  reveal_label?: string | null;
  reveal_trigger_keywords?: string[];
  crop_rect?: ImageCropRect | null;
  display_metadata?: Record<string, unknown>;
}

export interface ClinicalPatientHeader {
  patient_name: string;
  age: number;
  gender: string;
  occupation?: string | null;
  presenting_complaint: string;
  personality: PatientPersonality;
  voice_id?: string | null;
  opening_statement?: string | null;
}

export interface ClinicalCaseInvestigationItem {
  id: string;
  name: string;
  category: string;
  cost_label?: string;
  result?: string;
  ordered_at?: string;
}

export interface ClinicalCaseHeader {
  patient_summary: string;
  vitals: Record<string, string>;
  available_investigations: ClinicalCaseInvestigationItem[];
  differential_options: string[];
}

export interface ClinicalRubricCriterion {
  id: string;
  category: string;
  criterion_text: string;
  max_marks: number;
  is_critical_safety: boolean;
}

export interface ClinicalStation {
  id: string;
  template_id?: string | null;
  station_order: number;
  station_type: Exclude<ClinicalExamType, "mock_exam">;
  title: string;
  subject: string;
  topic?: string | null;
  subtopic?: string | null;
  difficulty: string;
  duration_seconds: number;
  candidate_instructions?: string | null;
  question_prompt: string;
  question_format: QuestionFormat;
  options: string[] | ClinicalMatchingOptions;
  pins_or_hotspots: Array<{ id: string; label: string; x: number; y: number; hint?: string }>;
  sub_questions?: StationSubQuestion[];
  linked_image_asset_id?: string | null;
  anatomy_model_key?: string | null;
  anatomy_asset_key?: string | null;
  clinical_data: Record<string, unknown>;
  max_marks: number;
  media: ClinicalStationMedia[];
  pending_media_triggers?: OscePendingMediaTrigger[];
  patient_header?: ClinicalPatientHeader | null;
  case_header?: ClinicalCaseHeader | null;
  rubric_summary?: ClinicalRubricCriterion[];
}

export interface ConversationTurn {
  role: "student" | "patient" | "examiner" | "system";
  text: string;
  timestamp: string;
}

export interface RubricBreakdownItem {
  rubric_id: string;
  category: string;
  criterion_text: string;
  max_marks: number;
  awarded_marks: number;
  achieved: boolean;
  is_critical_safety: boolean;
  evidence: string;
}

export interface ClinicalStationResponse {
  id: string;
  station_id: string;
  station_index: number;
  response_payload: Record<string, unknown>;
  conversation_history: ConversationTurn[];
  revealed_investigations: ClinicalCaseInvestigationItem[];
  revealed_media_ids?: string[];
  time_spent_seconds: number;
  is_correct: boolean | null;
  score_awarded: number;
  max_marks: number;
  grading_status: "pending" | "auto_graded" | "ai_graded" | "flagged_for_review" | "educator_overridden";
  rubric_breakdown: RubricBreakdownItem[];
  ai_feedback: Record<string, unknown>;
  educator_override_score?: number | null;
  educator_override_notes?: string | null;
}

export interface ClinicalExamAttempt {
  id: string;
  user_id: string;
  template_id?: string | null;
  room_id?: string | null;
  exam_type: ClinicalExamType;
  mode: ClinicalExamMode;
  title: string;
  subject: string;
  topic?: string | null;
  difficulty?: string | null;
  station_ids: string[];
  current_station_index: number;
  station_durations: Record<string, number>;
  station_started_at: string;
  started_at: string;
  expires_at: string;
  submitted_at?: string | null;
  status: "in_progress" | "completed" | "expired" | "abandoned";
  allow_revisit: boolean;
  allow_skip: boolean;
  allow_early_submit: boolean;
  reveal_answers_after: boolean;
  total_score: number;
  max_score: number;
  percentage: number;
  correct_count: number;
  incorrect_count: number;
  unanswered_count: number;
  time_taken_seconds: number;
  topic_breakdown: Record<string, { earned: number; max: number; correct: number; total: number }>;
}

export interface ClinicalAttemptBundle {
  attempt: ClinicalExamAttempt;
  server_now: string;
  remaining_seconds: number;
  stations: ClinicalStation[];
  responses: Record<string, ClinicalStationResponse>;
  answer_keys: Record<
    string,
    {
      correct_answer: ClinicalCorrectAnswerPayload;
      sub_answers?: StationSubAnswer[];
      explanation?: string;
      model_answer?: string;
    }
  >;
}

export interface ClinicalStudentAnalytics {
  summary: {
    total_attempts: number;
    average_score: number;
    best_score: number;
    pass_rate: number;
    total_time_minutes: number;
  };
  by_subject: Array<{
    subject: string;
    attempts: number;
    avg_percentage: number;
    best_percentage: number;
  }>;
  by_type: Array<{
    exam_type: string;
    attempts: number;
    avg_percentage: number;
  }>;
  recent_attempts: Array<ClinicalExamAttempt>;
}

export interface ClinicalExamRoom {
  id: string;
  room_code: string;
  title: string;
  template_id?: string | null;
  host_id: string;
  exam_type: string;
  is_public: boolean;
  status: "lobby" | "active" | "completed";
  station_ids: string[];
  station_duration_seconds: number;
  max_participants: number;
  started_at?: string | null;
  created_at: string;
}

export interface ClinicalExamParticipant {
  id: string;
  room_id: string;
  user_id: string;
  display_name: string;
  is_ready: boolean;
  attempt_id?: string | null;
  score: number;
  percentage: number;
  joined_at: string;
  completed_at?: string | null;
}

export interface ClinicalSkillSubmission {
  id: string;
  user_id: string;
  station_id?: string | null;
  procedure_key: string;
  procedure_name: string;
  video_storage_path?: string | null;
  video_url?: string | null;
  checklist_self_eval: Array<{ step: string; completed: boolean }>;
  notes?: string | null;
  status: "submitted" | "ai_prechecked" | "reviewed" | "passed" | "needs_practice";
  ai_preliminary_observations: Record<string, unknown>;
  reviewer_score?: number | null;
  reviewer_feedback?: string | null;
  reviewed_at?: string | null;
  created_at: string;
}
