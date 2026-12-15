import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { Header } from "@/components/dashboard/Header";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "sonner";
import {
  evaluateOSCEOrVivaWithAI,
  fetchPublishedTemplates,
  getClinicalErrorMessage,
  recoverClinicalAttempt,
  revealOsceStationMedia,
  sendOSCEPatientMessage,
  speakClinicalText,
  startClinicalExamAttempt,
  submitClinicalExamAttempt,
} from "@/lib/clinicalLabService";
import { computeRemainingSecondsFromDeadline } from "@/lib/challengeArenaUtils";
import { syncServerTimeOffset } from "@/lib/classroomTiming";
import {
  ClinicalAttemptBundle,
  ClinicalExamMode,
  ClinicalStationMedia,
  ClinicalTemplate,
  ConversationTurn,
  UserProfileHeader,
} from "@/types/clinicalLab";
import { ClinicalTimerHeader } from "@/components/clinical/ClinicalTimerHeader";
import { VoiceConversationBar } from "@/components/clinical/VoiceConversationBar";
import { ClinicalAttemptResultsView } from "@/components/clinical/ClinicalAttemptResultsView";
import { ClinicalDisclaimerBanner } from "@/components/clinical/ClinicalDisclaimerBanner";
import { SpecimenMediaViewer } from "@/components/clinical/SpecimenMediaViewer";
import {
  ArrowLeft,
  ChevronDown,
  ChevronUp,
  ClipboardList,
  Eye,
  FileImage,
  Loader2,
  Play,
  Sparkles,
  Stethoscope,
  UserCheck,
  Volume2,
} from "lucide-react";

const QUICK_HISTORY_PROMPTS = [
  "Hello, I am a medical student. May I confirm your name and age?",
  "When did this start and what does it feel like?",
  "Does it spread anywhere or have any associated symptoms?",
  "Do you have any medical conditions, take regular tablets, or have any allergies?",
  "Do you smoke, drink alcohol, or have similar conditions in the family?",
];

export default function OSCESimulator() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const attemptIdParam = searchParams.get("attemptId");

  const [profile, setProfile] = useState<UserProfileHeader | null>(null);
  const [templates, setTemplates] = useState<ClinicalTemplate[]>([]);
  const [loading, setLoading] = useState(true);
  const [starting, setStarting] = useState(false);
  const [sending, setSending] = useState(false);
  const [grading, setGrading] = useState(false);
  const [mobileBriefOpen, setMobileBriefOpen] = useState(false);
  const [mode, setMode] = useState<ClinicalExamMode>("mock_exam");

  const [bundle, setBundle] = useState<ClinicalAttemptBundle | null>(null);
  const [turns, setTurns] = useState<ConversationTurn[]>([]);
  const [studentSummary, setStudentSummary] = useState("");
  const [imageInterpretation, setImageInterpretation] = useState("");
  const [revealedMedia, setRevealedMedia] = useState<ClinicalStationMedia[]>([]);
  const [autoSpeak, setAutoSpeak] = useState(true);
  const [serverOffsetMs, setServerOffsetMs] = useState(0);
  const [remainingSeconds, setRemainingSeconds] = useState(420);
  const chatEndRef = useRef<HTMLDivElement>(null);

  const hydrateAttempt = useCallback((b: ClinicalAttemptBundle, offsetOverride?: number) => {
    setBundle(b);
    const st = b.stations[0];
    if (st) {
      const resp = b.responses?.[st.id];
      const existingTurns = Array.isArray(resp?.conversation_history) ? resp.conversation_history : [];
      if (existingTurns.length === 0 && st.patient_header?.opening_statement) {
        setTurns([
          {
            role: "patient",
            text: st.patient_header.opening_statement,
            timestamp: new Date().toISOString(),
          },
        ]);
      } else {
        setTurns(existingTurns);
      }
      setStudentSummary(typeof resp?.response_payload?.studentSummary === "string" ? resp.response_payload.studentSummary : "");
      setImageInterpretation(typeof resp?.response_payload?.imageInterpretation === "string" ? resp.response_payload.imageInterpretation : "");
      setRevealedMedia(st.media || []);
    }
    setRemainingSeconds(computeRemainingSecondsFromDeadline(b.attempt.expires_at, offsetOverride ?? serverOffsetMs));
  }, [serverOffsetMs]);

  useEffect(() => {
    supabase.auth.getSession().then(async ({ data: { session } }) => {
      if (!session?.user) {
        navigate("/auth");
        return;
      }
      try {
        const [offset, profRes, tpls] = await Promise.all([
          syncServerTimeOffset().catch(() => 0),
          supabase.from("profiles").select("*").eq("id", session.user.id).maybeSingle(),
          fetchPublishedTemplates("osce"),
        ]);
        setServerOffsetMs(offset);
        setProfile(profRes.data);
        setTemplates(tpls);

        if (attemptIdParam) {
          const recovered = await recoverClinicalAttempt(attemptIdParam);
          hydrateAttempt(recovered, offset);
        }
      } catch (err: unknown) {
        toast.error(getClinicalErrorMessage(err, "Failed to load OSCE simulator"));
      } finally {
        setLoading(false);
      }
    });
  }, [attemptIdParam, hydrateAttempt, navigate]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [turns]);

  const handleCompleteOSCE = useCallback(async () => {
    if (!bundle || !bundle.stations[0] || grading) return;
    const station = bundle.stations[0];
    try {
      setGrading(true);
      const combinedSummary = imageInterpretation.trim()
        ? `${studentSummary}\n\n[Clinical Image / Diagnostic Findings Interpretation]:\n${imageInterpretation}`
        : studentSummary;
      await evaluateOSCEOrVivaWithAI({
        attemptId: bundle.attempt.id,
        stationId: station.id,
        studentSummary: combinedSummary,
      });
      const finalized = await submitClinicalExamAttempt(bundle.attempt.id);
      setBundle(finalized);
      toast.success("OSCE encounter graded against rubric!");
    } catch (err: unknown) {
      toast.error(getClinicalErrorMessage(err, "Grading failed"));
    } finally {
      setGrading(false);
    }
  }, [bundle, grading, imageInterpretation, studentSummary]);

  useEffect(() => {
    if (!bundle || bundle.attempt.status !== "in_progress") return;
    const interval = setInterval(() => {
      const left = computeRemainingSecondsFromDeadline(bundle.attempt.expires_at, serverOffsetMs);
      setRemainingSeconds(left);
      if (left <= 0 && !grading) {
        clearInterval(interval);
        toast.info("OSCE station time expired. Submitting for AI Examiner assessment...");
        void handleCompleteOSCE();
      }
    }, 1000);
    return () => clearInterval(interval);
  }, [bundle, serverOffsetMs, grading, handleCompleteOSCE]);

  const handleStartStation = async (tpl: ClinicalTemplate) => {
    try {
      setStarting(true);
      const b = await startClinicalExamAttempt({
        templateId: tpl.id,
        examType: "osce",
        mode,
      });
      setSearchParams({ attemptId: b.attempt.id });
      hydrateAttempt(b);
    } catch (err: unknown) {
      toast.error(getClinicalErrorMessage(err, "Failed to launch OSCE station"));
    } finally {
      setStarting(false);
    }
  };

  // Workflow C: Examiner-controlled delayed auto-reveal check every 8 seconds if pending triggers exist
  useEffect(() => {
    const station = bundle?.stations[0];
    if (!bundle || bundle.attempt.status !== "in_progress" || !station) return;
    const hasExaminerControlled = station.pending_media_triggers?.some(
      (t) => t.reveal_timing === "examiner_controlled"
    );
    if (!hasExaminerControlled) return;

    const timer = setInterval(async () => {
      try {
        const updated = await revealOsceStationMedia({
          attemptId: bundle.attempt.id,
          stationId: station.id,
        });
        if (updated.length > revealedMedia.length) {
          setRevealedMedia(updated);
          toast.info("Examiner released a new clinical diagnostic image for interpretation.");
        }
      } catch {
        // silent poll skip
      }
    }, 8000);
    return () => clearInterval(timer);
  }, [bundle, revealedMedia.length]);

  const handleRequestInvestigationImage = async (mediaId?: string, requestText?: string) => {
    const station = bundle?.stations[0];
    if (!bundle || !station) return;
    try {
      const updated = await revealOsceStationMedia({
        attemptId: bundle.attempt.id,
        stationId: station.id,
        mediaId,
        requestText,
      });
      if (updated.length > revealedMedia.length) {
        setRevealedMedia(updated);
        toast.success("Diagnostic image released into station workspace.");
      }
    } catch (err) {
      toast.error(getClinicalErrorMessage(err, "Could not retrieve investigation"));
    }
  };

  const handleSendMessage = async (text: string) => {
    if (!bundle || !bundle.stations[0]) return;
    const station = bundle.stations[0];
    const optimistic: ConversationTurn = {
      role: "student",
      text,
      timestamp: new Date().toISOString(),
    };
    setTurns((prev) => [...prev, optimistic]);

    try {
      setSending(true);
      const [res, mediaCheck] = await Promise.all([
        sendOSCEPatientMessage({
          attemptId: bundle.attempt.id,
          stationId: station.id,
          message: text,
        }),
        station.pending_media_triggers && station.pending_media_triggers.length > 0
          ? revealOsceStationMedia({
              attemptId: bundle.attempt.id,
              stationId: station.id,
              requestText: text,
            }).catch(() => null)
          : Promise.resolve(null),
      ]);
      setTurns(res.conversation_history);
      if (mediaCheck && mediaCheck.length > revealedMedia.length) {
        setRevealedMedia(mediaCheck);
        toast.success("Requested clinical investigation image released!");
      }
      if (autoSpeak && res.reply) {
        void speakClinicalText(res.reply, res.voice_id || "zainab");
      }
    } catch (err: unknown) {
      toast.error(getClinicalErrorMessage(err, "Patient response error"));
    } finally {
      setSending(false);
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

  if (bundle && bundle.stations[0]) {
    const station = bundle.stations[0];
    const patient = station.patient_header;

    return (
      <div className="min-h-screen bg-background flex flex-col">
        <ClinicalTimerHeader
          title={station.title}
          mode={bundle.attempt.mode}
          currentIndex={0}
          totalStations={1}
          stationRemainingSeconds={remainingSeconds}
          examRemainingSeconds={remainingSeconds}
          allowRevisit={false}
          isSubmitting={grading}
          onExit={() => navigate("/clinical-lab")}
          onFinishExam={() => void handleCompleteOSCE()}
        />

        <main className="flex-1 max-w-7xl w-full mx-auto px-3 sm:px-6 py-4 sm:py-5 grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-5 overflow-x-hidden">
          {/* Mobile Collapsible Station Brief Toggle so Patient Interaction stays front & center */}
          <div className="lg:hidden">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setMobileBriefOpen((v) => !v)}
              className="w-full justify-between text-xs h-9"
            >
              <span className="truncate">
                Patient Brief &amp; Investigations ({patient?.patient_name || "Station"} • {revealedMedia.length} media)
              </span>
              {mobileBriefOpen ? <ChevronUp className="w-4 h-4 shrink-0" /> : <ChevronDown className="w-4 h-4 shrink-0" />}
            </Button>
          </div>

          {/* Left Panel: Candidate Instructions, Patient Card & Rubric Overview */}
          <div className={`lg:col-span-4 space-y-4 ${mobileBriefOpen ? "block" : "hidden lg:block"}`}>
            <Card className="p-4 space-y-3 border-emerald-500/30 bg-emerald-500/5">
              <div className="flex items-center justify-between">
                <Badge className="bg-emerald-500/20 text-emerald-300 border-emerald-500/40">
                  Candidate Instructions
                </Badge>
                <Badge variant="outline" className="text-[10px]">
                  {typeof station.clinical_data?.setting === "string" ? station.clinical_data.setting : "Clinical Station"}
                </Badge>
              </div>
              <p className="text-xs sm:text-sm text-foreground leading-relaxed">
                {station.candidate_instructions}
              </p>
            </Card>

            {patient && (
              <Card className="p-4 space-y-2.5">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-bold text-foreground flex items-center gap-1.5">
                    <UserCheck className="h-4 w-4 text-primary" />
                    Simulated Patient
                  </h3>
                  <Badge variant="secondary" className="capitalize text-[10px]">
                    {patient.personality.replace("_", " ")}
                  </Badge>
                </div>
                <div className="text-xs space-y-1 text-muted-foreground">
                  <p><strong className="text-foreground">Name:</strong> {patient.patient_name}</p>
                  <p><strong className="text-foreground">Age / Gender:</strong> {patient.age} yrs • {patient.gender}</p>
                  {patient.occupation && <p><strong className="text-foreground">Occupation:</strong> {patient.occupation}</p>}
                  <p><strong className="text-foreground">Presenting Complaint:</strong> {patient.presenting_complaint}</p>
                </div>
              </Card>
            )}

            {/* Rubric Domains Preview (without leaking hidden answer keys) */}
            {Array.isArray(station.rubric_summary) && station.rubric_summary.length > 0 && (
              <Card className="p-4 space-y-2.5">
                <h3 className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                  <ClipboardList className="h-3.5 w-3.5 text-primary" />
                  Assessment Domains ({station.max_marks} Marks)
                </h3>
                <div className="space-y-1.5 text-xs">
                  {station.rubric_summary.map((r) => (
                    <div key={r.id} className="flex items-center justify-between gap-2 text-muted-foreground">
                      <span className="truncate">{r.category}</span>
                      <span className="font-mono text-foreground shrink-0">{r.max_marks}m</span>
                    </div>
                  ))}
                </div>
              </Card>
            )}

            {/* Workflows A/B/C: OSCE Diagnostic Images & Investigations Panel */}
            {(revealedMedia.length > 0 || (station.pending_media_triggers && station.pending_media_triggers.length > 0)) && (
              <Card className="p-4 space-y-3 border-sky-500/30 bg-sky-500/5">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-sky-400 flex items-center gap-1.5">
                    <FileImage className="h-3.5 w-3.5" />
                    Clinical Investigations &amp; Imaging
                  </h3>
                  <Badge variant="outline" className="text-[10px]">
                    {revealedMedia.length} Revealed
                  </Badge>
                </div>

                {station.pending_media_triggers &&
                  station.pending_media_triggers.some(
                    (pm) => !revealedMedia.some((rm) => rm.id === pm.id)
                  ) && (
                    <div className="space-y-1.5">
                      <p className="text-[11px] text-muted-foreground">
                        Request diagnostic imaging during the consultation (or await examiner release):
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {station.pending_media_triggers
                          .filter((pm) => !revealedMedia.some((rm) => rm.id === pm.id))
                          .map((pm) =>
                            pm.reveal_timing === "on_request" ? (
                              <Button
                                key={pm.id}
                                size="sm"
                                variant="secondary"
                                className="h-7 text-[11px] gap-1"
                                onClick={() => void handleRequestInvestigationImage(pm.id)}
                              >
                                <Eye className="w-3 h-3" /> Request: {pm.reveal_label}
                              </Button>
                            ) : (
                              <Badge key={pm.id} variant="outline" className="text-[10px] text-amber-400 border-amber-500/40">
                                Pending Examiner Release ({pm.media_category})
                              </Badge>
                            )
                          )}
                      </div>
                    </div>
                  )}

                {revealedMedia.length > 0 && (
                  <SpecimenMediaViewer media={revealedMedia} showLabels={false} />
                )}
              </Card>
            )}
          </div>

          {/* Right Panel: AI Simulated Patient Conversation + Clinical Summary */}
          <div className="lg:col-span-8 flex flex-col gap-4">
            <Card className="p-4 sm:p-5 flex-1 flex flex-col min-h-[440px]">
              <div className="flex items-center justify-between pb-3 border-b border-border/60">
                <div className="flex items-center gap-2">
                  <Stethoscope className="h-4 w-4 text-emerald-400" />
                  <span className="text-sm font-bold text-foreground">Live Clinical Consultation</span>
                </div>
                <Badge variant="outline" className="text-[10px]">Text + Voice Enabled</Badge>
              </div>

              <div className="flex-1 overflow-y-auto py-4 space-y-3 max-h-[380px] pr-1">
                {turns.map((turn, idx) => {
                  const isStudent = turn.role === "student";
                  return (
                    <div key={idx} className={`flex ${isStudent ? "justify-end" : "justify-start"}`}>
                      <div
                        className={`max-w-[90%] sm:max-w-[85%] rounded-2xl px-3.5 sm:px-4 py-2.5 text-xs sm:text-sm leading-relaxed break-words ${
                          isStudent
                            ? "bg-primary text-primary-foreground rounded-br-sm"
                            : "bg-secondary/80 text-foreground border border-border/60 rounded-bl-sm"
                        }`}
                      >
                        <div className="flex items-center justify-between gap-3 mb-1">
                          <span className="text-[10px] font-bold uppercase opacity-75">
                            {isStudent ? "Candidate (You)" : patient?.patient_name || "Patient"}
                          </span>
                          {!isStudent && (
                            <button
                              type="button"
                              onClick={() => void speakClinicalText(turn.text, patient?.voice_id || "zainab")}
                              className="opacity-70 hover:opacity-100"
                              title="Replay audio"
                            >
                              <Volume2 className="h-3 w-3" />
                            </button>
                          )}
                        </div>
                        <p>{turn.text}</p>
                      </div>
                    </div>
                  );
                })}
                {sending && (
                  <div className="flex justify-start">
                    <div className="rounded-2xl bg-secondary/70 px-4 py-2.5 text-xs text-muted-foreground flex items-center gap-2">
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      Patient is responding...
                    </div>
                  </div>
                )}
                <div ref={chatEndRef} />
              </div>

              <VoiceConversationBar
                placeholder="Ask the patient a clinical question (or press mic to speak)..."
                isSending={sending || grading}
                autoSpeakReplies={autoSpeak}
                onToggleAutoSpeak={setAutoSpeak}
                onSend={handleSendMessage}
                quickPrompts={QUICK_HISTORY_PROMPTS}
              />
            </Card>

            {/* Structured Clinical Impression & Finish */}
            <Card className="p-4 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <Label className="text-xs font-bold">
                  Candidate Clinical Impression, Differential &amp; Next Steps (Evaluated by AI Examiner)
                </Label>
                <Button
                  onClick={() => void handleCompleteOSCE()}
                  disabled={grading}
                  size="sm"
                  className="bg-emerald-600 hover:bg-emerald-500 text-white gap-1.5"
                >
                  {grading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
                  {grading ? "Examiner Marking..." : "End Station & Receive Rubric Feedback"}
                </Button>
              </div>
              {revealedMedia.length > 0 && (
                <div className="space-y-1.5">
                  <Label className="text-xs text-sky-400">
                    Revealed Image Interpretation &amp; Findings
                  </Label>
                  <Textarea
                    rows={2}
                    value={imageInterpretation}
                    onChange={(e) => setImageInterpretation(e.target.value)}
                    placeholder="Document key radiological/ECG/histological findings, significance, and differential..."
                    className="text-sm"
                  />
                </div>
              )}
              <Textarea
                rows={3}
                value={studentSummary}
                onChange={(e) => setStudentSummary(e.target.value)}
                placeholder="Summarise your working diagnosis, key red flags, immediate investigations (e.g. ECG/Troponin), and initial management plan..."
                className="text-sm"
              />
            </Card>
          </div>
        </main>
      </div>
    );
  }

  // SETUP SCREEN
  return (
    <div className="min-h-screen bg-background flex flex-col">
      <Header profile={profile} />
      <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-1">
            <Button variant="ghost" size="sm" onClick={() => navigate("/clinical-lab")} className="h-7 px-2 text-xs text-muted-foreground">
              <ArrowLeft className="h-3.5 w-3.5 mr-1" /> Back to Clinical Lab
            </Button>
            <h1 className="text-2xl sm:text-3xl font-extrabold text-foreground flex items-center gap-2.5">
              <UserCheck className="h-7 w-7 text-emerald-400" />
              OSCE Clinical Simulator
            </h1>
            <p className="text-xs sm:text-sm text-muted-foreground">
              Conduct structured patient consultations with AI-simulated personalities and receive rubric-based examiner feedback.
            </p>
          </div>

          <div className="w-52">
            <Label className="text-xs mb-1 block">Session Mode</Label>
            <Select value={mode} onValueChange={(v) => setMode(v as ClinicalExamMode)}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="mock_exam">Formal OSCE Exam</SelectItem>
                <SelectItem value="practice">Guided Practice</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>

        <ClinicalDisclaimerBanner />

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {templates.map((tpl) => (
            <Card key={tpl.id} className="p-5 flex flex-col justify-between gap-4 border-border/70 hover:border-emerald-500/40 transition-colors">
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <Badge variant="outline" className="text-[10px]">{tpl.subject}</Badge>
                  <Badge className="bg-emerald-500/15 text-emerald-300 border-emerald-500/30 text-[10px]">
                    {Math.round(tpl.default_station_seconds / 60)} mins
                  </Badge>
                </div>
                <h3 className="text-base font-bold text-foreground">{tpl.title}</h3>
                <p className="text-xs text-muted-foreground leading-relaxed">{tpl.description}</p>
              </div>
              <Button onClick={() => void handleStartStation(tpl)} disabled={starting} className="w-full gap-1.5">
                {starting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />}
                Enter OSCE Station
              </Button>
            </Card>
          ))}
        </div>
      </main>
    </div>
  );
}
