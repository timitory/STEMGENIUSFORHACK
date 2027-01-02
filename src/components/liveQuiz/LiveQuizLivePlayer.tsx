import { useEffect, useMemo, useRef, useState } from "react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Slider } from "@/components/ui/slider";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import {
  AlertTriangle,
  Award,
  CheckCircle2,
  Clock,
  Crown,
  Eye,
  Flame,
  Headphones,
  Lightbulb,
  Maximize2,
  Pause,
  Play,
  Plus,
  RotateCcw,
  SkipForward,
  Sparkles,
  Trophy,
  Users,
  Volume2,
  VolumeX,
  XCircle,
} from "lucide-react";
import type { ArenaQuestionDistribution } from "@/types/clinicalArena";
import { ArenaDistributionChart } from "@/components/clinical/arena/ArenaDistributionChart";
import {
  getDeterministicOptionIndices,
  speakQuizPrompt,
  stopQuizSpeech,
  type LiveQuizParticipant,
  type LiveQuizQuestion,
  type LiveQuizRoom,
} from "@/lib/liveQuizService";
import { clinicalArenaAudio } from "@/lib/clinicalArenaAudio";

interface LiveQuizLivePlayerProps {
  quiz: LiveQuizRoom;
  question: LiveQuizQuestion;
  questionIndex: number;
  totalQuestions: number;
  participants: LiveQuizParticipant[];
  currentUserId: string | null;
  isHost: boolean;
  serverOffsetMs: number;
  distribution: ArenaQuestionDistribution | null;
  mySubmittedResult: {
    submitted: boolean;
    response_time_ms: number;
    is_correct: boolean | null;
    points_earned: number | null;
  } | null;
  isMuted: boolean;
  volume: number;
  reducedMotion: boolean;
  onToggleMute: () => void;
  onChangeVolume: (val: number) => void;
  onToggleReducedMotion: () => void;
  onSubmitAnswer: (payload: {
    selectedIndex?: number;
    selectedIndices?: number[];
    text?: string;
    elapsed_ms?: number;
  }) => Promise<void>;
  onHostAction: (
    action:
      | "reveal_stage"
      | "start_transition"
      | "activate_question"
      | "pause"
      | "resume"
      | "extend_timer"
      | "complete",
    payload?: Record<string, unknown>
  ) => Promise<void>;
  onExit: () => void;
}

const TILE_STYLES = [
  { shape: "▲", letter: "A", bg: "bg-rose-600 hover:bg-rose-700 border-rose-500/70" },
  { shape: "◆", letter: "B", bg: "bg-sky-600 hover:bg-sky-700 border-sky-500/70" },
  { shape: "●", letter: "C", bg: "bg-amber-600 hover:bg-amber-700 border-amber-500/70" },
  { shape: "■", letter: "D", bg: "bg-emerald-600 hover:bg-emerald-700 border-emerald-500/70" },
  { shape: "★", letter: "E", bg: "bg-violet-600 hover:bg-violet-700 border-violet-500/70" },
  { shape: "✚", letter: "F", bg: "bg-cyan-600 hover:bg-cyan-700 border-cyan-500/70" },
];

export function LiveQuizLivePlayer({
  quiz,
  question,
  questionIndex,
  totalQuestions,
  participants,
  currentUserId,
  isHost,
  serverOffsetMs,
  distribution,
  mySubmittedResult,
  isMuted,
  volume,
  reducedMotion,
  onToggleMute,
  onChangeVolume,
  onToggleReducedMotion,
  onSubmitAnswer,
  onHostAction,
  onExit,
}: LiveQuizLivePlayerProps) {
  const [selectedIdx, setSelectedIdx] = useState<number | null>(null);
  const [selectedMulti, setSelectedMulti] = useState<number[]>([]);
  const [shortText, setShortText] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [timeLeftSec, setTimeLeftSec] = useState<number>(
    question.duration_seconds || quiz.time_per_question || 30
  );
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [audioPlaying, setAudioPlaying] = useState(false);
  const [audioBlocked, setAudioBlocked] = useState(false);
  const [audioProgress, setAudioProgress] = useState(0);
  const [isSpeakingTts, setIsSpeakingTts] = useState(false);

  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const lastWarnedQuestionRef = useRef<string | null>(null);
  const lastExpiredQuestionRef = useRef<string | null>(null);
  const mutedRef = useRef(isMuted);
  const volumeRef = useRef(volume);
  const duckSpeechRef = useRef(Boolean(quiz.audio_settings?.duck_during_speech));

  useEffect(() => {
    mutedRef.current = isMuted;
    volumeRef.current = volume;
    duckSpeechRef.current = Boolean(quiz.audio_settings?.duck_during_speech);
  }, [isMuted, volume, quiz.audio_settings?.duck_during_speech]);

  const totalDur = Math.max(5, question.duration_seconds || quiz.time_per_question || 30);
  const isPaused = quiz.phase === "paused";
  const isReveal = quiz.phase === "reveal" || quiz.answer_revealed;
  const isLockedOut = Boolean(mySubmittedResult?.submitted) || isReveal || isPaused || isHost;

  const nonHostParticipants = useMemo(
    () =>
      participants
        .filter((p) => p.user_id !== quiz.creator_id)
        .sort((a, b) =>
          b.score !== a.score
            ? b.score - a.score
            : a.total_response_time_ms - b.total_response_time_ms
        ),
    [participants, quiz.creator_id]
  );

  const myParticipant = useMemo(
    () => participants.find((p) => p.user_id === currentUserId) ?? null,
    [participants, currentUserId]
  );

  const myRank = useMemo(() => {
    if (!currentUserId) return null;
    const idx = nonHostParticipants.findIndex((p) => p.user_id === currentUserId);
    return idx >= 0 ? idx + 1 : null;
  }, [nonHostParticipants, currentUserId]);

  const optionOrder = useMemo(
    () =>
      getDeterministicOptionIndices(
        `${quiz.id}:${currentUserId ?? "host"}:${question.id}`,
        question.options?.length ?? 0,
        Boolean(quiz.randomize_options) && question.question_format !== "true_false"
      ),
    [quiz.id, currentUserId, question.id, question.options?.length, quiz.randomize_options, question.question_format]
  );

  // Reset per-question UI state and handle audio / TTS auto-playback when question changes
  useEffect(() => {
    setSelectedIdx(null);
    setSelectedMulti([]);
    setShortText("");
    setSubmitting(false);
    setAudioPlaying(false);
    setAudioBlocked(false);
    setAudioProgress(0);
    stopQuizSpeech();
    setIsSpeakingTts(false);

    if (question.audio_url && audioElRef.current && quiz.phase === "question_active") {
      const el = audioElRef.current;
      el.currentTime = 0;
      el.volume = mutedRef.current ? 0 : Math.min(1, Math.max(0.1, volumeRef.current));
      el.play()
        .then(() => {
          setAudioPlaying(true);
          setAudioBlocked(false);
          if (duckSpeechRef.current) {
            clinicalArenaAudio.setDucked(true);
          }
        })
        .catch(() => {
          setAudioBlocked(true);
        });
    } else if (!question.audio_url && question.tts_prompt && quiz.phase === "question_active" && !mutedRef.current) {
      speakQuizPrompt(
        question.tts_prompt,
        () => {
          setIsSpeakingTts(true);
          if (duckSpeechRef.current) {
            clinicalArenaAudio.setDucked(true);
          }
        },
        () => {
          setIsSpeakingTts(false);
          clinicalArenaAudio.setDucked(false);
        }
      );
    }

    return () => {
      stopQuizSpeech();
      clinicalArenaAudio.setDucked(false);
    };
  }, [question.id, question.audio_url, question.tts_prompt, quiz.phase]);

  // Keep audio element volume synced
  useEffect(() => {
    if (audioElRef.current) {
      audioElRef.current.volume = isMuted ? 0 : Math.min(1, Math.max(0, volume));
    }
  }, [isMuted, volume]);

  // 250ms synchronized countdown bar
  useEffect(() => {
    if (quiz.phase === "paused") {
      setTimeLeftSec(quiz.pause_remaining_seconds ?? totalDur);
      return;
    }
    if (quiz.phase === "reveal" || quiz.phase === "completed") {
      setTimeLeftSec(0);
      return;
    }
    const tick = () => {
      if (!quiz.question_ends_at) {
        setTimeLeftSec(totalDur);
        return;
      }
      const serverNow = Date.now() + serverOffsetMs;
      const endsAt = Date.parse(quiz.question_ends_at);
      const sec = Math.max(0, (endsAt - serverNow) / 1000);
      setTimeLeftSec(sec);

      if (sec <= 5 && sec > 0.2 && lastWarnedQuestionRef.current !== question.id) {
        lastWarnedQuestionRef.current = question.id;
        clinicalArenaAudio.playSfx("time_warning", quiz.audio_settings);
      }
      if (sec <= 0.05 && lastExpiredQuestionRef.current !== question.id) {
        lastExpiredQuestionRef.current = question.id;
        clinicalArenaAudio.playSfx("time_up", quiz.audio_settings);
      }
    };
    tick();
    const id = setInterval(tick, 250);
    return () => clearInterval(id);
  }, [quiz.phase, quiz.question_ends_at, quiz.pause_remaining_seconds, serverOffsetMs, totalDur, question.id, quiz.audio_settings]);

  const handlePlaySoundClip = () => {
    const el = audioElRef.current;
    if (!el) return;
    el.currentTime = 0;
    el.volume = isMuted ? 0 : Math.min(1, Math.max(0.2, volume));
    el.play()
      .then(() => {
        setAudioPlaying(true);
        setAudioBlocked(false);
        if (quiz.audio_settings?.duck_during_speech) {
          clinicalArenaAudio.setDucked(true);
        }
      })
      .catch(() => {
        setAudioBlocked(true);
      });
  };

  const handleSpeakTts = () => {
    const textToSpeak = question.tts_prompt || question.question_text;
    speakQuizPrompt(
      textToSpeak,
      () => {
        setIsSpeakingTts(true);
        if (quiz.audio_settings?.duck_during_speech) {
          clinicalArenaAudio.setDucked(true);
        }
      },
      () => {
        setIsSpeakingTts(false);
        clinicalArenaAudio.setDucked(false);
      }
    );
  };

  const getElapsedMs = () => {
    if (!quiz.question_started_at) return 2000;
    const started = Date.parse(quiz.question_started_at);
    const serverNow = Date.now() + serverOffsetMs;
    return Math.max(100, Math.min(totalDur * 1000, Math.round(serverNow - started)));
  };

  const handleSelectSingle = async (canonicalIdx: number) => {
    if (isLockedOut || submitting) return;
    setSelectedIdx(canonicalIdx);
    setSubmitting(true);
    try {
      await onSubmitAnswer({
        selectedIndex: canonicalIdx,
        elapsed_ms: getElapsedMs(),
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleMulti = (canonicalIdx: number) => {
    if (isLockedOut || submitting) return;
    setSelectedMulti((prev) =>
      prev.includes(canonicalIdx)
        ? prev.filter((x) => x !== canonicalIdx)
        : [...prev, canonicalIdx]
    );
  };

  const handleSubmitMulti = async () => {
    if (isLockedOut || submitting || selectedMulti.length === 0) return;
    setSubmitting(true);
    try {
      await onSubmitAnswer({
        selectedIndices: selectedMulti,
        elapsed_ms: getElapsedMs(),
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmitShortAnswer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isLockedOut || submitting || !shortText.trim()) return;
    setSubmitting(true);
    try {
      await onSubmitAnswer({
        text: shortText.trim(),
        elapsed_ms: getElapsedMs(),
      });
    } finally {
      setSubmitting(false);
    }
  };

  const pctTime = Math.max(0, Math.min(100, (timeLeftSec / totalDur) * 100));
  const timerUrgent = timeLeftSec <= 5 && quiz.phase === "question_active";
  const showSkewNotice = Math.abs(serverOffsetMs) > 6000;

  return (
    <div className="max-w-6xl mx-auto px-3 sm:px-6 py-4 sm:py-6 space-y-4">
      {/* Top Kahoot HUD Bar */}
      <Card className="p-3 sm:p-4 bg-card/95 backdrop-blur border-border/70 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <Badge className="bg-primary/15 text-primary border-primary/30 font-bold shrink-0">
              Q{questionIndex + 1} / {totalQuestions}
            </Badge>
            <div className="min-w-0">
              <p className="font-bold text-sm sm:text-base truncate">{quiz.title}</p>
              <p className="text-[11px] text-muted-foreground">
                {quiz.subject || "General STEM"} •{" "}
                <span className="capitalize">
                  {(question.question_format || "mcq").replace(/_/g, " ")}
                </span>
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 sm:gap-3">
            {!isHost && myParticipant && (
              <div className="flex items-center gap-2 bg-muted/60 rounded-full px-3 py-1 text-xs font-semibold">
                {myRank && (
                  <span className="inline-flex items-center gap-1 text-amber-600 dark:text-amber-400">
                    <Crown className="w-3.5 h-3.5" /> #{myRank}
                  </span>
                )}
                <span className="inline-flex items-center gap-1 text-primary">
                  <Trophy className="w-3.5 h-3.5" /> {myParticipant.score} pts
                </span>
                {myParticipant.streak >= 2 && (
                  <span className="inline-flex items-center gap-0.5 text-orange-500">
                    <Flame className="w-3.5 h-3.5 fill-current" /> {myParticipant.streak}
                  </span>
                )}
              </div>
            )}

            <Badge
              variant="outline"
              className={`font-mono text-sm px-3 py-1 gap-1.5 ${
                timerUrgent
                  ? "border-rose-500 text-rose-600 bg-rose-500/10 animate-pulse"
                  : isPaused
                    ? "border-amber-500 text-amber-600 bg-amber-500/10"
                    : ""
              }`}
            >
              <Clock className="w-3.5 h-3.5" />
              {isPaused ? "PAUSED" : `${Math.ceil(timeLeftSec)}s`}
            </Badge>

            <div className="hidden sm:flex items-center gap-2 w-28">
              <Button
                type="button"
                size="icon"
                variant="ghost"
                className="h-8 w-8 shrink-0"
                onClick={onToggleMute}
                title={isMuted ? "Unmute Audio" : "Mute Audio"}
              >
                {isMuted ? (
                  <VolumeX className="w-4 h-4 text-rose-500" />
                ) : (
                  <Volume2 className="w-4 h-4" />
                )}
              </Button>
              <Slider
                value={[isMuted ? 0 : Math.round(volume * 100)]}
                max={100}
                step={5}
                onValueChange={([v]) => onChangeVolume((v ?? 70) / 100)}
                aria-label="Quiz volume"
              />
            </div>

            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="sm:hidden h-8 w-8 p-0"
              onClick={onToggleMute}
            >
              {isMuted ? <VolumeX className="w-4 h-4 text-rose-500" /> : <Volume2 className="w-4 h-4" />}
            </Button>

            <Button
              type="button"
              size="sm"
              variant={reducedMotion ? "secondary" : "ghost"}
              onClick={onToggleReducedMotion}
              className="text-xs hidden md:inline-flex"
            >
              {reducedMotion ? "Motion: Low" : "Motion: Full"}
            </Button>

            <Button type="button" size="sm" variant="outline" onClick={onExit}>
              Exit
            </Button>
          </div>
        </div>

        {/* Countdown Progress Bar */}
        <div className="w-full h-2 rounded-full bg-muted overflow-hidden mt-3">
          <div
            className={`h-full transition-all duration-200 ${
              timerUrgent
                ? "bg-rose-500"
                : isPaused
                  ? "bg-amber-500"
                  : "bg-gradient-to-r from-indigo-500 via-purple-500 to-pink-500"
            }`}
            style={{ width: `${pctTime}%` }}
          />
        </div>

        {showSkewNotice && (
          <p className="mt-2 text-[11px] text-amber-600 dark:text-amber-400 flex items-center gap-1">
            <AlertTriangle className="w-3.5 h-3.5" />
            Synchronized with quiz server clock ({Math.round(serverOffsetMs / 1000)}s drift corrected).
          </p>
        )}
      </Card>

      {/* Host Live Control Bar */}
      {isHost && (
        <Card className="p-3 sm:p-4 border-amber-500/40 bg-amber-500/5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-semibold">
              <Badge className="bg-amber-500 text-white">HOST CONTROL</Badge>
              <span className="inline-flex items-center gap-1 text-muted-foreground">
                <Users className="w-3.5 h-3.5" />
                {distribution?.submitted_count ?? 0} /{" "}
                {distribution?.total_participants ?? nonHostParticipants.length} answered
              </span>
              <span className="text-muted-foreground capitalize">
                • Flow: {quiz.progression_mode.replace(/_/g, " ")}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {quiz.allow_pausing && quiz.phase === "question_active" && (
                <Button size="sm" variant="outline" onClick={() => onHostAction("pause")}>
                  <Pause className="w-3.5 h-3.5 mr-1" /> Pause
                </Button>
              )}
              {quiz.phase === "paused" && (
                <Button size="sm" variant="outline" onClick={() => onHostAction("resume")}>
                  <Play className="w-3.5 h-3.5 mr-1" /> Resume
                </Button>
              )}
              {(quiz.phase === "question_active" || quiz.phase === "paused") && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => onHostAction("extend_timer", { seconds: 15 })}
                >
                  <Plus className="w-3.5 h-3.5 mr-1" /> 15s
                </Button>
              )}
              {quiz.phase !== "reveal" && (
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() =>
                    onHostAction("reveal_stage", {
                      chart_revealed: true,
                      answer_revealed: true,
                      explanation_revealed: true,
                    })
                  }
                >
                  <Eye className="w-3.5 h-3.5 mr-1" /> Reveal Answer
                </Button>
              )}
              {questionIndex + 1 < totalQuestions ? (
                <Button
                  size="sm"
                  className="bg-primary text-primary-foreground"
                  onClick={() => onHostAction("start_transition")}
                >
                  <SkipForward className="w-3.5 h-3.5 mr-1" /> Next Question
                </Button>
              ) : (
                <Button
                  size="sm"
                  className="bg-emerald-600 hover:bg-emerald-700 text-white"
                  onClick={() => onHostAction("complete")}
                >
                  <Award className="w-3.5 h-3.5 mr-1" /> Finish & Podium
                </Button>
              )}
            </div>
          </div>
        </Card>
      )}

      {/* Main Question + Answer Arena Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 sm:gap-6 items-start">
        <div className="lg:col-span-2 space-y-4">
          {/* Question Card (Text-First, Optional Audio Sounds Quiz, Optional Image) */}
          <Card className="p-5 sm:p-8 shadow-md border-border/80 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Badge variant="secondary" className="text-xs font-semibold">
                  {question.points || quiz.scoring_config?.correct_points || 1000} pts
                </Badge>
                {question.audio_url && (
                  <Badge className="bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30 text-xs">
                    <Headphones className="w-3 h-3 mr-1" /> Audio Sound Quiz
                  </Badge>
                )}
              </div>

              {(question.tts_prompt || question.question_text) && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-8 text-xs gap-1.5"
                  onClick={handleSpeakTts}
                >
                  <Volume2 className={`w-3.5 h-3.5 ${isSpeakingTts ? "text-primary animate-pulse" : ""}`} />
                  {isSpeakingTts ? "Speaking..." : "Read Aloud"}
                </Button>
              )}
            </div>

            <h2 className="text-xl sm:text-2xl lg:text-3xl font-extrabold leading-snug text-foreground">
              {question.question_text}
            </h2>

            {/* Optional Audio Sound Player */}
            {question.audio_url && (
              <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-4 space-y-2.5">
                <audio
                  ref={audioElRef}
                  src={question.audio_url}
                  preload="auto"
                  onPlay={() => {
                    setAudioPlaying(true);
                    if (quiz.audio_settings?.duck_during_speech) {
                      clinicalArenaAudio.setDucked(true);
                    }
                  }}
                  onPause={() => {
                    setAudioPlaying(false);
                    clinicalArenaAudio.setDucked(false);
                  }}
                  onEnded={() => {
                    setAudioPlaying(false);
                    setAudioProgress(100);
                    clinicalArenaAudio.setDucked(false);
                  }}
                  onTimeUpdate={(e) => {
                    const el = e.currentTarget;
                    if (el.duration > 0) {
                      setAudioProgress(Math.round((el.currentTime / el.duration) * 100));
                    }
                  }}
                />
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <Button
                      type="button"
                      size="sm"
                      onClick={handlePlaySoundClip}
                      className={`gap-2 ${
                        audioBlocked
                          ? "bg-amber-500 hover:bg-amber-600 text-white animate-pulse"
                          : "bg-emerald-600 hover:bg-emerald-700 text-white"
                      }`}
                    >
                      {audioPlaying ? (
                        <>
                          <RotateCcw className="w-4 h-4" /> Replay Sound
                        </>
                      ) : (
                        <>
                          <Play className="w-4 h-4 fill-current" />{" "}
                          {audioBlocked ? "Tap to Play Audio Question" : "Play Audio Clip"}
                        </>
                      )}
                    </Button>
                    <span className="text-xs font-medium text-muted-foreground">
                      {audioPlaying ? "Playing question sound..." : "Listen carefully & pick the answer"}
                    </span>
                  </div>
                </div>
                <div className="w-full h-1.5 rounded-full bg-emerald-500/20 overflow-hidden">
                  <div
                    className="h-full bg-emerald-500 transition-all duration-150"
                    style={{ width: `${audioProgress}%` }}
                  />
                </div>
              </div>
            )}

            {/* Optional Image Container (Never Compulsory) */}
            {question.image_url && (
              <div className="relative group rounded-xl overflow-hidden border bg-muted/40 max-h-72 flex items-center justify-center">
                <img
                  src={question.image_url}
                  alt="Question diagram"
                  className="max-h-72 w-auto object-contain cursor-zoom-in"
                  onClick={() => setLightboxOpen(true)}
                />
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  className="absolute bottom-2 right-2 h-8 text-xs opacity-90"
                  onClick={() => setLightboxOpen(true)}
                >
                  <Maximize2 className="w-3.5 h-3.5 mr-1" /> Zoom
                </Button>
              </div>
            )}
          </Card>

          {/* Answer Controls */}
          {question.question_format === "short_answer" ? (
            <Card className="p-5 sm:p-6">
              <form onSubmit={handleSubmitShortAnswer} className="space-y-3">
                <label className="text-sm font-semibold block">
                  Type Your Answer
                </label>
                <div className="flex flex-col sm:flex-row gap-2">
                  <Input
                    value={shortText}
                    onChange={(e) => setShortText(e.target.value)}
                    disabled={isLockedOut || submitting}
                    placeholder="Enter concise answer..."
                    className="text-base h-12"
                  />
                  <Button
                    type="submit"
                    disabled={isLockedOut || submitting || !shortText.trim()}
                    className="h-12 px-6 font-bold"
                  >
                    {mySubmittedResult?.submitted
                      ? "Locked In ✓"
                      : submitting
                        ? "Sending..."
                        : "Submit Answer"}
                  </Button>
                </div>
                {isReveal && question.accepted_answers?.length ? (
                  <p className="text-sm font-semibold text-emerald-600 dark:text-emerald-400">
                    Accepted Answer(s): {question.accepted_answers.join(" / ")}
                  </p>
                ) : null}
              </form>
            </Card>
          ) : question.question_format === "multiple_response" ? (
            <div className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {optionOrder.map((canonicalIdx, displayIdx) => {
                  const text = question.options?.[canonicalIdx] ?? "";
                  const style = TILE_STYLES[displayIdx % TILE_STYLES.length];
                  const isChosen = selectedMulti.includes(canonicalIdx);
                  const isCorrectOpt =
                    isReveal && Boolean(question.correct_indices?.includes(canonicalIdx));

                  return (
                    <button
                      key={canonicalIdx}
                      type="button"
                      disabled={isLockedOut}
                      onClick={() => handleToggleMulti(canonicalIdx)}
                      className={`relative rounded-xl border-2 p-4 sm:p-5 text-left text-white font-bold transition-all shadow-md flex items-center gap-3 ${
                        style.bg
                      } ${isChosen ? "ring-4 ring-white scale-[1.01]" : "opacity-95"} ${
                        isReveal
                          ? isCorrectOpt
                            ? "ring-4 ring-emerald-300 brightness-110"
                            : "opacity-45"
                          : ""
                      }`}
                    >
                      <span className="w-9 h-9 rounded-lg bg-black/25 flex items-center justify-center text-lg shrink-0">
                        {style.shape}
                      </span>
                      <span className="flex-1 text-sm sm:text-base">{text}</span>
                      {isChosen && !isReveal && (
                        <CheckCircle2 className="w-5 h-5 shrink-0" />
                      )}
                      {isReveal && isCorrectOpt && (
                        <CheckCircle2 className="w-5 h-5 text-emerald-200 shrink-0" />
                      )}
                    </button>
                  );
                })}
              </div>
              {!isLockedOut && (
                <Button
                  type="button"
                  size="lg"
                  disabled={selectedMulti.length === 0 || submitting}
                  onClick={handleSubmitMulti}
                  className="w-full font-bold"
                >
                  {submitting
                    ? "Submitting..."
                    : `Lock In Selected Options (${selectedMulti.length})`}
                </Button>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {optionOrder.map((canonicalIdx, displayIdx) => {
                const text = question.options?.[canonicalIdx] ?? "";
                const style = TILE_STYLES[displayIdx % TILE_STYLES.length];
                const isChosen = selectedIdx === canonicalIdx;
                const isCorrectOpt =
                  isReveal && question.correct_answer === canonicalIdx;
                const isWrongChosen = isReveal && isChosen && !isCorrectOpt;

                return (
                  <button
                    key={canonicalIdx}
                    type="button"
                    disabled={isLockedOut || submitting}
                    onClick={() => handleSelectSingle(canonicalIdx)}
                    className={`relative rounded-xl border-2 p-4 sm:p-5 text-left text-white font-bold transition-all shadow-md flex items-center gap-3 ${
                      style.bg
                    } ${isChosen && !isReveal ? "ring-4 ring-white scale-[1.01]" : ""} ${
                      isReveal
                        ? isCorrectOpt
                          ? "ring-4 ring-emerald-300 brightness-110"
                          : isWrongChosen
                            ? "ring-4 ring-rose-300 opacity-75"
                            : "opacity-45"
                        : isLockedOut && !isChosen
                          ? "opacity-60 cursor-not-allowed"
                          : ""
                    }`}
                  >
                    <span className="w-9 h-9 rounded-lg bg-black/25 flex items-center justify-center text-base font-black shrink-0">
                      {style.shape}
                    </span>
                    <span className="flex-1 text-sm sm:text-base">{text}</span>
                    {isReveal && isCorrectOpt && (
                      <CheckCircle2 className="w-5 h-5 text-emerald-200 shrink-0" />
                    )}
                    {isReveal && isWrongChosen && (
                      <XCircle className="w-5 h-5 text-rose-200 shrink-0" />
                    )}
                  </button>
                );
              })}
            </div>
          )}

          {/* Post-Submission Feedback Banner */}
          {mySubmittedResult?.submitted && !isHost && (
            <Card
              className={`p-4 border ${
                mySubmittedResult.is_correct === true
                  ? "border-emerald-500/40 bg-emerald-500/10"
                  : mySubmittedResult.is_correct === false
                    ? "border-rose-500/40 bg-rose-500/10"
                    : "border-primary/40 bg-primary/5"
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 font-semibold text-sm">
                  {mySubmittedResult.is_correct === true ? (
                    <>
                      <CheckCircle2 className="w-5 h-5 text-emerald-500" />
                      <span className="text-emerald-700 dark:text-emerald-300">
                        Correct! Awesome speed!
                      </span>
                    </>
                  ) : mySubmittedResult.is_correct === false ? (
                    <>
                      <XCircle className="w-5 h-5 text-rose-500" />
                      <span className="text-rose-700 dark:text-rose-300">
                        Not quite—check the explanation below!
                      </span>
                    </>
                  ) : (
                    <>
                      <Sparkles className="w-5 h-5 text-primary" />
                      <span>Answer locked in! Waiting for reveal...</span>
                    </>
                  )}
                </div>
                <div className="flex items-center gap-3 text-xs font-bold">
                  <span className="text-muted-foreground">
                    {(mySubmittedResult.response_time_ms / 1000).toFixed(2)}s
                  </span>
                  {mySubmittedResult.points_earned !== null && (
                    <Badge className="bg-amber-500 text-white">
                      +{mySubmittedResult.points_earned} pts
                    </Badge>
                  )}
                </div>
              </div>
            </Card>
          )}

          {/* Explanation Banner on Reveal */}
          {isReveal && question.explanation && (
            <Card className="p-4 sm:p-5 border-indigo-500/30 bg-indigo-500/5 space-y-1.5">
              <div className="flex items-center gap-2 text-indigo-600 dark:text-indigo-400 font-bold text-sm">
                <Lightbulb className="w-4 h-4" /> Explanation
              </div>
              <p className="text-sm text-foreground/90 leading-relaxed">
                {question.explanation}
              </p>
            </Card>
          )}
        </div>

        {/* Right Rail: Response Distribution + Live Mini Leaderboard */}
        <div className="space-y-4">
          <ArenaDistributionChart
            options={question.options || []}
            distribution={distribution}
            correctIndex={question.correct_answer}
            answerRevealed={isReveal}
          />

          {quiz.leaderboard_mode !== "none" && (
            <Card className="p-4 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 font-bold text-sm">
                  <Trophy className="w-4 h-4 text-amber-500" />
                  Live Standings
                </div>
                <Badge variant="outline" className="text-[11px]">
                  {nonHostParticipants.length} Players
                </Badge>
              </div>

              {nonHostParticipants.length === 0 ? (
                <p className="text-xs text-muted-foreground py-2">
                  Scores appear as players join and answer.
                </p>
              ) : (
                <div className="space-y-2">
                  {nonHostParticipants.slice(0, 6).map((p, idx) => {
                    const isMe = p.user_id === currentUserId;
                    return (
                      <div
                        key={p.id}
                        className={`flex items-center justify-between rounded-lg px-2.5 py-2 text-xs ${
                          isMe
                            ? "bg-primary/10 border border-primary/40 font-bold"
                            : "bg-muted/40"
                        }`}
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className={`w-5 h-5 rounded-full flex items-center justify-center text-[11px] font-bold shrink-0 ${
                              idx === 0
                                ? "bg-amber-400 text-slate-950"
                                : idx === 1
                                  ? "bg-slate-300 text-slate-900"
                                  : idx === 2
                                    ? "bg-amber-700 text-white"
                                    : "bg-muted text-muted-foreground"
                            }`}
                          >
                            {idx + 1}
                          </span>
                          <span className="truncate">{p.username}</span>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          {p.streak >= 2 && (
                            <span className="text-orange-500 font-bold inline-flex items-center">
                              <Flame className="w-3 h-3 fill-current" />
                              {p.streak}
                            </span>
                          )}
                          <span className="font-bold tabular-nums">{p.score}</span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </Card>
          )}
        </div>
      </div>

      {/* Optional Image Lightbox */}
      <Dialog open={lightboxOpen} onOpenChange={setLightboxOpen}>
        <DialogContent className="max-w-4xl p-2 bg-black/95 border-white/10">
          {question.image_url && (
            <img
              src={question.image_url}
              alt="Question visual zoom"
              className="w-full max-h-[82vh] object-contain mx-auto rounded-lg"
            />
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
