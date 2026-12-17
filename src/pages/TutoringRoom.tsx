import { useState, useEffect, useRef } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { 
  Mic, MicOff, Video, VideoOff, ScreenShare, MonitorUp, PhoneOff, MessageSquare, 
  PenTool, Eraser, Trash2, Send, Clock, Star, ShieldCheck, Users, 
  Maximize2, Sparkles, BookOpen, CheckCircle2, Loader2, ArrowLeft,
  Image as ImageIcon, PlusCircle, Bell
} from "lucide-react";
import { toast } from "sonner";
import { submitTutorReview } from "@/lib/tutorService";
import {
  createPeerConnection,
  fetchIceServers,
  captureScreenShareStream,
  syncPeerSendersAndRenegotiate,
  type IceServerConfig,
} from "@/lib/webrtcService";
import {
  syncServerTimeOffset,
  getSyncedNowMs,
  computeSessionCountdown,
  evaluateJoinAccess,
  formatCountdownDuration,
  sendSessionReminderNotification,
  TUTOR_ROOM_JOIN_WINDOW_MINUTES,
  type SessionCountdownState,
  type JoinAccessEvaluation,
} from "@/lib/classroomTiming";
import {
  SharedContentLightbox,
  type SharedLightboxContent,
} from "@/components/classroom/SharedContentLightbox";

interface ChatMessage {
  id: string;
  senderName: string;
  senderId: string;
  text: string;
  time: string;
  imageUrl?: string;
  imageName?: string;
}

export default function TutoringRoom() {
  const { roomId } = useParams<{ roomId: string }>();
  const navigate = useNavigate();

  const [user, setUser] = useState<any>(null);
  const [profile, setProfile] = useState<any>(null);
  const [booking, setBooking] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  // Audio / Video states
  const [isMuted, setIsMuted] = useState(false);
  const [isVideoOff, setIsVideoOff] = useState(false);
  const [isScreenSharing, setIsScreenSharing] = useState(false);
  const isScreenSharingRef = useRef(false);
  const localVideoRef = useRef<HTMLVideoElement>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const screenStreamRef = useRef<MediaStream | null>(null);

  // WebRTC peer connection for real 2-way A/V with the remote participant
  const peerConnectionRef = useRef<RTCPeerConnection | null>(null);
  const remoteStreamRef = useRef<MediaStream>(new MediaStream());
  const remoteVideoRef = useRef<HTMLVideoElement>(null);
  const channelRef = useRef<any>(null);
  const remoteUserIdRef = useRef<string | null>(null);
  const pendingIceCandidatesRef = useRef<RTCIceCandidateInit[]>([]);
  const lastDrawPosRef = useRef<{ x: number; y: number } | null>(null);
  const [remoteConnected, setRemoteConnected] = useState(false);
  const [remoteName, setRemoteName] = useState<string>("");
  const iceConfigRef = useRef<IceServerConfig | null>(null);

  // View mode: 'split' (video + whiteboard), 'whiteboard_focus', 'video_focus'
  const [viewMode, setViewMode] = useState<"split" | "whiteboard" | "video">("split");

  // Chat states
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [newMessage, setNewMessage] = useState("");
  const chatEndRef = useRef<HTMLDivElement>(null);

  // Whiteboard Canvas states
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [isDrawing, setIsDrawing] = useState(false);
  const [penColor, setPenColor] = useState("#a855f7"); // primary violet
  const [brushSize, setBrushSize] = useState(3);
  const [tool, setTool] = useState<"pen" | "eraser">("pen");

  // Shared content enlargement lightbox & image sharing
  const [lightboxContent, setLightboxContent] = useState<SharedLightboxContent | null>(null);
  const [remoteScreenSharing, setRemoteScreenSharing] = useState(false);
  const [isUploadingImage, setIsUploadingImage] = useState(false);
  const chatImageInputRef = useRef<HTMLInputElement>(null);

  // Authoritative persistent session timer
  const [isTutor, setIsTutor] = useState(false);
  const [serverOffsetMs, setServerOffsetMs] = useState(0);
  const [countdown, setCountdown] = useState<SessionCountdownState | null>(null);
  const [joinAccess, setJoinAccess] = useState<JoinAccessEvaluation | null>(null);
  const [reminderEnabled, setReminderEnabled] = useState(false);
  const [isExtendingSession, setIsExtendingSession] = useState(false);
  const autoCompletedRef = useRef(false);
  const mediaStartedRef = useRef(false);

  // Post-session review modal
  const [reviewModalOpen, setReviewModalOpen] = useState(false);
  const [ratingScore, setRatingScore] = useState(5);
  const [reviewComment, setReviewComment] = useState("");
  const [isSubmittingReview, setIsSubmittingReview] = useState(false);

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session: authSession } }) => {
      setUser(authSession?.user ?? null);
      if (!authSession?.user) {
        toast.error("Please login to join the tutoring room");
        navigate("/auth");
        return;
      }
      initializeRoom(authSession.user.id);
    });

    return () => {
      cleanupMedia();
    };
  }, [roomId]);

  const cleanupMedia = () => {
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((track) => track.stop());
      localStreamRef.current = null;
    }
    if (screenStreamRef.current) {
      screenStreamRef.current.getTracks().forEach((track) => track.stop());
      screenStreamRef.current = null;
    }
    if (peerConnectionRef.current) {
      peerConnectionRef.current.close();
      peerConnectionRef.current = null;
    }
    if (channelRef.current) {
      supabase.removeChannel(channelRef.current);
      channelRef.current = null;
    }
    pendingIceCandidatesRef.current = [];
  };

  // Re-attach local & remote MediaStreams whenever video tiles mount/remount (e.g. viewMode toggle or remoteConnected change)
  useEffect(() => {
    if (remoteConnected && remoteVideoRef.current && remoteVideoRef.current.srcObject !== remoteStreamRef.current) {
      remoteVideoRef.current.srcObject = remoteStreamRef.current;
      remoteVideoRef.current.play().catch(() => {});
    }
  }, [remoteConnected, viewMode]);

  useEffect(() => {
    const targetStream = isScreenSharing && screenStreamRef.current
      ? screenStreamRef.current
      : localStreamRef.current;
    if (localVideoRef.current && targetStream && localVideoRef.current.srcObject !== targetStream) {
      localVideoRef.current.srcObject = targetStream;
      localVideoRef.current.play().catch(() => {});
    }
  }, [isVideoOff, isScreenSharing, viewMode, loading]);

  const flushPendingIceCandidates = async (pc: RTCPeerConnection) => {
    const queued = pendingIceCandidatesRef.current;
    if (queued.length === 0) return;
    pendingIceCandidatesRef.current = [];
    for (const candidate of queued) {
      try {
        await pc.addIceCandidate(new RTCIceCandidate(candidate));
      } catch (err) {
        console.warn("[TutoringRoom] Failed flushing ICE candidate:", err);
      }
    }
  };

  const syncTutoringTracks = async (overrideScreenSharing?: boolean) => {
    const pc = peerConnectionRef.current;
    if (!pc || pc.connectionState === "closed") return;

    const sharingNow = overrideScreenSharing ?? isScreenSharingRef.current;
    const activeVideoTrack = sharingNow
      ? screenStreamRef.current?.getVideoTracks()[0] || null
      : localStreamRef.current?.getVideoTracks()[0] || null;
    const activeVideoStream = sharingNow ? screenStreamRef.current : localStreamRef.current;
    const activeAudioTrack = localStreamRef.current?.getAudioTracks()[0] || null;
    const activeAudioStream = localStreamRef.current;

    await syncPeerSendersAndRenegotiate(pc, {
      videoTrack: activeVideoTrack,
      videoStream: activeVideoStream,
      audioTrack: activeAudioTrack,
      audioStream: activeAudioStream,
      onRenegotiate: async () => {
        if (!user?.id || !remoteUserIdRef.current || !channelRef.current) return;
        try {
          const offer = await pc.createOffer();
          await pc.setLocalDescription(offer);
          channelRef.current.send({
            type: "broadcast",
            event: "tutoring_offer",
            payload: {
              from: user.id,
              to: remoteUserIdRef.current,
              name: profile?.name || "Participant",
              sdp: offer,
            },
          });
        } catch (err) {
          console.warn("[TutoringRoom] Renegotiation failed:", err);
        }
      },
    });
  };

  const initializeRoom = async (userId: string) => {
    try {
      setLoading(true);

      const [offset, profileRes, bookingRes] = await Promise.all([
        syncServerTimeOffset(),
        supabase.from("profiles").select("*").eq("id", userId).maybeSingle(),
        supabase.from("tutor_bookings").select("*, tutor_profiles(*, profiles:user_id(name))").eq("room_id", roomId).maybeSingle(),
      ]);

      setServerOffsetMs(offset);
      if (profileRes.data) setProfile(profileRes.data);

      const bookingData = bookingRes.data as any;
      if (bookingData) {
        const tutorUserId = bookingData.tutor_profiles?.user_id;
        if (bookingData.student_id !== userId && tutorUserId !== userId) {
          toast.error("You are not authorized to enter this tutoring room.");
          navigate("/tutors");
          return;
        }
        setIsTutor(tutorUserId === userId);
        setBooking(bookingData);

        const initialCountdown = computeSessionCountdown({
          scheduledStart: bookingData.scheduled_start,
          scheduledEnd: bookingData.scheduled_end,
          durationMinutes: bookingData.duration_minutes,
          status: bookingData.status,
          endedAt: bookingData.ended_at,
          serverOffsetMs: offset,
        });
        setCountdown(initialCountdown);

        const initialAccess = evaluateJoinAccess({
          scheduledStart: bookingData.scheduled_start,
          scheduledEnd: bookingData.scheduled_end,
          durationMinutes: bookingData.duration_minutes,
          status: bookingData.status,
          endedAt: bookingData.ended_at,
          isInstant: bookingData.is_instant,
          isHostBypass: false,
          joinWindowMinutes: TUTOR_ROOM_JOIN_WINDOW_MINUTES,
          serverOffsetMs: offset,
        });
        setJoinAccess(initialAccess);

        // Do not start media or reopen if session is completed, cancelled, expired, or > 8 mins before start
        if (
          initialCountdown.phase === "ended" ||
          initialCountdown.phase === "cancelled" ||
          initialAccess.reason === "too_early"
        ) {
          setLoading(false);
          return;
        }

        // Record actual start timestamp once when entering an active scheduled booking
        if (initialCountdown.phase === "active" && bookingData.status === "scheduled") {
          const startedAtIso = bookingData.started_at || new Date(getSyncedNowMs(offset)).toISOString();
          supabase
            .from("tutor_bookings")
            .update({
              status: "in_progress",
              started_at: startedAtIso,
              updated_at: new Date().toISOString(),
            })
            .eq("id", bookingData.id)
            .then(({ error }) => {
              if (!error) {
                setBooking((prev: any) =>
                  prev ? { ...prev, status: "in_progress", started_at: startedAtIso } : prev
                );
              }
            });
        }
      }

      // Start local webcam stream
      mediaStartedRef.current = true;
      await startCameraStream();

      // Fetch TURN + STUN config from backend before creating any peer connections
      iceConfigRef.current = await fetchIceServers();
      console.info(
        `[TutoringRoom] ICE servers ready — hasTurn=${iceConfigRef.current.hasTurn}`
      );

      // Setup Supabase Realtime channel for whiteboard, chat AND WebRTC signalling
      const channel = supabase.channel(`tutoring-room-${roomId}`);
      channelRef.current = channel;

      // ── Helper: create / reuse the single peer connection ──────────────────
      const getOrCreatePc = (peerName: string, remoteId?: string) => {
        if (remoteId) remoteUserIdRef.current = remoteId;
        if (peerConnectionRef.current && peerConnectionRef.current.connectionState !== "closed") {
          return peerConnectionRef.current;
        }
        // Reset remote stream for fresh connection
        remoteStreamRef.current = new MediaStream();
        setRemoteConnected(false);

        const pc = createPeerConnection(
          "peer",
          localStreamRef.current,
          (track, stream) => {
            // Attach each incoming track to the shared remote stream
            if (!remoteStreamRef.current.getTracks().some((t) => t.id === track.id)) {
              remoteStreamRef.current.addTrack(track);
            }
            stream.getTracks().forEach((t) => {
              if (!remoteStreamRef.current.getTracks().some((ex) => ex.id === t.id)) {
                remoteStreamRef.current.addTrack(t);
              }
            });
            const attachAndPlayRemote = () => {
              if (remoteVideoRef.current) {
                remoteVideoRef.current.srcObject = remoteStreamRef.current;
                remoteVideoRef.current.play().catch(() => {});
              }
            };
            attachAndPlayRemote();
            track.addEventListener("unmute", attachAndPlayRemote);
            setRemoteConnected(true);
            if (peerName) setRemoteName(peerName);
          },
          (candidate) => {
            channel.send({
              type: "broadcast",
              event: "tutoring_ice",
              payload: { from: userId, candidate },
            });
          },
          (state) => {
            console.info(`[TutoringRoom] Peer connection state: ${state}`);
            if (state === "disconnected" || state === "failed") {
              console.warn("[TutoringRoom] Connection degraded; waiting for ICE restart...");
            }
            if (state === "closed") {
              setRemoteConnected(false);
            }
          },
          iceConfigRef.current ?? undefined,
        );
        peerConnectionRef.current = pc;
        return pc;
      };

      channel
        .on("broadcast", { event: "chat_message" }, ({ payload }) => {
          setMessages((prev) => [...prev, payload]);
        })
        .on("broadcast", { event: "whiteboard_draw" }, ({ payload }) => {
          drawRemoteStroke(payload);
        })
        .on("broadcast", { event: "whiteboard_clear" }, () => {
          clearCanvasLocal();
        })
        .on("broadcast", { event: "tutoring_screen_share" }, ({ payload }) => {
          if (payload.from !== userId) {
            setRemoteScreenSharing(Boolean(payload.isSharing));
          }
        })
        .on("broadcast", { event: "session_extended" }, ({ payload }) => {
          setBooking((prev: any) =>
            prev
              ? {
                  ...prev,
                  scheduled_end: payload.scheduledEnd,
                  duration_minutes: payload.durationMinutes,
                }
              : prev
          );
          toast.info(`Tutor extended the lesson by +${payload.addedMinutes} minutes.`);
        })
        .on("broadcast", { event: "session_ended" }, () => {
          setBooking((prev: any) =>
            prev
              ? {
                  ...prev,
                  status: "completed",
                  ended_at: new Date().toISOString(),
                }
              : prev
          );
        })
        // ── WebRTC signalling ─────────────────────────────────────────────────
        .on("broadcast", { event: "tutoring_offer" }, async ({ payload }) => {
          if (payload.to !== userId) return;
          const pc = getOrCreatePc(payload.name || "", payload.from);
          try {
            const isPolite = userId < payload.from;
            if (pc.signalingState !== "stable") {
              if (!isPolite) return;
              await pc.setLocalDescription({ type: "rollback" } as RTCSessionDescriptionInit);
            }
            await pc.setRemoteDescription(new RTCSessionDescription(payload.sdp));
            await flushPendingIceCandidates(pc);
            const answer = await pc.createAnswer();
            await pc.setLocalDescription(answer);
            channel.send({
              type: "broadcast",
              event: "tutoring_answer",
              payload: { from: userId, to: payload.from, sdp: answer },
            });
          } catch (err) {
            console.warn("Error handling tutoring offer:", err);
          }
        })
        .on("broadcast", { event: "tutoring_answer" }, async ({ payload }) => {
          if (payload.to !== userId) return;
          const pc = peerConnectionRef.current;
          if (pc && pc.signalingState === "have-local-offer") {
            try {
              await pc.setRemoteDescription(new RTCSessionDescription(payload.sdp));
              await flushPendingIceCandidates(pc);
            } catch (err) {
              console.warn("Error setting tutoring answer:", err);
            }
          }
        })
        .on("broadcast", { event: "tutoring_ice" }, async ({ payload }) => {
          if (payload.from === userId || !payload.candidate) return;
          const pc = peerConnectionRef.current;
          if (pc && pc.remoteDescription) {
            try {
              await pc.addIceCandidate(new RTCIceCandidate(payload.candidate));
            } catch (err) {
              console.warn("Error adding ICE candidate:", err);
            }
          } else {
            pendingIceCandidatesRef.current.push(payload.candidate);
          }
        })
        .on("broadcast", { event: "tutoring_peer_join" }, async ({ payload }) => {
          // The new joiner triggers the existing participant to create an offer
          if (payload.from === userId) return;
          setRemoteName(payload.name || "");
          const pc = getOrCreatePc(payload.name || "", payload.from);
          try {
            if (pc.signalingState !== "stable") return;
            const offer = await pc.createOffer();
            await pc.setLocalDescription(offer);
            channel.send({
              type: "broadcast",
              event: "tutoring_offer",
              payload: { from: userId, to: payload.from, name: profileRes.data?.name || "Participant", sdp: offer },
            });
          } catch (err) {
            console.warn("Error creating tutoring offer:", err);
          }
        })
        .subscribe(async (status) => {
          if (status === "SUBSCRIBED") {
            // Announce presence so the other participant can initiate WebRTC
            channel.send({
              type: "broadcast",
              event: "tutoring_peer_join",
              payload: { from: userId, name: profileRes.data?.name || "Participant" },
            });
          }
        });
    } catch (err) {
      console.error("Room init error:", err);
      toast.error("Could not initialize classroom session");
    } finally {
      setLoading(false);
    }
  };

  // Subscribe to booking updates via Postgres Changes so extensions/completion sync across tutor & student
  useEffect(() => {
    if (!booking?.id) return;

    const bookingChannel = supabase
      .channel(`tutor-booking-sync-${booking.id}`)
      .on(
        "postgres_changes",
        {
          event: "UPDATE",
          schema: "public",
          table: "tutor_bookings",
          filter: `id=eq.${booking.id}`,
        },
        (payload) => {
          setBooking((prev: any) => (prev ? { ...prev, ...(payload.new as any) } : prev));
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(bookingChannel);
    };
  }, [booking?.id]);

  // Persistent authoritative countdown timer derived strictly from booking timestamps & server clock
  useEffect(() => {
    if (!booking?.scheduled_start) return;

    const recalc = () => {
      const next = computeSessionCountdown({
        scheduledStart: booking.scheduled_start,
        scheduledEnd: booking.scheduled_end,
        durationMinutes: booking.duration_minutes,
        status: booking.status,
        endedAt: booking.ended_at,
        serverOffsetMs,
      });
      setCountdown(next);

      const nextAccess = evaluateJoinAccess({
        scheduledStart: booking.scheduled_start,
        scheduledEnd: booking.scheduled_end,
        durationMinutes: booking.duration_minutes,
        status: booking.status,
        endedAt: booking.ended_at,
        isInstant: booking.is_instant,
        isHostBypass: false,
        joinWindowMinutes: TUTOR_ROOM_JOIN_WINDOW_MINUTES,
        serverOffsetMs,
      });
      setJoinAccess(nextAccess);

      if (nextAccess.canJoin && !mediaStartedRef.current && user?.id) {
        toast.success("Classroom entry window is now open — connecting!");
        void sendSessionReminderNotification({
          userId: user.id,
          sessionKey: `tutor_room_unlock_${booking.id}`,
          title: `Classroom Open: ${booking.subject}`,
          message: "Your tutoring classroom is now open (8 minutes before start).",
          actionUrl: `/tutoring/room/${booking.room_id}`,
        });
        void initializeRoom(user.id);
      }

      if (
        next.phase === "ended" &&
        booking.status !== "completed" &&
        booking.status !== "cancelled" &&
        !autoCompletedRef.current
      ) {
        autoCompletedRef.current = true;
        const endedIso = new Date(next.endMs).toISOString();
        supabase
          .from("tutor_bookings")
          .update({
            status: "completed",
            ended_at: endedIso,
            updated_at: new Date().toISOString(),
          })
          .eq("id", booking.id)
          .then(({ error }) => {
            if (!error) {
              setBooking((prev: any) =>
                prev ? { ...prev, status: "completed", ended_at: endedIso } : prev
              );
            }
          });
        channelRef.current?.send({
          type: "broadcast",
          event: "session_ended",
          payload: {},
        });
        cleanupMedia();
        toast.info("Scheduled tutoring session has ended.");
        if (user && booking.student_id === user.id) {
          setReviewModalOpen(true);
        }
      }
    };

    recalc();
    const interval = setInterval(recalc, 1000);
    const onRefreshClock = () => {
      syncServerTimeOffset(true)
        .then((off) => setServerOffsetMs(off))
        .catch(() => {});
      recalc();
    };

    window.addEventListener("focus", onRefreshClock);
    window.addEventListener("online", onRefreshClock);
    document.addEventListener("visibilitychange", onRefreshClock);

    return () => {
      clearInterval(interval);
      window.removeEventListener("focus", onRefreshClock);
      window.removeEventListener("online", onRefreshClock);
      document.removeEventListener("visibilitychange", onRefreshClock);
    };
  }, [
    booking?.id,
    booking?.scheduled_start,
    booking?.scheduled_end,
    booking?.duration_minutes,
    booking?.status,
    booking?.ended_at,
    serverOffsetMs,
    user?.id,
  ]);

  const startCameraStream = async () => {
    let stream: MediaStream | null = null;
    try {
      // Try acquiring both video and audio
      stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: { echoCancellation: true, noiseSuppression: true },
      });
      setIsVideoOff(false);
      setIsMuted(false);
    } catch (bothErr) {
      console.warn("Could not acquire both video and audio, trying individual devices:", bothErr);
      // Try audio only
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: { echoCancellation: true, noiseSuppression: true },
        });
        setIsVideoOff(true);
        setIsMuted(false);
        toast.info("Connected with microphone only (camera unavailable or unpermitted).");
      } catch (audioErr) {
        // Try video only
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: true,
          });
          setIsVideoOff(false);
          setIsMuted(true);
          toast.info("Connected with camera only (microphone unavailable or unpermitted).");
        } catch (videoErr) {
          console.warn("No local media stream available:", videoErr);
          setIsVideoOff(true);
          setIsMuted(true);
          toast.info("Room loaded in presentation mode without local camera/mic stream.");
        }
      }
    }

    if (stream) {
      localStreamRef.current = stream;
      if (localVideoRef.current) {
        localVideoRef.current.srcObject = stream;
        localVideoRef.current.play().catch((err) => {
          if (err.name !== "AbortError") console.warn("Video play() rejected:", err);
        });
      }
    }
  };

  const toggleMic = async () => {
    const existingAudioTracks = localStreamRef.current?.getAudioTracks() || [];
    if (existingAudioTracks.length > 0) {
      const willMute = !isMuted;
      existingAudioTracks.forEach((track) => {
        track.enabled = !willMute;
      });
      setIsMuted(willMute);
      await syncTutoringTracks();
      if (willMute) {
        toast.info("Microphone muted");
      } else {
        toast.success("Microphone unmuted");
      }
    } else {
      // Dynamic acquire
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: { echoCancellation: true, noiseSuppression: true },
        });
        const audioTrack = stream.getAudioTracks()[0];
        if (localStreamRef.current) {
          localStreamRef.current.addTrack(audioTrack);
        } else {
          localStreamRef.current = new MediaStream([audioTrack]);
        }
        setIsMuted(false);
        await syncTutoringTracks();
        toast.success("Microphone connected and unmuted");
      } catch (err: any) {
        console.error("Mic error:", err);
        toast.error("Microphone access denied or unavailable.");
      }
    }
  };

  const toggleVideo = async () => {
    const existingVideoTracks = localStreamRef.current?.getVideoTracks() || [];
    if (existingVideoTracks.length > 0) {
      const willTurnOff = !isVideoOff;
      existingVideoTracks.forEach((track) => {
        track.enabled = !willTurnOff;
      });
      setIsVideoOff(willTurnOff);
      await syncTutoringTracks();
      if (willTurnOff) {
        toast.info("Camera paused");
      } else {
        toast.success("Camera resumed");
      }
    } else {
      // Dynamic acquire
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { width: { ideal: 1280 }, height: { ideal: 720 } },
        });
        const videoTrack = stream.getVideoTracks()[0];
        if (!localStreamRef.current) {
          localStreamRef.current = new MediaStream();
        }
        // Remove any stale video tracks first
        localStreamRef.current.getVideoTracks().forEach((t) => {
          t.stop();
          localStreamRef.current!.removeTrack(t);
        });
        localStreamRef.current.addTrack(videoTrack);
        if (localVideoRef.current && !isScreenSharing) {
          // Re-assign srcObject to force browser to pick up the new track
          localVideoRef.current.srcObject = localStreamRef.current;
          localVideoRef.current.play().catch((err) => {
            if (err.name !== "AbortError") console.warn("Video play() rejected:", err);
          });
        }
        setIsVideoOff(false);
        await syncTutoringTracks();
        toast.success("Camera connected");
      } catch (err: any) {
        console.error("Video error:", err);
        toast.error("Camera access denied or unavailable.");
      }
    }
  };

  const stopTutoringScreenShare = async () => {
    if (!screenStreamRef.current) return;
    console.info("[ScreenShare] Stopping TutoringRoom screen share");
    screenStreamRef.current.getTracks().forEach((t) => {
      t.onended = null;
      t.stop();
    });
    screenStreamRef.current = null;
    isScreenSharingRef.current = false;
    setIsScreenSharing(false);
    await syncTutoringTracks(false);

    if (localVideoRef.current) {
      localVideoRef.current.srcObject = localStreamRef.current;
      if (localStreamRef.current) {
        localVideoRef.current.play().catch(() => {});
      }
    }
    channelRef.current?.send({
      type: "broadcast",
      event: "tutoring_screen_share",
      payload: { from: user?.id, isSharing: false },
    });
    toast.info("Screen sharing ended");
  };

  const toggleScreenShare = async () => {
    if (isScreenSharing) {
      await stopTutoringScreenShare();
    } else {
      try {
        console.info("[ScreenShare] Requesting display media in TutoringRoom");
        const screenStream = await captureScreenShareStream();
        screenStreamRef.current = screenStream;
        const screenTrack = screenStream.getVideoTracks()[0];
        isScreenSharingRef.current = true;
        setIsScreenSharing(true);

        if (localVideoRef.current) {
          localVideoRef.current.srcObject = screenStream;
          localVideoRef.current.play().catch(() => {});
        }
        await syncTutoringTracks(true);
        channelRef.current?.send({
          type: "broadcast",
          event: "tutoring_screen_share",
          payload: { from: user?.id, isSharing: true },
        });

        if (screenTrack) {
          screenTrack.onended = () => {
            void stopTutoringScreenShare();
          };
        }
        toast.success("Screen sharing started");
      } catch (err: unknown) {
        const errorObj = err as { name?: string; message?: string };
        if (errorObj?.name === "ScreenShareUnsupportedError") {
          toast.error(errorObj.message || "Screen sharing is unsupported on this mobile browser.", {
            duration: 6000,
          });
        } else if (errorObj?.name !== "NotAllowedError" && errorObj?.name !== "AbortError") {
          toast.error("Screen share failed: " + (errorObj?.message || "Unknown error"));
        }
      }
    }
  };

  const handleExtendTutoringSession = async (addedMinutes: number = 15) => {
    if (!booking || !isTutor || isExtendingSession) return;
    setIsExtendingSession(true);
    try {
      const nowSyncedMs = getSyncedNowMs(serverOffsetMs);
      const rawEndMs = booking.scheduled_end
        ? new Date(booking.scheduled_end).getTime()
        : new Date(booking.scheduled_start).getTime() + (booking.duration_minutes || 60) * 60_000;
      const baseEndMs = Math.max(rawEndMs, nowSyncedMs);
      const newEndIso = new Date(baseEndMs + addedMinutes * 60_000).toISOString();
      const newDuration = (booking.duration_minutes || 60) + addedMinutes;
      autoCompletedRef.current = false;

      const { error } = await supabase
        .from("tutor_bookings")
        .update({
          scheduled_end: newEndIso,
          duration_minutes: newDuration,
          updated_at: new Date().toISOString(),
        })
        .eq("id", booking.id);

      if (error) {
        toast.error("Failed to extend lesson time");
        return;
      }

      setBooking((prev: any) =>
        prev ? { ...prev, scheduled_end: newEndIso, duration_minutes: newDuration } : prev
      );
      channelRef.current?.send({
        type: "broadcast",
        event: "session_extended",
        payload: { addedMinutes, scheduledEnd: newEndIso, durationMinutes: newDuration },
      });
      toast.success(`Extended session by +${addedMinutes} minutes`);
    } finally {
      setIsExtendingSession(false);
    }
  };

  const handleUploadLessonImage = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !user || !roomId) return;
    if (!file.type.startsWith("image/")) {
      toast.error("Please select an image file (PNG, JPG, WebP, GIF).");
      return;
    }
    setIsUploadingImage(true);
    try {
      const cleanName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
      const filePath = `tutoring_${roomId}/${Date.now()}_${cleanName}`;
      const { error: uploadErr } = await supabase.storage
        .from("class-resources")
        .upload(filePath, file, { contentType: file.type, upsert: false });
      if (uploadErr) throw uploadErr;

      const { data: pubData } = supabase.storage.from("class-resources").getPublicUrl(filePath);
      const msgPayload: ChatMessage = {
        id: Math.random().toString(36).substring(2, 9),
        senderName: profile?.name || "Participant",
        senderId: user.id,
        text: `Shared an image: ${file.name}`,
        imageUrl: pubData.publicUrl,
        imageName: file.name,
        time: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
      };
      setMessages((prev) => [...prev, msgPayload]);
      await channelRef.current?.send({
        type: "broadcast",
        event: "chat_message",
        payload: msgPayload,
      });
      toast.success("Image shared in lesson chat!");
    } catch (err: any) {
      toast.error("Image upload failed: " + (err.message || "Unknown error"));
    } finally {
      setIsUploadingImage(false);
      if (chatImageInputRef.current) chatImageInputRef.current.value = "";
    }
  };

  const handleEnlargeWhiteboard = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dataUrl = canvas.toDataURL("image/png");
    setLightboxContent({
      type: "image",
      src: dataUrl,
      title: `${booking?.subject || "Lesson"} — Whiteboard View`,
      subtitle: "Zoom & pan to inspect diagrams and equations",
    });
  };

  const handleSendMessage = async () => {
    if (!newMessage.trim() || !user) return;

    const messagePayload: ChatMessage = {
      id: Math.random().toString(36).substring(2, 9),
      senderName: profile?.name || "Participant",
      senderId: user.id,
      text: newMessage.trim(),
      time: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
    };

    setMessages((prev) => [...prev, messagePayload]);
    setNewMessage("");

    // Broadcast message via Supabase Realtime
    await channelRef.current?.send({
      type: "broadcast",
      event: "chat_message",
      payload: messagePayload,
    });
  };

  // Helper to convert mouse/touch coordinates into canvas coordinate space
  const getCanvasPoint = (clientX: number, clientY: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    return {
      x: (clientX - rect.left) * (canvas.width / rect.width),
      y: (clientY - rect.top) * (canvas.height / rect.height),
    };
  };

  // Whiteboard drawing handlers
  const startDrawingAt = (clientX: number, clientY: number) => {
    const pt = getCanvasPoint(clientX, clientY);
    if (!pt) return;
    lastDrawPosRef.current = pt;
    setIsDrawing(true);
  };

  const drawTo = (clientX: number, clientY: number) => {
    if (!isDrawing) return;
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    const pt = getCanvasPoint(clientX, clientY);
    if (!canvas || !ctx || !pt) return;

    const from = lastDrawPosRef.current ?? pt;
    ctx.beginPath();
    ctx.moveTo(from.x, from.y);
    ctx.strokeStyle = tool === "eraser" ? "#0f1219" : penColor;
    ctx.lineWidth = tool === "eraser" ? 20 : brushSize;
    ctx.lineCap = "round";
    ctx.lineTo(pt.x, pt.y);
    ctx.stroke();

    lastDrawPosRef.current = pt;

    channelRef.current?.send({
      type: "broadcast",
      event: "whiteboard_draw",
      payload: {
        fromX: from.x,
        fromY: from.y,
        toX: pt.x,
        toY: pt.y,
        color: penColor,
        size: brushSize,
        tool,
      },
    });
  };

  const startDrawing = (e: React.MouseEvent<HTMLCanvasElement>) => {
    startDrawingAt(e.clientX, e.clientY);
  };

  const draw = (e: React.MouseEvent<HTMLCanvasElement>) => {
    drawTo(e.clientX, e.clientY);
  };

  const stopDrawing = () => {
    setIsDrawing(false);
    lastDrawPosRef.current = null;
  };

  const drawRemoteStroke = (payload: any) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const fromX = payload.fromX ?? payload.x;
    const fromY = payload.fromY ?? payload.y;
    const toX = payload.toX ?? payload.x;
    const toY = payload.toY ?? payload.y;

    ctx.beginPath();
    ctx.moveTo(fromX, fromY);
    ctx.strokeStyle = payload.tool === "eraser" ? "#0f1219" : payload.color;
    ctx.lineWidth = payload.tool === "eraser" ? 20 : payload.size;
    ctx.lineCap = "round";
    ctx.lineTo(toX, toY);
    ctx.stroke();
  };

  const clearCanvasLocal = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
  };

  const handleClearWhiteboard = async () => {
    clearCanvasLocal();
    await channelRef.current?.send({
      type: "broadcast",
      event: "whiteboard_clear",
      payload: {},
    });
  };

  const handleLeaveRoom = () => {
    cleanupMedia();
    if (booking && user && booking.student_id === user.id) {
      setReviewModalOpen(true);
    } else {
      navigate("/tutors");
    }
  };

  const handleSubmitReview = async () => {
    if (!booking) return;
    setIsSubmittingReview(true);
    try {
      await submitTutorReview({
        bookingId: booking.id,
        tutorId: booking.tutor_id,
        studentId: user.id,
        rating: ratingScore,
        reviewText: reviewComment.trim() || undefined,
      });
      toast.success("Thank you for your feedback!");
      setReviewModalOpen(false);
      navigate("/tutors");
    } catch {
      toast.error("Failed to submit review");
      navigate("/tutors");
    } finally {
      setIsSubmittingReview(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <div className="text-center space-y-3">
          <Loader2 className="w-10 h-10 animate-spin text-primary mx-auto" />
          <p className="text-sm text-muted-foreground">Connecting to STEM Genius Tutoring Room...</p>
        </div>
      </div>
    );
  }

  const isSessionEnded = countdown?.phase === "ended" || countdown?.phase === "cancelled";

  if (booking && joinAccess?.reason === "too_early") {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background p-4">
        <Card className="glass-card border-border/80 max-w-md w-full p-6 text-center space-y-5 shadow-2xl">
          <div className="w-14 h-14 rounded-full bg-amber-500/15 border border-amber-500/30 text-amber-400 flex items-center justify-center mx-auto">
            <Bell className="w-7 h-7 animate-bounce" />
          </div>
          <div className="space-y-1.5">
            <h2 className="text-lg font-bold text-foreground">
              Waiting Room — Opens 8 Mins Before Start
            </h2>
            <p className="text-xs text-muted-foreground">
              Your {booking.subject} session is scheduled for{" "}
              <strong className="text-foreground">
                {new Date(booking.scheduled_start).toLocaleString()}
              </strong>
              . Both student and tutor can enter 8 minutes before class starts.
            </p>
          </div>
          <div className="p-4 rounded-xl bg-secondary/60 border border-border/60 space-y-1">
            <span className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold block">
              Classroom Opens In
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
                    sessionKey: `tutor_gate_${booking.id}`,
                    title: `Reminder Active: ${booking.subject}`,
                    message: `Entry opens at ${new Date(joinAccess.unlocksAtMs).toLocaleTimeString([], {
                      hour: "2-digit",
                      minute: "2-digit",
                    })} (8 mins before start).`,
                    actionUrl: `/tutoring/room/${booking.room_id}`,
                  });
                }
                setReminderEnabled(true);
                toast.success("Reminder alert active! Keep this page open to join automatically at -8 mins.");
              }}
              className="flex-1 text-xs gap-1.5 border-amber-500/40 text-amber-400"
            >
              <Bell className="w-3.5 h-3.5" />
              {reminderEnabled ? "Reminder Active" : "Set Reminder Alert"}
            </Button>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => navigate(isTutor ? "/tutor-dashboard" : "/my-bookings")}
              className="flex-1 text-xs"
            >
              Back
            </Button>
          </div>
        </Card>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background flex flex-col overflow-hidden">
      {isSessionEnded ? (
        <div className="flex-1 flex items-center justify-center p-6">
          <Card className="glass-card border-border/80 max-w-md w-full p-6 text-center space-y-4">
            <div className="w-12 h-12 rounded-2xl bg-primary/15 text-primary flex items-center justify-center mx-auto">
              <Clock className="w-6 h-6" />
            </div>
            <div className="space-y-1.5">
              <h2 className="text-lg font-bold text-foreground">
                {countdown?.phase === "cancelled"
                  ? "Tutoring Session Cancelled"
                  : "Tutoring Session Ended"}
              </h2>
              <p className="text-xs text-muted-foreground">
                {booking?.subject || "1-on-1 Tutoring"} with{" "}
                {booking?.tutor_profiles?.profiles?.name || remoteName || "your tutor"} has{" "}
                {countdown?.phase === "cancelled" ? "been cancelled" : "concluded"}.
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
              {!isTutor && countdown?.phase !== "cancelled" && (
                <Button
                  size="sm"
                  onClick={() => setReviewModalOpen(true)}
                  className="bg-primary hover:bg-primary/90 text-primary-foreground text-xs"
                >
                  <Star className="w-3.5 h-3.5 mr-1.5" />
                  Rate Session
                </Button>
              )}
              <Button
                size="sm"
                variant="outline"
                onClick={() => navigate("/tutors")}
                className="text-xs"
              >
                Back to Tutoring Hub
              </Button>
            </div>
          </Card>
        </div>
      ) : (
        <>
          {/* Room Header */}
      <header className="h-16 border-b border-border/60 bg-background/90 backdrop-blur-md px-4 sm:px-6 flex items-center justify-between shrink-0">
        <div className="flex items-center gap-3">
          <Button
            variant="ghost"
            size="icon"
            onClick={handleLeaveRoom}
            className="h-8 w-8 text-muted-foreground hover:text-foreground"
          >
            <ArrowLeft className="w-4 h-4" />
          </Button>
          <div>
            <h1 className="text-sm font-bold text-foreground flex items-center gap-2">
              <span>{booking?.subject || "Live STEM Lesson"}</span>
              <Badge variant="outline" className="text-[10px] text-primary border-primary/30 uppercase">
                {booking?.session_format === "group" ? "Group Class" : "1-on-1"}
              </Badge>
            </h1>
            <p className="text-[11px] text-muted-foreground">
              Tutor: {booking?.tutor_profiles?.profiles?.name || "Verified Tutor"} • Room: {roomId?.slice(0, 15)}...
            </p>
          </div>
        </div>

        {/* Center Countdown Timer */}
        <div className="flex items-center gap-2">
          <div
            className={`flex items-center gap-2 px-3 py-1.5 rounded-full border text-xs font-mono font-bold ${
              countdown?.phase === "active" && countdown.seconds <= 300
                ? "bg-amber-500/15 border-amber-500/40 text-amber-400"
                : countdown?.phase === "upcoming"
                ? "bg-primary/10 border-primary/30 text-primary"
                : "bg-secondary/60 border-border/50 text-foreground"
            }`}
          >
            <Clock className="w-3.5 h-3.5 text-accent" />
            <span>
              {countdown
                ? countdown.phase === "upcoming"
                  ? `Starts in ${formatCountdownDuration(countdown.seconds)}`
                  : countdown.phase === "active"
                  ? `${formatCountdownDuration(countdown.seconds)} remaining`
                  : countdown.phase === "cancelled"
                  ? "Cancelled"
                  : "00:00 remaining"
                : "Session Active"}
            </span>
          </div>
          {isTutor && booking && !isSessionEnded && (
            <Button
              size="sm"
              variant="outline"
              disabled={isExtendingSession}
              onClick={() => void handleExtendTutoringSession(15)}
              className="h-7 px-2.5 text-[11px] gap-1"
              title="Extend session by 15 minutes"
            >
              <PlusCircle className="w-3 h-3" />
              +15m
            </Button>
          )}
        </div>

        {/* Connection Diagnostics */}
        <div className="hidden sm:flex items-center gap-1.5 text-[10px] text-muted-foreground bg-secondary/50 px-2 py-1 rounded-full border border-border/40">
          <span className={isMuted ? "text-red-400" : "text-green-400"}>🎤 {isMuted ? "Muted" : "Live"}</span>
          <span>·</span>
          <span className={isVideoOff ? "text-red-400" : "text-green-400"}>📹 {isVideoOff ? "Off" : "On"}</span>
          <span>·</span>
          <span className={remoteConnected ? "text-green-400" : "text-yellow-400"}>{remoteConnected ? "● Connected" : "○ Waiting"}</span>
        </div>

        {/* View Toggle & Leave Button */}
        <div className="flex items-center gap-2">
          <div className="hidden sm:flex items-center bg-secondary/50 rounded-lg p-0.5 border border-border/40 text-xs">
            <button
              onClick={() => setViewMode("split")}
              className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${
                viewMode === "split" ? "bg-primary text-primary-foreground font-semibold" : "text-muted-foreground"
              }`}
            >
              Split View
            </button>
            <button
              onClick={() => setViewMode("whiteboard")}
              className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${
                viewMode === "whiteboard" ? "bg-primary text-primary-foreground font-semibold" : "text-muted-foreground"
              }`}
            >
              Whiteboard Focus
            </button>
            <button
              onClick={() => setViewMode("video")}
              className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${
                viewMode === "video" ? "bg-primary text-primary-foreground font-semibold" : "text-muted-foreground"
              }`}
            >
              Video Focus
            </button>
          </div>

          <Button
            size="sm"
            variant="destructive"
            onClick={handleLeaveRoom}
            className="text-xs h-8 px-3 gap-1.5 font-semibold"
          >
            <PhoneOff className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Leave Room</span>
          </Button>
        </div>
      </header>

      {/* Main Classroom Grid */}
      <main className="flex-1 grid grid-cols-1 lg:grid-cols-12 overflow-hidden p-3 sm:p-4 gap-3 sm:gap-4">
        {/* Main Workspace (Whiteboard / Videos) - 8 or 9 cols */}
        <div className="lg:col-span-8 xl:col-span-9 flex flex-col gap-3 overflow-hidden">
          {/* Whiteboard Canvas */}
          {(viewMode === "split" || viewMode === "whiteboard") && (
            <Card className="flex-1 glass-card border-border/60 flex flex-col overflow-hidden relative">
              {/* Whiteboard Toolbar */}
              <div className="h-12 border-b border-border/40 bg-secondary/40 px-3 flex items-center justify-between shrink-0">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-bold text-foreground flex items-center gap-1.5 mr-2">
                    <PenTool className="w-3.5 h-3.5 text-primary" />
                    Whiteboard
                  </span>

                  {/* Colors */}
                  {["#a855f7", "#facc15", "#22c55e", "#ef4444", "#38bdf8", "#ffffff"].map((color) => (
                    <button
                      key={color}
                      onClick={() => {
                        setPenColor(color);
                        setTool("pen");
                      }}
                      className={`w-5 h-5 rounded-full border transition-transform ${
                        penColor === color && tool === "pen" ? "scale-125 ring-2 ring-primary" : "border-border/60"
                      }`}
                      style={{ backgroundColor: color }}
                    />
                  ))}

                  <div className="h-4 w-px bg-border/50 mx-1" />

                  {/* Tools */}
                  <Button
                    size="sm"
                    variant={tool === "pen" ? "secondary" : "ghost"}
                    onClick={() => setTool("pen")}
                    className="h-7 px-2 text-xs"
                  >
                    <PenTool className="w-3 h-3 mr-1" /> Pen
                  </Button>
                  <Button
                    size="sm"
                    variant={tool === "eraser" ? "secondary" : "ghost"}
                    onClick={() => setTool("eraser")}
                    className="h-7 px-2 text-xs"
                  >
                    <Eraser className="w-3 h-3 mr-1" /> Eraser
                  </Button>
                </div>

                <div className="flex items-center gap-1">
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={handleEnlargeWhiteboard}
                    className="h-7 text-xs text-muted-foreground hover:text-foreground"
                    title="Enlarge & zoom whiteboard"
                  >
                    <Maximize2 className="w-3 h-3 mr-1" /> Enlarge
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={handleClearWhiteboard}
                    className="h-7 text-xs text-muted-foreground hover:text-destructive"
                  >
                    <Trash2 className="w-3 h-3 mr-1" /> Clear
                  </Button>
                </div>
              </div>

              {/* Drawing Canvas */}
              <div className="flex-1 bg-[#0f1219] relative cursor-crosshair overflow-hidden">
                <canvas
                  ref={canvasRef}
                  width={1200}
                  height={800}
                  onMouseDown={startDrawing}
                  onMouseMove={draw}
                  onMouseUp={stopDrawing}
                  onMouseLeave={stopDrawing}
                  onTouchStart={(e) => {
                    e.preventDefault();
                    const touch = e.touches[0];
                    if (touch) startDrawingAt(touch.clientX, touch.clientY);
                  }}
                  onTouchMove={(e) => {
                    e.preventDefault();
                    const touch = e.touches[0];
                    if (touch) drawTo(touch.clientX, touch.clientY);
                  }}
                  onTouchEnd={stopDrawing}
                  style={{ touchAction: "none" }}
                  className="w-full h-full object-contain"
                />
              </div>
            </Card>
          )}

          {/* Video Streams & Media Bar */}
          <div className="h-44 sm:h-52 shrink-0 flex gap-3 overflow-x-auto">
            {/* Local Video */}
            <div className="w-56 sm:w-72 bg-secondary/60 rounded-xl border border-border/50 relative overflow-hidden shrink-0 flex items-center justify-center group">
              <video
                ref={localVideoRef}
                autoPlay
                playsInline
                muted
                className={`w-full h-full ${isScreenSharing ? "object-contain bg-black" : "object-cover"} ${isVideoOff && !isScreenSharing ? "hidden" : "block"}`}
              />
              {isVideoOff && !isScreenSharing && (
                <div className="text-center text-xs text-muted-foreground">
                  <VideoOff className="w-6 h-6 mx-auto mb-1 text-muted-foreground/60" />
                  Camera Off
                </div>
              )}
              {isScreenSharing && (
                <div className="absolute top-2 left-2 px-2 py-0.5 rounded bg-primary/90 text-[10px] font-medium text-primary-foreground flex items-center gap-1">
                  <MonitorUp className="w-3 h-3" />
                  Sharing Screen
                </div>
              )}
              {isScreenSharing && screenStreamRef.current && (
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={() =>
                    setLightboxContent({
                      type: "stream",
                      stream: screenStreamRef.current!,
                      title: `${profile?.name || "Your"} Shared Screen`,
                      subtitle: "Live Screen Share",
                    })
                  }
                  className="absolute top-2 right-2 h-7 px-2 text-[11px] bg-black/70 hover:bg-black/90 text-white border border-white/15"
                  title="Enlarge shared screen"
                >
                  <Maximize2 className="w-3 h-3 mr-1" />
                  Enlarge
                </Button>
              )}
              <div className="absolute bottom-2 left-2 px-2 py-0.5 rounded bg-black/60 backdrop-blur-sm text-[10px] text-white">
                You ({profile?.name || "Participant"})
              </div>
            </div>

            {/* Remote Peer — real WebRTC stream */}
            <div className="flex-1 min-w-[200px] bg-secondary/40 rounded-xl border border-border/50 relative flex items-center justify-center overflow-hidden group">
              {remoteConnected ? (
                <video
                  ref={remoteVideoRef}
                  autoPlay
                  playsInline
                  className={`w-full h-full ${remoteScreenSharing ? "object-contain bg-black" : "object-cover"}`}
                />
              ) : (
                <div className="text-center space-y-1">
                  <div className="w-12 h-12 rounded-full bg-primary/20 text-primary flex items-center justify-center mx-auto text-base font-bold">
                    {(remoteName || booking?.tutor_profiles?.profiles?.name || "T").charAt(0).toUpperCase()}
                  </div>
                  <p className="text-xs font-semibold text-foreground">
                    {remoteName || booking?.tutor_profiles?.profiles?.name || "Peer Tutor"}
                  </p>
                  <span className="text-[10px] text-muted-foreground">Waiting for connection…</span>
                </div>
              )}
              {remoteConnected && remoteScreenSharing && (
                <div className="absolute top-2 left-2 px-2 py-0.5 rounded bg-emerald-600/90 text-[10px] font-medium text-white flex items-center gap-1">
                  <MonitorUp className="w-3 h-3" />
                  {remoteName || "Peer"} is sharing screen
                </div>
              )}
              {remoteConnected && (
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={() =>
                    setLightboxContent({
                      type: "stream",
                      stream: remoteStreamRef.current,
                      title: remoteScreenSharing
                        ? `${remoteName || "Peer"} — Shared Screen`
                        : `${remoteName || "Peer"} — Live Video`,
                      subtitle: remoteScreenSharing ? "Live Screen Share" : "Live Classroom Video",
                    })
                  }
                  className="absolute top-2 right-2 h-7 px-2 text-[11px] bg-black/70 hover:bg-black/90 text-white border border-white/15"
                  title="Enlarge view"
                >
                  <Maximize2 className="w-3 h-3 mr-1" />
                  Enlarge
                </Button>
              )}
              <div className="absolute bottom-2 left-2 px-2 py-0.5 rounded bg-black/60 backdrop-blur-sm text-[10px] text-white">
                {remoteConnected ? (remoteName || "Remote") : "Not Connected"}
              </div>
            </div>
          </div>

          {/* AV Controls Floating Dock */}
          <div className="h-auto min-h-12 bg-secondary/80 backdrop-blur-md rounded-xl border border-border/60 px-3 sm:px-4 py-1.5 flex flex-wrap items-center justify-center gap-2 sm:gap-3 shrink-0">
            <Button
              size="sm"
              variant={isMuted ? "destructive" : "secondary"}
              onClick={toggleMic}
              className="h-8 text-xs gap-1.5"
            >
              {isMuted ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
              {isMuted ? "Unmute" : "Mute"}
            </Button>

            <Button
              size="sm"
              variant={isVideoOff ? "destructive" : "secondary"}
              onClick={toggleVideo}
              className="h-8 text-xs gap-1.5"
            >
              {isVideoOff ? <VideoOff className="w-3.5 h-3.5" /> : <Video className="w-3.5 h-3.5" />}
              {isVideoOff ? "Start Video" : "Stop Video"}
            </Button>

            <Button
              size="sm"
              variant={isScreenSharing ? "destructive" : "secondary"}
              onClick={toggleScreenShare}
              className="h-8 text-xs gap-1.5"
            >
              <ScreenShare className="w-3.5 h-3.5" />
              {isScreenSharing ? "Stop Sharing" : "Share Screen"}
            </Button>
          </div>
        </div>

        {/* Right Sidebar: Real-time Lesson Chat (4 or 3 cols) */}
        <div className="lg:col-span-4 xl:col-span-3 flex flex-col h-full overflow-hidden">
          <Card className="flex-1 glass-card border-border/60 flex flex-col overflow-hidden">
            <div className="p-3.5 border-b border-border/40 flex items-center justify-between">
              <span className="text-xs font-bold text-foreground flex items-center gap-1.5">
                <MessageSquare className="w-4 h-4 text-primary" />
                Lesson Chat
              </span>
              <span className="text-[10px] text-muted-foreground">In-Session</span>
            </div>

            {/* Chat Messages */}
            <div className="flex-1 p-3 overflow-y-auto space-y-3">
              {messages.length === 0 ? (
                <div className="h-full flex items-center justify-center text-center p-4">
                  <p className="text-xs text-muted-foreground">
                    Ask questions or paste equations in this chat.
                  </p>
                </div>
              ) : (
                messages.map((msg) => (
                  <div
                    key={msg.id}
                    className={`space-y-1 ${msg.senderId === user?.id ? "text-right" : "text-left"}`}
                  >
                    <span className="text-[10px] text-muted-foreground">
                      {msg.senderName} • {msg.time}
                    </span>
                    <div
                      className={`p-2.5 rounded-xl text-xs inline-block max-w-[85%] break-words ${
                        msg.senderId === user?.id
                          ? "bg-primary text-primary-foreground text-left"
                          : "bg-secondary text-foreground text-left border border-border/40"
                      }`}
                    >
                      {msg.imageUrl && (
                        <div className="relative mb-1.5 group">
                          <img
                            src={msg.imageUrl}
                            alt={msg.imageName || "Shared image"}
                            onClick={() =>
                              setLightboxContent({
                                type: "image",
                                src: msg.imageUrl!,
                                title: msg.imageName || "Shared Lesson Image",
                                subtitle: `Shared by ${msg.senderName}`,
                              })
                            }
                            className="max-h-44 rounded-lg object-contain bg-black/30 cursor-pointer"
                          />
                          <Button
                            type="button"
                            size="sm"
                            variant="secondary"
                            onClick={() =>
                              setLightboxContent({
                                type: "image",
                                src: msg.imageUrl!,
                                title: msg.imageName || "Shared Lesson Image",
                                subtitle: `Shared by ${msg.senderName}`,
                              })
                            }
                            className="mt-1 h-6 px-2 text-[10px] bg-black/60 hover:bg-black/80 text-white"
                          >
                            <Maximize2 className="w-3 h-3 mr-1" /> Enlarge
                          </Button>
                        </div>
                      )}
                      {msg.text && <span>{msg.text}</span>}
                    </div>
                  </div>
                ))
              )}
              <div ref={chatEndRef} />
            </div>

            {/* Chat Input */}
            <div className="p-2.5 border-t border-border/40 flex items-center gap-2">
              <input
                ref={chatImageInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={handleUploadLessonImage}
              />
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={isUploadingImage}
                onClick={() => chatImageInputRef.current?.click()}
                className="h-9 w-9 p-0 shrink-0 border-border/50"
                title="Share image in lesson chat"
              >
                {isUploadingImage ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <ImageIcon className="w-3.5 h-3.5" />
                )}
              </Button>
              <Input
                placeholder="Type message or formula..."
                value={newMessage}
                onChange={(e) => setNewMessage(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && handleSendMessage()}
                className="h-9 text-xs bg-secondary/50 border-border/50"
              />
              <Button
                size="sm"
                onClick={handleSendMessage}
                className="h-9 w-9 p-0 bg-primary hover:bg-primary/90 text-primary-foreground shrink-0"
              >
                <Send className="w-3.5 h-3.5" />
              </Button>
            </div>
          </Card>
        </div>
      </main>
        </>
      )}

      {/* POST-SESSION RATING MODAL */}
      <Dialog open={reviewModalOpen} onOpenChange={setReviewModalOpen}>
        <DialogContent className="glass-card border-border/80 max-w-md text-center">
          <DialogHeader>
            <DialogTitle className="text-lg font-bold text-foreground">
              Rate Your Tutoring Session
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              How was your lesson with {booking?.tutor_profiles?.profiles?.name}? Your review helps maintain top educational standards.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-3">
            {/* Star Rating Selector */}
            <div className="flex items-center justify-center gap-2">
              {[1, 2, 3, 4, 5].map((star) => (
                <button
                  key={star}
                  type="button"
                  onClick={() => setRatingScore(star)}
                  className="p-1 hover:scale-110 transition-transform"
                >
                  <Star
                    className={`w-7 h-7 ${
                      star <= ratingScore ? "text-accent fill-accent" : "text-muted-foreground/40"
                    }`}
                  />
                </button>
              ))}
            </div>

            <Textarea
              placeholder="What did you learn? How clear was the tutor's explanation?"
              value={reviewComment}
              onChange={(e) => setReviewComment(e.target.value)}
              className="bg-secondary/40 text-xs min-h-[80px]"
            />
          </div>

          <DialogFooter className="gap-2 sm:gap-0">
            <Button
              variant="outline"
              onClick={() => {
                setReviewModalOpen(false);
                navigate("/tutors");
              }}
              className="border-border/60 text-xs"
            >
              Skip
            </Button>
            <Button
              onClick={handleSubmitReview}
              disabled={isSubmittingReview}
              className="bg-primary hover:bg-primary/90 text-primary-foreground text-xs font-semibold"
            >
              {isSubmittingReview && <Loader2 className="w-3.5 h-3.5 animate-spin mr-1.5" />}
              Submit Review
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <SharedContentLightbox
        open={Boolean(lightboxContent)}
        content={lightboxContent}
        onClose={() => setLightboxContent(null)}
      />
    </div>
  );
}

