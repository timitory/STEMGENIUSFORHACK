import { useEffect, useRef, useState, useCallback } from "react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Video,
  VideoOff,
  Mic,
  MicOff,
  Radio,
  ShieldCheck,
  AlertTriangle,
  ArrowLeft,
  Loader2,
  Volume2,
  RefreshCw,
} from "lucide-react";

export interface PreJoinMediaResult {
  stream: MediaStream | null;
  micActive: boolean;
  videoActive: boolean;
  audioDeviceId: string;
  videoDeviceId: string;
  audioDevices: MediaDeviceInfo[];
  videoDevices: MediaDeviceInfo[];
}

interface VirtualClassPreJoinProps {
  title: string;
  subject: string;
  hostName: string;
  isHost: boolean;
  status: string;
  onJoin: (result: PreJoinMediaResult) => void;
  onBack: () => void;
}

type PermState = "checking" | "granted" | "prompt" | "denied" | "unavailable";

export function VirtualClassPreJoin({
  title,
  subject,
  hostName,
  isHost,
  status,
  onJoin,
  onBack,
}: VirtualClassPreJoinProps) {
  const previewVideoRef = useRef<HTMLVideoElement>(null);
  const previewStreamRef = useRef<MediaStream | null>(null);
  const handedOffRef = useRef(false);

  // Default microphone ON for both host & participants (matching 1:1 Tutoring Room reliability;
  // falls back gracefully if denied/unavailable and always respects explicit user mute toggle).
  const [wantMic, setWantMic] = useState(true);
  const [wantVideo, setWantVideo] = useState(isHost);
  const [micPermission, setMicPermission] = useState<PermState>("checking");
  const [camPermission, setCamPermission] = useState<PermState>("checking");
  const [audioDevices, setAudioDevices] = useState<MediaDeviceInfo[]>([]);
  const [videoDevices, setVideoDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedAudioId, setSelectedAudioId] = useState<string>("");
  const [selectedVideoId, setSelectedVideoId] = useState<string>("");
  const [audioLevel, setAudioLevel] = useState(0);
  const [mediaError, setMediaError] = useState<string | null>(null);
  const [isPreparing, setIsPreparing] = useState(false);
  const [isJoining, setIsJoining] = useState(false);

  const stopPreviewStream = useCallback(() => {
    if (previewStreamRef.current) {
      previewStreamRef.current.getTracks().forEach((t) => t.stop());
      previewStreamRef.current = null;
    }
    if (previewVideoRef.current) {
      previewVideoRef.current.srcObject = null;
    }
  }, []);

  const refreshDeviceList = useCallback(async () => {
    if (!navigator.mediaDevices?.enumerateDevices) return;
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      const mics = devices.filter((d) => d.kind === "audioinput");
      const cams = devices.filter((d) => d.kind === "videoinput");
      setAudioDevices(mics);
      setVideoDevices(cams);
      if (mics.length > 0) {
        setSelectedAudioId((prev) => (prev && mics.some((m) => m.deviceId === prev) ? prev : mics[0].deviceId));
      } else {
        setMicPermission((prev) => (prev === "checking" ? "unavailable" : prev));
      }
      if (cams.length > 0) {
        setSelectedVideoId((prev) => (prev && cams.some((c) => c.deviceId === prev) ? prev : cams[0].deviceId));
      } else {
        setCamPermission((prev) => (prev === "checking" ? "unavailable" : prev));
      }
    } catch {
      // ignore enumeration failures before prompt
    }
  }, []);

  // Probe permissions & devices on mount
  useEffect(() => {
    let cancelled = false;
    const probePermissions = async () => {
      try {
        if ("permissions" in navigator && typeof navigator.permissions.query === "function") {
          const [micPerm, camPerm] = await Promise.all([
            navigator.permissions.query({ name: "microphone" as PermissionName }).catch(() => null),
            navigator.permissions.query({ name: "camera" as PermissionName }).catch(() => null),
          ]);
          if (!cancelled) {
            if (micPerm) {
              setMicPermission(micPerm.state as PermState);
              micPerm.onchange = () => !cancelled && setMicPermission(micPerm.state as PermState);
            } else {
              setMicPermission("prompt");
            }
            if (camPerm) {
              setCamPermission(camPerm.state as PermState);
              camPerm.onchange = () => !cancelled && setCamPermission(camPerm.state as PermState);
            } else {
              setCamPermission("prompt");
            }
          }
        } else if (!cancelled) {
          setMicPermission("prompt");
          setCamPermission("prompt");
        }
      } catch {
        if (!cancelled) {
          setMicPermission("prompt");
          setCamPermission("prompt");
        }
      }
      await refreshDeviceList();
    };
    void probePermissions();

    const handleDeviceChange = () => {
      void refreshDeviceList();
    };
    navigator.mediaDevices?.addEventListener?.("devicechange", handleDeviceChange);
    return () => {
      cancelled = true;
      navigator.mediaDevices?.removeEventListener?.("devicechange", handleDeviceChange);
    };
  }, [refreshDeviceList]);

  // Acquire/update live preview tracks independently (camera failure never blocks mic and vice versa)
  const syncPreviewMedia = useCallback(
    async (enableAudio: boolean, enableVideo: boolean, audioId: string, videoId: string): Promise<MediaStream | null> => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setMediaError("Browser WebRTC media capture is unavailable on this page (HTTPS required).");
        return null;
      }

      setIsPreparing(true);
      setMediaError(null);

      // Clean out previous preview tracks cleanly before acquiring updated constraints
      const nextTracks: MediaStreamTrack[] = [];
      const errors: string[] = [];

      if (previewStreamRef.current) {
        previewStreamRef.current.getTracks().forEach((t) => t.stop());
        previewStreamRef.current = null;
      }

      if (enableAudio) {
        try {
          const audioConstraints: MediaTrackConstraints = {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
            ...(audioId ? { deviceId: { ideal: audioId } } : {}),
          };
          const aStream = await navigator.mediaDevices.getUserMedia({ audio: audioConstraints });
          const aTrack = aStream.getAudioTracks()[0];
          if (aTrack) {
            nextTracks.push(aTrack);
            setMicPermission("granted");
          }
        } catch (err: unknown) {
          const errObj = err as { name?: string; message?: string };
          if (errObj?.name === "NotAllowedError" || errObj?.name === "PermissionDeniedError") {
            setMicPermission("denied");
            errors.push("Microphone permission denied.");
          } else if (errObj?.name === "NotFoundError") {
            setMicPermission("unavailable");
            errors.push("No microphone device found.");
          } else {
            errors.push(`Microphone unavailable (${errObj?.message || "check hardware"}).`);
          }
          setWantMic(false);
        }
      }

      if (enableVideo) {
        try {
          const videoConstraints: MediaTrackConstraints = {
            width: { ideal: 960, max: 1280 },
            height: { ideal: 540, max: 720 },
            frameRate: { ideal: 24, max: 24 },
            facingMode: "user",
            ...(videoId ? { deviceId: { ideal: videoId } } : {}),
          };
          let vStream: MediaStream;
          try {
            vStream = await navigator.mediaDevices.getUserMedia({ video: videoConstraints });
          } catch {
            vStream = await navigator.mediaDevices.getUserMedia({ video: true });
          }
          const vTrack = vStream.getVideoTracks()[0];
          if (vTrack) {
            nextTracks.push(vTrack);
            setCamPermission("granted");
          }
        } catch (err: unknown) {
          const errObj = err as { name?: string; message?: string };
          if (errObj?.name === "NotAllowedError" || errObj?.name === "PermissionDeniedError") {
            setCamPermission("denied");
            errors.push("Camera permission denied.");
          } else if (errObj?.name === "NotFoundError") {
            setCamPermission("unavailable");
            errors.push("No camera device found.");
          } else {
            errors.push(`Camera unavailable (${errObj?.message || "check hardware"}).`);
          }
          setWantVideo(false);
        }
      }

      const combined = nextTracks.length > 0 ? new MediaStream(nextTracks) : null;
      previewStreamRef.current = combined;
      if (previewVideoRef.current) {
        previewVideoRef.current.srcObject =
          combined && combined.getVideoTracks().length > 0 ? combined : null;
        if (combined && combined.getVideoTracks().length > 0) {
          previewVideoRef.current.play().catch(() => {});
        }
      }

      if (errors.length > 0) {
        setMediaError(errors.join(" "));
      }
      await refreshDeviceList();
      setIsPreparing(false);
      return combined;
    },
    [refreshDeviceList]
  );

  // Start preview whenever user toggles mic/cam or switches device
  useEffect(() => {
    if (!wantMic && !wantVideo) {
      stopPreviewStream();
      setAudioLevel(0);
      return;
    }
    void syncPreviewMedia(wantMic, wantVideo, selectedAudioId, selectedVideoId);
  }, [wantMic, wantVideo, selectedAudioId, selectedVideoId, syncPreviewMedia, stopPreviewStream]);

  // Real-time microphone volume indicator
  useEffect(() => {
    const stream = previewStreamRef.current;
    const audioTracks = stream?.getAudioTracks().filter((t) => t.readyState === "live" && t.enabled) ?? [];
    if (!wantMic || audioTracks.length === 0) {
      setAudioLevel(0);
      return;
    }
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    let rafId = 0;
    let ctx: AudioContext | null = null;
    try {
      ctx = new AudioCtx();
      const source = ctx.createMediaStreamSource(new MediaStream([audioTracks[0]]));
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      source.connect(analyser);
      const data = new Uint8Array(analyser.frequencyBinCount);
      const tick = () => {
        analyser.getByteFrequencyData(data);
        let sum = 0;
        for (let i = 0; i < data.length; i++) sum += data[i];
        const avg = sum / data.length;
        setAudioLevel(Math.min(100, Math.round((avg / 75) * 100)));
        rafId = requestAnimationFrame(tick);
      };
      tick();
    } catch {
      // Ignore AudioContext restriction in locked tabs
    }
    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      if (ctx && ctx.state !== "closed") ctx.close().catch(() => {});
    };
  }, [wantMic, isPreparing, selectedAudioId]);

  // Release unhanded preview tracks if user leaves without joining
  useEffect(() => {
    return () => {
      if (!handedOffRef.current) {
        stopPreviewStream();
      }
    };
  }, [stopPreviewStream]);

  const handleConfirmJoin = async () => {
    if (isJoining) return;
    setIsJoining(true);
    try {
      let finalStream = previewStreamRef.current;
      const needsAudioAcquire =
        wantMic && !(finalStream?.getAudioTracks().some((t) => t.readyState === "live"));
      const needsVideoAcquire =
        wantVideo && !(finalStream?.getVideoTracks().some((t) => t.readyState === "live"));

      if (needsAudioAcquire || needsVideoAcquire) {
        finalStream = await syncPreviewMedia(wantMic, wantVideo, selectedAudioId, selectedVideoId);
      }

      const finalMic = Boolean(
        wantMic && finalStream?.getAudioTracks().some((t) => t.readyState === "live")
      );
      const finalCam = Boolean(
        wantVideo && finalStream?.getVideoTracks().some((t) => t.readyState === "live")
      );

      handedOffRef.current = true;
      onJoin({
        stream: finalStream,
        micActive: finalMic,
        videoActive: finalCam,
        audioDeviceId: selectedAudioId,
        videoDeviceId: selectedVideoId,
        audioDevices,
        videoDevices,
      });
    } finally {
      setIsJoining(false);
    }
  };

  const renderPermissionBadge = (label: string, state: PermState) => {
    const colorMap: Record<PermState, string> = {
      granted: "bg-emerald-500/15 text-emerald-400 border-emerald-500/30",
      prompt: "bg-amber-500/15 text-amber-400 border-amber-500/30",
      checking: "bg-secondary text-muted-foreground border-border",
      denied: "bg-destructive/15 text-destructive border-destructive/30",
      unavailable: "bg-destructive/10 text-destructive border-destructive/20",
    };
    return (
      <Badge variant="outline" className={`text-[10px] font-medium ${colorMap[state]}`}>
        {label}: {state}
      </Badge>
    );
  };

  return (
    <div className="min-h-screen bg-background flex items-center justify-center p-3 sm:p-6">
      <Card className="w-full max-w-3xl glass-card border-border/80 shadow-2xl overflow-hidden">
        <div className="p-4 sm:p-6 border-b border-border/60 flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="flex items-center gap-2">
              <Badge variant="outline" className="text-[10px] bg-primary/10 text-primary border-primary/30 gap-1">
                <Radio className="w-3 h-3" />
                {status === "live" ? "Live Classroom" : "Pre-Join Check"}
              </Badge>
              <Badge variant="outline" className="text-[10px]">
                {isHost ? "Host" : "Participant"}
              </Badge>
            </div>
            <h1 className="text-lg sm:text-xl font-bold text-foreground mt-1.5">{title}</h1>
            <p className="text-xs text-muted-foreground">
              {subject} • Led by {hostName}
            </p>
          </div>
          <Button variant="ghost" size="sm" onClick={onBack} className="text-xs gap-1.5">
            <ArrowLeft className="w-3.5 h-3.5" />
            Back
          </Button>
        </div>

        <div className="p-4 sm:p-6 grid grid-cols-1 md:grid-cols-12 gap-5 items-center">
          {/* Camera Preview */}
          <div className="md:col-span-7 space-y-3">
            <div className="aspect-video w-full rounded-xl overflow-hidden bg-slate-950 border border-border/60 relative flex items-center justify-center">
              <video
                ref={previewVideoRef}
                autoPlay
                playsInline
                muted
                className={`w-full h-full object-cover scale-x-[-1] ${wantVideo ? "block" : "hidden"}`}
              />
              {!wantVideo && (
                <div className="text-center space-y-2 p-4">
                  <div className="w-14 h-14 rounded-full bg-slate-900 border border-slate-700 flex items-center justify-center mx-auto">
                    <VideoOff className="w-6 h-6 text-slate-400" />
                  </div>
                  <p className="text-xs text-slate-300 font-medium">Camera is turned off</p>
                  <p className="text-[11px] text-slate-500">
                    You can enable it below or anytime inside the classroom.
                  </p>
                </div>
              )}

              {isPreparing && (
                <div className="absolute inset-0 bg-black/50 backdrop-blur-[1px] flex items-center justify-center gap-2 text-xs text-white">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Checking camera &amp; mic...
                </div>
              )}

              <div className="absolute bottom-3 left-1/2 -translate-x-1/2 flex items-center gap-2 bg-black/75 backdrop-blur-md px-3 py-1.5 rounded-full border border-white/15">
                <Button
                  type="button"
                  size="sm"
                  variant={wantMic ? "default" : "secondary"}
                  onClick={() => setWantMic((v) => !v)}
                  className="h-8 px-3 rounded-full text-xs gap-1.5"
                >
                  {wantMic ? <Mic className="w-3.5 h-3.5" /> : <MicOff className="w-3.5 h-3.5" />}
                  {wantMic ? "Mic On" : "Mic Off"}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant={wantVideo ? "default" : "secondary"}
                  onClick={() => setWantVideo((v) => !v)}
                  className="h-8 px-3 rounded-full text-xs gap-1.5"
                >
                  {wantVideo ? <Video className="w-3.5 h-3.5" /> : <VideoOff className="w-3.5 h-3.5" />}
                  {wantVideo ? "Cam On" : "Cam Off"}
                </Button>
              </div>
            </div>

            {/* Mic level bar */}
            <div className="flex items-center gap-2.5 px-3 py-2 rounded-lg bg-secondary/40 border border-border/50">
              <Volume2 className={`w-4 h-4 shrink-0 ${wantMic ? "text-emerald-400" : "text-muted-foreground"}`} />
              <div className="flex-1 h-2 bg-muted rounded-full overflow-hidden">
                <div
                  className="h-full bg-emerald-500 transition-all duration-75"
                  style={{ width: `${wantMic ? audioLevel : 0}%` }}
                />
              </div>
              <span className="text-[10px] font-medium text-muted-foreground w-16 text-right">
                {wantMic ? (audioLevel > 5 ? "Active" : "Quiet") : "Muted"}
              </span>
            </div>
          </div>

          {/* Device Pickers, Permissions & Join CTA */}
          <div className="md:col-span-5 space-y-4">
            <div className="space-y-1.5">
              <p className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5 text-primary" />
                Browser Permissions &amp; Devices
              </p>
              <div className="flex flex-wrap gap-1.5">
                {renderPermissionBadge("Mic", micPermission)}
                {renderPermissionBadge("Camera", camPermission)}
              </div>
            </div>

            <div className="space-y-2.5 text-xs">
              <div className="space-y-1">
                <label className="text-[11px] font-medium text-muted-foreground block">
                  Microphone
                </label>
                <select
                  value={selectedAudioId}
                  onChange={(e) => setSelectedAudioId(e.target.value)}
                  className="w-full h-9 rounded-md border border-input bg-background px-2.5 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                >
                  {audioDevices.length === 0 ? (
                    <option value="">Default Microphone</option>
                  ) : (
                    audioDevices.map((d, idx) => (
                      <option key={d.deviceId || idx} value={d.deviceId}>
                        {d.label || `Microphone ${idx + 1}`}
                      </option>
                    ))
                  )}
                </select>
              </div>

              <div className="space-y-1">
                <label className="text-[11px] font-medium text-muted-foreground block">
                  Camera
                </label>
                <select
                  value={selectedVideoId}
                  onChange={(e) => setSelectedVideoId(e.target.value)}
                  className="w-full h-9 rounded-md border border-input bg-background px-2.5 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                >
                  {videoDevices.length === 0 ? (
                    <option value="">Default Camera</option>
                  ) : (
                    videoDevices.map((d, idx) => (
                      <option key={d.deviceId || idx} value={d.deviceId}>
                        {d.label || `Camera ${idx + 1}`}
                      </option>
                    ))
                  )}
                </select>
              </div>
            </div>

            {mediaError && (
              <div className="p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/30 text-amber-300 text-[11px] flex items-start gap-2">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <p>{mediaError}</p>
                  <button
                    type="button"
                    onClick={() => void syncPreviewMedia(wantMic, wantVideo, selectedAudioId, selectedVideoId)}
                    className="underline font-semibold inline-flex items-center gap-1"
                  >
                    <RefreshCw className="w-3 h-3" /> Retry device check
                  </button>
                </div>
              </div>
            )}

            <div className="space-y-2 pt-1">
              <Button
                type="button"
                onClick={handleConfirmJoin}
                disabled={isJoining || isPreparing}
                className="w-full h-11 font-bold text-sm gap-2 shadow-lg"
              >
                {isJoining ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Entering Classroom...
                  </>
                ) : (
                  <>
                    <Radio className="w-4 h-4" />
                    Join Live Class
                  </>
                )}
              </Button>
              <p className="text-[10px] text-center text-muted-foreground">
                Joining connects you with real-time bidirectional classroom audio &amp; video.
              </p>
            </div>
          </div>
        </div>
      </Card>
    </div>
  );
}
