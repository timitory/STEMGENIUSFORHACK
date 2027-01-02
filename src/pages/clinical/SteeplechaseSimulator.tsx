import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { Header } from "@/components/dashboard/Header";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { toast } from "sonner";
import {
  fetchAvailableSubjectsAndTopics,
  fetchPublishedTemplates,
  getClinicalErrorMessage,
  recoverClinicalAttempt,
  saveClinicalStationResponse,
  startClinicalExamAttempt,
  submitClinicalExamAttempt,
} from "@/lib/clinicalLabService";
import { computeRemainingSecondsFromDeadline } from "@/lib/challengeArenaUtils";
import { syncServerTimeOffset } from "@/lib/classroomTiming";
import { ClinicalAttemptBundle, ClinicalExamMode, ClinicalImageAsset, ClinicalTemplate, UserProfileHeader } from "@/types/clinicalLab";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { createPersonalImageSteeplechase, fetchAccessibleImageAssets } from "@/lib/clinicalMediaService";
import { ImageUploadWizard } from "@/components/clinical/ImageUploadWizard";
import { ImageAnnotationEditor, type AnnotatedStationBundle } from "@/components/clinical/ImageAnnotationEditor";
import { ClinicalTimerHeader } from "@/components/clinical/ClinicalTimerHeader";
import { SpecimenMediaViewer } from "@/components/clinical/SpecimenMediaViewer";
import { StationQuestionInput, StationResponseValue } from "@/components/clinical/StationQuestionInput";
import {
  isSteeplechaseEligibleSubject,
  STEEPLECHASE_ELIGIBLE_SUBJECTS,
} from "@/lib/academicTaxonomy";
import { ClinicalAttemptResultsView } from "@/components/clinical/ClinicalAttemptResultsView";
import { ClinicalDisclaimerBanner } from "@/components/clinical/ClinicalDisclaimerBanner";
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  ImagePlus,
  Loader2,
  Lock,
  MapPin,
  Play,
  SkipForward,
  Timer,
} from "lucide-react";

const FACULTIES = [
  "All Faculties",
  "Basic Medical Sciences",
  "Clinical Sciences",
  "Nursing & Allied Health",
  "Pharmacy & Pharmacology",
];

export default function SteeplechaseSimulator() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const attemptIdParam = searchParams.get("attemptId");
  const initialSubjectParam = searchParams.get("subject") || "all";
  const safeInitialSubject =
    initialSubjectParam === "all" || isSteeplechaseEligibleSubject(initialSubjectParam)
      ? initialSubjectParam
      : "Anatomy";
  const initialTopic = searchParams.get("topic") || "all";

  const [profile, setProfile] = useState<UserProfileHeader | null>(null);
  const [loading, setLoading] = useState(true);
  const [starting, setStarting] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // Setup state
  const [templates, setTemplates] = useState<ClinicalTemplate[]>([]);
  const [templateDisciplineFilter, setTemplateDisciplineFilter] = useState<string>("all");
  const [subjects, setSubjects] = useState<string[]>([]);
  const [topicsBySubject, setTopicsBySubject] = useState<Record<string, string[]>>({});
  const [faculty, setFaculty] = useState("All Faculties");
  const [subject, setSubject] = useState(safeInitialSubject);
  const [topic, setTopic] = useState(initialTopic);
  const [difficulty, setDifficulty] = useState("mixed");
  const [stationCount, setStationCount] = useState("15");
  const [stationSeconds, setStationSeconds] = useState("60");
  const [mode, setMode] = useState<ClinicalExamMode>("mock_exam");
  const [allowRevisit, setAllowRevisit] = useState(false);

  // Personal / Image-based Steeplechase builder
  const [imageAssets, setImageAssets] = useState<ClinicalImageAsset[]>([]);
  const [uploadDialogOpen, setUploadDialogOpen] = useState(false);
  const [annotateAsset, setAnnotateAsset] = useState<ClinicalImageAsset | null>(null);

  // Active exam state
  const [bundle, setBundle] = useState<ClinicalAttemptBundle | null>(null);
  const [currentIdx, setCurrentIdx] = useState(0);
  const [draftResponses, setDraftResponses] = useState<Record<string, StationResponseValue>>({});
  const [serverOffsetMs, setServerOffsetMs] = useState(0);
  const [examRemaining, setExamRemaining] = useState(0);
  const [stationRemaining, setStationRemaining] = useState(45);
  const [stationStartedLocalMs, setStationStartedLocalMs] = useState(Date.now());
  const autoAdvanceLockRef = useRef(false);

  const hydrateBundle = useCallback((b: ClinicalAttemptBundle, offsetOverride?: number) => {
    const effectiveOffset = offsetOverride ?? serverOffsetMs;
    setBundle(b);
    const idx = Math.min(b.attempt.current_station_index || 0, Math.max(0, b.stations.length - 1));
    setCurrentIdx(idx);

    const initialDrafts: Record<string, StationResponseValue> = {};
    Object.entries(b.responses || {}).forEach(([sid, resp]) => {
      initialDrafts[sid] = (resp.response_payload || {}) as StationResponseValue;
    });
    setDraftResponses(initialDrafts);

    const station = b.stations[idx];
    const stationDur = station ? (b.attempt.station_durations?.[station.id] ?? station.duration_seconds ?? 45) : 45;
    const elapsedSinceStationStart = Math.max(
      0,
      Math.floor((Date.now() + effectiveOffset - new Date(b.attempt.station_started_at).getTime()) / 1000)
    );
    setStationRemaining(Math.max(1, stationDur - elapsedSinceStationStart));
    setStationStartedLocalMs(Date.now());
    setExamRemaining(computeRemainingSecondsFromDeadline(b.attempt.expires_at, effectiveOffset));
    autoAdvanceLockRef.current = false;
  }, [serverOffsetMs]);

  useEffect(() => {
    supabase.auth.getSession().then(async ({ data: { session } }) => {
      if (!session?.user) {
        navigate("/auth");
        return;
      }
      try {
        const [offset, profRes, tplData, meta, imgs] = await Promise.all([
          syncServerTimeOffset().catch(() => 0),
          supabase.from("profiles").select("*").eq("id", session.user.id).maybeSingle(),
          fetchPublishedTemplates("steeplechase"),
          fetchAvailableSubjectsAndTopics(),
          fetchAccessibleImageAssets().catch(() => [] as ClinicalImageAsset[]),
        ]);
        setServerOffsetMs(offset);
        setProfile(profRes.data);
        setTemplates(tplData);
        const filteredSubjects = (meta.subjects || []).filter((s) =>
          isSteeplechaseEligibleSubject(s)
        );
        const combinedSubjects = Array.from(
          new Set(["Anatomy", ...filteredSubjects, ...STEEPLECHASE_ELIGIBLE_SUBJECTS])
        );
        setSubjects(filteredSubjects.length > 0 ? filteredSubjects : combinedSubjects.slice(0, 10));
        setTopicsBySubject(meta.topicsBySubject);
        setImageAssets(imgs);

        if (attemptIdParam) {
          const recovered = await recoverClinicalAttempt(attemptIdParam);
          hydrateBundle(recovered, offset);
        }
      } catch (err: unknown) {
        toast.error(getClinicalErrorMessage(err, "Could not load Steeplechase simulator"));
      } finally {
        setLoading(false);
      }
    });
  }, [attemptIdParam, hydrateBundle, navigate]);

  const currentStation = bundle?.stations[currentIdx] || null;
  const availableTopics = useMemo(() => {
    if (subject === "all") {
      return Array.from(new Set(Object.values(topicsBySubject).flat())).sort();
    }
    return topicsBySubject[subject] || [];
  }, [subject, topicsBySubject]);

  const handleStartTemplate = async (template: ClinicalTemplate) => {
    try {
      setStarting(true);
      const b = await startClinicalExamAttempt({
        templateId: template.id,
        examType: "steeplechase",
        mode,
        allowRevisit: mode === "practice" ? true : allowRevisit,
      });
      setSearchParams({ attemptId: b.attempt.id });
      hydrateBundle(b);
      toast.success(`Started: ${template.title}`);
    } catch (err: unknown) {
      toast.error(getClinicalErrorMessage(err, "Failed to start Steeplechase"));
    } finally {
      setStarting(false);
    }
  };

  const handleStartCustom = async () => {
    try {
      setStarting(true);
      const b = await startClinicalExamAttempt({
        examType: "steeplechase",
        mode,
        subject: subject === "all" ? undefined : subject,
        topic: topic === "all" ? undefined : topic,
        difficulty,
        stationCount: Number(stationCount),
        stationSeconds: Number(stationSeconds),
        allowRevisit: mode === "practice" ? true : allowRevisit,
      });
      setSearchParams({ attemptId: b.attempt.id });
      hydrateBundle(b);
      toast.success("Custom Steeplechase launched!");
    } catch (err: unknown) {
      toast.error(getClinicalErrorMessage(err, "No stations matched those filters. Try 'All Subjects'."));
    } finally {
      setStarting(false);
    }
  };

  const persistCurrentStation = useCallback(async (nextIdx: number | null) => {
    if (!bundle || !currentStation) return;
    const payload = draftResponses[currentStation.id] || {};
    const spent = Math.max(1, Math.round((Date.now() - stationStartedLocalMs) / 1000));
    await saveClinicalStationResponse({
      attemptId: bundle.attempt.id,
      stationId: currentStation.id,
      stationIndex: currentIdx,
      responsePayload: payload,
      timeSpentSeconds: spent,
      nextStationIndex: nextIdx,
    });
  }, [bundle, currentIdx, currentStation, draftResponses, stationStartedLocalMs]);

  const goToStation = useCallback(async (targetIdx: number) => {
    if (!bundle || !currentStation) return;
    if (targetIdx < currentIdx && !bundle.attempt.allow_revisit) {
      toast.error("Revisiting previous stations is locked in strict examination mode.");
      return;
    }
    try {
      await persistCurrentStation(targetIdx);
      const nextSt = bundle.stations[targetIdx];
      const dur = bundle.attempt.station_durations?.[nextSt.id] ?? nextSt.duration_seconds ?? 45;
      setCurrentIdx(targetIdx);
      setStationRemaining(dur);
      setStationStartedLocalMs(Date.now());
      autoAdvanceLockRef.current = false;
    } catch (err: unknown) {
      toast.error(getClinicalErrorMessage(err, "Could not advance station"));
    }
  }, [bundle, currentIdx, currentStation, persistCurrentStation]);

  const handleSubmitExam = useCallback(async () => {
    if (!bundle || submitting) return;
    try {
      setSubmitting(true);
      await persistCurrentStation(null).catch(() => {});
      const completed = await submitClinicalExamAttempt(bundle.attempt.id);
      setBundle(completed);
      toast.success("Steeplechase submitted and graded!");
    } catch (err: unknown) {
      toast.error(getClinicalErrorMessage(err, "Submission failed"));
    } finally {
      setSubmitting(false);
    }
  }, [bundle, persistCurrentStation, submitting]);

  const handleAutoAdvanceOrSubmit = useCallback(async (forceSubmit: boolean) => {
    if (!bundle) return;
    const isLast = currentIdx >= bundle.stations.length - 1;
    if (forceSubmit || isLast) {
      await handleSubmitExam();
    } else {
      toast.info(`Time expired on Station ${currentIdx + 1}. Moving to next station.`);
      await goToStation(currentIdx + 1);
    }
  }, [bundle, currentIdx, goToStation, handleSubmitExam]);

  useEffect(() => {
    if (!bundle || bundle.attempt.status !== "in_progress") return;

    const timer = setInterval(() => {
      const totalLeft = computeRemainingSecondsFromDeadline(bundle.attempt.expires_at, serverOffsetMs);
      setExamRemaining(totalLeft);

      setStationRemaining((prev) => {
        if (prev <= 1) {
          if (!autoAdvanceLockRef.current) {
            autoAdvanceLockRef.current = true;
            void handleAutoAdvanceOrSubmit(totalLeft <= 1);
          }
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => clearInterval(timer);
  }, [bundle, currentIdx, serverOffsetMs, handleAutoAdvanceOrSubmit]);

  const resetToSetup = () => {
    setBundle(null);
    setSearchParams({});
  };

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    );
  }

  // RESULTS SCREEN
  if (bundle && bundle.attempt.status !== "in_progress") {
    return (
      <div className="min-h-screen bg-background">
        <Header profile={profile} />
        <ClinicalAttemptResultsView
          bundle={bundle}
          onRetry={resetToSetup}
          onBackToLab={() => navigate("/clinical-lab")}
        />
      </div>
    );
  }

  // ACTIVE EXAMINATION SCREEN
  if (bundle && currentStation) {
    const isLast = currentIdx >= bundle.stations.length - 1;
    return (
      <div className="min-h-screen bg-background flex flex-col">
        <ClinicalTimerHeader
          title={bundle.attempt.title}
          mode={bundle.attempt.mode}
          currentIndex={currentIdx}
          totalStations={bundle.stations.length}
          stationRemainingSeconds={stationRemaining}
          examRemainingSeconds={examRemaining}
          allowRevisit={bundle.attempt.allow_revisit}
          allowEarlySubmit={bundle.attempt.allow_early_submit}
          isSubmitting={submitting}
          onExit={() => navigate("/clinical-lab")}
          onFinishExam={() => void handleSubmitExam()}
        />

        <main className="flex-1 max-w-5xl w-full mx-auto px-3 sm:px-6 py-4 sm:py-6 space-y-4 sm:space-y-5 overflow-x-hidden">
          {/* Station Meta & Progress Pills */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <Badge variant="outline">{currentStation.subject}</Badge>
              {currentStation.topic && <Badge variant="secondary">{currentStation.topic}</Badge>}
              <Badge className="bg-primary/15 text-primary border-primary/30 uppercase text-[10px]">
                {currentStation.question_format.replace("_", " ")}
              </Badge>
            </div>
            <span className="text-xs text-muted-foreground font-mono">{currentStation.max_marks} marks</span>
          </div>

          {/* Station Navigation Bar (horizontally scrollable on narrow phones, wraps on desktop) */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1 sm:flex-wrap sm:overflow-visible">
            {bundle.stations.map((s, idx) => {
              const answered = Boolean(
                draftResponses[s.id] && Object.keys(draftResponses[s.id]).length > 0
              );
              const locked = idx < currentIdx && !bundle.attempt.allow_revisit;
              return (
                <button
                  key={s.id}
                  type="button"
                  disabled={locked}
                  onClick={() => void goToStation(idx)}
                  className={`h-8 min-w-[34px] px-2 rounded-lg text-xs font-bold border transition-all flex items-center justify-center gap-1 ${
                    idx === currentIdx
                      ? "bg-primary text-primary-foreground border-primary"
                      : locked
                      ? "bg-muted/40 text-muted-foreground/50 border-border/30 cursor-not-allowed"
                      : answered
                      ? "bg-emerald-500/15 text-emerald-300 border-emerald-500/40"
                      : "bg-card text-muted-foreground border-border/60 hover:border-primary/40"
                  }`}
                >
                  {locked && <Lock className="h-2.5 w-2.5" />}
                  {idx + 1}
                </button>
              );
            })}
          </div>

          <Card className="p-5 sm:p-6 space-y-5 border-border/80">
            <div className="space-y-2">
              <h2 className="text-lg sm:text-xl font-bold text-foreground">{currentStation.title}</h2>
              {currentStation.candidate_instructions && (
                <div className="rounded-lg border border-primary/25 bg-primary/5 p-3 text-xs text-foreground/90">
                  <strong>Instructions: </strong>
                  {currentStation.candidate_instructions}
                </div>
              )}
            </div>

            <SpecimenMediaViewer
              media={currentStation.media}
              clinicalData={currentStation.clinical_data}
              pins={currentStation.pins_or_hotspots}
              selectedPinId={draftResponses[currentStation.id]?.pinId}
              onSelectPin={(pinId) =>
                setDraftResponses((prev) => ({
                  ...prev,
                  [currentStation.id]: { ...(prev[currentStation.id] || {}), pinId },
                }))
              }
            />

            <div className="space-y-3 pt-2 border-t border-border/60">
              <p className="text-sm sm:text-base font-semibold text-foreground leading-relaxed">
                {currentStation.question_prompt}
              </p>

              <StationQuestionInput
                station={currentStation}
                value={draftResponses[currentStation.id] || {}}
                onFocusPin={(pinId) =>
                  setDraftResponses((prev) => ({
                    ...prev,
                    [currentStation.id]: {
                      ...(prev[currentStation.id] || {}),
                      pinId: pinId ?? undefined,
                    },
                  }))
                }
                onChange={(payload) =>
                  setDraftResponses((prev) => ({ ...prev, [currentStation.id]: payload }))
                }
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-border/60">
              <Button
                variant="outline"
                disabled={currentIdx === 0 || !bundle.attempt.allow_revisit}
                onClick={() => void goToStation(currentIdx - 1)}
                className="gap-1.5"
              >
                <ChevronLeft className="h-4 w-4" />
                Previous Station
              </Button>

              <div className="flex items-center gap-2">
                {!isLast ? (
                  <Button onClick={() => void goToStation(currentIdx + 1)} className="gap-1.5">
                    {draftResponses[currentStation.id] ? "Save & Next Station" : "Skip / Next Station"}
                    {draftResponses[currentStation.id] ? (
                      <ChevronRight className="h-4 w-4" />
                    ) : (
                      <SkipForward className="h-4 w-4" />
                    )}
                  </Button>
                ) : (
                  <Button
                    onClick={() => void handleSubmitExam()}
                    disabled={submitting}
                    className="bg-emerald-600 hover:bg-emerald-500 text-white gap-1.5"
                  >
                    {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                    Complete &amp; Submit Examination
                  </Button>
                )}
              </div>
            </div>
          </Card>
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
            <Button
              variant="ghost"
              size="sm"
              onClick={() => navigate("/clinical-lab")}
              className="h-7 px-2 text-xs text-muted-foreground"
            >
              <ArrowLeft className="h-3.5 w-3.5 mr-1" /> Back to Clinical Lab
            </Button>
            <h1 className="text-2xl sm:text-3xl font-extrabold text-foreground flex items-center gap-2.5">
              <Timer className="h-7 w-7 text-violet-400" />
              Steeplechase Practical Simulator
            </h1>
            <p className="text-xs sm:text-sm text-muted-foreground">
              Configure a timed medical practical spotter circuit or launch an image-pinned spotter station.
            </p>
          </div>
          <Button onClick={() => setUploadDialogOpen(true)} className="gap-1.5">
            <ImagePlus className="h-4 w-4" /> Upload &amp; Pin Image Station
          </Button>
        </div>

        <ClinicalDisclaimerBanner compact />

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Custom Examination Setup */}
          <Card className="lg:col-span-5 p-5 space-y-4 border-primary/30">
            <h2 className="text-base font-bold text-foreground">Configure Custom Steeplechase</h2>

            <div className="space-y-3">
              <div className="space-y-1.5">
                <Label className="text-xs">Faculty / Programme</Label>
                <Select value={faculty} onValueChange={setFaculty}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {FACULTIES.map((f) => <SelectItem key={f} value={f}>{f}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs">Subject / Discipline</Label>
                <Select value={subject} onValueChange={(v) => { setSubject(v); setTopic("all"); }}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Medical Subjects</SelectItem>
                    {subjects.map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs">Topic</Label>
                <Select value={topic} onValueChange={setTopic}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Topics in Subject</SelectItem>
                    {availableTopics.map((t) => <SelectItem key={t} value={t}>{t}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div className="space-y-1.5">
                  <Label className="text-xs">Difficulty</Label>
                  <Select value={difficulty} onValueChange={setDifficulty}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="mixed">Mixed</SelectItem>
                      <SelectItem value="easy">Easy</SelectItem>
                      <SelectItem value="medium">Medium</SelectItem>
                      <SelectItem value="hard">Hard</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <Label className="text-xs">Stations</Label>
                  <Select value={stationCount} onValueChange={setStationCount}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {["3", "5", "10", "15", "20", "30"].map((n) => (
                        <SelectItem key={n} value={n}>{n}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <Label className="text-xs">Sec/Station</Label>
                  <Select value={stationSeconds} onValueChange={setStationSeconds}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="30">30s</SelectItem>
                      <SelectItem value="45">45s</SelectItem>
                      <SelectItem value="60">60s</SelectItem>
                      <SelectItem value="90">90s</SelectItem>
                      <SelectItem value="120">120s</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs">Examination Mode</Label>
                <Select value={mode} onValueChange={(v) => setMode(v as ClinicalExamMode)}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="mock_exam">Strict Steeplechase Exam Mode</SelectItem>
                    <SelectItem value="practice">Practice Mode (Revisit Allowed)</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              {mode === "mock_exam" && (
                <div className="flex items-center justify-between rounded-lg border border-border p-3">
                  <div>
                    <p className="text-xs font-semibold text-foreground">Allow Revisiting Previous Stations</p>
                    <p className="text-[11px] text-muted-foreground">Off by default in strict Steeplechase</p>
                  </div>
                  <Switch checked={allowRevisit} onCheckedChange={setAllowRevisit} />
                </div>
              )}

              <Button onClick={() => void handleStartCustom()} disabled={starting} className="w-full gap-2">
                {starting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />}
                Start Custom Steeplechase
              </Button>
            </div>
          </Card>

          {/* Curated Published Steeplechase Templates */}
          <div className="lg:col-span-7 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-bold text-foreground">
                Curated Sectionalised Steeplechase Circuits
              </h2>
              <div className="flex flex-wrap gap-1.5">
                {[
                  { key: "all", label: "All Sections" },
                  { key: "Gross Anatomy", label: "Gross Anatomy" },
                  { key: "Histology", label: "Histology" },
                  { key: "Embryology", label: "Embryology" },
                ].map((tab) => (
                  <button
                    key={tab.key}
                    type="button"
                    onClick={() => setTemplateDisciplineFilter(tab.key)}
                    className={`px-2.5 py-1 rounded-full text-[11px] font-medium border transition-colors ${
                      templateDisciplineFilter === tab.key
                        ? "bg-primary text-primary-foreground border-primary"
                        : "bg-card text-muted-foreground border-border/60 hover:text-foreground"
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3">
              {templates
                .filter(
                  (tpl) =>
                    templateDisciplineFilter === "all" ||
                    tpl.subject.toLowerCase() === templateDisciplineFilter.toLowerCase()
                )
                .map((tpl) => (
                <Card key={tpl.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:border-primary/40 transition-colors">
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge variant="outline" className="text-[10px]">{tpl.subject}</Badge>
                      {tpl.topic && <Badge variant="secondary" className="text-[10px]">{tpl.topic}</Badge>}
                      <Badge className="text-[10px] bg-emerald-500/15 text-emerald-400 border-emerald-500/30">
                        100% Image-Backed
                      </Badge>
                      <Badge className="text-[10px] capitalize bg-primary/15 text-primary border-primary/30">
                        {tpl.difficulty}
                      </Badge>
                    </div>
                    <h3 className="text-sm sm:text-base font-bold text-foreground">{tpl.title}</h3>
                    <p className="text-xs text-muted-foreground leading-relaxed">{tpl.description}</p>
                    <p className="text-[11px] text-muted-foreground font-mono">
                      {tpl.total_stations} image stations • {tpl.default_station_seconds}s/station • Pass {tpl.pass_mark_percent}%
                    </p>
                  </div>
                  <Button
                    onClick={() => void handleStartTemplate(tpl)}
                    disabled={starting}
                    size="sm"
                    className="shrink-0 gap-1.5"
                  >
                    <Play className="h-3.5 w-3.5" />
                    Begin Circuit
                  </Button>
                </Card>
              ))}
            </div>

            {imageAssets.length > 0 && (
              <div className="space-y-3 pt-4">
                <div className="flex items-center justify-between">
                  <h2 className="text-base font-bold text-foreground flex items-center gap-1.5">
                    <MapPin className="h-4 w-4 text-amber-400" />
                    Image Spotter Vault (Private &amp; Approved)
                  </h2>
                  <Button size="sm" variant="outline" className="h-7 text-xs gap-1" onClick={() => setUploadDialogOpen(true)}>
                    <ImagePlus className="w-3.5 h-3.5" /> New Image
                  </Button>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {imageAssets.slice(0, 6).map((img) => (
                    <Card key={img.id} className="p-3 flex items-center gap-3">
                      <img
                        src={img.thumbnail_signed_url || img.signed_url || img.external_source_url || ""}
                        alt={img.title}
                        className="h-14 w-20 rounded object-cover bg-black shrink-0"
                      />
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="text-xs font-semibold truncate">{img.title}</div>
                        <div className="flex flex-wrap items-center gap-1">
                          <Badge variant="outline" className="text-[10px] capitalize">
                            {img.modality.replace(/_/g, " ")}
                          </Badge>
                          <Badge variant="secondary" className="text-[10px]">
                            {img.annotations.length} pins
                          </Badge>
                        </div>
                      </div>
                      <Button size="sm" className="h-7 text-xs shrink-0" onClick={() => setAnnotateAsset(img)}>
                        Pin &amp; Launch
                      </Button>
                    </Card>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      </main>

      <Dialog open={uploadDialogOpen} onOpenChange={setUploadDialogOpen}>
        <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
          <ImageUploadWizard
            onAssetCreated={(asset) => {
              setImageAssets((prev) => [asset, ...prev]);
              setUploadDialogOpen(false);
              setAnnotateAsset(asset);
            }}
            onCancel={() => setUploadDialogOpen(false)}
          />
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(annotateAsset)} onOpenChange={(o) => !o && setAnnotateAsset(null)}>
        <DialogContent className="max-w-6xl max-h-[92vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Pin Specimen &amp; Configure Steeplechase Questions</DialogTitle>
          </DialogHeader>
          {annotateAsset && (
            <ImageAnnotationEditor
              asset={annotateAsset}
              primaryActionLabel="Launch Timed Image Steeplechase"
              onSave={async (annotated: AnnotatedStationBundle) => {
                try {
                  setStarting(true);
                  const b = await createPersonalImageSteeplechase({
                    imageAssetId: annotated.asset.id,
                    title: `Image Steeplechase: ${annotated.asset.title}`,
                    subject: annotated.asset.anatomical_region || "Anatomy",
                    topic: annotated.asset.anatomical_topic || "Practical Image Spotter",
                    pins: annotated.pins,
                    subQuestions: annotated.subQuestions,
                    subAnswers: annotated.subAnswers,
                    cropRect: annotated.cropRect,
                    durationSeconds: Math.max(45, Number(stationSeconds) || 60),
                  });
                  setAnnotateAsset(null);
                  setSearchParams({ attemptId: b.attempt.id });
                  hydrateBundle(b);
                  toast.success("Timed image Steeplechase launched!");
                } catch (err) {
                  toast.error(getClinicalErrorMessage(err, "Could not launch image Steeplechase"));
                } finally {
                  setStarting(false);
                }
              }}
              onCancel={() => setAnnotateAsset(null)}
            />
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
