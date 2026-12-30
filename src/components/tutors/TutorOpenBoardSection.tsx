import { useState, useEffect } from "react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  Search,
  Send,
  Calendar,
  Clock,
  ShieldCheck,
  Loader2,
  MessageSquare,
  Sparkles,
  CheckCircle2,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import {
  fetchOpenRequestBoard,
  fetchTutorOwnProposals,
  submitTutorProposal,
  updateProposalStatus,
  formatRequestBudgetLabel,
  FUNDING_STATUS_META,
  DAY_NAMES,
  PRICING_MODEL_LABELS,
} from "@/lib/openTutoringService";
import {
  TutorProfile,
  TutoringRequest,
  TutoringProposal,
  TutoringPricingModel,
} from "@/types/tutorMarketplace";
import { ProposalThreadDialog } from "./ProposalThreadDialog";

interface TutorOpenBoardSectionProps {
  tutor: TutorProfile;
}

export function TutorOpenBoardSection({ tutor }: TutorOpenBoardSectionProps) {
  const [boardRequests, setBoardRequests] = useState<TutoringRequest[]>([]);
  const [myProposals, setMyProposals] = useState<TutoringProposal[]>([]);
  const [loading, setLoading] = useState(true);

  const [searchQuery, setSearchQuery] = useState("");
  const [fundingFilter, setFundingFilter] = useState<"all" | "funded" | "unfunded">("all");
  const [viewTab, setViewTab] = useState<"board" | "my_proposals">("board");

  // Apply / Proposal Modal
  const [applyTarget, setApplyTarget] = useState<TutoringRequest | null>(null);
  const [introMessage, setIntroMessage] = useState("");
  const [teachingApproach, setTeachingApproach] = useState("");
  const [learningPlan, setLearningPlan] = useState("");
  const [pricingModel, setPricingModel] = useState<TutoringPricingModel>("per_hour");
  const [proposedPrice, setProposedPrice] = useState<string>("");
  const [proposedTotalPrice, setProposedTotalPrice] = useState<string>("");
  const [proposedDuration, setProposedDuration] = useState<number>(60);
  const [availNotes, setAvailNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);

  // Thread dialog
  const [threadTarget, setThreadTarget] = useState<TutoringProposal | null>(null);

  const loadBoard = async () => {
    setLoading(true);
    try {
      const [reqs, props] = await Promise.all([
        fetchOpenRequestBoard({ fundingFilter, searchQuery }),
        fetchTutorOwnProposals(tutor.id),
      ]);
      setBoardRequests(reqs);
      setMyProposals(props);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (tutor?.id) void loadBoard();
  }, [tutor?.id, fundingFilter]);

  const openApplyModal = (req: TutoringRequest) => {
    setApplyTarget(req);
    setPricingModel(req.pricing_model);
    const unitPrice = req.budget_fixed || req.budget_max || req.budget_min || tutor.hourly_rate || 5000;
    setProposedPrice(String(unitPrice));
    const estTotal =
      req.pricing_model === "per_hour"
        ? Math.round(Number(unitPrice) * Number(req.total_hours || 1))
        : req.pricing_model === "per_session"
        ? Math.round(Number(unitPrice) * Number(req.total_sessions || 1))
        : req.pricing_model === "per_week"
        ? Math.round(Number(unitPrice) * Number(req.total_weeks || 1))
        : Math.round(Number(unitPrice));
    setProposedTotalPrice(String(estTotal));
    setProposedDuration(req.session_duration_minutes || 60);
    setIntroMessage("");
    setTeachingApproach("");
    setLearningPlan("");
    setAvailNotes("Available on your requested weekly time slots.");
  };

  const handleSubmitProposal = async () => {
    if (!applyTarget || !introMessage.trim()) {
      toast.error("Please write an introduction message explaining why you're the right tutor.");
      return;
    }
    const unitNum = Number(proposedPrice || 0);
    const totalNum = Number(proposedTotalPrice || unitNum);
    if (totalNum < 0) {
      toast.error("Proposed price cannot be negative.");
      return;
    }

    setSubmitting(true);
    try {
      await submitTutorProposal({
        request: applyTarget,
        tutor,
        introMessage,
        teachingApproach,
        learningPlan,
        pricingModel,
        proposedPrice: unitNum,
        proposedTotalPrice: totalNum,
        proposedSessionDurationMinutes: proposedDuration,
        proposedAvailabilityNotes: availNotes,
      });
      toast.success("Proposal submitted! Your verified profile was attached automatically.");
      setApplyTarget(null);
      await loadBoard();
    } catch (err: any) {
      toast.error(err.message || "Could not submit proposal");
    } finally {
      setSubmitting(false);
    }
  };

  const handleWithdrawProposal = async (proposalId: string) => {
    try {
      await updateProposalStatus(proposalId, "withdrawn");
      toast.info("Proposal withdrawn.");
      await loadBoard();
    } catch (err: any) {
      toast.error(err.message || "Could not withdraw proposal");
    }
  };

  const appliedRequestIds = new Set(
    myProposals
      .filter((p) => !["withdrawn", "rejected", "expired"].includes(p.status))
      .map((p) => p.request_id)
  );

  const visibleRequests = boardRequests.filter((r) => {
    if (r.student_id === tutor.user_id) return false;
    if (!searchQuery.trim()) return true;
    const q = searchQuery.toLowerCase();
    return (
      r.title.toLowerCase().includes(q) ||
      r.subject.toLowerCase().includes(q) ||
      r.description.toLowerCase().includes(q) ||
      (r.topics || []).some((t) => t.toLowerCase().includes(q))
    );
  });

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h3 className="text-base sm:text-lg font-bold text-foreground flex items-center gap-2">
            <Sparkles className="w-5 h-5 text-accent" />
            Open Tutoring Opportunities
          </h3>
          <p className="text-xs text-muted-foreground">
            Browse student-posted learning goals, check whether funds are already in Escrow, and apply with your schedule &amp; proposal.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button
            size="sm"
            variant={viewTab === "board" ? "default" : "outline"}
            onClick={() => setViewTab("board")}
            className="text-xs h-8"
          >
            Opportunities ({visibleRequests.length})
          </Button>
          <Button
            size="sm"
            variant={viewTab === "my_proposals" ? "default" : "outline"}
            onClick={() => setViewTab("my_proposals")}
            className="text-xs h-8"
          >
            My Proposals ({myProposals.length})
          </Button>
        </div>
      </div>

      {viewTab === "board" ? (
        <>
          <Card className="p-3.5 glass-card border-border/60 flex flex-col sm:flex-row gap-3">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
              <Input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Filter by subject, topic (e.g. Anatomy, Calculus), or keyword..."
                className="pl-9 h-9 text-xs"
              />
            </div>
            <div className="flex items-center gap-1.5">
              {(["all", "funded", "unfunded"] as const).map((f) => (
                <Button
                  key={f}
                  type="button"
                  size="sm"
                  variant={fundingFilter === f ? "default" : "outline"}
                  onClick={() => setFundingFilter(f)}
                  className="h-9 text-xs capitalize"
                >
                  {f === "all" ? "All Requests" : f === "funded" ? "Funded Only" : "Unfunded"}
                </Button>
              ))}
            </div>
          </Card>

          {loading ? (
            <div className="py-12 text-center">
              <Loader2 className="w-8 h-8 animate-spin text-primary mx-auto" />
            </div>
          ) : visibleRequests.length === 0 ? (
            <Card className="p-10 text-center glass-card border-border/60 text-xs text-muted-foreground">
              No matching open tutoring requests right now.
            </Card>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {visibleRequests.map((req) => {
                const fundMeta = FUNDING_STATUS_META[req.funding_status] || FUNDING_STATUS_META.unfunded;
                const alreadyApplied = appliedRequestIds.has(req.id);
                const isTutorSubjectMatch = (tutor.subjects || []).some(
                  (s) => s.toLowerCase() === req.subject.toLowerCase()
                );

                return (
                  <Card key={req.id} className="p-5 glass-card border-border/60 flex flex-col justify-between space-y-4">
                    <div className="space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Badge variant="outline" className={`text-[10px] ${fundMeta.className}`}>
                            {fundMeta.label}
                          </Badge>
                          {isTutorSubjectMatch && (
                            <Badge className="text-[10px] bg-primary/15 text-primary border-0">
                              Matches Your Subject
                            </Badge>
                          )}
                          <Badge variant="secondary" className="text-[10px] capitalize">
                            {req.teaching_format.replace("_", "-")}
                          </Badge>
                        </div>
                        <span className="text-xs font-extrabold text-primary">
                          {formatRequestBudgetLabel(req)}
                        </span>
                      </div>

                      <h4 className="font-bold text-sm text-foreground">{req.title}</h4>
                      <p className="text-xs text-muted-foreground line-clamp-3">{req.description}</p>

                      <div className="flex flex-wrap gap-1">
                        <Badge variant="secondary" className="text-[10px]">{req.subject}</Badge>
                        {(req.topics || []).map((t) => (
                          <Badge key={t} variant="outline" className="text-[10px]">{t}</Badge>
                        ))}
                      </div>

                      {req.tutoring_request_schedules && req.tutoring_request_schedules.length > 0 && (
                        <div className="flex flex-wrap gap-1 pt-1">
                          {req.tutoring_request_schedules.slice(0, 4).map((s, idx) => (
                            <span key={idx} className="text-[10px] px-2 py-0.5 rounded bg-secondary/70 border border-border/40">
                              {s.specific_date || DAY_NAMES[s.day_of_week ?? 1]} {s.start_time.slice(0, 5)}–{s.end_time.slice(0, 5)}
                            </span>
                          ))}
                        </div>
                      )}

                      <div className="text-[11px] text-muted-foreground flex flex-wrap gap-x-4 gap-y-1">
                        <span className="flex items-center gap-1">
                          <Clock className="w-3 h-3" /> {req.total_sessions} session(s) • {req.total_hours} hrs
                        </span>
                        <span>Student: {req.student?.name || "Student"}</span>
                      </div>
                    </div>

                    <div className="pt-3 border-t border-border/40 flex items-center justify-between">
                      <span className="text-[11px] text-muted-foreground">
                        {req.proposals_count} application(s)
                      </span>
                      {alreadyApplied ? (
                        <Badge className="bg-emerald-500/15 text-emerald-400 border-emerald-500/30 text-xs">
                          <CheckCircle2 className="w-3.5 h-3.5 mr-1" /> Applied
                        </Badge>
                      ) : (
                        <Button size="sm" onClick={() => openApplyModal(req)} className="h-8 text-xs gap-1.5">
                          <Send className="w-3.5 h-3.5" /> Apply &amp; Propose
                        </Button>
                      )}
                    </div>
                  </Card>
                );
              })}
            </div>
          )}
        </>
      ) : (
        <div className="space-y-3">
          {myProposals.length === 0 ? (
            <Card className="p-10 text-center glass-card border-border/60 text-xs text-muted-foreground">
              You haven't applied to any open tutoring requests yet.
            </Card>
          ) : (
            myProposals.map((p) => (
              <Card key={p.id} className="p-4 glass-card border-border/60 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-bold text-sm text-foreground">
                      {p.tutoring_requests?.title || "Tutoring Request"}
                    </span>
                    <Badge variant="outline" className="text-[10px] capitalize">
                      {p.status}
                    </Badge>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Proposed: <strong className="text-foreground">₦{Number(p.proposed_total_price || p.proposed_price).toLocaleString()}</strong> ({PRICING_MODEL_LABELS[p.pricing_model]}) • Student:{" "}
                    {p.tutoring_requests?.student?.name || "Student"}
                  </p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <Button size="sm" variant="outline" onClick={() => setThreadTarget(p)} className="h-8 text-xs gap-1">
                    <MessageSquare className="w-3.5 h-3.5" /> Messages
                  </Button>
                  {["submitted", "viewed", "shortlisted"].includes(p.status) && (
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => void handleWithdrawProposal(p.id)}
                      className="h-8 text-xs text-destructive"
                    >
                      <XCircle className="w-3.5 h-3.5 mr-1" /> Withdraw
                    </Button>
                  )}
                </div>
              </Card>
            ))
          )}
        </div>
      )}

      {/* Submit Proposal Modal */}
      <Dialog open={!!applyTarget} onOpenChange={() => setApplyTarget(null)}>
        <DialogContent className="glass-card border-border/80 max-w-xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="text-base font-bold flex items-center gap-2">
              <ShieldCheck className="w-5 h-5 text-primary" />
              Apply to: {applyTarget?.title}
            </DialogTitle>
            <DialogDescription className="text-xs">
              Budget: {applyTarget ? formatRequestBudgetLabel(applyTarget) : ""} •{" "}
              {applyTarget?.total_sessions} session(s) ({applyTarget?.total_hours} hrs)
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3.5 text-xs py-1">
            <div>
              <label className="font-semibold text-muted-foreground block mb-1">Introduction &amp; Fit *</label>
              <Textarea
                value={introMessage}
                onChange={(e) => setIntroMessage(e.target.value)}
                placeholder="Explain your relevant qualifications, experience in this exact subject, and how you'll help the student succeed..."
                className="min-h-[75px] text-xs"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="font-semibold text-muted-foreground block mb-1">Teaching Approach</label>
                <Input
                  value={teachingApproach}
                  onChange={(e) => setTeachingApproach(e.target.value)}
                  placeholder="e.g. Visual diagrams + past question drills"
                  className="h-9 text-xs"
                />
              </div>
              <div>
                <label className="font-semibold text-muted-foreground block mb-1">Proposed Session Length (mins)</label>
                <Input
                  type="number"
                  min={30}
                  value={proposedDuration}
                  onChange={(e) => setProposedDuration(Number(e.target.value) || 60)}
                  className="h-9 text-xs"
                />
              </div>
            </div>

            <div>
              <label className="font-semibold text-muted-foreground block mb-1">Brief Learning Plan</label>
              <Input
                value={learningPlan}
                onChange={(e) => setLearningPlan(e.target.value)}
                placeholder="e.g. Week 1 foundational review, Week 2–4 exam mock practice"
                className="h-9 text-xs"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="font-semibold text-muted-foreground block mb-1">Pricing Unit</label>
                <select
                  value={pricingModel}
                  onChange={(e) => setPricingModel(e.target.value as TutoringPricingModel)}
                  className="w-full h-9 rounded-md border bg-background px-2.5 text-xs"
                >
                  <option value="per_hour">Per Hour</option>
                  <option value="per_session">Per Session</option>
                  <option value="per_week">Per Week</option>
                  <option value="programme">Programme Total</option>
                  <option value="negotiable">Negotiable</option>
                </select>
              </div>
              <div>
                <label className="font-semibold text-muted-foreground block mb-1">Unit Rate (₦)</label>
                <Input
                  type="number"
                  value={proposedPrice}
                  onChange={(e) => setProposedPrice(e.target.value)}
                  className="h-9 text-xs"
                />
              </div>
              <div>
                <label className="font-semibold text-muted-foreground block mb-1">Total Programme Fee (₦) *</label>
                <Input
                  type="number"
                  value={proposedTotalPrice}
                  onChange={(e) => setProposedTotalPrice(e.target.value)}
                  className="h-9 text-xs"
                />
              </div>
            </div>

            <div>
              <label className="font-semibold text-muted-foreground block mb-1">Availability / Schedule Note</label>
              <Input
                value={availNotes}
                onChange={(e) => setAvailNotes(e.target.value)}
                placeholder="Confirm whether you match their requested days & times or suggest adjustments"
                className="h-9 text-xs"
              />
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setApplyTarget(null)}>
              Cancel
            </Button>
            <Button size="sm" disabled={submitting} onClick={() => void handleSubmitProposal()} className="gap-1.5">
              {submitting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
              Submit Proposal
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {threadTarget && threadTarget.tutoring_requests && (
        <ProposalThreadDialog
          open={!!threadTarget}
          onOpenChange={() => setThreadTarget(null)}
          requestId={threadTarget.request_id}
          proposalId={threadTarget.id}
          requestTitle={threadTarget.tutoring_requests.title}
          currentUserId={tutor.user_id}
          recipientId={threadTarget.tutoring_requests.student_id}
          recipientName={threadTarget.tutoring_requests.student?.name || "Student"}
        />
      )}
    </div>
  );
}
