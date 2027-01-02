import { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import {
  Plus,
  Users,
  Calendar,
  Clock,
  CheckCircle2,
  XCircle,
  MessageSquare,
  Star,
  ShieldCheck,
  CreditCard,
  Sparkles,
  Loader2,
  Trash2,
  Send,
  Bookmark,
} from "lucide-react";
import { toast } from "sonner";
import {
  fetchStudentRequests,
  fetchProposalsForRequest,
  updateProposalStatus,
  acceptProposalAtomically,
  updateTutoringRequestStatus,
  initiateOpenTutoringCheckout,
  recommendTutorsForRequest,
  formatRequestBudgetLabel,
  FUNDING_STATUS_META,
  DAY_NAMES,
  PRICING_MODEL_LABELS,
} from "@/lib/openTutoringService";
import {
  TutoringRequest,
  TutoringProposal,
  TutorProfile,
} from "@/types/tutorMarketplace";
import { CreateOpenRequestDialog } from "./CreateOpenRequestDialog";
import { ProposalThreadDialog } from "./ProposalThreadDialog";
import { TutorAvatar } from "./TutorAvatar";

interface StudentOpenRequestsSectionProps {
  studentId: string;
  initialSubject?: string;
  initialTopic?: string;
  autoOpenCreate?: boolean;
  initialSelectedRequestId?: string | null;
}

export function StudentOpenRequestsSection({
  studentId,
  initialSubject,
  initialTopic,
  autoOpenCreate = false,
  initialSelectedRequestId = null,
}: StudentOpenRequestsSectionProps) {
  const navigate = useNavigate();
  const [requests, setRequests] = useState<TutoringRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [createOpen, setCreateOpen] = useState(autoOpenCreate);
  const [activeRequest, setActiveRequest] = useState<TutoringRequest | null>(null);
  const [proposals, setProposals] = useState<TutoringProposal[]>([]);
  const [loadingProposals, setLoadingProposals] = useState(false);
  const [recommendedTutors, setRecommendedTutors] = useState<TutorProfile[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [threadTarget, setThreadTarget] = useState<TutoringProposal | null>(null);

  const loadRequests = async () => {
    setLoading(true);
    try {
      const list = await fetchStudentRequests(studentId);
      setRequests(list);
      if (initialSelectedRequestId) {
        const found = list.find((r) => r.id === initialSelectedRequestId);
        if (found) void openProposalsModal(found);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (studentId) void loadRequests();
  }, [studentId]);

  const openProposalsModal = async (req: TutoringRequest) => {
    setActiveRequest(req);
    setLoadingProposals(true);
    try {
      const [propsList, recTutors] = await Promise.all([
        fetchProposalsForRequest(req.id),
        recommendTutorsForRequest(req),
      ]);
      setProposals(propsList);
      setRecommendedTutors(recTutors);
      // Mark newly submitted proposals as viewed cleanly
      propsList
        .filter((p) => p.status === "submitted")
        .forEach((p) => {
          void updateProposalStatus(p.id, "viewed").catch(() => {});
        });
    } finally {
      setLoadingProposals(false);
    }
  };

  const handleFundRequest = async (req: TutoringRequest) => {
    const amount = Number(req.budget_fixed || req.budget_max || req.budget_min || 0);
    if (amount <= 0) {
      toast.info("Fund after accepting a tutor's agreed proposal price, or edit your fixed budget.");
      return;
    }
    setBusyId(req.id);
    try {
      const res = await initiateOpenTutoringCheckout({
        fundingScope: "request",
        requestId: req.id,
        amountNGN: amount,
      });
      window.location.href = res.url;
    } catch (err: any) {
      toast.error(err.message || "Could not start Stripe checkout");
    } finally {
      setBusyId(null);
    }
  };

  const handleAcceptProposal = async (prop: TutoringProposal) => {
    if (!activeRequest) return;
    setBusyId(prop.id);
    try {
      const result = await acceptProposalAtomically({ proposal: prop });
      toast.success(
        result.is_funded
          ? "Tutor assigned and programme activated! Sessions are ready in My Booked Lessons."
          : "Tutor selected! Complete funding checkout to confirm your scheduled lessons."
      );
      setActiveRequest(null);
      await loadRequests();
      if (!result.is_funded && Number(prop.proposed_total_price || prop.proposed_price) > 0) {
        const checkout = await initiateOpenTutoringCheckout({
          fundingScope: "programme",
          programmeId: result.programme_id,
        });
        window.location.href = checkout.url;
      } else {
        navigate("/my-bookings?tab=programmes");
      }
    } catch (err: any) {
      toast.error(err.message || "Failed to accept proposal");
    } finally {
      setBusyId(null);
    }
  };

  const handleShortlist = async (prop: TutoringProposal) => {
    setBusyId(prop.id);
    try {
      await updateProposalStatus(prop.id, prop.status === "shortlisted" ? "viewed" : "shortlisted");
      if (activeRequest && activeRequest.status === "open") {
        await updateTutoringRequestStatus(activeRequest.id, "shortlisting");
      }
      if (activeRequest) await openProposalsModal(activeRequest);
      toast.success(prop.status === "shortlisted" ? "Removed from shortlist" : "Proposal shortlisted");
    } catch (err: any) {
      toast.error(err.message || "Could not update status");
    } finally {
      setBusyId(null);
    }
  };

  const handleReject = async (prop: TutoringProposal) => {
    setBusyId(prop.id);
    try {
      await updateProposalStatus(prop.id, "rejected");
      if (activeRequest) await openProposalsModal(activeRequest);
      toast.info("Proposal declined.");
    } catch (err: any) {
      toast.error(err.message || "Failed to reject proposal");
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-5 rounded-2xl glass-card border-primary/25 bg-gradient-to-r from-primary/10 via-background to-accent/10">
        <div className="space-y-1">
          <h2 className="text-lg sm:text-xl font-bold text-foreground flex items-center gap-2">
            <Sparkles className="w-5 h-5 text-accent" />
            Open Tutoring Requests (Let Tutors Apply to You)
          </h2>
          <p className="text-xs text-muted-foreground max-w-2xl">
            Tell verified educators what you want to learn, your budget, and your exact multi-day schedule. Compare applications side-by-side and choose your ideal tutor.
          </p>
        </div>

        <Button
          onClick={() => setCreateOpen(true)}
          className="bg-accent hover:bg-accent/90 text-accent-foreground font-bold text-xs gap-1.5 shadow-lg shrink-0"
        >
          <Plus className="w-4 h-4" />
          Find a Tutor — Create Open Request
        </Button>
      </div>

      {loading ? (
        <div className="py-12 text-center">
          <Loader2 className="w-8 h-8 animate-spin text-primary mx-auto" />
        </div>
      ) : requests.length === 0 ? (
        <Card className="p-10 text-center glass-card border-border/60 space-y-3">
          <Calendar className="w-10 h-10 text-muted-foreground/30 mx-auto" />
          <h3 className="text-base font-bold text-foreground">No Open Tutoring Requests Yet</h3>
          <p className="text-xs text-muted-foreground max-w-md mx-auto">
            Need help preparing for Anatomy steeplechase, WAEC Mathematics, or Python programming on a specific weekly schedule? Publish an open request in under 2 minutes.
          </p>
          <Button size="sm" onClick={() => setCreateOpen(true)} className="gap-1.5">
            <Plus className="w-4 h-4" /> Post Your First Request
          </Button>
        </Card>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {requests.map((req) => {
            const fundMeta = FUNDING_STATUS_META[req.funding_status] || FUNDING_STATUS_META.unfunded;
            return (
              <Card key={req.id} className="p-5 glass-card border-border/60 flex flex-col justify-between space-y-4">
                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge variant="outline" className="font-mono text-[10px] text-primary border-primary/40">
                        {req.reference_code}
                      </Badge>
                      <Badge variant="outline" className={`text-[10px] ${fundMeta.className}`}>
                        {fundMeta.label}
                      </Badge>
                      <Badge variant="secondary" className="text-[10px] capitalize">
                        {req.status.replace("_", " ")}
                      </Badge>
                    </div>
                    <span className="text-xs font-bold text-foreground">
                      {formatRequestBudgetLabel(req)}
                    </span>
                  </div>

                  <h3 className="text-sm sm:text-base font-bold text-foreground">{req.title}</h3>
                  <p className="text-xs text-muted-foreground line-clamp-2">{req.description}</p>

                  <div className="flex flex-wrap gap-1.5">
                    <Badge variant="secondary" className="text-[10px]">{req.subject}</Badge>
                    {(req.topics || []).slice(0, 3).map((t) => (
                      <Badge key={t} variant="outline" className="text-[10px]">{t}</Badge>
                    ))}
                  </div>

                  <div className="text-[11px] text-muted-foreground flex flex-wrap gap-x-4 gap-y-1 pt-1">
                    <span className="flex items-center gap-1">
                      <Clock className="w-3 h-3 text-primary" />
                      {req.total_sessions} session(s) • {req.total_hours} hrs ({req.timezone})
                    </span>
                    <span className="flex items-center gap-1">
                      <Users className="w-3 h-3 text-accent" />
                      {req.proposals_count} proposal(s)
                    </span>
                  </div>
                </div>

                <div className="pt-3 border-t border-border/40 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap gap-1.5">
                    {req.status === "draft" && (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={async () => {
                          await updateTutoringRequestStatus(req.id, "open");
                          toast.success("Request published!");
                          void loadRequests();
                        }}
                        className="h-8 text-xs gap-1"
                      >
                        <Send className="w-3 h-3" /> Publish
                      </Button>
                    )}
                    {req.funding_status === "unfunded" && (req.status === "open" || req.status === "shortlisting") && (
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={busyId === req.id}
                        onClick={() => void handleFundRequest(req)}
                        className="h-8 text-xs border-emerald-500/40 text-emerald-400 gap-1"
                      >
                        <CreditCard className="w-3 h-3" /> Pre-Fund Escrow
                      </Button>
                    )}
                    {(req.status === "open" || req.status === "draft") && (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={async () => {
                          await updateTutoringRequestStatus(req.id, "withdrawn");
                          toast.info("Request withdrawn.");
                          void loadRequests();
                        }}
                        className="h-8 text-xs text-muted-foreground hover:text-destructive"
                      >
                        <Trash2 className="w-3 h-3 mr-1" /> Withdraw
                      </Button>
                    )}
                  </div>

                  <Button
                    size="sm"
                    onClick={() => void openProposalsModal(req)}
                    className="h-8 text-xs font-semibold gap-1.5"
                  >
                    <Users className="w-3.5 h-3.5" />
                    Proposals ({req.proposals_count})
                  </Button>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {/* Create Open Request Wizard */}
      <CreateOpenRequestDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        studentId={studentId}
        initialSubject={initialSubject}
        initialTopic={initialTopic}
        onCreated={() => void loadRequests()}
      />

      {/* Proposals Comparison & Recommended Tutors Dialog */}
      <Dialog open={!!activeRequest} onOpenChange={() => setActiveRequest(null)}>
        <DialogContent className="glass-card border-border/80 max-w-4xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="text-base sm:text-lg font-bold flex items-center gap-2">
              <Users className="w-5 h-5 text-primary" />
              Tutor Proposals — {activeRequest?.title}
            </DialogTitle>
            <DialogDescription className="text-xs">
              Ref #{activeRequest?.reference_code} • Target Budget:{" "}
              {activeRequest ? formatRequestBudgetLabel(activeRequest) : ""} •{" "}
              {activeRequest?.total_sessions} session(s)
            </DialogDescription>
          </DialogHeader>

          {activeRequest?.tutoring_request_schedules && activeRequest.tutoring_request_schedules.length > 0 && (
            <div className="p-3 rounded-xl bg-secondary/40 border border-border/40 text-xs flex flex-wrap gap-2 items-center">
              <span className="font-semibold text-foreground">Requested Schedule ({activeRequest.timezone}):</span>
              {activeRequest.tutoring_request_schedules.map((s, i) => (
                <Badge key={i} variant="outline" className="text-[10px]">
                  {s.specific_date || DAY_NAMES[s.day_of_week ?? 1]} {s.start_time.slice(0, 5)}–{s.end_time.slice(0, 5)}
                </Badge>
              ))}
            </div>
          )}

          {loadingProposals ? (
            <div className="py-12 text-center">
              <Loader2 className="w-8 h-8 animate-spin text-primary mx-auto" />
            </div>
          ) : proposals.length === 0 ? (
            <div className="py-8 text-center space-y-4">
              <p className="text-sm font-semibold text-foreground">No tutor proposals received yet.</p>
              <p className="text-xs text-muted-foreground max-w-md mx-auto">
                Your request is visible on the Tutor Opportunity Board. You can also explore verified tutors matched to{" "}
                <strong>{activeRequest?.subject}</strong> right below:
              </p>
              {recommendedTutors.length > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-left pt-2">
                  {recommendedTutors.slice(0, 4).map((t) => (
                    <Card key={t.id} className="p-3 border-border/60 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-xs font-bold truncate">{t.profiles?.name || "Verified Tutor"}</p>
                        <p className="text-[11px] text-muted-foreground truncate">{t.headline}</p>
                      </div>
                      <Button size="sm" variant="outline" className="h-7 text-[11px] shrink-0" onClick={() => navigate(`/tutor/${t.id}`)}>
                        View Profile
                      </Button>
                    </Card>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-4">
              {proposals.map((prop) => {
                const tutor = prop.tutor_profiles;
                const tutorName = tutor?.profiles?.name || "Verified Educator";
                const isActionable = !["accepted", "rejected", "withdrawn", "expired"].includes(prop.status);

                return (
                  <Card
                    key={prop.id}
                    className={`p-4 border transition-all space-y-3 ${
                      prop.status === "accepted"
                        ? "border-emerald-500/60 bg-emerald-500/5"
                        : prop.status === "shortlisted"
                        ? "border-primary/60 bg-primary/5"
                        : "border-border/60"
                    }`}
                  >
                    <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                      <div className="flex items-start gap-3.5">
                        <TutorAvatar
                          name={tutorName}
                          avatarUrl={tutor?.profiles?.avatar_url}
                          size="md"
                          verified
                        />
                        <div className="space-y-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-bold text-sm text-foreground">
                              {tutorName}
                            </span>
                            <Badge variant="outline" className="text-[10px] text-amber-400 border-amber-400/30 gap-0.5">
                              <Star className="w-3 h-3 fill-amber-400" />
                              {Number(tutor?.rating_average || 5).toFixed(1)}
                            </Badge>
                            <Badge variant="secondary" className="text-[10px] capitalize">
                              {prop.status}
                            </Badge>
                            {!prop.is_within_budget && (
                              <Badge variant="outline" className="text-[10px] text-amber-400 border-amber-400/40">
                                Above initial budget
                              </Badge>
                            )}
                          </div>
                          <p className="text-xs text-muted-foreground">{tutor?.headline}</p>
                        </div>
                      </div>

                      <div className="text-left sm:text-right shrink-0">
                        <div className="text-base font-extrabold text-primary">
                          ₦{Number(prop.proposed_total_price || prop.proposed_price).toLocaleString()} total
                        </div>
                        <div className="text-[11px] text-muted-foreground">
                          ₦{Number(prop.proposed_price).toLocaleString()} ({PRICING_MODEL_LABELS[prop.pricing_model]})
                        </div>
                      </div>
                    </div>

                    <div className="p-3 rounded-lg bg-secondary/40 text-xs space-y-1.5">
                      <p className="text-foreground/95 leading-relaxed">{prop.intro_message}</p>
                      {prop.teaching_approach && (
                        <p className="text-muted-foreground">
                          <strong>Approach:</strong> {prop.teaching_approach}
                        </p>
                      )}
                      {prop.learning_plan && (
                        <p className="text-muted-foreground">
                          <strong>Plan:</strong> {prop.learning_plan}
                        </p>
                      )}
                      {prop.proposed_availability_notes && (
                        <p className="text-muted-foreground">
                          <strong>Schedule Notes:</strong> {prop.proposed_availability_notes}
                        </p>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <div className="flex flex-wrap gap-1.5">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => setThreadTarget(prop)}
                          className="h-8 text-xs gap-1"
                        >
                          <MessageSquare className="w-3.5 h-3.5" />
                          Message / Counter-Offer
                        </Button>
                        {isActionable && (
                          <>
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={busyId === prop.id}
                              onClick={() => void handleShortlist(prop)}
                              className="h-8 text-xs gap-1"
                            >
                              <Bookmark className="w-3.5 h-3.5" />
                              {prop.status === "shortlisted" ? "Unshortlist" : "Shortlist"}
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              disabled={busyId === prop.id}
                              onClick={() => void handleReject(prop)}
                              className="h-8 text-xs text-destructive"
                            >
                              <XCircle className="w-3.5 h-3.5 mr-1" /> Decline
                            </Button>
                          </>
                        )}
                      </div>

                      {isActionable && !activeRequest?.accepted_proposal_id && (
                        <Button
                          size="sm"
                          disabled={busyId === prop.id}
                          onClick={() => void handleAcceptProposal(prop)}
                          className="h-8 text-xs bg-emerald-600 hover:bg-emerald-500 text-white font-semibold gap-1.5"
                        >
                          {busyId === prop.id ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <CheckCircle2 className="w-3.5 h-3.5" />
                          )}
                          Accept Tutor &amp; Schedule
                        </Button>
                      )}
                    </div>
                  </Card>
                );
              })}
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Negotiation Chat Modal */}
      {threadTarget && activeRequest && (
        <ProposalThreadDialog
          open={!!threadTarget}
          onOpenChange={() => setThreadTarget(null)}
          requestId={activeRequest.id}
          proposalId={threadTarget.id}
          requestTitle={activeRequest.title}
          currentUserId={studentId}
          recipientId={threadTarget.tutor_user_id}
          recipientName={threadTarget.tutor_profiles?.profiles?.name || "Tutor"}
        />
      )}
    </div>
  );
}
