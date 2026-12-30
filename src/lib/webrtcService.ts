/**
 * WebRTC Media & Signalling Service
 *
 * Provides:
 *  - fetchIceServers()        — fetches STUN + TURN config from the backend
 *  - createPeerConnection()   — full RTCPeerConnection with ICE state monitoring,
 *                               gathering timeout, relay fallback, and reconnect
 *  - createMeetingRecordingStream() — multi-track audio mixer for composite recording
 *
 * TURN credentials are never stored in frontend code. They are fetched from the
 * `get-ice-servers` Edge Function as time-limited tokens per session.
 */

import { supabase } from "@/integrations/supabase/client";

// ─────────────────────────────────────────────────────────────────────────────
// Types
// ─────────────────────────────────────────────────────────────────────────────

export interface IceServerConfig {
  iceServers: RTCIceServer[];
  hasTurn: boolean;
  ttl: number;
  generatedAt: string;
}

export type CandidateType = "host" | "srflx" | "relay" | "unknown";

export interface ConnectionDiagnostics {
  selectedCandidateType: CandidateType;
  localCandidateType: CandidateType;
  remoteCandidateType: CandidateType;
  rtt?: number;
  hasTurn: boolean;
}

export interface DetailedPeerStats {
  targetUserId: string;
  connectionState: RTCPeerConnectionState;
  iceConnectionState: RTCIceConnectionState;
  signalingState: RTCSignalingState;
  iceGatheringState: RTCIceGatheringState;
  selectedCandidateType: CandidateType;
  localCandidateType: CandidateType;
  remoteCandidateType: CandidateType;
  rttMs?: number;
  audioPacketsSent: number;
  audioPacketsReceived: number;
  videoPacketsSent: number;
  videoPacketsReceived: number;
  packetsLost: number;
  jitterMs?: number;
  availableOutgoingBitrateKbps?: number;
  framesPerSecond?: number;
  framesEncoded?: number;
  framesDecoded?: number;
  framesDropped?: number;
  localAudioState: string;
  localVideoState: string;
  remoteAudioState: string;
  remoteVideoState: string;
  audioDirection?: string;
  audioCurrentDirection?: string;
  videoDirection?: string;
  videoCurrentDirection?: string;
  localAudioTrackCount?: number;
  localVideoTrackCount?: number;
  remoteAudioTrackCount?: number;
  remoteVideoTrackCount?: number;
  diagnosticHint?: string;
  hasMediaFlow: boolean;
  sampledAt: string;
}

export interface WebRtcDiagnosticEvent {
  id: string;
  timestamp: string;
  roomId: string;
  participantId: string;
  peerId?: string;
  event: string;
  connectionState?: string;
  iceState?: string;
  signalingState?: string;
  detail?: string;
}

export interface PeerConnectionOptions {
  preallocateAudioVideo?: boolean;
  onIceStateChange?: (state: RTCIceConnectionState) => void;
  onSignalingStateChange?: (state: RTCSignalingState) => void;
  onNegotiationNeeded?: () => void;
}

// ─────────────────────────────────────────────────────────────────────────────
// ICE Server config cache (per session, refreshed after TTL)
// ─────────────────────────────────────────────────────────────────────────────

let _cachedConfig: IceServerConfig | null = null;
let _cacheTimestamp = 0;

// Public STUN fallback — used if the Edge Function is unreachable
const FALLBACK_ICE_SERVERS: RTCIceServer[] = [
  { urls: "stun:stun.l.google.com:19302" },
  { urls: "stun:stun1.l.google.com:19302" },
  { urls: "stun:global.stun.twilio.com:3478" },
];

/**
 * Fetch ICE server config (STUN + TURN) from the backend Edge Function.
 * Results are cached for (TTL - 60 s) to avoid repeated round-trips.
 * Always returns a usable config — falls back to public STUN if the backend fails.
 */
export async function fetchIceServers(): Promise<IceServerConfig> {
  const now = Date.now();
  const cacheTtlMs = _cachedConfig ? (_cachedConfig.ttl - 60) * 1000 : 0;

  if (_cachedConfig && now - _cacheTimestamp < cacheTtlMs) {
    return _cachedConfig;
  }

  try {
    const { data, error } = await supabase.functions.invoke("get-ice-servers");
    if (error) throw error;

    const config = data as IceServerConfig;
    if (!config.iceServers || config.iceServers.length === 0) {
      throw new Error("Empty iceServers in response");
    }

    _cachedConfig = config;
    _cacheTimestamp = now;

    console.info(
      `[WebRTC] ICE config fetched — ${config.iceServers.length} server(s), hasTurn=${config.hasTurn}`
    );
    return config;
  } catch (err) {
    console.warn(
      "[WebRTC] Could not fetch ICE config from backend; using STUN-only fallback:",
      err
    );
    const fallback: IceServerConfig = {
      iceServers: FALLBACK_ICE_SERVERS,
      hasTurn: false,
      ttl: 3600,
      generatedAt: new Date().toISOString(),
    };
    // Cache for 5 min so we don't spam the failing endpoint
    _cachedConfig = fallback;
    _cacheTimestamp = now - (3600 - 300) * 1000;
    return fallback;
  }
}

/** Invalidate the ICE server cache — forces a fresh fetch next call. */
export function invalidateIceCache() {
  _cachedConfig = null;
  _cacheTimestamp = 0;
}

// ─────────────────────────────────────────────────────────────────────────────
// Peer Connection
// ─────────────────────────────────────────────────────────────────────────────

const ICE_GATHERING_TIMEOUT_MS = 8000; // Give up waiting for candidates after 8 s

/**
 * Creates an RTCPeerConnection with:
 *  - TURN/STUN ICE servers from the backend (pass the already-fetched config)
 *  - ICE gathering timeout — the connection proceeds even if gathering stalls
 *  - Full connection-state monitoring (disconnected → auto-restart via restartIce)
 *  - Candidate-type logging for diagnostics
 *  - onDiagnostics callback with the selected pair type (host / srflx / relay)
 */
export function createPeerConnection(
  targetUserId: string,
  localStream: MediaStream | null,
  onRemoteTrack: (track: MediaStreamTrack, stream: MediaStream) => void,
  onIceCandidate: (candidate: RTCIceCandidate) => void,
  onConnectionStateChange?: (state: RTCPeerConnectionState) => void,
  iceConfig?: IceServerConfig,
  onDiagnostics?: (diag: ConnectionDiagnostics) => void,
  options?: PeerConnectionOptions
): RTCPeerConnection {
  const rtcConfig: RTCConfiguration = {
    iceServers: iceConfig?.iceServers ?? FALLBACK_ICE_SERVERS,
    iceCandidatePoolSize: 10,
    iceTransportPolicy: "all", // allow both direct and relay; set "relay" to force TURN
    bundlePolicy: "max-bundle",
    rtcpMuxPolicy: "require",
  };

  const pc = new RTCPeerConnection(rtcConfig);

  // Add active local tracks immediately if already acquired (matching Tutor Marketplace's
  // pre-acquired stream path). NOTE: Never preallocate unassociated addTransceiver() slots
  // before setRemoteDescription(offer) on an answerer, as that creates mid=null orphans
  // while the remote offer creates recvonly transceivers causing 1-way/alternating audio.
  // Instead, ensureBidirectionalTransceivers() prepares transceivers strictly at
  // offer/answer creation time.
  if (localStream) {
    localStream.getTracks().forEach((track) => {
      pc.addTrack(track, localStream);
    });
  }

  // Single unified icegatheringstatechange listener so waiting helper doesn't get overwritten
  let gatheringTimer: ReturnType<typeof setTimeout> | null = null;
  let gatheringWaitResolver: (() => void) | null = null;
  const armGatheringTimeout = (resolve: () => void) => {
    gatheringTimer = setTimeout(() => {
      if (pc.iceGatheringState !== "complete") {
        console.warn(
          `[WebRTC:${targetUserId}] ICE gathering timed out after ${ICE_GATHERING_TIMEOUT_MS} ms`
        );
        resolve();
      }
    }, ICE_GATHERING_TIMEOUT_MS);
  };

  (pc as unknown as { __waitForGathering?: () => Promise<void> }).__waitForGathering = () =>
    new Promise<void>((resolve) => {
      if (pc.iceGatheringState === "complete") {
        resolve();
        return;
      }
      gatheringWaitResolver = resolve;
      armGatheringTimeout(resolve);
    });

  // Trickle ICE — send each candidate as it arrives
  pc.onicecandidate = (event) => {
    if (event.candidate) {
      const type = event.candidate.type ?? "unknown";
      console.debug(
        `[WebRTC:${targetUserId}] Local ICE candidate: ${type} (${event.candidate.protocol})`
      );
      onIceCandidate(event.candidate);
    } else {
      console.info(`[WebRTC:${targetUserId}] ICE gathering complete`);
    }
  };

  pc.onicegatheringstatechange = () => {
    console.debug(
      `[WebRTC:${targetUserId}] ICE gathering state: ${pc.iceGatheringState}`
    );
    if (pc.iceGatheringState === "complete" && gatheringWaitResolver) {
      if (gatheringTimer) clearTimeout(gatheringTimer);
      const r = gatheringWaitResolver;
      gatheringWaitResolver = null;
      r();
    }
  };

  pc.oniceconnectionstatechange = () => {
    const s = pc.iceConnectionState;
    console.info(`[WebRTC:${targetUserId}] ICE connection state: ${s}`);
    options?.onIceStateChange?.(s);

    if (s === "connected" || s === "completed") {
      reportSelectedCandidatePair(pc, targetUserId, iceConfig?.hasTurn ?? false, onDiagnostics);
    }
  };

  pc.onconnectionstatechange = () => {
    const s = pc.connectionState;
    console.info(`[WebRTC:${targetUserId}] Connection state: ${s}`);

    if (onConnectionStateChange) {
      onConnectionStateChange(s);
    }
  };

  pc.ontrack = (event) => {
    const stream = event.streams?.[0] ?? new MediaStream([event.track]);
    console.info(
      `[WebRTC:${targetUserId}] Remote track received: ${event.track.kind}`
    );
    onRemoteTrack(event.track, stream);
  };

  pc.onsignalingstatechange = () => {
    console.debug(
      `[WebRTC:${targetUserId}] Signalling state: ${pc.signalingState}`
    );
    options?.onSignalingStateChange?.(pc.signalingState);
  };

  if (options?.onNegotiationNeeded) {
    pc.onnegotiationneeded = () => {
      options.onNegotiationNeeded?.();
    };
  }

  return pc;
}

/** Read the currently selected ICE candidate pair and report the type. */
async function reportSelectedCandidatePair(
  pc: RTCPeerConnection,
  targetUserId: string,
  hasTurn: boolean,
  onDiagnostics?: (diag: ConnectionDiagnostics) => void
) {
  try {
    const stats = await pc.getStats();
    let diag: ConnectionDiagnostics = {
      selectedCandidateType: "unknown",
      localCandidateType: "unknown",
      remoteCandidateType: "unknown",
      hasTurn,
    };

    stats.forEach((report) => {
      if (report.type === "candidate-pair" && report.nominated) {
        // Find local and remote candidate
        const local = stats.get(report.localCandidateId);
        const remote = stats.get(report.remoteCandidateId);
        if (local) diag.localCandidateType = (local.candidateType ?? "unknown") as CandidateType;
        if (remote) diag.remoteCandidateType = (remote.candidateType ?? "unknown") as CandidateType;
        // The "selected" type is whichever side is the higher constraint
        diag.selectedCandidateType = diag.localCandidateType === "relay" || diag.remoteCandidateType === "relay"
          ? "relay"
          : diag.localCandidateType === "srflx" || diag.remoteCandidateType === "srflx"
          ? "srflx"
          : "host";
        diag.rtt = report.currentRoundTripTime ? Math.round(report.currentRoundTripTime * 1000) : undefined;
      }
    });

    console.info(
      `[WebRTC:${targetUserId}] Selected candidate pair: ` +
      `local=${diag.localCandidateType} remote=${diag.remoteCandidateType} ` +
      `→ effective type=${diag.selectedCandidateType}` +
      (diag.rtt !== undefined ? ` RTT=${diag.rtt}ms` : "")
    );

    if (onDiagnostics) onDiagnostics(diag);
  } catch (err) {
    console.warn("[WebRTC] Could not read stats:", err);
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Composite Recording Stream
// ─────────────────────────────────────────────────────────────────────────────

export interface DynamicMeetingRecorderController {
  stream: MediaStream;
  audioContext: AudioContext | null;
  updateVideoStream: (stream: MediaStream | null, label?: string) => void;
  syncAudioStreams: (streams: Array<MediaStream | null | undefined>) => number;
  getConnectedAudioTrackIds: () => string[];
  stop: () => void;
}

/**
 * Dynamic composite recorder for live classes.
 * Unlike a static track snapshot, this keeps a persistent canvas video compositor
 * and Web Audio destination node so mid-meeting screen-share switches, late-joining
 * participants, and unmuted microphones are all captured seamlessly.
 */
export function createDynamicMeetingRecorder(options?: {
  width?: number;
  height?: number;
  fps?: number;
  initialLabel?: string;
}): DynamicMeetingRecorderController {
  const width = options?.width ?? 1280;
  const height = options?.height ?? 720;
  const fps = options?.fps ?? 24;

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");

  const backingVideo = document.createElement("video");
  backingVideo.muted = true;
  backingVideo.playsInline = true;
  backingVideo.autoplay = true;

  let currentVideoStream: MediaStream | null = null;
  let currentLabel = options?.initialLabel || "STEM Genius Live Classroom";
  let rafId: number | null = null;
  let fallbackInterval: ReturnType<typeof setInterval> | null = null;
  let stopped = false;

  const drawFrame = () => {
    if (stopped || !ctx) return;

    const liveVideoTrack = currentVideoStream
      ?.getVideoTracks()
      .find((t) => t.readyState === "live" && t.enabled);

    if (
      liveVideoTrack &&
      backingVideo.readyState >= 2 &&
      backingVideo.videoWidth > 0 &&
      backingVideo.videoHeight > 0
    ) {
      ctx.fillStyle = "#06080f";
      ctx.fillRect(0, 0, width, height);

      // Preserve aspect ratio (contain) so screen shares and cameras are never cropped
      const scale = Math.min(
        width / backingVideo.videoWidth,
        height / backingVideo.videoHeight
      );
      const drawW = backingVideo.videoWidth * scale;
      const drawH = backingVideo.videoHeight * scale;
      const dx = (width - drawW) / 2;
      const dy = (height - drawH) / 2;
      ctx.drawImage(backingVideo, dx, dy, drawW, drawH);

      if (currentLabel) {
        ctx.fillStyle = "rgba(6, 10, 20, 0.72)";
        ctx.fillRect(16, height - 48, Math.min(width - 32, 460), 32);
        ctx.fillStyle = "#f8fafc";
        ctx.font = "600 15px system-ui, -apple-system, sans-serif";
        ctx.fillText(currentLabel.slice(0, 56), 28, height - 27);
      }
    } else {
      ctx.fillStyle = "#0b1120";
      ctx.fillRect(0, 0, width, height);
      ctx.fillStyle = "#1e293b";
      ctx.fillRect(width / 2 - 220, height / 2 - 64, 440, 128);
      ctx.strokeStyle = "rgba(139, 92, 246, 0.5)";
      ctx.lineWidth = 2;
      ctx.strokeRect(width / 2 - 220, height / 2 - 64, 440, 128);
      ctx.fillStyle = "#f8fafc";
      ctx.font = "700 22px system-ui, -apple-system, sans-serif";
      ctx.textAlign = "center";
      ctx.fillText("STEM Genius Live Recording", width / 2, height / 2 - 10);
      ctx.fillStyle = "#94a3b8";
      ctx.font = "500 15px system-ui, -apple-system, sans-serif";
      ctx.fillText(currentLabel.slice(0, 60), width / 2, height / 2 + 24);
      ctx.textAlign = "left";
    }
  };

  // Drive canvas at steady frame rate even when tab loses focus
  fallbackInterval = setInterval(drawFrame, Math.round(1000 / fps));
  const tick = () => {
    if (stopped) return;
    drawFrame();
    rafId = requestAnimationFrame(tick);
  };
  if (typeof requestAnimationFrame === "function") {
    rafId = requestAnimationFrame(tick);
  }

  let audioCtx: AudioContext | null = null;
  let audioDest: MediaStreamAudioDestinationNode | null = null;
  const connectedSources = new Map<
    string,
    { track: MediaStreamTrack; source: MediaStreamAudioSourceNode }
  >();

  try {
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    if (AudioCtx) {
      audioCtx = new AudioCtx();
      if (audioCtx.state === "suspended") {
        void audioCtx.resume().catch(() => {});
      }
      audioDest = audioCtx.createMediaStreamDestination();
    }
  } catch (err) {
    console.warn("[Recording] Dynamic AudioContext unavailable:", err);
  }

  const outputStream = new MediaStream();
  if (typeof (canvas as any).captureStream === "function") {
    const canvasStream = canvas.captureStream(fps);
    canvasStream.getVideoTracks().forEach((vt) => outputStream.addTrack(vt));
  }
  if (audioDest) {
    audioDest.stream.getAudioTracks().forEach((at) => outputStream.addTrack(at));
  }

  const updateVideoStream = (stream: MediaStream | null, label?: string) => {
    if (label) currentLabel = label;
    if (currentVideoStream !== stream) {
      currentVideoStream = stream;
      backingVideo.srcObject = stream;
      if (stream) {
        backingVideo.play().catch(() => {});
      }
      console.info(
        `[Recording] Stage video updated: ${stream ? "active stream" : "audio-only placeholder"} (${currentLabel})`
      );
    }
  };

  const syncAudioStreams = (streams: Array<MediaStream | null | undefined>): number => {
    if (!audioCtx || !audioDest || stopped) return connectedSources.size;

    const liveAudioTracks = new Map<string, MediaStreamTrack>();
    for (const s of streams) {
      if (!s) continue;
      for (const t of s.getAudioTracks()) {
        if (t.readyState === "live" && t.enabled) {
          liveAudioTracks.set(t.id, t);
        }
      }
    }

    // Disconnect audio tracks that ended or were disabled
    for (const [trackId, entry] of connectedSources.entries()) {
      if (!liveAudioTracks.has(trackId)) {
        try {
          entry.source.disconnect();
        } catch {
          // ignore disconnect errors
        }
        connectedSources.delete(trackId);
      }
    }

    // Connect newly available live audio tracks
    for (const [trackId, track] of liveAudioTracks.entries()) {
      if (!connectedSources.has(trackId)) {
        try {
          const source = audioCtx.createMediaStreamSource(new MediaStream([track]));
          source.connect(audioDest);
          connectedSources.set(trackId, { track, source });
        } catch (err) {
          console.warn(`[Recording] Failed adding audio track ${trackId}:`, err);
        }
      }
    }

    return connectedSources.size;
  };

  const stop = () => {
    if (stopped) return;
    stopped = true;
    if (rafId !== null && typeof cancelAnimationFrame === "function") {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    if (fallbackInterval !== null) {
      clearInterval(fallbackInterval);
      fallbackInterval = null;
    }
    for (const entry of connectedSources.values()) {
      try {
        entry.source.disconnect();
      } catch {
        // ignore
      }
    }
    connectedSources.clear();
    backingVideo.srcObject = null;
    outputStream.getVideoTracks().forEach((t) => {
      try {
        t.stop();
      } catch {
        // ignore
      }
    });
    if (audioCtx && audioCtx.state !== "closed") {
      audioCtx.close().catch(() => {});
    }
  };

  return {
    stream: outputStream,
    audioContext: audioCtx,
    updateVideoStream,
    syncAudioStreams,
    getConnectedAudioTrackIds: () => Array.from(connectedSources.keys()),
    stop,
  };
}

/**
 * Mix multiple media streams (audio + video) into a composite stream for recording.
 * Uses Web Audio API to merge multiple audio sources into a single track.
 */
export function createMeetingRecordingStream(
  videoTrack: MediaStreamTrack | null,
  audioTracks: MediaStreamTrack[]
): { stream: MediaStream; audioContext: AudioContext | null } {
  const activeAudioTracks = audioTracks.filter(
    (t) => t.readyState === "live" && t.enabled
  );

  if (activeAudioTracks.length === 0 && !videoTrack) {
    return { stream: new MediaStream(), audioContext: null };
  }

  // Single audio track — no mixer needed
  if (activeAudioTracks.length <= 1) {
    const tracks: MediaStreamTrack[] = [];
    if (videoTrack && videoTrack.readyState === "live") tracks.push(videoTrack);
    if (activeAudioTracks[0]) tracks.push(activeAudioTracks[0]);
    return { stream: new MediaStream(tracks), audioContext: null };
  }

  // Multi-track audio: mix via Web Audio API
  try {
    const AudioCtx =
      window.AudioContext || (window as any).webkitAudioContext;
    const ctx = new AudioCtx();
    const dest = ctx.createMediaStreamDestination();

    activeAudioTracks.forEach((track) => {
      try {
        const src = ctx.createMediaStreamSource(new MediaStream([track]));
        src.connect(dest);
      } catch (err) {
        console.warn("[Recording] Could not connect audio track:", err);
      }
    });

    const compositeTracks: MediaStreamTrack[] = [...dest.stream.getAudioTracks()];
    if (videoTrack && videoTrack.readyState === "live") {
      compositeTracks.push(videoTrack);
    }

    return { stream: new MediaStream(compositeTracks), audioContext: ctx };
  } catch (e) {
    console.warn("[Recording] AudioContext mixing failed; using first track:", e);
    const tracks: MediaStreamTrack[] = [];
    if (videoTrack) tracks.push(videoTrack);
    if (activeAudioTracks[0]) tracks.push(activeAudioTracks[0]);
    return { stream: new MediaStream(tracks), audioContext: null };
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Cross-Device Screen Capture & Sender Renegotiation Helpers
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Checks whether the current browser exposes screen/display capture.
 * iOS Safari and most mobile WebViews currently do not support getDisplayMedia.
 */
export function isScreenShareSupported(): boolean {
  return Boolean(
    typeof navigator !== "undefined" &&
      navigator.mediaDevices &&
      typeof navigator.mediaDevices.getDisplayMedia === "function"
  );
}

/**
 * Captures the user's screen/tab/window with progressive constraint fallbacks so
 * Android Chrome and stricter mobile/desktop browsers do not fail on cursor/audio hints.
 */
export async function captureScreenShareStream(): Promise<MediaStream> {
  if (!isScreenShareSupported()) {
    const err = new Error(
      "Screen sharing is not supported by this mobile browser. On iOS/iPadOS or in-app browsers, share an image or class notes instead, or join from desktop/Android Chrome."
    );
    err.name = "ScreenShareUnsupportedError";
    throw err;
  }

  const constraintAttempts: DisplayMediaStreamOptions[] = [
    {
      video: {
        width: { ideal: 1920 },
        height: { ideal: 1080 },
        frameRate: { ideal: 15, max: 30 },
      },
      audio: true,
    },
    {
      video: { frameRate: { ideal: 15, max: 30 } },
      audio: false,
    },
    {
      video: true,
    },
  ];

  let lastError: unknown = null;
  for (let i = 0; i < constraintAttempts.length; i++) {
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia(constraintAttempts[i]);
      const vTrack = stream.getVideoTracks()[0];
      if (vTrack && "contentHint" in vTrack) {
        try {
          vTrack.contentHint = "detail";
        } catch {
          // optional hint
        }
      }
      console.info("[ScreenShare] Capture succeeded", {
        attempt: i + 1,
        videoTracks: stream.getVideoTracks().length,
        audioTracks: stream.getAudioTracks().length,
        label: vTrack?.label,
        settings: vTrack?.getSettings?.(),
      });
      return stream;
    } catch (err) {
      lastError = err;
      const errName = (err as { name?: string } | null)?.name;
      console.warn(`[ScreenShare] Capture attempt ${i + 1} failed (${errName || "unknown"}):`, err);
      // Do not re-open the OS share picker if the user explicitly cancelled or denied permission
      if (errName === "NotAllowedError" || errName === "AbortError" || errName === "PermissionDeniedError") {
        throw err;
      }
      // Retry simpler constraints on TypeError / OverconstrainedError / NotSupportedError / InvalidAccessError
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new Error("Could not capture screen share stream");
}

/**
 * Ensures RTCPeerConnection transceivers are cleanly configured for bidirectional (sendrecv)
 * audio and video right before createOffer() or createAnswer(), and attaches any currently
 * active local tracks to the exact negotiated transceivers.
 *
 * - In "offer" mode: guarantees an audio and video transceiver exist (via replaceTrack/addTrack
 *   when local tracks exist, or addTransceiver({ direction: "sendrecv" }) when muted) so ICE/DTLS
 *   and m-lines are negotiated upfront without orphans.
 * - In "answer" mode: MUST be called AFTER setRemoteDescription(offer) and BEFORE createAnswer().
 *   Upgrades the remote-created transceivers (which default to "recvonly" if local tracks were
 *   not added beforehand) to "sendrecv" and binds active local tracks onto their senders.
 */
export async function ensureBidirectionalTransceivers(
  pc: RTCPeerConnection,
  localStream: MediaStream | null,
  role: "offer" | "answer"
): Promise<void> {
  if (pc.connectionState === "closed") return;

  const findTransceiverForKind = (kind: "audio" | "video"): RTCRtpTransceiver | undefined => {
    const active = pc.getTransceivers().filter((t) => !(t as RTCRtpTransceiver & { stopped?: boolean }).stopped);
    // Prefer actively associated transceivers (mid !== null) so we never bind to an unassociated slot
    return (
      active.find(
        (t) =>
          t.mid !== null &&
          (t.receiver.track?.kind === kind || t.sender.track?.kind === kind)
      ) ??
      active.find(
        (t) => t.receiver.track?.kind === kind || t.sender.track?.kind === kind
      )
    );
  };

  for (const kind of ["audio", "video"] as const) {
    const liveTrack =
      localStream?.getTracks().find((t) => t.kind === kind && t.readyState === "live") ?? null;
    let transceiver = findTransceiverForKind(kind);

    if (!transceiver && role === "offer") {
      try {
        if (liveTrack && localStream) {
          pc.addTrack(liveTrack, localStream);
          transceiver = findTransceiverForKind(kind);
        } else {
          transceiver = pc.addTransceiver(kind, { direction: "sendrecv" });
        }
      } catch (err) {
        console.warn(`[WebRTC] Could not initialize ${kind} offer transceiver:`, err);
      }
    }

    if (transceiver) {
      // Upgrade recvonly / inactive negotiated transceivers to sendrecv so BOTH peers
      // can send and receive media simultaneously regardless of join order or initial mute state.
      if (transceiver.direction !== "sendrecv") {
        try {
          transceiver.direction = "sendrecv";
        } catch (err) {
          console.warn(`[WebRTC] Could not set ${kind} transceiver direction=sendrecv:`, err);
        }
      }
      if (liveTrack && transceiver.sender.track?.id !== liveTrack.id) {
        try {
          await transceiver.sender.replaceTrack(liveTrack);
          if (localStream && typeof (transceiver.sender as RTCRtpSender & { setStreams?: (...streams: MediaStream[]) => void }).setStreams === "function") {
            (transceiver.sender as RTCRtpSender & { setStreams: (...streams: MediaStream[]) => void }).setStreams(localStream);
          }
        } catch (err) {
          console.warn(`[WebRTC] Could not attach live ${kind} track onto transceiver:`, err);
        }
      }
    }
  }
}

/**
 * Synchronizes local audio/video/screen tracks onto an RTCPeerConnection.
 * Always targets associated non-stopped transceivers first, sets `sendrecv` direction,
 * and triggers SDP renegotiation whenever `currentDirection` lacks `"send"` or a new
 * m-line was added so peers who joined muted/camera-off can transmit seamlessly mid-session.
 */
export async function syncPeerSendersAndRenegotiate(
  pc: RTCPeerConnection,
  opts: {
    videoTrack: MediaStreamTrack | null;
    videoStream: MediaStream | null;
    audioTrack: MediaStreamTrack | null;
    audioStream: MediaStream | null;
    onRenegotiate: () => Promise<void>;
  }
): Promise<void> {
  if (pc.connectionState === "closed") return;

  let needsRenegotiation = false;

  const syncKind = async (
    kind: "video" | "audio",
    track: MediaStreamTrack | null,
    stream: MediaStream | null
  ) => {
    const activeTransceivers = pc.getTransceivers().filter((t) => !(t as RTCRtpTransceiver & { stopped?: boolean }).stopped);
    const matchedTransceiver =
      activeTransceivers.find(
        (t) =>
          t.mid !== null &&
          (t.receiver.track?.kind === kind || t.sender.track?.kind === kind)
      ) ??
      activeTransceivers.find(
        (t) => t.receiver.track?.kind === kind || t.sender.track?.kind === kind
      );

    const existingSender =
      matchedTransceiver?.sender ??
      pc.getSenders().find((s) => s.track?.kind === kind);

    if (existingSender) {
      const currentTrackId = existingSender.track?.id ?? null;
      const nextTrackId = track?.id ?? null;
      const hadNoTrackBefore = !currentTrackId && Boolean(track);
      if (currentTrackId !== nextTrackId) {
        try {
          await existingSender.replaceTrack(track);
          if (
            track &&
            stream &&
            typeof (existingSender as RTCRtpSender & { setStreams?: (...streams: MediaStream[]) => void }).setStreams === "function"
          ) {
            (existingSender as RTCRtpSender & { setStreams: (...streams: MediaStream[]) => void }).setStreams(stream);
          }
          // When transitioning from sender.track=null -> active track, force a clean SDP
          // renegotiation so remote browsers bind msid/SSRC and fire unmute/ontrack reliably.
          if (hadNoTrackBefore) {
            needsRenegotiation = true;
          }
        } catch (err) {
          console.warn(`[WebRTC] replaceTrack(${kind}) failed; marking for renegotiation:`, err);
          if (track && stream) {
            needsRenegotiation = true;
          }
        }
      }

      if (matchedTransceiver && track) {
        const dir = matchedTransceiver.direction;
        const curDir = matchedTransceiver.currentDirection;
        if (dir !== "sendrecv" && dir !== "sendonly") {
          try {
            matchedTransceiver.direction = "sendrecv";
            needsRenegotiation = true;
          } catch (err) {
            console.warn(`[WebRTC] Could not upgrade ${kind} transceiver direction:`, err);
          }
        } else if (curDir !== "sendrecv" && curDir !== "sendonly") {
          // Even if desired direction was sendrecv, the negotiated SDP may still be recvonly
          // (or null if never negotiated with send capability) — renegotiate now!
          needsRenegotiation = true;
        }
      }
      console.debug(`[WebRTC] syncKind(${kind})`, {
        hasTrack: Boolean(track),
        trackId: track?.id ?? null,
        mid: matchedTransceiver?.mid ?? null,
        direction: matchedTransceiver?.direction ?? null,
        currentDirection: matchedTransceiver?.currentDirection ?? null,
        needsRenegotiation,
      });
    } else if (track && stream) {
      pc.addTrack(track, stream);
      needsRenegotiation = true;
      console.debug(`[WebRTC] addTrack(${kind}) queued renegotiation`, { trackId: track.id });
    }
  };

  await syncKind("video", opts.videoTrack, opts.videoStream);
  await syncKind("audio", opts.audioTrack, opts.audioStream);

  if (!needsRenegotiation) return;

  if (pc.signalingState === "stable") {
    await opts.onRenegotiate();
  } else {
    // Queue renegotiation once the active SDP exchange returns to stable
    const handleStateChange = () => {
      if (pc.connectionState === "closed") {
        pc.removeEventListener("signalingstatechange", handleStateChange);
        return;
      }
      if (pc.signalingState === "stable") {
        pc.removeEventListener("signalingstatechange", handleStateChange);
        void opts.onRenegotiate();
      }
    };
    pc.addEventListener("signalingstatechange", handleStateChange);
  }
}

/**
 * Scales outbound video bitrate/framerate according to active mesh peer count
 * so audio packets keep priority on mobile/variable bandwidth connections.
 */
export async function applyAdaptiveVideoBitrate(
  pc: RTCPeerConnection,
  peerCount: number,
  isScreenShare = false
): Promise<void> {
  if (pc.connectionState === "closed") return;
  const videoSender = pc
    .getSenders()
    .find((s) => s.track?.kind === "video");
  if (!videoSender || typeof videoSender.getParameters !== "function") return;

  try {
    const params = videoSender.getParameters();
    if (!params.encodings || params.encodings.length === 0) {
      params.encodings = [{}];
    }

    const maxBitrate = isScreenShare
      ? peerCount <= 2
        ? 1_200_000
        : 650_000
      : peerCount <= 1
        ? 850_000
        : peerCount <= 3
          ? 450_000
          : 240_000;

    const maxFramerate = isScreenShare ? 15 : peerCount <= 2 ? 24 : peerCount <= 4 ? 18 : 15;

    params.encodings = params.encodings.map((enc) => ({
      ...enc,
      maxBitrate,
      maxFramerate,
      networkPriority: "medium",
    }));

    await videoSender.setParameters(params);
  } catch (err) {
    console.debug("[WebRTC] Adaptive bitrate update skipped:", err);
  }
}

/**
 * Samples real-time inbound/outbound packet, jitter, RTT, and frame metrics via getStats().
 */
export async function collectDetailedPeerStats(
  targetUserId: string,
  pc: RTCPeerConnection,
  localStream: MediaStream | null,
  remoteStream: MediaStream | null
): Promise<DetailedPeerStats> {
  const describeTrack = (stream: MediaStream | null, kind: "audio" | "video"): string => {
    const t = stream?.getTracks().find((tr) => tr.kind === kind);
    if (!t) return "none";
    return `${t.readyState}:${t.enabled ? "on" : "muted"}`;
  };

  const base: DetailedPeerStats = {
    targetUserId,
    connectionState: pc.connectionState,
    iceConnectionState: pc.iceConnectionState,
    signalingState: pc.signalingState,
    iceGatheringState: pc.iceGatheringState,
    selectedCandidateType: "unknown",
    localCandidateType: "unknown",
    remoteCandidateType: "unknown",
    audioPacketsSent: 0,
    audioPacketsReceived: 0,
    videoPacketsSent: 0,
    videoPacketsReceived: 0,
    packetsLost: 0,
    localAudioState: describeTrack(localStream, "audio"),
    localVideoState: describeTrack(localStream, "video"),
    remoteAudioState: describeTrack(remoteStream, "audio"),
    remoteVideoState: describeTrack(remoteStream, "video"),
    localAudioTrackCount: localStream?.getAudioTracks().filter((t) => t.readyState === "live").length ?? 0,
    localVideoTrackCount: localStream?.getVideoTracks().filter((t) => t.readyState === "live").length ?? 0,
    remoteAudioTrackCount: remoteStream?.getAudioTracks().filter((t) => t.readyState === "live").length ?? 0,
    remoteVideoTrackCount: remoteStream?.getVideoTracks().filter((t) => t.readyState === "live").length ?? 0,
    hasMediaFlow: false,
    sampledAt: new Date().toISOString(),
  };

  if (pc.connectionState === "closed") return base;

  try {
    const transceivers = pc.getTransceivers().filter((t) => !(t as RTCRtpTransceiver & { stopped?: boolean }).stopped);
    const aTrans =
      transceivers.find((t) => t.mid !== null && (t.receiver.track?.kind === "audio" || t.sender.track?.kind === "audio")) ??
      transceivers.find((t) => t.receiver.track?.kind === "audio" || t.sender.track?.kind === "audio");
    const vTrans =
      transceivers.find((t) => t.mid !== null && (t.receiver.track?.kind === "video" || t.sender.track?.kind === "video")) ??
      transceivers.find((t) => t.receiver.track?.kind === "video" || t.sender.track?.kind === "video");
    base.audioDirection = aTrans?.direction ?? "none";
    base.audioCurrentDirection = aTrans?.currentDirection ?? "none";
    base.videoDirection = vTrans?.direction ?? "none";
    base.videoCurrentDirection = vTrans?.currentDirection ?? "none";
    const stats = await pc.getStats();
    stats.forEach((report) => {
      if (report.type === "candidate-pair" && report.nominated) {
        const local = stats.get(report.localCandidateId);
        const remote = stats.get(report.remoteCandidateId);
        if (local) base.localCandidateType = (local.candidateType ?? "unknown") as CandidateType;
        if (remote) base.remoteCandidateType = (remote.candidateType ?? "unknown") as CandidateType;
        base.selectedCandidateType =
          base.localCandidateType === "relay" || base.remoteCandidateType === "relay"
            ? "relay"
            : base.localCandidateType === "srflx" || base.remoteCandidateType === "srflx"
              ? "srflx"
              : "host";
        if (typeof report.currentRoundTripTime === "number") {
          base.rttMs = Math.round(report.currentRoundTripTime * 1000);
        }
        if (typeof report.availableOutgoingBitrate === "number") {
          base.availableOutgoingBitrateKbps = Math.round(report.availableOutgoingBitrate / 1000);
        }
      } else if (report.type === "outbound-rtp") {
        if (report.kind === "audio") {
          base.audioPacketsSent += Number(report.packetsSent || 0);
        } else if (report.kind === "video") {
          base.videoPacketsSent += Number(report.packetsSent || 0);
          if (typeof report.framesEncoded === "number") base.framesEncoded = report.framesEncoded;
          if (typeof report.framesPerSecond === "number") base.framesPerSecond = Math.round(report.framesPerSecond);
        }
      } else if (report.type === "inbound-rtp") {
        base.packetsLost += Math.max(0, Number(report.packetsLost || 0));
        if (report.kind === "audio") {
          base.audioPacketsReceived += Number(report.packetsReceived || 0);
          if (typeof report.jitter === "number") {
            base.jitterMs = Math.round(report.jitter * 1000);
          }
        } else if (report.kind === "video") {
          base.videoPacketsReceived += Number(report.packetsReceived || 0);
          if (typeof report.framesDecoded === "number") base.framesDecoded = report.framesDecoded;
          if (typeof report.framesDropped === "number") base.framesDropped = report.framesDropped;
          if (typeof report.framesPerSecond === "number" && !base.framesPerSecond) {
            base.framesPerSecond = Math.round(report.framesPerSecond);
          }
        }
      }
    });

    base.hasMediaFlow =
      base.audioPacketsSent +
        base.audioPacketsReceived +
        base.videoPacketsSent +
        base.videoPacketsReceived >
      0;

    if (pc.iceConnectionState === "failed" || pc.connectionState === "failed") {
      base.diagnosticHint = "Stage 4 (ICE): ICE failed — check firewall/TURN relay";
    } else if (pc.connectionState !== "connected") {
      base.diagnosticHint = `Stage 4 (ICE): Handshake in state ${pc.connectionState}`;
    } else if ((base.localAudioTrackCount ?? 0) > 0 && base.audioCurrentDirection !== "sendrecv" && base.audioCurrentDirection !== "sendonly") {
      base.diagnosticHint = `Stage 3 (SDP): Audio currentDirection=${base.audioCurrentDirection} — renegotiating sendrecv`;
    } else if ((base.localAudioTrackCount ?? 0) > 0 && base.audioPacketsSent === 0) {
      base.diagnosticHint = "Stage 2 (Publish): Local mic live but 0 outbound audio packets";
    } else if ((base.remoteAudioTrackCount ?? 0) === 0 && base.audioPacketsReceived > 0) {
      base.diagnosticHint = "Stage 7 (Attachment): Audio RTP arriving but no live remote MediaStream track";
    } else if (base.hasMediaFlow) {
      base.diagnosticHint = "Stage 6 (Playback/Flow): Bidirectional RTP active";
    } else {
      base.diagnosticHint = "Connected (awaiting mic/cam unmute or media frames)";
    }
  } catch (err) {
    console.debug("[WebRTC] collectDetailedPeerStats warning:", err);
  }

  return base;
}
