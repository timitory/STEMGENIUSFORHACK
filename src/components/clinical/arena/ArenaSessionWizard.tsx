import { useEffect, useState } from "react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  CheckCircle2,
  Clock,
  ImagePlus,
  Loader2,
  MapPin,
  Music,
  Play,
  Plus,
  Sparkles,
  Trash2,
  Upload,
  Volume2,
} from "lucide-react";
import { toast } from "sonner";
import {
  createArenaCustomStation,
  createOrUpdateArenaRoom,
  DEFAULT_ARENA_AUDIO,
  DEFAULT_ARENA_SCORING,
  fetchPublishedStationsCatalog,
  generateArenaAiQuestions,
  uploadArenaAudioFile,
} from "@/lib/clinicalArenaService";
import { fetchAccessibleImageAssets } from "@/lib/clinicalMediaService";
import { clinicalArenaAudio } from "@/lib/clinicalArenaAudio";
import { ImageUploadWizard } from "@/components/clinical/ImageUploadWizard";
import type {
  ArenaAudioSettings,
  ArenaChartVisibilityMode,
  ArenaClickTarget,
  ArenaLeaderboardMode,
  ArenaMode,
  ArenaPrivacyMode,
  ArenaProgressionMode,
  ArenaQuestionOrderMode,
  ArenaRevealAnswersMode,
  ArenaRoom,
  ArenaScoringConfig,
  ArenaSfxEvent,
  ArenaStation,
  ArenaVivaParticipationMode,
} from "@/types/clinicalArena";
import type { ClinicalImageAsset } from "@/types/clinicalLab";

interface ArenaSessionWizardProps {
  initialRoom?: ArenaRoom | null;
  onLaunched: (room: ArenaRoom) => void;
  onCancel?: () => void;
}

interface DraftStationEntry {
  id: string;
  title: string;
  subject: string;
  question_prompt: string;
  question_format: string;
  duration_seconds: number;
  has_click_target?: boolean;
}

const TIMING_PRESETS = [30, 45, 60, 90, 120, 180];

export function ArenaSessionWizard({
  initialRoom,
  onLaunched,
  onCancel,
}: ArenaSessionWizardProps) {
  const [arenaMode, setArenaMode] = useState<ArenaMode>(initialRoom?.arena_mode || "steeplechase");
  const [title, setTitle] = useState(initialRoom?.title || "Anatomy & Clinical Practical Arena");
  const [description, setDescription] = useState(initialRoom?.description || "");
  const [subject, setSubject] = useState(initialRoom?.subject || "Gross Anatomy");
  const [academicLevel, setAcademicLevel] = useState(initialRoom?.academic_level || "200L - 500L Medical");
  const [category, setCategory] = useState(initialRoom?.category || "Medical Practical Competition");
  const [instructions, setInstructions] = useState(
    initialRoom?.instructions ||
      "Read each clinical prompt carefully, inspect specimens/images closely, and submit before the authoritative server countdown expires."
  );

  const [maxParticipants, setMaxParticipants] = useState<number>(initialRoom?.max_participants || 100);
  const [isPublic, setIsPublic] = useState<boolean>(initialRoom?.is_public ?? true);
  const [countdownSeconds, setCountdownSeconds] = useState<number>(initialRoom?.countdown_seconds || 5);
  const [transitionSeconds, setTransitionSeconds] = useState<number>(initialRoom?.transition_seconds || 5);
  const [defaultDurationSeconds, setDefaultDurationSeconds] = useState<number>(
    initialRoom?.station_duration_seconds || 45
  );

  // Rules
  const [questionOrderMode, setQuestionOrderMode] = useState<ArenaQuestionOrderMode>(
    initialRoom?.question_order_mode || "synchronized"
  );
  const [randomizeOptions, setRandomizeOptions] = useState(initialRoom?.randomize_options ?? false);
  const [allowLateJoin, setAllowLateJoin] = useState(initialRoom?.allow_late_join ?? false);
  const [allowLateBetweenStations, setAllowLateBetweenStations] = useState(
    initialRoom?.allow_late_between_stations ?? true
  );
  const [allowReconnect, setAllowReconnect] = useState(initialRoom?.allow_reconnect ?? true);
  const [allowPausing, setAllowPausing] = useState(initialRoom?.allow_pausing ?? true);
  const [allowReviewPrevious, setAllowReviewPrevious] = useState(initialRoom?.allow_review_previous ?? false);
  const [progressionMode, setProgressionMode] = useState<ArenaProgressionMode>(
    initialRoom?.progression_mode || "auto_timer"
  );
  const [chartVisibilityMode, setChartVisibilityMode] = useState<ArenaChartVisibilityMode>(
    initialRoom?.chart_visibility_mode || "live_after_submit"
  );
  const [revealAnswersMode, setRevealAnswersMode] = useState<ArenaRevealAnswersMode>(
    initialRoom?.reveal_answers_mode || "after_question"
  );
  const [leaderboardMode, setLeaderboardMode] = useState<ArenaLeaderboardMode>(
    initialRoom?.leaderboard_mode || "after_question"
  );
  const [privacyMode, setPrivacyMode] = useState<ArenaPrivacyMode>(
    initialRoom?.privacy_mode || "display_name"
  );
  const [vivaMode, setVivaMode] = useState<ArenaVivaParticipationMode>(
    initialRoom?.viva_participation_mode || "volunteer"
  );
  const [allowOpenDiscussion, setAllowOpenDiscussion] = useState(
    initialRoom?.allow_open_discussion ?? false
  );

  const [scoringConfig, setScoringConfig] = useState<ArenaScoringConfig>(
    initialRoom?.scoring_config || DEFAULT_ARENA_SCORING
  );
  const [audioSettings, setAudioSettings] = useState<ArenaAudioSettings>(
    initialRoom?.audio_settings || DEFAULT_ARENA_AUDIO
  );

  // Selected Stations & Per-Question Durations
  const [catalog, setCatalog] = useState<ArenaStation[]>([]);
  const [selectedStations, setSelectedStations] = useState<DraftStationEntry[]>([]);
  const [perQuestionDurations, setPerQuestionDurations] = useState<Record<string, number>>(
    initialRoom?.per_question_durations || {}
  );

  // Image Library + Custom Question Builder
  const [imageAssets, setImageAssets] = useState<ClinicalImageAsset[]>([]);
  const [uploadModalOpen, setUploadModalOpen] = useState(false);
  const [selectedImageAssetId, setSelectedImageAssetId] = useState<string>("");
  const [clickTarget, setClickTarget] = useState<ArenaClickTarget | null>(null);
  const [qTitle, setQTitle] = useState("");
  const [qPrompt, setQPrompt] = useState("");
  const [qFormat, setQFormat] = useState<"mcq" | "short_answer" | "image_id">("mcq");
  const [qOpt0, setQOpt0] = useState("");
  const [qOpt1, setQOpt1] = useState("");
  const [qOpt2, setQOpt2] = useState("");
  const [qOpt3, setQOpt3] = useState("");
  const [qCorrectIdx, setQCorrectIdx] = useState(0);
  const [qAnswerText, setQAnswerText] = useState("");
  const [qExplanation, setQExplanation] = useState("");
  const [qDuration, setQDuration] = useState(45);
  const [creatingQ, setCreatingQ] = useState(false);
  const [generatingAi, setGeneratingAi] = useState(false);
  const [aiTopic, setAiTopic] = useState("Upper Limb & Brachial Plexus");
  const [aiCount, setAiCount] = useState(3);
  const [launching, setLaunching] = useState(false);

  useEffect(() => {
    void Promise.all([
      fetchPublishedStationsCatalog().then((list) => {
        setCatalog(list);
        if (initialRoom?.station_ids?.length) {
          const matched = initialRoom.station_ids
            .map((sid) => list.find((s) => s.id === sid))
            .filter(Boolean) as ArenaStation[];
          setSelectedStations(
            matched.map((s) => ({
              id: s.id,
              title: s.title,
              subject: s.subject,
              question_prompt: s.question_prompt,
              question_format: s.question_format,
              duration_seconds:
                initialRoom.per_question_durations?.[s.id] ?? s.duration_seconds ?? 45,
            }))
          );
        }
      }),
      fetchAccessibleImageAssets().then(setImageAssets).catch(() => {}),
    ]);
  }, [initialRoom]);

  const addCatalogStation = (st: ArenaStation) => {
    if (selectedStations.some((s) => s.id === st.id)) {
      toast.info("Station is already in your examination sequence");
      return;
    }
    const dur = st.duration_seconds || defaultDurationSeconds;
    setSelectedStations((prev) => [
      ...prev,
      {
        id: st.id,
        title: st.title,
        subject: st.subject,
        question_prompt: st.question_prompt,
        question_format: st.question_format,
        duration_seconds: dur,
      },
    ]);
    setPerQuestionDurations((prev) => ({ ...prev, [st.id]: dur }));
  };

  const selectedImage = imageAssets.find((a) => a.id === selectedImageAssetId) || null;

  const handleAddCustomStation = async () => {
    if (!qPrompt.trim()) {
      toast.error("Question prompt is required");
      return;
    }
    setCreatingQ(true);
    try {
      const options =
        qFormat === "mcq" || qFormat === "image_id"
          ? [qOpt0, qOpt1, qOpt2, qOpt3].map((s) => s.trim()).filter(Boolean)
          : [];
      const created = await createArenaCustomStation({
        stationOrder: selectedStations.length + 1,
        stationType: arenaMode,
        title: qTitle.trim() || `${subject} Station ${selectedStations.length + 1}`,
        subject,
        topic: aiTopic || subject,
        difficulty: "medium",
        durationSeconds: qDuration,
        questionPrompt: qPrompt.trim(),
        questionFormat: arenaMode === "osce" ? "osce_encounter" : arenaMode === "viva_voce" ? "viva_oral" : qFormat,
        options,
        correctAnswer:
          qFormat === "short_answer" || clickTarget
            ? { text: qAnswerText.trim() || clickTarget?.label || "Structure" }
            : { selectedIndex: qCorrectIdx, text: options[qCorrectIdx] || qAnswerText.trim() },
        explanation: qExplanation.trim(),
        modelAnswer: qAnswerText.trim(),
        imageAssetId: selectedImage?.id || null,
        imageUrl: selectedImage?.signed_url || selectedImage?.external_source_url || null,
        storagePath: selectedImage?.storage_path || null,
        clickTarget,
      });

      setSelectedStations((prev) => [
        ...prev,
        {
          id: created.id,
          title: created.title,
          subject: created.subject,
          question_prompt: qPrompt.trim(),
          question_format: qFormat,
          duration_seconds: qDuration,
          has_click_target: Boolean(clickTarget),
        },
      ]);
      setPerQuestionDurations((prev) => ({ ...prev, [created.id]: qDuration }));
      setQTitle("");
      setQPrompt("");
      setQOpt0("");
      setQOpt1("");
      setQOpt2("");
      setQOpt3("");
      setQAnswerText("");
      setQExplanation("");
      setClickTarget(null);
      toast.success("Station added to examination!");
    } catch (err: any) {
      toast.error(err.message || "Could not save station");
    } finally {
      setCreatingQ(false);
    }
  };

  const handleGenerateAi = async () => {
    setGeneratingAi(true);
    try {
      const qs = await generateArenaAiQuestions({
        subject,
        topic: aiTopic,
        examMode: arenaMode,
        count: aiCount,
      });
      for (const item of qs) {
        const created = await createArenaCustomStation({
          stationOrder: selectedStations.length + 1,
          stationType: arenaMode,
          title: item.title,
          subject,
          topic: aiTopic,
          difficulty: item.difficulty,
          durationSeconds: item.duration_seconds || defaultDurationSeconds,
          questionPrompt: item.question_prompt,
          questionFormat:
            arenaMode === "osce"
              ? "osce_encounter"
              : arenaMode === "viva_voce"
              ? "viva_oral"
              : item.question_format,
          options: item.options || [],
          correctAnswer:
            item.question_format === "mcq"
              ? { selectedIndex: item.selectedIndex ?? 0, text: item.options?.[item.selectedIndex ?? 0] }
              : { text: item.answer_text },
          explanation: item.explanation,
          modelAnswer: item.answer_text,
          learningObjectives: item.learning_objectives,
          isAiGenerated: true,
        });
        setSelectedStations((prev) => [
          ...prev,
          {
            id: created.id,
            title: created.title,
            subject: created.subject,
            question_prompt: item.question_prompt,
            question_format: item.question_format,
            duration_seconds: item.duration_seconds || defaultDurationSeconds,
          },
        ]);
        setPerQuestionDurations((prev) => ({
          ...prev,
          [created.id]: item.duration_seconds || defaultDurationSeconds,
        }));
      }
      toast.success(`Added ${qs.length} AI-drafted question(s)!`);
    } catch (err: any) {
      toast.error(err.message || "AI generation failed");
    } finally {
      setGeneratingAi(false);
    }
  };

  const handleLaunchOrDraft = async (saveAsDraft: boolean) => {
    if (!title.trim() || !subject.trim()) {
      toast.error("Examination title and subject are required.");
      return;
    }
    if (!saveAsDraft && selectedStations.length === 0) {
      toast.error("Add at least one question or station before publishing the room.");
      return;
    }
    setLaunching(true);
    try {
      const room = await createOrUpdateArenaRoom({
        id: initialRoom?.id,
        title,
        description,
        subject,
        academicLevel,
        category,
        instructions,
        arenaMode,
        stationIds: selectedStations.map((s) => s.id),
        perQuestionDurations,
        defaultDurationSeconds,
        countdownSeconds,
        transitionSeconds,
        maxParticipants,
        isPublic,
        questionOrderMode,
        randomizeOptions,
        allowLateJoin,
        allowLateBetweenStations,
        allowReconnect,
        allowPausing,
        allowReviewPrevious,
        progressionMode,
        chartVisibilityMode,
        revealAnswersMode,
        leaderboardMode,
        privacyMode,
        vivaParticipationMode: vivaMode,
        allowOpenDiscussion,
        scoringConfig,
        audioSettings,
        saveAsDraft,
      });
      toast.success(
        saveAsDraft
          ? "Examination saved as draft!"
          : `Clinical Arena created! Room Code: ${room.room_code}`
      );
      onLaunched(room);
    } catch (err: any) {
      toast.error(err.message || "Could not create Arena room");
    } finally {
      setLaunching(false);
    }
  };

  return (
    <Card className="p-5 sm:p-6 glass-card border-primary/30 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg sm:text-xl font-black text-foreground flex items-center gap-2">
            <Sparkles className="w-5 h-5 text-accent" />
            Host Control Centre — Create Multiplayer Clinical Examination
          </h2>
          <p className="text-xs text-muted-foreground">
            Configure Steeplechase, OSCE, or Viva Voce modes with custom per-question timers, clinical images, randomization &amp; audio.
          </p>
        </div>
        {onCancel && (
          <Button size="sm" variant="ghost" onClick={onCancel}>
            Cancel
          </Button>
        )}
      </div>

      {/* Mode Selection Pills */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        {(
          [
            {
              id: "steeplechase",
              title: "Steeplechase Arena",
              desc: "Timed specimen, cadaver, histology, ECG & radiology practical circuit",
            },
            {
              id: "osce",
              title: "OSCE Arena",
              desc: "Structured clinical scenarios, checklists & live examiner rubric grading",
            },
            {
              id: "viva_voce",
              title: "Viva Voce Arena",
              desc: "Live oral questioning, speaker mic controls & AI-assisted rubric review",
            },
          ] as const
        ).map((m) => (
          <button
            key={m.id}
            type="button"
            onClick={() => setArenaMode(m.id)}
            className={`p-3.5 rounded-xl border text-left transition-all ${
              arenaMode === m.id
                ? "bg-primary/15 border-primary ring-1 ring-primary/40"
                : "bg-secondary/30 border-border/50 hover:border-primary/40"
            }`}
          >
            <p className="font-bold text-sm text-foreground">{m.title}</p>
            <p className="text-[11px] text-muted-foreground mt-0.5">{m.desc}</p>
          </button>
        ))}
      </div>

      <Tabs defaultValue="stations" className="space-y-4">
        <TabsList className="bg-secondary/60 flex flex-wrap h-auto p-1">
          <TabsTrigger value="general" className="text-xs">1. General Settings</TabsTrigger>
          <TabsTrigger value="stations" className="text-xs">
            2. Questions &amp; Timing ({selectedStations.length})
          </TabsTrigger>
          <TabsTrigger value="rules" className="text-xs">3. Sync, Randomization &amp; Charts</TabsTrigger>
          <TabsTrigger value="audio" className="text-xs">4. Atmosphere &amp; Audio</TabsTrigger>
        </TabsList>

        {/* TAB 1: GENERAL SETTINGS */}
        <TabsContent value="general" className="space-y-3 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <Label className="text-xs mb-1 block">Examination Title *</Label>
              <Input value={title} onChange={(e) => setTitle(e.target.value)} className="text-xs" />
            </div>
            <div>
              <Label className="text-xs mb-1 block">Subject / Discipline *</Label>
              <Input value={subject} onChange={(e) => setSubject(e.target.value)} className="text-xs" />
            </div>
            <div>
              <Label className="text-xs mb-1 block">Academic Level</Label>
              <Input value={academicLevel} onChange={(e) => setAcademicLevel(e.target.value)} className="text-xs" />
            </div>
            <div>
              <Label className="text-xs mb-1 block">Max Participants</Label>
              <Input
                type="number"
                min={2}
                max={500}
                value={maxParticipants}
                onChange={(e) => setMaxParticipants(Number(e.target.value) || 100)}
                className="text-xs"
              />
            </div>
          </div>

          <div>
            <Label className="text-xs mb-1 block">Description</Label>
            <Textarea value={description} onChange={(e) => setDescription(e.target.value)} className="text-xs min-h-[60px]" />
          </div>

          <div>
            <Label className="text-xs mb-1 block">Candidate Instructions</Label>
            <Textarea value={instructions} onChange={(e) => setInstructions(e.target.value)} className="text-xs min-h-[60px]" />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
            <label className="flex items-center justify-between p-2.5 rounded-lg border border-border/50">
              <span>Public Room Listing</span>
              <Switch checked={isPublic} onCheckedChange={setIsPublic} />
            </label>
            <label className="flex items-center justify-between p-2.5 rounded-lg border border-border/50">
              <span>Allow Late Join</span>
              <Switch checked={allowLateJoin} onCheckedChange={setAllowLateJoin} />
            </label>
            <label className="flex items-center justify-between p-2.5 rounded-lg border border-border/50">
              <span>Allow Host Pause</span>
              <Switch checked={allowPausing} onCheckedChange={setAllowPausing} />
            </label>
          </div>
        </TabsContent>

        {/* TAB 2: STATIONS, IMAGES, CLICK TARGETS & FLEXIBLE TIMING */}
        <TabsContent value="stations" className="space-y-4 text-xs">
          {/* Selected sequence with per-question duration editor */}
          {selectedStations.length > 0 && (
            <div className="p-3.5 rounded-xl bg-secondary/35 border border-primary/30 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="font-bold text-foreground">
                  Selected Examination Stations ({selectedStations.length})
                </span>
                <span className="text-[11px] text-muted-foreground">
                  Customize individual duration per question below
                </span>
              </div>
              <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
                {selectedStations.map((st, idx) => (
                  <div
                    key={st.id}
                    className="p-2.5 rounded-lg bg-card border border-border/60 flex flex-wrap items-center justify-between gap-2"
                  >
                    <div className="min-w-0 flex-1">
                      <span className="font-bold text-primary mr-1.5">#{idx + 1}</span>
                      <span className="font-semibold text-foreground">{st.title}</span>
                      <p className="text-[11px] text-muted-foreground truncate">{st.question_prompt}</p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <Clock className="w-3.5 h-3.5 text-muted-foreground" />
                      <Input
                        type="number"
                        min={10}
                        max={900}
                        value={perQuestionDurations[st.id] ?? st.duration_seconds}
                        onChange={(e) => {
                          const v = Math.max(10, Number(e.target.value) || 45);
                          setPerQuestionDurations((prev) => ({ ...prev, [st.id]: v }));
                        }}
                        className="w-16 h-7 text-xs font-mono"
                      />
                      <span className="text-[10px] text-muted-foreground">sec</span>
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        onClick={() => setSelectedStations((prev) => prev.filter((x) => x.id !== st.id))}
                        className="h-7 w-7 text-muted-foreground hover:text-destructive"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Pick existing published Clinical Lab stations OR generate AI stations */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="p-3.5 rounded-xl bg-secondary/25 border border-border/50 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="font-bold text-foreground">Select from Clinical Lab Bank</span>
                <Badge variant="outline" className="text-[10px]">{catalog.length} available</Badge>
              </div>
              <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
                {catalog.slice(0, 30).map((st) => (
                  <div
                    key={st.id}
                    className="p-2 rounded-lg bg-background/70 border border-border/40 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <p className="font-semibold truncate">{st.title}</p>
                      <p className="text-[10px] text-muted-foreground truncate">
                        {st.subject} • {st.station_type} • {st.duration_seconds}s
                      </p>
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => addCatalogStation(st)}
                      className="h-7 px-2 text-[11px] shrink-0"
                    >
                      <Plus className="w-3 h-3 mr-1" /> Add
                    </Button>
                  </div>
                ))}
              </div>
            </div>

            {/* AI Question Draft Generator */}
            <div className="p-3.5 rounded-xl bg-secondary/25 border border-border/50 space-y-3">
              <div className="flex items-center gap-1.5 font-bold text-foreground">
                <Sparkles className="w-4 h-4 text-accent" />
                AI Question &amp; Station Generator
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <Label className="text-[11px] mb-1 block">Topic / Focus</Label>
                  <Input value={aiTopic} onChange={(e) => setAiTopic(e.target.value)} className="h-8 text-xs" />
                </div>
                <div>
                  <Label className="text-[11px] mb-1 block">Count</Label>
                  <Input
                    type="number"
                    min={1}
                    max={8}
                    value={aiCount}
                    onChange={(e) => setAiCount(Number(e.target.value) || 3)}
                    className="h-8 text-xs"
                  />
                </div>
              </div>
              <Button
                type="button"
                size="sm"
                disabled={generatingAi}
                onClick={() => void handleGenerateAi()}
                className="w-full h-8 text-xs gap-1.5"
              >
                {generatingAi ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                Generate {aiCount} Draft Questions with AI
              </Button>
              <p className="text-[10px] text-muted-foreground">
                AI questions are editable drafts; review each prompt &amp; explanation before starting.
              </p>
            </div>
          </div>

          {/* Custom Question + Image Upload & Click-to-Identify Studio */}
          <div className="p-4 rounded-xl bg-secondary/25 border border-border/60 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-bold text-sm text-foreground">Add Custom / Image-Annotated Station</span>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => setUploadModalOpen(true)}
                className="h-7 text-xs gap-1"
              >
                <ImagePlus className="w-3.5 h-3.5 text-primary" /> Upload / Import Clinical Image
              </Button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <Input value={qTitle} onChange={(e) => setQTitle(e.target.value)} placeholder="Station title (optional)" className="h-8 text-xs" />
              <select
                value={qFormat}
                onChange={(e) => setQFormat(e.target.value as any)}
                className="h-8 rounded-md border bg-background px-2 text-xs"
              >
                <option value="mcq">Multiple Choice (MCQ)</option>
                <option value="image_id">Image Identification</option>
                <option value="short_answer">Short Answer / Text</option>
              </select>
              <div className="flex items-center gap-1.5">
                <span className="text-[11px] text-muted-foreground">Timer:</span>
                <select
                  value={qDuration}
                  onChange={(e) => setQDuration(Number(e.target.value))}
                  className="h-8 flex-1 rounded-md border bg-background px-2 text-xs"
                >
                  {TIMING_PRESETS.map((sec) => (
                    <option key={sec} value={sec}>
                      {sec}s ({sec >= 60 ? `${sec / 60}m` : `${sec}s`})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <Textarea
              value={qPrompt}
              onChange={(e) => setQPrompt(e.target.value)}
              placeholder="Enter question prompt (e.g. Identify the structure pinned A or click the brachial artery)..."
              className="min-h-[60px] text-xs"
            />

            {/* Optional Linked Image + Click-to-Identify Target Picker */}
            {imageAssets.length > 0 && (
              <div className="space-y-2">
                <select
                  value={selectedImageAssetId}
                  onChange={(e) => {
                    setSelectedImageAssetId(e.target.value);
                    setClickTarget(null);
                  }}
                  className="w-full h-8 rounded-md border bg-background px-2 text-xs"
                >
                  <option value="">(Optional) Attach Image from Clinical Library / Uploads</option>
                  {imageAssets.map((img) => (
                    <option key={img.id} value={img.id}>
                      {img.title} ({img.modality})
                    </option>
                  ))}
                </select>

                {selectedImage && (selectedImage.signed_url || selectedImage.external_source_url) && (
                  <div className="space-y-1.5">
                    <p className="text-[11px] text-muted-foreground">
                      Optional: Click directly on the image below to define a <strong>Click-to-Identify Target Region</strong>:
                    </p>
                    <div
                      onClick={(e) => {
                        const rect = e.currentTarget.getBoundingClientRect();
                        const x = Number((((e.clientX - rect.left) / rect.width) * 100).toFixed(1));
                        const y = Number((((e.clientY - rect.top) / rect.height) * 100).toFixed(1));
                        setClickTarget({ x, y, radius: 10, label: qAnswerText || "Target" });
                      }}
                      className="relative inline-block max-w-sm border border-primary/40 rounded-lg overflow-hidden cursor-crosshair"
                    >
                      <img
                        src={selectedImage.signed_url || selectedImage.external_source_url || ""}
                        alt={selectedImage.title}
                        className="max-h-48 w-auto object-contain"
                      />
                      {clickTarget && (
                        <div
                          style={{ left: `${clickTarget.x}%`, top: `${clickTarget.y}%` }}
                          className="absolute -translate-x-1/2 -translate-y-1/2 w-8 h-8 rounded-full border-2 border-emerald-400 bg-emerald-500/30 flex items-center justify-center"
                        >
                          <MapPin className="w-4 h-4 text-white" />
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}

            {(qFormat === "mcq" || qFormat === "image_id") && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {[
                  [qOpt0, setQOpt0, 0],
                  [qOpt1, setQOpt1, 1],
                  [qOpt2, setQOpt2, 2],
                  [qOpt3, setQOpt3, 3],
                ].map(([val, setter, idx]) => (
                  <div key={Number(idx)} className="flex items-center gap-1.5">
                    <input
                      type="radio"
                      name="arena_correct_opt"
                      checked={qCorrectIdx === idx}
                      onChange={() => setQCorrectIdx(Number(idx))}
                    />
                    <Input
                      value={String(val)}
                      onChange={(e) => (setter as (v: string) => void)(e.target.value)}
                      placeholder={`Option ${String.fromCharCode(65 + Number(idx))}`}
                      className="h-8 text-xs"
                    />
                  </div>
                ))}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <Input
                value={qAnswerText}
                onChange={(e) => setQAnswerText(e.target.value)}
                placeholder="Expected answer text / structure name"
                className="h-8 text-xs"
              />
              <Input
                value={qExplanation}
                onChange={(e) => setQExplanation(e.target.value)}
                placeholder="Post-reveal clinical explanation"
                className="h-8 text-xs"
              />
            </div>

            <Button type="button" size="sm" disabled={creatingQ} onClick={() => void handleAddCustomStation()} className="gap-1.5">
              {creatingQ ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
              Add Question to Examination
            </Button>
          </div>
        </TabsContent>

        {/* TAB 3: SYNC, RANDOMIZATION, CHARTS & LEADERBOARD */}
        <TabsContent value="rules" className="space-y-4 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <Label className="text-xs mb-1 block">Question Delivery Mode</Label>
              <select
                value={questionOrderMode}
                onChange={(e) => setQuestionOrderMode(e.target.value as ArenaQuestionOrderMode)}
                className="w-full h-9 rounded-md border bg-background px-2 text-xs"
              >
                <option value="synchronized">Mode A: Synchronized (Everyone Same Question)</option>
                <option value="individual_randomized">Mode B: Individual Randomized Order</option>
                <option value="pool_randomized">Mode C: Randomized Pool Assignment</option>
                <option value="station_randomized">Mode D: Randomized Station Order</option>
              </select>
            </div>

            <div>
              <Label className="text-xs mb-1 block">Progression Control</Label>
              <select
                value={progressionMode}
                onChange={(e) => setProgressionMode(e.target.value as ArenaProgressionMode)}
                className="w-full h-9 rounded-md border bg-background px-2 text-xs"
              >
                <option value="auto_timer">Automatic When Timer Expires</option>
                <option value="all_submitted">When All Participants Submit</option>
                <option value="host_manual">Host Manual Progression</option>
              </select>
            </div>

            <div>
              <Label className="text-xs mb-1 block">Countdown Duration</Label>
              <select
                value={countdownSeconds}
                onChange={(e) => setCountdownSeconds(Number(e.target.value))}
                className="w-full h-9 rounded-md border bg-background px-2 text-xs"
              >
                <option value={3}>3 seconds</option>
                <option value={5}>5 seconds</option>
                <option value={10}>10 seconds</option>
                <option value={15}>15 seconds</option>
              </select>
            </div>

            <div>
              <Label className="text-xs mb-1 block">Answer Distribution Chart</Label>
              <select
                value={chartVisibilityMode}
                onChange={(e) => setChartVisibilityMode(e.target.value as ArenaChartVisibilityMode)}
                className="w-full h-9 rounded-md border bg-background px-2 text-xs"
              >
                <option value="live_after_submit">Live After Own Submission</option>
                <option value="delayed">Delayed Until Reveal / Timer End</option>
                <option value="host_controlled">Host-Controlled Reveal</option>
                <option value="hidden">Hidden</option>
              </select>
            </div>

            <div>
              <Label className="text-xs mb-1 block">Leaderboard Visibility</Label>
              <select
                value={leaderboardMode}
                onChange={(e) => setLeaderboardMode(e.target.value as ArenaLeaderboardMode)}
                className="w-full h-9 rounded-md border bg-background px-2 text-xs"
              >
                <option value="after_question">Live After Every Question</option>
                <option value="after_station">After Each Station</option>
                <option value="final_only">Final Podium Only</option>
                <option value="none">No Leaderboard</option>
              </select>
            </div>

            <div>
              <Label className="text-xs mb-1 block">Candidate Privacy</Label>
              <select
                value={privacyMode}
                onChange={(e) => setPrivacyMode(e.target.value as ArenaPrivacyMode)}
                className="w-full h-9 rounded-md border bg-background px-2 text-xs"
              >
                <option value="display_name">Display Names</option>
                <option value="full_name">Full Names</option>
                <option value="anonymous">Anonymous Aliases (Public)</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-3 rounded-xl bg-secondary/25 border border-border/50">
            <div>
              <Label className="text-[11px] mb-1 block">Points per Correct Answer</Label>
              <Input
                type="number"
                value={scoringConfig.correct_points}
                onChange={(e) =>
                  setScoringConfig((s) => ({ ...s, correct_points: Number(e.target.value) || 100 }))
                }
                className="h-8 text-xs"
              />
            </div>
            <div>
              <Label className="text-[11px] mb-1 block">Max Speed Bonus (Bounded)</Label>
              <Input
                type="number"
                value={scoringConfig.speed_bonus_max}
                onChange={(e) =>
                  setScoringConfig((s) => ({ ...s, speed_bonus_max: Number(e.target.value) || 0 }))
                }
                className="h-8 text-xs"
              />
            </div>
            <div>
              <Label className="text-[11px] mb-1 block">Wrong Answer Penalty</Label>
              <Input
                type="number"
                value={scoringConfig.wrong_penalty}
                onChange={(e) =>
                  setScoringConfig((s) => ({ ...s, wrong_penalty: Number(e.target.value) || 0 }))
                }
                className="h-8 text-xs"
              />
            </div>
          </div>

          {arenaMode === "viva_voce" && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3 rounded-xl bg-amber-500/10 border border-amber-500/30">
              <div>
                <Label className="text-xs mb-1 block">Viva Participation Mode</Label>
                <select
                  value={vivaMode}
                  onChange={(e) => setVivaMode(e.target.value as ArenaVivaParticipationMode)}
                  className="w-full h-9 rounded-md border bg-background px-2 text-xs"
                >
                  <option value="volunteer">Participants Volunteer / Raise Hand</option>
                  <option value="host_picks">Host Selects Candidate</option>
                  <option value="random">Random Selection</option>
                  <option value="predefined_order">Predefined Order</option>
                  <option value="private_individual">Individual Private Responses</option>
                </select>
              </div>
              <label className="flex items-center justify-between p-2.5 rounded-lg border border-border/50 mt-4">
                <span>Allow Open Discussion</span>
                <Switch checked={allowOpenDiscussion} onCheckedChange={setAllowOpenDiscussion} />
              </label>
            </div>
          )}
        </TabsContent>

        {/* TAB 4: SESSION ATMOSPHERE & AUDIO */}
        <TabsContent value="audio" className="space-y-4 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="flex items-center justify-between p-3 rounded-xl border border-border/50">
              <div>
                <p className="font-bold text-foreground flex items-center gap-1.5">
                  <Volume2 className="w-4 h-4 text-primary" /> Sound Effects (Countdown, Transitions, Bells)
                </p>
                <p className="text-[11px] text-muted-foreground">Built-in Web Audio SFX + optional custom audio uploads</p>
              </div>
              <Switch
                checked={audioSettings.sfx_enabled}
                onCheckedChange={(v) => setAudioSettings((a) => ({ ...a, sfx_enabled: v }))}
              />
            </label>

            <label className="flex items-center justify-between p-3 rounded-xl border border-border/50">
              <div>
                <p className="font-bold text-foreground flex items-center gap-1.5">
                  <Music className="w-4 h-4 text-accent" /> Background Music
                </p>
                <p className="text-[11px] text-muted-foreground">Participants retain independent mute &amp; volume controls</p>
              </div>
              <Switch
                checked={audioSettings.music_enabled}
                onCheckedChange={(v) => setAudioSettings((a) => ({ ...a, music_enabled: v }))}
              />
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <Label className="text-xs mb-1 block">Background Track</Label>
              <select
                value={audioSettings.music_track}
                onChange={(e) =>
                  setAudioSettings((a) => ({ ...a, music_track: e.target.value as ArenaAudioSettings["music_track"] }))
                }
                className="w-full h-9 rounded-md border bg-background px-2 text-xs"
              >
                <option value="calm_focus">Calm Focus Synth</option>
                <option value="competitive_pulse">Competitive Quiz Pulse</option>
                <option value="clinical_ambient">Clinical Ambient Pad</option>
                <option value="custom">Custom Uploaded Track</option>
              </select>
            </div>
            <div>
              <Label className="text-xs mb-1 block">Preview SFX Event</Label>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  clinicalArenaAudio.unlock();
                  clinicalArenaAudio.playSfx("start_signal", audioSettings);
                }}
                className="w-full h-9 gap-1.5"
              >
                <Volume2 className="w-3.5 h-3.5" /> Test Start Sound
              </Button>
            </div>
            <div>
              <Label className="text-xs mb-1 block">Upload Custom Music (MP3/WAV/OGG)</Label>
              <label className="flex items-center justify-center gap-1.5 h-9 px-3 rounded-md border border-dashed border-primary/50 cursor-pointer hover:bg-primary/5">
                <Upload className="w-3.5 h-3.5 text-primary" />
                <span>{audioSettings.custom_music_url ? "Replace Track" : "Upload Audio"}</span>
                <input
                  type="file"
                  accept=".mp3,.wav,.ogg,audio/*"
                  className="hidden"
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    if (!file) return;
                    try {
                      const url = await uploadArenaAudioFile(file);
                      setAudioSettings((a) => ({
                        ...a,
                        music_track: "custom",
                        music_enabled: true,
                        custom_music_url: url,
                      }));
                      toast.success("Custom background audio uploaded!");
                    } catch (err: any) {
                      toast.error(err.message || "Audio upload failed");
                    }
                  }}
                />
              </label>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            {(
              [
                ["starting_bell", "Starting Bell"],
                ["countdown_tick", "Countdown Tick"],
                ["time_warning", "Time Warning"],
                ["station_transition", "Station Transition"],
                ["correct", "Correct Answer"],
                ["victory", "Victory Fanfare"],
              ] as Array<[ArenaSfxEvent, string]>
            ).map(([ev, lbl]) => (
              <Button
                key={ev}
                type="button"
                size="sm"
                variant="outline"
                onClick={() => {
                  clinicalArenaAudio.unlock();
                  clinicalArenaAudio.playSfx(ev, audioSettings);
                }}
                className="h-7 text-[11px]"
              >
                ▶ {lbl}
              </Button>
            ))}
          </div>
        </TabsContent>
      </Tabs>

      {/* Launch Bar */}
      <div className="pt-4 border-t border-border/60 flex flex-wrap items-center justify-between gap-3">
        <span className="text-xs text-muted-foreground">
          {selectedStations.length} station(s) • Mode: <strong className="uppercase">{arenaMode.replace("_", " ")}</strong>
        </span>
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="outline"
            disabled={launching}
            onClick={() => void handleLaunchOrDraft(true)}
            className="text-xs"
          >
            Save as Draft
          </Button>
          <Button
            type="button"
            disabled={launching || selectedStations.length === 0}
            onClick={() => void handleLaunchOrDraft(false)}
            className="bg-primary hover:bg-primary/90 text-primary-foreground font-bold text-xs gap-1.5"
          >
            {launching ? <Loader2 className="w-4 h-4 animate-spin" /> : <Play className="w-4 h-4" />}
            Create Room &amp; Open Waiting Room
          </Button>
        </div>
      </div>

      {/* Clinical Image Upload Wizard Modal */}
      <Dialog open={uploadModalOpen} onOpenChange={setUploadModalOpen}>
        <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Upload or Import Clinical Specimen Image</DialogTitle>
          </DialogHeader>
          <ImageUploadWizard
            onAssetCreated={(asset) => {
              setImageAssets((prev) => [asset, ...prev]);
              setSelectedImageAssetId(asset.id);
              setUploadModalOpen(false);
              toast.success("Image attached! Click on it to set a click-to-identify target if needed.");
            }}
          />
        </DialogContent>
      </Dialog>
    </Card>
  );
}
