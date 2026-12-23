import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import {
  ShieldAlert,
  CheckCircle2,
  XCircle,
  Loader2,
  SlidersHorizontal,
  DollarSign,
  Users,
  Calendar,
  History,
} from "lucide-react";
import { toast } from "sonner";
import {
  adminFetchOpenRequestsData,
  adminModerateRequest,
  adminResolveDispute,
  adminUpdateOpenRequestPolicy,
  formatRequestBudgetLabel,
  FUNDING_STATUS_META,
} from "@/lib/openTutoringService";
import {
  TutoringRequest,
  TutoringProposal,
  TutoringProgramme,
  TutoringDispute,
} from "@/types/tutorMarketplace";

interface AdminOpenTutoringTabProps {
  onLogActivity: (action: string, targetType: string, targetId: string, details: string) => void;
}

export function AdminOpenTutoringTab({ onLogActivity }: AdminOpenTutoringTabProps) {
  const [loading, setLoading] = useState(true);
  const [subTab, setSubTab] = useState<"requests" | "proposals" | "programmes" | "disputes" | "settings" | "logs">("requests");
  const [requests, setRequests] = useState<TutoringRequest[]>([]);
  const [proposals, setProposals] = useState<TutoringProposal[]>([]);
  const [programmes, setProgrammes] = useState<TutoringProgramme[]>([]);
  const [fundingRecords, setFundingRecords] = useState<any[]>([]);
  const [disputes, setDisputes] = useState<TutoringDispute[]>([]);
  const [auditLogs, setAuditLogs] = useState<any[]>([]);
  const [policy, setPolicy] = useState<Record<string, any>>({
    allow_unfunded_requests: true,
    require_funding_before_lesson: true,
    default_commission_rate: 0.15,
    cancellation_notice_hours: 12,
    max_proposals_per_request: 25,
    default_timezone: "Africa/Lagos",
  });
  const [savingPolicy, setSavingPolicy] = useState(false);

  const loadAll = async () => {
    setLoading(true);
    try {
      const data = await adminFetchOpenRequestsData();
      setRequests(data.requests);
      setProposals(data.proposals);
      setProgrammes(data.programmes);
      setFundingRecords(data.fundingRecords);
      setDisputes(data.disputes);
      setAuditLogs(data.auditLogs);
      if (data.policy && Object.keys(data.policy).length > 0) {
        setPolicy(data.policy);
      }
    } catch (err) {
      console.error("Failed loading admin tutoring data:", err);
      toast.error("Could not load Open Tutoring data");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadAll();
  }, []);

  const handleModerate = async (reqId: string, mod: "approved" | "flagged" | "suspended") => {
    try {
      await adminModerateRequest(reqId, mod, `Moderated by Admin -> ${mod}`);
      onLogActivity("Moderated tutoring request", "tutoring_request", reqId, `Set moderation_status=${mod}`);
      toast.success(`Request marked as ${mod}`);
      void loadAll();
    } catch (err: any) {
      toast.error(err.message || "Moderation failed");
    }
  };

  const handleResolveDispute = async (d: TutoringDispute, status: TutoringDispute["status"]) => {
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;
      await adminResolveDispute(d.id, status, `Resolved as ${status}`, user.id);
      onLogActivity("Resolved tutoring dispute", "tutoring_dispute", d.id, `Status: ${status}`);
      toast.success("Dispute resolved");
      void loadAll();
    } catch (err: any) {
      toast.error(err.message || "Failed to resolve dispute");
    }
  };

  const handleSavePolicy = async () => {
    setSavingPolicy(true);
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;
      await adminUpdateOpenRequestPolicy(policy, user.id);
      onLogActivity("Updated Open Tutoring Policy", "tutoring_platform_settings", "open_requests_policy", JSON.stringify(policy));
      toast.success("Policy settings updated");
    } catch (err: any) {
      toast.error(err.message || "Failed to update settings");
    } finally {
      setSavingPolicy(false);
    }
  };

  const totalFundedNGN = fundingRecords
    .filter((f) => f.status === "funded")
    .reduce((acc, f) => acc + Number(f.amount_gross || 0), 0);

  if (loading) {
    return (
      <div className="py-12 text-center">
        <Loader2 className="w-8 h-8 animate-spin text-primary mx-auto" />
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Metrics */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
        <Card className="p-3.5 glass-card border-border/60">
          <span className="text-[10px] uppercase text-muted-foreground font-semibold">Open Requests</span>
          <p className="text-xl font-extrabold text-foreground mt-0.5">{requests.length}</p>
        </Card>
        <Card className="p-3.5 glass-card border-border/60">
          <span className="text-[10px] uppercase text-muted-foreground font-semibold">Proposals Sent</span>
          <p className="text-xl font-extrabold text-primary mt-0.5">{proposals.length}</p>
        </Card>
        <Card className="p-3.5 glass-card border-border/60">
          <span className="text-[10px] uppercase text-muted-foreground font-semibold">Programmes</span>
          <p className="text-xl font-extrabold text-foreground mt-0.5">{programmes.length}</p>
        </Card>
        <Card className="p-3.5 glass-card border-border/60">
          <span className="text-[10px] uppercase text-muted-foreground font-semibold">Escrow Funded</span>
          <p className="text-xl font-extrabold text-emerald-400 mt-0.5">₦{totalFundedNGN.toLocaleString()}</p>
        </Card>
        <Card className="p-3.5 glass-card border-border/60">
          <span className="text-[10px] uppercase text-muted-foreground font-semibold">Open Disputes</span>
          <p className="text-xl font-extrabold text-amber-400 mt-0.5">
            {disputes.filter((d) => d.status === "open" || d.status === "under_review").length}
          </p>
        </Card>
      </div>

      {/* Sub-navigation */}
      <div className="flex flex-wrap gap-2">
        {(
          [
            { id: "requests", label: `Requests (${requests.length})` },
            { id: "proposals", label: `Proposals (${proposals.length})` },
            { id: "programmes", label: `Programmes (${programmes.length})` },
            { id: "disputes", label: `Disputes (${disputes.length})` },
            { id: "settings", label: "Platform Policies" },
            { id: "logs", label: "Audit Logs" },
          ] as const
        ).map((t) => (
          <Button
            key={t.id}
            size="sm"
            variant={subTab === t.id ? "default" : "outline"}
            onClick={() => setSubTab(t.id)}
            className="h-8 text-xs"
          >
            {t.label}
          </Button>
        ))}
      </div>

      {subTab === "requests" && (
        <Card className="divide-y divide-border/40 glass-card border-border/60">
          {requests.length === 0 ? (
            <div className="p-8 text-center text-xs text-muted-foreground">No open tutoring requests yet.</div>
          ) : (
            requests.map((r) => {
              const fundMeta = FUNDING_STATUS_META[r.funding_status] || FUNDING_STATUS_META.unfunded;
              return (
                <div key={r.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <Badge variant="outline" className="font-mono text-[10px]">{r.reference_code}</Badge>
                      <span className="font-bold text-foreground">{r.title}</span>
                      <Badge variant="outline" className={`text-[10px] ${fundMeta.className}`}>{fundMeta.label}</Badge>
                      <Badge variant="secondary" className="text-[10px]">Mod: {r.moderation_status}</Badge>
                    </div>
                    <p className="text-muted-foreground">
                      Student: {r.student?.name || r.student_id} • {r.subject} • {formatRequestBudgetLabel(r)} • {r.proposals_count} proposals
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <Button size="sm" variant="outline" onClick={() => void handleModerate(r.id, "approved")} className="h-7 text-[11px] gap-1 text-emerald-400">
                      <CheckCircle2 className="w-3 h-3" /> Approve
                    </Button>
                    <Button size="sm" variant="outline" onClick={() => void handleModerate(r.id, "flagged")} className="h-7 text-[11px] gap-1 text-amber-400">
                      <ShieldAlert className="w-3 h-3" /> Flag
                    </Button>
                    <Button size="sm" variant="destructive" onClick={() => void handleModerate(r.id, "suspended")} className="h-7 text-[11px] gap-1">
                      <XCircle className="w-3 h-3" /> Suspend
                    </Button>
                  </div>
                </div>
              );
            })
          )}
        </Card>
      )}

      {subTab === "proposals" && (
        <Card className="divide-y divide-border/40 glass-card border-border/60">
          {proposals.length === 0 ? (
            <div className="p-8 text-center text-xs text-muted-foreground">No proposals yet.</div>
          ) : (
            proposals.map((p) => (
              <div key={p.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                <div>
                  <p className="font-bold text-foreground">
                    {p.tutor_profiles?.profiles?.name || "Tutor"} → {p.tutoring_requests?.title || p.request_id}
                  </p>
                  <p className="text-muted-foreground">
                    Proposed: ₦{Number(p.proposed_total_price || p.proposed_price).toLocaleString()} • Status: {p.status}
                  </p>
                </div>
                <Badge variant="outline" className="text-[10px] capitalize w-fit">{p.status}</Badge>
              </div>
            ))
          )}
        </Card>
      )}

      {subTab === "programmes" && (
        <Card className="divide-y divide-border/40 glass-card border-border/60">
          {programmes.length === 0 ? (
            <div className="p-8 text-center text-xs text-muted-foreground">No programmes created yet.</div>
          ) : (
            programmes.map((pr) => (
              <div key={pr.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                <div>
                  <p className="font-bold text-foreground">
                    #{pr.reference_code} — {pr.title}
                  </p>
                  <p className="text-muted-foreground">
                    Student: {pr.student?.name} • Tutor: {pr.tutor_profiles?.profiles?.name} • Agreed: ₦{Number(pr.agreed_total_price).toLocaleString()} • Sessions: {pr.completed_sessions}/{pr.total_sessions}
                  </p>
                </div>
                <Badge variant="secondary" className="text-[10px]">{pr.funding_status}</Badge>
              </div>
            ))
          )}
        </Card>
      )}

      {subTab === "disputes" && (
        <Card className="divide-y divide-border/40 glass-card border-border/60">
          {disputes.length === 0 ? (
            <div className="p-8 text-center text-xs text-muted-foreground">No tutoring disputes submitted.</div>
          ) : (
            disputes.map((d) => (
              <div key={d.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-foreground">{d.reason}</span>
                    <Badge variant="outline" className="text-[10px] capitalize">{d.requested_outcome.replace("_", " ")}</Badge>
                    <Badge variant="secondary" className="text-[10px] capitalize">{d.status.replace("_", " ")}</Badge>
                  </div>
                  <p className="text-muted-foreground">{d.description}</p>
                </div>
                {(d.status === "open" || d.status === "under_review") && (
                  <div className="flex items-center gap-1.5 shrink-0">
                    <Button size="sm" variant="outline" onClick={() => void handleResolveDispute(d, "resolved_refund")} className="h-7 text-[11px] text-amber-400">
                      Approve Refund
                    </Button>
                    <Button size="sm" variant="outline" onClick={() => void handleResolveDispute(d, "resolved_release")} className="h-7 text-[11px] text-emerald-400">
                      Release to Tutor
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => void handleResolveDispute(d, "dismissed")} className="h-7 text-[11px]">
                      Dismiss
                    </Button>
                  </div>
                )}
              </div>
            ))
          )}
        </Card>
      )}

      {subTab === "settings" && (
        <Card className="p-5 glass-card border-border/60 space-y-4 text-xs">
          <div className="flex items-center gap-2 font-bold text-sm text-foreground">
            <SlidersHorizontal className="w-4 h-4 text-primary" />
            Open Tutoring Policies &amp; Commission Settings
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="font-semibold text-muted-foreground block mb-1">Commission Rate (0.15 = 15%)</label>
              <Input
                type="number"
                step="0.01"
                value={policy.default_commission_rate ?? 0.15}
                onChange={(e) => setPolicy({ ...policy, default_commission_rate: Number(e.target.value) })}
                className="h-9 text-xs"
              />
            </div>
            <div>
              <label className="font-semibold text-muted-foreground block mb-1">Cancellation Notice Window (Hours)</label>
              <Input
                type="number"
                value={policy.cancellation_notice_hours ?? 12}
                onChange={(e) => setPolicy({ ...policy, cancellation_notice_hours: Number(e.target.value) })}
                className="h-9 text-xs"
              />
            </div>
            <div>
              <label className="font-semibold text-muted-foreground block mb-1">Max Proposals Per Request</label>
              <Input
                type="number"
                value={policy.max_proposals_per_request ?? 25}
                onChange={(e) => setPolicy({ ...policy, max_proposals_per_request: Number(e.target.value) })}
                className="h-9 text-xs"
              />
            </div>
          </div>
          <div className="flex flex-wrap gap-6 pt-1">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={Boolean(policy.allow_unfunded_requests)}
                onChange={(e) => setPolicy({ ...policy, allow_unfunded_requests: e.target.checked })}
              />
              <span>Allow students to publish unfunded requests first</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={Boolean(policy.require_funding_before_lesson)}
                onChange={(e) => setPolicy({ ...policy, require_funding_before_lesson: e.target.checked })}
              />
              <span>Require funding before paid sessions unlock</span>
            </label>
          </div>
          <Button size="sm" disabled={savingPolicy} onClick={() => void handleSavePolicy()}>
            {savingPolicy && <Loader2 className="w-3.5 h-3.5 animate-spin mr-1.5" />}
            Save Open Tutoring Policies
          </Button>
        </Card>
      )}

      {subTab === "logs" && (
        <Card className="divide-y divide-border/40 glass-card border-border/60">
          {auditLogs.length === 0 ? (
            <div className="p-8 text-center text-xs text-muted-foreground">No audit events recorded yet.</div>
          ) : (
            auditLogs.map((l) => (
              <div key={l.id} className="p-3 text-xs flex items-center justify-between gap-3">
                <div>
                  <span className="font-bold text-foreground">{l.action}</span>{" "}
                  <span className="text-muted-foreground">({l.entity_type})</span>
                </div>
                <span className="text-[11px] text-muted-foreground">{new Date(l.created_at).toLocaleString()}</span>
              </div>
            ))
          )}
        </Card>
      )}
    </div>
  );
}
