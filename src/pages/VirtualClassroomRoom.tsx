import { useState, useEffect, useRef, useCallback } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  Video, VideoOff, Mic, MicOff, Share2, Hand, MessageSquare,
  HelpCircle, Users, LogOut, Radio, ThumbsUp, Send, CheckCircle2,
  AlertCircle, Sparkles, Loader2, Volume2, Maximize2, ShieldCheck,
  Disc, Info, ChevronRight, X, Lock, KeyRound, FileUp, Download, Square, ScreenShare,
  Clock, RefreshCw, Image as ImageIcon, PlusCircle, Wifi, MoreVertical, Bell, ChevronDown, PenTool, Copy, Check, Smile, BarChart3
} from "lucide-react";
import { toast } from "sonner";
import {
  createPeerConnection,
  createMeetingRecordingStream,
  createDynamicMeetingRecorder,
  fetchIceServers,
  captureScreenShareStream,
  isScreenShareSupported,
  syncPeerSendersAndRenegotiate,
  ensureBidirectionalTransceivers,
  applyAdaptiveVideoBitrate,
  collectDetailedPeerStats,
  type IceServerConfig,
  type ConnectionDiagnostics,
  type DetailedPeerStats,
  type WebRtcDiagnosticEvent,
  type DynamicMeetingRecorderController,
} from "@/lib/webrtcService";
import {
  fetchClassByRoomId,
  trackAttendanceJoin,
  fetchClassQA,
  submitClassQuestion,
  upvoteClassQA,
  answerClassQA,
  toggleRaiseHand,
  fetchHandRaises,
  fetchUserHandRaiseStatus,
  approveHandRaise,
  removeHandRaise,
  updateClassStatus,
  extendVirtualClassSession,
  updateVirtualClassMediaPermissions,
  endClassAndGenerateRecording,
  submitPreJoinAnswer,
} from "@/lib/virtualClassService";
import {
  syncServerTimeOffset,
  getSyncedNowMs,
  computeSessionCountdown,
  evaluateJoinAccess,
  formatCountdownDuration,
  sendSessionReminderNotification,
  VIRTUAL_CLASS_JOIN_WINDOW_MINUTES,
  type SessionCountdownState,
  type JoinAccessEvaluation,
} from "@/lib/classroomTiming";
import {
  SharedContentLightbox,
  type SharedLightboxContent,
} from "@/components/classroom/SharedContentLightbox";
import {
  VirtualClassPreJoin,
  type PreJoinMediaResult,
} from "@/components/classroom/VirtualClassPreJoin";
import {
  OptionalClassWhiteboard,
  type WhiteboardConfig,
  type WhiteboardElement,
  type WhiteboardOpMessage,
} from "@/components/classroom/OptionalClassWhiteboard";
import {
  ClassroomPollPanel,
  type ClassroomPollMessage,
  type ClassroomPollState,
} from "@/components/classroom/ClassroomPollPanel";
import { VirtualClass, ClassQAItem, ClassHandRaise } from "@/types/virtualClasses";

interface ChatMessage {
  id: string;
  senderName: string;
  senderRole?: string;
  text: string;
  time: string;
  isHost?: boolean;
  imageUrl?: string;
  imageName?: string;
}

function isImageResourceUrl(url: string | null | undefined): boolean {
  if (!url) return false;
  return /\.(png|jpe?g|webp|gif)(\?.*)?$/i.test(url);
}

/**
 * Checks whether a MediaStream currently has at least one live, unmuted video track.
 */
function streamHasLiveVideo(stream: MediaStream | null | undefined): boolean {
  if (!stream) return false;
  return stream
    .getVideoTracks()
    .some((t) => t.enabled && t.readyState === "live");
}

/**
 * Renders a single remote WebRTC participant tile (video muted; audio is played
 * once per peer by RemotePeerAudio to avoid echo/duplication with the main stage).
 */
function RemotePeerTile({
  peer,
  isSpeaking,
  isHandRaised,
  activeReactionEmoji,
  onEnlarge,
  compact = false,
}: {
  peer: { userId: string; name: string; stream: MediaStream; isHost?: boolean; hasVideo?: boolean; isScreenSharing?: boolean };
  isSpeaking?: boolean;
  isHandRaised?: boolean;
  activeReactionEmoji?: string;
  onEnlarge?: () => void;
  compact?: boolean;
}) {
  const videoElRef = useRef<HTMLVideoElement | null>(null);
  const [, setTrackVersion] = useState(0);

  useEffect(() => {
    const bump = () => setTrackVersion((v) => v + 1);
    const stream = peer.stream;
    stream.addEventListener("addtrack", bump);
    stream.addEventListener("removetrack", bump);

    const tracks = stream.getVideoTracks();
    tracks.forEach((t) => {
      t.addEventListener("mute", bump);
      t.addEventListener("unmute", bump);
      t.addEventListener("ended", bump);
    });

    return () => {
      stream.removeEventListener("addtrack", bump);
      stream.removeEventListener("removetrack", bump);
      tracks.forEach((t) => {
        t.removeEventListener("mute", bump);
        t.removeEventListener("unmute", bump);
        t.removeEventListener("ended", bump);
      });
    };
  }, [peer.stream, peer.hasVideo]);

  const hasVideo = streamHasLiveVideo(peer.stream) && peer.hasVideo !== false;

  useEffect(() => {
    if (hasVideo && videoElRef.current && videoElRef.current.srcObject !== peer.stream) {
      videoElRef.current.srcObject = peer.stream;
      videoElRef.current.play().catch(() => {});
    }
  }, [hasVideo, peer.stream]);

  return (
    <div
      className={`relative bg-slate-900 rounded-xl border overflow-hidden shadow-lg shrink-0 group ${
        compact ? "w-28 h-20" : "w-40 h-28"
      } ${
        isSpeaking ? "border-emerald-400 ring-2 ring-emerald-400/60" : "border-border/60"
      }`}
    >
      {hasVideo ? (
        <video
          ref={videoElRef}
          autoPlay
          playsInline
          muted
          className="w-full h-full object-cover"
        />
      ) : (
        <div className="w-full h-full flex items-center justify-center">
          <div className="w-10 h-10 rounded-full bg-primary/30 flex items-center justify-center text-primary font-bold text-sm">
            {peer.name.charAt(0).toUpperCase()}
          </div>
        </div>
      )}
      {activeReactionEmoji && (
        <div className="absolute top-1.5 right-8 z-20 text-base sm:text-lg leading-none bg-black/75 rounded-full px-1.5 py-0.5 border border-white/20 shadow-md animate-bounce">
          {activeReactionEmoji}
        </div>
      )}
      {isHandRaised && (
        <div
          className="absolute top-1.5 left-1.5 z-10 flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-amber-500 text-slate-950 font-bold text-[9px] shadow-md animate-pulse"
          title={`${peer.name} raised hand`}
        >
          <Hand className="w-2.5 h-2.5" />
          {!compact && <span>Hand</span>}
        </div>
      )}
      {hasVideo && onEnlarge && (
        <button
          type="button"
          onClick={onEnlarge}
          title="Enlarge stream"
          className="absolute top-1.5 right-1.5 p-1 rounded-md bg-black/70 text-white hover:bg-primary transition-opacity opacity-90 sm:opacity-0 sm:group-hover:opacity-100"
        >
          <Maximize2 className="w-3 h-3" />
        </button>
      )}
      <div className="absolute bottom-1.5 left-1.5 px-1.5 py-0.5 rounded bg-black/70 text-[9px] text-white truncate max-w-[90%] flex items-center gap-1">
        {isSpeaking && <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse shrink-0" />}
        <span className="truncate">
          {peer.name}
          {peer.isHost && " (Host)"}
        </span>
      </div>
    </div>
  );
}

/**
 * Plays a single remote peer's audio track without duplicating sound across stage/tiles.
 * Surfaces browser autoplay blocks so a user gesture immediately unlocks playback.
 */
function RemotePeerAudio({
  stream,
  onAutoplayBlocked,
  onAutoplayPlaying,
}: {
  stream: MediaStream;
  onAutoplayBlocked?: () => void;
  onAutoplayPlaying?: () => void;
}) {
  const audioElRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    const el = audioElRef.current;
    if (!el) return;

    const tryPlay = (forceRebind = false) => {
      if (forceRebind || el.srcObject !== stream) {
        el.srcObject = stream;
      }
      if (stream.getAudioTracks().length === 0) return;
      el.muted = false;
      el.play()
        .then(() => {
          onAutoplayPlaying?.();
        })
        .catch((err: unknown) => {
          const name = (err as { name?: string } | null)?.name;
          if (name === "NotAllowedError") {
            onAutoplayBlocked?.();
          }
        });
    };

    tryPlay(true);

    const onUnmute = () => tryPlay(true);
    const attachTrackPlay = (t: MediaStreamTrack) => {
      if (t.kind === "audio") {
        t.addEventListener("unmute", onUnmute);
      }
    };
    stream.getAudioTracks().forEach(attachTrackPlay);

    const onAddTrack = (ev: MediaStreamTrackEvent) => {
      if (ev.track) attachTrackPlay(ev.track);
      tryPlay(true);
    };
    stream.addEventListener("addtrack", onAddTrack);
    return () => {
      stream.removeEventListener("addtrack", onAddTrack);
      stream.getAudioTracks().forEach((t) => t.removeEventListener("unmute", onUnmute));
    };
  }, [stream, onAutoplayBlocked, onAutoplayPlaying]);

  return <audio ref={audioElRef} data-classroom-remote-audio="true" autoPlay playsInline />;
}

/**
 * Renders the featured remote presenter/host video stream on the main stage.
 */
function StageRemoteVideo({ stream }: { stream: MediaStream }) {
  const elRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    const el = elRef.current;
    if (!el) return;
    const ensurePlay = () => {
      if (el.srcObject !== stream) {
        el.srcObject = stream;
      }
      el.play().catch(() => {});
    };
    ensurePlay();

    const attachTrackListeners = (t: MediaStreamTrack) => {
      t.addEventListener("unmute", ensurePlay);
    };
    stream.getTracks().forEach(attachTrackListeners);

    const onAddTrack = (ev: MediaStreamTrackEvent) => {
      if (ev.track) attachTrackListeners(ev.track);
      ensurePlay();
    };
    stream.addEventListener("addtrack", onAddTrack);
    return () => {
      stream.removeEventListener("addtrack", onAddTrack);
      stream.getTracks().forEach((t) => t.removeEventListener("unmute", ensurePlay));
    };
  }, [stream]);

  return (
    <video
      ref={elRef}
      autoPlay
      playsInline
      muted
      className="w-full h-full object-contain"
    />
  );
}

export default function VirtualClassroomRoom() {
  const { roomId } = useParams<{ roomId: string }>();
  const navigate = useNavigate();

  const [user, setUser] = useState<any>(null);
  const [profile, setProfile] = useState<any>(null);
  const [virtualClass, setVirtualClass] = useState<VirtualClass | null>(null);
  const [loading, setLoading] = useState(true);
  const [isPasscodeVerified, setIsPasscodeVerified] = useState(true);
  const [passcodeAttempt, setPasscodeAttempt] = useState("");

  // Pre-join attendee intake question state
  const [preJoinModalOpen, setPreJoinModalOpen] = useState(false);
  const [preJoinAnswer, setPreJoinAnswer] = useState("");
  const [isSubmittingPreJoin, setIsSubmittingPreJoin] = useState(false);

  // Participant roles & states
  const [isHost, setIsHost] = useState(false);
  const [attendeeCount, setAttendeeCount] = useState(1);
  const [isRecording, setIsRecording] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const dynamicRecorderRef = useRef<DynamicMeetingRecorderController | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);
  const recordingTimerRef = useRef<any>(null);
  const [isUploadingResource, setIsUploadingResource] = useState(false);
  const resourceInputRef = useRef<HTMLInputElement>(null);
  const [handRaised, setHandRaised] = useState(false);
  const [canSpeak, setCanSpeak] = useState(false); // Host approved hand raise

  // Media streams & pre-join gate
  const [hasEnteredClassroom, setHasEnteredClassroom] = useState(false);
  const [audioAutoplayBlocked, setAudioAutoplayBlocked] = useState(false);
  const [availableAudioDevices, setAvailableAudioDevices] = useState<MediaDeviceInfo[]>([]);
  const [availableVideoDevices, setAvailableVideoDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedAudioDeviceId, setSelectedAudioDeviceId] = useState<string>("");
  const [selectedVideoDeviceId, setSelectedVideoDeviceId] = useState<string>("");
  const [videoActive, setVideoActive] = useState(false);
  const [micActive, setMicActive] = useState(false);
  const [isScreenSharing, setIsScreenSharing] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const screenStreamRef = useRef<MediaStream | null>(null);

  // Shared content zoom/enlarge lightbox
  const [lightboxContent, setLightboxContent] = useState<SharedLightboxContent | null>(null);
  const [mobilePanelOpen, setMobilePanelOpen] = useState(false);
  const [classInfoOpen, setClassInfoOpen] = useState(false);
  const [isUploadingChatImage, setIsUploadingChatImage] = useState(false);
  const chatImageInputRef = useRef<HTMLInputElement>(null);

  // Authoritative server-synced classroom countdown
  const [serverOffsetMs, setServerOffsetMs] = useState<number>(0);
  const [countdown, setCountdown] = useState<SessionCountdownState | null>(null);
  const [joinAccess, setJoinAccess] = useState<JoinAccessEvaluation | null>(null);
  const [reminderEnabled, setReminderEnabled] = useState(false);
  const [isExtendingSession, setIsExtendingSession] = useState(false);
  const autoCompletionTriggeredRef = useRef(false);

  // Host-managed participant media permissions
  const [allowParticipantScreenShare, setAllowParticipantScreenShare] = useState(true);
  const [mutedParticipantIds, setMutedParticipantIds] = useState<string[]>([]);
  const [blockedScreenShareIds, setBlockedScreenShareIds] = useState<string[]>([]);

  // Live speaking detection & Presence roster
  const [speakingUserIds, setSpeakingUserIds] = useState<Set<string>>(new Set());
  const [peerConnectionStates, setPeerConnectionStates] = useState<Map<string, RTCPeerConnectionState>>(new Map());
  const [presenceParticipants, setPresenceParticipants] = useState<Array<{
    userId: string;
    name: string;
    isHost: boolean;
    micActive: boolean;
    videoActive: boolean;
    isScreenSharing: boolean;
    handRaised?: boolean;
  }>>([]);
  const [linkCopiedInRoom, setLinkCopiedInRoom] = useState(false);

  // WebRTC Mesh Peer Connections & Remote Streams
  const peerConnectionsRef = useRef<Map<string, RTCPeerConnection>>(new Map());
  const remoteStreamsRef = useRef<Map<string, MediaStream>>(new Map());
  const pendingIceCandidatesRef = useRef<Map<string, RTCIceCandidateInit[]>>(new Map());
  const iceConfigRef = useRef<IceServerConfig | null>(null);
  const [peerDiagnostics, setPeerDiagnostics] = useState<Map<string, ConnectionDiagnostics>>(new Map());
  const [detailedPeerStats, setDetailedPeerStats] = useState<Map<string, DetailedPeerStats>>(new Map());
  const [webrtcLogs, setWebrtcLogs] = useState<WebRtcDiagnosticEvent[]>([]);
  const [diagnosticsOpen, setDiagnosticsOpen] = useState(false);
  const makingOfferMapRef = useRef<Map<string, boolean>>(new Map());
  const peerLeaveGraceTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  const persistentAudioCtxRef = useRef<AudioContext | null>(null);
  const [remotePeers, setRemotePeers] = useState<Array<{
    userId: string;
    name: string;
    stream: MediaStream;
    isHost?: boolean;
    canSpeak?: boolean;
    isScreenSharing?: boolean;
    hasVideo?: boolean;
    hasAudio?: boolean;
  }>>([]);
  const [activeScreenSharer, setActiveScreenSharer] = useState<{ userId: string; name: string } | null>(null);
  const activeScreenSharersMapRef = useRef<Map<string, { userId: string; name: string }>>(new Map());
  const autoReconnectAttemptsRef = useRef<Map<string, { count: number; lastAt: number }>>(new Map());
  const recentPeerOfferAtRef = useRef<Map<string, number>>(new Map());
  const ignoringOfferMapRef = useRef<Map<string, boolean>>(new Map());
  const peerJoinNonceRef = useRef<Map<string, string | number>>(new Map());
  const myJoinNonceRef = useRef<string>(`${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);
  const navigateRef = useRef(navigate);
  navigateRef.current = navigate;
  const channelRef = useRef<any>(null);
  const profileNameRef = useRef<string>("Participant");
  const canSpeakRef = useRef<boolean>(false);
  const handRaisedRef = useRef<boolean>(false);
  const isHostRef = useRef<boolean>(false);
  const peakParticipantsRef = useRef<number>(0);
  const mediaStateRef = useRef<{ micActive: boolean; videoActive: boolean; isScreenSharing: boolean }>({
    micActive: false,
    videoActive: false,
    isScreenSharing: false,
  });

  // Optional Collaborative Whiteboard (disabled by default until enabled by Host)
  const [whiteboardConfig, setWhiteboardConfig] = useState<WhiteboardConfig>({
    enabled: false,
    isOpen: false,
    drawMode: "host_only",
    allowedUserIds: [],
    activePage: 0,
    pageCount: 1,
  });
  const [whiteboardElements, setWhiteboardElements] = useState<WhiteboardElement[]>([]);
  const [whiteboardVisibleLocally, setWhiteboardVisibleLocally] = useState(false);
  const whiteboardConfigRef = useRef(whiteboardConfig);
  whiteboardConfigRef.current = whiteboardConfig;
  const whiteboardElementsRef = useRef(whiteboardElements);
  whiteboardElementsRef.current = whiteboardElements;
  const whiteboardCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const whiteboardCaptureStreamRef = useRef<MediaStream | null>(null);
  const [, setWhiteboardCaptureVersion] = useState(0);

  const handleWhiteboardCanvasReady = useCallback((canvas: HTMLCanvasElement | null) => {
    whiteboardCanvasRef.current = canvas;
    if (canvas && typeof canvas.captureStream === "function") {
      try {
        whiteboardCaptureStreamRef.current?.getTracks().forEach((t) => t.stop());
      } catch {
        // ignore stop errors
      }
      whiteboardCaptureStreamRef.current = canvas.captureStream(24);
      setWhiteboardCaptureVersion((v) => v + 1);
    } else {
      try {
        whiteboardCaptureStreamRef.current?.getTracks().forEach((t) => t.stop());
      } catch {
        // ignore stop errors
      }
      whiteboardCaptureStreamRef.current = null;
      setWhiteboardCaptureVersion((v) => v + 1);
    }
  }, []);

  const applyWhiteboardMessage = (msg: WhiteboardOpMessage) => {
    if (msg.kind === "wb_chunk") {
      setWhiteboardElements((prev) => {
        const idx = prev.findIndex((e) => e.id === msg.id);
        if (idx >= 0) {
          const updated = [...prev];
          updated[idx] = {
            ...updated[idx],
            points: [...updated[idx].points, ...msg.points],
          };
          return updated;
        }
        return [
          ...prev,
          {
            id: msg.id,
            pageIndex: msg.pageIndex,
            authorId: msg.authorId,
            tool: msg.tool,
            color: msg.color,
            size: msg.size,
            points: [...msg.points],
          },
        ];
      });
    } else if (msg.kind === "wb_add") {
      setWhiteboardElements((prev) => {
        const idx = prev.findIndex((e) => e.id === msg.element.id);
        if (idx >= 0) {
          const updated = [...prev];
          updated[idx] = msg.element;
          return updated;
        }
        return [...prev, msg.element];
      });
    } else if (msg.kind === "wb_remove") {
      setWhiteboardElements((prev) => prev.filter((e) => e.id !== msg.id));
    } else if (msg.kind === "wb_clear_page") {
      setWhiteboardElements((prev) => prev.filter((e) => e.pageIndex !== msg.pageIndex));
    } else if (msg.kind === "wb_snapshot") {
      setWhiteboardConfig(msg.config);
      setWhiteboardVisibleLocally(Boolean(msg.config.enabled && msg.config.isOpen));
      setWhiteboardElements(msg.elements);
    }
  };

  const broadcastWhiteboardConfig = (nextConfig: WhiteboardConfig) => {
    setWhiteboardConfig(nextConfig);
    setWhiteboardVisibleLocally(Boolean(nextConfig.enabled && nextConfig.isOpen));
    channelRef.current?.send({
      type: "broadcast",
      event: "whiteboard_config",
      payload: nextConfig,
    });
  };

  const handleHostUpdateWhiteboardConfig = (patch: Partial<WhiteboardConfig>) => {
    if (!isHost) return;
    const nextConfig: WhiteboardConfig = { ...whiteboardConfigRef.current, ...patch };
    broadcastWhiteboardConfig(nextConfig);
  };

  const sendWhiteboardOp = (msg: WhiteboardOpMessage) => {
    if (msg.kind !== "wb_chunk") {
      // Chunks for local sender are already rendered live via activeDraftRef inside OptionalClassWhiteboard
      applyWhiteboardMessage(msg);
    } else {
      applyWhiteboardMessage(msg);
    }
    channelRef.current?.send({
      type: "broadcast",
      event: "whiteboard_op",
      payload: msg,
    });
  };

  const appendWebRtcLog = (
    event: string,
    peerId?: string,
    pc?: RTCPeerConnection | null,
    detail?: string
  ) => {
    const entry: WebRtcDiagnosticEvent = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      timestamp: new Date().toISOString(),
      roomId: virtualClass?.id || roomId || "unknown",
      participantId: user?.id || "anon",
      peerId,
      event,
      connectionState: pc?.connectionState,
      iceState: pc?.iceConnectionState,
      signalingState: pc?.signalingState,
      detail,
    };
    setWebrtcLogs((prev) => [entry, ...prev].slice(0, 120));
  };

  useEffect(() => {
    profileNameRef.current = profile?.name || "Participant";
  }, [profile?.name]);

  useEffect(() => {
    canSpeakRef.current = canSpeak;
  }, [canSpeak]);

  useEffect(() => {
    handRaisedRef.current = handRaised;
  }, [handRaised]);

  useEffect(() => {
    isHostRef.current = isHost;
  }, [isHost]);

  useEffect(() => {
    mediaStateRef.current = { micActive, videoActive, isScreenSharing };
    if (channelRef.current && user?.id) {
      channelRef.current.track({
        userId: user.id,
        name: profileNameRef.current,
        isHost: isHostRef.current,
        micActive,
        videoActive,
        isScreenSharing,
        handRaised,
        joinedAt: new Date().toISOString(),
      }).catch(() => {});
    }
  }, [micActive, videoActive, isScreenSharing, handRaised, user?.id]);

  useEffect(() => {
    if (virtualClass?.peak_participants) {
      peakParticipantsRef.current = Math.max(peakParticipantsRef.current, virtualClass.peak_participants);
    }
  }, [virtualClass?.peak_participants]);

  // Real-time Chat
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [chatInput, setChatInput] = useState("");
  const chatBottomRef = useRef<HTMLDivElement>(null);

  // Q&A System
  const [qaItems, setQaItems] = useState<ClassQAItem[]>([]);
  const [questionInput, setQuestionInput] = useState("");
  const [answeringId, setAnsweringId] = useState<string | null>(null);
  const [answerInput, setAnswerInput] = useState("");

  // Hand raise queue (Host view)
  const [handRaises, setHandRaises] = useState<ClassHandRaise[]>([]);

  // Active side panel
  const [activeTab, setActiveTab] = useState<"chat" | "qa" | "polls" | "participants" | "queue">("chat");

  // Live Reactions & Real-time Polls
  interface FloatingReaction {
    id: string;
    userId: string;
    userName: string;
    emoji: string;
    leftPct: number;
  }
  const [floatingReactions, setFloatingReactions] = useState<FloatingReaction[]>([]);
  const [peerReactionMap, setPeerReactionMap] = useState<Record<string, { emoji: string; expiresAt: number }>>({});
  const [activePoll, setActivePoll] = useState<ClassroomPollState | null>(null);
  const activePollRef = useRef<ClassroomPollState | null>(null);
  activePollRef.current = activePoll;

  // Load session & room (keyed solely by roomId so router updates never re-initialize media)
  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      if (!session?.user) {
        navigateRef.current("/auth");
        return;
      }
      setUser(session.user);
      loadClassData(session.user.id);
    });

    return () => {
      // Cleanup media tracks, screen share, and recording timers on unmount
      if (localStreamRef.current) {
        localStreamRef.current.getTracks().forEach((track) => track.stop());
      }
      if (screenStreamRef.current) {
        screenStreamRef.current.getTracks().forEach((track) => track.stop());
      }
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== "inactive") {
        try {
          mediaRecorderRef.current.stop();
        } catch (err) {
          console.debug("Recorder stop notice:", err);
        }
      }
      if (dynamicRecorderRef.current) {
        dynamicRecorderRef.current.stop();
        dynamicRecorderRef.current = null;
      }
      if (recordingTimerRef.current) {
        clearInterval(recordingTimerRef.current);
      }
    };
  }, [roomId]);

  const loadClassData = async (userId: string) => {
    if (!roomId) return;
    try {
      setLoading(true);
      const [offset, userProfile, cls] = await Promise.all([
        syncServerTimeOffset(),
        supabase.from("profiles").select("*").eq("id", userId).maybeSingle(),
        fetchClassByRoomId(roomId, userId),
      ]);
      setServerOffsetMs(offset);

      if (userProfile.data) setProfile(userProfile.data);

      if (!cls) {
        toast.error("Classroom session not found");
        navigate("/virtual-classes");
        return;
      }

      setVirtualClass(cls);
      setAllowParticipantScreenShare(cls.allow_participant_screen_share !== false);
      setMutedParticipantIds(cls.muted_participant_ids || []);
      setBlockedScreenShareIds(cls.blocked_screen_share_ids || []);

      // Check if user is host or co-host
      const isUserHost = cls.host_id === userId || cls.co_host_ids?.includes(userId);
      setIsHost(isUserHost);

      // Restore attendee hand-raise / speaking approval state across refreshes
      if (!isUserHost) {
        const myRaise = await fetchUserHandRaiseStatus(cls.id, userId);
        if (myRaise) {
          setHandRaised(true);
          setCanSpeak(Boolean(myRaise.is_approved));
        }
      }

      // Compute initial persistent countdown & 5-minute participant join access immediately
      const initCountdown = computeSessionCountdown({
        scheduledStart: cls.scheduled_start,
        scheduledEnd: cls.scheduled_end,
        durationMinutes: cls.duration_minutes,
        status: cls.status,
        endedAt: cls.actual_ended_at,
        serverOffsetMs: offset,
      });
      setCountdown(initCountdown);
      setJoinAccess(
        evaluateJoinAccess({
          scheduledStart: cls.scheduled_start,
          scheduledEnd: cls.scheduled_end,
          durationMinutes: cls.duration_minutes,
          status: cls.status,
          endedAt: cls.actual_ended_at,
          isInstant: cls.is_instant,
          isHostBypass: isUserHost,
          joinWindowMinutes: VIRTUAL_CLASS_JOIN_WINDOW_MINUTES,
          serverOffsetMs: offset,
        })
      );

      // Passcode validation
      if (cls.passcode && !isUserHost) {
        const storedPasscode = sessionStorage.getItem(`passcode_class_${cls.id}`);
        if (storedPasscode === cls.passcode) {
          setIsPasscodeVerified(true);
        } else {
          setIsPasscodeVerified(false);
        }
      } else {
        setIsPasscodeVerified(true);
      }

      // Check if pre-join question is set and user is attendee
      if (cls.pre_join_question && !isUserHost) {
        const sessionKey = `pre_join_${cls.id}_${userId}`;
        const alreadyAnswered = sessionStorage.getItem(sessionKey);
        if (!alreadyAnswered) {
          const { data: reg } = await supabase
            .from("class_registrations")
            .select("pre_join_answer")
            .eq("class_id", cls.id)
            .eq("user_id", userId)
            .maybeSingle();

          if (!reg || !reg.pre_join_answer) {
            setPreJoinModalOpen(true);
          }
        }
      }

      // Track attendance
      await trackAttendanceJoin(cls.id, userId);

      // Load Q&A
      const qa = await fetchClassQA(cls.id);
      setQaItems(qa);

      // Load live hand raise queue for all participants and host
      const raises = await fetchHandRaises(cls.id);
      setHandRaises(raises);

      // Initial chat welcome
      setMessages([
        {
          id: "welcome-1",
          senderName: "System",
          text: `Welcome to "${cls.title}". Participants and hosts can use their microphone, camera, and screen share, or raise a hand and post in Q&A.`,
          time: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
        },
        {
          id: "welcome-2",
          senderName: cls.host?.name || "Host",
          senderRole: "Host",
          isHost: true,
          text: cls.host_announcements || "Welcome everyone! Feel free to post your questions in the Q&A panel.",
          time: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
        },
      ]);

      // Initial connected count
      setAttendeeCount(1);
    } catch (err) {
      console.error("Error loading classroom:", err);
      toast.error("Failed to connect to virtual room");
    } finally {
      setLoading(false);
    }
  };

  // Helper: flush any ICE candidates buffered before remoteDescription was applied
  const flushPendingIceCandidates = async (remoteUserId: string, pc: RTCPeerConnection) => {
    const queued = pendingIceCandidatesRef.current.get(remoteUserId);
    if (!queued || queued.length === 0) return;
    pendingIceCandidatesRef.current.delete(remoteUserId);
    for (const candidate of queued) {
      try {
        await pc.addIceCandidate(new RTCIceCandidate(candidate));
      } catch (err) {
        console.warn(`[Webinar] Failed flushing ICE candidate for ${remoteUserId}:`, err);
      }
    }
  };

  const getCurrentLocalMediaStream = () => {
    const tracks: MediaStreamTrack[] = [];
    const vTrack = mediaStateRef.current.isScreenSharing
      ? screenStreamRef.current?.getVideoTracks()[0]
      : localStreamRef.current?.getVideoTracks()[0];
    const aTrack = localStreamRef.current?.getAudioTracks()[0];
    if (vTrack && vTrack.readyState === "live") tracks.push(vTrack);
    if (aTrack && aTrack.readyState === "live") tracks.push(aTrack);
    return tracks.length > 0 ? new MediaStream(tracks) : null;
  };

  const unlockRemoteAudioPlayback = () => {
    if (typeof document === "undefined") return;
    const audios = document.querySelectorAll<HTMLAudioElement>('audio[data-classroom-remote-audio="true"]');
    let stillBlocked = false;
    audios.forEach((el) => {
      el.play().catch((err: unknown) => {
        const name = (err as { name?: string } | null)?.name;
        if (name === "NotAllowedError") stillBlocked = true;
      });
    });
    if (!stillBlocked) {
      setAudioAutoplayBlocked(false);
    }
  };

  // Automatically unlock classroom <audio> elements on the user's next tap/click inside the classroom
  useEffect(() => {
    if (!hasEnteredClassroom) return;
    const handleUnlock = () => {
      unlockRemoteAudioPlayback();
    };
    window.addEventListener("pointerdown", handleUnlock, { passive: true });
    window.addEventListener("keydown", handleUnlock, { passive: true });
    return () => {
      window.removeEventListener("pointerdown", handleUnlock);
      window.removeEventListener("keydown", handleUnlock);
    };
  }, [hasEnteredClassroom]);

  const handlePreJoinConfirm = (result: PreJoinMediaResult) => {
    unlockRemoteAudioPlayback();
    if (result.stream) {
      localStreamRef.current = result.stream;
      const aTrack = result.stream.getAudioTracks()[0];
      if (aTrack) {
        appendWebRtcLog("local_track_acquired", undefined, null, `prejoin-audio:${aTrack.label}`);
        aTrack.onended = () => {
          appendWebRtcLog("local_track_ended", undefined, null, "audio ended");
          setMicActive(false);
          void syncLocalTracksToPeers();
        };
      }
      const vTrack = result.stream.getVideoTracks()[0];
      if (vTrack) {
        appendWebRtcLog("local_track_acquired", undefined, null, `prejoin-video:${vTrack.label}`);
        vTrack.onended = () => {
          appendWebRtcLog("local_track_ended", undefined, null, "video ended");
          setVideoActive(false);
          if (!mediaStateRef.current.isScreenSharing) attachVideoStream(null);
          void syncLocalTracksToPeers();
        };
      }
    } else {
      localStreamRef.current = null;
    }

    mediaStateRef.current = {
      micActive: result.micActive,
      videoActive: result.videoActive,
      isScreenSharing: false,
    };
    setMicActive(result.micActive);
    setVideoActive(result.videoActive);
    setAvailableAudioDevices(result.audioDevices);
    setAvailableVideoDevices(result.videoDevices);
    setSelectedAudioDeviceId(result.audioDeviceId);
    setSelectedVideoDeviceId(result.videoDeviceId);
    setHasEnteredClassroom(true);
  };

  const switchAudioDevice = async (deviceId: string) => {
    setSelectedAudioDeviceId(deviceId);
    if (!micActive) return;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          deviceId: deviceId ? { exact: deviceId } : undefined,
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      const newTrack = stream.getAudioTracks()[0];
      if (!newTrack) return;
      appendWebRtcLog("local_track_acquired", undefined, null, `switch-audio:${newTrack.label}`);
      newTrack.onended = () => {
        appendWebRtcLog("local_track_ended", undefined, null, "audio ended");
        setMicActive(false);
        void syncLocalTracksToPeers();
      };
      if (!localStreamRef.current) {
        localStreamRef.current = new MediaStream();
      }
      localStreamRef.current.getAudioTracks().forEach((t) => {
        t.stop();
        localStreamRef.current!.removeTrack(t);
      });
      localStreamRef.current.addTrack(newTrack);
      await syncLocalTracksToPeers();
      toast.success("Switched microphone");
    } catch (err: unknown) {
      const msg = (err as { message?: string } | null)?.message || "Could not switch microphone";
      toast.error(msg);
    }
  };

  const switchVideoDevice = async (deviceId: string) => {
    setSelectedVideoDeviceId(deviceId);
    if (!videoActive) return;
    try {
      const peerTotal = peerConnectionsRef.current.size;
      const camStream = await navigator.mediaDevices.getUserMedia({
        video: {
          deviceId: deviceId ? { exact: deviceId } : undefined,
          width: { ideal: peerTotal >= 4 ? 640 : 960, max: 1280 },
          height: { ideal: peerTotal >= 4 ? 360 : 540, max: 720 },
          frameRate: { ideal: peerTotal >= 4 ? 15 : 24, max: 24 },
        },
      });
      const newTrack = camStream.getVideoTracks()[0];
      if (!newTrack) return;
      appendWebRtcLog("local_track_acquired", undefined, null, `switch-video:${newTrack.label}`);
      newTrack.onended = () => {
        appendWebRtcLog("local_track_ended", undefined, null, "video ended");
        setVideoActive(false);
        if (!mediaStateRef.current.isScreenSharing) attachVideoStream(null);
        void syncLocalTracksToPeers();
      };
      if (!localStreamRef.current) {
        localStreamRef.current = new MediaStream();
      }
      localStreamRef.current.getVideoTracks().forEach((t) => {
        t.stop();
        localStreamRef.current!.removeTrack(t);
      });
      localStreamRef.current.addTrack(newTrack);
      if (!mediaStateRef.current.isScreenSharing) {
        attachVideoStream(localStreamRef.current);
      }
      await syncLocalTracksToPeers();
      toast.success("Switched camera");
    } catch (err: unknown) {
      const msg = (err as { message?: string } | null)?.message || "Could not switch camera";
      toast.error(msg);
    }
  };

  // Helper: sync current active audio/video/screen tracks to all peer connections & renegotiate
  const syncLocalTracksToPeers = async (
    overrideScreenSharing?: boolean
  ) => {
    const sharingNow = overrideScreenSharing ?? mediaStateRef.current.isScreenSharing;
    const activeVideoTrack = sharingNow
      ? screenStreamRef.current?.getVideoTracks()[0] || null
      : localStreamRef.current?.getVideoTracks()[0] || null;
    const activeVideoStream = sharingNow
      ? screenStreamRef.current
      : localStreamRef.current;
    const activeAudioTrack = localStreamRef.current?.getAudioTracks()[0] || null;
    const activeAudioStream = localStreamRef.current;

    console.debug("[WebRTC] syncLocalTracksToPeers", {
      peerCount: peerConnectionsRef.current.size,
      sharingNow,
      hasVideoTrack: Boolean(activeVideoTrack),
      hasAudioTrack: Boolean(activeAudioTrack),
    });

    await Promise.allSettled(
      Array.from(peerConnectionsRef.current.entries()).map(async ([remoteUserId, pc]) => {
        await applyAdaptiveVideoBitrate(
          pc,
          peerConnectionsRef.current.size,
          sharingNow
        );
        await syncPeerSendersAndRenegotiate(pc, {
          videoTrack: activeVideoTrack,
          videoStream: activeVideoStream,
          audioTrack: activeAudioTrack,
          audioStream: activeAudioStream,
          onRenegotiate: async () => {
            if (!user || !channelRef.current || pc.connectionState === "closed") return;
            if (makingOfferMapRef.current.get(remoteUserId)) return;
            makingOfferMapRef.current.set(remoteUserId, true);
            try {
              appendWebRtcLog("negotiation_started", remoteUserId, pc, "Sender sync renegotiation");
              await ensureBidirectionalTransceivers(pc, getCurrentLocalMediaStream(), "offer");
              const offer = await pc.createOffer();
              await pc.setLocalDescription(offer);
              channelRef.current.send({
                type: "broadcast",
                event: "webrtc_offer",
                payload: {
                  fromUserId: user.id,
                  toUserId: remoteUserId,
                  name: profileNameRef.current,
                  joinNonce: myJoinNonceRef.current,
                  sdp: offer,
                },
              });
              appendWebRtcLog("offer_created", remoteUserId, pc);
            } catch (err) {
              console.warn(`[TutoringRoom/Webinar] Renegotiation offer failed for ${remoteUserId}:`, err);
            } finally {
              makingOfferMapRef.current.set(remoteUserId, false);
            }
          },
        });
      })
    );

    // Notify peers so remote tiles refresh immediately on mute/unmute/camera/screen toggle
    if (user && channelRef.current) {
      channelRef.current.send({
        type: "broadcast",
        event: "media_state_updated",
        payload: {
          userId: user.id,
          hasVideo: Boolean(activeVideoTrack && activeVideoTrack.enabled && activeVideoTrack.readyState === "live"),
          hasAudio: Boolean(activeAudioTrack && activeAudioTrack.enabled && activeAudioTrack.readyState === "live"),
          isScreenSharing: sharingNow,
        },
      });
    }
  };

  // Authoritative persistent countdown timer (never resets on refresh or reconnect)
  useEffect(() => {
    if (!virtualClass) return;

    const recalc = () => {
      const next = computeSessionCountdown({
        scheduledStart: virtualClass.scheduled_start,
        scheduledEnd: virtualClass.scheduled_end,
        durationMinutes: virtualClass.duration_minutes,
        status: virtualClass.status,
        endedAt: virtualClass.actual_ended_at,
        serverOffsetMs,
      });
      setCountdown(next);

      const nextAccess = evaluateJoinAccess({
        scheduledStart: virtualClass.scheduled_start,
        scheduledEnd: virtualClass.scheduled_end,
        durationMinutes: virtualClass.duration_minutes,
        status: virtualClass.status,
        endedAt: virtualClass.actual_ended_at,
        isInstant: virtualClass.is_instant,
        isHostBypass: isHostRef.current,
        joinWindowMinutes: VIRTUAL_CLASS_JOIN_WINDOW_MINUTES,
        serverOffsetMs,
      });
      setJoinAccess((prev) => {
        if (prev?.reason === "too_early" && nextAccess.canJoin && user?.id) {
          toast.success("Classroom entry window is now open!");
          void sendSessionReminderNotification({
            userId: user.id,
            sessionKey: `vc_unlock_${virtualClass.id}`,
            title: `Class Open: ${virtualClass.title}`,
            message: "The 5-minute join window is open. Joining live classroom now.",
            actionUrl: `/virtual-classes/room/${virtualClass.room_id}`,
          });
        }
        return nextAccess;
      });

      // Automatically execute completion workflow only when a session's authoritative
      // end time has genuinely elapsed (and never within 15s of startMs as a clock-skew safeguard).
      const elapsedSinceStartMs = next.endMs - next.startMs - next.seconds * 1000;
      if (
        next.phase === "ended" &&
        virtualClass.status === "live" &&
        isHostRef.current &&
        !autoCompletionTriggeredRef.current &&
        Date.now() + serverOffsetMs - next.startMs >= 15_000 &&
        elapsedSinceStartMs >= 15_000
      ) {
        autoCompletionTriggeredRef.current = true;
        endClassAndGenerateRecording(
          virtualClass.id,
          virtualClass.title,
          recordingSeconds
        ).then(() => {
          setVirtualClass((prev) =>
            prev ? { ...prev, status: "ended", actual_ended_at: new Date().toISOString() } : prev
          );
          channelRef.current?.send({
            type: "broadcast",
            event: "class_status_changed",
            payload: { status: "ended" },
          });
          toast.info("Scheduled session time ended. Redirecting to summary...");
          navigate(`/virtual-classes/summary/${virtualClass.room_id}`);
        }).catch((err) => {
          console.error("Auto-completion error:", err);
        });
      }
    };

    recalc();
    const interval = setInterval(recalc, 1000);
    const onVisibilityOrFocus = () => {
      syncServerTimeOffset(true)
        .then((off) => setServerOffsetMs(off))
        .catch(() => {});
      recalc();
    };

    window.addEventListener("focus", onVisibilityOrFocus);
    window.addEventListener("online", onVisibilityOrFocus);
    document.addEventListener("visibilitychange", onVisibilityOrFocus);

    return () => {
      clearInterval(interval);
      window.removeEventListener("focus", onVisibilityOrFocus);
      window.removeEventListener("online", onVisibilityOrFocus);
      document.removeEventListener("visibilitychange", onVisibilityOrFocus);
    };
  }, [
    virtualClass?.id,
    virtualClass?.scheduled_start,
    virtualClass?.scheduled_end,
    virtualClass?.duration_minutes,
    virtualClass?.status,
    virtualClass?.actual_ended_at,
    serverOffsetMs,
    navigate,
  ]);

  // Live audio level speaking detector across local + remote participants
  // Keyed only by actual audio track IDs so video/screen-share metadata changes never recreate AudioContext.
  const audioTrackMonitorKey = [
    micActive ? (localStreamRef.current?.getAudioTracks().map((t) => t.id).join(",") || "mic-on") : "mic-off",
    ...remotePeers.map(
      (p) => `${p.userId}:${p.stream.getAudioTracks().map((t) => `${t.id}-${t.readyState}`).join(",")}`
    ),
  ].join("|");

  useEffect(() => {
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioCtx) return;

    const monitors: Array<{ userId: string; analyser: AnalyserNode; source: MediaStreamAudioSourceNode; data: Uint8Array }> = [];
    let ctx = persistentAudioCtxRef.current;

    const addStreamMonitor = (uid: string, stream: MediaStream | null | undefined) => {
      if (!ctx || !stream) return;
      const liveAudio = stream.getAudioTracks().filter((t) => t.readyState === "live" && t.enabled);
      if (liveAudio.length === 0) return;
      try {
        const audioOnly = new MediaStream(liveAudio);
        const source = ctx.createMediaStreamSource(audioOnly);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        source.connect(analyser);
        monitors.push({ userId: uid, analyser, source, data: new Uint8Array(analyser.frequencyBinCount) });
      } catch {
        // Ignore browser audio-context restrictions
      }
    };

    try {
      if (!ctx || ctx.state === "closed") {
        ctx = new AudioCtx();
        persistentAudioCtxRef.current = ctx;
      }
      if (ctx.state === "suspended") {
        ctx.resume().catch(() => {});
      }
      if (user?.id && micActive) {
        addStreamMonitor(user.id, localStreamRef.current);
      }
      remotePeers.forEach((p) => {
        addStreamMonitor(p.userId, p.stream);
      });
    } catch {
      ctx = null;
    }

    if (monitors.length === 0) {
      setSpeakingUserIds(new Set());
      return;
    }

    const timer = setInterval(() => {
      const active = new Set<string>();
      for (const m of monitors) {
        m.analyser.getByteFrequencyData(m.data);
        let sum = 0;
        for (let i = 0; i < m.data.length; i++) sum += m.data[i];
        const avg = sum / m.data.length;
        if (avg > 14) active.add(m.userId);
      }
      setSpeakingUserIds((prev) => {
        if (prev.size === active.size && [...prev].every((id) => active.has(id))) return prev;
        return active;
      });
    }, 250);

    return () => {
      clearInterval(timer);
      monitors.forEach((m) => {
        try {
          m.source.disconnect();
        } catch {
          // ignore
        }
      });
    };
  }, [audioTrackMonitorKey, user?.id]);

  // Periodic getStats() telemetry sampler for Host/Dev diagnostics & true media-flow monitoring
  useEffect(() => {
    if (!user?.id || (!diagnosticsOpen && !isHost && !import.meta.env.DEV)) return;
    const sampleAll = async () => {
      const entries = Array.from(peerConnectionsRef.current.entries());
      if (entries.length === 0) {
        setDetailedPeerStats(new Map());
        return;
      }
      const results = await Promise.all(
        entries.map(async ([peerId, pc]) => {
          const stats = await collectDetailedPeerStats(
            peerId,
            pc,
            localStreamRef.current,
            remoteStreamsRef.current.get(peerId) ?? null
          );
          return [peerId, stats] as const;
        })
      );
      setDetailedPeerStats(new Map(results));
    };
    void sampleAll();
    const t = setInterval(() => void sampleAll(), diagnosticsOpen ? 2500 : 6000);
    return () => clearInterval(t);
  }, [diagnosticsOpen, isHost, user?.id, remotePeers.length]);

  // Setup Supabase Realtime channel with Presence and broadcast sync (following Tutor Marketplace's
  // proven startup order: await ICE/TURN config BEFORE subscribing and use stable refs to prevent teardowns)
  const isRoomLockedEarly = Boolean(!isHost && joinAccess?.reason === "too_early");
  const realtimeSessionStartedRef = useRef(false);
  if (virtualClass?.id && user?.id && hasEnteredClassroom && joinAccess !== null && !isRoomLockedEarly) {
    realtimeSessionStartedRef.current = true;
  }
  // Once the user has entered the active Realtime classroom, keep canConnectRealtime latched so
  // session extensions (+15m) or countdown state updates never tear down live WebRTC peer connections.
  const canConnectRealtime = Boolean(
    virtualClass?.id &&
      user?.id &&
      hasEnteredClassroom &&
      (realtimeSessionStartedRef.current || (joinAccess !== null && !isRoomLockedEarly))
  );
  useEffect(() => {
    if (!canConnectRealtime || !virtualClass?.id || !user?.id) return;

    const classId = virtualClass.id;
    const roomSlug = virtualClass.room_id;
    const hostId = virtualClass.host_id;
    const userId = user.id;
    let isDisposed = false;
    let activeChannel: ReturnType<typeof supabase.channel> | null = null;
    const disconnectTimers = new Map<string, ReturnType<typeof setTimeout>>();

    const getCompositeLocalStream = () => {
      const tracks: MediaStreamTrack[] = [];
      const videoTrack = mediaStateRef.current.isScreenSharing
        ? screenStreamRef.current?.getVideoTracks()[0]
        : localStreamRef.current?.getVideoTracks()[0];
      const audioTrack = localStreamRef.current?.getAudioTracks()[0];
      if (videoTrack && videoTrack.readyState === "live") tracks.push(videoTrack);
      if (audioTrack && audioTrack.readyState === "live") tracks.push(audioTrack);
      return tracks.length > 0 ? new MediaStream(tracks) : null;
    };

    const resetStalePeerConnection = (remoteUserId: string, reason: string) => {
      const oldPc = peerConnectionsRef.current.get(remoteUserId);
      if (oldPc) {
        appendWebRtcLog("peer_connection_reset", remoteUserId, oldPc, reason);
        try {
          oldPc.close();
        } catch {
          // ignore close errors
        }
        peerConnectionsRef.current.delete(remoteUserId);
      }
      remoteStreamsRef.current.delete(remoteUserId);
      pendingIceCandidatesRef.current.delete(remoteUserId);
      makingOfferMapRef.current.delete(remoteUserId);
      recentPeerOfferAtRef.current.delete(remoteUserId);
      autoReconnectAttemptsRef.current.delete(remoteUserId);
      const pendingTimer = disconnectTimers.get(remoteUserId);
      if (pendingTimer) {
        clearTimeout(pendingTimer);
        disconnectTimers.delete(remoteUserId);
      }
    };

    const scheduleIceRestartOffer = (remoteUserId: string, pc: RTCPeerConnection, reason: string) => {
      if (isDisposed || !activeChannel || pc.connectionState === "closed") return;
      const now = Date.now();
      const rec = autoReconnectAttemptsRef.current.get(remoteUserId) ?? { count: 0, lastAt: 0 };
      const backoffMs = Math.min(24000, 3000 * Math.pow(2, rec.count));
      if (rec.count >= 4 || now - rec.lastAt < backoffMs || makingOfferMapRef.current.get(remoteUserId)) return;

      autoReconnectAttemptsRef.current.set(remoteUserId, { count: rec.count + 1, lastAt: now });
      appendWebRtcLog("reconnection_started", remoteUserId, pc, `${reason} (attempt ${rec.count + 1}/4)`);
      console.warn(`[Webinar] Scheduling ICE restart for ${remoteUserId} (${reason}, attempt ${rec.count + 1})`);
      void (async () => {
        makingOfferMapRef.current.set(remoteUserId, true);
        try {
          if (isDisposed || pc.connectionState === "closed") return;
          pc.restartIce();
          if (pc.signalingState === "stable" && activeChannel) {
            await ensureBidirectionalTransceivers(pc, getCompositeLocalStream(), "offer");
            const offer = await pc.createOffer({ iceRestart: true });
            await pc.setLocalDescription(offer);
            activeChannel.send({
              type: "broadcast",
              event: "webrtc_offer",
              payload: {
                fromUserId: userId,
                toUserId: remoteUserId,
                name: profileNameRef.current,
                joinNonce: myJoinNonceRef.current,
                sdp: offer,
              },
            });
            appendWebRtcLog("offer_created", remoteUserId, pc, "ICE restart offer");
          }
        } catch (err) {
          console.warn(`[Webinar] Auto ICE restart failed for ${remoteUserId}:`, err);
        } finally {
          makingOfferMapRef.current.set(remoteUserId, false);
        }
      })();
    };

    // Helper to setup a peer connection to a remote participant
    const getOrCreatePeerConnection = (remoteUserId: string, remoteUserName: string) => {
      let pc = peerConnectionsRef.current.get(remoteUserId);
      if (!pc || pc.connectionState === "closed") {
        pc = createPeerConnection(
          remoteUserId,
          getCompositeLocalStream(),
          (track, stream) => {
            const existingStream = remoteStreamsRef.current.get(remoteUserId) ?? new MediaStream();
            // Prune any previously ended track of the same kind before adding the replacement track
            existingStream.getTracks().forEach((t) => {
              if (t.kind === track.kind && t.readyState === "ended" && t.id !== track.id) {
                existingStream.removeTrack(t);
              }
            });
            if (!existingStream.getTracks().some((t) => t.id === track.id)) {
              existingStream.addTrack(track);
            }
            stream.getTracks().forEach((t) => {
              if (t.readyState === "live" && !existingStream.getTracks().some((ex) => ex.id === t.id)) {
                existingStream.addTrack(t);
              }
            });
            remoteStreamsRef.current.set(remoteUserId, existingStream);
            appendWebRtcLog("remote_track_received", remoteUserId, pc, `kind=${track.kind}`);

            const refreshRemotePeer = () => {
              // Clone a fresh MediaStream wrapper so <RemotePeerAudio>, <RemotePeerTile>, and
              // <StageRemoteVideo> always detect updated tracks and re-bind srcObject reliably.
              const syncedStream = new MediaStream(
                existingStream.getTracks().filter((t) => t.readyState === "live")
              );
              remoteStreamsRef.current.set(remoteUserId, syncedStream);
              setRemotePeers((prev) => {
                const prevPeer = prev.find((p) => p.userId === remoteUserId);
                const others = prev.filter((p) => p.userId !== remoteUserId);
                return [
                  ...others,
                  {
                    userId: remoteUserId,
                    name: remoteUserName || prevPeer?.name || "Participant",
                    stream: syncedStream,
                    isHost: hostId === remoteUserId,
                    hasVideo: streamHasLiveVideo(syncedStream),
                    hasAudio: syncedStream.getAudioTracks().some((t) => t.enabled && t.readyState === "live"),
                    isScreenSharing: prevPeer?.isScreenSharing,
                  },
                ];
              });
            };

            track.addEventListener("unmute", refreshRemotePeer);
            track.addEventListener("mute", refreshRemotePeer);
            track.addEventListener("ended", refreshRemotePeer);
            refreshRemotePeer();
          },
          (candidate) => {
            activeChannel?.send({
              type: "broadcast",
              event: "webrtc_ice_candidate",
              payload: { fromUserId: userId, toUserId: remoteUserId, candidate },
            });
          },
          (state) => {
            setPeerConnectionStates((prev) => {
              const next = new Map(prev);
              next.set(remoteUserId, state);
              return next;
            });

            const pendingTimer = disconnectTimers.get(remoteUserId);
            if (state === "connected") {
              if (pendingTimer) {
                clearTimeout(pendingTimer);
                disconnectTimers.delete(remoteUserId);
              }
              const hadRetries = (autoReconnectAttemptsRef.current.get(remoteUserId)?.count ?? 0) > 0;
              autoReconnectAttemptsRef.current.set(remoteUserId, { count: 0, lastAt: 0 });
              appendWebRtcLog(hadRetries ? "reconnection_succeeded" : "peer_connected", remoteUserId, pc);
              void applyAdaptiveVideoBitrate(pc!, peerConnectionsRef.current.size, mediaStateRef.current.isScreenSharing);
            } else if (state === "disconnected") {
              appendWebRtcLog("peer_disconnected", remoteUserId, pc, "Monitoring ICE recovery");
              if (!pendingTimer) {
                disconnectTimers.set(
                  remoteUserId,
                  setTimeout(() => {
                    disconnectTimers.delete(remoteUserId);
                    if (pc && (pc.connectionState === "disconnected" || pc.connectionState === "failed")) {
                      scheduleIceRestartOffer(remoteUserId, pc, "prolonged-disconnect");
                    }
                  }, 3500)
                );
              }
            } else if (state === "failed") {
              appendWebRtcLog("peer_failed", remoteUserId, pc);
              if (pendingTimer) {
                clearTimeout(pendingTimer);
                disconnectTimers.delete(remoteUserId);
              }
              scheduleIceRestartOffer(remoteUserId, pc!, "connection-failed");
            } else if (state === "closed") {
              if (pendingTimer) {
                clearTimeout(pendingTimer);
                disconnectTimers.delete(remoteUserId);
              }
              peerConnectionsRef.current.delete(remoteUserId);
              remoteStreamsRef.current.delete(remoteUserId);
              pendingIceCandidatesRef.current.delete(remoteUserId);
              makingOfferMapRef.current.delete(remoteUserId);
              setRemotePeers((prev) => prev.filter((p) => p.userId !== remoteUserId));
            }
          },
          iceConfigRef.current ?? undefined,
          (diag) => {
            setPeerDiagnostics((prev) => {
              const next = new Map(prev);
              next.set(remoteUserId, diag);
              return next;
            });
          },
          {
            onIceStateChange: (iceState) => {
              appendWebRtcLog("ice_state_changed", remoteUserId, pc, `ice=${iceState}`);
            },
          }
        );
        peerConnectionsRef.current.set(remoteUserId, pc);
      }
      return pc;
    };

    const startChannel = async () => {
      // Await TURN + STUN config BEFORE opening signalling so every RTCPeerConnection gets TURN relay support
      const cfg = await fetchIceServers();
      if (isDisposed) return;
      iceConfigRef.current = cfg;
      console.info(
        `[Webinar] ICE servers ready — hasTurn=${cfg.hasTurn}, count=${cfg.iceServers.length}`
      );

      const channelName = `webinar-${classId}`;
      const channel = supabase.channel(channelName, {
        config: { presence: { key: userId } },
      });
      activeChannel = channel;
      channelRef.current = channel;

      // WebRTC Signalling Handlers
      channel
        .on("broadcast", { event: "webrtc_peer_join" }, async ({ payload }) => {
          if (payload.userId === userId) return;
          if (payload.toUserId && payload.toUserId !== userId) return;
          const graceTimer = peerLeaveGraceTimersRef.current.get(payload.userId);
          if (graceTimer) {
            clearTimeout(graceTimer);
            peerLeaveGraceTimersRef.current.delete(payload.userId);
          }

          // Detect peer browser refresh / session restart via joinNonce and replace stale RTCPeerConnection
          const incomingNonce = payload.joinNonce;
          const prevNonce = peerJoinNonceRef.current.get(payload.userId);
          if (incomingNonce && prevNonce !== undefined && prevNonce !== incomingNonce) {
            resetStalePeerConnection(payload.userId, "Peer rejoined with fresh joinNonce");
          }
          if (incomingNonce) {
            peerJoinNonceRef.current.set(payload.userId, incomingNonce);
          }

          const pc = getOrCreatePeerConnection(payload.userId, payload.name);
          appendWebRtcLog("participant_joined", payload.userId, pc, payload.name);

          setRemotePeers((prev) => {
            if (prev.some((p) => p.userId === payload.userId)) return prev;
            const emptyStream = remoteStreamsRef.current.get(payload.userId) ?? new MediaStream();
            remoteStreamsRef.current.set(payload.userId, emptyStream);
            return [
              ...prev,
              {
                userId: payload.userId,
                name: payload.name || "Participant",
                stream: emptyStream,
                isHost: hostId === payload.userId,
                hasVideo: false,
                hasAudio: false,
              },
            ];
          });

          // Deterministic initial offer initiator (userId > remoteUserId) eliminates simultaneous offer races.
          // The lower-ID peer acknowledges once (if needed) so the higher-ID peer always drives the initial handshake.
          const isDeterministicInitiator = userId > payload.userId;
          if (!isDeterministicInitiator) {
            if (!payload.isReadyAck) {
              channel.send({
                type: "broadcast",
                event: "webrtc_peer_join",
                payload: {
                  userId,
                  toUserId: payload.userId,
                  name: profileNameRef.current,
                  isHost: isHostRef.current,
                  canSpeak: canSpeakRef.current,
                  joinNonce: myJoinNonceRef.current,
                  isReadyAck: true,
                },
              });
            }
            return;
          }

          const now = Date.now();
          const lastOfferAt = recentPeerOfferAtRef.current.get(payload.userId) ?? 0;
          if (
            pc.connectionState === "connected" &&
            now - lastOfferAt < 6000
          ) {
            return;
          }
          if (makingOfferMapRef.current.get(payload.userId) || pc.signalingState !== "stable") {
            return;
          }

          makingOfferMapRef.current.set(payload.userId, true);
          try {
            recentPeerOfferAtRef.current.set(payload.userId, now);
            appendWebRtcLog("negotiation_started", payload.userId, pc, "Deterministic join offer");
            await ensureBidirectionalTransceivers(pc, getCompositeLocalStream(), "offer");
            const offer = await pc.createOffer();
            await pc.setLocalDescription(offer);
            channel.send({
              type: "broadcast",
              event: "webrtc_offer",
              payload: {
                fromUserId: userId,
                toUserId: payload.userId,
                name: profileNameRef.current,
                joinNonce: myJoinNonceRef.current,
                sdp: offer,
              },
            });
            appendWebRtcLog("offer_created", payload.userId, pc);
          } catch (err) {
            console.warn("Error creating WebRTC offer:", err);
          } finally {
            makingOfferMapRef.current.set(payload.userId, false);
          }
        })
        .on("broadcast", { event: "webrtc_offer" }, async ({ payload }) => {
          if (payload.toUserId !== userId) return;
          if (payload.joinNonce) {
            const prevNonce = peerJoinNonceRef.current.get(payload.fromUserId);
            if (prevNonce !== undefined && prevNonce !== payload.joinNonce) {
              resetStalePeerConnection(payload.fromUserId, "Fresh offer joinNonce mismatch");
            }
            peerJoinNonceRef.current.set(payload.fromUserId, payload.joinNonce);
          }
          const pc = getOrCreatePeerConnection(payload.fromUserId, payload.name);
          try {
            const isPolite = userId < payload.fromUserId;
            const makingOffer = Boolean(makingOfferMapRef.current.get(payload.fromUserId));
            const offerCollision = makingOffer || pc.signalingState !== "stable";

            const shouldIgnore = !isPolite && offerCollision;
            ignoringOfferMapRef.current.set(payload.fromUserId, shouldIgnore);
            if (shouldIgnore) {
              appendWebRtcLog("offer_collision_ignored", payload.fromUserId, pc, "Impolite peer ignored colliding offer");
              return;
            }
            if (offerCollision && isPolite) {
              await pc.setLocalDescription({ type: "rollback" } as RTCSessionDescriptionInit);
              appendWebRtcLog("offer_collision_rollback", payload.fromUserId, pc, "Polite peer rolled back cleanly");
            }

            await pc.setRemoteDescription(new RTCSessionDescription(payload.sdp));
            ignoringOfferMapRef.current.set(payload.fromUserId, false);
            // CRITICAL: Upgrade remote-created transceivers from recvonly -> sendrecv AND attach
            // any active local tracks BEFORE createAnswer() so BOTH directions transmit simultaneously.
            await ensureBidirectionalTransceivers(pc, getCompositeLocalStream(), "answer");
            await flushPendingIceCandidates(payload.fromUserId, pc);
            const answer = await pc.createAnswer();
            await pc.setLocalDescription(answer);
            channel.send({
              type: "broadcast",
              event: "webrtc_answer",
              payload: { fromUserId: userId, toUserId: payload.fromUserId, sdp: answer },
            });
            appendWebRtcLog("answer_sent", payload.fromUserId, pc);
          } catch (err) {
            console.warn("Error handling WebRTC offer:", err);
          }
        })
        .on("broadcast", { event: "webrtc_answer" }, async ({ payload }) => {
          if (payload.toUserId !== userId) return;
          const pc = peerConnectionsRef.current.get(payload.fromUserId);
          if (pc && pc.signalingState === "have-local-offer") {
            try {
              await pc.setRemoteDescription(new RTCSessionDescription(payload.sdp));
              await flushPendingIceCandidates(payload.fromUserId, pc);
              appendWebRtcLog("answer_received", payload.fromUserId, pc);
            } catch (err) {
              console.warn("Error setting remote answer:", err);
            }
          }
        })
        .on("broadcast", { event: "webrtc_ice_candidate" }, async ({ payload }) => {
          if (payload.toUserId !== userId || !payload.candidate) return;
          if (ignoringOfferMapRef.current.get(payload.fromUserId)) return;
          const pc = peerConnectionsRef.current.get(payload.fromUserId);
          if (pc && pc.remoteDescription) {
            try {
              await pc.addIceCandidate(new RTCIceCandidate(payload.candidate));
            } catch (err) {
              console.warn("Error adding ICE candidate:", err);
            }
          } else {
            const existing = pendingIceCandidatesRef.current.get(payload.fromUserId) ?? [];
            if (existing.length < 40) {
              existing.push(payload.candidate);
              pendingIceCandidatesRef.current.set(payload.fromUserId, existing);
            }
          }
        })
        .on("broadcast", { event: "media_state_updated" }, ({ payload }) => {
          setRemotePeers((prev) =>
            prev.map((p) =>
              p.userId === payload.userId
                ? {
                    ...p,
                    hasVideo: payload.hasVideo ?? p.hasVideo,
                    hasAudio: payload.hasAudio ?? p.hasAudio,
                    isScreenSharing: payload.isScreenSharing ?? p.isScreenSharing,
                  }
                : p
            )
          );
        })
        .on("broadcast", { event: "screen_share_status" }, ({ payload }) => {
          const sharerName = payload.userName || "Participant";
          if (payload.isSharing) {
            activeScreenSharersMapRef.current.set(payload.userId, { userId: payload.userId, name: sharerName });
            setActiveScreenSharer({ userId: payload.userId, name: sharerName });
          } else {
            activeScreenSharersMapRef.current.delete(payload.userId);
            setActiveScreenSharer((prev) => {
              if (prev?.userId !== payload.userId) return prev;
              const remaining = Array.from(activeScreenSharersMapRef.current.values());
              return remaining[0] ?? null;
            });
          }
          setRemotePeers((prev) =>
            prev.map((p) =>
              p.userId === payload.userId ? { ...p, isScreenSharing: Boolean(payload.isSharing) } : p
            )
          );
        })
        .on("broadcast", { event: "host_media_control" }, ({ payload }) => {
          if (payload.targetUserId !== userId) return;
          if (payload.action === "mute_mic") {
            setMutedParticipantIds((prev) => (prev.includes(userId) ? prev : [...prev, userId]));
            if (localStreamRef.current) {
              localStreamRef.current.getAudioTracks().forEach((t) => {
                t.enabled = false;
              });
            }
            mediaStateRef.current = { ...mediaStateRef.current, micActive: false };
            setMicActive(false);
            channel.send({
              type: "broadcast",
              event: "media_state_updated",
              payload: { userId, hasAudio: false },
            });
            toast.warning("Your microphone was muted by the host.");
          } else if (payload.action === "allow_mic") {
            setMutedParticipantIds((prev) => prev.filter((id) => id !== userId));
            toast.success("Host restored your microphone permission.");
          } else if (payload.action === "revoke_screen") {
            setBlockedScreenShareIds((prev) => (prev.includes(userId) ? prev : [...prev, userId]));
            if (screenStreamRef.current) {
              void stopScreenSharing();
            }
            toast.warning("Host disabled screen sharing for your account.");
          } else if (payload.action === "allow_screen") {
            setBlockedScreenShareIds((prev) => prev.filter((id) => id !== userId));
            toast.success("Host allowed screen sharing for your account.");
          }
        })
        .on("broadcast", { event: "room_permissions_updated" }, ({ payload }) => {
          if (typeof payload.allowParticipantScreenShare === "boolean") {
            setAllowParticipantScreenShare(payload.allowParticipantScreenShare);
            if (!payload.allowParticipantScreenShare && !isHostRef.current && screenStreamRef.current) {
              void stopScreenSharing();
              toast.warning("Host restricted screen sharing to host only.");
            }
          }
        })
        .on("broadcast", { event: "session_extended" }, ({ payload }) => {
          autoCompletionTriggeredRef.current = false;
          setVirtualClass((prev) =>
            prev
              ? {
                  ...prev,
                  duration_minutes: payload.durationMinutes,
                  scheduled_end: payload.scheduledEnd,
                }
              : prev
          );
          toast.info(`Host extended the session by ${payload.addedMinutes} minutes.`);
        })
        .on("broadcast", { event: "class_reaction" }, ({ payload }) => {
          const item = {
            id: payload.id || `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            userId: payload.userId,
            userName: payload.userName || "Participant",
            emoji: payload.emoji || "👏",
            leftPct: typeof payload.leftPct === "number" ? payload.leftPct : 18 + Math.random() * 64,
          };
          setFloatingReactions((prev) => [...prev.slice(-14), item]);
          setPeerReactionMap((prev) => ({
            ...prev,
            [item.userId]: { emoji: item.emoji, expiresAt: Date.now() + 4000 },
          }));
          setTimeout(() => {
            setFloatingReactions((prev) => prev.filter((r) => r.id !== item.id));
          }, 3600);
          setTimeout(() => {
            setPeerReactionMap((prev) => {
              const cur = prev[item.userId];
              if (!cur || Date.now() < cur.expiresAt - 50) return prev;
              const next = { ...prev };
              delete next[item.userId];
              return next;
            });
          }, 4100);
        })
        .on("broadcast", { event: "poll_op" }, ({ payload }) => {
          const msg = payload as ClassroomPollMessage;
          if (msg.kind === "poll_request_snapshot") {
            if (isHostRef.current && activePollRef.current) {
              channel.send({
                type: "broadcast",
                event: "poll_op",
                payload: {
                  kind: "poll_snapshot",
                  targetUserId: msg.fromUserId,
                  poll: activePollRef.current,
                } satisfies ClassroomPollMessage,
              });
            }
            return;
          }
          if (msg.kind === "poll_snapshot") {
            if (msg.targetUserId && msg.targetUserId !== userId) return;
            setActivePoll(msg.poll);
            return;
          }
          if (msg.kind === "poll_launch") {
            setActivePoll(msg.poll);
            if (!isHostRef.current) {
              toast.info(`New live poll: ${msg.poll.question}`);
            }
          } else if (msg.kind === "poll_vote") {
            setActivePoll((prev) => {
              if (!prev || prev.id !== msg.pollId || !prev.isOpen) return prev;
              return {
                ...prev,
                votes: { ...prev.votes, [msg.userId]: msg.optionId },
              };
            });
          } else if (msg.kind === "poll_close") {
            setActivePoll((prev) =>
              prev && prev.id === msg.pollId ? { ...prev, isOpen: false } : prev
            );
            toast.info("Poll voting ended. Final results are shown.");
          } else if (msg.kind === "poll_clear") {
            setActivePoll((prev) => (prev && prev.id === msg.pollId ? null : prev));
          }
        })
        .on("broadcast", { event: "whiteboard_config" }, ({ payload }) => {
          const cfg = payload as WhiteboardConfig;
          setWhiteboardConfig(cfg);
          setWhiteboardVisibleLocally(Boolean(cfg.enabled && cfg.isOpen));
        })
        .on("broadcast", { event: "whiteboard_op" }, ({ payload }) => {
          const msg = payload as WhiteboardOpMessage;
          if (msg.kind === "wb_request_snapshot") {
            if (isHostRef.current && whiteboardConfigRef.current.enabled) {
              channel.send({
                type: "broadcast",
                event: "whiteboard_op",
                payload: {
                  kind: "wb_snapshot",
                  targetUserId: msg.fromUserId,
                  config: whiteboardConfigRef.current,
                  elements: whiteboardElementsRef.current,
                } satisfies WhiteboardOpMessage,
              });
            }
            return;
          }
          if (msg.kind === "wb_snapshot" && msg.targetUserId && msg.targetUserId !== userId) {
            return;
          }
          if ("authorId" in msg && msg.authorId === userId) {
            return;
          }
          if (msg.kind === "wb_add" && msg.element.authorId === userId) {
            return;
          }
          applyWhiteboardMessage(msg);
        })
        .on(
          "postgres_changes",
          {
            event: "UPDATE",
            schema: "public",
            table: "virtual_classes",
            filter: `id=eq.${classId}`,
          },
          (payload) => {
            const updated = payload.new as Partial<VirtualClass>;
            if (updated.scheduled_end || updated.duration_minutes) {
              autoCompletionTriggeredRef.current = false;
            }
            setVirtualClass((prev) =>
              prev
                ? {
                    ...prev,
                    ...updated,
                    host: prev.host,
                  }
                : prev
            );
            if (typeof updated.allow_participant_screen_share === "boolean") {
              setAllowParticipantScreenShare(updated.allow_participant_screen_share);
            }
            if (Array.isArray(updated.muted_participant_ids)) {
              setMutedParticipantIds(updated.muted_participant_ids);
            }
            if (Array.isArray(updated.blocked_screen_share_ids)) {
              setBlockedScreenShareIds(updated.blocked_screen_share_ids);
            }
          }
        );

      // Real Presence tracking
      channel
        .on("presence", { event: "sync" }, () => {
          const state = channel.presenceState() as Record<string, any[]>;
          const roster: Array<{
            userId: string;
            name: string;
            isHost: boolean;
            micActive: boolean;
            videoActive: boolean;
            isScreenSharing: boolean;
          }> = [];
          Object.entries(state).forEach(([key, entries]) => {
            const latest = entries[entries.length - 1] || {};
            roster.push({
              userId: latest.userId || key,
              name: latest.name || "Participant",
              isHost: Boolean(latest.isHost || latest.userId === hostId),
              micActive: Boolean(latest.micActive),
              videoActive: Boolean(latest.videoActive),
              isScreenSharing: Boolean(latest.isScreenSharing),
              handRaised: Boolean(latest.handRaised),
            });
          });
          setPresenceParticipants(roster);

          // Reconcile active screen sharers from presence for late joiners
          const presenceSharers = roster.filter((r) => r.isScreenSharing);
          presenceSharers.forEach((s) => {
            activeScreenSharersMapRef.current.set(s.userId, { userId: s.userId, name: s.name });
          });
          for (const existingUid of Array.from(activeScreenSharersMapRef.current.keys())) {
            if (!roster.some((r) => r.userId === existingUid && r.isScreenSharing)) {
              activeScreenSharersMapRef.current.delete(existingUid);
            }
          }
          const remoteSharer = presenceSharers.find((r) => r.userId !== userId);
          if (remoteSharer) {
            setActiveScreenSharer((prev) => prev ?? { userId: remoteSharer.userId, name: remoteSharer.name });
            setRemotePeers((prev) =>
              prev.map((p) =>
                p.userId === remoteSharer.userId ? { ...p, isScreenSharing: true } : p
              )
            );
          }

          const activeCount = Object.keys(state).length;
          setAttendeeCount(Math.max(1, activeCount));
          if (isHostRef.current && activeCount > peakParticipantsRef.current) {
            peakParticipantsRef.current = activeCount;
            supabase
              .from("virtual_classes")
              .update({ peak_participants: activeCount })
              .eq("id", classId)
              .then();
          }

          // Reconcile any present remote peer missing an active RTCPeerConnection
          // (recovers from missed initial fire-and-forget join broadcasts during simultaneous joins).
          for (const r of roster) {
            if (!r.userId || r.userId === userId) continue;
            const existingPc = peerConnectionsRef.current.get(r.userId);
            if (existingPc && existingPc.connectionState !== "closed") continue;

            setRemotePeers((prev) => {
              if (prev.some((p) => p.userId === r.userId)) return prev;
              const emptyStream = remoteStreamsRef.current.get(r.userId) ?? new MediaStream();
              remoteStreamsRef.current.set(r.userId, emptyStream);
              return [
                ...prev,
                {
                  userId: r.userId,
                  name: r.name || "Participant",
                  stream: emptyStream,
                  isHost: Boolean(r.isHost || r.userId === hostId),
                  hasVideo: r.videoActive,
                  hasAudio: r.micActive,
                  isScreenSharing: r.isScreenSharing,
                },
              ];
            });

            const now = Date.now();
            if (userId > r.userId) {
              const lastOfferAt = recentPeerOfferAtRef.current.get(r.userId) ?? 0;
              if (now - lastOfferAt < 4000 || makingOfferMapRef.current.get(r.userId)) continue;
              const pc = getOrCreatePeerConnection(r.userId, r.name);
              if (pc.signalingState !== "stable") continue;
              makingOfferMapRef.current.set(r.userId, true);
              recentPeerOfferAtRef.current.set(r.userId, now);
              void (async () => {
                try {
                  appendWebRtcLog("negotiation_started", r.userId, pc, "Presence reconciliation offer");
                  await ensureBidirectionalTransceivers(pc, getCompositeLocalStream(), "offer");
                  const offer = await pc.createOffer();
                  await pc.setLocalDescription(offer);
                  channel.send({
                    type: "broadcast",
                    event: "webrtc_offer",
                    payload: {
                      fromUserId: userId,
                      toUserId: r.userId,
                      name: profileNameRef.current,
                      joinNonce: myJoinNonceRef.current,
                      sdp: offer,
                    },
                  });
                  appendWebRtcLog("offer_created", r.userId, pc);
                } catch (err) {
                  console.warn(`[Webinar] Presence reconciliation offer failed for ${r.userId}:`, err);
                } finally {
                  makingOfferMapRef.current.set(r.userId, false);
                }
              })();
            } else {
              const ackKey = -1; // keep Map<string, number> cleanly keyed below
              void ackKey;
              const lastAckAt = recentPeerOfferAtRef.current.get(`ack:${r.userId}`) ?? 0;
              if (now - lastAckAt >= 4000) {
                recentPeerOfferAtRef.current.set(`ack:${r.userId}`, now);
                channel.send({
                  type: "broadcast",
                  event: "webrtc_peer_join",
                  payload: {
                    userId,
                    toUserId: r.userId,
                    name: profileNameRef.current,
                    isHost: isHostRef.current,
                    canSpeak: canSpeakRef.current,
                    joinNonce: myJoinNonceRef.current,
                    isReadyAck: true,
                  },
                });
              }
            }
          }
        })
        .on("presence", { event: "leave" }, ({ key }) => {
          if (!key || key === userId) return;
          // 8-second grace period so transient WebSocket hiccups do NOT tear down live WebRTC streams
          if (peerLeaveGraceTimersRef.current.has(key)) return;
          appendWebRtcLog("participant_presence_leave_grace", key, peerConnectionsRef.current.get(key));

          const graceTimer = setTimeout(() => {
            peerLeaveGraceTimersRef.current.delete(key);
            const stateNow = activeChannel?.presenceState?.() as Record<string, unknown[]> | undefined;
            const returnedInPresence = Boolean(stateNow && key in stateNow);
            const pcNow = peerConnectionsRef.current.get(key);
            if (returnedInPresence || pcNow?.connectionState === "connected") {
              return;
            }

            appendWebRtcLog("participant_left", key, pcNow, "Closed after grace timeout");
            activeScreenSharersMapRef.current.delete(key);
            recentPeerOfferAtRef.current.delete(key);
            autoReconnectAttemptsRef.current.delete(key);
            makingOfferMapRef.current.delete(key);
            const pendingTimer = disconnectTimers.get(key);
            if (pendingTimer) {
              clearTimeout(pendingTimer);
              disconnectTimers.delete(key);
            }
            if (pcNow) {
              try {
                pcNow.close();
              } catch (err) {
                console.debug("Peer close notice:", err);
              }
              peerConnectionsRef.current.delete(key);
            }
            remoteStreamsRef.current.delete(key);
            pendingIceCandidatesRef.current.delete(key);
            setRemotePeers((prev) => prev.filter((p) => p.userId !== key));
            setActiveScreenSharer((prev) => {
              if (prev?.userId !== key) return prev;
              const remaining = Array.from(activeScreenSharersMapRef.current.values());
              return remaining[0] ?? null;
            });
          }, 8000);

          peerLeaveGraceTimersRef.current.set(key, graceTimer);
        })
        .on("broadcast", { event: "recording_status" }, ({ payload }) => {
          setIsRecording(payload.isRecording);
        })
        .on("broadcast", { event: "resource_updated" }, ({ payload }) => {
          setVirtualClass((prev) => prev ? { ...prev, presentation_slides_url: payload.resourceUrl } : null);
          toast.info("Host shared class notes: " + payload.fileName);
        })
        .on("broadcast", { event: "new_message" }, ({ payload }) => {
          setMessages((prev) => [...prev, payload]);
        })
        .on("broadcast", { event: "hand_raise_updated" }, async ({ payload }) => {
          const updated = await fetchHandRaises(classId);
          setHandRaises(updated);
          if (payload?.userId && payload.userId !== userId && payload.isRaised) {
            toast.info(`${payload.userName || "A participant"} raised their hand`);
          }
        })
        .on("broadcast", { event: "hand_raise_status" }, ({ payload }) => {
          if (payload.userId === userId) {
            if (payload.isApproved) {
              setCanSpeak(true);
              toast.success("The host invited you to speak! Your microphone is now enabled.", {
                duration: 8000,
              });
            } else {
              setCanSpeak(false);
              setMicActive(false);
              if (payload.dismissed) {
                setHandRaised(false);
                toast.info("Hand raise cleared by host.");
              } else {
                toast.info("Speaking permission ended by host.");
              }
            }
          }
        })
        .on("broadcast", { event: "class_status_changed" }, ({ payload }) => {
          if (payload.status === "live") {
            setVirtualClass((prev) => (prev ? { ...prev, status: "live" } : prev));
            toast.success("The host has started the live broadcast!");
          } else if (payload.status === "ended") {
            toast.info("The host has concluded this live class.");
            navigateRef.current(`/virtual-classes/summary/${roomSlug}`);
          }
        })
        .subscribe(async (status) => {
          if (status === "SUBSCRIBED" && !isDisposed) {
            await channel.track({
              userId,
              name: profileNameRef.current,
              isHost: isHostRef.current,
              micActive: mediaStateRef.current.micActive,
              videoActive: mediaStateRef.current.videoActive,
              isScreenSharing: mediaStateRef.current.isScreenSharing,
              handRaised: handRaisedRef.current,
              joinedAt: new Date().toISOString(),
            });
            // Announce peer join to trigger deterministic WebRTC negotiation
            myJoinNonceRef.current = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
            channel.send({
              type: "broadcast",
              event: "webrtc_peer_join",
              payload: {
                userId,
                name: profileNameRef.current,
                isHost: isHostRef.current,
                canSpeak: canSpeakRef.current,
                joinNonce: myJoinNonceRef.current,
              },
            });
            if (!isHostRef.current) {
              channel.send({
                type: "broadcast",
                event: "whiteboard_op",
                payload: { kind: "wb_request_snapshot", fromUserId: userId } satisfies WhiteboardOpMessage,
              });
              channel.send({
                type: "broadcast",
                event: "poll_op",
                payload: { kind: "poll_request_snapshot", fromUserId: userId } satisfies ClassroomPollMessage,
              });
            }
          }
        });
    };

    void startChannel();

    const peerConns = peerConnectionsRef.current;
    const remoteStreams = remoteStreamsRef.current;
    const pendingIce = pendingIceCandidatesRef.current;
    const graceTimers = peerLeaveGraceTimersRef.current;
    const makingOfferMap = makingOfferMapRef.current;

    return () => {
      isDisposed = true;
      disconnectTimers.forEach((t) => clearTimeout(t));
      disconnectTimers.clear();
      graceTimers.forEach((t) => clearTimeout(t));
      graceTimers.clear();
      makingOfferMap.clear();
      if (persistentAudioCtxRef.current && persistentAudioCtxRef.current.state !== "closed") {
        persistentAudioCtxRef.current.close().catch(() => {});
        persistentAudioCtxRef.current = null;
      }
      channelRef.current = null;
      if (activeChannel) {
        supabase.removeChannel(activeChannel);
      }
      // Close all peer connections and clear state
      peerConns.forEach((pc) => {
        try {
          pc.close();
        } catch (err) {
          console.debug("Peer close notice:", err);
        }
      });
      peerConns.clear();
      remoteStreams.clear();
      pendingIce.clear();
      activeScreenSharersMapRef.current.clear();
      recentPeerOfferAtRef.current.clear();
      autoReconnectAttemptsRef.current.clear();
      peerJoinNonceRef.current.clear();
      setRemotePeers([]);
    };
  }, [virtualClass?.id, user?.id, canConnectRealtime]);

  // Scroll chat to bottom
  useEffect(() => {
    chatBottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  // Host & Participant Video, Audio & Screen-Share Permissions
  const isMicMutedByHost = !isHost && Boolean(user?.id && mutedParticipantIds.includes(user.id));
  const isScreenShareBlockedForUser =
    !isHost &&
    (!allowParticipantScreenShare || Boolean(user?.id && blockedScreenShareIds.includes(user.id)));
  const canUseMic = isHost || !isMicMutedByHost;
  const canUseCamera = true; // Participants and hosts can manage their own cameras independently
  const canShareScreen = isHost || !isScreenShareBlockedForUser;

  // Helper: attach / refresh the video element srcObject and call play()
  const attachVideoStream = (stream: MediaStream | null) => {
    if (!videoRef.current) return;
    // Always re-assign srcObject — browsers need this to detect track changes
    videoRef.current.srcObject = stream;
    if (stream) {
      videoRef.current.play().catch((err) => {
        // play() rejection is normal when muted/autoPlay handles it; suppress DOMException
        if (err.name !== "AbortError") console.warn("Video play() rejected:", err);
      });
    }
  };

  // Keep local stage videoRef synced whenever camera/screen share state changes
  useEffect(() => {
    if (isScreenSharing && screenStreamRef.current) {
      attachVideoStream(screenStreamRef.current);
    } else if (videoActive && localStreamRef.current) {
      attachVideoStream(localStreamRef.current);
    } else {
      attachVideoStream(null);
    }
  }, [videoActive, isScreenSharing, hasEnteredClassroom]);

  const toggleVideo = async () => {
    if (!canUseCamera) return;

    if (videoActive) {
      // Turn camera off: replaceTrack(null) via syncLocalTracksToPeers keeps audio & transceiver intact
      if (localStreamRef.current) {
        localStreamRef.current.getVideoTracks().forEach((track) => {
          track.stop();
          localStreamRef.current?.removeTrack(track);
        });
      }
      setVideoActive(false);
      if (!isScreenSharing) {
        attachVideoStream(null);
      }
      appendWebRtcLog("camera_disabled", undefined, null);
      await syncLocalTracksToPeers();
      toast.info("Camera turned off");
    } else {
      try {
        let camStream: MediaStream;
        const peerTotal = peerConnectionsRef.current.size;
        const idealWidth = peerTotal >= 4 ? 640 : 960;
        const idealHeight = peerTotal >= 4 ? 360 : 540;
        const maxFps = peerTotal >= 4 ? 15 : 24;
        try {
          camStream = await navigator.mediaDevices.getUserMedia({
            video: {
              ...(selectedVideoDeviceId ? { deviceId: { ideal: selectedVideoDeviceId } } : {}),
              width: { ideal: idealWidth, max: 1280 },
              height: { ideal: idealHeight, max: 720 },
              frameRate: { ideal: maxFps, max: 24 },
              facingMode: "user",
            },
          });
        } catch {
          camStream = await navigator.mediaDevices.getUserMedia({ video: true });
        }
        const videoTrack = camStream.getVideoTracks()[0];
        appendWebRtcLog("local_track_acquired", undefined, null, `video:${videoTrack.label}`);
        videoTrack.onended = () => {
          appendWebRtcLog("local_track_ended", undefined, null, "video ended");
          setVideoActive(false);
          if (!isScreenSharing) attachVideoStream(null);
          void syncLocalTracksToPeers();
        };

        if (!localStreamRef.current) {
          localStreamRef.current = new MediaStream();
        }
        localStreamRef.current.getVideoTracks().forEach((t) => {
          t.stop();
          localStreamRef.current!.removeTrack(t);
        });
        localStreamRef.current.addTrack(videoTrack);

        if (!isScreenSharing) {
          attachVideoStream(localStreamRef.current);
        }
        setVideoActive(true);
        appendWebRtcLog("camera_enabled", undefined, null);
        await syncLocalTracksToPeers();
        toast.success("Camera started");
      } catch (err: any) {
        console.error("Camera access error:", err);
        if (err.name === "NotAllowedError" || err.name === "PermissionDeniedError") {
          toast.error("Camera permission denied. Please allow camera access in browser settings.");
        } else if (err.name === "NotFoundError" || err.name === "DevicesNotFoundError") {
          toast.error("No camera detected on your device.");
        } else {
          toast.error(`Camera error: ${err.message || "Device busy or unavailable"}`);
        }
      }
    }
  };

  const toggleMic = async () => {
    if (!canUseMic) {
      toast.error("Your microphone has been muted by the host. Raise Hand to request speaking access.");
      return;
    }
    unlockRemoteAudioPlayback();

    if (micActive) {
      if (localStreamRef.current) {
        localStreamRef.current.getAudioTracks().forEach((track) => {
          track.enabled = false;
        });
      }
      setMicActive(false);
      appendWebRtcLog("mic_disabled", undefined, null);
      await syncLocalTracksToPeers();
      toast.info("Microphone muted");
    } else {
      try {
        const existingAudioTracks = (localStreamRef.current?.getAudioTracks() || []).filter(
          (t) => t.readyState === "live"
        );
        if (existingAudioTracks.length > 0) {
          existingAudioTracks.forEach((track) => (track.enabled = true));
        } else {
          const stream = await navigator.mediaDevices.getUserMedia({
            audio: {
              ...(selectedAudioDeviceId ? { deviceId: { ideal: selectedAudioDeviceId } } : {}),
              echoCancellation: true,
              noiseSuppression: true,
              autoGainControl: true,
            },
          });
          const audioTrack = stream.getAudioTracks()[0];
          appendWebRtcLog("local_track_acquired", undefined, null, `audio:${audioTrack.label}`);
          audioTrack.onended = () => {
            appendWebRtcLog("local_track_ended", undefined, null, "audio ended");
            setMicActive(false);
            void syncLocalTracksToPeers();
          };
          if (localStreamRef.current) {
            localStreamRef.current.getAudioTracks().forEach((t) => localStreamRef.current!.removeTrack(t));
            localStreamRef.current.addTrack(audioTrack);
          } else {
            localStreamRef.current = new MediaStream([audioTrack]);
          }
        }
        setMicActive(true);
        appendWebRtcLog("mic_enabled", undefined, null);
        await syncLocalTracksToPeers();
        toast.success("Microphone unmuted");
      } catch (err: any) {
        console.error("Microphone access error:", err);
        if (err.name === "NotAllowedError" || err.name === "PermissionDeniedError") {
          toast.error("Microphone permission denied. Please allow microphone access in browser settings.");
        } else if (err.name === "NotFoundError" || err.name === "DevicesNotFoundError") {
          toast.error("No microphone detected on your device.");
        } else {
          toast.error(`Microphone unavailable: ${err.message || "Check device connection"}`);
        }
      }
    }
  };

  const stopScreenSharing = async () => {
    if (!screenStreamRef.current) return;
    console.info("[ScreenShare] Stopping Live Virtual Class screen share");
    screenStreamRef.current.getTracks().forEach((t) => {
      t.onended = null;
      t.stop();
    });
    screenStreamRef.current = null;
    mediaStateRef.current = { ...mediaStateRef.current, isScreenSharing: false };
    setIsScreenSharing(false);
    if (user?.id) {
      activeScreenSharersMapRef.current.delete(user.id);
    }
    setActiveScreenSharer((prev) => {
      if (prev?.userId !== user?.id) return prev;
      const remaining = Array.from(activeScreenSharersMapRef.current.values());
      return remaining[0] ?? null;
    });

    await syncLocalTracksToPeers(false);

    const hasLiveCam = Boolean(
      mediaStateRef.current.videoActive &&
        localStreamRef.current?.getVideoTracks().some((t) => t.readyState === "live" && t.enabled)
    );
    if (hasLiveCam && localStreamRef.current) {
      attachVideoStream(localStreamRef.current);
    } else {
      attachVideoStream(null);
    }

    channelRef.current?.send({
      type: "broadcast",
      event: "screen_share_status",
      payload: { isSharing: false, userId: user?.id },
    });
    toast.info("Screen sharing ended.");
  };

  const toggleScreenShare = async () => {
    if (!canShareScreen) {
      toast.error("Screen sharing is currently restricted by the host.");
      return;
    }

    if (isScreenSharing) {
      await stopScreenSharing();
    } else {
      try {
        console.info("[ScreenShare] Requesting display media in Live Virtual Class");
        const screenStream = await captureScreenShareStream();
        screenStreamRef.current = screenStream;
        const screenVideoTrack = screenStream.getVideoTracks()[0];
        const sharerName = profile?.name || (isHost ? "Host" : "Participant");

        if (activeScreenSharer && activeScreenSharer.userId !== user?.id) {
          toast.info(`Presenting your screen on stage (replacing ${activeScreenSharer.name}).`);
        }

        mediaStateRef.current = { ...mediaStateRef.current, isScreenSharing: true };
        setIsScreenSharing(true);
        if (user?.id) {
          activeScreenSharersMapRef.current.set(user.id, { userId: user.id, name: sharerName });
          setActiveScreenSharer({ userId: user.id, name: sharerName });
        }
        attachVideoStream(screenStream);

        await syncLocalTracksToPeers(true);

        // Handle user clicking native browser/OS "Stop sharing" button
        if (screenVideoTrack) {
          screenVideoTrack.onended = () => {
            void stopScreenSharing();
          };
        }

        channelRef.current?.send({
          type: "broadcast",
          event: "screen_share_status",
          payload: { isSharing: true, userId: user.id, userName: sharerName },
        });

        toast.success("Screen sharing started! All participants see your screen live.");
      } catch (err: unknown) {
        const errorObj = err as { name?: string; message?: string };
        if (errorObj?.name === "ScreenShareUnsupportedError") {
          toast.error(
            errorObj.message ||
              "This mobile browser cannot capture your screen. Use Chat → Image Share or Notes instead.",
            { duration: 7000 }
          );
        } else if (errorObj?.name !== "NotAllowedError" && errorObj?.name !== "AbortError") {
          console.error("Screen share error:", err);
          toast.error("Screen share failed: " + (errorObj?.message || "Unknown error"));
        }
      }
    }
  };

  // Host Classroom Management Controls
  const handleHostToggleParticipantMic = async (targetUserId: string, mute: boolean) => {
    if (!isHost || !virtualClass) return;
    const nextMuted = mute
      ? Array.from(new Set([...mutedParticipantIds, targetUserId]))
      : mutedParticipantIds.filter((id) => id !== targetUserId);
    setMutedParticipantIds(nextMuted);

    channelRef.current?.send({
      type: "broadcast",
      event: "host_media_control",
      payload: { targetUserId, action: mute ? "mute_mic" : "allow_mic" },
    });
    await updateVirtualClassMediaPermissions(virtualClass.id, { muted_participant_ids: nextMuted });
    toast.success(mute ? "Participant microphone muted" : "Participant microphone restored");
  };

  const handleHostToggleParticipantScreenShare = async (targetUserId: string, allow: boolean) => {
    if (!isHost || !virtualClass) return;
    const nextBlocked = allow
      ? blockedScreenShareIds.filter((id) => id !== targetUserId)
      : Array.from(new Set([...blockedScreenShareIds, targetUserId]));
    setBlockedScreenShareIds(nextBlocked);

    channelRef.current?.send({
      type: "broadcast",
      event: "host_media_control",
      payload: { targetUserId, action: allow ? "allow_screen" : "revoke_screen" },
    });
    await updateVirtualClassMediaPermissions(virtualClass.id, { blocked_screen_share_ids: nextBlocked });
    toast.success(allow ? "Participant screen sharing allowed" : "Participant screen sharing disabled");
  };

  const handleToggleGlobalScreenShare = async () => {
    if (!isHost || !virtualClass) return;
    const nextVal = !allowParticipantScreenShare;
    setAllowParticipantScreenShare(nextVal);
    channelRef.current?.send({
      type: "broadcast",
      event: "room_permissions_updated",
      payload: { allowParticipantScreenShare: nextVal },
    });
    await updateVirtualClassMediaPermissions(virtualClass.id, {
      allow_participant_screen_share: nextVal,
    });
    toast.success(
      nextVal ? "Participants are allowed to share screens" : "Screen sharing restricted to host only"
    );
  };

  const handleReconnectPeer = async (targetUserId: string) => {
    const pc = peerConnectionsRef.current.get(targetUserId);
    if (!pc || !user || !channelRef.current || pc.connectionState === "closed") return;
    if (makingOfferMapRef.current.get(targetUserId)) return;
    makingOfferMapRef.current.set(targetUserId, true);
    try {
      appendWebRtcLog("reconnection_started", targetUserId, pc, "Manual ICE restart");
      pc.restartIce();
      if (pc.signalingState === "stable") {
        await ensureBidirectionalTransceivers(pc, getCurrentLocalMediaStream(), "offer");
        const offer = await pc.createOffer({ iceRestart: true });
        await pc.setLocalDescription(offer);
        channelRef.current.send({
          type: "broadcast",
          event: "webrtc_offer",
          payload: {
            fromUserId: user.id,
            toUserId: targetUserId,
            name: profileNameRef.current,
            joinNonce: myJoinNonceRef.current,
            sdp: offer,
          },
        });
        appendWebRtcLog("offer_created", targetUserId, pc, "Manual ICE restart offer");
      }
      toast.info("Reconnecting peer connection...");
    } catch (err) {
      console.warn("Peer reconnect failed:", err);
    } finally {
      makingOfferMapRef.current.set(targetUserId, false);
    }
  };

  const handleExtendSession = async (addedMinutes: number = 15) => {
    if (!isHost || !virtualClass || isExtendingSession) return;
    setIsExtendingSession(true);
    try {
      const nowSyncedMs = getSyncedNowMs(serverOffsetMs);
      const rawEndMs = virtualClass.scheduled_end
        ? new Date(virtualClass.scheduled_end).getTime()
        : new Date(virtualClass.scheduled_start).getTime() + (virtualClass.duration_minutes || 90) * 60_000;
      const baseEndMs = Math.max(rawEndMs, nowSyncedMs);
      const newEndIso = new Date(baseEndMs + addedMinutes * 60_000).toISOString();
      const newDuration = (virtualClass.duration_minutes || 90) + addedMinutes;

      const ok = await extendVirtualClassSession(virtualClass.id, newDuration, newEndIso);
      if (!ok) {
        toast.error("Failed to extend class duration");
        return;
      }

      // Reset auto-completion latch BEFORE updating state so timer recalc continues smoothly
      autoCompletionTriggeredRef.current = false;
      setVirtualClass((prev) =>
        prev ? { ...prev, duration_minutes: newDuration, scheduled_end: newEndIso } : prev
      );
      channelRef.current?.send({
        type: "broadcast",
        event: "session_extended",
        payload: { addedMinutes, durationMinutes: newDuration, scheduledEnd: newEndIso },
      });
      toast.success(`Extended session by +${addedMinutes} minutes`);
    } finally {
      setIsExtendingSession(false);
    }
  };

  const handleSendReaction = (emoji: string) => {
    if (!user) return;
    const item = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      userId: user.id,
      userName: profile?.name || (isHost ? "Host" : "Participant"),
      emoji,
      leftPct: 16 + Math.random() * 68,
    };
    setFloatingReactions((prev) => [...prev.slice(-14), item]);
    setPeerReactionMap((prev) => ({
      ...prev,
      [item.userId]: { emoji, expiresAt: Date.now() + 4000 },
    }));
    setTimeout(() => {
      setFloatingReactions((prev) => prev.filter((r) => r.id !== item.id));
    }, 3600);
    setTimeout(() => {
      setPeerReactionMap((prev) => {
        const cur = prev[item.userId];
        if (!cur || Date.now() < cur.expiresAt - 50) return prev;
        const next = { ...prev };
        delete next[item.userId];
        return next;
      });
    }, 4100);

    channelRef.current?.send({
      type: "broadcast",
      event: "class_reaction",
      payload: item,
    });
  };

  const handleLaunchPoll = (question: string, optionLabels: string[]) => {
    if (!isHost || !user) return;
    const poll: ClassroomPollState = {
      id: `poll_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      question,
      options: optionLabels.map((label, idx) => ({ id: `opt_${idx}`, label })),
      votes: {},
      isOpen: true,
      createdAt: new Date().toISOString(),
      createdByName: profile?.name || "Host",
    };
    setActivePoll(poll);
    channelRef.current?.send({
      type: "broadcast",
      event: "poll_op",
      payload: { kind: "poll_launch", poll } satisfies ClassroomPollMessage,
    });
    toast.success("Live poll launched to all participants!");
  };

  const handleVotePoll = (pollId: string, optionId: string) => {
    if (!user) return;
    setActivePoll((prev) => {
      if (!prev || prev.id !== pollId || !prev.isOpen) return prev;
      return { ...prev, votes: { ...prev.votes, [user.id]: optionId } };
    });
    channelRef.current?.send({
      type: "broadcast",
      event: "poll_op",
      payload: {
        kind: "poll_vote",
        pollId,
        userId: user.id,
        userName: profile?.name || "Participant",
        optionId,
      } satisfies ClassroomPollMessage,
    });
  };

  const handleClosePoll = (pollId: string) => {
    if (!isHost) return;
    setActivePoll((prev) => (prev && prev.id === pollId ? { ...prev, isOpen: false } : prev));
    channelRef.current?.send({
      type: "broadcast",
      event: "poll_op",
      payload: { kind: "poll_close", pollId } satisfies ClassroomPollMessage,
    });
  };

  const handleClearPoll = (pollId: string) => {
    if (!isHost) return;
    setActivePoll(null);
    channelRef.current?.send({
      type: "broadcast",
      event: "poll_op",
      payload: { kind: "poll_clear", pollId } satisfies ClassroomPollMessage,
    });
  };

  const handleUploadChatImage = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !virtualClass || !user) return;
    if (!file.type.startsWith("image/")) {
      toast.error("Please select an image file (PNG, JPG, WebP, GIF).");
      return;
    }
    setIsUploadingChatImage(true);
    try {
      const cleanName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
      const filePath = `${virtualClass.id}/chat_${Date.now()}_${cleanName}`;
      const { error: uploadErr } = await supabase.storage
        .from("class-resources")
        .upload(filePath, file, { contentType: file.type, upsert: false });
      if (uploadErr) throw uploadErr;

      const { data: pubData } = supabase.storage.from("class-resources").getPublicUrl(filePath);
      const imageMsg: ChatMessage = {
        id: Math.random().toString(36).substring(2, 9),
        senderName: profile?.name || "Participant",
        senderRole: isHost ? "Host" : undefined,
        isHost,
        text: `Shared an image: ${file.name}`,
        imageUrl: pubData.publicUrl,
        imageName: file.name,
        time: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
      };

      setMessages((prev) => [...prev, imageMsg]);
      channelRef.current?.send({
        type: "broadcast",
        event: "new_message",
        payload: imageMsg,
      });
      toast.success("Image shared with class!");
    } catch (err: any) {
      toast.error("Image upload failed: " + (err.message || "Unknown error"));
    } finally {
      setIsUploadingChatImage(false);
      if (chatImageInputRef.current) chatImageInputRef.current.value = "";
    }
  };

  // Attendee Raise Hand
  const handleToggleHandRaise = async () => {
    if (!virtualClass || !user) return;
    try {
      const isNowRaised = await toggleRaiseHand(virtualClass.id, user.id, handRaised);
      setHandRaised(isNowRaised);
      if (isNowRaised) {
        toast.success("Hand raised! Visible to the host and everyone in class.");
      } else {
        toast.info("Hand lowered.");
      }

      const updated = await fetchHandRaises(virtualClass.id);
      setHandRaises(updated);

      // Broadcast update to host AND all participants
      channelRef.current?.send({
        type: "broadcast",
        event: "hand_raise_updated",
        payload: {
          userId: user.id,
          userName: profile?.name || "Participant",
          isRaised: isNowRaised,
        },
      });
    } catch {
      toast.error("Failed to update hand raise");
    }
  };

  // Host: Approve or reject hand raise
  const handleApproveSpeaker = async (raise: ClassHandRaise, approve: boolean) => {
    if (!virtualClass) return;
    try {
      await approveHandRaise(raise.id, approve);
      setHandRaises((prev) =>
        prev.map((r) => (r.id === raise.id ? { ...r, is_approved: approve } : r))
      );

      // Notify attendee directly
      channelRef.current?.send({
        type: "broadcast",
        event: "hand_raise_status",
        payload: { userId: raise.user_id, isApproved: approve },
      });

      toast.success(approve ? `Granted microphone to ${raise.user?.name || "attendee"}` : "Revoked microphone access");
    } catch {
      toast.error("Failed to update speaker permissions");
    }
  };

  const handleDismissSpeaker = async (raise: ClassHandRaise) => {
    if (!virtualClass) return;
    try {
      await removeHandRaise(raise.id);
      setHandRaises((prev) => prev.filter((r) => r.id !== raise.id));
      channelRef.current?.send({
        type: "broadcast",
        event: "hand_raise_updated",
        payload: { userId: raise.user_id, isRaised: false },
      });
      channelRef.current?.send({
        type: "broadcast",
        event: "hand_raise_status",
        payload: { userId: raise.user_id, isApproved: false, dismissed: true },
      });
    } catch {
      toast.error("Failed to dismiss speaker");
    }
  };

  // Send Chat Message
  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!chatInput.trim() || !user || !virtualClass) return;

    const newMsg: ChatMessage = {
      id: Math.random().toString(36).substring(2, 9),
      senderName: profile?.name || "Anonymous Student",
      senderRole: isHost ? "Host" : undefined,
      isHost,
      text: chatInput.trim(),
      time: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
    };

    setChatInput("");
    setMessages((prev) => [...prev, newMsg]);

    // Broadcast to room
    channelRef.current?.send({
      type: "broadcast",
      event: "new_message",
      payload: newMsg,
    });
  };

  // Q&A actions
  const handleAskQuestion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!questionInput.trim() || !user || !virtualClass) return;

    try {
      const q = await submitClassQuestion(virtualClass.id, user.id, questionInput.trim());
      if (q) {
        setQaItems((prev) => [q, ...prev]);
        setQuestionInput("");
        toast.success("Question submitted to moderator queue!");
      }
    } catch {
      toast.error("Failed to submit question");
    }
  };

  const handleUpvote = async (qId: string) => {
    try {
      await upvoteClassQA(qId);
      setQaItems((prev) =>
        prev.map((q) => (q.id === qId ? { ...q, upvotes_count: q.upvotes_count + 1 } : q))
      );
    } catch {
      toast.error("Failed to upvote question");
    }
  };

  const handleAnswerSubmit = async (qId: string) => {
    if (!answerInput.trim() || !user || !virtualClass) return;
    try {
      await answerClassQA(qId, answerInput.trim(), profile?.name || "Host");
      setQaItems((prev) =>
        prev.map((q) =>
          q.id === qId
            ? { ...q, is_answered: true, answer_text: answerInput.trim(), answered_by: profile?.name }
            : q
        )
      );
      setAnsweringId(null);
      setAnswerInput("");
      toast.success("Answer published!");
    } catch {
      toast.error("Failed to post answer");
    }
  };

  const formatRecordingTime = (secs: number) => {
    const m = Math.floor(secs / 60).toString().padStart(2, "0");
    const s = (secs % 60).toString().padStart(2, "0");
    return `${m}:${s}`;
  };

  // Derive active stage video stream and title before conditional early returns so recording sync hooks stay ordered
  const localPresenting = videoActive || isScreenSharing;
  const remoteScreenSharePeer = remotePeers.find(
    (p) =>
      p.userId !== user?.id &&
      (p.userId === activeScreenSharer?.userId || p.isScreenSharing) &&
      streamHasLiveVideo(p.stream)
  );
  const stageRemotePeer = remoteScreenSharePeer
    ? remoteScreenSharePeer
    : !localPresenting
    ? remotePeers.find(
        (p) => p.isHost && streamHasLiveVideo(p.stream) && p.hasVideo !== false
      ) || remotePeers.find((p) => streamHasLiveVideo(p.stream) && p.hasVideo !== false)
    : undefined;
  const showLocalInCorner = Boolean(localPresenting && remoteScreenSharePeer);
  const stripPeers = stageRemotePeer
    ? remotePeers.filter((p) => p.userId !== stageRemotePeer.userId)
    : remotePeers;

  const isWhiteboardActiveOnStage = Boolean(
    whiteboardConfig.enabled && whiteboardVisibleLocally && whiteboardCaptureStreamRef.current
  );

  const activeStageStream: MediaStream | null = isWhiteboardActiveOnStage
    ? whiteboardCaptureStreamRef.current
    : remoteScreenSharePeer
    ? remoteScreenSharePeer.stream
    : localPresenting
    ? isScreenSharing
      ? screenStreamRef.current
      : localStreamRef.current
    : stageRemotePeer
    ? stageRemotePeer.stream
    : null;

  const activeStageTitle = isWhiteboardActiveOnStage
    ? `${virtualClass?.title || "Class"} — Whiteboard (Slide ${whiteboardConfig.activePage + 1})`
    : remoteScreenSharePeer
    ? `${remoteScreenSharePeer.name}'s Shared Screen`
    : localPresenting
    ? isScreenSharing
      ? "Your Shared Screen"
      : `${profile?.name || "Your"} Camera`
    : stageRemotePeer
    ? `${stageRemotePeer.name}${stageRemotePeer.isHost ? " (Host)" : ""}`
    : virtualClass?.title || "STEM Genius Live Classroom";

  // Keep dynamic recorder synchronized whenever shared screen, host camera, or participant audio changes
  useEffect(() => {
    if (!isRecording || !dynamicRecorderRef.current) return;
    dynamicRecorderRef.current.updateVideoStream(activeStageStream, activeStageTitle);
  }, [isRecording, activeStageStream, activeStageTitle]);

  useEffect(() => {
    if (!isRecording || !dynamicRecorderRef.current) return;
    dynamicRecorderRef.current.syncAudioStreams([
      localStreamRef.current,
      screenStreamRef.current,
      ...remotePeers.map((p) => p.stream),
    ]);
  }, [isRecording, micActive, isScreenSharing, remotePeers]);

  // Live Recording — dynamic composite capture of stage screen/camera AND all participant audio
  const startLiveRecording = () => {
    if (!isHost) return;
    try {
      recordedChunksRef.current = [];
      if (dynamicRecorderRef.current) {
        dynamicRecorderRef.current.stop();
        dynamicRecorderRef.current = null;
      }

      const controller = createDynamicMeetingRecorder({
        initialLabel: activeStageTitle,
      });
      dynamicRecorderRef.current = controller;
      controller.updateVideoStream(activeStageStream, activeStageTitle);
      const connectedAudioCount = controller.syncAudioStreams([
        localStreamRef.current,
        screenStreamRef.current,
        ...remotePeers.map((p) => p.stream),
      ]);

      const compositeStream =
        controller.stream.getTracks().length > 0
          ? controller.stream
          : createMeetingRecordingStream(
              activeStageStream?.getVideoTracks()[0] || null,
              [
                ...(localStreamRef.current?.getAudioTracks() || []),
                ...(screenStreamRef.current?.getAudioTracks() || []),
                ...remotePeers.flatMap((p) => p.stream.getAudioTracks()),
              ]
            ).stream;

      if (compositeStream.getTracks().length === 0) {
        controller.stop();
        dynamicRecorderRef.current = null;
        toast.error("Please turn on your camera, microphone, screen share, or whiteboard before recording.");
        return;
      }

      console.info("[Recording] Started dynamic composite recorder", {
        videoTracks: compositeStream.getVideoTracks().length,
        audioTracksMixed: connectedAudioCount,
        stage: activeStageTitle,
      });

      let mimeType = "video/webm;codecs=vp8,opus";
      if (!MediaRecorder.isTypeSupported(mimeType)) mimeType = "video/webm";

      const rec = new MediaRecorder(compositeStream, { mimeType });
      rec.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) {
          recordedChunksRef.current.push(e.data);
        }
      };

      rec.start(1000);
      mediaRecorderRef.current = rec;
      setIsRecording(true);
      setRecordingSeconds(0);

      recordingTimerRef.current = setInterval(() => {
        setRecordingSeconds((prev) => prev + 1);
      }, 1000);

      channelRef.current?.send({
        type: "broadcast",
        event: "recording_status",
        payload: { isRecording: true },
      });

      toast.success("Live Recording started! Capturing shared screens, host video, and all participant audio.");
    } catch (err: any) {
      console.error("Recording start error:", err);
      toast.error("Failed to start recording: " + (err.message || "MediaRecorder error"));
    }
  };

  const stopLiveRecording = () => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== "inactive") {
      mediaRecorderRef.current.stop();
      mediaRecorderRef.current = null;
    }
    if (dynamicRecorderRef.current) {
      dynamicRecorderRef.current.stop();
      dynamicRecorderRef.current = null;
    }
    if (recordingTimerRef.current) {
      clearInterval(recordingTimerRef.current);
      recordingTimerRef.current = null;
    }
    setIsRecording(false);

    channelRef.current?.send({
      type: "broadcast",
      event: "recording_status",
      payload: { isRecording: false },
    });

    toast.info("Recording stopped. It will be uploaded automatically when you end class.");
  };

  const handleUploadClassResource = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !virtualClass) return;
    setIsUploadingResource(true);
    try {
      toast.loading("Uploading class resources...");
      const cleanName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
      const filePath = `${virtualClass.id}/${Date.now()}_${cleanName}`;
      const { error: uploadErr } = await supabase.storage
        .from("class-resources")
        .upload(filePath, file, { contentType: file.type || "application/pdf", upsert: false });

      if (uploadErr) throw uploadErr;

      const { data: pubData } = supabase.storage
        .from("class-resources")
        .getPublicUrl(filePath);

      await supabase
        .from("virtual_classes")
        .update({ presentation_slides_url: pubData.publicUrl })
        .eq("id", virtualClass.id);

      setVirtualClass((prev) => prev ? { ...prev, presentation_slides_url: pubData.publicUrl } : null);

      channelRef.current?.send({
        type: "broadcast",
        event: "resource_updated",
        payload: { resourceUrl: pubData.publicUrl, fileName: file.name },
      });

      toast.dismiss();
      toast.success("Class notes/slides shared with all attendees!");
    } catch (err: any) {
      toast.dismiss();
      toast.error("Resource upload failed: " + err.message);
    } finally {
      setIsUploadingResource(false);
    }
  };

  // Host: Conclude Class & Save Recording
  const handleEndClass = async () => {
    if (!virtualClass) return;
    if (!confirm("Are you sure you want to end this live webinar for all attendees?")) {
      return;
    }

    try {
      toast.loading("Ending webinar and saving session...");

      let realRecordingUrl: string | undefined = undefined;
      let realFileSize: number | undefined = undefined;

      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== "inactive") {
        mediaRecorderRef.current.stop();
        await new Promise((r) => setTimeout(r, 400));
      }
      if (recordingTimerRef.current) {
        clearInterval(recordingTimerRef.current);
        recordingTimerRef.current = null;
      }

      if (recordedChunksRef.current.length > 0) {
        toast.loading("Uploading high-definition recording...");
        const finalBlob = new Blob(recordedChunksRef.current, { type: "video/webm" });
        realFileSize = finalBlob.size;
        const filePath = `${virtualClass.id}/${Date.now()}_recording.webm`;
        const { error: uploadError } = await supabase.storage
          .from("class-recordings")
          .upload(filePath, finalBlob, { contentType: "video/webm", upsert: false });

        if (!uploadError) {
          const { data: pubData } = supabase.storage
            .from("class-recordings")
            .getPublicUrl(filePath);
          realRecordingUrl = pubData.publicUrl;
        }
      }

      await endClassAndGenerateRecording(
        virtualClass.id,
        virtualClass.title,
        recordingSeconds,
        realRecordingUrl,
        realFileSize
      );

      // Broadcast ended event
      channelRef.current?.send({
        type: "broadcast",
        event: "class_status_changed",
        payload: { status: "ended" },
      });

      toast.dismiss();
      toast.success("Webinar concluded successfully!");
      navigate(`/virtual-classes/summary/${virtualClass.room_id}`);
    } catch (err: any) {
      toast.dismiss();
      toast.error("Failed to conclude class: " + (err.message || "Unknown error"));
    }
  };

  // Host: Transition scheduled class to live broadcast
  const handleGoLive = async () => {
    if (!virtualClass || !isHost) return;
    try {
      await updateClassStatus(virtualClass.id, "live");
      setVirtualClass((prev) => (prev ? { ...prev, status: "live" } : prev));
      channelRef.current?.send({
        type: "broadcast",
        event: "class_status_changed",
        payload: { status: "live" },
      });
      toast.success("Class is now LIVE for all students!");
    } catch (err: any) {
      toast.error("Could not start live status: " + (err.message || "Unknown error"));
    }
  };

  // Attendee: Submit pre-join intake question answer
  const handleSubmitPreJoin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!virtualClass || !user || !preJoinAnswer.trim()) return;
    setIsSubmittingPreJoin(true);
    try {
      const ok = await submitPreJoinAnswer(virtualClass.id, user.id, preJoinAnswer.trim());
      if (ok) {
        sessionStorage.setItem(`pre_join_${virtualClass.id}_${user.id}`, "1");
        setPreJoinModalOpen(false);
        toast.success("Response submitted. Welcome to the classroom!");
      } else {
        toast.error("Could not save response. Please try again.");
      }
    } finally {
      setIsSubmittingPreJoin(false);
    }
  };

  if (loading || !virtualClass) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <div className="text-center space-y-3">
          <Loader2 className="w-10 h-10 animate-spin text-primary mx-auto" />
          <p className="text-sm text-muted-foreground">Joining virtual masterclass room...</p>
        </div>
      </div>
    );
  }

  if (!isPasscodeVerified) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background p-4">
        <Card className="w-full max-w-md p-6 glass-card border-border/80 shadow-2xl text-center space-y-5">
          <div className="w-14 h-14 rounded-full bg-amber-500/10 border border-amber-500/30 flex items-center justify-center mx-auto text-amber-400">
            <Lock className="w-7 h-7" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-foreground">Passcode-Protected Session</h2>
            <p className="text-xs text-muted-foreground mt-1">
              "{virtualClass.title}" requires an access passcode to participate.
            </p>
          </div>
          <div className="relative">
            <KeyRound className="w-4 h-4 text-muted-foreground absolute left-3 top-3" />
            <Input
              type="text"
              placeholder="Enter meeting passcode"
              value={passcodeAttempt}
              onChange={(e) => setPasscodeAttempt(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  if (passcodeAttempt.trim() === (virtualClass.passcode || "").trim()) {
                    sessionStorage.setItem(`passcode_class_${virtualClass.id}`, passcodeAttempt.trim());
                    setIsPasscodeVerified(true);
                  } else {
                    toast.error("Incorrect passcode");
                  }
                }
              }}
              className="pl-9 bg-secondary/40 text-sm"
              autoFocus
            />
          </div>
          <div className="flex gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => navigate("/virtual-classes")}
              className="flex-1 border-border/60 text-xs"
            >
              Back to Hub
            </Button>
            <Button
              size="sm"
              onClick={() => {
                if (passcodeAttempt.trim() === (virtualClass.passcode || "").trim()) {
                  sessionStorage.setItem(`passcode_class_${virtualClass.id}`, passcodeAttempt.trim());
                  setIsPasscodeVerified(true);
                } else {
                  toast.error("Incorrect passcode");
                }
              }}
              disabled={!passcodeAttempt.trim()}
              className="flex-1 bg-primary hover:bg-primary/90 text-primary-foreground text-xs font-semibold"
            >
              Unlock Room
            </Button>
          </div>
        </Card>
      </div>
    );
  }

  if (
    virtualClass.status === "ended" ||
    virtualClass.status === "cancelled" ||
    countdown?.phase === "ended"
  ) {
    const isCancelled = virtualClass.status === "cancelled";
    return (
      <div className="min-h-screen flex items-center justify-center bg-background p-4">
        <Card className="w-full max-w-md p-6 glass-card border-border/80 shadow-2xl text-center space-y-5">
          <div className="w-14 h-14 rounded-full bg-primary/10 border border-primary/30 flex items-center justify-center mx-auto text-primary">
            <Clock className="w-7 h-7" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-foreground">
              {isCancelled ? "Class Cancelled" : "Class Session Concluded"}
            </h2>
            <p className="text-xs text-muted-foreground mt-1">
              {isCancelled
                ? `"${virtualClass.title}" has been cancelled by the host.`
                : `"${virtualClass.title}" has ended. Expired or completed sessions cannot be restarted.`}
            </p>
          </div>
          <div className="flex gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => navigate("/virtual-classes")}
              className="flex-1 border-border/60 text-xs"
            >
              Back to Hub
            </Button>
            {!isCancelled && (
              <Button
                size="sm"
                onClick={() => navigate(`/virtual-classes/summary/${virtualClass.room_id}`)}
                className="flex-1 bg-primary hover:bg-primary/90 text-primary-foreground text-xs font-semibold"
              >
                View Class Summary
              </Button>
            )}
          </div>
        </Card>
      </div>
    );
  }

  if (!isHost && joinAccess?.reason === "too_early") {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background p-4">
        <Card className="w-full max-w-md p-6 glass-card border-border/80 shadow-2xl text-center space-y-5">
          <div className="w-14 h-14 rounded-full bg-amber-500/10 border border-amber-500/30 flex items-center justify-center mx-auto text-amber-400">
            <Bell className="w-7 h-7 animate-bounce" />
          </div>
          <div className="space-y-1.5">
            <h2 className="text-lg font-bold text-foreground">
              Waiting Room — Opens 5 Mins Before Start
            </h2>
            <p className="text-xs text-muted-foreground">
              &ldquo;{virtualClass.title}&rdquo; starts at{" "}
              <strong className="text-foreground">
                {new Date(virtualClass.scheduled_start).toLocaleString()}
              </strong>
              . Participant access unlocks 5 minutes beforehand.
            </p>
          </div>
          <div className="p-4 rounded-xl bg-secondary/60 border border-border/60 space-y-1">
            <span className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold block">
              Room Opens In
            </span>
            <span className="text-2xl font-mono font-extrabold text-primary">
              {formatCountdownDuration(Math.ceil(joinAccess.msUntilWindowOpens / 1000))}
            </span>
          </div>
          <div className="flex flex-col sm:flex-row gap-2">
            <Button
              size="sm"
              variant="outline"
              disabled={reminderEnabled}
              onClick={async () => {
                if (typeof window !== "undefined" && "Notification" in window && Notification.permission === "default") {
                  await Notification.requestPermission().catch(() => {});
                }
                if (user?.id) {
                  await sendSessionReminderNotification({
                    userId: user.id,
                    sessionKey: `vc_gate_${virtualClass.id}`,
                    title: `Reminder Active: ${virtualClass.title}`,
                    message: `Entry opens at ${new Date(joinAccess.unlocksAtMs).toLocaleTimeString([], {
                      hour: "2-digit",
                      minute: "2-digit",
                    })} (5 mins before start).`,
                    actionUrl: `/virtual-classes/room/${virtualClass.room_id}`,
                  });
                }
                setReminderEnabled(true);
                toast.success("Reminder alert active! Keep this tab open to enter automatically at -5 mins.");
              }}
              className="flex-1 text-xs gap-1.5 border-amber-500/40 text-amber-400"
            >
              <Bell className="w-3.5 h-3.5" />
              {reminderEnabled ? "Reminder Active" : "Set Reminder Alert"}
            </Button>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => navigate("/virtual-classes")}
              className="flex-1 text-xs"
            >
              Back to Hub
            </Button>
          </div>
        </Card>
      </div>
    );
  }

  if (!hasEnteredClassroom) {
    return (
      <>
        {preJoinModalOpen ? (
          <div className="min-h-screen flex items-center justify-center bg-background p-4">
            <Card className="w-full max-w-md p-6 glass-card border-border/80 text-center space-y-3">
              <Loader2 className="w-8 h-8 animate-spin text-primary mx-auto" />
              <p className="text-sm font-semibold text-foreground">Quick Pre-Join Check</p>
              <p className="text-xs text-muted-foreground">
                Please answer the host&apos;s pre-join question before checking your camera &amp; mic.
              </p>
            </Card>
          </div>
        ) : (
          <VirtualClassPreJoin
            title={virtualClass.title}
            subject={virtualClass.subject}
            hostName={virtualClass.host?.name || "Verified Educator"}
            isHost={isHost}
            status={virtualClass.status}
            onJoin={handlePreJoinConfirm}
            onBack={() => navigate("/virtual-classes")}
          />
        )}
        <Dialog open={preJoinModalOpen} onOpenChange={setPreJoinModalOpen}>
          <DialogContent className="glass-card border-border/80 max-w-md">
            <DialogHeader>
              <DialogTitle className="text-base font-bold text-foreground">
                Quick Pre-Join Question from Host
              </DialogTitle>
              <DialogDescription className="text-xs text-muted-foreground">
                {virtualClass.pre_join_question}
              </DialogDescription>
            </DialogHeader>
            <form onSubmit={handleSubmitPreJoin} className="space-y-4">
              <Textarea
                required
                placeholder="Type your response..."
                value={preJoinAnswer}
                onChange={(e) => setPreJoinAnswer(e.target.value)}
                className="bg-secondary/40 text-xs min-h-[80px]"
              />
              <DialogFooter>
                <Button
                  type="submit"
                  size="sm"
                  disabled={isSubmittingPreJoin || !preJoinAnswer.trim()}
                  className="bg-primary hover:bg-primary/90 text-primary-foreground text-xs font-semibold"
                >
                  {isSubmittingPreJoin && <Loader2 className="w-3.5 h-3.5 animate-spin mr-1.5" />}
                  Submit &amp; Continue
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      </>
    );
  }

  const isLowTime = countdown?.phase === "active" && countdown.seconds <= 300;
  const sharedSlideIsImage = isImageResourceUrl(virtualClass.presentation_slides_url);
  const screenShareAvailable = isScreenShareSupported();
  const unreadQaCount = qaItems.filter((q) => !q.is_answered).length;

  const raisedHandUserIds = new Set<string>([
    ...handRaises.map((r) => r.user_id),
    ...presenceParticipants.filter((p) => p.handRaised).map((p) => p.userId),
    ...(handRaised && user?.id ? [user.id] : []),
  ]);

  const raisedHandList = Array.from(raisedHandUserIds).map((uid) => {
    const fromRaise = handRaises.find((r) => r.user_id === uid)?.user?.name;
    const fromPresence = presenceParticipants.find((p) => p.userId === uid)?.name;
    const fromPeer = remotePeers.find((rp) => rp.userId === uid)?.name;
    return {
      userId: uid,
      name: uid === user?.id ? (profile?.name || "You") : (fromRaise || fromPresence || fromPeer || "Participant"),
    };
  });

  const handleCopyInviteLink = async () => {
    if (!virtualClass?.room_id) return;
    const inviteUrl = `${window.location.origin}/virtual-classes/room/${virtualClass.room_id}`;
    try {
      await navigator.clipboard.writeText(inviteUrl);
      setLinkCopiedInRoom(true);
      toast.success("Meeting invite link copied to clipboard!");
      setTimeout(() => setLinkCopiedInRoom(false), 2500);
    } catch {
      toast.info(`Share link: ${inviteUrl}`);
    }
  };

  const openInteractiveTab = (tab: "chat" | "qa" | "polls" | "participants" | "queue") => {
    setActiveTab(tab);
    setMobilePanelOpen(true);
  };

  return (
    <div className="h-[100dvh] w-full bg-background flex flex-col overflow-hidden text-foreground">
      {/* Shared Hidden File Inputs (accessible from both desktop header and mobile dropdowns) */}
      {isHost && (
        <input
          ref={resourceInputRef}
          type="file"
          accept=".pdf,.ppt,.pptx,.doc,.docx,.png,.jpg,.jpeg,.webp,.gif"
          onChange={handleUploadClassResource}
          className="hidden"
        />
      )}

      {/* TOP BAR / RESPONSIVE HEADER */}
      <header className="min-h-13 sm:h-14 border-b border-border/60 bg-card/70 backdrop-blur-md px-2.5 sm:px-4 py-1.5 flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 sm:gap-3 min-w-0 flex-1">
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {virtualClass.status === "live" ? (
              <Badge className="bg-destructive text-destructive-foreground animate-pulse text-[10px] font-bold px-1.5 sm:px-2 py-0.5">
                ● LIVE<span className="hidden sm:inline">&nbsp;WEBINAR</span>
              </Badge>
            ) : (
              <Badge variant="outline" className="border-amber-500/40 text-amber-400 text-[10px] font-bold px-1.5 sm:px-2 py-0.5">
                ● {virtualClass.status.toUpperCase()}
              </Badge>
            )}
            <Badge variant="outline" className="border-primary/40 text-primary text-[10px] hidden md:inline-flex">
              {virtualClass.subject}
            </Badge>
          </div>

          <div className="h-4 w-px bg-border/60 hidden md:block shrink-0" />

          <button
            type="button"
            onClick={() => setClassInfoOpen(true)}
            className="min-w-0 text-left group"
            title="View class details"
          >
            <h1 className="text-xs sm:text-sm font-bold text-foreground truncate max-w-[130px] sm:max-w-xs md:max-w-md group-hover:text-primary transition-colors">
              {virtualClass.title}
            </h1>
            <p className="text-[10px] text-muted-foreground hidden md:block truncate">
              Host: {virtualClass.host?.name || "Verified Educator"} • Max Capacity: {virtualClass.max_capacity}
            </p>
          </button>
        </div>

        {/* Right Header Controls */}
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          {/* Persistent Authoritative Session Countdown */}
          {countdown && (
            <div
              className={`flex items-center gap-1 sm:gap-1.5 px-2 sm:px-2.5 py-1 rounded-full border text-[10px] sm:text-[11px] font-mono font-bold ${
                isLowTime
                  ? "bg-destructive/15 border-destructive/40 text-destructive animate-pulse"
                  : countdown.phase === "upcoming"
                  ? "bg-amber-500/15 border-amber-500/30 text-amber-400"
                  : "bg-secondary/80 border-border/60 text-foreground"
              }`}
              title="Authoritative session countdown synced with server time"
            >
              <Clock className="w-3 h-3 sm:w-3.5 sm:h-3.5 shrink-0" />
              <span>
                {countdown.phase === "upcoming"
                  ? `Starts ${formatCountdownDuration(countdown.seconds)}`
                  : `${formatCountdownDuration(countdown.seconds)}`}
                <span className="hidden sm:inline">
                  {countdown.phase === "upcoming" ? "" : " left"}
                </span>
              </span>
            </div>
          )}

          {/* Copy Shareable Invite Link */}
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => void handleCopyInviteLink()}
            className="h-7 sm:h-8 px-2 text-[11px] gap-1 border-border/60"
            title="Copy meeting invite link"
          >
            {linkCopiedInRoom ? (
              <Check className="w-3 h-3 text-emerald-400" />
            ) : (
              <Copy className="w-3 h-3" />
            )}
            <span className="hidden md:inline">{linkCopiedInRoom ? "Copied" : "Copy Link"}</span>
          </Button>

          {/* Compact REC indicator on mobile/tablet when recording */}
          {isRecording && (
            <div className="flex lg:hidden items-center gap-1 px-2 py-1 rounded-full bg-destructive/20 border border-destructive/40 text-destructive text-[10px] font-mono font-bold animate-pulse">
              <Disc className="w-3 h-3 animate-spin" />
              <span>{isHost ? formatRecordingTime(recordingSeconds) : "REC"}</span>
            </div>
          )}

          {/* Connected Attendees Pill (taps open People sheet on mobile) */}
          <button
            type="button"
            onClick={() => openInteractiveTab("participants")}
            className="flex items-center gap-1 sm:gap-1.5 px-2 sm:px-2.5 py-1 rounded-full bg-secondary hover:bg-secondary/80 text-foreground text-[11px] sm:text-xs font-mono border border-border/40 transition-colors"
            title="Live connected participants"
          >
            <Users className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-primary" />
            <span>{attendeeCount}</span>
          </button>

          {/* Desktop Action Buttons */}
          <div className="hidden lg:flex items-center gap-2">
            {isHost && (
              <Button
                size="sm"
                variant="outline"
                disabled={isExtendingSession}
                onClick={() => handleExtendSession(15)}
                className="text-[11px] h-8 px-2 gap-1 border-border/60"
                title="Extend session by 15 minutes"
              >
                <PlusCircle className="w-3.5 h-3.5 text-primary" />
                +15m
              </Button>
            )}

            {isHost ? (
              <Button
                size="sm"
                variant="outline"
                disabled={isUploadingResource}
                onClick={() => resourceInputRef.current?.click()}
                className="text-xs h-8 gap-1.5 border-border/60"
                title="Share presentation slides, notes PDF, or image"
              >
                {isUploadingResource ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FileUp className="w-3.5 h-3.5 text-accent" />}
                <span>Upload Notes</span>
              </Button>
            ) : (
              virtualClass.presentation_slides_url && (
                sharedSlideIsImage ? (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      setLightboxContent({
                        type: "image",
                        src: virtualClass.presentation_slides_url!,
                        title: `${virtualClass.title} — Shared Slide / Image`,
                      })
                    }
                    className="text-xs h-8 gap-1.5 border-accent/40 text-accent hover:bg-accent/10"
                  >
                    <Maximize2 className="w-3.5 h-3.5" />
                    <span>View Slide</span>
                  </Button>
                ) : (
                  <Button
                    size="sm"
                    variant="outline"
                    asChild
                    className="text-xs h-8 gap-1.5 border-accent/40 text-accent hover:bg-accent/10"
                  >
                    <a href={virtualClass.presentation_slides_url} target="_blank" rel="noopener noreferrer">
                      <Download className="w-3.5 h-3.5" />
                      <span>Download Notes</span>
                    </a>
                  </Button>
                )
              )
            )}

            {isHost ? (
              isRecording ? (
                <div className="flex items-center gap-1.5">
                  <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-destructive/20 border border-destructive/40 text-destructive text-xs font-mono animate-pulse">
                    <Disc className="w-3.5 h-3.5 animate-spin" />
                    <span>REC {formatRecordingTime(recordingSeconds)}</span>
                  </div>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={stopLiveRecording}
                    className="text-xs h-8 gap-1 border-destructive/40 text-destructive hover:bg-destructive/10"
                  >
                    <Square className="w-3 h-3 fill-current" />
                    <span>Stop Rec</span>
                  </Button>
                </div>
              ) : (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={startLiveRecording}
                  className="text-xs h-8 gap-1.5 border-destructive/40 text-destructive hover:bg-destructive/10"
                >
                  <Disc className="w-3.5 h-3.5 text-destructive" />
                  <span>Start Recording</span>
                </Button>
              )
            ) : (
              isRecording && (
                <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-destructive/15 border border-destructive/30 text-destructive text-[11px] font-mono">
                  <Disc className="w-3.5 h-3.5 animate-spin" />
                  <span className="font-semibold">REC</span>
                </div>
              )
            )}

            {isHost && virtualClass.status === "scheduled" && (
              <Button
                size="sm"
                onClick={handleGoLive}
                className="text-xs h-8 gap-1.5 font-bold bg-emerald-600 hover:bg-emerald-700 text-white"
              >
                <Radio className="w-3.5 h-3.5" />
                Go Live
              </Button>
            )}

            {isHost ? (
              <Button
                size="sm"
                variant="destructive"
                onClick={handleEndClass}
                className="text-xs h-8 gap-1.5 font-bold"
              >
                <LogOut className="w-3.5 h-3.5" />
                End Class
              </Button>
            ) : (
              <Button
                size="sm"
                variant="outline"
                onClick={() => navigate("/virtual-classes")}
                className="text-xs h-8 gap-1.5 border-border/60"
              >
                <LogOut className="w-3.5 h-3.5" />
                Leave Room
              </Button>
            )}
          </div>

          {/* Mobile & Tablet Header Overflow Dropdown */}
          <div className="lg:hidden flex items-center">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  size="sm"
                  variant="outline"
                  className="h-8 w-8 p-0 border-border/60"
                  title="Class menu & actions"
                >
                  <MoreVertical className="w-4 h-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56">
                <DropdownMenuItem onClick={() => setClassInfoOpen(true)} className="gap-2 text-xs">
                  <Info className="w-3.5 h-3.5 text-primary" />
                  Class Info &amp; Announcements
                </DropdownMenuItem>

                {isHost && virtualClass.status === "scheduled" && (
                  <DropdownMenuItem onClick={handleGoLive} className="gap-2 text-xs text-emerald-500 font-semibold">
                    <Radio className="w-3.5 h-3.5" />
                    Go Live Now
                  </DropdownMenuItem>
                )}

                {isHost && (
                  <DropdownMenuItem
                    disabled={isExtendingSession}
                    onClick={() => handleExtendSession(15)}
                    className="gap-2 text-xs"
                  >
                    <PlusCircle className="w-3.5 h-3.5 text-primary" />
                    Extend Session (+15m)
                  </DropdownMenuItem>
                )}

                {isHost ? (
                  <DropdownMenuItem
                    disabled={isUploadingResource}
                    onClick={() => resourceInputRef.current?.click()}
                    className="gap-2 text-xs"
                  >
                    <FileUp className="w-3.5 h-3.5 text-accent" />
                    {isUploadingResource ? "Uploading Notes..." : "Upload Slides / Notes"}
                  </DropdownMenuItem>
                ) : (
                  virtualClass.presentation_slides_url && (
                    sharedSlideIsImage ? (
                      <DropdownMenuItem
                        onClick={() =>
                          setLightboxContent({
                            type: "image",
                            src: virtualClass.presentation_slides_url!,
                            title: `${virtualClass.title} — Shared Slide / Image`,
                          })
                        }
                        className="gap-2 text-xs text-accent"
                      >
                        <Maximize2 className="w-3.5 h-3.5" />
                        View Shared Slide
                      </DropdownMenuItem>
                    ) : (
                      <DropdownMenuItem asChild className="gap-2 text-xs text-accent">
                        <a href={virtualClass.presentation_slides_url} target="_blank" rel="noopener noreferrer">
                          <Download className="w-3.5 h-3.5" />
                          Download Class Notes
                        </a>
                      </DropdownMenuItem>
                    )
                  )
                )}

                {isHost && (
                  <DropdownMenuItem
                    onClick={isRecording ? stopLiveRecording : startLiveRecording}
                    className="gap-2 text-xs text-destructive"
                  >
                    {isRecording ? <Square className="w-3.5 h-3.5 fill-current" /> : <Disc className="w-3.5 h-3.5" />}
                    {isRecording ? "Stop Recording" : "Start Recording"}
                  </DropdownMenuItem>
                )}

                <DropdownMenuSeparator />

                {isHost ? (
                  <DropdownMenuItem
                    onClick={handleEndClass}
                    className="gap-2 text-xs text-destructive font-semibold"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    End Class for All
                  </DropdownMenuItem>
                ) : (
                  <DropdownMenuItem
                    onClick={() => navigate("/virtual-classes")}
                    className="gap-2 text-xs text-destructive font-semibold"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    Leave Classroom
                  </DropdownMenuItem>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>
      </header>

      {/* ANNOUNCEMENT BANNER */}
      {virtualClass.host_announcements && (
        <button
          type="button"
          onClick={() => setClassInfoOpen(true)}
          className="w-full bg-primary/10 border-b border-primary/20 px-3 sm:px-4 py-1 text-[11px] sm:text-xs text-primary flex items-center justify-between shrink-0 text-left hover:bg-primary/15 transition-colors"
        >
          <div className="flex items-center gap-1.5 sm:gap-2 truncate">
            <Sparkles className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-accent shrink-0" />
            <span className="font-semibold shrink-0">Notice:</span>
            <span className="truncate">{virtualClass.host_announcements}</span>
          </div>
          <ChevronRight className="w-3.5 h-3.5 shrink-0 sm:hidden opacity-70" />
        </button>
      )}

      {/* MAIN CONTENT AREA */}
      <div className="flex-1 flex flex-col lg:flex-row min-h-0 overflow-hidden relative">
        {/* LEFT / CENTER: STAGE & MEDIA DISPLAY */}
        <div className="flex-1 flex flex-col min-h-0 bg-slate-950 p-2 sm:p-3 lg:p-4 relative overflow-hidden">
          {/* STAGE CONTAINER */}
          <div className="flex-1 min-h-0 w-full rounded-xl sm:rounded-2xl overflow-hidden bg-black/90 border border-border/40 relative flex items-center justify-center shadow-2xl">
            {/* Render one audio element per connected remote peer */}
            {remotePeers.map((peer) => (
              <RemotePeerAudio
                key={`audio-${peer.userId}`}
                stream={peer.stream}
                onAutoplayBlocked={() => setAudioAutoplayBlocked(true)}
                onAutoplayPlaying={() => setAudioAutoplayBlocked(false)}
              />
            ))}

            {audioAutoplayBlocked && (
              <button
                type="button"
                onClick={unlockRemoteAudioPlayback}
                className="absolute top-3 left-1/2 -translate-x-1/2 z-30 flex items-center gap-2 bg-amber-500 hover:bg-amber-600 text-slate-950 font-bold text-xs px-3.5 py-2 rounded-full shadow-xl border border-amber-300"
              >
                <Volume2 className="w-4 h-4 animate-pulse" />
                Tap to Enable Classroom Audio
              </button>
            )}

            {whiteboardConfig.enabled && whiteboardVisibleLocally && user?.id && (
              <div className="absolute inset-0 z-[25] bg-[#0b1120]">
                <OptionalClassWhiteboard
                  userId={user.id}
                  isHost={isHost}
                  config={whiteboardConfig}
                  elements={whiteboardElements}
                  onLocalAddElement={(el) => sendWhiteboardOp({ kind: "wb_add", element: el })}
                  onLocalChunk={(chunk) => sendWhiteboardOp(chunk)}
                  onLocalUndo={(id, pageIndex) => sendWhiteboardOp({ kind: "wb_remove", id, pageIndex })}
                  onLocalRedo={(el) => sendWhiteboardOp({ kind: "wb_add", element: el })}
                  onClearPage={(pageIndex) => sendWhiteboardOp({ kind: "wb_clear_page", pageIndex })}
                  onUpdateConfig={handleHostUpdateWhiteboardConfig}
                  onCanvasReady={handleWhiteboardCanvasReady}
                  onCloseView={() => {
                    if (isHost) {
                      handleHostUpdateWhiteboardConfig({ isOpen: false });
                    } else {
                      setWhiteboardVisibleLocally(false);
                    }
                  }}
                />
              </div>
            )}

            {whiteboardConfig.enabled && !whiteboardVisibleLocally && (
              <Button
                type="button"
                size="sm"
                onClick={() => {
                  if (isHost) {
                    handleHostUpdateWhiteboardConfig({ isOpen: true });
                  } else {
                    setWhiteboardVisibleLocally(true);
                  }
                }}
                className="absolute bottom-3 left-1/2 -translate-x-1/2 z-20 h-8 px-3 rounded-full text-xs gap-1.5 shadow-xl bg-emerald-600 hover:bg-emerald-500 text-white"
              >
                <PenTool className="w-3.5 h-3.5" />
                Open Class Whiteboard
              </Button>
            )}

            {/* Live Raised Hands Banner visible to Host & ALL Participants */}
            {raisedHandList.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  if (isHost) openInteractiveTab("queue");
                  else openInteractiveTab("participants");
                }}
                className="absolute top-2.5 right-2.5 sm:top-4 sm:right-4 z-30 flex items-center gap-1.5 bg-amber-500/95 hover:bg-amber-500 text-slate-950 font-bold text-[11px] sm:text-xs px-2.5 py-1 rounded-full shadow-lg border border-amber-200 max-w-[72%] truncate"
                title="Participants with raised hands"
              >
                <Hand className="w-3.5 h-3.5 shrink-0 animate-bounce" />
                <span className="truncate">
                  {raisedHandList.length === 1
                    ? `${raisedHandList[0].name} raised hand`
                    : `${raisedHandList.length} Raised Hands: ${raisedHandList.map((r) => r.name).join(", ")}`}
                </span>
              </button>
            )}

            {/* Local Video Stream / Screen Share (moves to corner tile if a remote peer is sharing screen) */}
            <video
              ref={videoRef}
              autoPlay
              playsInline
              muted
              className={
                !localPresenting
                  ? "hidden"
                  : showLocalInCorner
                  ? "absolute bottom-2.5 left-2.5 sm:bottom-4 sm:left-4 w-24 h-16 sm:w-44 sm:h-28 z-20 rounded-xl border border-white/25 shadow-xl object-cover bg-slate-900"
                  : "w-full h-full object-contain"
              }
            />

            {/* Remote Presenter / Screen Share Stage Stream */}
            {stageRemotePeer && (
              <>
                <StageRemoteVideo stream={stageRemotePeer.stream} />
                <div className="absolute top-2.5 left-2.5 sm:top-4 sm:left-4 z-20 flex items-center gap-1.5 sm:gap-2 bg-black/75 text-white px-2.5 sm:px-3 py-1 rounded-full text-[11px] sm:text-xs font-medium border border-white/10 backdrop-blur-sm max-w-[70%] truncate">
                  <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse shrink-0" />
                  <span className="truncate">
                    {remoteScreenSharePeer || activeScreenSharer?.userId === stageRemotePeer.userId
                      ? `${stageRemotePeer.name} is sharing screen`
                      : `${stageRemotePeer.name}${stageRemotePeer.isHost ? " (Host)" : ""}`}
                  </span>
                </div>
              </>
            )}

            {/* Shared Slide / Image Thumbnail Overlay (when an image resource was uploaded) */}
            {sharedSlideIsImage && virtualClass.presentation_slides_url && (
              <button
                type="button"
                onClick={() =>
                  setLightboxContent({
                    type: "image",
                    src: virtualClass.presentation_slides_url!,
                    title: `${virtualClass.title} — Shared Slide`,
                  })
                }
                className="absolute top-2.5 right-2.5 sm:top-4 sm:right-4 z-20 group flex items-center gap-1.5 sm:gap-2 bg-black/80 hover:bg-black/95 text-white p-1 sm:p-1.5 pr-2.5 sm:pr-3 rounded-xl border border-white/15 backdrop-blur-sm shadow-lg transition-all"
                title="Enlarge shared slide image"
              >
                <img
                  src={virtualClass.presentation_slides_url}
                  alt="Shared slide"
                  className="w-8 h-6 sm:w-10 sm:h-8 rounded object-cover border border-white/10"
                />
                <span className="text-[10px] sm:text-[11px] font-semibold flex items-center gap-1">
                  <Maximize2 className="w-3 h-3 text-primary" />
                  Slide
                </span>
              </button>
            )}

            {/* Enlarge / Zoom Active Stage Stream Button */}
            {activeStageStream && (
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={() =>
                  setLightboxContent({
                    type: "stream",
                    stream: activeStageStream,
                    title: activeStageTitle,
                    subtitle: "Live Classroom Feed • Pinch, scroll, or click + to zoom",
                  })
                }
                className={`absolute z-20 h-8 px-2.5 text-[11px] sm:text-xs gap-1 sm:gap-1.5 bg-black/80 hover:bg-primary text-white border border-white/20 backdrop-blur-sm shadow-lg ${
                  sharedSlideIsImage ? "top-12 sm:top-16 right-2.5 sm:right-4" : "top-2.5 sm:top-4 right-2.5 sm:right-4"
                }`}
                title="Enlarge & Zoom Shared View"
              >
                <Maximize2 className="w-3.5 h-3.5" />
                <span>Enlarge</span>
              </Button>
            )}

            {/* Stage Placeholder when neither local nor remote video is active */}
            {!localPresenting && !stageRemotePeer && (
              <div className="text-center space-y-3 sm:space-y-4 p-4 sm:p-6 max-w-lg">
                <div className="w-14 h-14 sm:w-20 sm:h-20 rounded-full bg-primary/20 border border-primary/40 flex items-center justify-center mx-auto shadow-inner">
                  <Video className="w-7 h-7 sm:w-10 sm:h-10 text-primary" />
                </div>
                <div>
                  <h3 className="text-sm sm:text-base font-bold text-white">
                    {virtualClass.host?.name || "The Host"}&apos;s Stage
                  </h3>
                  <p className="text-[11px] sm:text-xs text-slate-400 mt-1">
                    {isHost
                      ? "Turn on your camera or share your screen below to begin broadcasting."
                      : "Turn on your camera, microphone, or share your screen below to collaborate live."}
                  </p>
                </div>
                <div className="flex flex-wrap items-center justify-center gap-1.5 sm:gap-2 pt-1">
                  <Badge variant="outline" className="text-slate-400 border-slate-700 text-[10px] sm:text-[11px]">
                    Interactive WebRTC Stage
                  </Badge>
                  <Badge variant="outline" className="text-slate-400 border-slate-700 text-[10px] sm:text-[11px]">
                    Low-Latency Audio
                  </Badge>
                </div>
              </div>
            )}

            {/* Speaking Status Overlay */}
            {canSpeak && !isHost && (
              <div className="hidden sm:flex absolute bottom-4 left-4 z-20 items-center gap-2 bg-emerald-500/90 text-white px-3 py-1 rounded-full text-xs font-semibold shadow-lg backdrop-blur-sm">
                <Mic className="w-3.5 h-3.5" />
                Speaking Approved
              </div>
            )}

            {/* Live Reactions Overlay Bubbles (Host & Participants) */}
            {floatingReactions.length > 0 && (
              <div className="pointer-events-none absolute inset-x-0 bottom-14 z-30 h-44 overflow-hidden">
                {floatingReactions.map((r) => (
                  <div
                    key={r.id}
                    style={{ left: `${r.leftPct}%` }}
                    className="absolute bottom-2 -translate-x-1/2 flex flex-col items-center gap-0.5 animate-bounce"
                  >
                    <span className="text-2xl sm:text-3xl drop-shadow-lg">{r.emoji}</span>
                    <span className="px-1.5 py-0.5 rounded-full bg-black/75 text-white text-[9px] font-semibold border border-white/15 whitespace-nowrap">
                      {r.userName}
                    </span>
                  </div>
                ))}
              </div>
            )}

            {/* Live Poll Quick Prompt Card (visible on stage when open & not already on Polls tab) */}
            {activePoll && activePoll.isOpen && activeTab !== "polls" && (
              <div className="absolute bottom-14 left-3 z-25 max-w-xs sm:max-w-sm rounded-xl bg-slate-900/95 border border-primary/50 p-3 shadow-2xl backdrop-blur-md space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <Badge className="bg-emerald-500/20 text-emerald-300 border-emerald-500/40 text-[9px]">
                    LIVE POLL • {Object.keys(activePoll.votes).length} votes
                  </Badge>
                  <button
                    type="button"
                    onClick={() => openInteractiveTab("polls")}
                    className="text-[10px] font-semibold text-primary hover:underline"
                  >
                    View Results →
                  </button>
                </div>
                <p className="text-xs font-bold text-white leading-snug">{activePoll.question}</p>
                <div className="flex flex-wrap gap-1.5">
                  {activePoll.options.map((opt) => {
                    const voted = activePoll.votes[user?.id || ""] === opt.id;
                    return (
                      <Button
                        key={opt.id}
                        type="button"
                        size="sm"
                        variant={voted ? "default" : "secondary"}
                        onClick={() => handleVotePoll(activePoll.id, opt.id)}
                        className="h-7 px-2.5 text-[11px]"
                      >
                        {opt.label}
                      </Button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Desktop Remote Participant Tiles — bottom-right overlay strip */}
            {stripPeers.length > 0 && (
              <div className="hidden md:flex absolute bottom-4 right-4 z-20 flex-col gap-2 max-h-72 overflow-y-auto">
                {stripPeers.map((peer) => (
                  <RemotePeerTile
                    key={peer.userId}
                    peer={peer}
                    isSpeaking={speakingUserIds.has(peer.userId)}
                    isHandRaised={raisedHandUserIds.has(peer.userId)}
                    activeReactionEmoji={peerReactionMap[peer.userId]?.emoji}
                    onEnlarge={() =>
                      setLightboxContent({
                        type: "stream",
                        stream: peer.stream,
                        title: `${peer.name}${peer.isHost ? " (Host)" : ""}`,
                        subtitle: "Live Participant Feed",
                      })
                    }
                  />
                ))}
              </div>
            )}
          </div>

          {/* Mobile Horizontal Participant Strip (below stage so stage stays unobstructed) */}
          {stripPeers.length > 0 && (
            <div className="flex md:hidden items-center gap-2 overflow-x-auto pt-2 pb-0.5 shrink-0">
              {stripPeers.map((peer) => (
                <RemotePeerTile
                  key={`mobile-${peer.userId}`}
                  peer={peer}
                  compact
                  isSpeaking={speakingUserIds.has(peer.userId)}
                  isHandRaised={raisedHandUserIds.has(peer.userId)}
                  activeReactionEmoji={peerReactionMap[peer.userId]?.emoji}
                  onEnlarge={() =>
                    setLightboxContent({
                      type: "stream",
                      stream: peer.stream,
                      title: `${peer.name}${peer.isHost ? " (Host)" : ""}`,
                      subtitle: "Live Participant Feed",
                    })
                  }
                />
              ))}
            </div>
          )}

          {/* BOTTOM CONTROLS DOCK */}
          <div className="min-h-13 shrink-0 mt-2 sm:mt-3 flex items-center justify-between gap-1.5 sm:gap-2 px-2 sm:px-5 py-1.5 sm:py-2 rounded-2xl bg-card/90 backdrop-blur-lg border border-border/60 shadow-lg">
            {/* Left Controls: Audio / Video / Screen Share */}
            <div className="flex items-center gap-1.5 sm:gap-2">
              <div className="flex items-center">
                <Button
                  size="sm"
                  variant={micActive ? "default" : "secondary"}
                  onClick={toggleMic}
                  disabled={isMicMutedByHost}
                  title={
                    isMicMutedByHost
                      ? "Muted by host"
                      : micActive
                      ? "Mute microphone"
                      : "Unmute microphone"
                  }
                  className={`h-10 px-2.5 sm:px-3.5 rounded-xl gap-1.5 sm:gap-2 font-semibold text-xs ${
                    availableAudioDevices.length > 1 ? "rounded-r-none" : ""
                  } ${
                    isMicMutedByHost
                      ? "bg-destructive/15 text-destructive border border-destructive/30 opacity-80"
                      : micActive
                      ? "bg-primary text-primary-foreground"
                      : "bg-secondary text-muted-foreground"
                  }`}
                >
                  {micActive ? <Mic className="w-4 h-4" /> : <MicOff className="w-4 h-4" />}
                  <span className="hidden md:inline">
                    {isMicMutedByHost ? "Muted by Host" : micActive ? "Mute" : "Unmute"}
                  </span>
                </Button>
                {availableAudioDevices.length > 1 && (
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button
                        size="sm"
                        variant={micActive ? "default" : "secondary"}
                        disabled={isMicMutedByHost}
                        title="Select microphone"
                        className="h-10 px-1.5 rounded-l-none rounded-r-xl border-l border-white/15"
                      >
                        <ChevronDown className="w-3.5 h-3.5" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="start" className="w-60">
                      {availableAudioDevices.map((d, i) => (
                        <DropdownMenuItem
                          key={d.deviceId || i}
                          onClick={() => void switchAudioDevice(d.deviceId)}
                          className={`text-xs ${d.deviceId === selectedAudioDeviceId ? "font-bold text-primary" : ""}`}
                        >
                          {d.label || `Microphone ${i + 1}`}
                        </DropdownMenuItem>
                      ))}
                    </DropdownMenuContent>
                  </DropdownMenu>
                )}
              </div>

              <div className="flex items-center">
                <Button
                  size="sm"
                  variant={videoActive ? "default" : "secondary"}
                  onClick={toggleVideo}
                  title={videoActive ? "Turn off camera" : "Turn on camera"}
                  className={`h-10 px-2.5 sm:px-3.5 rounded-xl gap-1.5 sm:gap-2 font-semibold text-xs ${
                    availableVideoDevices.length > 1 ? "rounded-r-none" : ""
                  } ${
                    videoActive ? "bg-primary text-primary-foreground" : "bg-secondary text-muted-foreground"
                  }`}
                >
                  {videoActive ? <Video className="w-4 h-4" /> : <VideoOff className="w-4 h-4" />}
                  <span className="hidden md:inline">{videoActive ? "Stop Video" : "Start Video"}</span>
                </Button>
                {availableVideoDevices.length > 1 && (
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button
                        size="sm"
                        variant={videoActive ? "default" : "secondary"}
                        title="Select camera"
                        className="h-10 px-1.5 rounded-l-none rounded-r-xl border-l border-white/15"
                      >
                        <ChevronDown className="w-3.5 h-3.5" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="start" className="w-60">
                      {availableVideoDevices.map((d, i) => (
                        <DropdownMenuItem
                          key={d.deviceId || i}
                          onClick={() => void switchVideoDevice(d.deviceId)}
                          className={`text-xs ${d.deviceId === selectedVideoDeviceId ? "font-bold text-primary" : ""}`}
                        >
                          {d.label || `Camera ${i + 1}`}
                        </DropdownMenuItem>
                      ))}
                    </DropdownMenuContent>
                  </DropdownMenu>
                )}
              </div>

              {/* Share Screen button (with Mobile Photo Share menu when browser lacks getDisplayMedia) */}
              {screenShareAvailable ? (
                <Button
                  size="sm"
                  variant={isScreenSharing ? "default" : "outline"}
                  onClick={toggleScreenShare}
                  disabled={isScreenShareBlockedForUser}
                  title={
                    isScreenShareBlockedForUser
                      ? "Screen sharing is restricted by the host"
                      : isScreenSharing
                      ? "Stop screen sharing"
                      : "Share your screen"
                  }
                  className={`h-10 px-2.5 sm:px-3.5 rounded-xl gap-1.5 sm:gap-2 text-xs border-border/60 ${
                    isScreenSharing ? "bg-accent text-accent-foreground font-semibold" : ""
                  }`}
                >
                  <ScreenShare className="w-4 h-4" />
                  <span className="hidden md:inline">
                    {isScreenSharing ? "Stop Share" : "Share Screen"}
                  </span>
                </Button>
              ) : (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={isScreenShareBlockedForUser}
                      title="Share content from mobile device"
                      className="h-10 px-2.5 sm:px-3.5 rounded-xl gap-1.5 text-xs border-border/60"
                    >
                      <Share2 className="w-4 h-4" />
                      <span className="hidden md:inline">Share</span>
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="start" className="w-60">
                    <DropdownMenuItem
                      onClick={() => {
                        setActiveTab("chat");
                        setMobilePanelOpen(true);
                        setTimeout(() => chatImageInputRef.current?.click(), 100);
                      }}
                      className="gap-2 text-xs font-medium"
                    >
                      <ImageIcon className="w-4 h-4 text-primary" />
                      Share Screenshot / Photo in Chat
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      onClick={toggleScreenShare}
                      className="gap-2 text-xs text-muted-foreground"
                    >
                      <ScreenShare className="w-4 h-4" />
                      Try Screen Share (Mobile Browser Info)
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              )}

              {/* Optional Host-Controlled Whiteboard Toggle */}
              {isHost ? (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      size="sm"
                      variant={whiteboardConfig.enabled ? "default" : "outline"}
                      title="Optional Collaborative Whiteboard"
                      className={`h-10 px-2.5 sm:px-3.5 rounded-xl gap-1.5 text-xs border-border/60 ${
                        whiteboardConfig.enabled ? "bg-emerald-600 hover:bg-emerald-500 text-white" : ""
                      }`}
                    >
                      <PenTool className="w-4 h-4" />
                      <span className="hidden md:inline">
                        {whiteboardConfig.enabled ? "Whiteboard" : "Enable Board"}
                      </span>
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="start" className="w-56">
                    {!whiteboardConfig.enabled ? (
                      <DropdownMenuItem
                        onClick={() => handleHostUpdateWhiteboardConfig({ enabled: true, isOpen: true })}
                        className="gap-2 text-xs font-semibold text-emerald-500"
                      >
                        <PenTool className="w-3.5 h-3.5" />
                        Enable &amp; Open Whiteboard
                      </DropdownMenuItem>
                    ) : (
                      <>
                        <DropdownMenuItem
                          onClick={() =>
                            handleHostUpdateWhiteboardConfig({ isOpen: !whiteboardConfig.isOpen })
                          }
                          className="gap-2 text-xs"
                        >
                          <PenTool className="w-3.5 h-3.5" />
                          {whiteboardConfig.isOpen ? "Hide Board (Keep Notes)" : "Show Board to Class"}
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem
                          onClick={() =>
                            handleHostUpdateWhiteboardConfig({ drawMode: "host_only" })
                          }
                          className={`text-xs ${whiteboardConfig.drawMode === "host_only" ? "font-bold text-primary" : ""}`}
                        >
                          Permission: Host Draws Only
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          onClick={() =>
                            handleHostUpdateWhiteboardConfig({ drawMode: "all" })
                          }
                          className={`text-xs ${whiteboardConfig.drawMode === "all" ? "font-bold text-primary" : ""}`}
                        >
                          Permission: Everyone Can Draw
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          onClick={() =>
                            handleHostUpdateWhiteboardConfig({ drawMode: "custom" })
                          }
                          className={`text-xs ${whiteboardConfig.drawMode === "custom" ? "font-bold text-primary" : ""}`}
                        >
                          Permission: Selected Students
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem
                          onClick={() => handleHostUpdateWhiteboardConfig({ enabled: false, isOpen: false })}
                          className="gap-2 text-xs text-destructive"
                        >
                          <X className="w-3.5 h-3.5" />
                          Disable Whiteboard
                        </DropdownMenuItem>
                      </>
                    )}
                  </DropdownMenuContent>
                </DropdownMenu>
              ) : (
                whiteboardConfig.enabled && (
                  <Button
                    size="sm"
                    variant={whiteboardVisibleLocally ? "default" : "outline"}
                    onClick={() => setWhiteboardVisibleLocally((v) => !v)}
                    title={whiteboardVisibleLocally ? "Switch to Video Stage" : "View Class Whiteboard"}
                    className="h-10 px-2.5 sm:px-3.5 rounded-xl gap-1.5 text-xs border-border/60"
                  >
                    <PenTool className="w-4 h-4" />
                    <span className="hidden md:inline">
                      {whiteboardVisibleLocally ? "Video Stage" : "Whiteboard"}
                    </span>
                  </Button>
                )
              )}

              {/* Live Emoji Reactions (Host & All Participants) */}
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    size="sm"
                    variant="outline"
                    title="Send live reaction"
                    className="h-10 px-2.5 sm:px-3 rounded-xl gap-1.5 text-xs border-border/60"
                  >
                    <Smile className="w-4 h-4 text-amber-400" />
                    <span className="hidden md:inline">React</span>
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" className="p-2 w-auto">
                  <div className="flex items-center gap-1">
                    {["👏", "👍", "❤️", "🔥", "😂", "🎉", "💡", "🤩"].map((emoji) => (
                      <button
                        key={emoji}
                        type="button"
                        onClick={() => handleSendReaction(emoji)}
                        className="h-8 w-8 rounded-lg hover:bg-secondary flex items-center justify-center text-lg transition-transform hover:scale-125"
                        title={`React with ${emoji}`}
                      >
                        {emoji}
                      </button>
                    ))}
                  </div>
                </DropdownMenuContent>
              </DropdownMenu>

              {/* Live Poll Shortcut */}
              <Button
                size="sm"
                variant={activePoll?.isOpen ? "default" : "outline"}
                onClick={() => openInteractiveTab("polls")}
                title={isHost ? "Create or view live classroom poll" : "View live classroom poll"}
                className={`h-10 px-2.5 sm:px-3 rounded-xl gap-1.5 text-xs border-border/60 ${
                  activePoll?.isOpen ? "bg-indigo-600 hover:bg-indigo-500 text-white" : ""
                }`}
              >
                <BarChart3 className="w-4 h-4" />
                <span className="hidden md:inline">{activePoll?.isOpen ? "Live Poll" : "Poll"}</span>
              </Button>

              {/* Attendee Raise Hand */}
              {!isHost && (
                <Button
                  size="sm"
                  variant={handRaised ? "default" : "outline"}
                  onClick={handleToggleHandRaise}
                  title={handRaised ? "Lower raised hand" : "Raise hand to request mic"}
                  className={`h-10 px-2.5 sm:px-3.5 rounded-xl gap-1.5 text-xs font-bold transition-all ${
                    handRaised
                      ? "bg-amber-500 hover:bg-amber-600 text-white shadow-lg shadow-amber-500/20"
                      : "border-border/60 hover:border-amber-500/40 text-foreground"
                  }`}
                >
                  <Hand className={`w-4 h-4 ${handRaised ? "animate-bounce" : ""}`} />
                  <span className="hidden sm:inline">{handRaised ? "Raised" : "Raise Hand"}</span>
                </Button>
              )}
            </div>

            {/* Right Controls: Panel Tab Switchers (opens Popup Drawer on Mobile/Tablet) */}
            <div className="flex items-center gap-1 sm:gap-1.5">
              <Button
                size="sm"
                variant={activeTab === "chat" && mobilePanelOpen ? "default" : "ghost"}
                onClick={() => openInteractiveTab("chat")}
                className="h-10 w-9 sm:w-10 p-0 rounded-xl relative"
                title="Live Chat"
              >
                <MessageSquare className="w-4 h-4" />
                {messages.length > 1 && (
                  <span className="lg:hidden absolute -top-0.5 -right-0.5 min-w-4 h-4 px-1 rounded-full bg-primary text-[9px] text-white flex items-center justify-center font-bold">
                    {messages.length - 1}
                  </span>
                )}
              </Button>

              <Button
                size="sm"
                variant={activeTab === "qa" && mobilePanelOpen ? "default" : "ghost"}
                onClick={() => openInteractiveTab("qa")}
                className="h-10 w-9 sm:w-10 p-0 rounded-xl relative"
                title="Q&A"
              >
                <HelpCircle className="w-4 h-4" />
                {unreadQaCount > 0 && (
                  <span className="absolute -top-0.5 -right-0.5 w-4 h-4 rounded-full bg-primary text-[9px] text-white flex items-center justify-center font-bold">
                    {unreadQaCount}
                  </span>
                )}
              </Button>

              <Button
                size="sm"
                variant={activeTab === "polls" && mobilePanelOpen ? "default" : "ghost"}
                onClick={() => openInteractiveTab("polls")}
                className="h-10 w-9 sm:w-10 p-0 rounded-xl relative"
                title="Live Polls"
              >
                <BarChart3 className="w-4 h-4" />
                {activePoll?.isOpen && (
                  <span className="absolute top-1 right-1 w-2 h-2 rounded-full bg-emerald-400 animate-ping" />
                )}
              </Button>

              <Button
                size="sm"
                variant={activeTab === "participants" && mobilePanelOpen ? "default" : "ghost"}
                onClick={() => openInteractiveTab("participants")}
                className="h-10 w-9 sm:w-10 p-0 rounded-xl relative"
                title="Participants & Controls"
              >
                <Users className="w-4 h-4" />
                <span className="absolute -top-0.5 -right-0.5 min-w-4 h-4 px-1 rounded-full bg-secondary text-[9px] text-foreground flex items-center justify-center font-bold border border-border/60">
                  {attendeeCount}
                </span>
              </Button>

              {isHost && (
                <Button
                  size="sm"
                  variant={activeTab === "queue" && mobilePanelOpen ? "default" : "ghost"}
                  onClick={() => openInteractiveTab("queue")}
                  className="h-10 w-9 sm:w-10 p-0 rounded-xl relative"
                  title="Speaker Queue"
                >
                  <Hand className="w-4 h-4" />
                  {handRaises.length > 0 && (
                    <span className="absolute -top-0.5 -right-0.5 w-4 h-4 rounded-full bg-amber-500 text-[9px] text-white flex items-center justify-center font-bold">
                      {handRaises.length}
                    </span>
                  )}
                </Button>
              )}
            </div>
          </div>
        </div>

        {/* Mobile Backdrop behind Bottom-Sheet Popup */}
        {mobilePanelOpen && (
          <div
            onClick={() => setMobilePanelOpen(false)}
            className="fixed inset-0 z-30 bg-black/60 backdrop-blur-sm lg:hidden"
          />
        )}

        {/* RIGHT SIDEBAR (Desktop) / BOTTOM SHEET POPUP (Mobile & Tablet) */}
        <div
          className={
            mobilePanelOpen
              ? "fixed inset-x-0 bottom-0 h-[78dvh] z-40 rounded-t-2xl border-t border-border/60 bg-card/95 backdrop-blur-xl shadow-2xl flex flex-col lg:static lg:h-auto lg:rounded-none lg:border-t-0 lg:border-l lg:w-80 xl:w-96 lg:bg-card/60 lg:shadow-none lg:shrink-0 overflow-hidden"
              : "hidden lg:flex lg:w-80 xl:w-96 border-l border-border/60 bg-card/60 backdrop-blur-md flex-col shrink-0 overflow-hidden"
          }
        >
          {/* Mobile sheet drag handle */}
          <div className="lg:hidden flex justify-center pt-2 pb-0.5 shrink-0">
            <div className="w-10 h-1 rounded-full bg-muted-foreground/30" />
          </div>

          {/* Panel Header */}
          <div className="p-2.5 border-b border-border/60 flex items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-1 overflow-x-auto">
              <Button
                size="sm"
                variant={activeTab === "chat" ? "secondary" : "ghost"}
                onClick={() => setActiveTab("chat")}
                className="text-xs h-8 px-2 gap-1 font-semibold shrink-0"
              >
                <MessageSquare className="w-3.5 h-3.5" />
                Chat
              </Button>
              <Button
                size="sm"
                variant={activeTab === "qa" ? "secondary" : "ghost"}
                onClick={() => setActiveTab("qa")}
                className="text-xs h-8 px-2 gap-1 font-semibold shrink-0"
              >
                <HelpCircle className="w-3.5 h-3.5" />
                Q&A ({qaItems.length})
              </Button>
              <Button
                size="sm"
                variant={activeTab === "polls" ? "secondary" : "ghost"}
                onClick={() => setActiveTab("polls")}
                className="text-xs h-8 px-2 gap-1 font-semibold shrink-0"
              >
                <BarChart3 className="w-3.5 h-3.5" />
                Poll{activePoll?.isOpen ? " ●" : ""}
              </Button>
              <Button
                size="sm"
                variant={activeTab === "participants" ? "secondary" : "ghost"}
                onClick={() => setActiveTab("participants")}
                className="text-xs h-8 px-2 gap-1 font-semibold shrink-0"
              >
                <Users className="w-3.5 h-3.5" />
                People ({attendeeCount})
              </Button>
              {isHost && (
                <Button
                  size="sm"
                  variant={activeTab === "queue" ? "secondary" : "ghost"}
                  onClick={() => setActiveTab("queue")}
                  className="text-xs h-8 px-2 gap-1 font-semibold shrink-0"
                >
                  <Hand className="w-3.5 h-3.5" />
                  Queue ({handRaises.length})
                </Button>
              )}
            </div>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => setMobilePanelOpen(false)}
              className="lg:hidden h-8 w-8 p-0 shrink-0 text-muted-foreground hover:text-foreground"
              title="Close panel"
            >
              <X className="w-4 h-4" />
            </Button>
          </div>

          {/* TAB 1: LIVE CHAT */}
          {activeTab === "chat" && (
            <div className="flex-1 flex flex-col overflow-hidden">
              <div className="flex-1 p-3 overflow-y-auto space-y-3">
                {messages.map((msg) => (
                  <div
                    key={msg.id}
                    className={`rounded-xl p-2.5 text-xs space-y-1 ${
                      msg.isHost
                        ? "bg-primary/10 border border-primary/20 text-foreground"
                        : "bg-secondary/70 text-foreground"
                    }`}
                  >
                    <div className="flex items-center justify-between text-[10px]">
                      <span className="font-bold flex items-center gap-1">
                        {msg.senderName}
                        {msg.isHost && (
                          <Badge className="bg-primary/20 text-primary border-primary/30 text-[9px] py-0 px-1">
                            HOST
                          </Badge>
                        )}
                      </span>
                      <span className="text-muted-foreground font-mono">{msg.time}</span>
                    </div>
                    <p className="leading-relaxed text-xs break-words">{msg.text}</p>
                    {msg.imageUrl && (
                      <div className="relative mt-1.5 group rounded-lg overflow-hidden border border-border/50 bg-black/30">
                        <img
                          src={msg.imageUrl}
                          alt={msg.imageName || "Shared classroom image"}
                          className="w-full max-h-44 object-contain cursor-pointer"
                          onClick={() =>
                            setLightboxContent({
                              type: "image",
                              src: msg.imageUrl!,
                              title: msg.imageName || "Shared Image",
                              subtitle: `Shared by ${msg.senderName}`,
                            })
                          }
                        />
                        <button
                          type="button"
                          onClick={() =>
                            setLightboxContent({
                              type: "image",
                              src: msg.imageUrl!,
                              title: msg.imageName || "Shared Image",
                              subtitle: `Shared by ${msg.senderName}`,
                            })
                          }
                          className="absolute top-1.5 right-1.5 px-2 py-1 rounded-md bg-black/75 text-white text-[10px] font-semibold flex items-center gap-1 hover:bg-primary transition-colors"
                          title="Enlarge image"
                        >
                          <Maximize2 className="w-3 h-3" />
                          Enlarge
                        </button>
                      </div>
                    )}
                  </div>
                ))}
                <div ref={chatBottomRef} />
              </div>

              {/* Chat Input + Image Share */}
              <form onSubmit={handleSendMessage} className="p-3 border-t border-border/60 flex gap-2">
                <input
                  ref={chatImageInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handleUploadChatImage}
                  className="hidden"
                />
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={isUploadingChatImage}
                  onClick={() => chatImageInputRef.current?.click()}
                  className="h-9 w-9 p-0 shrink-0 border-border/60"
                  title="Share an image in class"
                >
                  {isUploadingChatImage ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <ImageIcon className="w-3.5 h-3.5 text-primary" />
                  )}
                </Button>
                <Input
                  value={chatInput}
                  onChange={(e) => setChatInput(e.target.value)}
                  placeholder="Send a message to class..."
                  className="text-xs h-9 bg-background/80"
                />
                <Button type="submit" size="sm" className="h-9 px-3 bg-primary text-primary-foreground">
                  <Send className="w-3.5 h-3.5" />
                </Button>
              </form>
            </div>
          )}

          {/* TAB 2: MODERATED LIVE Q&A */}
          {activeTab === "qa" && (
            <div className="flex-1 flex flex-col overflow-hidden">
              <div className="flex-1 p-3 overflow-y-auto space-y-3">
                {qaItems.length === 0 ? (
                  <div className="text-center py-8 text-muted-foreground space-y-2">
                    <HelpCircle className="w-8 h-8 mx-auto text-muted-foreground/30" />
                    <p className="text-xs">No questions yet. Ask something below!</p>
                  </div>
                ) : (
                  qaItems.map((item) => (
                    <div
                      key={item.id}
                      className="p-3 rounded-xl bg-secondary/70 border border-border/40 space-y-2 text-xs"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <span className="font-semibold text-foreground text-[11px]">
                          {item.user?.name || "Student"}
                        </span>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => handleUpvote(item.id)}
                          className="h-6 px-2 text-[10px] gap-1 hover:text-primary"
                        >
                          <ThumbsUp className="w-3 h-3" />
                          <span>{item.upvotes_count}</span>
                        </Button>
                      </div>

                      <p className="text-xs text-foreground leading-relaxed">{item.question_text}</p>

                      {/* Display Answer if present */}
                      {item.is_answered && item.answer_text ? (
                        <div className="mt-2 p-2 rounded-lg bg-primary/10 border border-primary/20 text-[11px] space-y-1">
                          <div className="flex items-center gap-1 font-bold text-primary">
                            <CheckCircle2 className="w-3 h-3" />
                            <span>Answer from {item.answered_by || "Host"}:</span>
                          </div>
                          <p className="text-muted-foreground">{item.answer_text}</p>
                        </div>
                      ) : isHost ? (
                        <div className="pt-1">
                          {answeringId === item.id ? (
                            <div className="space-y-1.5 pt-1">
                              <Input
                                value={answerInput}
                                onChange={(e) => setAnswerInput(e.target.value)}
                                placeholder="Type answer for class..."
                                className="text-xs h-8"
                              />
                              <div className="flex justify-end gap-1.5">
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  onClick={() => setAnsweringId(null)}
                                  className="h-7 text-xs"
                                >
                                  Cancel
                                </Button>
                                <Button
                                  size="sm"
                                  onClick={() => handleAnswerSubmit(item.id)}
                                  className="h-7 text-xs bg-primary text-primary-foreground"
                                >
                                  Post Answer
                                </Button>
                              </div>
                            </div>
                          ) : (
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => setAnsweringId(item.id)}
                              className="text-[10px] h-6 px-2 border-primary/30 text-primary"
                            >
                              Answer Live
                            </Button>
                          )}
                        </div>
                      ) : null}
                    </div>
                  ))
                )}
              </div>

              {/* Submit Question Form */}
              <form onSubmit={handleAskQuestion} className="p-3 border-t border-border/60 flex gap-2">
                <Input
                  value={questionInput}
                  onChange={(e) => setQuestionInput(e.target.value)}
                  placeholder="Ask a question for the speaker..."
                  className="text-xs h-9 bg-background/80"
                />
                <Button type="submit" size="sm" className="h-9 px-3 bg-primary text-primary-foreground">
                  <Send className="w-3.5 h-3.5" />
                </Button>
              </form>
            </div>
          )}

          {/* TAB 2B: LIVE REAL-TIME POLLS */}
          {activeTab === "polls" && user?.id && (
            <ClassroomPollPanel
              userId={user.id}
              isHost={isHost}
              activePoll={activePoll}
              onLaunchPoll={handleLaunchPoll}
              onVote={handleVotePoll}
              onClosePoll={handleClosePoll}
              onClearPoll={handleClearPoll}
            />
          )}

          {/* TAB 3: CONNECTED PARTICIPANTS & HOST MEDIA CONTROLS */}
          {activeTab === "participants" && (
            <div className="flex-1 p-3 overflow-y-auto space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h4 className="text-xs font-bold text-foreground">
                    Participants ({attendeeCount})
                  </h4>
                  <p className="text-[11px] text-muted-foreground">
                    Live presence, peer state &amp; active A/V transmission
                  </p>
                </div>
                {(isHost || import.meta.env.DEV) && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => setDiagnosticsOpen(true)}
                    className="h-7 px-2 text-[10px] gap-1 shrink-0"
                  >
                    <Wifi className="w-3 h-3 text-primary" />
                    WebRTC Stats
                  </Button>
                )}
              </div>

              {isHost && (
                <Card className="p-3 bg-secondary/40 border-border/60 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-foreground">Participant Screen Share</p>
                    <p className="text-[10px] text-muted-foreground">
                      {allowParticipantScreenShare ? "Allowed for participants" : "Host only"}
                    </p>
                  </div>
                  <Button
                    size="sm"
                    variant={allowParticipantScreenShare ? "secondary" : "outline"}
                    onClick={handleToggleGlobalScreenShare}
                    className="h-7 text-[11px] shrink-0"
                  >
                    {allowParticipantScreenShare ? "Disable All" : "Allow All"}
                  </Button>
                </Card>
              )}

              <div className="space-y-2">
                {(presenceParticipants.length > 0
                  ? presenceParticipants
                  : [
                      {
                        userId: user?.id || "self",
                        name: profile?.name || "You",
                        isHost,
                        micActive,
                        videoActive,
                        isScreenSharing,
                      },
                    ]
                ).map((p) => {
                  const isSelf = p.userId === user?.id;
                  const remotePeer = remotePeers.find((rp) => rp.userId === p.userId);
                  const connState = isSelf ? "connected" : peerConnectionStates.get(p.userId) || "signalling";
                  const diag = peerDiagnostics.get(p.userId);
                  const liveStats = detailedPeerStats.get(p.userId);
                  const isSpeakingNow = speakingUserIds.has(p.userId);
                  const isMuted = mutedParticipantIds.includes(p.userId);
                  const isScreenBlocked = blockedScreenShareIds.includes(p.userId);
                  const liveMic = isSelf ? micActive : (remotePeer?.hasAudio ?? p.micActive);
                  const liveVideo = isSelf ? videoActive : (remotePeer?.hasVideo ?? p.videoActive);
                  const liveScreen = isSelf ? isScreenSharing : (remotePeer?.isScreenSharing ?? p.isScreenSharing);
                  const connLabel = isSelf
                    ? "Local host/client"
                    : connState === "connected"
                      ? liveStats?.hasMediaFlow
                        ? "Media Active"
                        : "Peer Linked (Idle)"
                      : connState;

                  return (
                    <Card key={p.userId} className="p-3 glass-card border-border/60 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <div
                            className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold shrink-0 ${
                              isSpeakingNow
                                ? "bg-emerald-500/20 text-emerald-400 ring-2 ring-emerald-500/60"
                                : "bg-primary/20 text-primary"
                            }`}
                          >
                            {p.name.charAt(0).toUpperCase()}
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className="text-xs font-bold text-foreground truncate">
                                {p.name}
                                {isSelf && " (You)"}
                              </span>
                              {p.isHost && (
                                <Badge className="bg-primary/20 text-primary border-primary/30 text-[9px] py-0 px-1">
                                  HOST
                                </Badge>
                              )}
                              {raisedHandUserIds.has(p.userId) && (
                                <Badge className="bg-amber-500/20 text-amber-300 border-amber-500/40 text-[9px] py-0 px-1.5 gap-0.5 animate-pulse">
                                  <Hand className="w-2.5 h-2.5" />
                                  Raised
                                </Badge>
                              )}
                            </div>
                            <div className="flex items-center gap-1.5 text-[10px] text-muted-foreground">
                              <span
                                className={`inline-flex items-center gap-1 ${
                                  connState === "connected"
                                    ? "text-emerald-400"
                                    : connState === "failed" || connState === "disconnected"
                                    ? "text-destructive"
                                    : "text-amber-400"
                                }`}
                              >
                                <Wifi className="w-2.5 h-2.5" />
                                {connLabel}
                                {diag?.rtt !== undefined && ` (${diag.rtt}ms)`}
                              </span>
                              {isSpeakingNow && (
                                <span className="text-emerald-400 font-semibold flex items-center gap-0.5">
                                  • <Volume2 className="w-2.5 h-2.5" /> Speaking
                                </span>
                              )}
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          {liveMic ? (
                            <Mic className="w-3.5 h-3.5 text-emerald-400" />
                          ) : (
                            <MicOff className="w-3.5 h-3.5 text-muted-foreground/60" />
                          )}
                          {liveVideo ? (
                            <Video className="w-3.5 h-3.5 text-primary" />
                          ) : (
                            <VideoOff className="w-3.5 h-3.5 text-muted-foreground/60" />
                          )}
                          {liveScreen && <ScreenShare className="w-3.5 h-3.5 text-accent" />}
                        </div>
                      </div>

                      {isHost && !isSelf && (
                        <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-border/40">
                          <Button
                            size="sm"
                            variant={isMuted ? "default" : "outline"}
                            onClick={() => handleHostToggleParticipantMic(p.userId, !isMuted)}
                            className="h-6 px-2 text-[10px] gap-1"
                          >
                            {isMuted ? <Mic className="w-3 h-3" /> : <MicOff className="w-3 h-3" />}
                            {isMuted ? "Allow Mic" : "Mute Mic"}
                          </Button>

                          <Button
                            size="sm"
                            variant={isScreenBlocked ? "default" : "outline"}
                            onClick={() =>
                              handleHostToggleParticipantScreenShare(p.userId, isScreenBlocked)
                            }
                            className="h-6 px-2 text-[10px] gap-1"
                          >
                            <ScreenShare className="w-3 h-3" />
                            {isScreenBlocked ? "Allow Screen" : "Block Screen"}
                          </Button>

                          {isHost && whiteboardConfig.enabled && (
                            <Button
                              size="sm"
                              variant={
                                whiteboardConfig.drawMode === "all" ||
                                whiteboardConfig.allowedUserIds.includes(p.userId)
                                  ? "default"
                                  : "outline"
                              }
                              onClick={() => {
                                const hasAccess = whiteboardConfig.allowedUserIds.includes(p.userId);
                                const nextIds = hasAccess
                                  ? whiteboardConfig.allowedUserIds.filter((id) => id !== p.userId)
                                  : [...whiteboardConfig.allowedUserIds, p.userId];
                                handleHostUpdateWhiteboardConfig({
                                  drawMode: "custom",
                                  allowedUserIds: nextIds,
                                });
                              }}
                              className="h-6 px-2 text-[10px] gap-1"
                            >
                              <PenTool className="w-3 h-3" />
                              {whiteboardConfig.drawMode === "all"
                                ? "All Draw"
                                : whiteboardConfig.allowedUserIds.includes(p.userId)
                                ? "Revoke Draw"
                                : "Allow Draw"}
                            </Button>
                          )}

                          {(connState === "failed" || connState === "disconnected") && (
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => handleReconnectPeer(p.userId)}
                              className="h-6 px-2 text-[10px] gap-1 text-amber-400"
                            >
                              <RefreshCw className="w-3 h-3" />
                              Retry
                            </Button>
                          )}
                        </div>
                      )}
                    </Card>
                  );
                })}
              </div>
            </div>
          )}

          {/* TAB 4: SPEAKER QUEUE (HOST ONLY) */}
          {activeTab === "queue" && isHost && (
            <div className="flex-1 p-3 overflow-y-auto space-y-3">
              <h4 className="text-xs font-bold text-foreground">
                Raised Hands Queue ({handRaises.length})
              </h4>
              <p className="text-[11px] text-muted-foreground">
                Grant audience members speaking permissions one at a time.
              </p>

              {handRaises.length === 0 ? (
                <div className="text-center py-10 text-muted-foreground space-y-2">
                  <Hand className="w-8 h-8 mx-auto text-muted-foreground/30" />
                  <p className="text-xs">No attendees currently have their hand raised.</p>
                </div>
              ) : (
                handRaises.map((raise) => (
                  <Card key={raise.id} className="p-3 glass-card border-border/60 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-xs text-foreground">
                        {raise.user?.name || "Student"}
                      </span>
                      {raise.is_approved ? (
                        <Badge className="bg-emerald-500/20 text-emerald-400 text-[10px]">
                          Speaking Enabled
                        </Badge>
                      ) : (
                        <Badge variant="outline" className="text-amber-400 border-amber-400/40 text-[10px]">
                          Waiting
                        </Badge>
                      )}
                    </div>

                    <div className="flex items-center gap-2 pt-1">
                      {raise.is_approved ? (
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => handleApproveSpeaker(raise, false)}
                          className="h-7 text-xs flex-1"
                        >
                          Revoke Mic
                        </Button>
                      ) : (
                        <Button
                          size="sm"
                          onClick={() => handleApproveSpeaker(raise, true)}
                          className="h-7 text-xs flex-1 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold"
                        >
                          Allow to Speak
                        </Button>
                      )}
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => handleDismissSpeaker(raise)}
                        className="h-7 w-7 p-0 text-muted-foreground hover:text-destructive"
                      >
                        <X className="w-3.5 h-3.5" />
                      </Button>
                    </div>
                  </Card>
                ))
              )}
            </div>
          )}
        </div>
      </div>

      {/* PRE-JOIN INTAKE QUESTION DIALOG */}
      <Dialog open={preJoinModalOpen} onOpenChange={setPreJoinModalOpen}>
        <DialogContent className="glass-card border-border/80 max-w-md">
          <DialogHeader>
            <DialogTitle className="text-base font-bold text-foreground">
              Quick Pre-Join Question from Host
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              {virtualClass.pre_join_question}
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSubmitPreJoin} className="space-y-4">
            <Textarea
              required
              placeholder="Type your response..."
              value={preJoinAnswer}
              onChange={(e) => setPreJoinAnswer(e.target.value)}
              className="bg-secondary/40 text-xs min-h-[80px]"
            />
            <DialogFooter>
              <Button
                type="submit"
                size="sm"
                disabled={isSubmittingPreJoin || !preJoinAnswer.trim()}
                className="bg-primary hover:bg-primary/90 text-primary-foreground text-xs font-semibold"
              >
                {isSubmittingPreJoin && <Loader2 className="w-3.5 h-3.5 animate-spin mr-1.5" />}
                Submit &amp; Continue
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* CLASS DETAILS & ANNOUNCEMENT POPUP DIALOG (Mobile & Desktop) */}
      <Dialog open={classInfoOpen} onOpenChange={setClassInfoOpen}>
        <DialogContent className="glass-card border-border/80 max-w-md">
          <DialogHeader>
            <DialogTitle className="text-base font-bold text-foreground flex items-center gap-2">
              <Info className="w-4 h-4 text-primary shrink-0" />
              <span className="truncate">{virtualClass.title}</span>
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              {virtualClass.subject} • Host: {virtualClass.host?.name || "Verified Educator"}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 text-xs py-1">
            {virtualClass.host_announcements && (
              <div className="p-3 rounded-xl bg-primary/10 border border-primary/20 space-y-1">
                <p className="font-semibold text-primary flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-accent" />
                  Host Announcement
                </p>
                <p className="text-foreground leading-relaxed">{virtualClass.host_announcements}</p>
              </div>
            )}
            <div className="grid grid-cols-2 gap-2">
              <div className="p-2.5 rounded-lg bg-secondary/50 border border-border/40">
                <p className="text-[10px] text-muted-foreground">Participants</p>
                <p className="font-bold text-foreground mt-0.5">
                  {attendeeCount} / {virtualClass.max_capacity}
                </p>
              </div>
              <div className="p-2.5 rounded-lg bg-secondary/50 border border-border/40">
                <p className="text-[10px] text-muted-foreground">Status</p>
                <p className="font-bold text-foreground mt-0.5 uppercase">
                  {virtualClass.status}
                </p>
              </div>
            </div>
            {virtualClass.presentation_slides_url && (
              <div className="pt-1">
                {sharedSlideIsImage ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setClassInfoOpen(false);
                      setLightboxContent({
                        type: "image",
                        src: virtualClass.presentation_slides_url!,
                        title: `${virtualClass.title} — Shared Slide / Image`,
                      });
                    }}
                    className="w-full text-xs gap-1.5"
                  >
                    <Maximize2 className="w-3.5 h-3.5" />
                    Open Shared Slide in Lightbox
                  </Button>
                ) : (
                  <Button size="sm" variant="outline" asChild className="w-full text-xs gap-1.5">
                    <a href={virtualClass.presentation_slides_url} target="_blank" rel="noopener noreferrer">
                      <Download className="w-3.5 h-3.5" />
                      Download Shared Class Notes
                    </a>
                  </Button>
                )}
              </div>
            )}
          </div>
          <DialogFooter>
            <Button size="sm" onClick={() => setClassInfoOpen(false)} className="text-xs">
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* REUSABLE SHARED CONTENT ZOOM / ENLARGE LIGHTBOX */}
      <SharedContentLightbox
        open={Boolean(lightboxContent)}
        content={lightboxContent}
        onClose={() => setLightboxContent(null)}
      />

      {/* HOST / DEV WEBRTC DIAGNOSTICS INSPECTOR (Never exposed to ordinary students) */}
      {(isHost || import.meta.env.DEV) && (
        <Dialog open={diagnosticsOpen} onOpenChange={setDiagnosticsOpen}>
          <DialogContent className="max-w-4xl max-h-[88vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2 text-base">
                <Wifi className="w-4 h-4 text-primary" />
                Live Virtual Class WebRTC Diagnostics
              </DialogTitle>
              <DialogDescription className="text-xs">
                Real-time peer connection states, RTCPeerConnection.getStats() telemetry, and signalling lifecycle events.
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-4 text-xs">
              <div className="space-y-2">
                <h4 className="font-bold uppercase tracking-wide text-[11px] text-muted-foreground">
                  Peer Connections ({peerConnectionsRef.current.size})
                </h4>
                {Array.from(detailedPeerStats.values()).length === 0 ? (
                  <p className="text-muted-foreground rounded border p-3">
                    No active remote peer connections yet (waiting for another participant in class).
                  </p>
                ) : (
                  <div className="space-y-2">
                    {Array.from(detailedPeerStats.values()).map((st) => (
                      <Card key={st.targetUserId} className="p-3 space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-mono font-semibold">Peer: {st.targetUserId.slice(0, 12)}...</span>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Badge variant="outline">conn: {st.connectionState}</Badge>
                            <Badge variant="outline">ice: {st.iceConnectionState}</Badge>
                            <Badge variant="outline">sig: {st.signalingState}</Badge>
                            <Badge variant="secondary">pair: {st.selectedCandidateType}</Badge>
                            <Button
                              size="sm"
                              variant="outline"
                              className="h-6 px-2 text-[10px]"
                              onClick={() => void handleReconnectPeer(st.targetUserId)}
                            >
                              <RefreshCw className="w-3 h-3 mr-1" /> Force ICE Restart
                            </Button>
                          </div>
                        </div>
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px] text-muted-foreground">
                          <div>RTT: <strong className="text-foreground">{st.rttMs ?? "-"} ms</strong></div>
                          <div>Jitter: <strong className="text-foreground">{st.jitterMs ?? "-"} ms</strong></div>
                          <div>Packets Lost: <strong className="text-foreground">{st.packetsLost}</strong></div>
                          <div>Out Bitrate: <strong className="text-foreground">{st.availableOutgoingBitrateKbps ?? "-"} kbps</strong></div>
                          <div>Audio Pkts (Tx/Rx): <strong className="text-foreground">{st.audioPacketsSent}/{st.audioPacketsReceived}</strong></div>
                          <div>Video Pkts (Tx/Rx): <strong className="text-foreground">{st.videoPacketsSent}/{st.videoPacketsReceived}</strong></div>
                          <div>FPS / Enc / Dec / Drop: <strong className="text-foreground">{st.framesPerSecond ?? "-"}/{st.framesEncoded ?? "-"}/{st.framesDecoded ?? "-"}/{st.framesDropped ?? 0}</strong></div>
                          <div>Remote Tracks (A/V): <strong className="text-foreground">{st.remoteAudioState} / {st.remoteVideoState}</strong></div>
                          <div>SDP Audio Dir (want/cur): <strong className="text-foreground">{st.audioDirection ?? "-"}/{st.audioCurrentDirection ?? "-"}</strong></div>
                          <div>SDP Video Dir (want/cur): <strong className="text-foreground">{st.videoDirection ?? "-"}/{st.videoCurrentDirection ?? "-"}</strong></div>
                        </div>
                        {st.diagnosticHint && (
                          <div className="rounded bg-muted/40 px-2 py-1 text-[11px] font-medium text-foreground">
                            {st.diagnosticHint}
                          </div>
                        )}
                      </Card>
                    ))}
                  </div>
                )}
              </div>

              <div className="space-y-2">
                <h4 className="font-bold uppercase tracking-wide text-[11px] text-muted-foreground">
                  Recent WebRTC Lifecycle Events ({webrtcLogs.length})
                </h4>
                <div className="max-h-56 overflow-y-auto rounded border bg-muted/20 p-2 space-y-1 font-mono text-[10px]">
                  {webrtcLogs.length === 0 ? (
                    <span className="text-muted-foreground">No events captured yet.</span>
                  ) : (
                    webrtcLogs.map((ev) => (
                      <div key={ev.id} className="flex flex-wrap gap-x-2 border-b border-border/30 py-1">
                        <span className="text-muted-foreground">{ev.timestamp.slice(11, 19)}</span>
                        <span className="font-bold text-primary">{ev.event}</span>
                        {ev.peerId && <span>peer={ev.peerId.slice(0, 8)}</span>}
                        {ev.connectionState && <span>conn={ev.connectionState}</span>}
                        {ev.iceState && <span>ice={ev.iceState}</span>}
                        {ev.signalingState && <span>sig={ev.signalingState}</span>}
                        {ev.detail && <span className="text-muted-foreground">{ev.detail}</span>}
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}

