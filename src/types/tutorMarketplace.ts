export interface TutorQualification {
  title: string;
  institution: string;
  year: number;
  is_verified: boolean;
}

export interface TutorProfile {
  id: string;
  user_id: string;
  headline: string;
  bio: string;
  teaching_philosophy: string | null;
  qualifications: TutorQualification[];
  experience_years: number;
  subjects: string[];
  topics: string[];
  exam_types: string[];
  student_levels: string[];
  languages: string[];
  hourly_rate: number;
  offers_free_sessions: boolean;
  free_session_duration_minutes: number;
  paid_session_duration_minutes: number;
  teaching_formats: ('one_to_one' | 'group')[];
  max_group_size: number;
  group_session_rate: number;
  verification_status: 'pending' | 'verified' | 'rejected';
  verification_notes: string | null;
  id_document_url: string | null;
  cv_url: string | null;
  is_active: boolean;
  rating_average: number;
  total_reviews: number;
  total_sessions_completed: number;
  created_at: string;
  updated_at: string;
  // Joins
  profiles?: {
    name: string;
    avatar_url?: string;
  };
  tutor_availability?: TutorAvailability[];
}

export interface TutorAvailability {
  id: string;
  tutor_id: string;
  day_of_week: number; // 0 = Sunday, 1 = Monday, ...
  start_time: string; // HH:mm:ss
  end_time: string; // HH:mm:ss
  is_active: boolean;
}

export interface TutorBooking {
  id: string;
  booking_reference: string;
  tutor_id: string;
  student_id: string;
  subject: string;
  topic: string | null;
  session_format: 'one_to_one' | 'group';
  is_free: boolean;
  is_instant?: boolean;
  scheduled_start: string;
  scheduled_end: string;
  duration_minutes: number;
  amount_paid: number;
  platform_fee: number;
  tutor_earnings: number;
  payment_status: 'free' | 'pending' | 'paid' | 'refunded' | 'failed';
  payment_reference: string | null;
  status: 'pending_payment' | 'scheduled' | 'in_progress' | 'completed' | 'cancelled' | 'disputed';
  room_id: string;
  student_notes: string | null;
  cancellation_reason: string | null;
  cancelled_by: string | null;
  started_at: string | null;
  ended_at: string | null;
  created_at: string;
  updated_at: string;
  // Joins
  tutor_profiles?: TutorProfile;
  student?: {
    name: string;
  };
}

export interface TutorWallet {
  id: string;
  tutor_id: string;
  available_balance: number;
  pending_balance: number;
  total_withdrawn: number;
  bank_name: string | null;
  account_number: string | null;
  account_name: string | null;
  recipient_code: string | null;
  updated_at: string;
}

export interface TutorReview {
  id: string;
  booking_id: string;
  tutor_id: string;
  student_id: string;
  rating: number;
  review_text: string | null;
  is_public: boolean;
  created_at: string;
  student?: {
    name: string;
  };
}

export interface TutorPayout {
  id: string;
  tutor_id: string;
  amount: number;
  status: 'pending' | 'processing' | 'completed' | 'failed';
  transfer_reference: string | null;
  notes: string | null;
  created_at: string;
}

export interface TutorFilters {
  subject?: string;
  examType?: string;
  isFree?: boolean;
  maxPrice?: number;
  teachingFormat?: 'one_to_one' | 'group';
  studentLevel?: string;
  searchQuery?: string;
}

export interface TutorApplicationData {
  headline: string;
  bio: string;
  teaching_philosophy?: string;
  qualifications: TutorQualification[];
  experience_years: number;
  subjects: string[];
  topics?: string[];
  exam_types?: string[];
  student_levels?: string[];
  languages?: string[];
  hourly_rate: number;
  offers_free_sessions: boolean;
  teaching_formats: ('one_to_one' | 'group')[];
  id_document_url?: string;
  cv_url?: string;
}

export type TutoringPricingModel = 'per_hour' | 'per_session' | 'per_week' | 'programme' | 'negotiable';
export type TutoringBudgetType = 'fixed' | 'range' | 'negotiable';
export type TutoringDurationMode = 'one_time' | 'multiple_sessions' | 'weekly_recurring' | 'fixed_programme' | 'flexible_ongoing';
export type TutoringFundingModel = 'fully_funded' | 'per_session' | 'programme' | 'unfunded_first';
export type TutoringFundingStatus =
  | 'unfunded'
  | 'awaiting_payment'
  | 'funded'
  | 'partially_funded'
  | 'funding_failed'
  | 'funding_expired'
  | 'refunded'
  | 'payment_under_review';
export type TutoringRequestStatus =
  | 'draft'
  | 'open'
  | 'shortlisting'
  | 'tutor_selected'
  | 'in_progress'
  | 'completed'
  | 'cancelled'
  | 'withdrawn'
  | 'expired';
export type TutoringProposalStatus =
  | 'draft'
  | 'submitted'
  | 'viewed'
  | 'shortlisted'
  | 'accepted'
  | 'rejected'
  | 'withdrawn'
  | 'expired';

export interface TutoringRequestSchedule {
  id?: string;
  request_id?: string;
  schedule_kind: 'one_time' | 'recurring_weekly' | 'preferred_window' | 'alternative';
  day_of_week: number | null; // 0=Sun..6=Sat
  slot_index: number;
  specific_date?: string | null;
  start_time: string;
  end_time: string;
  duration_minutes: number;
  is_flexible: boolean;
  notes?: string | null;
}

export interface TutoringRequest {
  id: string;
  reference_code: string;
  student_id: string;
  title: string;
  subject: string;
  topics: string[];
  description: string;
  academic_level: string | null;
  preferred_language: string;
  teaching_format: 'online' | 'in_person' | 'hybrid';
  location_details: string | null;
  learning_objectives: string | null;
  expected_outcomes: string | null;
  pricing_model: TutoringPricingModel;
  budget_type: TutoringBudgetType;
  budget_fixed: number | null;
  budget_min: number | null;
  budget_max: number | null;
  currency: string;
  duration_mode: TutoringDurationMode;
  total_weeks: number | null;
  sessions_per_week: number | null;
  session_duration_minutes: number;
  total_sessions: number;
  total_hours: number;
  start_date: string | null;
  end_date: string | null;
  application_deadline: string | null;
  timezone: string;
  is_schedule_flexible: boolean;
  unavailable_notes: string | null;
  allow_unfunded_applications: boolean;
  funding_model: TutoringFundingModel;
  funding_status: TutoringFundingStatus;
  amount_funded: number;
  status: TutoringRequestStatus;
  selected_tutor_id: string | null;
  accepted_proposal_id: string | null;
  linked_booking_id: string | null;
  moderation_status: 'approved' | 'flagged' | 'suspended';
  moderation_notes: string | null;
  proposals_count: number;
  views_count: number;
  created_at: string;
  updated_at: string;
  student?: { name: string; avatar_url?: string | null };
  tutoring_request_schedules?: TutoringRequestSchedule[];
}

export interface TutoringProposal {
  id: string;
  request_id: string;
  tutor_id: string;
  tutor_user_id: string;
  intro_message: string;
  teaching_approach: string | null;
  learning_plan: string | null;
  pricing_model: TutoringPricingModel;
  proposed_price: number;
  proposed_total_price: number;
  proposed_session_duration_minutes: number;
  proposed_availability_notes: string | null;
  proposed_schedule: TutoringRequestSchedule[];
  is_within_budget: boolean;
  counter_offer_notes: string | null;
  status: TutoringProposalStatus;
  viewed_at: string | null;
  shortlisted_at: string | null;
  responded_at: string | null;
  created_at: string;
  updated_at: string;
  tutor_profiles?: TutorProfile;
  tutoring_requests?: TutoringRequest;
}

export interface TutoringRequestMessage {
  id: string;
  request_id: string;
  proposal_id: string;
  sender_id: string;
  recipient_id: string;
  message: string;
  attachment_url: string | null;
  is_price_counter: boolean;
  proposed_amount: number | null;
  read_at: string | null;
  created_at: string;
  sender?: { name: string };
}

export interface TutoringProgrammeSession {
  id: string;
  programme_id: string;
  booking_id: string | null;
  session_number: number;
  scheduled_start: string;
  scheduled_end: string;
  duration_minutes: number;
  room_id: string;
  session_price: number;
  platform_fee: number;
  tutor_net: number;
  funding_status: 'unfunded' | 'funded' | 'released' | 'refunded';
  status: 'scheduled' | 'in_progress' | 'completed' | 'rescheduled' | 'cancelled' | 'missed' | 'disputed';
  reschedule_requested_by: string | null;
  reschedule_proposed_start: string | null;
  reschedule_notes: string | null;
  cancellation_reason: string | null;
  cancelled_by: string | null;
  tutor_completed_at: string | null;
  student_confirmed_at: string | null;
  settled_at: string | null;
  notes: string | null;
}

export interface TutoringProgramme {
  id: string;
  reference_code: string;
  request_id: string | null;
  proposal_id: string | null;
  booking_id: string | null;
  student_id: string;
  tutor_id: string;
  title: string;
  subject: string;
  topics: string[];
  teaching_format: string;
  timezone: string;
  pricing_model: string;
  agreed_total_price: number;
  platform_fee: number;
  tutor_earnings: number;
  funding_model: string;
  funding_status: 'unfunded' | 'awaiting_payment' | 'funded' | 'partially_funded' | 'refunded';
  amount_funded: number;
  amount_released: number;
  total_sessions: number;
  completed_sessions: number;
  status: 'pending_funding' | 'active' | 'paused' | 'completed' | 'cancelled' | 'disputed';
  created_at: string;
  tutor_profiles?: TutorProfile;
  student?: { name: string };
  tutoring_programme_sessions?: TutoringProgrammeSession[];
}

export interface TutoringDispute {
  id: string;
  request_id: string | null;
  programme_id: string | null;
  session_id: string | null;
  opened_by: string;
  against_user_id: string | null;
  reason: string;
  description: string;
  requested_outcome: 'refund' | 'reschedule' | 'partial_refund' | 'other';
  status: 'open' | 'under_review' | 'resolved_refund' | 'resolved_release' | 'dismissed';
  admin_notes: string | null;
  resolved_at: string | null;
  created_at: string;
}


