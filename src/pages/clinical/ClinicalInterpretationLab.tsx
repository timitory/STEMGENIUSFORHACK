import { useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { Header } from "@/components/dashboard/Header";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { toast } from "sonner";
import {
  fetchPublishedTemplates,
  getClinicalErrorMessage,
  recoverClinicalAttempt,
  saveClinicalStationResponse,
  startClinicalExamAttempt,
  submitClinicalExamAttempt,
} from "@/lib/clinicalLabService";
import { computeRemainingSecondsFromDeadline } from "@/lib/challengeArenaUtils";
import { syncServerTimeOffset } from "@/lib/classroomTiming";
import { ClinicalAttemptBundle, ClinicalTemplate, UserProfileHeader } from "@/types/clinicalLab";
import { ClinicalTimerHeader } from "@/components/clinical/ClinicalTimerHeader";
import { SpecimenMediaViewer } from "@/components/clinical/SpecimenMediaViewer";
import { StationQuestionInput, StationResponseValue } from "@/components/clinical/StationQuestionInput";
import { ClinicalAttemptResultsView } from "@/components/clinical/ClinicalAttemptResultsView";
import { ClinicalDisclaimerBanner } from "@/components/clinical/ClinicalDisclaimerBanner";
import { Activity, ArrowLeft, FlaskConical, Loader2, Microscope, Play, Scan } from "lucide-react";

const MODALITIES = [
  { key: "ecg", label: "ECG Interpretation", desc: "Rhythm, rate, axis, intervals & acute ischaemic patterns", icon: <Activity className="h-5 w-5 text-rose-400" /> },
  { key: "radiology", label: "Radiology", desc: "Chest X-rays, abdominal films, CT, MRI & ultrasound", icon: <Scan className="h-5 w-5 text-sky-400" /> },
  { key: "histology", label: "Histology & Pathology", desc: "Cellular structures, tissue architecture & gross specimens", icon: <Microscope className="h-5 w-5 text-purple-400" /> },
  { key: "lab_panel", label: "Laboratory Panels", desc: "FBC, U&E, LFT, ABG acid-base & urinalysis interpretation", icon: <FlaskConical className="h-5 w-5 text-emerald-400" /> },
];

export default function ClinicalInterpretationLab() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const attemptIdParam = searchParams.get("attemptId");

  const [profile, setProfile] = useState<UserProfileHeader | null>(null);
  const [templates, setTemplates] = useState<ClinicalTemplate[]>([]);
  const [loading, setLoading] = useState(true);
  const [starting, setStarting] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const [bundle, setBundle] = useState<ClinicalAttemptBundle | null>(null);
  const [currentIdx, setCurrentIdx] = useState(0);
  const [draftResponses, setDraftResponses] = useState<Record<string, StationResponseValue>>({});
  const [serverOffsetMs, setServerOffsetMs] = useState(0);
  const [remainingSeconds, setRemainingSeconds] = useState(360);

  useEffect(() => {
    supabase.auth.getSession().then(async ({ data: { session } }) => {
      if (!session?.user) {
        navigate("/auth");
        return;
      }
      try {
        const [offset, profRes, tplData] = await Promise.all([
          syncServerTimeOffset().catch(() => 0),
          supabase.from("profiles").select("*").eq("id", session.user.id).maybeSingle(),
          fetchPublishedTemplates("interpretation"),
        ]);
        setServerOffsetMs(offset);
        setProfile(profRes.data);
        setTemplates(tplData);

        if (attemptIdParam) {
          const recovered = await recoverClinicalAttempt(attemptIdParam);
          setBundle(recovered);
          setCurrentIdx(recovered.attempt.current_station_index || 0);
          const drafts: Record<string, StationResponseValue> = {};
          Object.entries(recovered.responses || {}).forEach(([sid, r]) => {
            drafts[sid] = (r.response_payload || {}) as StationResponseValue;
          });
          setDraftResponses(drafts);
          setRemainingSeconds(computeRemainingSecondsFromDeadline(recovered.attempt.expires_at, offset));
        }
      } finally {
        setLoading(false);
      }
    });
  }, [attemptIdParam, navigate]);

  useEffect(() => {
    if (!bundle || bundle.attempt.status !== "in_progress") return;
    const t = setInterval(() => {
      setRemainingSeconds(computeRemainingSecondsFromDeadline(bundle.attempt.expires_at, serverOffsetMs));
    }, 1000);
    return () => clearInterval(t);
  }, [bundle, serverOffsetMs]);

  const startCircuit = async (tpl?: ClinicalTemplate) => {
    try {
      setStarting(true);
      const b = await startClinicalExamAttempt({
        templateId: tpl?.id || null,
        examType: "interpretation",
        mode: "practice",
        stationCount: 4,
        stationSeconds: 90,
        allowRevisit: true,
      });
      setSearchParams({ attemptId: b.attempt.id });
      setBundle(b);
      setCurrentIdx(0);
      setDraftResponses({});
      setRemainingSeconds(computeRemainingSecondsFromDeadline(b.attempt.expires_at, serverOffsetMs));
    } catch (err: unknown) {
      toast.error(getClinicalErrorMessage(err, "Could not launch interpretation circuit"));
    } finally {
      setStarting(false);
    }
  };

  const handleMoveOrSubmit = async (nextIdx: number | null) => {
    if (!bundle) return;
    const st = bundle.stations[currentIdx];
    if (st) {
      await saveClinicalStationResponse({
        attemptId: bundle.attempt.id,
        stationId: st.id,
        stationIndex: currentIdx,
        responsePayload: draftResponses[st.id] || {},
        nextStationIndex: nextIdx,
      }).catch(() => {});
    }
    if (nextIdx !== null) {
      setCurrentIdx(nextIdx);
    } else {
      try {
        setSubmitting(true);
        const completed = await submitClinicalExamAttempt(bundle.attempt.id);
        setBundle(completed);
        toast.success("Diagnostic interpretations graded!");
      } finally {
        setSubmitting(false);
      }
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
    const isLast = currentIdx >= bundle.stations.length - 1;
    return (
      <div className="min-h-screen bg-background flex flex-col overflow-x-hidden">
        <ClinicalTimerHeader
          title={bundle.attempt.title}
          mode="Diagnostic Interpretation"
          currentIndex={currentIdx}
          totalStations={bundle.stations.length}
          stationRemainingSeconds={remainingSeconds}
          examRemainingSeconds={remainingSeconds}
          allowRevisit
          isSubmitting={submitting}
          onExit={() => navigate("/clinical-lab")}
          onFinishExam={() => void handleMoveOrSubmit(null)}
        />

        <main className="flex-1 max-w-5xl w-full mx-auto px-3 sm:px-6 py-4 sm:py-6 space-y-4 sm:space-y-5">
          <div className="flex flex-wrap gap-2">
            {bundle.stations.map((s, idx) => (
              <Button
                key={s.id}
                size="sm"
                variant={idx === currentIdx ? "default" : "outline"}
                onClick={() => void handleMoveOrSubmit(idx)}
              >
                {idx + 1}. {s.clinical_data?.modality?.toUpperCase() || s.subject}
              </Button>
            ))}
          </div>

          <Card className="p-5 sm:p-6 space-y-5">
            <div>
              <Badge variant="outline" className="mb-2">{station.subject}</Badge>
              <h2 className="text-lg font-bold text-foreground">{station.title}</h2>
              {station.candidate_instructions && (
                <p className="text-xs text-muted-foreground mt-1">{station.candidate_instructions}</p>
              )}
            </div>

            <SpecimenMediaViewer media={station.media} clinicalData={station.clinical_data} />

            <div className="space-y-3 pt-2 border-t border-border/60">
              <p className="text-sm sm:text-base font-semibold text-foreground">{station.question_prompt}</p>
              <StationQuestionInput
                station={station}
                value={draftResponses[station.id] || {}}
                onChange={(payload) =>
                  setDraftResponses((prev) => ({ ...prev, [station.id]: payload }))
                }
              />
            </div>

            <div className="flex justify-between pt-3 border-t border-border/60">
              <Button variant="outline" disabled={currentIdx === 0} onClick={() => void handleMoveOrSubmit(currentIdx - 1)}>
                Previous
              </Button>
              {!isLast ? (
                <Button onClick={() => void handleMoveOrSubmit(currentIdx + 1)}>Save &amp; Next Station</Button>
              ) : (
                <Button onClick={() => void handleMoveOrSubmit(null)} disabled={submitting} className="bg-emerald-600 hover:bg-emerald-500 text-white">
                  Submit Interpretations
                </Button>
              )}
            </div>
          </Card>
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background flex flex-col">
      <Header profile={profile} />
      <main className="flex-1 max-w-6xl w-full mx-auto px-3 sm:px-6 py-4 sm:py-8 space-y-5 sm:space-y-6">
        <div className="space-y-1">
          <Button variant="ghost" size="sm" onClick={() => navigate("/clinical-lab")} className="h-7 px-2 text-xs text-muted-foreground">
            <ArrowLeft className="h-3.5 w-3.5 mr-1" /> Back to Clinical Lab
          </Button>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-foreground flex items-center gap-2.5">
            <Activity className="h-7 w-7 text-cyan-400" />
            Clinical Interpretation Lab
          </h1>
          <p className="text-xs sm:text-sm text-muted-foreground">
            Practise ECG rhythm/ischaemia reading, radiology film inspection, histology/pathology slides, and laboratory panels.
          </p>
        </div>

        <ClinicalDisclaimerBanner compact />

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {MODALITIES.map((m) => (
            <Card key={m.key} className="p-4 space-y-2 border-border/70">
              <div className="flex items-center gap-2">
                {m.icon}
                <h3 className="text-sm font-bold text-foreground">{m.label}</h3>
              </div>
              <p className="text-xs text-muted-foreground">{m.desc}</p>
            </Card>
          ))}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {templates.map((tpl) => (
            <Card key={tpl.id} className="p-5 flex flex-col justify-between gap-4 border-cyan-500/30">
              <div className="space-y-2">
                <Badge variant="outline" className="text-[10px]">{tpl.subject}</Badge>
                <h3 className="text-lg font-bold text-foreground">{tpl.title}</h3>
                <p className="text-xs text-muted-foreground">{tpl.description}</p>
              </div>
              <Button onClick={() => void startCircuit(tpl)} disabled={starting} className="gap-1.5">
                {starting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />}
                Start Interpretation Circuit
              </Button>
            </Card>
          ))}
        </div>
      </main>
    </div>
  );
}
