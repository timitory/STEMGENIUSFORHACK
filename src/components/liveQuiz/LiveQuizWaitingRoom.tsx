import { useEffect, useState } from "react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Check,
  CheckCircle2,
  Copy,
  Headphones,
  Image as ImageIcon,
  Lock,
  Music,
  Play,
  Share2,
  Shield,
  Sparkles,
  Unlock,
  UserX,
  Users,
  Volume2,
  VolumeX,
  Wifi,
  WifiOff,
  Zap,
} from "lucide-react";
import type {
  LiveQuizParticipant,
  LiveQuizQuestion,
  LiveQuizRoom,
} from "@/lib/liveQuizService";
import { clinicalArenaAudio } from "@/lib/clinicalArenaAudio";
import { toast } from "sonner";

interface LiveQuizWaitingRoomProps {
  quiz: LiveQuizRoom;
  questions: LiveQuizQuestion[];
  participants: LiveQuizParticipant[];
  currentUserId: string | null;
  isHost: boolean;
  isMuted: boolean;
  onToggleMute: () => void;
  onToggleReady: (ready: boolean) => void;
  onHostAction: (action: "start_countdown" | "toggle_lock" | "kick_participant", payload?: Record<string, unknown>) => Promise<void>;
  onLeave: () => void;
}

export function LiveQuizWaitingRoom({
  quiz,
  questions,
  participants,
  currentUserId,
  isHost,
  isMuted,
  onToggleMute,
  onToggleReady,
  onHostAction,
  onLeave,
}: LiveQuizWaitingRoomProps) {
  const [copiedPin, setCopiedPin] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [audioUnlocked, setAudioUnlocked] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);

  const me = participants.find((p) => p.user_id === currentUserId);
  const nonHostParticipants = participants.filter((p) => p.user_id !== quiz.creator_id);
  const readyCount = nonHostParticipants.filter((p) => p.is_ready).length;
  const audioQuestionCount = questions.filter((q) => Boolean(q.audio_url || q.tts_prompt)).length;
  const imageQuestionCount = questions.filter((q) => Boolean(q.image_url)).length;

  useEffect(() => {
    const musicSettings = quiz.audio_settings;
    if (musicSettings?.music_enabled && musicSettings?.play_in_lobby && !isMuted) {
      clinicalArenaAudio.syncBackgroundMusic(musicSettings, "lobby");
    }
    return () => {
      // Stage changes are managed by the parent controller
    };
  }, [quiz.audio_settings, isMuted]);

  const handleCopyPin = async () => {
    await navigator.clipboard.writeText(quiz.invite_code);
    setCopiedPin(true);
    toast.success(`Game PIN ${quiz.invite_code} copied`);
    setTimeout(() => setCopiedPin(false), 2000);
  };

  const handleCopyLink = async () => {
    const joinUrl = `${window.location.origin}/live-quiz?pin=${quiz.invite_code}`;
    await navigator.clipboard.writeText(joinUrl);
    setCopiedLink(true);
    toast.success("Join link copied to clipboard");
    setTimeout(() => setCopiedLink(false), 2000);
  };

  const handleTestAudio = () => {
    const ok = clinicalArenaAudio.unlock();
    clinicalArenaAudio.setUserMuted(false);
    if (isMuted) onToggleMute();
    clinicalArenaAudio.playSfx("starting_bell", quiz.audio_settings);
    if (quiz.audio_settings?.music_enabled && quiz.audio_settings?.play_in_lobby) {
      clinicalArenaAudio.syncBackgroundMusic(quiz.audio_settings, "lobby");
    }
    setAudioUnlocked(ok);
    toast.success("Lobby audio & SFX active!");
  };

  const handleHostClick = async (
    action: "start_countdown" | "toggle_lock" | "kick_participant",
    payload?: Record<string, unknown>
  ) => {
    setBusyAction(action);
    try {
      await onHostAction(action, payload);
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <div className="max-w-5xl mx-auto px-4 py-6 sm:py-8 space-y-6">
      {/* Top Hero PIN Banner (Kahoot style) */}
      <Card className="relative overflow-hidden border-primary/30 bg-gradient-to-br from-indigo-950/90 via-slate-900 to-purple-950/90 text-white p-6 sm:p-8 shadow-2xl">
        <div className="relative z-10 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div className="space-y-2.5 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <Badge className="bg-amber-400/20 text-amber-300 border-amber-400/40 font-semibold">
                <Sparkles className="w-3.5 h-3.5 mr-1" /> Live Quiz Lobby
              </Badge>
              {quiz.subject && (
                <Badge className="bg-white/10 text-white/90 border-white/20">
                  {quiz.subject}
                </Badge>
              )}
              {quiz.is_locked && (
                <Badge className="bg-rose-500/20 text-rose-200 border-rose-400/40">
                  <Lock className="w-3 h-3 mr-1" /> Room Locked
                </Badge>
              )}
            </div>

            <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight">
              {quiz.title}
            </h1>
            {quiz.description && (
              <p className="text-sm text-slate-300 max-w-2xl">{quiz.description}</p>
            )}

            <div className="flex flex-wrap items-center gap-2 pt-1 text-xs text-slate-300">
              <span className="px-2.5 py-1 rounded-full bg-white/10 font-medium">
                {quiz.questions_count} Question{quiz.questions_count === 1 ? "" : "s"}
              </span>
              <span className="px-2.5 py-1 rounded-full bg-white/10 font-medium">
                {quiz.time_per_question}s Default Timer
              </span>
              {audioQuestionCount > 0 && (
                <span className="px-2.5 py-1 rounded-full bg-emerald-500/20 text-emerald-200 font-medium inline-flex items-center gap-1">
                  <Headphones className="w-3.5 h-3.5" /> {audioQuestionCount} Audio Question{audioQuestionCount === 1 ? "" : "s"}
                </span>
              )}
              {imageQuestionCount > 0 && (
                <span className="px-2.5 py-1 rounded-full bg-sky-500/20 text-sky-200 font-medium inline-flex items-center gap-1">
                  <ImageIcon className="w-3.5 h-3.5" /> {imageQuestionCount} Image{imageQuestionCount === 1 ? "" : "s"}
                </span>
              )}
            </div>
          </div>

          {/* Shareable PIN Box */}
          <div className="flex flex-col items-stretch sm:items-end gap-3 shrink-0">
            <div className="bg-white/10 backdrop-blur-md border border-white/20 rounded-2xl px-6 py-4 text-center">
              <p className="text-[11px] uppercase tracking-widest text-indigo-200 font-semibold">
                Game PIN
              </p>
              <p className="text-3xl sm:text-4xl font-black tracking-[0.22em] text-amber-300 mt-1 select-all">
                {quiz.invite_code}
              </p>
              <div className="flex items-center justify-center gap-2 mt-3">
                <Button
                  size="sm"
                  variant="secondary"
                  className="h-8 text-xs bg-white/15 hover:bg-white/25 text-white border-0"
                  onClick={handleCopyPin}
                >
                  {copiedPin ? <Check className="w-3.5 h-3.5 mr-1" /> : <Copy className="w-3.5 h-3.5 mr-1" />}
                  {copiedPin ? "Copied" : "Copy PIN"}
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  className="h-8 text-xs bg-white/15 hover:bg-white/25 text-white border-0"
                  onClick={handleCopyLink}
                >
                  {copiedLink ? <Check className="w-3.5 h-3.5 mr-1" /> : <Share2 className="w-3.5 h-3.5 mr-1" />}
                  {copiedLink ? "Link Copied" : "Share Link"}
                </Button>
              </div>
            </div>
          </div>
        </div>
      </Card>

      {/* Audio Unlock & Controls Row */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant={audioUnlocked ? "outline" : "default"}
            size="sm"
            onClick={handleTestAudio}
            className="gap-2"
          >
            {audioQuestionCount > 0 || quiz.audio_settings?.music_enabled ? (
              <Music className="w-4 h-4" />
            ) : (
              <Volume2 className="w-4 h-4" />
            )}
            {audioUnlocked ? "Audio Ready ✓" : "Test & Enable Audio"}
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={onToggleMute}
            className="gap-1.5"
          >
            {isMuted ? <VolumeX className="w-4 h-4 text-rose-500" /> : <Volume2 className="w-4 h-4" />}
            {isMuted ? "Muted" : "Sound On"}
          </Button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!isHost && me && (
            <Button
              type="button"
              variant={me.is_ready ? "outline" : "default"}
              onClick={() => onToggleReady(!me.is_ready)}
              className={
                me.is_ready
                  ? "border-emerald-500 text-emerald-600 dark:text-emerald-400"
                  : "bg-emerald-600 hover:bg-emerald-700 text-white"
              }
            >
              <CheckCircle2 className="w-4 h-4 mr-2" />
              {me.is_ready ? "Ready to Play ✓" : "I'm Ready"}
            </Button>
          )}

          {isHost && (
            <>
              <Button
                type="button"
                variant="outline"
                disabled={busyAction !== null}
                onClick={() => handleHostClick("toggle_lock")}
              >
                {quiz.is_locked ? (
                  <>
                    <Unlock className="w-4 h-4 mr-2" /> Unlock Room
                  </>
                ) : (
                  <>
                    <Lock className="w-4 h-4 mr-2" /> Lock Room
                  </>
                )}
              </Button>
              <Button
                type="button"
                size="lg"
                disabled={busyAction !== null || questions.length === 0}
                onClick={() => handleHostClick("start_countdown")}
                className="bg-gradient-to-r from-emerald-500 to-teal-600 hover:from-emerald-600 hover:to-teal-700 text-white font-bold shadow-lg"
              >
                <Play className="w-4 h-4 mr-2 fill-current" />
                {busyAction === "start_countdown"
                  ? "Starting..."
                  : `Start Live Quiz (${nonHostParticipants.length} player${nonHostParticipants.length === 1 ? "" : "s"})`}
              </Button>
            </>
          )}

          <Button type="button" variant="ghost" onClick={onLeave}>
            Leave
          </Button>
        </div>
      </div>

      {/* Main Content Grid: Players + Quiz Mode Rules */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <Card className="lg:col-span-2 p-5 sm:p-6 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Users className="w-5 h-5 text-primary" />
              <h2 className="text-lg font-bold">
                Players in Waiting Room ({nonHostParticipants.length})
              </h2>
            </div>
            <Badge variant="secondary">
              {readyCount} / {nonHostParticipants.length} Ready
            </Badge>
          </div>

          {nonHostParticipants.length === 0 ? (
            <div className="rounded-xl border border-dashed p-8 text-center text-muted-foreground space-y-2">
              <Users className="w-8 h-8 mx-auto opacity-50" />
              <p className="font-medium text-foreground">
                Waiting for players to join with PIN{" "}
                <span className="font-black text-primary tracking-wider">{quiz.invite_code}</span>
              </p>
              <p className="text-xs">
                {isHost
                  ? "Share the Game PIN or link above. You can start whenever at least one player joins—or test solo right away!"
                  : "Hang tight! The quiz host will launch the countdown soon."}
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {nonHostParticipants.map((p) => {
                const isMe = p.user_id === currentUserId;
                const online = p.connection_status === "connected" && !p.left_at;
                return (
                  <div
                    key={p.id}
                    className={`flex items-center justify-between rounded-xl border p-3 transition-colors ${
                      isMe ? "border-primary/60 bg-primary/5" : "bg-card"
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-10 h-10 rounded-full bg-gradient-to-br from-indigo-500 to-purple-600 text-white font-bold flex items-center justify-center shrink-0">
                        {(p.username || "P").slice(0, 2).toUpperCase()}
                      </div>
                      <div className="min-w-0">
                        <p className="font-semibold text-sm truncate">
                          {p.username} {isMe && <span className="text-xs text-primary">(You)</span>}
                        </p>
                        <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                          {online ? (
                            <Wifi className="w-3 h-3 text-emerald-500" />
                          ) : (
                            <WifiOff className="w-3 h-3 text-amber-500" />
                          )}
                          <span>{p.is_ready ? "Ready" : "Waiting"}</span>
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {p.is_ready && (
                        <CheckCircle2 className="w-4 h-4 text-emerald-500" />
                      )}
                      {isHost && !isMe && (
                        <Button
                          size="icon"
                          variant="ghost"
                          className="h-7 w-7 text-muted-foreground hover:text-destructive"
                          title={`Remove ${p.username}`}
                          onClick={() =>
                            handleHostClick("kick_participant", { user_id: p.user_id })
                          }
                        >
                          <UserX className="w-4 h-4" />
                        </Button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </Card>

        {/* Session Rules & Scoring Summary */}
        <Card className="p-5 sm:p-6 space-y-4">
          <div className="flex items-center gap-2">
            <Shield className="w-5 h-5 text-primary" />
            <h2 className="text-base font-bold">Arena Match Rules</h2>
          </div>

          <div className="space-y-3 text-sm">
            <div className="flex items-center justify-between py-1.5 border-b">
              <span className="text-muted-foreground">Flow Mode</span>
              <span className="font-medium capitalize">
                {quiz.progression_mode.replace(/_/g, " ")}
              </span>
            </div>
            <div className="flex items-center justify-between py-1.5 border-b">
              <span className="text-muted-foreground">Answer Reveal</span>
              <span className="font-medium capitalize">
                {quiz.reveal_answers_mode.replace(/_/g, " ")}
              </span>
            </div>
            <div className="flex items-center justify-between py-1.5 border-b">
              <span className="text-muted-foreground">Response Chart</span>
              <span className="font-medium capitalize">
                {quiz.chart_visibility_mode.replace(/_/g, " ")}
              </span>
            </div>
            <div className="flex items-center justify-between py-1.5 border-b">
              <span className="text-muted-foreground">Base Correct Pts</span>
              <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                +{quiz.scoring_config?.correct_points ?? 1000}
              </span>
            </div>
            <div className="flex items-center justify-between py-1.5 border-b">
              <span className="text-muted-foreground">Max Speed Bonus</span>
              <span className="font-semibold text-amber-600 dark:text-amber-400 inline-flex items-center gap-1">
                <Zap className="w-3.5 h-3.5" /> +{quiz.scoring_config?.speed_bonus_max ?? 500}
              </span>
            </div>
            <div className="flex items-center justify-between py-1.5">
              <span className="text-muted-foreground">Streak Bonus</span>
              <span className="font-semibold text-purple-600 dark:text-purple-400">
                +{quiz.scoring_config?.streak_bonus ?? 100} / streak
              </span>
            </div>
          </div>
        </Card>
      </div>
    </div>
  );
}
