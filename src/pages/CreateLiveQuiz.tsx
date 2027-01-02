import { useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  ArrowLeft,
  Check,
  Copy,
  FileDown,
  Headphones,
  Image as ImageIcon,
  Loader2,
  Mic,
  Plus,
  Settings2,
  Sparkles,
  Square,
  Trash2,
  Upload,
  Volume2,
  X,
  Zap,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import * as quizEnhancements from "@/lib/quizEnhancements";
import {
  createLiveQuizRoom,
  DEFAULT_LIVE_QUIZ_AUDIO,
  DEFAULT_LIVE_QUIZ_SCORING,
  uploadLiveQuizMedia,
  type CreateLiveQuizQuestionInput,
  type LiveQuizChartVisibilityMode,
  type LiveQuizFormat,
  type LiveQuizLeaderboardMode,
  type LiveQuizProgressionMode,
  type LiveQuizRevealMode,
} from "@/lib/liveQuizService";
import { toast } from "sonner";

interface DraftQuestion {
  id: string;
  question_text: string;
  question_format: LiveQuizFormat;
  options: string[];
  correct_answer: number;
  correct_indices: number[];
  accepted_answers_text: string;
  points: number;
  duration_seconds: number;
  explanation: string;
  image_url: string;
  audio_url: string;
  tts_prompt: string;
}

const makeBlankQuestion = (defaultDuration = 30, defaultPoints = 1000): DraftQuestion => ({
  id: Math.random().toString(36).slice(2, 10),
  question_text: "",
  question_format: "mcq",
  options: ["", "", "", ""],
  correct_answer: 0,
  correct_indices: [0],
  accepted_answers_text: "",
  points: defaultPoints,
  duration_seconds: defaultDuration,
  explanation: "",
  image_url: "",
  audio_url: "",
  tts_prompt: "",
});

export const CreateLiveQuiz: React.FC = () => {
  const navigate = useNavigate();

  // Room metadata & Arena rules
  const [quizTitle, setQuizTitle] = useState("");
  const [subject, setSubject] = useState("General STEM");
  const [quizDescription, setQuizDescription] = useState("");
  const [maxParticipants, setMaxParticipants] = useState(100);
  const [defaultDuration, setDefaultDuration] = useState(30);
  const [isPublic, setIsPublic] = useState(true);
  const [progressionMode, setProgressionMode] =
    useState<LiveQuizProgressionMode>("auto_timer");
  const [revealMode, setRevealMode] =
    useState<LiveQuizRevealMode>("after_question");
  const [leaderboardMode, setLeaderboardMode] =
    useState<LiveQuizLeaderboardMode>("after_question");
  const [chartVisibility, setChartVisibility] =
    useState<LiveQuizChartVisibilityMode>("after_answer");
  const [randomizeOptions, setRandomizeOptions] = useState(false);
  const [allowLateJoin, setAllowLateJoin] = useState(true);
  const [allowPausing, setAllowPausing] = useState(true);

  // Scoring & audio
  const [correctPoints, setCorrectPoints] = useState(
    DEFAULT_LIVE_QUIZ_SCORING.correct_points
  );
  const [speedBonusMax, setSpeedBonusMax] = useState(
    DEFAULT_LIVE_QUIZ_SCORING.speed_bonus_max
  );
  const [streakBonus, setStreakBonus] = useState(
    DEFAULT_LIVE_QUIZ_SCORING.streak_bonus
  );
  const [musicEnabled, setMusicEnabled] = useState(true);
  const [sfxEnabled, setSfxEnabled] = useState(true);
  const [musicTrack, setMusicTrack] = useState<
    "competitive_pulse" | "calm_focus" | "clinical_ambient" | "custom"
  >("competitive_pulse");
  const [customMusicUrl, setCustomMusicUrl] = useState<string | null>(null);
  const [customMusicName, setCustomMusicName] = useState<string | null>(null);
  const [uploadingCustomMusic, setUploadingCustomMusic] = useState(false);
  const [musicVolume, setMusicVolume] = useState(0.35);
  const [duckDuringSpeech, setDuckDuringSpeech] = useState(true);

  // Questions
  const [questions, setQuestions] = useState<DraftQuestion[]>([
    makeBlankQuestion(30, 1000),
  ]);

  // Media recording / upload state per question
  const [uploadingMediaFor, setUploadingMediaFor] = useState<string | null>(null);
  const [recordingQuestionId, setRecordingQuestionId] = useState<string | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);

  // Import & AI generator
  const [showAIModal, setShowAIModal] = useState(false);
  const [aiTopic, setAiTopic] = useState("");
  const [aiCount, setAiCount] = useState("5");
  const [aiDifficulty, setAiDifficulty] = useState<"easy" | "medium" | "hard">("medium");
  const [aiLoading, setAiLoading] = useState(false);
  const [uploadingExcel, setUploadingExcel] = useState(false);
  const [importIssues, setImportIssues] = useState<string[]>([]);

  // Submission & created room
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [createdRoom, setCreatedRoom] = useState<{
    id: string;
    invite_code: string;
  } | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);

  const updateQuestion = (qIdx: number, patch: Partial<DraftQuestion>) => {
    setQuestions((prev) =>
      prev.map((q, idx) => (idx === qIdx ? { ...q, ...patch } : q))
    );
  };

  const handleFormatChange = (qIdx: number, format: LiveQuizFormat) => {
    setQuestions((prev) =>
      prev.map((q, idx) => {
        if (idx !== qIdx) return q;
        if (format === "true_false") {
          return {
            ...q,
            question_format: format,
            options: ["True", "False"],
            correct_answer: 0,
            correct_indices: [0],
          };
        }
        if (format === "mcq" || format === "multiple_response") {
          const opts =
            q.options.length >= 2 && q.options[0] !== "True"
              ? q.options
              : ["", "", "", ""];
          return {
            ...q,
            question_format: format,
            options: opts,
            correct_answer: Math.min(q.correct_answer, opts.length - 1),
          };
        }
        return {
          ...q,
          question_format: format,
        };
      })
    );
  };

  const handleUploadMedia = async (
    qIdx: number,
    file: File,
    kind: "audio" | "image"
  ) => {
    const q = questions[qIdx];
    setUploadingMediaFor(`${q.id}:${kind}`);
    try {
      const publicUrl = await uploadLiveQuizMedia(file, kind);
      if (kind === "audio") {
        updateQuestion(qIdx, { audio_url: publicUrl });
        toast.success("Audio sound clip uploaded!");
      } else {
        updateQuestion(qIdx, { image_url: publicUrl });
        toast.success("Image attached to question!");
      }
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : `Failed to upload ${kind}`
      );
    } finally {
      setUploadingMediaFor(null);
    }
  };

  const handleToggleMicRecord = async (qIdx: number) => {
    const q = questions[qIdx];
    if (recordingQuestionId === q.id && recorderRef.current) {
      recorderRef.current.stop();
      setRecordingQuestionId(null);
      return;
    }

    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      toast.error("Microphone recording is not supported in this browser.");
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      recordedChunksRef.current = [];
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) recordedChunksRef.current.push(e.data);
      };
      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(recordedChunksRef.current, { type: "audio/webm" });
        if (blob.size < 200) return;
        setUploadingMediaFor(`${q.id}:audio`);
        try {
          const url = await uploadLiveQuizMedia(blob, "audio", "webm");
          updateQuestion(qIdx, { audio_url: url });
          toast.success("Recorded audio attached!");
        } catch (err) {
          toast.error(
            err instanceof Error ? err.message : "Failed to save recording"
          );
        } finally {
          setUploadingMediaFor(null);
        }
      };
      recorderRef.current = recorder;
      recorder.start();
      setRecordingQuestionId(q.id);
      toast.info("Recording audio... click Stop when finished.");
    } catch {
      toast.error("Microphone permission denied or unavailable.");
    }
  };

  const handleExcelUpload = async (file: File) => {
    setUploadingExcel(true);
    setImportIssues([]);
    try {
      const result = await quizEnhancements.parseExcelFile(file);
      if (result.errors.length > 0) setImportIssues(result.errors);
      if (result.questions.length > 0) {
        setQuestions(
          result.questions.map((q) => ({
            ...makeBlankQuestion(defaultDuration, correctPoints),
            question_text: q.text,
            options: q.options,
            correct_answer: q.correctAnswer,
            correct_indices: [q.correctAnswer],
            points: q.points || correctPoints,
          }))
        );
        toast.success(`Imported ${result.questions.length} question(s)!`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to parse spreadsheet");
    } finally {
      setUploadingExcel(false);
    }
  };

  const handleGenerateAI = async () => {
    if (!aiTopic.trim()) return;
    setAiLoading(true);
    setImportIssues([]);
    try {
      const result = await quizEnhancements.generateQuizWithAI(
        aiTopic,
        parseInt(aiCount, 10),
        aiDifficulty
      );
      if (result.errors.length > 0) {
        setImportIssues(result.errors);
      } else if (result.questions.length > 0) {
        setQuestions(
          result.questions.map((q) => ({
            ...makeBlankQuestion(defaultDuration, correctPoints),
            question_text: q.text,
            options: q.options,
            correct_answer: q.correctAnswer,
            correct_indices: [q.correctAnswer],
            points: q.points || correctPoints,
          }))
        );
        setShowAIModal(false);
        setAiTopic("");
        toast.success(`Generated ${result.questions.length} questions on ${aiTopic}!`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "AI quiz generation failed");
    } finally {
      setAiLoading(false);
    }
  };

  const validateDrafts = (): string | null => {
    if (!quizTitle.trim()) return "Please enter a quiz title.";
    if (questions.length === 0) return "Add at least one question.";
    for (let i = 0; i < questions.length; i++) {
      const q = questions[i];
      if (!q.question_text.trim()) {
        return `Question ${i + 1} needs question text.`;
      }
      if (q.question_format === "short_answer") {
        if (!q.accepted_answers_text.trim()) {
          return `Question ${i + 1} (Short Answer) needs at least one accepted answer.`;
        }
      } else {
        if (q.options.some((o) => !o.trim())) {
          return `Question ${i + 1} has empty answer options.`;
        }
        if (q.question_format === "multiple_response" && q.correct_indices.length === 0) {
          return `Question ${i + 1} (Multiple Response) must select at least one correct option.`;
        }
      }
    }
    return null;
  };

  const handleCreateQuiz = async () => {
    const validationErr = validateDrafts();
    if (validationErr) {
      setError(validationErr);
      toast.error(validationErr);
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const mappedQuestions: CreateLiveQuizQuestionInput[] = questions.map((q) => {
        const accepted = q.accepted_answers_text
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean);
        return {
          question_text: q.question_text.trim(),
          question_format: q.question_format,
          options:
            q.question_format === "true_false"
              ? ["True", "False"]
              : q.question_format === "short_answer"
                ? accepted
                : q.options.map((o) => o.trim()),
          correct_answer: q.correct_answer,
          correct_indices: q.correct_indices,
          accepted_answers: accepted,
          points: q.points || correctPoints,
          duration_seconds: q.duration_seconds || defaultDuration,
          explanation: q.explanation.trim() || undefined,
          image_url: q.image_url.trim() || null,
          audio_url: q.audio_url.trim() || null,
          tts_prompt: q.tts_prompt.trim() || null,
        };
      });

      const created = await createLiveQuizRoom({
        title: quizTitle,
        subject,
        description: quizDescription,
        max_participants: maxParticipants,
        time_per_question: defaultDuration,
        is_public: isPublic,
        progression_mode: progressionMode,
        reveal_answers_mode: revealMode,
        leaderboard_mode: leaderboardMode,
        chart_visibility_mode: chartVisibility,
        randomize_options: randomizeOptions,
        allow_late_join: allowLateJoin,
        allow_pausing: allowPausing,
        scoring_config: {
          correct_points: correctPoints,
          speed_bonus_max: speedBonusMax,
          streak_bonus: streakBonus,
          wrong_penalty: 0,
          reject_late: true,
        },
        audio_settings: {
          ...DEFAULT_LIVE_QUIZ_AUDIO,
          music_enabled: musicEnabled,
          sfx_enabled: sfxEnabled,
          music_track: musicTrack === "custom" && customMusicUrl ? "custom" : musicTrack === "custom" ? "competitive_pulse" : musicTrack,
          custom_music_url: customMusicUrl,
          music_volume: musicVolume,
          duck_during_speech: duckDuringSpeech,
        },
        questions: mappedQuestions,
      });

      setCreatedRoom({ id: created.id, invite_code: created.invite_code });
      toast.success(`Live Quiz launched! PIN: ${created.invite_code}`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to create live quiz";
      setError(msg);
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  };

  if (createdRoom) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center p-4">
        <Card className="max-w-md w-full p-8 space-y-6 text-center shadow-2xl border-primary/30">
          <div className="w-16 h-16 rounded-2xl bg-emerald-500/15 text-emerald-500 flex items-center justify-center mx-auto">
            <Sparkles className="w-8 h-8" />
          </div>
          <div className="space-y-1">
            <h1 className="text-2xl font-extrabold">Live Quiz Ready!</h1>
            <p className="text-sm text-muted-foreground">
              Share this Game PIN with students so they can join the waiting room.
            </p>
          </div>

          <div className="rounded-2xl border bg-muted/40 p-5 space-y-3">
            <p className="text-xs font-bold uppercase tracking-widest text-muted-foreground">
              Game PIN
            </p>
            <div className="flex items-center justify-center gap-3">
              <span className="text-4xl font-black tracking-[0.22em] text-primary select-all">
                {createdRoom.invite_code}
              </span>
              <Button
                size="icon"
                variant="outline"
                onClick={async () => {
                  await navigator.clipboard.writeText(createdRoom.invite_code);
                  setCopiedCode(true);
                  toast.success("Game PIN copied!");
                  setTimeout(() => setCopiedCode(false), 2000);
                }}
              >
                {copiedCode ? <Check className="w-4 h-4 text-emerald-500" /> : <Copy className="w-4 h-4" />}
              </Button>
            </div>
          </div>

          <div className="space-y-2.5">
            <Button
              size="lg"
              className="w-full font-bold bg-gradient-to-r from-indigo-600 to-purple-600 text-white"
              onClick={() => navigate(`/live-quiz/${createdRoom.id}/lobby`)}
            >
              Open Waiting Room & Start
            </Button>
            <Button
              variant="outline"
              className="w-full"
              onClick={() => {
                setCreatedRoom(null);
                setQuizTitle("");
                setQuizDescription("");
                setQuestions([makeBlankQuestion(defaultDuration, correctPoints)]);
              }}
            >
              Create Another Quiz
            </Button>
          </div>
        </Card>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background py-6 sm:py-8 px-4">
      <div className="max-w-5xl mx-auto space-y-6">
        {/* Top Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Button
              variant="ghost"
              size="icon"
              onClick={() => navigate("/live-quiz")}
            >
              <ArrowLeft className="w-5 h-5" />
            </Button>
            <div>
              <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight">
                Host a Live Quiz Arena
              </h1>
              <p className="text-xs sm:text-sm text-muted-foreground">
                Create synchronized Kahoot-style text, audio sound, or visual quizzes
              </p>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <label className="cursor-pointer">
              <Button variant="outline" size="sm" asChild disabled={uploadingExcel}>
                <span className="gap-1.5">
                  <Upload className="w-4 h-4" />
                  {uploadingExcel ? "Importing..." : "Import CSV/Excel"}
                </span>
              </Button>
              <input
                type="file"
                accept=".xlsx,.xls,.csv"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) handleExcelUpload(file);
                }}
              />
            </label>
            <Button
              variant="outline"
              size="sm"
              onClick={() => quizEnhancements.downloadExcelTemplate()}
            >
              <FileDown className="w-4 h-4 mr-1.5" /> Template
            </Button>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => setShowAIModal(true)}
            >
              <Zap className="w-4 h-4 mr-1.5 text-amber-500" /> AI Generate
            </Button>
          </div>
        </div>

        {importIssues.length > 0 && (
          <Card className="p-4 border-amber-500/40 bg-amber-500/10 text-xs space-y-1">
            <p className="font-bold">Import Notes:</p>
            {importIssues.map((msg, i) => (
              <p key={i}>• {msg}</p>
            ))}
          </Card>
        )}

        {/* Room Details & Synchronized Arena Settings */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <Card className="lg:col-span-2 p-5 sm:p-6 space-y-4">
            <h2 className="text-lg font-bold flex items-center gap-2">
              <Sparkles className="w-5 h-5 text-primary" /> Quiz Identity
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5 sm:col-span-2">
                <Label>Quiz Title *</Label>
                <Input
                  value={quizTitle}
                  onChange={(e) => setQuizTitle(e.target.value)}
                  placeholder="e.g., WAEC Chemistry Stoichiometry Sprint"
                />
              </div>
              <div className="space-y-1.5">
                <Label>Subject / Category</Label>
                <Input
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  placeholder="e.g., Physics, Biology, Pharmacology"
                />
              </div>
              <div className="space-y-1.5">
                <Label>Max Participants</Label>
                <Input
                  type="number"
                  min={2}
                  max={500}
                  value={maxParticipants}
                  onChange={(e) => setMaxParticipants(Number(e.target.value) || 100)}
                />
              </div>
              <div className="space-y-1.5 sm:col-span-2">
                <Label>Description (optional)</Label>
                <Textarea
                  rows={2}
                  value={quizDescription}
                  onChange={(e) => setQuizDescription(e.target.value)}
                  placeholder="Share instructions or topics covered..."
                />
              </div>
            </div>
          </Card>

          <Card className="p-5 sm:p-6 space-y-4">
            <h2 className="text-lg font-bold flex items-center gap-2">
              <Settings2 className="w-5 h-5 text-primary" /> Synchronized Controls
            </h2>

            <div className="space-y-3 text-sm">
              <div className="space-y-1">
                <Label className="text-xs">Default Timer per Question (sec)</Label>
                <Input
                  type="number"
                  min={5}
                  max={300}
                  value={defaultDuration}
                  onChange={(e) => setDefaultDuration(Number(e.target.value) || 30)}
                />
              </div>

              <div className="space-y-1">
                <Label className="text-xs">Question Flow Mode</Label>
                <Select
                  value={progressionMode}
                  onValueChange={(v) => setProgressionMode(v as LiveQuizProgressionMode)}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="auto_timer">Auto Timer</SelectItem>
                    <SelectItem value="all_submitted">Advance When All Submit</SelectItem>
                    <SelectItem value="host_manual">Host Manual Control</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1">
                <Label className="text-xs">Answer Reveal</Label>
                <Select
                  value={revealMode}
                  onValueChange={(v) => setRevealMode(v as LiveQuizRevealMode)}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="after_question">After Each Question</SelectItem>
                    <SelectItem value="end_of_quiz">At End of Quiz</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1">
                <Label className="text-xs">Response Chart Visibility</Label>
                <Select
                  value={chartVisibility}
                  onValueChange={(v) =>
                    setChartVisibility(v as LiveQuizChartVisibilityMode)
                  }
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="after_answer">After Player Answers</SelectItem>
                    <SelectItem value="live">Always Live</SelectItem>
                    <SelectItem value="after_reveal">Only on Reveal</SelectItem>
                    <SelectItem value="hidden">Hidden</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1">
                <Label className="text-xs">Leaderboard Display</Label>
                <Select
                  value={leaderboardMode}
                  onValueChange={(v) =>
                    setLeaderboardMode(v as LiveQuizLeaderboardMode)
                  }
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="after_question">Live Standings</SelectItem>
                    <SelectItem value="end_of_quiz">Podium Only</SelectItem>
                    <SelectItem value="none">No Leaderboard</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="flex items-center justify-between pt-1">
                <Label className="text-xs">Publicly Discoverable Room</Label>
                <Switch checked={isPublic} onCheckedChange={setIsPublic} />
              </div>
              <div className="flex items-center justify-between">
                <Label className="text-xs">Randomize Option Order</Label>
                <Switch
                  checked={randomizeOptions}
                  onCheckedChange={setRandomizeOptions}
                />
              </div>
              <div className="flex items-center justify-between">
                <Label className="text-xs">Allow Late Join</Label>
                <Switch checked={allowLateJoin} onCheckedChange={setAllowLateJoin} />
              </div>
              <div className="flex items-center justify-between">
                <Label className="text-xs">Allow Pausing</Label>
                <Switch checked={allowPausing} onCheckedChange={setAllowPausing} />
              </div>
            </div>
          </Card>
        </div>

        {/* Scoring & Audio Bar */}
        <Card className="p-5 space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-6 gap-4 items-end">
            <div className="space-y-1">
              <Label className="text-xs">Base Correct Pts</Label>
              <Input
                type="number"
                min={10}
                value={correctPoints}
                onChange={(e) => setCorrectPoints(Number(e.target.value) || 1000)}
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Speed Bonus Max</Label>
              <Input
                type="number"
                min={0}
                value={speedBonusMax}
                onChange={(e) => setSpeedBonusMax(Number(e.target.value) || 0)}
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Streak Bonus</Label>
              <Input
                type="number"
                min={0}
                value={streakBonus}
                onChange={(e) => setStreakBonus(Number(e.target.value) || 0)}
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Lobby &amp; Arena Music</Label>
              <Select
                value={musicTrack}
                onValueChange={(v) =>
                  setMusicTrack(
                    v as "competitive_pulse" | "calm_focus" | "clinical_ambient" | "custom"
                  )
                }
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="competitive_pulse">Competitive Pulse</SelectItem>
                  <SelectItem value="calm_focus">Calm Focus</SelectItem>
                  <SelectItem value="clinical_ambient">Clinical Ambient</SelectItem>
                  <SelectItem value="custom">Custom Uploaded Track</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="flex items-center justify-between md:justify-start gap-2 h-10">
              <Switch checked={musicEnabled} onCheckedChange={setMusicEnabled} />
              <Label className="text-xs">Music</Label>
              <Switch checked={sfxEnabled} onCheckedChange={setSfxEnabled} />
              <Label className="text-xs">SFX</Label>
            </div>
            <div className="flex items-center justify-between md:justify-start gap-2 h-10">
              <Switch
                checked={duckDuringSpeech}
                onCheckedChange={setDuckDuringSpeech}
              />
              <Label className="text-xs">Duck Music for Audio/TTS</Label>
            </div>
          </div>

          {/* Custom Background Music Upload */}
          <div className="pt-3 border-t flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <label className="cursor-pointer">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  asChild
                  disabled={uploadingCustomMusic}
                >
                  <span className="gap-1.5 text-xs">
                    {uploadingCustomMusic ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Upload className="w-3.5 h-3.5" />
                    )}
                    {customMusicUrl ? "Replace Custom Music" : "Upload Custom Background Music (MP3/WAV/OGG/M4A)"}
                  </span>
                </Button>
                <input
                  type="file"
                  accept=".mp3,.wav,.ogg,.m4a,.aac,.webm,audio/*"
                  className="hidden"
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    if (!file) return;
                    setUploadingCustomMusic(true);
                    try {
                      const url = await uploadLiveQuizMedia(file, "audio");
                      setCustomMusicUrl(url);
                      setCustomMusicName(file.name);
                      setMusicTrack("custom");
                      setMusicEnabled(true);
                      toast.success(`Custom background track "${file.name}" uploaded!`);
                    } catch (err) {
                      toast.error(err instanceof Error ? err.message : "Failed to upload background music");
                    } finally {
                      setUploadingCustomMusic(false);
                    }
                  }}
                />
              </label>

              {customMusicUrl && (
                <>
                  <span className="text-xs font-medium text-emerald-600 dark:text-emerald-400 truncate max-w-[200px]">
                    ♪ {customMusicName || "Custom track ready"}
                  </span>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="h-8 text-xs text-destructive"
                    onClick={() => {
                      setCustomMusicUrl(null);
                      setCustomMusicName(null);
                      if (musicTrack === "custom") setMusicTrack("competitive_pulse");
                    }}
                  >
                    <X className="w-3.5 h-3.5 mr-1" /> Remove
                  </Button>
                </>
              )}
            </div>

            <div className="flex items-center gap-3">
              {customMusicUrl && (
                <audio controls src={customMusicUrl} className="h-8 w-52 max-w-full" />
              )}
              <div className="flex items-center gap-1.5 text-xs">
                <Label className="text-xs whitespace-nowrap">Music Vol:</Label>
                <Input
                  type="number"
                  min={5}
                  max={100}
                  step={5}
                  value={Math.round(musicVolume * 100)}
                  onChange={(e) =>
                    setMusicVolume(Math.min(1, Math.max(0.05, (Number(e.target.value) || 35) / 100)))
                  }
                  className="h-8 w-16 text-xs"
                />
                <span className="text-muted-foreground">%</span>
              </div>
            </div>
          </div>
        </Card>

        {/* Questions Builder */}
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-xl font-bold">
              Questions ({questions.length})
            </h2>
            <Button
              type="button"
              onClick={() =>
                setQuestions((prev) => [
                  ...prev,
                  makeBlankQuestion(defaultDuration, correctPoints),
                ])
              }
            >
              <Plus className="w-4 h-4 mr-1.5" /> Add Question
            </Button>
          </div>

          {questions.map((q, qIdx) => {
            const isRecording = recordingQuestionId === q.id;
            const isUploadingAudio = uploadingMediaFor === `${q.id}:audio`;
            const isUploadingImg = uploadingMediaFor === `${q.id}:image`;

            return (
              <Card key={q.id} className="p-5 sm:p-6 space-y-5 border-l-4 border-l-primary">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Badge className="font-bold">Question {qIdx + 1}</Badge>
                    <Select
                      value={q.question_format}
                      onValueChange={(v) =>
                        handleFormatChange(qIdx, v as LiveQuizFormat)
                      }
                    >
                      <SelectTrigger className="h-8 w-44 text-xs">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="mcq">Multiple Choice (MCQ)</SelectItem>
                        <SelectItem value="true_false">True / False</SelectItem>
                        <SelectItem value="multiple_response">
                          Multiple Response
                        </SelectItem>
                        <SelectItem value="short_answer">Short Answer</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="flex items-center gap-2">
                    <div className="flex items-center gap-1.5 text-xs">
                      <span className="text-muted-foreground">Sec:</span>
                      <Input
                        type="number"
                        min={5}
                        max={300}
                        className="h-8 w-20 text-xs"
                        value={q.duration_seconds}
                        onChange={(e) =>
                          updateQuestion(qIdx, {
                            duration_seconds: Number(e.target.value) || 30,
                          })
                        }
                      />
                    </div>
                    {questions.length > 1 && (
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        className="h-8 w-8 text-destructive"
                        onClick={() =>
                          setQuestions((prev) => prev.filter((_, i) => i !== qIdx))
                        }
                      >
                        <Trash2 className="w-4 h-4" />
                      </Button>
                    )}
                  </div>
                </div>

                {/* Question Prompt Text */}
                <div className="space-y-1.5">
                  <Label>Question Prompt *</Label>
                  <Textarea
                    rows={2}
                    value={q.question_text}
                    onChange={(e) =>
                      updateQuestion(qIdx, { question_text: e.target.value })
                    }
                    placeholder="Enter text question (e.g., Identify this sound clip or answer the question)..."
                  />
                </div>

                {/* Optional Audio Sound Quiz & Optional Image */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 rounded-xl border bg-muted/30 p-4">
                  {/* Audio Sound Controls */}
                  <div className="space-y-2.5">
                    <Label className="text-xs font-bold flex items-center gap-1.5">
                      <Headphones className="w-4 h-4 text-emerald-500" /> Optional Audio Sound Clip / TTS
                    </Label>
                    <div className="flex flex-wrap gap-2">
                      <label className="cursor-pointer">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          asChild
                          disabled={isUploadingAudio}
                        >
                          <span className="text-xs gap-1.5">
                            {isUploadingAudio ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Upload className="w-3.5 h-3.5" />
                            )}
                            Upload Audio
                          </span>
                        </Button>
                        <input
                          type="file"
                          accept="audio/*"
                          className="hidden"
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            if (f) handleUploadMedia(qIdx, f, "audio");
                          }}
                        />
                      </label>

                      <Button
                        type="button"
                        size="sm"
                        variant={isRecording ? "destructive" : "outline"}
                        className="text-xs gap-1.5"
                        onClick={() => handleToggleMicRecord(qIdx)}
                      >
                        {isRecording ? (
                          <>
                            <Square className="w-3.5 h-3.5 fill-current" /> Stop Mic
                          </>
                        ) : (
                          <>
                            <Mic className="w-3.5 h-3.5" /> Record Sound
                          </>
                        )}
                      </Button>

                      {q.audio_url && (
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          className="text-xs text-destructive"
                          onClick={() => updateQuestion(qIdx, { audio_url: "" })}
                        >
                          <X className="w-3.5 h-3.5 mr-1" /> Remove
                        </Button>
                      )}
                    </div>

                    {q.audio_url && (
                      <audio controls src={q.audio_url} className="w-full h-9" />
                    )}

                    <div className="flex items-center gap-2">
                      <Volume2 className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
                      <Input
                        className="h-8 text-xs"
                        value={q.tts_prompt}
                        onChange={(e) =>
                          updateQuestion(qIdx, { tts_prompt: e.target.value })
                        }
                        placeholder="Optional spoken TTS clue (auto-read when question starts)"
                      />
                    </div>
                  </div>

                  {/* Optional Image Controls */}
                  <div className="space-y-2.5">
                    <Label className="text-xs font-bold flex items-center gap-1.5">
                      <ImageIcon className="w-4 h-4 text-sky-500" /> Optional Diagram / Image
                    </Label>
                    <div className="flex flex-wrap gap-2">
                      <label className="cursor-pointer">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          asChild
                          disabled={isUploadingImg}
                        >
                          <span className="text-xs gap-1.5">
                            {isUploadingImg ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Upload className="w-3.5 h-3.5" />
                            )}
                            Upload Image
                          </span>
                        </Button>
                        <input
                          type="file"
                          accept="image/*"
                          className="hidden"
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            if (f) handleUploadMedia(qIdx, f, "image");
                          }}
                        />
                      </label>
                      {q.image_url && (
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          className="text-xs text-destructive"
                          onClick={() => updateQuestion(qIdx, { image_url: "" })}
                        >
                          <X className="w-3.5 h-3.5 mr-1" /> Remove
                        </Button>
                      )}
                    </div>
                    <Input
                      className="h-8 text-xs"
                      value={q.image_url}
                      onChange={(e) =>
                        updateQuestion(qIdx, { image_url: e.target.value })
                      }
                      placeholder="Or paste optional image URL..."
                    />
                    {q.image_url && (
                      <img
                        src={q.image_url}
                        alt="Preview"
                        className="max-h-24 rounded-lg border object-contain"
                      />
                    )}
                  </div>
                </div>

                {/* Format-specific Answer Builder */}
                {q.question_format === "short_answer" ? (
                  <div className="space-y-1.5">
                    <Label>Accepted Answers (comma-separated) *</Label>
                    <Input
                      value={q.accepted_answers_text}
                      onChange={(e) =>
                        updateQuestion(qIdx, {
                          accepted_answers_text: e.target.value,
                        })
                      }
                      placeholder="e.g., mitochondria, mitochondrion"
                    />
                  </div>
                ) : (
                  <div className="space-y-2">
                    <Label>
                      {q.question_format === "multiple_response"
                        ? "Answer Options (check all correct options) *"
                        : "Answer Options (select the correct option) *"}
                    </Label>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {q.options.map((opt, oIdx) => {
                        const checked =
                          q.question_format === "multiple_response"
                            ? q.correct_indices.includes(oIdx)
                            : q.correct_answer === oIdx;

                        return (
                          <div
                            key={oIdx}
                            className={`flex items-center gap-2 rounded-lg border p-2 ${
                              checked
                                ? "border-emerald-500/60 bg-emerald-500/5"
                                : ""
                            }`}
                          >
                            <input
                              type={
                                q.question_format === "multiple_response"
                                  ? "checkbox"
                                  : "radio"
                              }
                              name={`correct-${q.id}`}
                              checked={checked}
                              onChange={() => {
                                if (q.question_format === "multiple_response") {
                                  const next = checked
                                    ? q.correct_indices.filter((i) => i !== oIdx)
                                    : [...q.correct_indices, oIdx];
                                  updateQuestion(qIdx, { correct_indices: next });
                                } else {
                                  updateQuestion(qIdx, {
                                    correct_answer: oIdx,
                                    correct_indices: [oIdx],
                                  });
                                }
                              }}
                              className="w-4 h-4 accent-emerald-600 cursor-pointer shrink-0"
                            />
                            <Input
                              value={opt}
                              disabled={q.question_format === "true_false"}
                              onChange={(e) => {
                                const next = [...q.options];
                                next[oIdx] = e.target.value;
                                updateQuestion(qIdx, { options: next });
                              }}
                              placeholder={`Option ${String.fromCharCode(65 + oIdx)}`}
                              className="h-9"
                            />
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Explanation */}
                <div className="space-y-1.5">
                  <Label className="text-xs">Answer Explanation (optional, shown on reveal)</Label>
                  <Input
                    value={q.explanation}
                    onChange={(e) =>
                      updateQuestion(qIdx, { explanation: e.target.value })
                    }
                    placeholder="Why is this answer correct?"
                  />
                </div>
              </Card>
            );
          })}
        </div>

        {error && (
          <Card className="p-4 border-destructive/50 bg-destructive/10 text-destructive text-sm font-medium">
            {error}
          </Card>
        )}

        {/* Submit Actions */}
        <div className="flex flex-col sm:flex-row gap-3 pb-10">
          <Button
            type="button"
            size="lg"
            disabled={loading}
            onClick={handleCreateQuiz}
            className="flex-1 font-bold bg-gradient-to-r from-indigo-600 to-purple-600 hover:from-indigo-700 hover:to-purple-700 text-white"
          >
            {loading ? (
              <>
                <Loader2 className="w-4 h-4 mr-2 animate-spin" /> Creating Live Room...
              </>
            ) : (
              `Create & Open Lobby (${questions.length} Question${questions.length === 1 ? "" : "s"})`
            )}
          </Button>
          <Button
            type="button"
            size="lg"
            variant="outline"
            onClick={() => navigate("/live-quiz")}
          >
            Cancel
          </Button>
        </div>
      </div>

      {/* AI Generation Modal */}
      {showAIModal && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 z-50">
          <Card className="w-full max-w-md p-6 space-y-5 shadow-2xl">
            <div className="flex items-center justify-between">
              <h2 className="text-xl font-bold flex items-center gap-2">
                <Zap className="w-5 h-5 text-amber-500" /> AI Question Generator
              </h2>
              <Button
                size="icon"
                variant="ghost"
                onClick={() => setShowAIModal(false)}
              >
                <X className="w-4 h-4" />
              </Button>
            </div>

            <div className="space-y-4">
              <div className="space-y-1.5">
                <Label>Topic *</Label>
                <Input
                  value={aiTopic}
                  onChange={(e) => setAiTopic(e.target.value)}
                  placeholder="e.g., Cardiac Auscultation, Organic Chemistry, Physics Waves"
                />
              </div>
              <div className="space-y-1.5">
                <Label>Number of Questions</Label>
                <Select value={aiCount} onValueChange={setAiCount}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {["3", "5", "10", "15", "20"].map((n) => (
                      <SelectItem key={n} value={n}>
                        {n} questions
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>Difficulty</Label>
                <div className="grid grid-cols-3 gap-2">
                  {(["easy", "medium", "hard"] as const).map((lvl) => (
                    <Button
                      key={lvl}
                      type="button"
                      variant={aiDifficulty === lvl ? "default" : "outline"}
                      className="capitalize"
                      onClick={() => setAiDifficulty(lvl)}
                    >
                      {lvl}
                    </Button>
                  ))}
                </div>
              </div>
            </div>

            <div className="flex gap-2">
              <Button
                className="flex-1 font-bold"
                disabled={aiLoading || !aiTopic.trim()}
                onClick={handleGenerateAI}
              >
                {aiLoading ? "Generating..." : "Generate Questions"}
              </Button>
              <Button variant="outline" onClick={() => setShowAIModal(false)}>
                Cancel
              </Button>
            </div>
          </Card>
        </div>
      )}
    </div>
  );
};
