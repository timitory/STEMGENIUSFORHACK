import { useCallback, useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { Header } from "@/components/dashboard/Header";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "sonner";
import {
  fetchPublishedTemplates,
  getClinicalErrorMessage,
  recoverClinicalAttempt,
  requestCaseInvestigation,
  saveClinicalStationResponse,
  startClinicalExamAttempt,
  submitClinicalExamAttempt,
} from "@/lib/clinicalLabService";
import { computeRemainingSecondsFromDeadline } from "@/lib/challengeArenaUtils";
import { syncServerTimeOffset } from "@/lib/classroomTiming";
import {
  ClinicalAttemptBundle,
  ClinicalCaseInvestigationItem,
  ClinicalTemplate,
  UserProfileHeader,
} from "@/types/clinicalLab";
import { ClinicalTimerHeader } from "@/components/clinical/ClinicalTimerHeader";
import { ClinicalAttemptResultsView } from "@/components/clinical/ClinicalAttemptResultsView";
import { ClinicalDisclaimerBanner } from "@/components/clinical/ClinicalDisclaimerBanner";
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  FlaskConical,
  Loader2,
  Play,
  Stethoscope,
} from "lucide-react";

export default function ClinicalCaseSimulator() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const attemptIdParam = searchParams.get("attemptId");

  const [profile, setProfile] = useState<UserProfileHeader | null>(null);
  const [templates, setTemplates] = useState<ClinicalTemplate[]>([]);
  const [loading, setLoading] = useState(true);
  const [starting, setStarting] = useState(false);
  const [orderingId, setOrderingId] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [bundle, setBundle] = useState<ClinicalAttemptBundle | null>(null);
  const [currentIdx, setCurrentIdx] = useState(0);
  const [revealedByStation, setRevealedByStation] = useState<Record<string, ClinicalCaseInvestigationItem[]>>({});
  const [caseDrafts, setCaseDrafts] = useState<Record<string, { selectedDiagnosis?: string; managementText?: string; complicationsText?: string }>>({});
  const [serverOffsetMs, setServerOffsetMs] = useState(0);
  const [remainingSeconds, setRemainingSeconds] = useState(900);

  const hydrate = useCallback((b: ClinicalAttemptBundle, offsetOverride?: number) => {
    setBundle(b);
    setCurrentIdx(b.attempt.current_station_index || 0);
    const revMap: Record<string, ClinicalCaseInvestigationItem[]> = {};
    const draftMap: Record<string, { selectedDiagnosis?: string; managementText?: string; complicationsText?: string }> = {};
    Object.entries(b.responses || {}).forEach(([sid, resp]) => {
      revMap[sid] = resp.revealed_investigations || [];
      draftMap[sid] = (resp.response_payload || {}) as { selectedDiagnosis?: string; managementText?: string; complicationsText?: string };
    });
    setRevealedByStation(revMap);
    setCaseDrafts(draftMap);
    setRemainingSeconds(computeRemainingSecondsFromDeadline(b.attempt.expires_at, offsetOverride ?? serverOffsetMs));
  }, [serverOffsetMs]);

  useEffect(() => {
    supabase.auth.getSession().then(async ({ data: { session } }) => {
      if (!session?.user) {
        navigate("/auth");
        return;
      }
      try {
        const [offset, profRes, tplRes] = await Promise.all([
          syncServerTimeOffset().catch(() => 0),
          supabase.from("profiles").select("*").eq("id", session.user.id).maybeSingle(),
          fetchPublishedTemplates("clinical_case"),
        ]);
        setServerOffsetMs(offset);
        setProfile(profRes.data);
        setTemplates(tplRes);

        if (attemptIdParam) {
          const recovered = await recoverClinicalAttempt(attemptIdParam);
          hydrate(recovered, offset);
        }
      } catch (err: unknown) {
        toast.error(getClinicalErrorMessage(err, "Failed to load Clinical Case Simulator"));
      } finally {
        setLoading(false);
      }
    });
  }, [attemptIdParam, hydrate, navigate]);

  useEffect(() => {
    if (!bundle || bundle.attempt.status !== "in_progress") return;
    const t = setInterval(() => {
      setRemainingSeconds(computeRemainingSecondsFromDeadline(bundle.attempt.expires_at, serverOffsetMs));
    }, 1000);
    return () => clearInterval(t);
  }, [bundle, serverOffsetMs]);

  const startCaseSuite = async (tpl?: ClinicalTemplate) => {
    try {
      setStarting(true);
      const b = await startClinicalExamAttempt({
        templateId: tpl?.id || null,
        examType: "clinical_case",
        mode: "practice",
        stationCount: 3,
        stationSeconds: 300,
        allowRevisit: true,
      });
      setSearchParams({ attemptId: b.attempt.id });
      hydrate(b);
    } catch (err: unknown) {
      toast.error(getClinicalErrorMessage(err, "Could not start clinical case"));
    } finally {
      setStarting(false);
    }
  };

  const handleOrderInvestigation = async (stationId: string, invId: string) => {
    if (!bundle) return;
    try {
      setOrderingId(invId);
      const res = await requestCaseInvestigation({
        attemptId: bundle.attempt.id,
        stationId,
        investigationId: invId,
      });
      setRevealedByStation((prev) => ({
        ...prev,
        [stationId]: res.revealed_investigations,
      }));
      toast.success(`Result ready: ${res.investigation.name}`);
    } catch (err: unknown) {
      toast.error(getClinicalErrorMessage(err, "Could not order investigation"));
    } finally {
      setOrderingId(null);
    }
  };

  const saveAndSwitchCase = async (nextIdx: number) => {
    if (!bundle) return;
    const st = bundle.stations[currentIdx];
    if (st) {
      await saveClinicalStationResponse({
        attemptId: bundle.attempt.id,
        stationId: st.id,
        stationIndex: currentIdx,
        responsePayload: caseDrafts[st.id] || {},
        nextStationIndex: nextIdx,
      }).catch(() => {});
    }
    setCurrentIdx(nextIdx);
  };

  const handleSubmitCases = async () => {
    if (!bundle || submitting) return;
    try {
      setSubmitting(true);
      const st = bundle.stations[currentIdx];
      if (st) {
        await saveClinicalStationResponse({
          attemptId: bundle.attempt.id,
          stationId: st.id,
          stationIndex: currentIdx,
          responsePayload: caseDrafts[st.id] || {},
        }).catch(() => {});
      }
      const completed = await submitClinicalExamAttempt(bundle.attempt.id);
      setBundle(completed);
      toast.success("Clinical cases submitted!");
    } catch (err: unknown) {
      toast.error(getClinicalErrorMessage(err, "Submission failed"));
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    );
  }

  if (bundle && bundle.attempt.status !== "in_progress") {
    return (
      <div className="min-h-screen bg-background">
        <Header profile={profile} />
        <ClinicalAttemptResultsView
          bundle={bundle}
          onRetry={() => {
            setBundle(null);
            setSearchParams({});
          }}
          onBackToLab={() => navigate("/clinical-lab")}
        />
      </div>
    );
  }

  if (bundle && bundle.stations[currentIdx]) {
    const station = bundle.stations[currentIdx];
    const caseHeader = station.case_header;
    const revealed = revealedByStation[station.id] || [];
    const revealedIds = new Set(revealed.map((r) => r.id));
    const draft = caseDrafts[station.id] || {};

    return (
      <div className="min-h-screen bg-background flex flex-col overflow-x-hidden">
        <ClinicalTimerHeader
          title={bundle.attempt.title}
          mode={bundle.attempt.mode}
          currentIndex={currentIdx}
          totalStations={bundle.stations.length}
          stationRemainingSeconds={remainingSeconds}
          examRemainingSeconds={remainingSeconds}
          allowRevisit
          isSubmitting={submitting}
          onExit={() => navigate("/clinical-lab")}
          onFinishExam={() => void handleSubmitCases()}
        />

        <main className="flex-1 max-w-6xl w-full mx-auto px-3 sm:px-6 py-4 sm:py-6 space-y-4 sm:space-y-5">
          {/* Case Switcher */}
          <div className="flex flex-wrap gap-2">
            {bundle.stations.map((s, idx) => (
              <Button
                key={s.id}
                size="sm"
                variant={idx === currentIdx ? "default" : "outline"}
                onClick={() => void saveAndSwitchCase(idx)}
              >
                Case {idx + 1}: {s.subject}
              </Button>
            ))}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            {/* Left: Patient Summary, Vitals, Investigation Ordering */}
            <div className="lg:col-span-6 space-y-4">
              <Card className="p-5 space-y-3 border-sky-500/30 bg-sky-500/5">
                <div className="flex items-center justify-between">
                  <Badge className="bg-sky-500/20 text-sky-300 border-sky-500/40">
                    Clinical Presentation
                  </Badge>
                  <Badge variant="outline">{station.subject}</Badge>
                </div>
                <h2 className="text-lg font-bold text-foreground">{station.title}</h2>
                <p className="text-sm text-foreground/90 leading-relaxed">
                  {caseHeader?.patient_summary || station.candidate_instructions}
                </p>

                {caseHeader?.vitals && Object.keys(caseHeader.vitals).length > 0 && (
                  <div className="pt-2 border-t border-border/50">
                    <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground mb-2 flex items-center gap-1.5">
                      <Activity className="h-3.5 w-3.5 text-rose-400" />
                      Bedside Observations &amp; Vitals
                    </p>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                      {Object.entries(caseHeader.vitals).map(([k, v]) => (
                        <div key={k} className="rounded-lg border border-border/60 bg-background/70 px-2.5 py-1.5 text-xs">
                          <span className="text-[10px] uppercase text-muted-foreground block">{k}</span>
                          <span className="font-mono font-bold text-foreground">{v}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </Card>

              <Card className="p-5 space-y-3">
                <h3 className="text-sm font-bold text-foreground flex items-center gap-2">
                  <FlaskConical className="h-4 w-4 text-primary" />
                  Order Targeted Investigations
                </h3>
                <p className="text-xs text-muted-foreground">
                  Request relevant tests below. Only validated results stored for this patient will be revealed.
                </p>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {(caseHeader?.available_investigations || []).map((inv) => {
                    const ordered = revealedIds.has(inv.id);
                    return (
                      <Button
                        key={inv.id}
                        type="button"
                        variant={ordered ? "secondary" : "outline"}
                        disabled={ordered || orderingId === inv.id}
                        onClick={() => void handleOrderInvestigation(station.id, inv.id)}
                        className="justify-between h-auto py-2.5 px-3 text-left"
                      >
                        <div className="min-w-0 pr-2">
                          <p className="text-xs font-semibold truncate">{inv.name}</p>
                          <p className="text-[10px] text-muted-foreground">{inv.category}</p>
                        </div>
                        {orderingId === inv.id ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" />
                        ) : ordered ? (
                          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                        ) : (
                          <Badge variant="outline" className="text-[9px] shrink-0">{inv.cost_label || "Order"}</Badge>
                        )}
                      </Button>
                    );
                  })}
                </div>

                {revealed.length > 0 && (
                  <div className="space-y-2 pt-3 border-t border-border/60">
                    <p className="text-xs font-bold text-emerald-300">Investigation Results</p>
                    {revealed.map((r) => (
                      <div key={r.id} className="rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-3 text-xs space-y-1">
                        <div className="flex items-center justify-between">
                          <span className="font-bold text-foreground">{r.name}</span>
                          <Badge variant="outline" className="text-[9px]">{r.category}</Badge>
                        </div>
                        <p className="text-foreground/90 leading-relaxed">{r.result}</p>
                      </div>
                    ))}
                  </div>
                )}
              </Card>
            </div>

            {/* Right: Differential, Diagnosis & Management */}
            <div className="lg:col-span-6 space-y-4">
              <Card className="p-5 space-y-4">
                <h3 className="text-sm font-bold text-foreground flex items-center gap-2">
                  <Stethoscope className="h-4 w-4 text-primary" />
                  Clinical Diagnosis &amp; Management Decisions
                </h3>

                <div className="space-y-2">
                  <Label className="text-xs font-semibold">Select Most Likely Diagnosis</Label>
                  <div className="space-y-2">
                    {(caseHeader?.differential_options || []).map((opt) => {
                      const active = draft.selectedDiagnosis === opt;
                      return (
                        <button
                          key={opt}
                          type="button"
                          onClick={() =>
                            setCaseDrafts((prev) => ({
                              ...prev,
                              [station.id]: { ...draft, selectedDiagnosis: opt },
                            }))
                          }
                          className={`w-full text-left rounded-xl border p-3 text-sm transition-all ${
                            active
                              ? "border-primary bg-primary/15 font-semibold text-foreground"
                              : "border-border/70 bg-card hover:border-primary/40"
                          }`}
                        >
                          {opt}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="space-y-2">
                  <Label className="text-xs font-semibold">Immediate Management &amp; Escalation Plan</Label>
                  <Textarea
                    rows={4}
                    value={draft.managementText || ""}
                    onChange={(e) =>
                      setCaseDrafts((prev) => ({
                        ...prev,
                        [station.id]: { ...draft, managementText: e.target.value },
                      }))
                    }
                    placeholder="Outline immediate ABCDE stabilisation, medications/doses, contraindications, and definitive escalation..."
                    className="text-sm"
                  />
                </div>

                <div className="space-y-2">
                  <Label className="text-xs font-semibold flex items-center gap-1.5">
                    <AlertTriangle className="h-3.5 w-3.5 text-amber-400" />
                    Potential Complications &amp; Red Flags
                  </Label>
                  <Textarea
                    rows={3}
                    value={draft.complicationsText || ""}
                    onChange={(e) =>
                      setCaseDrafts((prev) => ({
                        ...prev,
                        [station.id]: { ...draft, complicationsText: e.target.value },
                      }))
                    }
                    placeholder="List critical complications or emergency red flags to monitor..."
                    className="text-sm"
                  />
                </div>

                <div className="flex items-center justify-between pt-2">
                  {currentIdx < bundle.stations.length - 1 ? (
                    <Button onClick={() => void saveAndSwitchCase(currentIdx + 1)}>
                      Save &amp; Next Case
                    </Button>
                  ) : (
                    <Button
                      onClick={() => void handleSubmitCases()}
                      disabled={submitting}
                      className="bg-emerald-600 hover:bg-emerald-500 text-white"
                    >
                      {submitting ? <Loader2 className="h-4 w-4 animate-spin mr-1.5" /> : null}
                      Submit All Cases
                    </Button>
                  )}
                </div>
              </Card>
            </div>
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background flex flex-col">
      <Header profile={profile} />
      <main className="flex-1 max-w-5xl w-full mx-auto px-3 sm:px-6 py-4 sm:py-8 space-y-5 sm:space-y-6">
        <div className="space-y-1">
          <Button variant="ghost" size="sm" onClick={() => navigate("/clinical-lab")} className="h-7 px-2 text-xs text-muted-foreground">
            <ArrowLeft className="h-3.5 w-3.5 mr-1" /> Back to Clinical Lab
          </Button>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-foreground flex items-center gap-2.5">
            <Stethoscope className="h-7 w-7 text-sky-400" />
            Clinical Case Simulator
          </h1>
          <p className="text-xs sm:text-sm text-muted-foreground">
            Manage realistic progressive patient cases: order targeted investigations, interpret findings, diagnose, and escalate emergencies.
          </p>
        </div>

        <ClinicalDisclaimerBanner />

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {templates.map((tpl) => (
            <Card key={tpl.id} className="p-5 flex flex-col justify-between gap-4 border-sky-500/30">
              <div className="space-y-2">
                <Badge variant="outline" className="text-[10px]">{tpl.subject}</Badge>
                <h3 className="text-lg font-bold text-foreground">{tpl.title}</h3>
                <p className="text-xs text-muted-foreground leading-relaxed">{tpl.description}</p>
              </div>
              <Button onClick={() => void startCaseSuite(tpl)} disabled={starting} className="gap-1.5">
                {starting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />}
                Launch Clinical Cases
              </Button>
            </Card>
          ))}
        </div>
      </main>
    </div>
  );
}
