import { useCallback, useEffect, useState } from "react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { toast } from "sonner";
import {
  checkIsClinicalAdmin,
  educatorCreateStationWithKey,
  educatorOverrideStationGrade,
  educatorPublishTemplate,
  educatorReviewSkillSubmission,
  educatorSaveTemplate,
  educatorSubmitTemplateForReview,
  fetchEducatorReviewQueue,
  fetchEducatorTemplates,
  generateAIDraftExam,
  getClinicalErrorMessage,
} from "@/lib/clinicalLabService";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  fetchAccessibleImageAssets,
  moderateClinicalImageAsset,
} from "@/lib/clinicalMediaService";
import { ImageUploadWizard } from "./ImageUploadWizard";
import { ImageAnnotationEditor, type AnnotatedStationBundle } from "./ImageAnnotationEditor";
import {
  ClinicalExamType,
  ClinicalImageAsset,
  ClinicalRubricEvaluation,
  ClinicalSkillSubmission,
  ClinicalTemplate,
  OsceMediaRevealTiming,
  PatientPersonality,
} from "@/types/clinicalLab";
import {
  CheckCircle2,
  ClipboardEdit,
  EyeOff,
  FileImage,
  Globe,
  ImagePlus,
  Loader2,
  MapPin,
  Plus,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  XCircle,
} from "lucide-react";

interface ClinicalEducatorStudioProps {
  onLogActivity?: (action: string, targetType: string, targetId?: string, details?: unknown) => Promise<void>;
}

export function ClinicalEducatorStudio({ onLogActivity }: ClinicalEducatorStudioProps) {
  const [templates, setTemplates] = useState<ClinicalTemplate[]>([]);
  const [flaggedResponses, setFlaggedResponses] = useState<ClinicalRubricEvaluation[]>([]);
  const [skillSubmissions, setSkillSubmissions] = useState<ClinicalSkillSubmission[]>([]);
  const [isClinicalAdmin, setIsClinicalAdmin] = useState(false);
  const [loading, setLoading] = useState(true);

  // New Template Form
  const [tplTitle, setTplTitle] = useState("");
  const [tplType, setTplType] = useState<ClinicalExamType>("steeplechase");
  const [tplSubject, setTplSubject] = useState("Gross Anatomy");
  const [tplTopic, setTplTopic] = useState("");
  const [tplDifficulty, setTplDifficulty] = useState("medium");
  const [tplSeconds, setTplSeconds] = useState("45");
  const [tplRevisit, setTplRevisit] = useState(false);
  const [tplDesc, setTplDesc] = useState("");
  const [savingTpl, setSavingTpl] = useState(false);

  // Station & OSCE Builder Form
  const [stTemplateId, setStTemplateId] = useState("");
  const [stTitle, setStTitle] = useState("");
  const [stType, setStType] = useState<Exclude<ClinicalExamType, "mock_exam">>("steeplechase");
  const [stFormat, setStFormat] = useState("mcq");
  const [stSubject, setStSubject] = useState("Gross Anatomy");
  const [stTopic, setStTopic] = useState("");
  const [stPrompt, setStPrompt] = useState("");
  const [stInstructions, setStInstructions] = useState("");
  const [stOptionsRaw, setStOptionsRaw] = useState("Option A\nOption B\nOption C\nOption D");
  const [stCorrectIndex, setStCorrectIndex] = useState("0");
  const [stCorrectText, setStCorrectText] = useState("");
  const [stExplanation, setStExplanation] = useState("");
  const [stModelAnswer, setStModelAnswer] = useState("");
  const [stMediaFile, setStMediaFile] = useState<File | null>(null);
  // OSCE patient fields
  const [patName, setPatName] = useState("Mr. Ibrahim Musa");
  const [patAge, setPatAge] = useState("48");
  const [patGender, setPatGender] = useState("Male");
  const [patComplaint, setPatComplaint] = useState("Abdominal pain for 2 days");
  const [patPersonality, setPatPersonality] = useState<PatientPersonality>("cooperative");
  const [patOpening, setPatOpening] = useState("Doctor, my stomach has been hurting badly since yesterday.");
  const [patHidden, setPatHidden] = useState("Takes NSAIDs daily for back pain; only mentions if asked about medications.");
  const [rubricRows, setRubricRows] = useState([
    { category: "Introduction & Consent", criterion_text: "Introduces self and confirms patient identity", max_marks: 10, is_critical_safety: false },
    { category: "History of Presenting Complaint", criterion_text: "Explores pain site, onset, character, severity, and red flags", max_marks: 40, is_critical_safety: true },
    { category: "Drug & Allergy History", criterion_text: "Checks NSAIDs/medications and drug allergies", max_marks: 25, is_critical_safety: true },
    { category: "Communication & Closure", criterion_text: "Empathy, clear language, and safe closure", max_marks: 25, is_critical_safety: false },
  ]);
  const [savingStation, setSavingStation] = useState(false);

  // Stage 3-5 Annotated Image & OSCE Investigation Reveal Attachments
  const [annotatedBundle, setAnnotatedBundle] = useState<AnnotatedStationBundle | null>(null);
  const [imagePickerOpen, setImagePickerOpen] = useState(false);
  const [editingImageAsset, setEditingImageAsset] = useState<ClinicalImageAsset | null>(null);
  const [osceAttachments, setOsceAttachments] = useState<
    Array<{
      imageAsset: ClinicalImageAsset;
      mediaCategory: string;
      revealTiming: OsceMediaRevealTiming;
      revealLabel: string;
      keywordsCsv: string;
      autoRevealSeconds: number;
    }>
  >([]);
  const [oscePickerOpen, setOscePickerOpen] = useState(false);
  const [pendingImages, setPendingImages] = useState<ClinicalImageAsset[]>([]);
  const [imageReviewNotes, setImageReviewNotes] = useState<Record<string, string>>({});

  // AI Draft Generator Form
  const [aiTitle, setAiTitle] = useState("");
  const [aiSubject, setAiSubject] = useState("Gross Anatomy");
  const [aiTopic, setAiTopic] = useState("Brachial Plexus");
  const [aiObjectives, setAiObjectives] = useState("Identify cords, terminal branches, and common nerve palsy presentations.");
  const [aiType, setAiType] = useState<ClinicalExamType>("steeplechase");
  const [aiNumStations, setAiNumStations] = useState("4");
  const [aiDifficulty, setAiDifficulty] = useState("medium");
  const [aiRef, setAiRef] = useState("");
  const [generatingAI, setGeneratingAI] = useState(false);

  // Override / Review state
  const [overrideScores, setOverrideScores] = useState<Record<string, string>>({});
  const [overrideNotes, setOverrideNotes] = useState<Record<string, string>>({});

  const loadAll = useCallback(async () => {
    try {
      setLoading(true);
      const [adminFlag, tpls, queue, modQueue] = await Promise.all([
        checkIsClinicalAdmin(),
        fetchEducatorTemplates(),
        fetchEducatorReviewQueue(),
        fetchAccessibleImageAssets({ pendingModerationOnly: true }).catch(() => [] as ClinicalImageAsset[]),
      ]);
      setIsClinicalAdmin(adminFlag);
      setTemplates(tpls);
      setStTemplateId((prev) => prev || (tpls[0]?.id ?? ""));
      setFlaggedResponses(adminFlag ? queue.flaggedResponses : []);
      setSkillSubmissions(adminFlag ? queue.skillSubmissions : []);
      setPendingImages(adminFlag ? modQueue : []);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleCreateTemplate = async () => {
    if (!tplTitle.trim()) {
      toast.error("Please enter an examination title");
      return;
    }
    try {
      setSavingTpl(true);
      const created = await educatorSaveTemplate({
        title: tplTitle.trim(),
        exam_type: tplType,
        subject: tplSubject,
        topic: tplTopic || null,
        difficulty: tplDifficulty,
        default_station_seconds: Number(tplSeconds) || 45,
        allow_revisit: tplRevisit,
        description: tplDesc,
        is_published: false,
        approval_status: "draft",
      });
      setTemplates((prev) => [created, ...prev]);
      setStTemplateId(created.id);
      setTplTitle("");
      setTplDesc("");
      toast.success("Draft examination template created!");
      await onLogActivity?.("create_clinical_template", "clinical_exam_templates", created.id, created.title);
    } catch (err: unknown) {
      toast.error(getClinicalErrorMessage(err, "Failed to save template"));
    } finally {
      setSavingTpl(false);
    }
  };

  const handleTogglePublish = async (tpl: ClinicalTemplate) => {
    try {
      await educatorPublishTemplate(tpl.id, !tpl.is_published);
      toast.success(tpl.is_published ? "Template unpublished (moved to draft)" : "Examination approved & published!");
      await onLogActivity?.(tpl.is_published ? "unpublish_clinical_exam" : "publish_clinical_exam", "clinical_exam_templates", tpl.id, tpl.title);
      await loadAll();
    } catch (err: unknown) {
      toast.error(getClinicalErrorMessage(err, "Publish action failed"));
    }
  };

  const handleCreateStation = async () => {
    if (!stTemplateId || !stTitle.trim() || !stPrompt.trim()) {
      toast.error("Select a template and fill in station title and prompt");
      return;
    }
    try {
      setSavingStation(true);
      const optionsArr = stOptionsRaw
        .split("\n")
        .map((s) => s.trim())
        .filter(Boolean);

      const correctAnswer =
        stFormat === "mcq" || stFormat === "clinical_interpretation"
          ? { selectedIndex: Number(stCorrectIndex) || 0 }
          : { text: stCorrectText.trim(), aliases: [stCorrectText.trim().toLowerCase()] };

      const totalAnnotatedMarks = annotatedBundle
        ? annotatedBundle.subQuestions.reduce((acc, q) => acc + (q.marks || 2), 0)
        : 0;
      await educatorCreateStationWithKey({
        templateId: stTemplateId,
        stationOrder: 1,
        stationType: stType,
        title: stTitle.trim(),
        subject: stSubject,
        topic: stTopic || undefined,
        difficulty: "medium",
        durationSeconds: stType === "osce" ? 420 : 60,
        candidateInstructions: stInstructions,
        questionPrompt: stPrompt.trim(),
        questionFormat: stType === "osce" ? "osce_encounter" : stFormat,
        options: stType === "osce" ? [] : optionsArr,
        maxMarks: stType === "osce" ? 100 : totalAnnotatedMarks || 10,
        correctAnswer,
        explanation: stExplanation,
        modelAnswer: stModelAnswer,
        mediaFile: stMediaFile,
        imageAssetId: annotatedBundle?.asset.id || null,
        pins: annotatedBundle?.pins || [],
        cropRect: annotatedBundle?.cropRect || null,
        subQuestions: annotatedBundle?.subQuestions || [],
        subAnswers: annotatedBundle?.subAnswers || [],
        osceMediaAttachments:
          stType === "osce"
            ? osceAttachments.map((att) => ({
                imageAssetId: att.imageAsset.id,
                publicUrl: att.imageAsset.external_source_url || null,
                storagePath: att.imageAsset.storage_path || null,
                mediaType: "image",
                mediaCategory: att.mediaCategory,
                title: att.imageAsset.title,
                revealTiming: att.revealTiming,
                revealLabel: att.revealLabel || att.imageAsset.title,
                revealTriggerKeywords: att.keywordsCsv
                  .split(",")
                  .map((s) => s.trim())
                  .filter(Boolean),
                autoRevealSeconds: att.autoRevealSeconds,
              }))
            : undefined,
        patientProfile:
          stType === "osce"
            ? {
                patient_name: patName,
                age: Number(patAge) || 45,
                gender: patGender,
                presenting_complaint: patComplaint,
                personality: patPersonality,
                opening_statement: patOpening,
                hidden_information: patHidden.split(";").map((x) => x.trim()).filter(Boolean),
              }
            : undefined,
        rubrics: stType === "osce" ? rubricRows : undefined,
      });

      toast.success("Station, protected answer key, and media saved!");
      setStTitle("");
      setStPrompt("");
      setStMediaFile(null);
      setAnnotatedBundle(null);
      setOsceAttachments([]);
      await onLogActivity?.("create_clinical_station", "clinical_exam_stations", stTemplateId, stTitle);
      await loadAll();
    } catch (err: unknown) {
      toast.error(getClinicalErrorMessage(err, "Failed to save station"));
    } finally {
      setSavingStation(false);
    }
  };

  const handleGenerateAIDraft = async () => {
    try {
      setGeneratingAI(true);
      const res = await generateAIDraftExam({
        title: aiTitle || undefined,
        subject: aiSubject,
        topic: aiTopic,
        learningObjectives: aiObjectives,
        examType: aiType,
        numStations: Number(aiNumStations) || 4,
        difficulty: aiDifficulty,
        referenceMaterial: aiRef,
      });
      toast.success(`Generated unpublished draft "${res.template.title}" with ${res.stationsCount} stations for educator review!`);
      await onLogActivity?.("ai_draft_clinical_exam", "clinical_exam_templates", res.template.id, res.template.title);
      await loadAll();
    } catch (err: unknown) {
      toast.error(getClinicalErrorMessage(err, "AI draft generation failed"));
    } finally {
      setGeneratingAI(false);
    }
  };

  if (loading) {
    return (
      <div className="py-12 flex items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl sm:text-2xl font-extrabold text-foreground flex items-center gap-2">
            <ShieldCheck className="h-6 w-6 text-primary" />
            Clinical &amp; Practical Lab Educator Studio
          </h2>
          <p className="text-xs text-muted-foreground">
            Create practical examinations, configure OSCE patients &amp; rubrics, generate AI drafts for review, and moderate grades.
          </p>
        </div>
      </div>

      <Tabs defaultValue="manage" className="space-y-5">
        <TabsList className="flex flex-wrap h-auto">
          <TabsTrigger value="manage">Examinations ({templates.length})</TabsTrigger>
          <TabsTrigger value="builder">Station &amp; OSCE Builder</TabsTrigger>
          <TabsTrigger value="ai-gen">AI Exam Draft Generator</TabsTrigger>
          {isClinicalAdmin && (
            <>
              <TabsTrigger value="reviews">Grading Overrides &amp; Video Reviews</TabsTrigger>
              <TabsTrigger value="media-mod">Image Moderation ({pendingImages.length})</TabsTrigger>
            </>
          )}
        </TabsList>

        {!isClinicalAdmin && (
          <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-200 flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 shrink-0 text-amber-400" />
            <span>
              <strong>Contributor Mode (Tutor / Pro / Approved Contributor):</strong> You can draft examinations, OSCE stations, and specimen annotations, then submit them for verification. Only an Admin or Moderator on the Admin Panel can verify and publish submissions live.
            </span>
          </div>
        )}

        {/* TAB 1: Manage & Publish Templates */}
        <TabsContent value="manage" className="space-y-5">
          <Card className="p-5 space-y-4">
            <h3 className="text-sm font-bold text-foreground">Create New Examination Template</h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="space-y-1">
                <Label className="text-xs">Title</Label>
                <Input value={tplTitle} onChange={(e) => setTplTitle(e.target.value)} placeholder="e.g. Thorax & Mediastinum Steeplechase" />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Exam Type</Label>
                <Select value={tplType} onValueChange={(v) => setTplType(v as ClinicalExamType)}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="steeplechase">Steeplechase</SelectItem>
                    <SelectItem value="osce">OSCE</SelectItem>
                    <SelectItem value="clinical_case">Clinical Case</SelectItem>
                    <SelectItem value="viva_voce">Viva Voce</SelectItem>
                    <SelectItem value="anatomy_3d">3D Anatomy</SelectItem>
                    <SelectItem value="interpretation">Clinical Interpretation</SelectItem>
                    <SelectItem value="mock_exam">Combined Mock Exam</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Subject</Label>
                <Input value={tplSubject} onChange={(e) => setTplSubject(e.target.value)} />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Topic</Label>
                <Input value={tplTopic} onChange={(e) => setTplTopic(e.target.value)} placeholder="Optional topic" />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Difficulty</Label>
                <Select value={tplDifficulty} onValueChange={setTplDifficulty}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="easy">Easy</SelectItem>
                    <SelectItem value="medium">Medium</SelectItem>
                    <SelectItem value="hard">Hard</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Station Duration (sec)</Label>
                <Input type="number" value={tplSeconds} onChange={(e) => setTplSeconds(e.target.value)} />
              </div>
            </div>
            <Textarea rows={2} value={tplDesc} onChange={(e) => setTplDesc(e.target.value)} placeholder="Brief description and learning focus..." className="text-xs" />
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Switch checked={tplRevisit} onCheckedChange={setTplRevisit} />
                <Label className="text-xs">Allow students to revisit previous stations</Label>
              </div>
              <Button onClick={() => void handleCreateTemplate()} disabled={savingTpl} size="sm" className="gap-1.5">
                {savingTpl ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
                Save Draft Examination
              </Button>
            </div>
          </Card>

          <div className="space-y-2.5">
            {templates.map((tpl) => (
              <Card key={tpl.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Badge variant="outline" className="text-[10px] uppercase">{tpl.exam_type}</Badge>
                    <Badge className={tpl.is_published ? "bg-emerald-500/20 text-emerald-300" : "bg-amber-500/20 text-amber-300"}>
                      {tpl.is_published ? "Published" : tpl.approval_status.replace("_", " ")}
                    </Badge>
                    {tpl.is_ai_generated && <Badge variant="secondary" className="text-[10px]">AI Draft</Badge>}
                  </div>
                  <p className="text-sm font-bold text-foreground">{tpl.title}</p>
                  <p className="text-xs text-muted-foreground">{tpl.subject} {tpl.topic ? `• ${tpl.topic}` : ""}</p>
                </div>
                {isClinicalAdmin ? (
                  <Button
                    size="sm"
                    variant={tpl.is_published ? "outline" : "default"}
                    onClick={() => void handleTogglePublish(tpl)}
                    className="gap-1.5 shrink-0"
                  >
                    {tpl.is_published ? <EyeOff className="h-3.5 w-3.5" /> : <Globe className="h-3.5 w-3.5" />}
                    {tpl.is_published ? "Unpublish" : "Verify & Publish Live"}
                  </Button>
                ) : (
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={tpl.is_published || tpl.approval_status === "pending_review"}
                    onClick={async () => {
                      try {
                        await educatorSubmitTemplateForReview(tpl.id);
                        toast.success("Submitted for Admin / Moderator verification!");
                        await loadAll();
                      } catch (err) {
                        toast.error(getClinicalErrorMessage(err, "Could not submit for review"));
                      }
                    }}
                    className="gap-1.5 shrink-0"
                  >
                    <Upload className="h-3.5 w-3.5" />
                    {tpl.is_published
                      ? "Published Live"
                      : tpl.approval_status === "pending_review"
                        ? "Awaiting Admin Review"
                        : "Submit for Admin Approval"}
                  </Button>
                )}
              </Card>
            ))}
          </div>
        </TabsContent>

        {/* TAB 2: Station & OSCE Builder */}
        <TabsContent value="builder">
          <Card className="p-5 space-y-4">
            <h3 className="text-base font-bold text-foreground flex items-center gap-2">
              <ClipboardEdit className="h-4 w-4 text-primary" />
              Add Station, Media, Answer Key &amp; OSCE Patient/Rubric
            </h3>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="space-y-1">
                <Label className="text-xs">Target Examination Template</Label>
                <Select value={stTemplateId} onValueChange={setStTemplateId}>
                  <SelectTrigger><SelectValue placeholder="Choose template..." /></SelectTrigger>
                  <SelectContent>
                    {templates.map((t) => <SelectItem key={t.id} value={t.id}>{t.title}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Station Type</Label>
                <Select value={stType} onValueChange={(v) => setStType(v as Exclude<ClinicalExamType, "mock_exam">)}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="steeplechase">Steeplechase</SelectItem>
                    <SelectItem value="osce">OSCE Station</SelectItem>
                    <SelectItem value="interpretation">Clinical Interpretation</SelectItem>
                    <SelectItem value="viva_voce">Viva Voce</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Question Format</Label>
                <Select value={stFormat} onValueChange={setStFormat} disabled={stType === "osce"}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="mcq">Multiple Choice (MCQ)</SelectItem>
                    <SelectItem value="short_answer">Short Answer Identification</SelectItem>
                    <SelectItem value="single_answer">Single Answer</SelectItem>
                    <SelectItem value="clinical_interpretation">Clinical Interpretation</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="space-y-1">
                <Label className="text-xs">Station Title</Label>
                <Input value={stTitle} onChange={(e) => setStTitle(e.target.value)} placeholder="e.g. Radial Nerve in Spiral Groove" />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Subject</Label>
                <Input value={stSubject} onChange={(e) => setStSubject(e.target.value)} />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Topic</Label>
                <Input value={stTopic} onChange={(e) => setStTopic(e.target.value)} />
              </div>
            </div>

            <div className="space-y-1">
              <Label className="text-xs">Candidate Instructions</Label>
              <Input value={stInstructions} onChange={(e) => setStInstructions(e.target.value)} placeholder="Instructions shown to candidate..." />
            </div>

            <div className="space-y-1">
              <Label className="text-xs">Question Prompt</Label>
              <Textarea rows={2} value={stPrompt} onChange={(e) => setStPrompt(e.target.value)} placeholder="Identify structure or clinical action..." />
            </div>

            {stType !== "osce" ? (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 rounded-xl border border-border/60 p-3.5">
                {stFormat === "mcq" || stFormat === "clinical_interpretation" ? (
                  <>
                    <div className="space-y-1">
                      <Label className="text-xs">Options (One per line)</Label>
                      <Textarea rows={4} value={stOptionsRaw} onChange={(e) => setStOptionsRaw(e.target.value)} />
                    </div>
                    <div className="space-y-1">
                      <Label className="text-xs">Correct Option Index (0 = A, 1 = B...)</Label>
                      <Input type="number" min={0} max={5} value={stCorrectIndex} onChange={(e) => setStCorrectIndex(e.target.value)} />
                    </div>
                  </>
                ) : (
                  <div className="space-y-1 md:col-span-2">
                    <Label className="text-xs">Protected Correct Text Answer</Label>
                    <Input value={stCorrectText} onChange={(e) => setStCorrectText(e.target.value)} placeholder="Exact identification term..." />
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-4 rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-4">
                <h4 className="text-xs font-bold uppercase text-emerald-300">OSCE Simulated Patient &amp; Rubric Configuration</h4>
                <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                  <Input value={patName} onChange={(e) => setPatName(e.target.value)} placeholder="Patient Name" />
                  <Input type="number" value={patAge} onChange={(e) => setPatAge(e.target.value)} placeholder="Age" />
                  <Input value={patGender} onChange={(e) => setPatGender(e.target.value)} placeholder="Gender" />
                  <Select value={patPersonality} onValueChange={(v) => setPatPersonality(v as PatientPersonality)}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="cooperative">Cooperative</SelectItem>
                      <SelectItem value="anxious">Anxious</SelectItem>
                      <SelectItem value="confused">Confused</SelectItem>
                      <SelectItem value="reluctant">Reluctant</SelectItem>
                      <SelectItem value="talkative">Talkative</SelectItem>
                      <SelectItem value="communication_difficulty">Communication Difficulty</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <Input value={patComplaint} onChange={(e) => setPatComplaint(e.target.value)} placeholder="Presenting Complaint" />
                <Textarea rows={2} value={patOpening} onChange={(e) => setPatOpening(e.target.value)} placeholder="Opening statement..." />
                <Textarea rows={2} value={patHidden} onChange={(e) => setPatHidden(e.target.value)} placeholder="Hidden info (semicolon-separated)..." />
                <div className="space-y-2">
                  <Label className="text-xs">Rubric Criteria ({rubricRows.reduce((a, b) => a + b.max_marks, 0)} marks)</Label>
                  {rubricRows.map((r, idx) => (
                    <div key={idx} className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                      <Input
                        className="sm:col-span-3 text-xs"
                        value={r.category}
                        onChange={(e) => setRubricRows((prev) => prev.map((x, i) => i === idx ? { ...x, category: e.target.value } : x))}
                      />
                      <Input
                        className="sm:col-span-7 text-xs"
                        value={r.criterion_text}
                        onChange={(e) => setRubricRows((prev) => prev.map((x, i) => i === idx ? { ...x, criterion_text: e.target.value } : x))}
                      />
                      <Input
                        type="number"
                        className="sm:col-span-2 text-xs"
                        value={r.max_marks}
                        onChange={(e) => setRubricRows((prev) => prev.map((x, i) => i === idx ? { ...x, max_marks: Number(e.target.value) || 0 } : x))}
                      />
                    </div>
                  ))}
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-7 text-xs gap-1"
                    onClick={() =>
                      setRubricRows((prev) => [
                        ...prev,
                        {
                          category: "Image Interpretation",
                          criterion_text: "Accurately interprets revealed investigation image, differential, and next clinical step",
                          max_marks: 15,
                          is_critical_safety: true,
                        },
                      ])
                    }
                  >
                    <Plus className="w-3 h-3" /> Add Image Interpretation Rubric
                  </Button>
                </div>

                {/* OSCE Attached Clinical Investigation Images (Workflows A/B/C) */}
                <div className="space-y-2.5 pt-2 border-t border-emerald-500/20">
                  <div className="flex items-center justify-between">
                    <Label className="text-xs font-bold text-sky-400 flex items-center gap-1.5">
                      <FileImage className="w-3.5 h-3.5" />
                      OSCE Diagnostic Images &amp; Reveal Workflows (A / B / C)
                    </Label>
                    <Button type="button" size="sm" variant="secondary" className="h-7 text-xs gap-1" onClick={() => setOscePickerOpen(true)}>
                      <ImagePlus className="w-3.5 h-3.5" /> Attach Clinical Image
                    </Button>
                  </div>
                  {osceAttachments.map((att, aIdx) => (
                    <div key={`${att.imageAsset.id}-${aIdx}`} className="rounded-lg border bg-background/60 p-3 space-y-2 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold truncate">{att.imageAsset.title}</span>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          className="h-6 w-6 p-0 text-destructive"
                          onClick={() => setOsceAttachments((prev) => prev.filter((_, i) => i !== aIdx))}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </Button>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                        <Select
                          value={att.mediaCategory}
                          onValueChange={(v) =>
                            setOsceAttachments((prev) => prev.map((x, i) => (i === aIdx ? { ...x, mediaCategory: v } : x)))
                          }
                        >
                          <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
                          <SelectContent>
                            <SelectItem value="ecg">ECG</SelectItem>
                            <SelectItem value="chest_xray">Chest X-Ray</SelectItem>
                            <SelectItem value="ct_scan">CT Scan</SelectItem>
                            <SelectItem value="mri_scan">MRI Scan</SelectItem>
                            <SelectItem value="ultrasound">Ultrasound</SelectItem>
                            <SelectItem value="histology_slide">Histology Slide</SelectItem>
                            <SelectItem value="pathological_specimen">Pathology Specimen</SelectItem>
                            <SelectItem value="dermatology">Dermatology</SelectItem>
                            <SelectItem value="ophthalmology">Ophthalmology</SelectItem>
                            <SelectItem value="gross_anatomy">Gross Anatomy</SelectItem>
                            <SelectItem value="lab_result">Lab Result</SelectItem>
                          </SelectContent>
                        </Select>

                        <Select
                          value={att.revealTiming}
                          onValueChange={(v) =>
                            setOsceAttachments((prev) =>
                              prev.map((x, i) => (i === aIdx ? { ...x, revealTiming: v as OsceMediaRevealTiming } : x))
                            )
                          }
                        >
                          <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
                          <SelectContent>
                            <SelectItem value="immediate">Workflow A: Immediate</SelectItem>
                            <SelectItem value="on_request">Workflow B: On Student Request</SelectItem>
                            <SelectItem value="examiner_controlled">Workflow C: Examiner Auto-Release</SelectItem>
                          </SelectContent>
                        </Select>

                        <Input
                          className="h-8 text-xs"
                          value={att.revealLabel}
                          onChange={(e) =>
                            setOsceAttachments((prev) => prev.map((x, i) => (i === aIdx ? { ...x, revealLabel: e.target.value } : x)))
                          }
                          placeholder="Request button label (e.g. 12-Lead ECG)"
                        />
                      </div>
                      {att.revealTiming === "on_request" && (
                        <Input
                          className="h-8 text-xs"
                          value={att.keywordsCsv}
                          onChange={(e) =>
                            setOsceAttachments((prev) => prev.map((x, i) => (i === aIdx ? { ...x, keywordsCsv: e.target.value } : x)))
                          }
                          placeholder="Chat trigger keywords (comma-separated, e.g. ecg, electrocardiogram, heart trace)"
                        />
                      )}
                      {att.revealTiming === "examiner_controlled" && (
                        <Input
                          type="number"
                          className="h-8 text-xs w-48"
                          value={att.autoRevealSeconds}
                          onChange={(e) =>
                            setOsceAttachments((prev) =>
                              prev.map((x, i) => (i === aIdx ? { ...x, autoRevealSeconds: Number(e.target.value) || 60 } : x))
                            )
                          }
                          placeholder="Reveal after seconds (e.g. 90)"
                        />
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label className="text-xs">Explanation / Marking Notes (Protected)</Label>
                <Textarea rows={2} value={stExplanation} onChange={(e) => setStExplanation(e.target.value)} />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Model Answer (Protected)</Label>
                <Textarea rows={2} value={stModelAnswer} onChange={(e) => setStModelAnswer(e.target.value)} />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <Label className="inline-flex items-center gap-2 rounded-lg border border-input px-3 py-2 text-xs cursor-pointer hover:bg-accent">
                  <Upload className="h-3.5 w-3.5" />
                  <span>{stMediaFile ? stMediaFile.name : "Quick Upload Media File"}</span>
                  <Input type="file" accept="image/*,video/*" className="hidden" onChange={(e) => setStMediaFile(e.target.files?.[0] || null)} />
                </Label>

                {stType !== "osce" && (
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    className="gap-1.5 text-xs"
                    onClick={() => setImagePickerOpen(true)}
                  >
                    <MapPin className="h-3.5 w-3.5" />
                    {annotatedBundle
                      ? `Pinned Image Ready (${annotatedBundle.pins.length} pins, ${annotatedBundle.subQuestions.length} Qs)`
                      : "Annotate Multi-Pin Image + AI Suggest"}
                  </Button>
                )}
              </div>

              <Button onClick={() => void handleCreateStation()} disabled={savingStation} className="gap-1.5">
                {savingStation ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
                Save Station to Template
              </Button>
            </div>
          </Card>
        </TabsContent>

        {/* TAB 3: AI Draft Generator */}
        <TabsContent value="ai-gen">
          <Card className="p-5 space-y-4 border-primary/30">
            <div className="space-y-1">
              <h3 className="text-base font-bold text-foreground flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-primary" />
                AI-Assisted Practical Examination Generator
              </h3>
              <p className="text-xs text-muted-foreground">
                Generated stations, answer keys, and rubrics are always saved as <strong>unpublished drafts</strong> until reviewed and approved by an educator.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <Input value={aiTitle} onChange={(e) => setAiTitle(e.target.value)} placeholder="Draft title (optional)" />
              <Input value={aiSubject} onChange={(e) => setAiSubject(e.target.value)} placeholder="Subject (e.g. Gross Anatomy)" />
              <Input value={aiTopic} onChange={(e) => setAiTopic(e.target.value)} placeholder="Topic (e.g. Brachial Plexus)" />
              <Select value={aiType} onValueChange={(v) => setAiType(v as ClinicalExamType)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="steeplechase">Steeplechase</SelectItem>
                  <SelectItem value="interpretation">Clinical Interpretation</SelectItem>
                  <SelectItem value="viva_voce">Viva Voce</SelectItem>
                </SelectContent>
              </Select>
              <Select value={aiDifficulty} onValueChange={setAiDifficulty}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="easy">Easy</SelectItem>
                  <SelectItem value="medium">Medium</SelectItem>
                  <SelectItem value="hard">Hard</SelectItem>
                </SelectContent>
              </Select>
              <Input type="number" min={1} max={15} value={aiNumStations} onChange={(e) => setAiNumStations(e.target.value)} placeholder="Stations count" />
            </div>

            <Textarea rows={2} value={aiObjectives} onChange={(e) => setAiObjectives(e.target.value)} placeholder="Learning objectives..." className="text-xs" />
            <Textarea rows={3} value={aiRef} onChange={(e) => setAiRef(e.target.value)} placeholder="Optional medical reference notes or lecture text..." className="text-xs" />

            <Button onClick={() => void handleGenerateAIDraft()} disabled={generatingAI} className="gap-1.5">
              {generatingAI ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
              Generate Unpublished Draft Exam
            </Button>
          </Card>
        </TabsContent>

        {/* TAB 4: Grading Overrides & Video Reviews */}
        <TabsContent value="reviews" className="space-y-5">
          <Card className="p-5 space-y-3">
            <h3 className="text-sm font-bold text-foreground">AI-Graded &amp; Flagged OSCE / Viva Encounters</h3>
            {flaggedResponses.length === 0 ? (
              <p className="text-xs text-muted-foreground">No AI-graded responses pending review.</p>
            ) : (
              <div className="space-y-3">
                {flaggedResponses.map((r) => (
                  <div key={r.id} className="rounded-xl border border-border/60 p-3.5 space-y-2 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-bold text-foreground">
                        {r.clinical_exam_stations?.title || "Station"} ({r.clinical_exam_stations?.subject})
                      </span>
                      <Badge variant={r.grading_status === "flagged_for_review" ? "destructive" : "outline"}>
                        {r.grading_status} • {r.score_awarded}/{r.max_marks}
                      </Badge>
                    </div>
                    <div className="flex flex-wrap gap-2 items-center">
                      <Input
                        type="number"
                        className="w-28 h-8 text-xs"
                        placeholder="Override score"
                        value={overrideScores[r.id] ?? ""}
                        onChange={(e) => setOverrideScores((p) => ({ ...p, [r.id]: e.target.value }))}
                      />
                      <Input
                        className="flex-1 h-8 text-xs"
                        placeholder="Examiner override rationale..."
                        value={overrideNotes[r.id] ?? ""}
                        onChange={(e) => setOverrideNotes((p) => ({ ...p, [r.id]: e.target.value }))}
                      />
                      <Button
                        size="sm"
                        className="h-8 text-xs"
                        onClick={async () => {
                          const score = Number(overrideScores[r.id]);
                          if (!Number.isFinite(score)) {
                            toast.error("Enter a valid numeric score");
                            return;
                          }
                          await educatorOverrideStationGrade(r.id, score, overrideNotes[r.id] || "Educator review override");
                          toast.success("Score overridden and logged!");
                          await loadAll();
                        }}
                      >
                        Apply Override
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>

          <Card className="p-5 space-y-3">
            <h3 className="text-sm font-bold text-foreground">Procedural Skills Video &amp; Checklist Submissions</h3>
            {skillSubmissions.length === 0 ? (
              <p className="text-xs text-muted-foreground">No procedural submissions yet.</p>
            ) : (
              <div className="space-y-3">
                {skillSubmissions.map((sub) => (
                  <div key={sub.id} className="rounded-xl border border-border/60 p-3.5 space-y-2 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-bold text-foreground">{sub.procedure_name}</span>
                      <Badge variant="outline">{sub.status}</Badge>
                    </div>
                    {sub.video_url && (
                      <video src={sub.video_url} controls className="w-full max-w-sm rounded-lg border border-border" />
                    )}
                    {sub.notes && <p className="text-muted-foreground">Notes: {sub.notes}</p>}
                    <div className="flex flex-wrap gap-2 items-center">
                      <Input
                        type="number"
                        className="w-24 h-8 text-xs"
                        placeholder="Score %"
                        value={overrideScores[sub.id] ?? ""}
                        onChange={(e) => setOverrideScores((p) => ({ ...p, [sub.id]: e.target.value }))}
                      />
                      <Input
                        className="flex-1 h-8 text-xs"
                        placeholder="Human examiner feedback..."
                        value={overrideNotes[sub.id] ?? ""}
                        onChange={(e) => setOverrideNotes((p) => ({ ...p, [sub.id]: e.target.value }))}
                      />
                      <Button
                        size="sm"
                        className="h-8 text-xs gap-1"
                        onClick={async () => {
                          await educatorReviewSkillSubmission({
                            submissionId: sub.id,
                            status: Number(overrideScores[sub.id] || 70) >= 50 ? "passed" : "needs_practice",
                            score: Number(overrideScores[sub.id] || 70),
                            feedback: overrideNotes[sub.id] || "Satisfactory technique observed.",
                          });
                          toast.success("Procedural review saved!");
                          await loadAll();
                        }}
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" /> Approve &amp; Score
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </TabsContent>

        {/* TAB 5: Copyright & Privacy Image Moderation */}
        <TabsContent value="media-mod" className="space-y-4">
          <Card className="p-5 space-y-4">
            <div>
              <h3 className="text-sm font-bold text-foreground">Submitted Community &amp; Institutional Image Queue</h3>
              <p className="text-xs text-muted-foreground">
                Verify copyright attribution, licence terms, and patient non-identifiability before publishing submitted images.
              </p>
            </div>
            {pendingImages.length === 0 ? (
              <p className="text-xs text-muted-foreground">No pending community image submissions.</p>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {pendingImages.map((img) => (
                  <Card key={img.id} className="p-4 space-y-3 border-border/70">
                    <div className="flex gap-3">
                      <img
                        src={img.thumbnail_signed_url || img.signed_url || img.external_source_url || ""}
                        alt={img.title}
                        className="h-24 w-28 rounded object-cover bg-black shrink-0"
                      />
                      <div className="min-w-0 space-y-1 text-xs">
                        <p className="font-bold truncate">{img.title}</p>
                        <div className="flex flex-wrap gap-1">
                          <Badge variant="outline" className="text-[10px] capitalize">{img.modality.replace(/_/g, " ")}</Badge>
                          <Badge variant="secondary" className="text-[10px]">{img.license_type}</Badge>
                        </div>
                        <p className="text-muted-foreground">Owner: {img.copyright_owner || "Unspecified"}</p>
                        <p className="text-muted-foreground">
                          Privacy confirmed: {img.privacy_confirmed ? "Yes" : "No"} · Metadata stripped: {img.metadata_stripped ? "Yes" : "No"}
                        </p>
                      </div>
                    </div>
                    <Input
                      className="h-8 text-xs"
                      value={imageReviewNotes[img.id] ?? ""}
                      onChange={(e) => setImageReviewNotes((p) => ({ ...p, [img.id]: e.target.value }))}
                      placeholder="Moderation note or attribution check..."
                    />
                    <div className="flex flex-wrap gap-2">
                      <Button
                        size="sm"
                        className="h-7 text-xs gap-1"
                        onClick={async () => {
                          await moderateClinicalImageAsset(img.id, "approved", "community_approved", imageReviewNotes[img.id]);
                          toast.success("Approved for community examinations!");
                          await loadAll();
                        }}
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" /> Approve Community
                      </Button>
                      <Button
                        size="sm"
                        variant="secondary"
                        className="h-7 text-xs"
                        onClick={async () => {
                          await moderateClinicalImageAsset(img.id, "approved", "institutional", imageReviewNotes[img.id]);
                          toast.success("Approved for institutional access!");
                          await loadAll();
                        }}
                      >
                        Approve Institutional
                      </Button>
                      <Button
                        size="sm"
                        variant="destructive"
                        className="h-7 text-xs gap-1"
                        onClick={async () => {
                          await moderateClinicalImageAsset(img.id, "rejected", "private", imageReviewNotes[img.id] || "Licence/attribution verification required");
                          toast.info("Returned to uploader as private.");
                          await loadAll();
                        }}
                      >
                        <XCircle className="w-3.5 h-3.5" /> Reject
                      </Button>
                    </div>
                  </Card>
                ))}
              </div>
            )}
          </Card>
        </TabsContent>
      </Tabs>

      {/* Educator Image Upload Dialog for Steeplechase/Spotters */}
      <Dialog open={imagePickerOpen} onOpenChange={setImagePickerOpen}>
        <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
          <ImageUploadWizard
            onAssetCreated={(asset) => {
              setImagePickerOpen(false);
              setEditingImageAsset(asset);
            }}
            onCancel={() => setImagePickerOpen(false)}
          />
        </DialogContent>
      </Dialog>

      {/* Educator Multi-Pin Annotation & AI Suggest Dialog */}
      <Dialog open={Boolean(editingImageAsset)} onOpenChange={(o) => !o && setEditingImageAsset(null)}>
        <DialogContent className="max-w-6xl max-h-[92vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Annotate Specimen Image &amp; Configure Multi-Question Keys</DialogTitle>
          </DialogHeader>
          {editingImageAsset && (
            <ImageAnnotationEditor
              asset={editingImageAsset}
              primaryActionLabel="Attach Annotated Image to Station"
              onSave={(bundle) => {
                setAnnotatedBundle(bundle);
                setEditingImageAsset(null);
                toast.success(`Attached ${bundle.pins.length} pins and ${bundle.subQuestions.length} verified questions.`);
              }}
              onCancel={() => setEditingImageAsset(null)}
            />
          )}
        </DialogContent>
      </Dialog>

      {/* OSCE Investigation Image Attachment Dialog */}
      <Dialog open={oscePickerOpen} onOpenChange={setOscePickerOpen}>
        <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
          <ImageUploadWizard
            defaultModality="ecg"
            onAssetCreated={(asset) => {
              setOsceAttachments((prev) => [
                ...prev,
                {
                  imageAsset: asset,
                  mediaCategory: asset.modality === "ecg" ? "ecg" : asset.modality === "radiology_cxr" ? "chest_xray" : "clinical_photo",
                  revealTiming: "on_request",
                  revealLabel: asset.title,
                  keywordsCsv: asset.modality.includes("ecg") ? "ecg, electrocardiogram, heart trace" : "x-ray, scan, imaging",
                  autoRevealSeconds: 90,
                },
              ]);
              setOscePickerOpen(false);
            }}
            onCancel={() => setOscePickerOpen(false)}
          />
        </DialogContent>
      </Dialog>
    </div>
  );
}
