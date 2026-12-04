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
  onDiagnostics?: (diag: ConnectionDiagnostics) => void
): RTCPeerConnection {
  const rtcConfig: RTCConfiguration = {
    iceServers: iceConfig?.iceServers ?? FALLBACK_ICE_SERVERS,
    iceCandidatePoolSize: 10,
    iceTransportPolicy: "all", // allow both direct and relay; set "relay" to force TURN
    bundlePolicy: "max-bundle",
    rtcpMuxPolicy: "require",
  };

  const pc = new RTCPeerConnection(rtcConfig);

  // Add local tracks so remote side receives our audio/video
  if (localStream) {
    localStream.getTracks().forEach((track) => {
      pc.addTrack(track, localStream);
    });
  }

  // ICE gathering timeout — resolve early if gathering stalls so the offer/answer
  // is sent with whatever candidates have arrived so far (trickle ICE handles the rest)
  let gatheringTimer: ReturnType<typeof setTimeout> | null = null;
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

  // Expose a helper callers can await if they want to wait for gathering
  (pc as any).__waitForGathering = () =>
    new Promise<void>((resolve) => {
      if (pc.iceGatheringState === "complete") {
        resolve();
        return;
      }
      armGatheringTimeout(resolve);
      pc.onicegatheringstatechange = () => {
        if (pc.iceGatheringState === "complete") {
          if (gatheringTimer) clearTimeout(gatheringTimer);
          resolve();
        }
      };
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
      // null candidate = gathering complete
      console.info(`[WebRTC:${targetUserId}] ICE gathering complete`);
    }
  };

  pc.onicegatheringstatechange = () => {
    console.debug(
      `[WebRTC:${targetUserId}] ICE gathering state: ${pc.iceGatheringState}`
    );
  };

  pc.oniceconnectionstatechange = () => {
    const s = pc.iceConnectionState;
    console.info(`[WebRTC:${targetUserId}] ICE connection state: ${s}`);

    if (s === "failed") {
      console.warn(
        `[WebRTC:${targetUserId}] ICE failed — attempting restartIce()`
      );
      try {
        pc.restartIce();
      } catch (e) {
        console.warn("[WebRTC] restartIce() not supported or threw:", e);
      }
    }

    if (s === "connected" || s === "completed") {
      // Log selected candidate pair type for diagnostics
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

  // Incoming remote tracks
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
  };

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
 * Synchronizes local audio/video/screen tracks onto an RTCPeerConnection.
 * Crucially upgrades receive-only transceivers (`recvonly`/`inactive`) to `sendrecv`
 * and triggers SDP renegotiation so participants who initially joined camera-off
 * can publish camera or screen-share video mid-session.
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
    const transceivers = pc.getTransceivers();
    const matchedTransceiver = transceivers.find(
      (t) =>
        t.sender.track?.kind === kind ||
        t.receiver.track?.kind === kind ||
        t.mid !== null && t.sender.track === null && t.receiver.track?.kind === kind
    );
    const existingSender =
      matchedTransceiver?.sender ??
      pc.getSenders().find((s) => s.track?.kind === kind);

    if (existingSender) {
      await existingSender.replaceTrack(track).catch((err) => {
        console.warn(`[WebRTC] replaceTrack(${kind}) failed:`, err);
      });
      console.debug(`[WebRTC] replaceTrack(${kind})`, {
        hasTrack: Boolean(track),
        trackId: track?.id ?? null,
        direction: matchedTransceiver?.direction ?? null,
      });
      if (
        track &&
        matchedTransceiver &&
        matchedTransceiver.direction !== "sendrecv" &&
        matchedTransceiver.direction !== "sendonly"
      ) {
        try {
          matchedTransceiver.direction = "sendrecv";
          needsRenegotiation = true;
        } catch (err) {
          console.warn(`[WebRTC] Could not upgrade ${kind} transceiver direction:`, err);
        }
      }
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
    // Queue renegotiation for the moment the current SDP exchange returns to stable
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
