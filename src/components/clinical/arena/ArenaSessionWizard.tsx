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
  publishArenaToMockBank,
  uploadArenaAudioFile,
} from "@/lib/clinicalArenaService";
import { analyzeClinicalImageWithAi, fetchAccessibleImageAssets } from "@/lib/clinicalMediaService";
import { ANATOMICAL_ATLAS_PRESETS } from "@/lib/zAnatomyAssetManager";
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

  // Image Library + Multi-Pin & Question Studio + Z-Anatomy 3D
  const [imageAssets, setImageAssets] = useState<ClinicalImageAsset[]>([]);
  const [uploadModalOpen, setUploadModalOpen] = useState(false);
  const [selectedImageAssetId, setSelectedImageAssetId] = useState<string>("");
  const [imageToolMode, setImageToolMode] = useState<"pin" | "click_target">("pin");
  const [imagePins, setImagePins] = useState<
    Array<{ id: string; label: string; x: number; y: number; answer: string; prompt: string }>
  >([]);
  const [activeDraftPinId, setActiveDraftPinId] = useState<string | null>(null);
  const [aiPinAnalyzing, setAiPinAnalyzing] = useState(false);
  const [clickTarget, setClickTarget] = useState<ArenaClickTarget | null>(null);
  const [selected3dModelKey, setSelected3dModelKey] = useState<string>("");
  const [publishToMockBank, setPublishToMockBank] = useState<boolean>(false);
  const [qTitle, setQTitle] = useState("");
  const [qPrompt, setQPrompt] = useState("");
  const [qFormat, setQFormat] = useState<"mcq" | "multiple_response" | "short_answer" | "image_id" | "numerical" | "anatomy_3d_pin">("mcq");
  const [qOpt0, setQOpt0] = useState("");
  const [qOpt1, setQOpt1] = useState("");
  const [qOpt2, setQOpt2] = useState("");
  const [qOpt3, setQOpt3] = useState("");
  const [qCorrectIdx, setQCorrectIdx] = useState(0);
  const [qMultiCorrectIndices, setQMultiCorrectIndices] = useState<number[]>([0, 1]);
  const [qNumericTarget, setQNumericTarget] = useState("");
  const [qNumericTol, setQNumericTol] = useState("0.5");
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

  const loadExistingAssetPins = (assetId: string) => {
    setSelectedImageAssetId(assetId);
    setClickTarget(null);
    const asset = imageAssets.find((a) => a.id === assetId);
    if (asset && Array.isArray(asset.annotations) && asset.annotations.length > 0) {
      const mapped = asset.annotations.map((p, idx) => ({
        id: p.id || `pin_${Date.now()}_${idx}`,
        label: p.label || `Pin ${String.fromCharCode(65 + idx)}`,
        x: Number(p.x),
        y: Number(p.y),
        answer: p.hint || "",
        prompt: `Identify the anatomical structure marked ${p.label || `Pin ${String.fromCharCode(65 + idx)}`}.`,
      }));
      setImagePins(mapped);
      setActiveDraftPinId(mapped[0]?.id || null);
      if (mapped[0]?.prompt) setQPrompt(mapped[0].prompt);
      if (mapped[0]?.answer) setQAnswerText(mapped[0].answer);
    } else {
      setImagePins([]);
      setActiveDraftPinId(null);
    }
  };

  const handleAnalyzePinsWithAi = async () => {
    if (!selectedImage) {
      toast.error("Select or upload a specimen image first.");
      return;
    }
    const imgUrl = selectedImage.signed_url || selectedImage.external_source_url;
    if (!imgUrl) {
      toast.error("Image URL unavailable for AI analysis.");
      return;
    }
    setAiPinAnalyzing(true);
    try {
      const draft = await analyzeClinicalImageWithAi({
        imageAssetId: selectedImage.id,
        imageUrl: imgUrl,
        subject,
        topic: aiTopic || selectedImage.anatomical_topic || selectedImage.title,
        modality: selectedImage.modality,
      });
      const aiPins = (draft.suggested_pins || []).map((sp, idx) => ({
        id: sp.id || `pin_${Date.now()}_${idx}`,
        label: sp.label || `Pin ${String.fromCharCode(65 + idx)}`,
        x: Math.max(2, Math.min(98, Number(sp.x ?? 50))),
        y: Math.max(2, Math.min(98, Number(sp.y ?? 50))),
        answer: sp.structure || sp.rationale || "",
        prompt:
          draft.draft_questions?.[idx]?.prompt ||
          `Identify the structure marked ${sp.label || `Pin ${String.fromCharCode(65 + idx)}`} on this ${selectedImage.modality.replace("_", " ")}.`,
      }));

      if (aiPins.length > 0) {
        setImagePins(aiPins);
        setActiveDraftPinId(aiPins[0].id);
        setQPrompt(aiPins[0].prompt);
        setQAnswerText(aiPins[0].answer);
        setQFormat("image_id");
      }

      if (draft.draft_questions && draft.draft_questions.length > 0) {
        const dq = draft.draft_questions[0];
        setQPrompt(dq.prompt);
        if (dq.format === "mcq" && Array.isArray(dq.options) && dq.options.length >= 2) {
          setQFormat("mcq");
          setQOpt0(dq.options[0] || "");
          setQOpt1(dq.options[1] || "");
          setQOpt2(dq.options[2] || "");
          setQOpt3(dq.options[3] || "");
          const hitIdx = dq.options.findIndex(
            (o) => o.toLowerCase() === (dq.suggested_answer || "").toLowerCase()
          );
          setQCorrectIdx(hitIdx >= 0 ? hitIdx : 0);
        }
        setQAnswerText(dq.suggested_answer || aiPins[0]?.answer || "");
        setQExplanation(dq.explanation || "");
      }

      toast.success(
        aiPins.length > 0
          ? `AI placed ${aiPins.length} anatomical pin(s) and drafted question prompts!`
          : "AI drafted clinical question suggestions from this image."
      );
    } catch (err: any) {
      toast.error(err.message || "AI pin detection unavailable");
    } finally {
      setAiPinAnalyzing(false);
    }
  };

  const handleAddAllPinQuestionsFromImage = async () => {
    if (!selectedImage || imagePins.length === 0) {
      toast.error("Place at least one pin on the image first.");
      return;
    }
    setCreatingQ(true);
    try {
      const normalizedPins = imagePins.map((p) => ({
        id: p.id,
        label: p.label,
        x: p.x,
        y: p.y,
        hint: p.answer || p.label,
      }));
      for (let i = 0; i < imagePins.length; i++) {
        const p = imagePins[i];
        const created = await createArenaCustomStation({
          stationOrder: selectedStations.length + i + 1,
          stationType: arenaMode,
          title: `${selectedImage.title} — ${p.label}`,
          subject,
          topic: aiTopic || selectedImage.anatomical_topic || subject,
          difficulty: "medium",
          durationSeconds: qDuration,
          questionPrompt: p.prompt.trim() || `Identify the anatomical structure indicated by ${p.label}.`,
          questionFormat: "image_id",
          options: [],
          correctAnswer: { text: p.answer.trim() || p.label, pinId: p.id },
          explanation: qExplanation.trim() || `Structure at ${p.label}: ${p.answer || p.label}.`,
          modelAnswer: p.answer.trim() || p.label,
          imageAssetId: selectedImage.id,
          imageUrl: selectedImage.signed_url || selectedImage.external_source_url || null,
          storagePath: selectedImage.storage_path || null,
          pins: normalizedPins,
          clinicalData: { active_pin_id: p.id },
        });
        setSelectedStations((prev) => [
          ...prev,
          {
            id: created.id,
            title: created.title,
            subject: created.subject,
            question_prompt: p.prompt.trim() || `Identify ${p.label}`,
            question_format: "image_id",
            duration_seconds: qDuration,
          },
        ]);
        setPerQuestionDurations((prev) => ({ ...prev, [created.id]: qDuration }));
      }
      toast.success(`Added ${imagePins.length} pinned question stations from this single specimen image!`);
    } catch (err: any) {
      toast.error(err.message || "Could not add pinned questions");
    } finally {
      setCreatingQ(false);
    }
  };

  const handleAddCustomStation = async () => {
    if (!qPrompt.trim()) {
      toast.error("Question prompt is required");
      return;
    }
    if (arenaMode === "steeplechase" && !selectedImage && !selected3dModelKey) {
      toast.error("Every Steeplechase station requires a Specimen Image or Z-Anatomy 3D Model.");
      return;
    }
    setCreatingQ(true);
    try {
      const hasOptionInputs =
        qFormat === "mcq" || qFormat === "multiple_response" || qFormat === "image_id";
      const options = hasOptionInputs
        ? [qOpt0, qOpt1, qOpt2, qOpt3].map((s) => s.trim()).filter(Boolean)
        : [];
      if (qFormat === "mcq" && options.length < 2) {
        toast.error("Provide at least 2 answer options for an MCQ question.");
        setCreatingQ(false);
        return;
      }
      if (qFormat === "multiple_response" && (options.length < 2 || qMultiCorrectIndices.length === 0)) {
        toast.error("Provide at least 2 options and mark at least 1 correct answer for Multiple Response.");
        setCreatingQ(false);
        return;
      }
      if (qFormat === "numerical" && !qNumericTarget.trim()) {
        toast.error("Provide the expected numerical value.");
        setCreatingQ(false);
        return;
      }
      const activePin = imagePins.find((p) => p.id === activeDraftPinId) || imagePins[0] || null;
      const serializedPins = imagePins.map((p) => ({
        id: p.id,
        label: p.label,
        x: p.x,
        y: p.y,
        hint: p.answer || qAnswerText.trim() || p.label,
      }));
      const effectiveFormat =
        arenaMode === "osce"
          ? "osce_encounter"
          : arenaMode === "viva_voce"
          ? "viva_oral"
          : selected3dModelKey && qFormat === "anatomy_3d_pin"
          ? "anatomy_3d_pin"
          : qFormat;
      const computedCorrectAnswer =
        effectiveFormat === "multiple_response"
          ? {
              selectedIndices: qMultiCorrectIndices
                .filter((idx) => idx < options.length)
                .map((idx) => String(idx)),
              text: qMultiCorrectIndices
                .filter((idx) => idx < options.length)
                .map((idx) => options[idx])
                .join(", "),
            }
          : effectiveFormat === "numerical"
          ? {
              numericValue: Number(qNumericTarget),
              tolerance: Number(qNumericTol || 0.01),
              text: qNumericTarget.trim(),
            }
          : effectiveFormat === "short_answer" ||
            effectiveFormat === "anatomy_3d_pin" ||
            Boolean(clickTarget) ||
            (effectiveFormat === "image_id" && options.length === 0)
          ? {
              text: activePin?.answer || qAnswerText.trim() || clickTarget?.label || "Structure",
              ...(selected3dModelKey && qAnswerText.trim() ? { structureId: qAnswerText.trim() } : {}),
            }
          : {
              selectedIndex: Math.min(qCorrectIdx, Math.max(0, options.length - 1)),
              text:
                options[Math.min(qCorrectIdx, Math.max(0, options.length - 1))] ||
                activePin?.answer ||
                qAnswerText.trim(),
            };
      const created = await createArenaCustomStation({
        stationOrder: selectedStations.length + 1,
        stationType: arenaMode,
        title: qTitle.trim() || (activePin ? `${selectedImage?.title || subject} — ${activePin.label}` : `${subject} Station ${selectedStations.length + 1}`),
        subject,
        topic: aiTopic || subject,
        difficulty: "medium",
        durationSeconds: qDuration,
        questionPrompt: qPrompt.trim(),
        questionFormat: effectiveFormat,
        options,
        correctAnswer: computedCorrectAnswer,
        explanation: qExplanation.trim(),
        modelAnswer: activePin?.answer || qAnswerText.trim(),
        imageAssetId: selectedImage?.id || null,
        imageUrl: selectedImage?.signed_url || selectedImage?.external_source_url || null,
        storagePath: selectedImage?.storage_path || null,
        anatomyModelKey: selected3dModelKey || null,
        anatomyAssetKey: selected3dModelKey ? ANATOMICAL_ATLAS_PRESETS[selected3dModelKey]?.defaultActiveLayers?.[0] || null : null,
        clinicalData: {
          ...(activePin ? { active_pin_id: activePin.id } : {}),
          ...(selected3dModelKey && qAnswerText.trim() ? { targetLabel: qAnswerText.trim() } : {}),
        },
        pins: serializedPins,
        clickTarget,
      });

      setSelectedStations((prev) => [
        ...prev,
        {
          id: created.id,
          title: created.title,
          subject: created.subject,
          question_prompt: qPrompt.trim(),
          question_format: effectiveFormat,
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
      toast.success("Station added! (Image & pins kept ready if you want another question on the same image.)");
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
      const fallbackAsset = selectedImage || imageAssets[0] || null;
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
          imageAssetId: arenaMode === "steeplechase" && !selected3dModelKey ? fallbackAsset?.id || null : null,
          imageUrl:
            arenaMode === "steeplechase" && !selected3dModelKey
              ? fallbackAsset?.signed_url || fallbackAsset?.external_source_url || null
              : null,
          storagePath:
            arenaMode === "steeplechase" && !selected3dModelKey ? fallbackAsset?.storage_path || null : null,
          anatomyModelKey: selected3dModelKey || null,
          pins:
            arenaMode === "steeplechase" && fallbackAsset?.annotations?.length
              ? fallbackAsset.annotations
              : [],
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
      if (!saveAsDraft && publishToMockBank) {
        try {
          await publishArenaToMockBank(room.id, title, description);
          toast.success(
            `Clinical Arena (${room.room_code}) created & added to Mock Examination Centre Bank!`
          );
        } catch {
          toast.success(`Clinical Arena created! Room Code: ${room.room_code}`);
        }
      } else {
        toast.success(
          saveAsDraft
            ? "Examination saved as draft!"
            : `Clinical Arena created! Room Code: ${room.room_code}`
        );
      }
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
                <option value="multiple_response">Multiple Response (Select Multiple)</option>
                <option value="short_answer">Short Answer / Text</option>
                <option value="image_id">Image Pin Identification (Text or MCQ)</option>
                <option value="numerical">Numerical Calculation</option>
                <option value="anatomy_3d_pin">Z-Anatomy 3D Model Spotter</option>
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
              placeholder="Enter question prompt (e.g. Identify the structure marked Pin A or click the brachial artery)..."
              className="min-h-[60px] text-xs"
            />

            {/* Specimen Image + Z-Anatomy 3D Model Selectors */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div className="space-y-1">
                <Label className="text-[11px] text-muted-foreground">
                  Specimen Image {arenaMode === "steeplechase" ? "(Required unless 3D selected)" : "(Optional)"}
                </Label>
                <select
                  value={selectedImageAssetId}
                  onChange={(e) => loadExistingAssetPins(e.target.value)}
                  className="w-full h-8 rounded-md border bg-background px-2 text-xs"
                >
                  <option value="">-- Select Uploaded / Library Clinical Image --</option>
                  {imageAssets.map((img) => (
                    <option key={img.id} value={img.id}>
                      {img.title} ({img.modality})
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1">
                <Label className="text-[11px] text-muted-foreground">
                  Z-Anatomy 3D Atlas Model (Optional)
                </Label>
                <select
                  value={selected3dModelKey}
                  onChange={(e) => {
                    const val = e.target.value;
                    setSelected3dModelKey(val);
                    if (val) setQFormat("anatomy_3d_pin");
                  }}
                  className="w-full h-8 rounded-md border bg-background px-2 text-xs"
                >
                  <option value="">-- None (Use 2D Specimen Image) --</option>
                  {Object.values(ANATOMICAL_ATLAS_PRESETS).map((preset) => (
                    <option key={preset.key} value={preset.key}>
                      {preset.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Interactive Image Pinning & AI Pin Suggestion Studio */}
            {selectedImage && (selectedImage.signed_url || selectedImage.external_source_url) && (
              <div className="p-3.5 rounded-xl border border-primary/35 bg-card/70 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Button
                      type="button"
                      size="sm"
                      variant={imageToolMode === "pin" ? "default" : "outline"}
                      onClick={() => setImageToolMode("pin")}
                      className="h-7 text-[11px] gap-1"
                    >
                      <MapPin className="w-3 h-3" /> Drop Examination Pins ({imagePins.length})
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant={imageToolMode === "click_target" ? "default" : "outline"}
                      onClick={() => setImageToolMode("click_target")}
                      className="h-7 text-[11px]"
                    >
                      Mark Click-Target Zone
                    </Button>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={aiPinAnalyzing}
                    onClick={() => void handleAnalyzePinsWithAi()}
                    className="h-7 text-[11px] gap-1 border-accent/40 text-accent"
                  >
                    {aiPinAnalyzing ? <Loader2 className="w-3 h-3 animate-spin" /> : <Sparkles className="w-3 h-3" />}
                    AI Suggest Pins &amp; Questions
                  </Button>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-start">
                  <div className="md:col-span-6">
                    <div
                      onClick={(e) => {
                        const rect = e.currentTarget.getBoundingClientRect();
                        const x = Number((((e.clientX - rect.left) / rect.width) * 100).toFixed(1));
                        const y = Number((((e.clientY - rect.top) / rect.height) * 100).toFixed(1));
                        if (imageToolMode === "click_target") {
                          setClickTarget({ x, y, radius: 10, label: qAnswerText || "Target" });
                          toast.info(`Click-target set at (${x}%, ${y}%)`);
                        } else {
                          const letter = String.fromCharCode(65 + imagePins.length);
                          const id = `pin_${Date.now()}_${imagePins.length}`;
                          const label = `Pin ${letter}`;
                          const newPin = {
                            id,
                            label,
                            x,
                            y,
                            answer: "",
                            prompt: `Identify the anatomical structure marked ${label}.`,
                          };
                          setImagePins((prev) => [...prev, newPin]);
                          setActiveDraftPinId(id);
                          setQPrompt(newPin.prompt);
                          setQFormat("image_id");
                        }
                      }}
                      className="relative inline-block w-full border border-primary/40 rounded-lg overflow-hidden cursor-crosshair bg-slate-950"
                    >
                      <img
                        src={selectedImage.signed_url || selectedImage.external_source_url || ""}
                        alt={selectedImage.title}
                        className="max-h-64 w-full object-contain"
                      />
                      {imagePins.map((pin) => (
                        <button
                          key={pin.id}
                          type="button"
                          onClick={(ev) => {
                            ev.stopPropagation();
                            setActiveDraftPinId(pin.id);
                            setQPrompt(pin.prompt);
                            setQAnswerText(pin.answer);
                          }}
                          style={{ left: `${pin.x}%`, top: `${pin.y}%` }}
                          className={`absolute -translate-x-1/2 -translate-y-1/2 rounded-full px-2 py-0.5 text-[10px] font-bold shadow border flex items-center gap-1 ${
                            activeDraftPinId === pin.id
                              ? "bg-primary text-white border-white ring-2 ring-amber-400 scale-110 z-20"
                              : "bg-amber-400 text-slate-950 border-slate-900/50 z-10"
                          }`}
                        >
                          <MapPin className="w-2.5 h-2.5" />
                          {pin.label}
                        </button>
                      ))}
                      {clickTarget && (
                        <div
                          style={{ left: `${clickTarget.x}%`, top: `${clickTarget.y}%` }}
                          className="absolute -translate-x-1/2 -translate-y-1/2 w-8 h-8 rounded-full border-2 border-emerald-400 bg-emerald-500/30 flex items-center justify-center pointer-events-none"
                        >
                          <MapPin className="w-4 h-4 text-white" />
                        </div>
                      )}
                    </div>
                    <p className="text-[10px] text-muted-foreground mt-1">
                      Click anywhere on the specimen image to place pins. All placed pins remain visible to candidates during the live quiz (with answers hidden until reveal).
                    </p>
                  </div>

                  <div className="md:col-span-6 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-foreground">Placed Pins ({imagePins.length})</span>
                      {imagePins.length > 0 && (
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          onClick={() => {
                            setImagePins([]);
                            setActiveDraftPinId(null);
                          }}
                          className="h-6 text-[10px] text-destructive"
                        >
                          Clear Pins
                        </Button>
                      )}
                    </div>
                    {imagePins.length === 0 ? (
                      <p className="text-[11px] text-muted-foreground p-2.5 rounded-lg bg-background/50 border border-border/40">
                        No pins yet. Click the image to drop Pin A, Pin B, etc., or use AI Suggest Pins above.
                      </p>
                    ) : (
                      <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
                        {imagePins.map((pin) => (
                          <div
                            key={pin.id}
                            className={`p-2 rounded-lg border text-[11px] space-y-1.5 ${
                              activeDraftPinId === pin.id ? "border-primary bg-primary/10" : "border-border/50 bg-background/60"
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span
                                onClick={() => {
                                  setActiveDraftPinId(pin.id);
                                  setQPrompt(pin.prompt);
                                  setQAnswerText(pin.answer);
                                }}
                                className="font-bold cursor-pointer text-primary"
                              >
                                {pin.label} ({pin.x}%, {pin.y}%)
                              </span>
                              <Button
                                type="button"
                                size="icon"
                                variant="ghost"
                                onClick={() =>
                                  setImagePins((prev) => prev.filter((x) => x.id !== pin.id))
                                }
                                className="h-5 w-5 text-muted-foreground hover:text-destructive"
                              >
                                <Trash2 className="w-3 h-3" />
                              </Button>
                            </div>
                            <Input
                              value={pin.answer}
                              onChange={(e) => {
                                const val = e.target.value;
                                setImagePins((prev) =>
                                  prev.map((x) => (x.id === pin.id ? { ...x, answer: val } : x))
                                );
                                if (activeDraftPinId === pin.id) setQAnswerText(val);
                              }}
                              placeholder={`Correct structure name for ${pin.label}`}
                              className="h-7 text-[11px]"
                            />
                            <Input
                              value={pin.prompt}
                              onChange={(e) => {
                                const val = e.target.value;
                                setImagePins((prev) =>
                                  prev.map((x) => (x.id === pin.id ? { ...x, prompt: val } : x))
                                );
                                if (activeDraftPinId === pin.id) setQPrompt(val);
                              }}
                              placeholder={`Question prompt for ${pin.label}`}
                              className="h-7 text-[11px]"
                            />
                          </div>
                        ))}
                        {imagePins.length > 1 && (
                          <Button
                            type="button"
                            size="sm"
                            disabled={creatingQ}
                            onClick={() => void handleAddAllPinQuestionsFromImage()}
                            className="w-full h-8 text-[11px] gap-1"
                          >
                            <Plus className="w-3.5 h-3.5" /> Add All {imagePins.length} Pinned Questions on This Image
                          </Button>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}

            {(qFormat === "mcq" || qFormat === "multiple_response" || qFormat === "image_id") && (
              <div className="space-y-1.5">
                <p className="text-[11px] text-muted-foreground">
                  {qFormat === "multiple_response"
                    ? "Check ALL correct options below:"
                    : qFormat === "image_id"
                    ? "(Optional for Image Pin ID) Fill options to make it MCQ, or leave blank for typed short answer:"
                    : "Enter options A–D and select the correct radio button:"}
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {[
                    [qOpt0, setQOpt0, 0],
                    [qOpt1, setQOpt1, 1],
                    [qOpt2, setQOpt2, 2],
                    [qOpt3, setQOpt3, 3],
                  ].map(([val, setter, idx]) => (
                    <div key={Number(idx)} className="flex items-center gap-1.5">
                      {qFormat === "multiple_response" ? (
                        <input
                          type="checkbox"
                          checked={qMultiCorrectIndices.includes(Number(idx))}
                          onChange={(e) => {
                            const i = Number(idx);
                            setQMultiCorrectIndices((prev) =>
                              e.target.checked ? [...prev, i] : prev.filter((x) => x !== i)
                            );
                          }}
                        />
                      ) : (
                        <input
                          type="radio"
                          name="arena_correct_opt"
                          checked={qCorrectIdx === idx}
                          onChange={() => setQCorrectIdx(Number(idx))}
                        />
                      )}
                      <Input
                        value={String(val)}
                        onChange={(e) => (setter as (v: string) => void)(e.target.value)}
                        placeholder={`Option ${String.fromCharCode(65 + Number(idx))}`}
                        className="h-8 text-xs"
                      />
                    </div>
                  ))}
                </div>
              </div>
            )}

            {qFormat === "numerical" && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <Input
                  type="number"
                  step="any"
                  value={qNumericTarget}
                  onChange={(e) => setQNumericTarget(e.target.value)}
                  placeholder="Exact expected numerical value (e.g. 95)"
                  className="h-8 text-xs font-mono"
                />
                <Input
                  type="number"
                  step="any"
                  value={qNumericTol}
                  onChange={(e) => setQNumericTol(e.target.value)}
                  placeholder="Accepted tolerance (+/- e.g. 1)"
                  className="h-8 text-xs font-mono"
                />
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
              <Label className="text-xs mb-1 block">Reveal Answers &amp; Explanations</Label>
              <select
                value={revealAnswersMode}
                onChange={(e) => setRevealAnswersMode(e.target.value as ArenaRevealAnswersMode)}
                className="w-full h-9 rounded-md border bg-background px-2 text-xs"
              >
                <option value="after_question">After Each Question (Recommended)</option>
                <option value="host_controlled">Host Manual Reveal Only</option>
                <option value="after_exam">Only After Final Station</option>
              </select>
            </div>

            <div>
              <Label className="text-xs mb-1 block">Station Transition Pause</Label>
              <select
                value={transitionSeconds}
                onChange={(e) => setTransitionSeconds(Number(e.target.value))}
                className="w-full h-9 rounded-md border bg-background px-2 text-xs"
              >
                <option value={3}>3 seconds</option>
                <option value={5}>5 seconds</option>
                <option value={8}>8 seconds</option>
                <option value={10}>10 seconds</option>
              </select>
            </div>

            <div>
              <Label className="text-xs mb-1 block">Default Time Per Station</Label>
              <select
                value={defaultDurationSeconds}
                onChange={(e) => setDefaultDurationSeconds(Number(e.target.value))}
                className="w-full h-9 rounded-md border bg-background px-2 text-xs"
              >
                <option value={20}>20 seconds</option>
                <option value={30}>30 seconds</option>
                <option value={45}>45 seconds</option>
                <option value={60}>60 seconds</option>
                <option value={90}>90 seconds</option>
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

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <label className="flex items-center justify-between p-2.5 rounded-lg border border-border/50">
              <span>Randomize MCQ Option Order</span>
              <Switch checked={randomizeOptions} onCheckedChange={setRandomizeOptions} />
            </label>
            <label className="flex items-center justify-between p-2.5 rounded-lg border border-border/50">
              <span>Allow Late Join Between Stations</span>
              <Switch checked={allowLateBetweenStations} onCheckedChange={setAllowLateBetweenStations} />
            </label>
            <label className="flex items-center justify-between p-2.5 rounded-lg border border-border/50">
              <span>Allow Reconnect Recovery</span>
              <Switch checked={allowReconnect} onCheckedChange={setAllowReconnect} />
            </label>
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
              <Label className="text-xs mb-1 block">Upload Custom Music (MP3/WAV/OGG/M4A)</Label>
              <div className="flex items-center gap-2">
                <label className="flex-1 flex items-center justify-center gap-1.5 h-9 px-3 rounded-md border border-dashed border-primary/50 cursor-pointer hover:bg-primary/5 text-xs">
                  <Upload className="w-3.5 h-3.5 text-primary" />
                  <span>{audioSettings.custom_music_url ? "Replace Track" : "Upload Audio"}</span>
                  <input
                    type="file"
                    accept=".mp3,.wav,.ogg,.m4a,.aac,.webm,audio/*"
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
                        toast.success(`Custom background audio "${file.name}" uploaded!`);
                      } catch (err) {
                        toast.error(err instanceof Error ? err.message : "Audio upload failed");
                      }
                    }}
                  />
                </label>
                {audioSettings.custom_music_url && (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="h-9 px-2 text-xs text-destructive"
                    onClick={() =>
                      setAudioSettings((a) => ({
                        ...a,
                        music_track: "calm_focus",
                        custom_music_url: null,
                      }))
                    }
                  >
                    Clear
                  </Button>
                )}
              </div>
              {audioSettings.custom_music_url && (
                <audio controls src={audioSettings.custom_music_url} className="w-full h-8 mt-2" />
              )}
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
        <div className="flex flex-wrap items-center gap-4 text-xs text-muted-foreground">
          <span>
            {selectedStations.length} station(s) • Mode:{" "}
            <strong className="uppercase">{arenaMode.replace("_", " ")}</strong>
          </span>
          <label className="flex items-center gap-2 cursor-pointer text-foreground font-medium">
            <Switch checked={publishToMockBank} onCheckedChange={setPublishToMockBank} />
            <span>Also publish quiz to Mock Examination Centre Bank</span>
          </label>
        </div>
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
              setImageToolMode("pin");
              setImagePins([]);
              setActiveDraftPinId(null);
              setUploadModalOpen(false);
              toast.success("Image attached! Drop pins on it or use AI Suggest Pins & Questions.");
            }}
          />
        </DialogContent>
      </Dialog>
    </Card>
  );
}
