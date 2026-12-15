import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { Header } from "@/components/dashboard/Header";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { toast } from "sonner";
import {
  PROCEDURAL_SKILLS_CATALOG,
  ProceduralSkillSpec,
} from "@/data/clinicalReferenceData";
import {
  fetchMySkillSubmissions,
  getClinicalErrorMessage,
  submitProceduralSkill,
} from "@/lib/clinicalLabService";
import { ClinicalSkillSubmission, UserProfileHeader } from "@/types/clinicalLab";
import { ClinicalDisclaimerBanner } from "@/components/clinical/ClinicalDisclaimerBanner";
import {
  AlertTriangle,
  ArrowLeft,
  Camera,
  CheckCircle2,
  ClipboardCheck,
  Loader2,
  ShieldAlert,
  Square,
  Upload,
  Video,
} from "lucide-react";

export default function ProceduralSkillsLab() {
  const navigate = useNavigate();
  const [profile, setProfile] = useState<UserProfileHeader | null>(null);
  const [loading, setLoading] = useState(true);
  const [selectedSkill, setSelectedSkill] = useState<ProceduralSkillSpec>(PROCEDURAL_SKILLS_CATALOG[0]);
  const [checkedSteps, setCheckedSteps] = useState<Record<number, boolean>>({});
  const [notes, setNotes] = useState("");
  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submissions, setSubmissions] = useState<ClinicalSkillSubmission[]>([]);

  // Inline webcam recorder
  const [recording, setRecording] = useState(false);
  const [cameraActive, setCameraActive] = useState(false);
  const videoPreviewRef = useRef<HTMLVideoElement>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);

  useEffect(() => {
    supabase.auth.getSession().then(async ({ data: { session } }) => {
      if (!session?.user) {
        navigate("/auth");
        return;
      }
      try {
        const [profRes, subs] = await Promise.all([
          supabase.from("profiles").select("*").eq("id", session.user.id).maybeSingle(),
          fetchMySkillSubmissions(),
        ]);
        setProfile(profRes.data);
        setSubmissions(subs);
      } finally {
        setLoading(false);
      }
    });

    return () => {
      streamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, [navigate]);

  const handleSelectSkill = (skill: ProceduralSkillSpec) => {
    setSelectedSkill(skill);
    setCheckedSteps({});
    setNotes("");
    setVideoFile(null);
  };

  const startCameraAndRecord = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
      streamRef.current = stream;
      setCameraActive(true);
      if (videoPreviewRef.current) {
        videoPreviewRef.current.srcObject = stream;
        void videoPreviewRef.current.play();
      }
      chunksRef.current = [];
      const mr = new MediaRecorder(stream);
      mr.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };
      mr.onstop = () => {
        const blob = new Blob(chunksRef.current, { type: "video/webm" });
        const file = new File([blob], `${selectedSkill.key}-demo.webm`, { type: "video/webm" });
        setVideoFile(file);
        stream.getTracks().forEach((t) => t.stop());
        setCameraActive(false);
        toast.success("Demonstration video recorded and ready for submission!");
      };
      mediaRecorderRef.current = mr;
      mr.start();
      setRecording(true);
    } catch {
      toast.error("Camera unavailable. You can upload a pre-recorded video file or submit checklist evaluation.");
    }
  };

  const stopRecording = () => {
    mediaRecorderRef.current?.stop();
    setRecording(false);
  };

  const handleSubmitSkill = async () => {
    const checklistSelfEval = selectedSkill.steps.map((s) => ({
      step: `${s.stepNumber}. ${s.title}`,
      completed: Boolean(checkedSteps[s.stepNumber]),
    }));

    const completedCount = checklistSelfEval.filter((c) => c.completed).length;
    if (completedCount === 0 && !videoFile && !notes.trim()) {
      toast.error("Please complete checklist steps, add reflection notes, or attach a demonstration video.");
      return;
    }

    try {
      setSubmitting(true);
      const created = await submitProceduralSkill({
        procedureKey: selectedSkill.key,
        procedureName: selectedSkill.title,
        checklistSelfEval,
        notes,
        videoFile,
      });
      setSubmissions((prev) => [created, ...prev]);
      toast.success("Procedure submission saved! Sent for educator review.");
      setVideoFile(null);
      setNotes("");
      setCheckedSteps({});
    } catch (err: unknown) {
      toast.error(getClinicalErrorMessage(err, "Failed to submit procedure"));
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

  return (
    <div className="min-h-screen bg-background flex flex-col overflow-x-hidden">
      <Header profile={profile} />
      <main className="flex-1 max-w-7xl w-full mx-auto px-3 sm:px-6 py-4 sm:py-8 space-y-5 sm:space-y-6">
        <div className="space-y-1">
          <Button variant="ghost" size="sm" onClick={() => navigate("/clinical-lab")} className="h-7 px-2 text-xs text-muted-foreground">
            <ArrowLeft className="h-3.5 w-3.5 mr-1" /> Back to Clinical Lab
          </Button>
          <h1 className="text-xl sm:text-3xl font-extrabold text-foreground flex items-center gap-2">
            <ClipboardCheck className="h-6 w-6 sm:h-7 sm:w-7 text-lime-400 shrink-0" />
            Procedural Skills Lab
          </h1>
          <p className="text-xs sm:text-sm text-muted-foreground">
            Master 12 essential clinical procedures with equipment guides, safety precautions, checklists, and supervised video submissions.
          </p>
        </div>

        <ClinicalDisclaimerBanner />

        {/* Mobile Procedure Dropdown so users reach instructions without scrolling past 12 cards */}
        <div className="lg:hidden space-y-1.5">
          <Label className="text-xs">Select Clinical Procedure ({PROCEDURAL_SKILLS_CATALOG.length})</Label>
          <select
            value={selectedSkill.key}
            onChange={(e) => {
              const found = PROCEDURAL_SKILLS_CATALOG.find((s) => s.key === e.target.value);
              if (found) handleSelectSkill(found);
            }}
            className="w-full h-10 rounded-md border border-input bg-background px-3 text-xs font-medium text-foreground"
          >
            {PROCEDURAL_SKILLS_CATALOG.map((skill) => (
              <option key={skill.key} value={skill.key}>
                {skill.title} ({skill.difficulty} • {skill.steps.length} steps)
              </option>
            ))}
          </select>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 sm:gap-6">
          {/* Left: 12 Procedures List (Desktop) */}
          <div className="hidden lg:block lg:col-span-4 space-y-2 max-h-[760px] overflow-y-auto pr-1">
            {PROCEDURAL_SKILLS_CATALOG.map((skill) => {
              const active = selectedSkill.key === skill.key;
              return (
                <button
                  key={skill.key}
                  type="button"
                  onClick={() => handleSelectSkill(skill)}
                  className={`w-full text-left rounded-xl border p-3.5 transition-all ${
                    active
                      ? "border-primary bg-primary/15"
                      : "border-border/70 bg-card/60 hover:border-primary/40"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <Badge variant="outline" className="text-[10px]">{skill.category}</Badge>
                    <Badge
                      className={`text-[10px] ${
                        skill.difficulty === "Emergency"
                          ? "bg-rose-500/20 text-rose-300 border-rose-500/40"
                          : "bg-secondary text-muted-foreground"
                      }`}
                    >
                      {skill.difficulty}
                    </Badge>
                  </div>
                  <p className="text-sm font-bold text-foreground">{skill.title}</p>
                  <p className="text-[11px] text-muted-foreground mt-0.5">{skill.durationMinutes} mins • {skill.steps.length} steps</p>
                </button>
              );
            })}
          </div>

          {/* Right: Selected Procedure Guide & Submission */}
          <div className="lg:col-span-8 space-y-5">
            <Card className="p-5 sm:p-6 space-y-5">
              <div className="flex flex-wrap items-start justify-between gap-2 border-b border-border/60 pb-4">
                <div>
                  <Badge variant="outline" className="mb-1.5">{selectedSkill.category}</Badge>
                  <h2 className="text-xl font-extrabold text-foreground">{selectedSkill.title}</h2>
                </div>
                <Badge className="bg-lime-500/15 text-lime-300 border-lime-500/30">
                  {selectedSkill.steps.length}-Step Checklist
                </Badge>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                <div className="rounded-xl border border-border/60 bg-card/50 p-3.5 space-y-1.5">
                  <p className="font-bold text-primary uppercase text-[10px]">Learning Objectives</p>
                  <ul className="list-disc pl-4 space-y-1 text-muted-foreground">
                    {selectedSkill.objectives.map((o, i) => <li key={i}>{o}</li>)}
                  </ul>
                </div>
                <div className="rounded-xl border border-border/60 bg-card/50 p-3.5 space-y-1.5">
                  <p className="font-bold text-sky-300 uppercase text-[10px]">Required Equipment</p>
                  <ul className="list-disc pl-4 space-y-1 text-muted-foreground">
                    {selectedSkill.equipment.map((e, i) => <li key={i}>{e}</li>)}
                  </ul>
                </div>
                <div className="rounded-xl border border-border/60 bg-card/50 p-3.5 space-y-1.5">
                  <p className="font-bold text-emerald-300 uppercase text-[10px]">Indications</p>
                  <ul className="list-disc pl-4 space-y-1 text-muted-foreground">
                    {selectedSkill.indications.map((x, i) => <li key={i}>{x}</li>)}
                  </ul>
                </div>
                <div className="rounded-xl border border-border/60 bg-card/50 p-3.5 space-y-1.5">
                  <p className="font-bold text-rose-300 uppercase text-[10px]">Contraindications</p>
                  <ul className="list-disc pl-4 space-y-1 text-muted-foreground">
                    {selectedSkill.contraindications.map((x, i) => <li key={i}>{x}</li>)}
                  </ul>
                </div>
              </div>

              {/* Step-by-step & Interactive Assessment Checklist */}
              <div className="space-y-2.5">
                <h3 className="text-sm font-bold text-foreground">Step-by-Step Procedure &amp; Practice Checklist</h3>
                <div className="space-y-2">
                  {selectedSkill.steps.map((step) => {
                    const checked = Boolean(checkedSteps[step.stepNumber]);
                    return (
                      <label
                        key={step.stepNumber}
                        className={`flex items-start gap-3 rounded-xl border p-3 cursor-pointer transition-all ${
                          checked ? "border-emerald-500/50 bg-emerald-500/10" : "border-border/60 bg-card/50"
                        }`}
                      >
                        <Checkbox
                          checked={checked}
                          onCheckedChange={(v) =>
                            setCheckedSteps((prev) => ({ ...prev, [step.stepNumber]: Boolean(v) }))
                          }
                          className="mt-0.5"
                        />
                        <div className="flex-1 text-xs space-y-0.5">
                          <div className="flex items-center gap-2">
                            <span className="font-bold text-foreground">
                              Step {step.stepNumber}: {step.title}
                            </span>
                            {step.criticalSafety && (
                              <Badge variant="destructive" className="text-[9px] px-1.5 py-0">Critical Safety</Badge>
                            )}
                          </div>
                          <p className="text-muted-foreground leading-relaxed">{step.detail}</p>
                        </div>
                      </label>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                <div className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-3.5 space-y-1.5">
                  <p className="font-bold text-amber-300 flex items-center gap-1.5">
                    <ShieldAlert className="h-3.5 w-3.5" /> Safety Precautions
                  </p>
                  <ul className="list-disc pl-4 space-y-1 text-muted-foreground">
                    {selectedSkill.safetyPrecautions.map((s, i) => <li key={i}>{s}</li>)}
                  </ul>
                </div>
                <div className="rounded-xl border border-rose-500/30 bg-rose-500/5 p-3.5 space-y-1.5">
                  <p className="font-bold text-rose-300 flex items-center gap-1.5">
                    <AlertTriangle className="h-3.5 w-3.5" /> Common Mistakes to Avoid
                  </p>
                  <ul className="list-disc pl-4 space-y-1 text-muted-foreground">
                    {selectedSkill.commonMistakes.map((m, i) => <li key={i}>{m}</li>)}
                  </ul>
                </div>
              </div>

              {/* Video Demonstration Submission */}
              <div className="rounded-xl border border-border/70 bg-secondary/20 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h4 className="text-sm font-bold text-foreground flex items-center gap-1.5">
                      <Video className="h-4 w-4 text-primary" />
                      Submit Practice Demonstration (For Human Examiner Review)
                    </h4>
                    <p className="text-[11px] text-muted-foreground">
                      AI can pre-check your written checklist &amp; reflection notes, while physical technique in video requires human clinical examiner review.
                    </p>
                  </div>
                </div>

                {cameraActive && (
                  <video ref={videoPreviewRef} muted playsInline className="w-full max-w-md rounded-lg border border-border" />
                )}

                <div className="flex flex-wrap items-center gap-2">
                  {!recording ? (
                    <Button type="button" variant="outline" size="sm" onClick={() => void startCameraAndRecord()} className="gap-1.5">
                      <Camera className="h-3.5 w-3.5" /> Record Demonstration Video
                    </Button>
                  ) : (
                    <Button type="button" variant="destructive" size="sm" onClick={stopRecording} className="gap-1.5">
                      <Square className="h-3.5 w-3.5" /> Stop Recording
                    </Button>
                  )}

                  <Label className="inline-flex items-center gap-1.5 rounded-md border border-input bg-background px-3 py-1.5 text-xs font-medium cursor-pointer hover:bg-accent">
                    <Upload className="h-3.5 w-3.5" />
                    <span>Upload Video File</span>
                    <Input
                      type="file"
                      accept="video/*"
                      className="hidden"
                      onChange={(e) => setVideoFile(e.target.files?.[0] || null)}
                    />
                  </Label>

                  {videoFile && (
                    <Badge className="bg-emerald-500/20 text-emerald-300 border-emerald-500/40">
                      Attached: {videoFile.name}
                    </Badge>
                  )}
                </div>

                <Textarea
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Optional reflection notes (e.g. challenges with aseptic field or landmarking)..."
                  className="text-xs"
                />

                <Button onClick={() => void handleSubmitSkill()} disabled={submitting} className="gap-1.5">
                  {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
                  Submit Procedure Assessment
                </Button>
              </div>
            </Card>

            {/* Student's Submission History */}
            {submissions.length > 0 && (
              <Card className="p-5 space-y-3">
                <h3 className="text-sm font-bold text-foreground">My Procedure Submissions</h3>
                <div className="space-y-2.5">
                  {submissions.map((sub) => (
                    <div key={sub.id} className="rounded-xl border border-border/60 bg-card/50 p-3 text-xs space-y-1.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-bold text-foreground">{sub.procedure_name}</span>
                        <Badge variant="outline" className="uppercase text-[10px]">{sub.status.replace("_", " ")}</Badge>
                      </div>
                      {typeof sub.ai_preliminary_observations?.summary === "string" && (
                        <p className="text-muted-foreground">
                          <strong className="text-primary">Preliminary Checklist Note:</strong> {sub.ai_preliminary_observations.summary}
                        </p>
                      )}
                      {sub.reviewer_feedback && (
                        <p className="text-emerald-300">
                          <strong>Examiner Review ({sub.reviewer_score ?? "-"}%):</strong> {sub.reviewer_feedback}
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              </Card>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
