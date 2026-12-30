import { Component, type ErrorInfo, type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { Header } from "@/components/dashboard/Header";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { ClinicalDisclaimerBanner } from "@/components/clinical/ClinicalDisclaimerBanner";
import { ArenaSessionWizard } from "@/components/clinical/arena/ArenaSessionWizard";
import { ArenaWaitingRoom } from "@/components/clinical/arena/ArenaWaitingRoom";
import { ArenaCountdownOverlay } from "@/components/clinical/arena/ArenaCountdownOverlay";
import { ArenaLivePlayer } from "@/components/clinical/arena/ArenaLivePlayer";
import { ArenaResultsPodium } from "@/components/clinical/arena/ArenaResultsPodium";
import { clinicalArenaAudio } from "@/lib/clinicalArenaAudio";
import {
  duplicateArenaRoom,
  fetchArenaLobbyList,
  fetchArenaOsceAssessments,
  fetchArenaParticipants,
  fetchArenaRoomById,
  fetchArenaSessionReport,
  fetchArenaStations,
  fetchArenaVivaAssessments,
  fetchMyArenaAnswers,
  fetchQuestionDistribution,
  hostControlArenaRoom,
  joinArenaRoom,
  publishArenaToMockBank,
  submitArenaAnswer,
  toggleParticipantReady,
  updateParticipantConnectionStatus,
} from "@/lib/clinicalArenaService";
import type { UserProfileHeader } from "@/types/clinicalLab";
import type {
  ArenaMode,
  ArenaOsceAssessment,
  ArenaParticipant,
  ArenaQuestionDistribution,
  ArenaRoom,
  ArenaSessionReport,
  ArenaStation,
  ArenaVivaAssessment,
} from "@/types/clinicalArena";
import {
  ArrowLeft,
  BarChart3,
  BookOpen,
  Copy,
  FileEdit,
  Loader2,
  Mic,
  Play,
  Plus,
  Radio,
  Sparkles,
  Stethoscope,
  Timer,
  Users,
} from "lucide-react";
import { toast } from "sonner";

class ArenaPageErrorBoundary extends Component<
  { onRecover: () => void; children: ReactNode },
  { hasError: boolean; message: string }
> {
  constructor(props: { onRecover: () => void; children: ReactNode }) {
    super(props);
    this.state = { hasError: false, message: "" };
  }
  static getDerivedStateFromError(error: Error) {
    return { hasError: true, message: error?.message || "Unexpected Arena rendering issue" };
  }
  componentDidCatch(_err: Error, _info: ErrorInfo) {
    // Prevent full blank screen when a child transition or WebGL context throws
  }
  render() {
    if (this.state.hasError) {
      return (
        <div className="max-w-lg mx-auto p-8 text-center space-y-4">
          <Card className="p-6 glass-card border-amber-500/40 space-y-3">
            <h2 className="text-base font-bold text-foreground">Arena View Needs Resync</h2>
            <p className="text-xs text-muted-foreground">{this.state.message}</p>
            <Button
              size="sm"
              onClick={() => {
                this.setState({ hasError: false, message: "" });
                this.props.onRecover();
              }}
            >
              Resync Examination State
            </Button>
          </Card>
        </div>
      );
    }
    return this.props.children;
  }
}

const MODE_CARDS: Array<{
  mode: ArenaMode;
  title: string;
  subtitle: string;
  badge: string;
  accent: string;
}> = [
  {
    mode: "steeplechase",
    title: "Steeplechase Arena",
    subtitle:
      "Timed live spotters with cadaveric specimens, histology slides, ECG strips, click-to-identify targets & live response charts.",
    badge: "Kahoot-Pace Spotter",
    accent: "from-violet-500/15 to-primary/5 border-violet-500/30",
  },
  {
    mode: "osce",
    title: "OSCE Arena",
    subtitle:
      "Structured clinical scenarios with timed station bells, candidate checklists, critical safety flags & examiner rubric grading.",
    badge: "Structured Clinical",
    accent: "from-emerald-500/15 to-teal-500/5 border-emerald-500/30",
  },
  {
    mode: "viva_voce",
    title: "Viva Voce Arena",
    subtitle:
      "Oral examination theatre with speaker turns, continuous microphone dictation, TTS prompts & AI-assisted examiner rubrics.",
    badge: "Live Oral Exam",
    accent: "from-amber-500/15 to-orange-500/5 border-amber-500/30",
  },
];

export default function ClinicalArenaPage() {
  const navigate = useNavigate();
  const { roomId } = useParams<{ roomId?: string }>();
  const [searchParams] = useSearchParams();

  const [profile, setProfile] = useState<UserProfileHeader | null>(null);
  const [userId, setUserId] = useState<string>("");
  const [authReady, setAuthReady] = useState(false);

  // Hub state
  const [roomCodeInput, setRoomCodeInput] = useState(searchParams.get("code") || "");
  const [displayNameInput, setDisplayNameInput] = useState("");
  const [joining, setJoining] = useState(false);
  const [publicRooms, setPublicRooms] = useState<ArenaRoom[]>([]);
  const [myRooms, setMyRooms] = useState<ArenaRoom[]>([]);
  const [loadingHub, setLoadingHub] = useState(false);
  const [wizardMode, setWizardMode] = useState<ArenaMode | null>(null);
  const [editingRoom, setEditingRoom] = useState<ArenaRoom | null>(null);

  // Active Room state
  const [room, setRoom] = useState<ArenaRoom | null>(null);
  const [isHost, setIsHost] = useState(false);
  const [stations, setStations] = useState<ArenaStation[]>([]);
  const [participants, setParticipants] = useState<ArenaParticipant[]>([]);
  const [myAnswers, setMyAnswers] = useState<Record<string, Record<string, unknown>>>({});
  const [distribution, setDistribution] = useState<ArenaQuestionDistribution | null>(null);
  const [osceAssessments, setOsceAssessments] = useState<ArenaOsceAssessment[]>([]);
  const [vivaAssessments, setVivaAssessments] = useState<ArenaVivaAssessment[]>([]);
  const [report, setReport] = useState<ArenaSessionReport | null>(null);
  const [serverOffsetMs, setServerOffsetMs] = useState(0);
  const [loadingRoom, setLoadingRoom] = useState(false);
  const [roomError, setRoomError] = useState<string | null>(null);
  const [hostBusy, setHostBusy] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);
  const [overlayTickMs, setOverlayTickMs] = useState(() => Date.now());

  const broadcastChannelRef = useRef<ReturnType<typeof supabase.channel> | null>(null);
  const phaseTriggerRef = useRef<string | null>(null);
  const countdownBeepRef = useRef<number | null>(null);
  const prevPhaseRef = useRef<string | null>(null);
  const roomRef = useRef<ArenaRoom | null>(null);

  useEffect(() => {
    roomRef.current = room;
  }, [room]);

  // Authenticate & fetch profile
  useEffect(() => {
    supabase.auth.getSession().then(async ({ data: { session } }) => {
      if (!session?.user) {
        const nextUrl = window.location.pathname + window.location.search;
        navigate(`/auth?redirect=${encodeURIComponent(nextUrl)}`);
        return;
      }
      setUserId(session.user.id);
      const { data: prof } = await supabase
        .from("profiles")
        .select("*")
        .eq("id", session.user.id)
        .maybeSingle();
      setProfile(prof as UserProfileHeader | null);
      if (prof?.full_name) setDisplayNameInput(prof.full_name);
      setAuthReady(true);
    });
  }, [navigate]);

  // Load Hub rooms when no roomId
  const loadHub = useCallback(async () => {
    setLoadingHub(true);
    try {
      const { publicRooms: pub, myRooms: mine } = await fetchArenaLobbyList();
      setPublicRooms(pub);
      setMyRooms(mine);
    } finally {
      setLoadingHub(false);
    }
  }, []);

  useEffect(() => {
    if (authReady && !roomId) {
      void loadHub();
    }
  }, [authReady, roomId, loadHub]);

  // Load or reconnect into room when roomId is present
  const hydrateRoom = useCallback(
    async (targetRoomId: string, uid: string) => {
      setLoadingRoom(true);
      setRoomError(null);
      try {
        const bundle = await fetchArenaRoomById(targetRoomId);
        setRoom(bundle.room);
        setIsHost(bundle.is_host);
        setStations(bundle.stations || []);
        if (bundle.server_now) {
          setServerOffsetMs(new Date(bundle.server_now).getTime() - Date.now());
        }

        const [parts, answers, osce, viva] = await Promise.all([
          fetchArenaParticipants(targetRoomId),
          fetchMyArenaAnswers(targetRoomId, uid),
          fetchArenaOsceAssessments(targetRoomId),
          fetchArenaVivaAssessments(targetRoomId),
        ]);
        setParticipants(parts);
        setMyAnswers(answers);
        setOsceAssessments(osce);
        setVivaAssessments(viva);

        if (bundle.room.phase === "completed") {
          const rep = await fetchArenaSessionReport(targetRoomId);
          setReport(rep);
        } else {
          setReport(null);
        }
      } catch (err: any) {
        setRoomError(err.message || "Could not load Clinical Arena session.");
      } finally {
        setLoadingRoom(false);
      }
    },
    []
  );

  useEffect(() => {
    if (authReady && roomId && userId) {
      void hydrateRoom(roomId, userId);
    } else if (!roomId) {
      setRoom(null);
      setReport(null);
      clinicalArenaAudio.stopMusic();
    }
  }, [authReady, roomId, userId, hydrateRoom]);

  // Refresh distribution whenever active station or phase changes
  const refreshDistribution = useCallback(async () => {
    if (!room || stations.length === 0) return;
    const idx = Math.max(0, Math.min(stations.length - 1, room.current_question_index || 0));
    const st = stations[idx];
    if (!st) return;
    try {
      const dist = await fetchQuestionDistribution(room.id, st.id);
      setDistribution(dist);
    } catch {
      // ignore silent poll errors
    }
  }, [room, stations]);

  useEffect(() => {
    if (room && (room.phase === "question_active" || room.phase === "reveal" || room.phase === "paused")) {
      void refreshDistribution();
    }
  }, [room?.id, room?.phase, room?.current_question_index, room?.chart_revealed, room?.answer_revealed, refreshDistribution]);

  // Refresh stations on reveal (so answer_key becomes visible once server authorizes)
  useEffect(() => {
    if (!room) return;
    if (room.phase === "reveal" && room.answer_revealed) {
      void fetchArenaStations(room.id).then(setStations).catch(() => {});
    }
    if (room.phase === "completed") {
      void fetchArenaSessionReport(room.id).then(setReport).catch(() => {});
    }
  }, [room?.id, room?.phase, room?.answer_revealed]);

  // Sound & music phase transitions
  useEffect(() => {
    if (!room) return;
    if (prevPhaseRef.current !== room.phase) {
      if (room.phase === "countdown") {
        clinicalArenaAudio.playSfx("starting_bell", room.audio_settings);
      } else if (room.phase === "question_active" && prevPhaseRef.current === "countdown") {
        clinicalArenaAudio.playSfx("start_signal", room.audio_settings);
      } else if (room.phase === "transition") {
        clinicalArenaAudio.playSfx("station_transition", room.audio_settings);
      } else if (room.phase === "completed") {
        clinicalArenaAudio.playSfx("victory", room.audio_settings);
      }
      prevPhaseRef.current = room.phase;
    }

    const stage =
      room.phase === "lobby"
        ? "lobby"
        : room.phase === "countdown"
        ? "countdown"
        : room.phase === "completed"
        ? "leaderboard"
        : "exam";
    clinicalArenaAudio.syncBackgroundMusic(room.audio_settings, stage);
  }, [
    room?.phase,
    room?.audio_settings?.music_enabled,
    room?.audio_settings?.music_track,
    room?.audio_settings?.custom_music_url,
  ]);

  useEffect(() => {
    return () => {
      clinicalArenaAudio.stopMusic();
    };
  }, []);

  // Realtime subscriptions + broadcast + fallback heartbeat
  useEffect(() => {
    if (!roomId || !userId) return;

    const refreshAllRoomState = async () => {
      const [{ data: latestRoom }, parts, osce, viva] = await Promise.all([
        (supabase as any).from("clinical_exam_rooms").select("*").eq("id", roomId).maybeSingle(),
        fetchArenaParticipants(roomId),
        fetchArenaOsceAssessments(roomId),
        fetchArenaVivaAssessments(roomId),
      ]);
      if (latestRoom) setRoom(latestRoom as ArenaRoom);
      setParticipants(parts);
      setOsceAssessments(osce);
      setVivaAssessments(viva);
    };

    const pgChannel = supabase
      .channel(`arena-pg-${roomId}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "clinical_exam_rooms", filter: `id=eq.${roomId}` },
        (payload) => {
          if (payload.new) setRoom(payload.new as ArenaRoom);
        }
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "clinical_exam_participants", filter: `room_id=eq.${roomId}` },
        () => {
          void fetchArenaParticipants(roomId).then(setParticipants);
        }
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "clinical_arena_osce_assessments", filter: `room_id=eq.${roomId}` },
        () => {
          void fetchArenaOsceAssessments(roomId).then(setOsceAssessments);
        }
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "clinical_arena_viva_assessments", filter: `room_id=eq.${roomId}` },
        () => {
          void fetchArenaVivaAssessments(roomId).then(setVivaAssessments);
        }
      )
      .subscribe();

    const syncChannel = supabase
      .channel(`arena-sync-${roomId}`)
      .on("broadcast", { event: "room_sync" }, () => {
        void refreshAllRoomState();
      })
      .on("broadcast", { event: "answer_submitted" }, () => {
        void refreshDistribution();
        void fetchArenaParticipants(roomId).then(setParticipants);
      })
      .subscribe();

    broadcastChannelRef.current = syncChannel;

    const heartbeat = setInterval(() => {
      void updateParticipantConnectionStatus(roomId, userId, "connected");
    }, 12000);

    const fallbackPoll = setInterval(() => {
      void refreshAllRoomState();
      void refreshDistribution();
    }, 4500);

    return () => {
      broadcastChannelRef.current = null;
      clearInterval(heartbeat);
      clearInterval(fallbackPoll);
      void supabase.removeChannel(pgChannel);
      void supabase.removeChannel(syncChannel);
    };
  }, [roomId, userId, refreshDistribution]);

  // Live tick + Host countdown / transition automatic handoff
  useEffect(() => {
    if (!room || (room.phase !== "countdown" && room.phase !== "transition")) return;
    const id = setInterval(() => setOverlayTickMs(Date.now()), 200);
    return () => clearInterval(id);
  }, [room?.phase]);

  const syncedNowMs = overlayTickMs + serverOffsetMs;
  const countdownLeft =
    room?.phase === "countdown" && room.countdown_ends_at
      ? Math.max(0, (new Date(room.countdown_ends_at).getTime() - syncedNowMs) / 1000)
      : 0;
  const transitionLeft =
    room?.phase === "transition" && room.transition_ends_at
      ? Math.max(0, (new Date(room.transition_ends_at).getTime() - syncedNowMs) / 1000)
      : 0;

  // Countdown tick SFX (last 3 seconds)
  useEffect(() => {
    if (room?.phase !== "countdown") {
      countdownBeepRef.current = null;
      return;
    }
    const ceilSec = Math.ceil(countdownLeft);
    if (ceilSec > 0 && ceilSec <= 3 && countdownBeepRef.current !== ceilSec) {
      countdownBeepRef.current = ceilSec;
      clinicalArenaAudio.playSfx("countdown_tick", room.audio_settings);
    }
  }, [room?.phase, countdownLeft, room?.audio_settings]);

  const handleHostAction = useCallback(
    async (
      action:
        | "start_countdown"
        | "activate_question"
        | "reveal_stage"
        | "start_transition"
        | "pause"
        | "resume"
        | "extend_timer"
        | "toggle_lock"
        | "set_speaker"
        | "kick_participant"
        | "complete",
      payload: Record<string, unknown> = {}
    ) => {
      const currentRoom = roomRef.current;
      if (!currentRoom) return;
      setHostBusy(true);
      try {
        const updated = await hostControlArenaRoom(currentRoom.id, action, payload);
        roomRef.current = updated;
        setRoom(updated);
        if (action === "kick_participant") {
          setParticipants(await fetchArenaParticipants(currentRoom.id));
        }
        await broadcastChannelRef.current?.send({
          type: "broadcast",
          event: "room_sync",
          payload: { action, phase: updated.phase },
        });
      } catch (err: any) {
        toast.error(err.message || "Control command failed");
      } finally {
        setHostBusy(false);
      }
    },
    []
  );

  // Host triggers activate_question automatically when countdown or transition ends
  useEffect(() => {
    if (!isHost || !room || hostBusy) return;
    if (room.phase === "countdown" && room.countdown_ends_at && countdownLeft <= 0) {
      const key = `cd:${room.countdown_ends_at}`;
      if (phaseTriggerRef.current === key) return;
      phaseTriggerRef.current = key;
      void handleHostAction("activate_question", { question_index: 0 });
    } else if (room.phase === "transition" && room.transition_ends_at && transitionLeft <= 0) {
      const key = `tr:${room.transition_ends_at}`;
      if (phaseTriggerRef.current === key) return;
      phaseTriggerRef.current = key;
      const nextIdx = Math.min(Math.max(0, stations.length - 1), (room.current_question_index || 0) + 1);
      void handleHostAction("activate_question", { question_index: nextIdx });
    }
  }, [isHost, room, hostBusy, countdownLeft, transitionLeft, stations.length, handleHostAction]);

  const handleJoinByCode = async (codeOverride?: string) => {
    const code = (codeOverride ?? roomCodeInput).trim().toUpperCase();
    if (!code) {
      toast.error("Enter a valid 6-character room code.");
      return;
    }
    clinicalArenaAudio.unlock();
    setJoining(true);
    try {
      const bundle = await joinArenaRoom(code, displayNameInput || profile?.full_name);
      navigate(`/clinical-lab/arena/${bundle.room.id}`);
    } catch (err: any) {
      toast.error(err.message || "Unable to join examination room");
    } finally {
      setJoining(false);
    }
  };

  const handleSubmitAnswer = async (
    stationId: string,
    questionIndex: number,
    payload: Record<string, unknown>
  ) => {
    if (!room) return;
    try {
      const res = await submitArenaAnswer({
        roomId: room.id,
        stationId,
        questionIndex,
        responsePayload: payload,
      });
      setMyAnswers((prev) => ({
        ...prev,
        [stationId]: {
          ...res,
          station_id: stationId,
          response_payload: payload,
        },
      }));
      toast.success("Response submitted & verified by server!");
      await refreshDistribution();
      setParticipants(await fetchArenaParticipants(room.id));
      await broadcastChannelRef.current?.send({
        type: "broadcast",
        event: "answer_submitted",
        payload: { stationId },
      });
    } catch (err: any) {
      toast.error(err.message || "Failed to submit answer");
    }
  };

  const handleDuplicate = async (r: ArenaRoom) => {
    try {
      const copy = await duplicateArenaRoom(r);
      toast.success(`Duplicated "${r.title}" with room code ${copy.room_code}`);
      navigate(`/clinical-lab/arena/${copy.id}`);
    } catch (err: any) {
      toast.error(err.message || "Could not duplicate examination");
    }
  };

  if (!authReady) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <Loader2 className="w-8 h-8 animate-spin text-primary" />
      </div>
    );
  }

  // ACTIVE MULTIPLAYER ROOM VIEW
  if (roomId) {
    if (loadingRoom && !room) {
      return (
        <div className="min-h-screen bg-background flex flex-col">
          <Header profile={profile} />
          <div className="flex-1 flex flex-col items-center justify-center gap-3 p-6">
            <Loader2 className="w-9 h-9 animate-spin text-primary" />
            <p className="text-sm text-muted-foreground">Connecting to Clinical Arena &amp; calibrating server clock...</p>
          </div>
        </div>
      );
    }

    if (roomError || !room) {
      return (
        <div className="min-h-screen bg-background flex flex-col">
          <Header profile={profile} />
          <main className="flex-1 max-w-lg mx-auto p-6 flex items-center justify-center">
            <Card className="p-6 glass-card border-destructive/40 text-center space-y-4">
              <h2 className="text-lg font-bold text-destructive">Unable to Enter Clinical Arena</h2>
              <p className="text-xs sm:text-sm text-muted-foreground">{roomError || "Room not found."}</p>
              <Button onClick={() => navigate("/clinical-lab/arena")} className="w-full">
                Return to Clinical Arena Lobby
              </Button>
            </Card>
          </main>
        </div>
      );
    }

    return (
      <div className="min-h-screen bg-background flex flex-col overflow-x-hidden">
        <Header profile={profile} />
        <main className="flex-1">
          {room.phase === "countdown" && (
            <ArenaCountdownOverlay
              mode="countdown"
              secondsLeft={countdownLeft}
              title={room.title}
              arenaModeLabel={`${room.arena_mode.replace("_", " ")} arena`}
              reducedMotion={reducedMotion}
              onUnlockAudio={() => clinicalArenaAudio.unlock()}
            />
          )}

          {room.phase === "transition" && (
            <ArenaCountdownOverlay
              mode="transition"
              secondsLeft={transitionLeft}
              title={room.title}
              arenaModeLabel={`${room.arena_mode.replace("_", " ")} arena`}
              completedStationNumber={(room.current_question_index || 0) + 1}
              nextStationNumber={(room.current_question_index || 0) + 2}
              reducedMotion={reducedMotion}
              onUnlockAudio={() => clinicalArenaAudio.unlock()}
            />
          )}

          {room.phase === "lobby" || room.phase === "draft" ? (
            <ArenaWaitingRoom
              room={room}
              participants={participants}
              currentUserId={userId}
              isHost={isHost}
              onToggleReady={(ready) => void toggleParticipantReady(room.id, userId, ready)}
              onStartCountdown={() => {
                clinicalArenaAudio.unlock();
                void handleHostAction("start_countdown");
              }}
              onToggleLock={() => void handleHostAction("toggle_lock")}
              onKickParticipant={(uid) => void handleHostAction("kick_participant", { user_id: uid })}
              onUnlockAudio={() => {
                clinicalArenaAudio.unlock();
                toast.success("Arena audio cues enabled!");
              }}
              busy={hostBusy}
            />
          ) : room.phase === "completed" ? (
            report ? (
              <ArenaPageErrorBoundary onRecover={() => void hydrateRoom(room.id, userId)}>
                <ArenaResultsPodium
                  report={report}
                  currentUserId={userId}
                  onBackToArena={() => navigate("/clinical-lab/arena")}
                />
              </ArenaPageErrorBoundary>
            ) : (
              <div className="max-w-lg mx-auto p-8 text-center space-y-3">
                <Loader2 className="w-8 h-8 animate-spin text-primary mx-auto" />
                <p className="text-sm text-muted-foreground">Compiling final Clinical Arena standings &amp; analytics...</p>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => void fetchArenaSessionReport(room.id).then(setReport).catch(() => {})}
                >
                  Retry Loading Report
                </Button>
              </div>
            )
          ) : (
            <ArenaPageErrorBoundary onRecover={() => void hydrateRoom(room.id, userId)}>
              <ArenaLivePlayer
                room={room}
                stations={stations}
                participants={participants}
                currentUserId={userId}
                isHost={isHost}
                serverOffsetMs={serverOffsetMs}
                myAnswers={myAnswers}
                distribution={distribution}
                osceAssessments={osceAssessments}
                vivaAssessments={vivaAssessments}
                reducedMotion={reducedMotion}
                onToggleReducedMotion={() => setReducedMotion((v) => !v)}
                onSubmitAnswer={handleSubmitAnswer}
                onHostAction={handleHostAction}
                onRefreshAssessments={() => {
                  void fetchArenaOsceAssessments(room.id).then(setOsceAssessments);
                  void fetchArenaVivaAssessments(room.id).then(setVivaAssessments);
                  void fetchArenaParticipants(room.id).then(setParticipants);
                }}
                onExit={() => navigate("/clinical-lab/arena")}
                hostBusy={hostBusy}
              />
            </ArenaPageErrorBoundary>
          )}
        </main>
      </div>
    );
  }

  // CLINICAL ARENA HUB (JOIN / CREATE / MANAGE ROOMS)
  return (
    <div className="min-h-screen bg-background flex flex-col overflow-x-hidden">
      <Header profile={profile} />
      <main className="flex-1 max-w-6xl w-full mx-auto px-3 sm:px-6 py-4 sm:py-8 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-1">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => navigate("/clinical-lab")}
              className="h-7 px-2 text-xs text-muted-foreground"
            >
              <ArrowLeft className="w-3.5 h-3.5 mr-1" /> Back to Clinical Lab
            </Button>
            <h1 className="text-2xl sm:text-3xl font-black text-foreground flex items-center gap-2.5">
              <Radio className="w-7 h-7 text-primary" />
              STEM Genius Clinical Arena
            </h1>
            <p className="text-xs sm:text-sm text-muted-foreground">
              Unified live multiplayer Steeplechase, OSCE &amp; Viva Voce examinations with server-synced timing &amp; live standings.
            </p>
          </div>
          {!wizardMode && !editingRoom && (
            <Button onClick={() => setWizardMode("steeplechase")} className="gap-1.5 shrink-0">
              <Plus className="w-4 h-4" /> Host New Arena Session
            </Button>
          )}
        </div>

        <ClinicalDisclaimerBanner compact />

        {wizardMode || editingRoom ? (
          <ArenaSessionWizard
            initialRoom={
              editingRoom ||
              ({
                arena_mode: wizardMode || "steeplechase",
              } as ArenaRoom)
            }
            onLaunched={(created) => {
              setWizardMode(null);
              setEditingRoom(null);
              if (created.status === "draft") {
                toast.success("Draft saved to My Arena Sessions.");
                void loadHub();
              } else {
                navigate(`/clinical-lab/arena/${created.id}`);
              }
            }}
            onCancel={() => {
              setWizardMode(null);
              setEditingRoom(null);
            }}
          />
        ) : (
          <>
            {/* Join by Room Code Card */}
            <Card className="p-5 sm:p-6 glass-card border-primary/40 bg-gradient-to-br from-primary/10 via-background to-accent/5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <Badge className="bg-primary/20 text-primary border-primary/30 text-[10px] mb-1">
                    LIVE CANDIDATE ENTRY
                  </Badge>
                  <h2 className="text-lg sm:text-xl font-bold text-foreground">Join Multiplayer Examination</h2>
                </div>
                <span className="text-xs text-muted-foreground">
                  Enter the 6-character code shared by your host or examiner
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                <Input
                  value={roomCodeInput}
                  onChange={(e) => setRoomCodeInput(e.target.value.toUpperCase())}
                  placeholder="ROOM CODE (e.g. A7K9P2)"
                  maxLength={8}
                  className="sm:col-span-4 h-11 font-mono text-base font-bold tracking-widest uppercase"
                />
                <Input
                  value={displayNameInput}
                  onChange={(e) => setDisplayNameInput(e.target.value)}
                  placeholder="Candidate display name..."
                  className="sm:col-span-5 h-11"
                />
                <Button
                  disabled={joining || !roomCodeInput.trim()}
                  onClick={() => void handleJoinByCode()}
                  className="sm:col-span-3 h-11 font-bold gap-1.5"
                >
                  {joining ? <Loader2 className="w-4 h-4 animate-spin" /> : <Play className="w-4 h-4" />}
                  Join Arena
                </Button>
              </div>
            </Card>

            {/* 3 Examination Arena Modes */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {MODE_CARDS.map((card) => (
                <Card
                  key={card.mode}
                  className={`p-5 bg-gradient-to-br ${card.accent} flex flex-col justify-between gap-4`}
                >
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between">
                      <div className="w-10 h-10 rounded-xl bg-background/80 border border-border/60 flex items-center justify-center">
                        {card.mode === "steeplechase" ? (
                          <Timer className="w-5 h-5 text-violet-400" />
                        ) : card.mode === "osce" ? (
                          <Stethoscope className="w-5 h-5 text-emerald-400" />
                        ) : (
                          <Mic className="w-5 h-5 text-amber-400" />
                        )}
                      </div>
                      <Badge variant="outline" className="text-[10px] bg-background/60">
                        {card.badge}
                      </Badge>
                    </div>
                    <h3 className="text-base font-bold text-foreground">{card.title}</h3>
                    <p className="text-xs text-muted-foreground leading-relaxed">{card.subtitle}</p>
                  </div>
                  <Button
                    size="sm"
                    onClick={() => {
                      clinicalArenaAudio.unlock();
                      setWizardMode(card.mode);
                    }}
                    className="w-full gap-1.5"
                  >
                    <Sparkles className="w-3.5 h-3.5" /> Create {card.title}
                  </Button>
                </Card>
              ))}
            </div>

            {/* Active Public Rooms & My Hosted Rooms */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              <Card className="p-5 glass-card border-border/70 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-bold text-foreground flex items-center gap-2">
                    <Users className="w-4 h-4 text-primary" /> Open Public Arena Rooms
                  </h3>
                  <Button size="sm" variant="ghost" onClick={() => void loadHub()} className="h-7 text-xs">
                    Refresh
                  </Button>
                </div>
                {loadingHub ? (
                  <p className="text-xs text-muted-foreground">Scanning active arenas...</p>
                ) : publicRooms.length === 0 ? (
                  <p className="text-xs text-muted-foreground py-4">
                    No public examination rooms open right now. Create one or join with a private room code.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {publicRooms.map((r) => (
                      <div
                        key={r.id}
                        className="p-3 rounded-xl border border-border/60 bg-secondary/30 flex items-center justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <Badge variant="outline" className="text-[9px] uppercase font-mono">
                              {r.room_code}
                            </Badge>
                            <Badge variant="secondary" className="text-[9px] uppercase">
                              {r.arena_mode.replace("_", " ")}
                            </Badge>
                          </div>
                          <p className="text-xs font-bold text-foreground truncate mt-1">{r.title}</p>
                          <p className="text-[11px] text-muted-foreground">
                            {r.subject || "Clinical Sciences"} • {r.station_ids?.length || 0} stations
                          </p>
                        </div>
                        <Button size="sm" onClick={() => void handleJoinByCode(r.room_code)} className="shrink-0">
                          Join
                        </Button>
                      </div>
                    ))}
                  </div>
                )}
              </Card>

              <Card className="p-5 glass-card border-border/70 space-y-3">
                <h3 className="text-sm font-bold text-foreground flex items-center gap-2">
                  <BarChart3 className="w-4 h-4 text-accent" /> My Hosted Arenas &amp; Drafts
                </h3>
                {myRooms.length === 0 ? (
                  <p className="text-xs text-muted-foreground py-4">
                    Examinations you create or save as drafts appear here for launch, duplication, or report review.
                  </p>
                ) : (
                  <div className="space-y-2 max-h-96 overflow-y-auto pr-1">
                    {myRooms.map((r) => (
                      <div
                        key={r.id}
                        className="p-3 rounded-xl border border-border/60 bg-secondary/30 flex flex-wrap items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Badge variant="outline" className="text-[9px] font-mono">
                              {r.room_code}
                            </Badge>
                            <Badge
                              variant={r.status === "completed" ? "secondary" : "default"}
                              className="text-[9px] uppercase"
                            >
                              {r.status}
                            </Badge>
                            <Badge variant="outline" className="text-[9px] uppercase">
                              {r.arena_mode.replace("_", " ")}
                            </Badge>
                          </div>
                          <p className="text-xs font-bold text-foreground truncate mt-1">{r.title}</p>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          {r.status === "draft" ? (
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => setEditingRoom(r)}
                              className="h-7 text-xs gap-1"
                            >
                              <FileEdit className="w-3 h-3" /> Edit
                            </Button>
                          ) : (
                            <Button
                              size="sm"
                              onClick={() => navigate(`/clinical-lab/arena/${r.id}`)}
                              className="h-7 text-xs"
                            >
                              {r.status === "completed" ? "View Report" : "Enter Room"}
                            </Button>
                          )}
                          <Button
                            size="sm"
                            variant="outline"
                            title={r.template_id ? "Already in Mock Exam Bank" : "Add Quiz to Mock Examination Centre Bank"}
                            disabled={Boolean(r.template_id)}
                            onClick={async () => {
                              try {
                                const res = await publishArenaToMockBank(r.id);
                                toast.success(`"${res.title}" added to Mock Examination Centre Bank!`);
                                void loadHub();
                              } catch (err: any) {
                                toast.error(err.message || "Could not publish to Mock Exam Bank");
                              }
                            }}
                            className="h-7 text-[11px] gap-1"
                          >
                            <BookOpen className="w-3 h-3" />
                            {r.template_id ? "In Mock Bank" : "Add to Mock Bank"}
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            title="Duplicate Examination"
                            onClick={() => void handleDuplicate(r)}
                            className="h-7 w-7 p-0"
                          >
                            <Copy className="w-3.5 h-3.5" />
                          </Button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </Card>
            </div>
          </>
        )}
      </main>
    </div>
  );
}
