import { supabase } from "@/integrations/supabase/client";
import {
  TutorProfile,
  TutoringRequest,
  TutoringRequestSchedule,
  TutoringProposal,
  TutoringRequestMessage,
  TutoringProgramme,
  TutoringProgrammeSession,
  TutoringDispute,
  TutoringPricingModel,
  TutoringBudgetType,
  TutoringDurationMode,
  TutoringFundingModel,
} from "@/types/tutorMarketplace";

const db = supabase as any;

export const DAY_NAMES = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];

export const PRICING_MODEL_LABELS: Record<TutoringPricingModel, string> = {
  per_hour: "Per Hour",
  per_session: "Per Session",
  per_week: "Per Week",
  programme: "Complete Programme",
  negotiable: "Negotiable",
};

export const DURATION_MODE_LABELS: Record<TutoringDurationMode, string> = {
  one_time: "One-Time Session",
  multiple_sessions: "Multiple Sessions",
  weekly_recurring: "Weekly Recurring",
  fixed_programme: "Fixed-Duration Programme",
  flexible_ongoing: "Flexible Ongoing",
};

export const FUNDING_STATUS_META: Record<
  string,
  { label: string; className: string }
> = {
  unfunded: {
    label: "Unfunded",
    className: "bg-secondary text-muted-foreground border-border",
  },
  awaiting_payment: {
    label: "Awaiting Payment",
    className: "bg-amber-500/15 text-amber-400 border-amber-500/30",
  },
  funded: {
    label: "Funded (Escrow Protected)",
    className: "bg-emerald-500/15 text-emerald-400 border-emerald-500/30",
  },
  partially_funded: {
    label: "Partially Funded",
    className: "bg-blue-500/15 text-blue-400 border-blue-500/30",
  },
  funding_failed: {
    label: "Funding Failed",
    className: "bg-destructive/15 text-destructive border-destructive/30",
  },
  funding_expired: {
    label: "Funding Expired",
    className: "bg-destructive/15 text-destructive border-destructive/30",
  },
  refunded: {
    label: "Refunded",
    className: "bg-slate-500/15 text-slate-300 border-slate-500/30",
  },
  payment_under_review: {
    label: "Payment Under Review",
    className: "bg-amber-500/15 text-amber-400 border-amber-500/30",
  },
};

export function formatRequestBudgetLabel(req: Pick<
  TutoringRequest,
  "budget_type" | "pricing_model" | "budget_fixed" | "budget_min" | "budget_max" | "currency"
>): string {
  const unitMap: Record<TutoringPricingModel, string> = {
    per_hour: "/hr",
    per_session: "/session",
    per_week: "/week",
    programme: " total",
    negotiable: "",
  };
  const suffix = unitMap[req.pricing_model] || "";
  if (req.budget_type === "negotiable" || req.pricing_model === "negotiable") {
    if (req.budget_fixed && req.budget_fixed > 0) {
      return `~₦${Number(req.budget_fixed).toLocaleString()}${suffix} (Negotiable)`;
    }
    return "Negotiable Budget";
  }
  if (req.budget_type === "range" && req.budget_min != null && req.budget_max != null) {
    return `₦${Number(req.budget_min).toLocaleString()} – ₦${Number(req.budget_max).toLocaleString()}${suffix}`;
  }
  if (req.budget_fixed != null && req.budget_fixed > 0) {
    return `₦${Number(req.budget_fixed).toLocaleString()}${suffix}`;
  }
  return "Open to Proposals";
}

export async function dispatchTutoringNotification(params: {
  userId: string;
  title: string;
  message: string;
  actionUrl: string;
  type?: string;
}) {
  try {
    await supabase.functions.invoke("send-marketplace-notification", {
      body: {
        action: "send",
        userId: params.userId,
        title: params.title,
        message: params.message,
        actionUrl: params.actionUrl,
        type: params.type || "system",
      },
    });
  } catch (err) {
    console.warn("Notification dispatch warning:", err);
    await supabase.from("notifications").insert({
      user_id: params.userId,
      type: params.type || "system",
      title: params.title,
      message: params.message,
      action_url: params.actionUrl,
    });
  }
}

export interface CreateTutoringRequestInput {
  studentId: string;
  title: string;
  subject: string;
  topics: string[];
  description: string;
  academicLevel?: string;
  preferredLanguage?: string;
  teachingFormat: "online" | "in_person" | "hybrid";
  locationDetails?: string;
  learningObjectives?: string;
  expectedOutcomes?: string;
  pricingModel: TutoringPricingModel;
  budgetType: TutoringBudgetType;
  budgetFixed?: number | null;
  budgetMin?: number | null;
  budgetMax?: number | null;
  durationMode: TutoringDurationMode;
  totalWeeks?: number | null;
  sessionsPerWeek?: number | null;
  sessionDurationMinutes: number;
  totalSessions: number;
  totalHours: number;
  startDate?: string | null;
  endDate?: string | null;
  applicationDeadline?: string | null;
  timezone: string;
  isScheduleFlexible: boolean;
  unavailableNotes?: string;
  allowUnfundedApplications: boolean;
  fundingModel: TutoringFundingModel;
  publishStatus: "draft" | "open";
  schedules: TutoringRequestSchedule[];
}

export async function createTutoringRequest(
  input: CreateTutoringRequestInput
): Promise<TutoringRequest> {
  const { data: reqRow, error } = await db
    .from("tutoring_requests")
    .insert({
      student_id: input.studentId,
      title: input.title.trim(),
      subject: input.subject.trim(),
      topics: input.topics,
      description: input.description.trim(),
      academic_level: input.academicLevel || null,
      preferred_language: input.preferredLanguage || "English",
      teaching_format: input.teachingFormat,
      location_details: input.locationDetails || null,
      learning_objectives: input.learningObjectives || null,
      expected_outcomes: input.expectedOutcomes || null,
      pricing_model: input.pricingModel,
      budget_type: input.budgetType,
      budget_fixed: input.budgetFixed ?? null,
      budget_min: input.budgetMin ?? null,
      budget_max: input.budgetMax ?? null,
      duration_mode: input.durationMode,
      total_weeks: input.totalWeeks ?? null,
      sessions_per_week: input.sessionsPerWeek ?? null,
      session_duration_minutes: Math.max(30, input.sessionDurationMinutes || 60),
      total_sessions: Math.max(1, input.totalSessions || 1),
      total_hours: Math.max(0.5, input.totalHours || 1),
      start_date: input.startDate || null,
      end_date: input.endDate || null,
      application_deadline: input.applicationDeadline || null,
      timezone: input.timezone || "Africa/Lagos",
      is_schedule_flexible: input.isScheduleFlexible,
      unavailable_notes: input.unavailableNotes || null,
      allow_unfunded_applications: input.allowUnfundedApplications,
      funding_model: input.fundingModel,
      status: input.publishStatus,
    })
    .select("*")
    .single();

  if (error || !reqRow) {
    throw new Error(error?.message || "Failed to create tutoring request");
  }

  if (input.schedules.length > 0) {
    const schedulePayload = input.schedules.map((s, idx) => ({
      request_id: reqRow.id,
      schedule_kind: s.schedule_kind,
      day_of_week: s.day_of_week,
      slot_index: s.slot_index || idx + 1,
      specific_date: s.specific_date || null,
      start_time: s.start_time,
      end_time: s.end_time,
      duration_minutes: s.duration_minutes || input.sessionDurationMinutes || 60,
      is_flexible: Boolean(s.is_flexible),
      notes: s.notes || null,
    }));
    const { error: schedErr } = await db
      .from("tutoring_request_schedules")
      .insert(schedulePayload);
    if (schedErr) {
      console.warn("Could not save schedules:", schedErr);
    }
  }

  return reqRow as TutoringRequest;
}

export async function fetchStudentRequests(studentId: string): Promise<TutoringRequest[]> {
  const { data, error } = await db
    .from("tutoring_requests")
    .select("*, tutoring_request_schedules(*)")
    .eq("student_id", studentId)
    .order("created_at", { ascending: false });
  if (error) {
    console.error("Error loading student requests:", error);
    return [];
  }
  return (data || []) as TutoringRequest[];
}

export async function fetchOpenRequestBoard(filters?: {
  subject?: string;
  fundingFilter?: "all" | "funded" | "unfunded";
  teachingFormat?: string;
  searchQuery?: string;
}): Promise<TutoringRequest[]> {
  let query = db
    .from("tutoring_requests")
    .select("*, student:student_id(name), tutoring_request_schedules(*)")
    .in("status", ["open", "shortlisting"])
    .eq("moderation_status", "approved")
    .order("created_at", { ascending: false });

  if (filters?.subject && filters.subject !== "all") {
    query = query.ilike("subject", `%${filters.subject}%`);
  }
  if (filters?.fundingFilter === "funded") {
    query = query.eq("funding_status", "funded");
  } else if (filters?.fundingFilter === "unfunded") {
    query = query.eq("funding_status", "unfunded");
  }
  if (filters?.teachingFormat && filters.teachingFormat !== "all") {
    query = query.eq("teaching_format", filters.teachingFormat);
  }

  const { data, error } = await query;
  if (error) {
    console.error("Error loading open request board:", error);
    return [];
  }

  let rows = (data || []) as TutoringRequest[];
  if (filters?.searchQuery?.trim()) {
    const q = filters.searchQuery.trim().toLowerCase();
    rows = rows.filter(
      (r) =>
        r.title.toLowerCase().includes(q) ||
        r.subject.toLowerCase().includes(q) ||
        r.description.toLowerCase().includes(q) ||
        (r.topics || []).some((t) => t.toLowerCase().includes(q)) ||
        r.reference_code.toLowerCase().includes(q)
    );
  }
  return rows;
}

export async function updateTutoringRequestStatus(
  requestId: string,
  status: TutoringRequest["status"]
) {
  const { error } = await db
    .from("tutoring_requests")
    .update({ status, updated_at: new Date().toISOString() })
    .eq("id", requestId);
  if (error) throw error;
}

export async function fetchProposalsForRequest(requestId: string): Promise<TutoringProposal[]> {
  const { data, error } = await db
    .from("tutoring_proposals")
    .select("*, tutor_profiles(*, profiles:user_id(name, avatar_url))")
    .eq("request_id", requestId)
    .order("created_at", { ascending: false });
  if (error) {
    console.error("Error loading request proposals:", error);
    return [];
  }
  return (data || []) as TutoringProposal[];
}

export async function fetchTutorOwnProposals(tutorId: string): Promise<TutoringProposal[]> {
  const { data, error } = await db
    .from("tutoring_proposals")
    .select("*, tutoring_requests(*, student:student_id(name), tutoring_request_schedules(*))")
    .eq("tutor_id", tutorId)
    .order("created_at", { ascending: false });
  if (error) {
    console.error("Error loading tutor proposals:", error);
    return [];
  }
  return (data || []) as TutoringProposal[];
}

export async function submitTutorProposal(params: {
  request: TutoringRequest;
  tutor: TutorProfile;
  introMessage: string;
  teachingApproach?: string;
  learningPlan?: string;
  pricingModel: TutoringPricingModel;
  proposedPrice: number;
  proposedTotalPrice: number;
  proposedSessionDurationMinutes: number;
  proposedAvailabilityNotes?: string;
  counterOfferNotes?: string;
}): Promise<TutoringProposal> {
  const reqMax = params.request.budget_max ?? params.request.budget_fixed;
  const withinBudget =
    params.request.budget_type === "negotiable" ||
    !reqMax ||
    params.proposedPrice <= Number(reqMax);

  const { data, error } = await db
    .from("tutoring_proposals")
    .insert({
      request_id: params.request.id,
      tutor_id: params.tutor.id,
      tutor_user_id: params.tutor.user_id,
      intro_message: params.introMessage.trim(),
      teaching_approach: params.teachingApproach?.trim() || null,
      learning_plan: params.learningPlan?.trim() || null,
      pricing_model: params.pricingModel,
      proposed_price: params.proposedPrice,
      proposed_total_price: params.proposedTotalPrice,
      proposed_session_duration_minutes: params.proposedSessionDurationMinutes,
      proposed_availability_notes: params.proposedAvailabilityNotes?.trim() || null,
      is_within_budget: withinBudget,
      counter_offer_notes: params.counterOfferNotes?.trim() || null,
      status: "submitted",
    })
    .select("*, tutor_profiles(*, profiles:user_id(name, avatar_url))")
    .single();

  if (error || !data) {
    throw new Error(error?.message || "Failed to submit proposal");
  }

  await dispatchTutoringNotification({
    userId: params.request.student_id,
    title: `New Tutor Proposal on "${params.request.title}"`,
    message: `${params.tutor.profiles?.name || "A verified tutor"} submitted a proposal for ₦${Number(params.proposedTotalPrice || params.proposedPrice).toLocaleString()}. Review and compare proposals now.`,
    actionUrl: `/tutors?tab=my-requests&request=${params.request.id}`,
  });

  return data as TutoringProposal;
}

export async function updateProposalStatus(
  proposalId: string,
  status: TutoringProposal["status"]
) {
  const patch: Record<string, any> = {
    status,
    updated_at: new Date().toISOString(),
  };
  if (status === "viewed") patch.viewed_at = new Date().toISOString();
  if (status === "shortlisted") patch.shortlisted_at = new Date().toISOString();
  if (status === "rejected" || status === "withdrawn") patch.responded_at = new Date().toISOString();

  const { error } = await db
    .from("tutoring_proposals")
    .update(patch)
    .eq("id", proposalId);
  if (error) throw error;
}

export async function acceptProposalAtomically(params: {
  proposal: TutoringProposal;
  agreedTotalPrice?: number;
}): Promise<{ programme_id: string; booking_id: string; room_id: string; is_funded: boolean }> {
  const { data, error } = await supabase.rpc("accept_tutoring_proposal", {
    p_proposal_id: params.proposal.id,
    p_agreed_total_price: params.agreedTotalPrice ?? null,
  } as any);

  if (error) {
    throw new Error(error.message || "Could not accept proposal");
  }

  await dispatchTutoringNotification({
    userId: params.proposal.tutor_user_id,
    title: "Your Tutoring Proposal Was Accepted!",
    message: `A student selected your proposal! Open your Tutor Dashboard to view the confirmed schedule and enter the tutoring classroom.`,
    actionUrl: "/tutor/dashboard?tab=programmes",
  });

  return data as { programme_id: string; booking_id: string; room_id: string; is_funded: boolean };
}

export async function initiateOpenTutoringCheckout(params: {
  fundingScope: "request" | "programme" | "single_session";
  requestId?: string;
  programmeId?: string;
  sessionId?: string;
  amountNGN?: number;
}): Promise<{ url: string; sessionId: string; fundingId: string }> {
  const { data, error } = await supabase.functions.invoke("create-tutor-checkout", {
    body: params,
  });
  if (error) throw new Error(error.message || "Failed to initialize Stripe checkout");
  if (data?.error) throw new Error(data.error);
  if (!data?.url) throw new Error("Stripe checkout did not return a payment URL");
  return data;
}

export async function fetchProposalMessages(proposalId: string): Promise<TutoringRequestMessage[]> {
  const { data, error } = await db
    .from("tutoring_request_messages")
    .select("*, sender:sender_id(name)")
    .eq("proposal_id", proposalId)
    .order("created_at", { ascending: true });
  if (error) {
    console.error("Error fetching negotiation messages:", error);
    return [];
  }
  return (data || []) as TutoringRequestMessage[];
}

export async function sendProposalMessage(params: {
  requestId: string;
  proposalId: string;
  senderId: string;
  recipientId: string;
  message: string;
  isPriceCounter?: boolean;
  proposedAmount?: number | null;
}): Promise<TutoringRequestMessage> {
  const { data, error } = await db
    .from("tutoring_request_messages")
    .insert({
      request_id: params.requestId,
      proposal_id: params.proposalId,
      sender_id: params.senderId,
      recipient_id: params.recipientId,
      message: params.message.trim(),
      is_price_counter: Boolean(params.isPriceCounter),
      proposed_amount: params.proposedAmount ?? null,
    })
    .select("*, sender:sender_id(name)")
    .single();
  if (error || !data) {
    throw new Error(error?.message || "Failed to send message");
  }

  await dispatchTutoringNotification({
    userId: params.recipientId,
    title: "New Tutoring Proposal Message",
    message: params.message.trim().slice(0, 140),
    actionUrl: "/tutors?tab=my-requests",
  });

  return data as TutoringRequestMessage;
}

export async function fetchUserProgrammes(
  userId: string,
  role: "student" | "tutor",
  tutorProfileId?: string
): Promise<TutoringProgramme[]> {
  let query = db
    .from("tutoring_programmes")
    .select("*, tutor_profiles(*, profiles:user_id(name, avatar_url)), student:student_id(name), tutoring_programme_sessions(*)")
    .order("created_at", { ascending: false });

  if (role === "student") {
    query = query.eq("student_id", userId);
  } else if (tutorProfileId) {
    query = query.eq("tutor_id", tutorProfileId);
  } else {
    return [];
  }

  const { data, error } = await query;
  if (error) {
    console.error("Error fetching programmes:", error);
    return [];
  }
  return ((data || []) as TutoringProgramme[]).map((p) => ({
    ...p,
    tutoring_programme_sessions: [...(p.tutoring_programme_sessions || [])].sort(
      (a, b) => a.session_number - b.session_number
    ),
  }));
}

export async function completeProgrammeSession(sessionId: string, notes?: string) {
  const { error } = await supabase.rpc("complete_tutoring_programme_session", {
    p_session_id: sessionId,
    p_notes: notes || null,
  } as any);
  if (error) throw error;
}

export async function rescheduleProgrammeSession(params: {
  session: TutoringProgrammeSession;
  newStartIso: string;
  tutorId: string;
  studentId: string;
  reason: string;
}) {
  const newEndIso = new Date(
    new Date(params.newStartIso).getTime() + params.session.duration_minutes * 60_000
  ).toISOString();

  const { data: conflict } = await supabase.rpc("check_tutoring_schedule_conflicts", {
    p_tutor_id: params.tutorId,
    p_student_id: params.studentId,
    p_start: params.newStartIso,
    p_end: newEndIso,
    p_exclude_session_id: params.session.id,
  } as any);

  if ((conflict as any)?.has_conflict) {
    throw new Error("The selected time conflicts with an existing confirmed tutoring session.");
  }

  const { error } = await db
    .from("tutoring_programme_sessions")
    .update({
      scheduled_start: params.newStartIso,
      scheduled_end: newEndIso,
      reschedule_notes: params.reason,
      status: "scheduled",
      updated_at: new Date().toISOString(),
    })
    .eq("id", params.session.id);

  if (error) throw error;

  if (params.session.booking_id) {
    await supabase
      .from("tutor_bookings")
      .update({
        scheduled_start: params.newStartIso,
        scheduled_end: newEndIso,
        updated_at: new Date().toISOString(),
      })
      .eq("id", params.session.booking_id);
  }
}

export async function cancelProgrammeSession(
  session: TutoringProgrammeSession,
  userId: string,
  reason: string
) {
  const { error } = await db
    .from("tutoring_programme_sessions")
    .update({
      status: "cancelled",
      cancellation_reason: reason,
      cancelled_by: userId,
      updated_at: new Date().toISOString(),
    })
    .eq("id", session.id);
  if (error) throw error;

  if (session.booking_id) {
    await supabase
      .from("tutor_bookings")
      .update({
        status: "cancelled",
        cancellation_reason: reason,
        cancelled_by: userId,
        updated_at: new Date().toISOString(),
      })
      .eq("id", session.booking_id);
  }
}

export async function openTutoringDispute(params: {
  requestId?: string | null;
  programmeId?: string | null;
  sessionId?: string | null;
  openedBy: string;
  againstUserId?: string | null;
  reason: string;
  description: string;
  requestedOutcome: "refund" | "reschedule" | "partial_refund" | "other";
}): Promise<TutoringDispute> {
  const { data, error } = await db
    .from("tutoring_disputes")
    .insert({
      request_id: params.requestId || null,
      programme_id: params.programmeId || null,
      session_id: params.sessionId || null,
      opened_by: params.openedBy,
      against_user_id: params.againstUserId || null,
      reason: params.reason.trim(),
      description: params.description.trim(),
      requested_outcome: params.requestedOutcome,
    })
    .select("*")
    .single();
  if (error || !data) throw new Error(error?.message || "Failed to submit dispute");
  return data as TutoringDispute;
}

export async function recommendTutorsForRequest(
  req: TutoringRequest
): Promise<TutorProfile[]> {
  const { data } = await supabase
    .from("tutor_profiles")
    .select("*, profiles:user_id(name, avatar_url), tutor_availability(*)")
    .eq("verification_status", "verified")
    .eq("is_active", true);
  const all = (data || []) as unknown as TutorProfile[];
  const terms = [req.subject, ...(req.topics || [])]
    .map((t) => t.trim().toLowerCase())
    .filter(Boolean);

  return all
    .map((t) => {
      let score = 0;
      const hay = `${t.headline} ${t.bio} ${(t.subjects || []).join(" ")} ${(t.topics || []).join(" ")}`.toLowerCase();
      terms.forEach((term) => {
        if ((t.subjects || []).some((s) => s.toLowerCase().includes(term) || term.includes(s.toLowerCase()))) score += 30;
        if ((t.topics || []).some((tp) => tp.toLowerCase().includes(term))) score += 20;
        if (hay.includes(term)) score += 10;
      });
      score += Number(t.rating_average || 0);
      return { tutor: t, score };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, 6)
    .map((x) => x.tutor);
}

// ─── Admin Open Requests Oversight ──────────────────────────────────────────

export async function adminFetchOpenRequestsData() {
  const [reqRes, propRes, progRes, fundRes, dispRes, policyRes, logsRes] = await Promise.all([
    db.from("tutoring_requests").select("*, student:student_id(name), tutoring_request_schedules(*)").order("created_at", { ascending: false }).limit(100),
    db.from("tutoring_proposals").select("*, tutor_profiles(*, profiles:user_id(name, avatar_url)), tutoring_requests(title, reference_code)").order("created_at", { ascending: false }).limit(100),
    db.from("tutoring_programmes").select("*, tutor_profiles(*, profiles:user_id(name, avatar_url)), student:student_id(name), tutoring_programme_sessions(*)").order("created_at", { ascending: false }).limit(60),
    db.from("tutoring_funding_records").select("*").order("created_at", { ascending: false }).limit(100),
    db.from("tutoring_disputes").select("*").order("created_at", { ascending: false }).limit(60),
    db.from("tutoring_platform_settings").select("*").eq("key", "open_requests_policy").maybeSingle(),
    db.from("tutoring_audit_logs").select("*").order("created_at", { ascending: false }).limit(60),
  ]);

  return {
    requests: (reqRes.data || []) as TutoringRequest[],
    proposals: (propRes.data || []) as TutoringProposal[],
    programmes: (progRes.data || []) as TutoringProgramme[],
    fundingRecords: fundRes.data || [],
    disputes: (dispRes.data || []) as TutoringDispute[],
    policy: policyRes.data?.value || {},
    auditLogs: logsRes.data || [],
  };
}

export async function adminModerateRequest(
  requestId: string,
  moderationStatus: "approved" | "flagged" | "suspended",
  notes?: string
) {
  const { error } = await db
    .from("tutoring_requests")
    .update({
      moderation_status: moderationStatus,
      moderation_notes: notes || null,
      status: moderationStatus === "suspended" ? "cancelled" : undefined,
      updated_at: new Date().toISOString(),
    })
    .eq("id", requestId);
  if (error) throw error;
}

export async function adminResolveDispute(
  disputeId: string,
  status: TutoringDispute["status"],
  adminNotes: string,
  resolvedBy: string
) {
  const { error } = await db
    .from("tutoring_disputes")
    .update({
      status,
      admin_notes: adminNotes,
      resolved_by: resolvedBy,
      resolved_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    })
    .eq("id", disputeId);
  if (error) throw error;
}

export async function adminUpdateOpenRequestPolicy(value: Record<string, any>, updatedBy: string) {
  const { error } = await db
    .from("tutoring_platform_settings")
    .upsert({
      key: "open_requests_policy",
      value,
      updated_by: updatedBy,
      updated_at: new Date().toISOString(),
    });
  if (error) throw error;
}
