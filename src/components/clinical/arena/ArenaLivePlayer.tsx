import { Component, type ErrorInfo, type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { SpecimenMediaViewer } from "@/components/clinical/SpecimenMediaViewer";
import { Anatomy3DViewer } from "@/components/clinical/Anatomy3DViewer";
import { resolveStationMediaUrl } from "@/lib/clinicalMediaService";
import { ArenaDistributionChart } from "./ArenaDistributionChart";
import { ArenaHostControlPanel } from "./ArenaHostControlPanel";
import { ArenaOscePanel, ArenaVivaPanel } from "./ArenaOsceVivaPanels";
import { clinicalArenaAudio } from "@/lib/clinicalArenaAudio";
import type {
  ArenaOsceAssessment,
  ArenaParticipant,
  ArenaQuestionDistribution,
  ArenaRoom,
  ArenaStation,
  ArenaVivaAssessment,
} from "@/types/clinicalArena";
import {
  AlertTriangle,
  Bone,
  CheckCircle2,
  Clock,
  Crosshair,
  Flame,
  Loader2,
  LogOut,
  MapPin,
  PauseCircle,
  Send,
  Sparkles,
  Trophy,
  Volume2,
  VolumeX,
  XCircle,
} from "lucide-react";

class ArenaVisualErrorBoundary extends Component<
  { fallbackTitle?: string; children: ReactNode },
  { hasError: boolean }
> {
  constructor(props: { fallbackTitle?: string; children: ReactNode }) {
    super(props);
    this.state = { hasError: false };
  }
  static getDerivedStateFromError(): { hasError: boolean } {
    return { hasError: true };
  }
  componentDidCatch(_err: Error, _info: ErrorInfo) {
    // Isolate visual / WebGL crash so live timer & answer controls never blank out
  }
  componentDidUpdate(prevProps: { children: ReactNode }) {
    if (prevProps.children !== this.props.children && this.state.hasError) {
      this.setState({ hasError: false });
    }
  }
  render() {
    if (this.state.hasError) {
      return (
        <div className="p-4 rounded-xl border border-amber-500/40 bg-amber-500/10 text-xs text-amber-200 flex items-center justify-between gap-2">
          <span>{this.props.fallbackTitle || "3D/media viewport paused cleanly — tap Reload Visual."}</span>
          <Button size="sm" variant="outline" onClick={() => this.setState({ hasError: false })} className="h-7 text-xs">
            Reload Visual
          </Button>
        </div>
      );
    }
    return this.props.children;
  }
}

interface ArenaLivePlayerProps {
  room: ArenaRoom;
  stations: ArenaStation[];
  participants: ArenaParticipant[];
  currentUserId: string;
  isHost: boolean;
  serverOffsetMs: number;
  myAnswers: Record<string, Record<string, unknown>>;
  distribution: ArenaQuestionDistribution | null;
  osceAssessments: ArenaOsceAssessment[];
  vivaAssessments: ArenaVivaAssessment[];
  reducedMotion: boolean;
  onToggleReducedMotion: () => void;
  onSubmitAnswer: (
    stationId: string,
    questionIndex: number,
    payload: Record<string, unknown>
  ) => Promise<void>;
  onHostAction: (
    action:
      | "pause"
      | "resume"
      | "extend_timer"
      | "reveal_stage"
      | "activate_question"
      | "start_transition"
      | "toggle_lock"
      | "set_speaker"
      | "complete",
    payload?: Record<string, unknown>
  ) => Promise<void>;
  onRefreshAssessments: () => void;
  onExit: () => void;
  hostBusy?: boolean;
}

const TILE_STYLES = [
  { bg: "bg-rose-600/15 hover:bg-rose-600/25 border-rose-500/40", badge: "bg-rose-500 text-white", shape: "▲", letter: "A" },
  { bg: "bg-sky-600/15 hover:bg-sky-600/25 border-sky-500/40", badge: "bg-sky-500 text-white", shape: "◆", letter: "B" },
  { bg: "bg-amber-600/15 hover:bg-amber-600/25 border-amber-500/40", badge: "bg-amber-500 text-white", shape: "●", letter: "C" },
  { bg: "bg-emerald-600/15 hover:bg-emerald-600/25 border-emerald-500/40", badge: "bg-emerald-500 text-white", shape: "■", letter: "D" },
  { bg: "bg-violet-600/15 hover:bg-violet-600/25 border-violet-500/40", badge: "bg-violet-500 text-white", shape: "★", letter: "E" },
  { bg: "bg-cyan-600/15 hover:bg-cyan-600/25 border-cyan-500/40", badge: "bg-cyan-500 text-white", shape: "✦", letter: "F" },
];

function deterministicHash(seed: string): number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function ArenaLivePlayer({
  room,
  stations,
  participants,
  currentUserId,
  isHost,
  serverOffsetMs,
  myAnswers,
  distribution,
  osceAssessments,
  vivaAssessments,
  reducedMotion,
  onToggleReducedMotion,
  onSubmitAnswer,
  onHostAction,
  onRefreshAssessments,
  onExit,
  hostBusy = false,
}: ArenaLivePlayerProps) {
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [audioMuted, setAudioMuted] = useState(false);
  const [audioVolume, setAudioVolume] = useState(0.7);
  const [submitting, setSubmitting] = useState(false);

  // Candidate draft input states per station
  const [selectedPinId, setSelectedPinId] = useState<string | null>(null);
  const [textDraft, setTextDraft] = useState("");
  const [numericDraft, setNumericDraft] = useState("");
  const [multiDraft, setMultiDraft] = useState<string[]>([]);
  const [matchingDraft, setMatchingDraft] = useState<Record<string, string>>({});
  const [clickCoord, setClickCoord] = useState<{ x: number; y: number } | null>(null);
  const [selected3dStructure, setSelected3dStructure] = useState<{ id: string; name: string } | null>(null);
  const [primaryMediaUrl, setPrimaryMediaUrl] = useState<string>("");

  const warnedQuestionRef = useRef<string | null>(null);
  const expiredQuestionRef = useRef<string | null>(null);
  const revealSfxRef = useRef<string | null>(null);
  const autoAdvancedRef = useRef<string | null>(null);
  const revealPhaseKeyRef = useRef<string | null>(null);
  const revealStartedAtMsRef = useRef<number>(0);

  const safeStations = Array.isArray(stations) ? stations : [];
  const currentIndex = safeStations.length > 0
    ? Math.max(0, Math.min(safeStations.length - 1, room.current_question_index || 0))
    : 0;
  const station = safeStations[currentIndex] || null;
  const myParticipant = participants.find((p) => p.user_id === currentUserId);
  const candidates = useMemo(
    () => participants.filter((p) => p.user_id !== room.host_id && !p.is_removed),
    [participants, room.host_id]
  );

  // Reset local draft & resolve active pin + signed image URL when station changes
  useEffect(() => {
    const activePin =
      (typeof station?.clinical_data?.active_pin_id === "string" && station.clinical_data.active_pin_id) ||
      station?.pins_or_hotspots?.[0]?.id ||
      null;
    setSelectedPinId(activePin);
    setTextDraft("");
    setNumericDraft("");
    setMultiDraft([]);
    setMatchingDraft({});
    setClickCoord(null);
    setSelected3dStructure(null);

    const firstMedia = station?.media?.[0];
    if (!firstMedia) {
      setPrimaryMediaUrl("");
      return;
    }
    let alive = true;
    void resolveStationMediaUrl(firstMedia as any)
      .then((url) => {
        if (alive) setPrimaryMediaUrl(url || firstMedia.public_url || "");
      })
      .catch(() => {
        if (alive) setPrimaryMediaUrl(firstMedia.public_url || "");
      });
    return () => {
      alive = false;
    };
  }, [station?.id]);

  // Live 250ms UI tick for smooth server-synced timer
  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 250);
    return () => clearInterval(id);
  }, []);

  const syncedNowMs = nowMs + serverOffsetMs;
  const endsAtMs = room.question_ends_at ? new Date(room.question_ends_at).getTime() : syncedNowMs;
  const secondsLeft =
    room.phase === "paused"
      ? Math.max(0, room.pause_remaining_seconds ?? 0)
      : room.phase === "reveal" || room.phase === "completed"
      ? 0
      : Math.max(0, Math.ceil((endsAtMs - syncedNowMs) / 1000));

  const stationDuration = station
    ? room.per_question_durations?.[station.id] || station.duration_seconds || room.station_duration_seconds || 45
    : 45;
  const progressPct =
    stationDuration > 0 ? Math.max(0, Math.min(100, (secondsLeft / stationDuration) * 100)) : 0;

  const existingAnswer = station ? myAnswers[station.id] : undefined;
  const hasSubmitted = Boolean(existingAnswer);
  const submittedCount = distribution?.submitted_count ?? 0;

  // Timer SFX triggers
  useEffect(() => {
    if (!station || room.phase !== "question_active") return;
    const key = `${room.id}:${station.id}:${room.question_started_at || ""}`;
    if (secondsLeft > 0 && secondsLeft <= 5 && warnedQuestionRef.current !== key) {
      warnedQuestionRef.current = key;
      clinicalArenaAudio.playSfx("time_warning", room.audio_settings);
    }
    if (secondsLeft <= 0 && endsAtMs > 0 && expiredQuestionRef.current !== key) {
      expiredQuestionRef.current = key;
      clinicalArenaAudio.playSfx("time_up", room.audio_settings);
    }
  }, [secondsLeft, room.phase, room.id, room.question_started_at, room.audio_settings, station, endsAtMs]);

  // Reveal SFX feedback for participant
  useEffect(() => {
    if (!station || !hasSubmitted) return;
    const canSeeResult =
      room.phase === "reveal" && room.answer_revealed;
    if (!canSeeResult) return;

    const rKey = `${station.id}:reveal`;
    if (revealSfxRef.current === rKey) return;
    revealSfxRef.current = rKey;

    if (existingAnswer?.is_correct === true) {
      clinicalArenaAudio.playSfx("correct", room.audio_settings);
    } else if (existingAnswer?.is_correct === false) {
      clinicalArenaAudio.playSfx("incorrect", room.audio_settings);
    }
  }, [room.phase, room.answer_revealed, station, hasSubmitted, existingAnswer, room.audio_settings]);

  // Host automatic progression when auto_timer or all_submitted is active.
  // Evaluated on the 250ms clock tick (no fragile setTimeout cleared by polling re-renders).
  useEffect(() => {
    if (!isHost || !station || hostBusy) return;
    const totalStations = safeStations.length;
    const isLast = currentIndex >= totalStations - 1;

    if (room.phase === "question_active") {
      revealPhaseKeyRef.current = null;
      const shouldRevealOnSubmit =
        room.progression_mode === "all_submitted" &&
        candidates.length > 0 &&
        submittedCount >= candidates.length;
      const shouldTriggerOnTimer =
        room.progression_mode === "auto_timer" &&
        secondsLeft <= 0 &&
        Boolean(room.question_ends_at);

      if (shouldRevealOnSubmit || shouldTriggerOnTimer) {
        const autoKey = `q:${currentIndex}:${room.question_ends_at || ""}:${shouldRevealOnSubmit ? "all" : "timer"}`;
        if (autoAdvancedRef.current === autoKey) return;
        autoAdvancedRef.current = autoKey;

        if (room.reveal_answers_mode === "after_question") {
          void onHostAction("reveal_stage", {
            chart_revealed: room.chart_visibility_mode !== "hidden",
            answer_revealed: true,
            explanation_revealed: true,
          });
        } else if (isLast) {
          void onHostAction("complete");
        } else {
          void onHostAction("start_transition");
        }
      }
    } else if (
      room.phase === "reveal" &&
      (room.progression_mode === "auto_timer" || room.progression_mode === "all_submitted")
    ) {
      const rKey = `rev:${currentIndex}:${room.question_started_at || ""}`;
      if (revealPhaseKeyRef.current !== rKey) {
        revealPhaseKeyRef.current = rKey;
        revealStartedAtMsRef.current = Date.now();
      }
      if (nowMs - revealStartedAtMsRef.current >= 4000) {
        const autoKey = `rev-advance:${rKey}`;
        if (autoAdvancedRef.current === autoKey) return;
        autoAdvancedRef.current = autoKey;
        if (isLast) {
          void onHostAction("complete");
        } else {
          void onHostAction("start_transition");
        }
      }
    } else {
      revealPhaseKeyRef.current = null;
    }
  }, [
    isHost,
    station,
    hostBusy,
    safeStations.length,
    currentIndex,
    room.phase,
    room.progression_mode,
    room.reveal_answers_mode,
    room.chart_visibility_mode,
    room.question_ends_at,
    room.question_started_at,
    candidates.length,
    submittedCount,
    secondsLeft,
    nowMs,
    onHostAction,
  ]);

  // Build possibly-shuffled options while keeping original option index for fair server scoring
  const displayOptions = useMemo(() => {
    if (!Array.isArray(station?.options) || station.options.length === 0) return [];
    const list = station.options.map((text, originalIndex) => ({
      text,
      originalIndex,
    }));
    if (!room.randomize_options || !station.id) return list;
    return [...list].sort(
      (a, b) =>
        deterministicHash(`${currentUserId}:${station.id}:${a.originalIndex}`) -
        deterministicHash(`${currentUserId}:${station.id}:${b.originalIndex}`)
    );
  }, [station?.options, station?.id, room.randomize_options, currentUserId]);

  const correctOptionIndex = useMemo(() => {
    const raw = station?.answer_key?.correct_answer?.selectedIndex;
    return typeof raw === "number" ? raw : null;
  }, [station?.answer_key]);

  const submitPayload = async (payload: Record<string, unknown>) => {
    if (!station || hasSubmitted || room.phase !== "question_active") return;
    setSubmitting(true);
    try {
      await onSubmitAnswer(station.id, currentIndex, payload);
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleMute = () => {
    const next = !audioMuted;
    setAudioMuted(next);
    clinicalArenaAudio.setUserMuted(next);
    if (!next) {
      clinicalArenaAudio.unlock();
      clinicalArenaAudio.syncBackgroundMusic(room.audio_settings, "exam");
    }
  };

  const handleVolumeChange = (val: number) => {
    setAudioVolume(val);
    clinicalArenaAudio.setUserVolume(val);
  };

  const handleImageClickIdentify = (e: React.MouseEvent<HTMLDivElement>) => {
    if (isHost || hasSubmitted || room.phase !== "question_active") return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = Number((((e.clientX - rect.left) / rect.width) * 100).toFixed(2));
    const y = Number((((e.clientY - rect.top) / rect.height) * 100).toFixed(2));
    setClickCoord({ x: Math.max(0, Math.min(100, x)), y: Math.max(0, Math.min(100, y)) });
  };

  if (!station) {
    return (
      <div className="max-w-3xl mx-auto p-6 text-center space-y-3">
        <Loader2 className="w-8 h-8 animate-spin text-primary mx-auto" />
        <p className="text-sm text-muted-foreground">Synchronizing examination stations from server...</p>
      </div>
    );
  }

  const rankedParticipants = [...candidates].sort(
    (a, b) => b.score - a.score || a.total_response_time_ms - b.total_response_time_ms
  );
  const showLeaderboardPanel =
    room.leaderboard_mode === "after_question" ||
    (room.leaderboard_mode === "after_station" && room.phase === "reveal");

  const is3dStation = Boolean(
    station.anatomy_model_key ||
      station.anatomy_asset_key ||
      station.question_format === "anatomy_3d_pin"
  );
  const activePins = Array.isArray(station.pins_or_hotspots) ? station.pins_or_hotspots : [];
  const activeMediaList = Array.isArray(station.media) ? station.media : [];
  const clockSkewWarning = Math.abs(serverOffsetMs) > 5000;

  return (
    <div className="max-w-6xl w-full mx-auto px-3 sm:px-6 py-4 space-y-4">
      {/* Top Arena HUD */}
      <Card className="p-3 sm:p-4 glass-card border-primary/30 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <Badge className="bg-primary/20 text-primary border-primary/40 uppercase text-[10px]">
              {room.arena_mode.replace("_", " ")} ARENA
            </Badge>
            <Badge variant="outline" className="font-mono text-[10px]">
              Station {currentIndex + 1} / {stations.length}
            </Badge>
            <span className="text-xs sm:text-sm font-bold text-foreground truncate max-w-[260px] sm:max-w-md">
              {room.title}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {!isHost && myParticipant && (
              <div className="flex items-center gap-2 text-xs">
                <Badge variant="secondary" className="font-mono gap-1">
                  <Trophy className="w-3 h-3 text-amber-400" /> {myParticipant.score} pts
                </Badge>
                {myParticipant.streak > 1 && (
                  <Badge className="bg-orange-500/20 text-orange-400 border-orange-500/40 gap-1">
                    <Flame className="w-3 h-3" /> {myParticipant.streak} streak
                  </Badge>
                )}
              </div>
            )}

            {/* Personal Audio Mute & Volume */}
            <div className="flex items-center gap-1.5 px-2 py-1 rounded-md border border-border/60 bg-background/50">
              <Button
                type="button"
                size="sm"
                variant="ghost"
                aria-label={audioMuted ? "Unmute Arena audio" : "Mute Arena audio"}
                onClick={handleToggleMute}
                className="h-6 w-6 p-0"
              >
                {audioMuted ? <VolumeX className="w-3.5 h-3.5 text-destructive" /> : <Volume2 className="w-3.5 h-3.5 text-primary" />}
              </Button>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={audioMuted ? 0 : audioVolume}
                onChange={(e) => handleVolumeChange(Number(e.target.value))}
                aria-label="Arena volume"
                className="w-14 accent-primary"
              />
            </div>

            <Button
              size="sm"
              variant="outline"
              onClick={onToggleReducedMotion}
              className="h-7 text-[10px]"
            >
              {reducedMotion ? "Motion: Off" : "Motion: On"}
            </Button>

            <Button size="sm" variant="ghost" onClick={onExit} className="h-7 text-xs gap-1 text-muted-foreground">
              <LogOut className="w-3.5 h-3.5" /> Leave
            </Button>
          </div>
        </div>

        {/* Countdown Progress Bar & Timer */}
        <div className="flex items-center gap-3">
          <div className="flex-1 h-2.5 rounded-full bg-secondary overflow-hidden">
            <div
              className={`h-full transition-all duration-300 ${
                room.phase === "paused"
                  ? "bg-amber-400"
                  : secondsLeft <= 5
                  ? "bg-destructive"
                  : "bg-primary"
              }`}
              style={{ width: `${progressPct}%` }}
            />
          </div>
          <div
            className={`flex items-center gap-1.5 font-mono text-sm sm:text-base font-black px-3 py-1 rounded-lg border ${
              room.phase === "paused"
                ? "border-amber-500/50 text-amber-400 bg-amber-500/10"
                : secondsLeft <= 5 && room.phase === "question_active"
                ? "border-destructive text-destructive bg-destructive/15"
                : "border-primary/40 text-primary bg-primary/10"
            }`}
          >
            {room.phase === "paused" ? (
              <>
                <PauseCircle className="w-4 h-4" /> PAUSED ({secondsLeft}s)
              </>
            ) : (
              <>
                <Clock className="w-4 h-4" /> {secondsLeft}s
              </>
            )}
          </div>
        </div>

        {clockSkewWarning && (
          <div className="text-[11px] text-amber-400 flex items-center gap-1.5">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            <span>
              Your device clock differs from server time by {Math.round(Math.abs(serverOffsetMs) / 1000)}s — countdown automatically synchronized to STEM Genius server clock.
            </span>
          </div>
        )}
      </Card>

      {/* Host Live Control Bar */}
      {isHost && (
        <ArenaHostControlPanel
          room={room}
          participants={participants}
          submittedCount={submittedCount}
          totalStations={stations.length}
          onAction={(a, p) => void onHostAction(a, p)}
          busy={hostBusy}
        />
      )}

      {/* Mode-Specific Examination Workspace */}
      {room.arena_mode === "osce" ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          {(activeMediaList.length > 0 || is3dStation) && (
            <div className="lg:col-span-5 space-y-3">
              {is3dStation && (
                <ArenaVisualErrorBoundary fallbackTitle="3D model viewer encountered an error">
                  <Anatomy3DViewer
                    modelKey={station.anatomy_model_key || "heart"}
                    activeAssetKeys={station.anatomy_asset_key ? [station.anatomy_asset_key] : undefined}
                    examMode
                    compact
                    spotterTargetName={typeof station.clinical_data?.targetLabel === "string" ? station.clinical_data.targetLabel : null}
                  />
                </ArenaVisualErrorBoundary>
              )}
              {activeMediaList.length > 0 && (
                <ArenaVisualErrorBoundary fallbackTitle="Specimen image viewer encountered an error">
                  <SpecimenMediaViewer
                    media={activeMediaList}
                    clinicalData={station.clinical_data}
                    pins={activePins}
                    selectedPinId={selectedPinId}
                    onSelectPin={setSelectedPinId}
                    showLabels={room.phase === "reveal" && room.answer_revealed}
                  />
                </ArenaVisualErrorBoundary>
              )}
            </div>
          )}
          <div className={activeMediaList.length > 0 || is3dStation ? "lg:col-span-7" : "lg:col-span-12"}>
            <ArenaOscePanel
              room={room}
              station={station}
              participants={participants}
              currentUserId={currentUserId}
              isHost={isHost}
              assessments={osceAssessments}
              onSubmittedCandidateResponse={async (summary, checkedSteps) => {
                await onSubmitAnswer(station.id, currentIndex, {
                  text: summary,
                  checked_steps: checkedSteps,
                });
              }}
              onGradeSaved={onRefreshAssessments}
            />
          </div>
        </div>
      ) : room.arena_mode === "viva_voce" ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          {(activeMediaList.length > 0 || is3dStation) && (
            <div className="lg:col-span-5 space-y-3">
              {is3dStation && (
                <ArenaVisualErrorBoundary fallbackTitle="3D model viewer encountered an error">
                  <Anatomy3DViewer
                    modelKey={station.anatomy_model_key || "heart"}
                    activeAssetKeys={station.anatomy_asset_key ? [station.anatomy_asset_key] : undefined}
                    examMode
                    compact
                    spotterTargetName={typeof station.clinical_data?.targetLabel === "string" ? station.clinical_data.targetLabel : null}
                  />
                </ArenaVisualErrorBoundary>
              )}
              {activeMediaList.length > 0 && (
                <ArenaVisualErrorBoundary fallbackTitle="Specimen image viewer encountered an error">
                  <SpecimenMediaViewer
                    media={activeMediaList}
                    clinicalData={station.clinical_data}
                    pins={activePins}
                    selectedPinId={selectedPinId}
                    onSelectPin={setSelectedPinId}
                    showLabels={room.phase === "reveal" && room.answer_revealed}
                  />
                </ArenaVisualErrorBoundary>
              )}
            </div>
          )}
          <div className={activeMediaList.length > 0 || is3dStation ? "lg:col-span-7" : "lg:col-span-12"}>
            <ArenaVivaPanel
              room={room}
              station={station}
              participants={participants}
              currentUserId={currentUserId}
              isHost={isHost}
              assessments={vivaAssessments}
              onRefresh={onRefreshAssessments}
              onSetSpeaker={(uid, openDiscussion) =>
                void onHostAction("set_speaker", {
                  user_id: uid,
                  open_discussion: Boolean(openDiscussion),
                })
              }
            />
          </div>
        </div>
      ) : (
        /* Steeplechase Live Arena */
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-7 space-y-4">
            <Card className="p-4 sm:p-5 glass-card border-border/70 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant="outline" className="text-[10px]">
                    {station.subject}
                  </Badge>
                  {station.topic && (
                    <Badge variant="outline" className="text-[10px]">
                      {station.topic}
                    </Badge>
                  )}
                  <Badge variant="secondary" className="text-[10px] capitalize">
                    {station.difficulty} • {station.max_marks} marks
                  </Badge>
                </div>
                {station.has_click_target && (
                  <Badge className="bg-amber-500/20 text-amber-400 border-amber-500/40 text-[10px] gap-1">
                    <Crosshair className="w-3 h-3" /> Click-to-Identify Specimen
                  </Badge>
                )}
              </div>

              <div>
                <h2 className="text-lg font-bold text-foreground">{station.title}</h2>
                {station.candidate_instructions && (
                  <p className="text-xs text-muted-foreground mt-1">{station.candidate_instructions}</p>
                )}
              </div>

              {/* Z-Anatomy 3D Model Viewer OR Click-to-Identify Target Image OR SpecimenMediaViewer */}
              {is3dStation && (
                <ArenaVisualErrorBoundary fallbackTitle="Z-Anatomy 3D model paused — tap Reload Visual.">
                  <div className="space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <Badge className="bg-rose-500/20 text-rose-300 border-rose-500/40 text-[10px] gap-1">
                        <Bone className="w-3 h-3" /> Z-Anatomy Interactive 3D Specimen
                      </Badge>
                      {selected3dStructure && (
                        <Badge variant="outline" className="text-[10px] border-primary/40 text-primary">
                          Selected: {selected3dStructure.name}
                        </Badge>
                      )}
                    </div>
                    <Anatomy3DViewer
                      modelKey={station.anatomy_model_key || "heart"}
                      activeAssetKeys={station.anatomy_asset_key ? [station.anatomy_asset_key] : undefined}
                      examMode
                      compact
                      spotterTargetName={
                        typeof station.clinical_data?.targetLabel === "string"
                          ? station.clinical_data.targetLabel
                          : null
                      }
                      selectedStructureId={selected3dStructure?.id || null}
                      onSelectStructure={(struct) => {
                        setSelected3dStructure({ id: struct.id, name: struct.name });
                      }}
                    />
                  </div>
                </ArenaVisualErrorBoundary>
              )}

              {station.has_click_target && primaryMediaUrl ? (
                <div className="space-y-2">
                  <div
                    onClick={handleImageClickIdentify}
                    className="relative rounded-xl overflow-hidden border border-border/70 bg-slate-950 cursor-crosshair select-none"
                  >
                    <img
                      src={primaryMediaUrl}
                      alt={station.title}
                      className="w-full max-h-[420px] object-contain mx-auto"
                    />
                    {activePins.map((pin) => (
                      <div
                        key={pin.id}
                        style={{ left: `${pin.x}%`, top: `${pin.y}%` }}
                        className="absolute -translate-x-1/2 -translate-y-1/2 rounded-full px-2 py-0.5 text-[11px] font-bold bg-amber-400 text-slate-950 border border-slate-900/50 shadow pointer-events-none flex items-center gap-1"
                      >
                        <MapPin className="w-3 h-3" />
                        {pin.label}
                      </div>
                    ))}
                    {clickCoord && (
                      <div
                        className="absolute -translate-x-1/2 -translate-y-1/2 w-7 h-7 rounded-full border-2 border-primary bg-primary/35 shadow-lg pointer-events-none flex items-center justify-center"
                        style={{ left: `${clickCoord.x}%`, top: `${clickCoord.y}%` }}
                      >
                        <div className="w-2 h-2 rounded-full bg-white" />
                      </div>
                    )}
                    {(room.phase === "reveal" && room.answer_revealed && station.arena_click_target) && (
                      <div
                        className="absolute -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-emerald-400 bg-emerald-500/25 pointer-events-none flex items-center justify-center"
                        style={{
                          left: `${station.arena_click_target.x}%`,
                          top: `${station.arena_click_target.y}%`,
                          width: `${Math.max(24, station.arena_click_target.radius * 4)}px`,
                          height: `${Math.max(24, station.arena_click_target.radius * 4)}px`,
                        }}
                      >
                        <span className="text-[10px] font-bold text-emerald-200 bg-slate-950/80 px-1.5 rounded">
                          Target
                        </span>
                      </div>
                    )}
                  </div>
                  <p className="text-[11px] text-muted-foreground">
                    {clickCoord
                      ? `Selected anatomical position: X ${clickCoord.x}%, Y ${clickCoord.y}%`
                      : "Tap/click directly on the requested anatomical structure in the specimen image above."}
                  </p>
                </div>
              ) : (
                (activeMediaList.length > 0 || Object.keys(station.clinical_data || {}).length > 0) && (
                  <ArenaVisualErrorBoundary fallbackTitle="Specimen viewer encountered an error">
                    <SpecimenMediaViewer
                      media={activeMediaList}
                      clinicalData={station.clinical_data}
                      pins={activePins}
                      selectedPinId={selectedPinId}
                      onSelectPin={setSelectedPinId}
                      showLabels={room.phase === "reveal" && room.answer_revealed}
                    />
                  </ArenaVisualErrorBoundary>
                )
              )}

              {activePins.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                  <span className="text-muted-foreground font-semibold">Pinned Spots:</span>
                  {activePins.map((pin) => {
                    const isFocused = selectedPinId === pin.id || station.clinical_data?.active_pin_id === pin.id;
                    return (
                      <Badge
                        key={pin.id}
                        variant={isFocused ? "default" : "outline"}
                        className="cursor-pointer gap-1"
                        onClick={() => setSelectedPinId(pin.id)}
                      >
                        <MapPin className="w-3 h-3" /> {pin.label}
                      </Badge>
                    );
                  })}
                </div>
              )}

              <div className="p-3.5 rounded-xl bg-secondary/40 border border-border/50">
                <p className="text-sm sm:text-base font-bold text-foreground">
                  {station.question_prompt}
                </p>
              </div>

              {/* Response Inputs */}
              {!isHost && (
                <>
                  {hasSubmitted ? (
                    <div
                      className={`p-4 rounded-xl border text-xs sm:text-sm space-y-1.5 ${
                        room.answer_revealed && existingAnswer?.is_correct === true
                          ? "bg-emerald-500/15 border-emerald-500/40 text-emerald-200"
                          : room.answer_revealed && existingAnswer?.is_correct === false
                          ? "bg-destructive/15 border-destructive/40 text-rose-200"
                          : "bg-primary/10 border-primary/30 text-foreground"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 font-bold">
                        <span className="flex items-center gap-1.5">
                          {room.answer_revealed && existingAnswer?.is_correct === true ? (
                            <>
                              <CheckCircle2 className="w-4 h-4 text-emerald-400" /> Correct!
                            </>
                          ) : room.answer_revealed && existingAnswer?.is_correct === false ? (
                            <>
                              <XCircle className="w-4 h-4 text-destructive" /> Incorrect
                            </>
                          ) : (
                            <>
                              <CheckCircle2 className="w-4 h-4 text-primary" /> Answer Locked In
                            </>
                          )}
                        </span>
                        {room.answer_revealed && existingAnswer?.points_awarded != null && (
                          <Badge variant="secondary" className="font-mono">
                            +{String(existingAnswer.points_awarded)} pts
                          </Badge>
                        )}
                      </div>
                      <p className="text-xs opacity-85">
                        Response time: {((Number(existingAnswer?.response_time_ms || 0)) / 1000).toFixed(2)}s
                        {!room.answer_revealed && " • Waiting for answer reveal."}
                      </p>
                    </div>
                  ) : room.phase === "paused" ? (
                    <div className="p-4 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-300 text-center">
                      Examination paused by host — responses resume when unpaused.
                    </div>
                  ) : room.phase !== "question_active" ? (
                    <div className="p-4 rounded-xl bg-secondary/40 border border-border/50 text-xs text-muted-foreground text-center">
                      Time elapsed for this station.
                    </div>
                  ) : station.has_click_target ? (
                    <Button
                      disabled={!clickCoord || submitting}
                      onClick={() => clickCoord && void submitPayload({ click_x: clickCoord.x, click_y: clickCoord.y })}
                      className="w-full gap-1.5"
                    >
                      {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Crosshair className="w-4 h-4" />}
                      Confirm Identified Coordinate
                    </Button>
                  ) : station.question_format === "multiple_response" && displayOptions.length > 0 ? (
                    <div className="space-y-3">
                      <p className="text-xs text-muted-foreground">Select ALL correct options:</p>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {displayOptions.map((opt) => {
                          const key = String(opt.originalIndex);
                          const checked = multiDraft.includes(key);
                          return (
                            <label
                              key={key}
                              className="flex items-center gap-2.5 p-3 rounded-lg border border-border/60 bg-secondary/30 cursor-pointer text-xs"
                            >
                              <Checkbox
                                checked={checked}
                                onCheckedChange={(c) =>
                                  setMultiDraft((prev) =>
                                    c ? [...prev, key] : prev.filter((x) => x !== key)
                                  )
                                }
                              />
                              <span>{opt.text}</span>
                            </label>
                          );
                        })}
                      </div>
                      <Button
                        disabled={multiDraft.length === 0 || submitting}
                        onClick={() => void submitPayload({ selectedIndices: multiDraft })}
                        className="w-full gap-1.5"
                      >
                        <Send className="w-4 h-4" /> Submit Selected Options
                      </Button>
                    </div>
                  ) : station.question_format === "matching" &&
                    !Array.isArray(station.options) &&
                    station.options &&
                    typeof station.options === "object" ? (
                    <div className="space-y-3">
                      <p className="text-xs text-muted-foreground">Match each item on the left to its correct counterpart:</p>
                      {((station.options as { left?: string[] }).left || []).map((leftItem) => {
                        const rightItems = (station.options as { right?: string[] }).right || [];
                        return (
                          <div
                            key={leftItem}
                            className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-2.5 rounded-lg border border-border/60 bg-secondary/30 text-xs"
                          >
                            <span className="font-semibold text-foreground">{leftItem}</span>
                            <select
                              value={matchingDraft[leftItem] || ""}
                              onChange={(e) =>
                                setMatchingDraft((prev) => ({ ...prev, [leftItem]: e.target.value }))
                              }
                              className="h-8 rounded-md border bg-background px-2 text-xs sm:w-64"
                            >
                              <option value="">Select match...</option>
                              {rightItems.map((r) => (
                                <option key={r} value={r}>
                                  {r}
                                </option>
                              ))}
                            </select>
                          </div>
                        );
                      })}
                      <Button
                        disabled={
                          submitting ||
                          Object.keys(matchingDraft).length <
                            ((station.options as { left?: string[] }).left || []).length
                        }
                        onClick={() => void submitPayload({ pairs: matchingDraft })}
                        className="w-full gap-1.5"
                      >
                        {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                        Submit Matching Pairs
                      </Button>
                    </div>
                  ) : displayOptions.length > 0 ? (
                    <div className="space-y-2">
                      <p className="text-xs text-muted-foreground">Choose the single best option:</p>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        {displayOptions.map((opt, displayIdx) => {
                          const style = TILE_STYLES[displayIdx % TILE_STYLES.length];
                          return (
                            <button
                              key={opt.originalIndex}
                              type="button"
                              disabled={submitting}
                              onClick={() =>
                                void submitPayload({
                                  selectedIndex: opt.originalIndex,
                                  selectedLabel: opt.text,
                                  pinId: selectedPinId,
                                })
                              }
                              className={`p-3.5 rounded-xl border text-left transition-all flex items-center gap-3 active:scale-[0.98] ${style.bg}`}
                            >
                              <span className={`w-8 h-8 rounded-lg flex items-center justify-center font-black text-xs shrink-0 ${style.badge}`}>
                                {style.shape} {style.letter}
                              </span>
                              <span className="text-xs sm:text-sm font-semibold text-foreground">
                                {opt.text}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ) : station.question_format === "numerical" ? (
                    <div className="flex gap-2">
                      <Input
                        type="number"
                        step="any"
                        value={numericDraft}
                        onChange={(e) => setNumericDraft(e.target.value)}
                        placeholder="Enter exact numerical value..."
                        className="font-mono"
                      />
                      <Button
                        disabled={!numericDraft.trim() || submitting}
                        onClick={() => void submitPayload({ numericValue: Number(numericDraft), text: numericDraft })}
                      >
                        Submit
                      </Button>
                    </div>
                  ) : is3dStation && station.question_format === "anatomy_3d_pin" ? (
                    <div className="space-y-2.5">
                      <div className="p-3 rounded-lg bg-secondary/40 border border-border/60 text-xs flex items-center justify-between gap-2">
                        <span className="text-muted-foreground">
                          Click the requested anatomical structure on the 3D Z-Anatomy model above, or type its name below:
                        </span>
                        {selected3dStructure && (
                          <Badge className="bg-emerald-500/20 text-emerald-300 border-emerald-500/40 shrink-0">
                            {selected3dStructure.name}
                          </Badge>
                        )}
                      </div>
                      <Input
                        value={textDraft}
                        onChange={(e) => setTextDraft(e.target.value)}
                        placeholder={
                          selected3dStructure
                            ? `Selected 3D mesh: ${selected3dStructure.name} (optional custom answer override)`
                            : "Or type structure name manually..."
                        }
                        className="text-sm"
                      />
                      <Button
                        disabled={(!selected3dStructure && !textDraft.trim()) || submitting}
                        onClick={() =>
                          void submitPayload({
                            selectedStructureId: selected3dStructure?.id || textDraft.trim(),
                            text: textDraft.trim() || selected3dStructure?.name || "",
                            selectedLabel: selected3dStructure?.name || textDraft.trim(),
                          })
                        }
                        className="w-full gap-1.5"
                      >
                        {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                        Lock In 3D Structure Identification
                      </Button>
                    </div>
                  ) : (
                    <div className="space-y-2">
                      <Textarea
                        value={textDraft}
                        onChange={(e) => setTextDraft(e.target.value)}
                        placeholder={
                          selectedPinId
                            ? `Identify marked pin or enter precise anatomical/short answer...`
                            : "Type your short answer / anatomical identification..."
                        }
                        className="min-h-[76px] text-sm"
                      />
                      <Button
                        disabled={!textDraft.trim() || submitting}
                        onClick={() => void submitPayload({ text: textDraft.trim(), pinId: selectedPinId })}
                        className="w-full gap-1.5"
                      >
                        {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                        Lock In Written Response
                      </Button>
                    </div>
                  )}
                </>
              )}

              {/* Post-Reveal Explanation */}
              {room.phase === "reveal" && (room.answer_revealed || room.explanation_revealed) && station.answer_key && (
                <div className="p-4 rounded-xl bg-emerald-500/10 border border-emerald-500/30 space-y-1.5 text-xs">
                  <div className="flex items-center gap-1.5 font-bold text-emerald-400">
                    <Sparkles className="w-4 h-4" /> Official Key &amp; Clinical Explanation
                  </div>
                  {correctOptionIndex !== null && station.options?.[correctOptionIndex] && (
                    <p className="font-semibold text-foreground">
                      Correct Option: {station.options[correctOptionIndex]}
                    </p>
                  )}
                  {typeof station.answer_key.correct_answer?.text === "string" && (
                    <p className="font-semibold text-foreground">
                      Key Answer: {station.answer_key.correct_answer.text}
                    </p>
                  )}
                  {station.answer_key.explanation && (
                    <p className="text-muted-foreground leading-relaxed">{station.answer_key.explanation}</p>
                  )}
                </div>
              )}
            </Card>
          </div>

          {/* Right Column: Live Distribution & Mini Leaderboard */}
          <div className="lg:col-span-5 space-y-4">
            <ArenaDistributionChart
              options={Array.isArray(station.options) ? station.options : []}
              distribution={distribution}
              correctIndex={correctOptionIndex}
              answerRevealed={Boolean(room.answer_revealed)}
            />

            {showLeaderboardPanel && (
              <Card className="p-4 glass-card border-border/70 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                    <Trophy className="w-3.5 h-3.5 text-amber-400" /> Live Standings
                  </h3>
                  <Badge variant="outline" className="text-[10px] capitalize">
                    {room.privacy_mode.replace("_", " ")}
                  </Badge>
                </div>
                {rankedParticipants.length === 0 ? (
                  <p className="text-xs text-muted-foreground">No candidates ranked yet.</p>
                ) : (
                  <div className="space-y-1.5 max-h-72 overflow-y-auto">
                    {rankedParticipants.slice(0, 12).map((p, idx) => {
                      const label =
                        room.privacy_mode === "anonymous" && !isHost
                          ? p.anonymous_alias || `Candidate #${idx + 1}`
                          : p.display_name;
                      const isMe = p.user_id === currentUserId;
                      return (
                        <div
                          key={p.id}
                          className={`px-3 py-2 rounded-lg border text-xs flex items-center justify-between gap-2 ${
                            isMe
                              ? "border-primary/50 bg-primary/10 font-bold"
                              : "border-border/50 bg-secondary/30"
                          }`}
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="font-mono text-muted-foreground w-5">#{idx + 1}</span>
                            <span className="truncate text-foreground">{label}</span>
                          </div>
                          <div className="flex items-center gap-2 shrink-0 font-mono">
                            <span className="text-emerald-400">{p.correct_count}✓</span>
                            <span className="text-primary font-bold">{p.score}</span>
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
      )}
    </div>
  );
}
