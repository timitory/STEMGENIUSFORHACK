import { useState } from "react";
import { useNavigate } from "react-router-dom";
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
  Calendar,
  Clock,
  Video,
  CheckCircle2,
  CreditCard,
  RefreshCw,
  XCircle,
  AlertTriangle,
  ShieldCheck,
  Loader2,
} from "lucide-react";
import { toast } from "sonner";
import {
  TutoringProgramme,
  TutoringProgrammeSession,
} from "@/types/tutorMarketplace";
import {
  completeProgrammeSession,
  rescheduleProgrammeSession,
  cancelProgrammeSession,
  initiateOpenTutoringCheckout,
  openTutoringDispute,
  FUNDING_STATUS_META,
} from "@/lib/openTutoringService";
import {
  evaluateJoinAccess,
  formatCountdownDuration,
  TUTOR_ROOM_JOIN_WINDOW_MINUTES,
} from "@/lib/classroomTiming";

interface TutoringProgrammesManagerProps {
  programmes: TutoringProgramme[];
  role: "student" | "tutor";
  currentUserId: string;
  serverOffsetMs: number;
  onRefresh: () => void;
}

export function TutoringProgrammesManager({
  programmes,
  role,
  currentUserId,
  serverOffsetMs,
  onRefresh,
}: TutoringProgrammesManagerProps) {
  const navigate = useNavigate();
  const [busyId, setBusyId] = useState<string | null>(null);

  // Reschedule modal
  const [reschedTarget, setReschedTarget] = useState<{
    prog: TutoringProgramme;
    sess: TutoringProgrammeSession;
  } | null>(null);
  const [reschedDateTime, setReschedDateTime] = useState("");
  const [reschedReason, setReschedReason] = useState("");

  // Dispute modal
  const [disputeProg, setDisputeProg] = useState<TutoringProgramme | null>(null);
  const [disputeReason, setDisputeReason] = useState("");
  const [disputeDesc, setDisputeDesc] = useState("");
  const [disputeOutcome, setDisputeOutcome] = useState<"refund" | "reschedule" | "partial_refund">("refund");

  const handleFundProgramme = async (progId: string) => {
    setBusyId(progId);
    try {
      const res = await initiateOpenTutoringCheckout({
        fundingScope: "programme",
        programmeId: progId,
      });
      window.location.href = res.url;
    } catch (err: any) {
      toast.error(err.message || "Could not start payment");
    } finally {
      setBusyId(null);
    }
  };

  const handleFundSession = async (sessionId: string) => {
    setBusyId(sessionId);
    try {
      const res = await initiateOpenTutoringCheckout({
        fundingScope: "single_session",
        sessionId,
      });
      window.location.href = res.url;
    } catch (err: any) {
      toast.error(err.message || "Could not start session payment");
    } finally {
      setBusyId(null);
    }
  };

  const handleMarkComplete = async (sessId: string) => {
    setBusyId(sessId);
    try {
      await completeProgrammeSession(sessId);
      toast.success("Session marked complete & tutor wallet updated!");
      onRefresh();
    } catch (err: any) {
      toast.error(err.message || "Failed to complete session");
    } finally {
      setBusyId(null);
    }
  };

  const handleSubmitReschedule = async () => {
    if (!reschedTarget || !reschedDateTime) return;
    setBusyId(reschedTarget.sess.id);
    try {
      await rescheduleProgrammeSession({
        session: reschedTarget.sess,
        newStartIso: new Date(reschedDateTime).toISOString(),
        tutorId: reschedTarget.prog.tutor_id,
        studentId: reschedTarget.prog.student_id,
        reason: reschedReason || "Schedule adjustment",
      });
      toast.success("Session rescheduled cleanly with conflict verification!");
      setReschedTarget(null);
      setReschedReason("");
      onRefresh();
    } catch (err: any) {
      toast.error(err.message || "Reschedule failed");
    } finally {
      setBusyId(null);
    }
  };

  const handleCancelSession = async (sess: TutoringProgrammeSession) => {
    if (!confirm("Cancel this individual session?")) return;
    setBusyId(sess.id);
    try {
      await cancelProgrammeSession(sess, currentUserId, `Cancelled by ${role}`);
      toast.info("Session cancelled.");
      onRefresh();
    } catch (err: any) {
      toast.error(err.message || "Failed to cancel");
    } finally {
      setBusyId(null);
    }
  };

  const handleOpenDispute = async () => {
    if (!disputeProg || !disputeReason.trim() || !disputeDesc.trim()) {
      toast.error("Provide a reason and detailed description");
      return;
    }
    setBusyId(disputeProg.id);
    try {
      const againstId =
        role === "student" ? disputeProg.tutor_profiles?.user_id : disputeProg.student_id;
      await openTutoringDispute({
        requestId: disputeProg.request_id,
        programmeId: disputeProg.id,
        openedBy: currentUserId,
        againstUserId: againstId,
        reason: disputeReason,
        description: disputeDesc,
        requestedOutcome: disputeOutcome,
      });
      toast.success("Dispute submitted for administrator review.");
      setDisputeProg(null);
      setDisputeReason("");
      setDisputeDesc("");
      onRefresh();
    } catch (err: any) {
      toast.error(err.message || "Could not submit dispute");
    } finally {
      setBusyId(null);
    }
  };

  if (programmes.length === 0) {
    return (
      <Card className="p-10 text-center glass-card border-border/60 space-y-2">
        <Calendar className="w-10 h-10 text-muted-foreground/30 mx-auto" />
        <p className="text-sm font-bold text-foreground">No Multi-Session Programmes Yet</p>
        <p className="text-xs text-muted-foreground max-w-md mx-auto">
          Accepted open tutoring requests and recurring programmes appear here with individual session classrooms, attendance, and escrow protection.
        </p>
      </Card>
    );
  }

  return (
    <div className="space-y-5">
      {programmes.map((prog) => {
        const fundMeta = FUNDING_STATUS_META[prog.funding_status] || FUNDING_STATUS_META.unfunded;
        const sessions = prog.tutoring_programme_sessions || [];
        const counterpartName =
          role === "student"
            ? prog.tutor_profiles?.profiles?.name || "Assigned Tutor"
            : prog.student?.name || "Student";
        const unpaidBalance = Math.max(0, Number(prog.agreed_total_price) - Number(prog.amount_funded));

        return (
          <Card key={prog.id} className="p-5 glass-card border-border/60 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-border/40 pb-3">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant="outline" className="font-mono text-[10px] text-primary border-primary/40">
                    {prog.reference_code}
                  </Badge>
                  <Badge variant="outline" className={`text-[10px] ${fundMeta.className}`}>
                    {fundMeta.label}
                  </Badge>
                  <Badge variant="secondary" className="text-[10px]">
                    {prog.completed_sessions}/{prog.total_sessions} Completed
                  </Badge>
                </div>
                <h3 className="text-sm sm:text-base font-bold text-foreground">{prog.title}</h3>
                <p className="text-xs text-muted-foreground">
                  {role === "student" ? "Tutor" : "Student"}:{" "}
                  <strong className="text-foreground">{counterpartName}</strong> • {prog.subject} • Agreed Total:{" "}
                  <strong className="text-foreground">₦{Number(prog.agreed_total_price).toLocaleString()}</strong> (
                  {prog.timezone})
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {role === "student" && unpaidBalance > 0 && prog.agreed_total_price > 0 && (
                  <Button
                    size="sm"
                    disabled={busyId === prog.id}
                    onClick={() => void handleFundProgramme(prog.id)}
                    className="h-8 text-xs bg-emerald-600 hover:bg-emerald-500 text-white gap-1.5"
                  >
                    {busyId === prog.id ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <CreditCard className="w-3.5 h-3.5" />
                    )}
                    Fund Remaining (₦{unpaidBalance.toLocaleString()})
                  </Button>
                )}
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setDisputeProg(prog)}
                  className="h-8 text-xs border-amber-500/40 text-amber-400 gap-1"
                >
                  <AlertTriangle className="w-3.5 h-3.5" />
                  Support / Dispute
                </Button>
              </div>
            </div>

            <div className="space-y-2">
              {sessions.map((s) => {
                const access = evaluateJoinAccess({
                  scheduledStart: s.scheduled_start,
                  scheduledEnd: s.scheduled_end,
                  durationMinutes: s.duration_minutes,
                  status: s.status === "cancelled" ? "cancelled" : s.status === "completed" ? "completed" : "scheduled",
                  isInstant: false,
                  isHostBypass: false,
                  joinWindowMinutes: TUTOR_ROOM_JOIN_WINDOW_MINUTES,
                  serverOffsetMs,
                });
                const sessionPayable =
                  s.funding_status === "funded" ||
                  s.funding_status === "released" ||
                  Number(s.session_price) === 0;

                return (
                  <div
                    key={s.id}
                    className="p-3 rounded-xl bg-secondary/40 border border-border/40 flex flex-col md:flex-row md:items-center justify-between gap-3 text-xs"
                  >
                    <div className="space-y-0.5">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-bold text-foreground">Session #{s.session_number}</span>
                        <Badge variant="outline" className="text-[10px] capitalize">
                          {s.status.replace("_", " ")}
                        </Badge>
                        <Badge
                          variant="outline"
                          className={`text-[10px] ${
                            s.funding_status === "released" || s.funding_status === "funded"
                              ? "border-emerald-500/40 text-emerald-400"
                              : "border-amber-500/40 text-amber-400"
                          }`}
                        >
                          {s.funding_status}
                        </Badge>
                      </div>
                      <p className="text-muted-foreground flex items-center gap-2 flex-wrap">
                        <span className="inline-flex items-center gap-1 text-foreground font-medium">
                          <Clock className="w-3 h-3 text-primary" />
                          {new Date(s.scheduled_start).toLocaleString()} ({s.duration_minutes} mins)
                        </span>
                        {s.session_price > 0 && (
                          <span>• Fee: ₦{Number(s.session_price).toLocaleString()}</span>
                        )}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      {role === "student" && !sessionPayable && s.status !== "cancelled" && (
                        <Button
                          size="sm"
                          disabled={busyId === s.id}
                          onClick={() => void handleFundSession(s.id)}
                          className="h-7 px-2.5 text-[11px] bg-emerald-600 hover:bg-emerald-500 text-white gap-1"
                        >
                          <CreditCard className="w-3 h-3" /> Fund Session
                        </Button>
                      )}

                      {s.status === "scheduled" && sessionPayable && (
                        <Button
                          size="sm"
                          variant={access.canJoin ? "default" : "outline"}
                          onClick={() => {
                            if (!access.canJoin) {
                              toast.info(
                                access.reason === "too_early"
                                  ? `Classroom opens 8 mins before start (in ${formatCountdownDuration(Math.ceil(access.msUntilWindowOpens / 1000))}).`
                                  : "Session window closed."
                              );
                              return;
                            }
                            navigate(`/tutoring/room/${s.room_id}`);
                          }}
                          className="h-7 px-2.5 text-[11px] gap-1"
                        >
                          <Video className="w-3 h-3" />
                          {access.canJoin
                            ? "Join Classroom"
                            : access.reason === "too_early"
                            ? `Opens in ${formatCountdownDuration(Math.ceil(access.msUntilWindowOpens / 1000))}`
                            : "Closed"}
                        </Button>
                      )}

                      {s.status === "scheduled" && (
                        <>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              setReschedTarget({ prog, sess: s });
                              setReschedDateTime(new Date(s.scheduled_start).toISOString().slice(0, 16));
                            }}
                            className="h-7 px-2 text-[11px] gap-1"
                          >
                            <RefreshCw className="w-3 h-3" /> Reschedule
                          </Button>
                          {sessionPayable && (
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={busyId === s.id}
                              onClick={() => void handleMarkComplete(s.id)}
                              className="h-7 px-2 text-[11px] border-emerald-500/40 text-emerald-400 gap-1"
                            >
                              <CheckCircle2 className="w-3 h-3" /> Complete
                            </Button>
                          )}
                          <Button
                            size="sm"
                            variant="ghost"
                            disabled={busyId === s.id}
                            onClick={() => void handleCancelSession(s)}
                            className="h-7 px-2 text-[11px] text-destructive"
                          >
                            <XCircle className="w-3 h-3" />
                          </Button>
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </Card>
        );
      })}

      {/* Reschedule Modal */}
      <Dialog open={!!reschedTarget} onOpenChange={() => setReschedTarget(null)}>
        <DialogContent className="glass-card border-border/80 max-w-md">
          <DialogHeader>
            <DialogTitle className="text-base font-bold">
              Reschedule Session #{reschedTarget?.sess.session_number}
            </DialogTitle>
            <DialogDescription className="text-xs">
              Time-zone &amp; double-booking conflicts are verified automatically before confirming.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 text-xs">
            <div>
              <label className="font-semibold block mb-1">New Date &amp; Time</label>
              <Input
                type="datetime-local"
                value={reschedDateTime}
                onChange={(e) => setReschedDateTime(e.target.value)}
                className="text-xs"
              />
            </div>
            <div>
              <label className="font-semibold block mb-1">Reason / Note</label>
              <Input
                value={reschedReason}
                onChange={(e) => setReschedReason(e.target.value)}
                placeholder="e.g. Exam clash on original date"
                className="text-xs"
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setReschedTarget(null)}>
              Cancel
            </Button>
            <Button
              size="sm"
              disabled={!reschedDateTime || busyId === reschedTarget?.sess.id}
              onClick={() => void handleSubmitReschedule()}
            >
              Confirm New Time
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Dispute Modal */}
      <Dialog open={!!disputeProg} onOpenChange={() => setDisputeProg(null)}>
        <DialogContent className="glass-card border-border/80 max-w-md">
          <DialogHeader>
            <DialogTitle className="text-base font-bold flex items-center gap-2">
              <ShieldCheck className="w-5 h-5 text-amber-400" />
              Open Tutoring Support Dispute
            </DialogTitle>
            <DialogDescription className="text-xs">
              Report missed sessions, scheduling conflicts, or refund requests for Admin review.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 text-xs">
            <div>
              <label className="font-semibold block mb-1">Issue Summary *</label>
              <Input
                value={disputeReason}
                onChange={(e) => setDisputeReason(e.target.value)}
                placeholder="e.g. Tutor missed session / Requesting reschedule refund"
              />
            </div>
            <div>
              <label className="font-semibold block mb-1">Requested Resolution</label>
              <select
                value={disputeOutcome}
                onChange={(e) => setDisputeOutcome(e.target.value as any)}
                className="w-full h-9 rounded-md border bg-background px-2.5 text-xs"
              >
                <option value="refund">Full Refund</option>
                <option value="partial_refund">Partial Refund</option>
                <option value="reschedule">Mandatory Reschedule</option>
              </select>
            </div>
            <div>
              <label className="font-semibold block mb-1">Details *</label>
              <Textarea
                value={disputeDesc}
                onChange={(e) => setDisputeDesc(e.target.value)}
                placeholder="Provide dates, session numbers, and context..."
                className="min-h-[80px] text-xs"
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setDisputeProg(null)}>
              Cancel
            </Button>
            <Button size="sm" onClick={() => void handleOpenDispute()}>
              Submit Dispute
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
