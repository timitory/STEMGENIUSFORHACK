import { useEffect, useRef, useState } from "react";
import { Phone, PhoneOff, Mic, MicOff, ShieldCheck, Package, Volume2 } from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";

const db = supabase as any;

const ICE_SERVERS: RTCConfiguration = {
  iceServers: [
    { urls: "stun:stun.l.google.com:19302" },
    { urls: "stun:stun1.l.google.com:19302" },
  ],
};

export interface OrderCallTarget {
  orderItemId: string;
  orderId?: string | null;
  productId: string;
  productTitle: string;
  orderNumber?: string | null;
  buyerId: string;
  sellerUserId: string;
  callerRole: "buyer" | "seller";
  maskedCounterpartyLabel: string; // e.g. "Store: TastyBite" or "Verified Buyer (Order #SG-123)"
  existingSessionId?: string;
  isIncoming?: boolean;
}

interface OrderCallDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  target: OrderCallTarget | null;
  currentUserId: string | null;
}

export function OrderCallDialog({ open, onOpenChange, target, currentUserId }: OrderCallDialogProps) {
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [callState, setCallState] = useState<"idle" | "ringing" | "connecting" | "active" | "ended">("idle");
  const [isMuted, setIsMuted] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const pcRef = useRef<RTCPeerConnection | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const remoteAudioRef = useRef<HTMLAudioElement | null>(null);
  const channelRef = useRef<any>(null);
  const pendingIceRef = useRef<RTCIceCandidateInit[]>([]);
  const answeredAtRef = useRef<number | null>(null);

  const cleanupCall = async (updateStatus?: "ended" | "declined" | "missed") => {
    try {
      localStreamRef.current?.getTracks().forEach((t) => t.stop());
      localStreamRef.current = null;
      pcRef.current?.close();
      pcRef.current = null;
      pendingIceRef.current = [];
      if (channelRef.current) {
        supabase.removeChannel(channelRef.current);
        channelRef.current = null;
      }
      if (updateStatus && sessionId) {
        const dur = answeredAtRef.current ? Math.max(0, Math.round((Date.now() - answeredAtRef.current) / 1000)) : 0;
        await db
          .from("marketplace_call_sessions")
          .update({ status: updateStatus, ended_at: new Date().toISOString(), duration_seconds: dur })
          .eq("id", sessionId);
      }
    } catch {}
    answeredAtRef.current = null;
  };

  useEffect(() => {
    if (!open || !target || !currentUserId) return;
    let cancelled = false;

    const init = async () => {
      setErrorMsg(null);
      setSeconds(0);
      setIsMuted(false);

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
          video: false,
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        localStreamRef.current = stream;

        let activeSessId = target.existingSessionId || null;
        if (!activeSessId) {
          const { data: created, error } = await db
            .from("marketplace_call_sessions")
            .insert({
              order_item_id: target.orderItemId,
              order_id: target.orderId || null,
              product_id: target.productId,
              product_title: target.productTitle,
              order_number: target.orderNumber || null,
              buyer_id: target.buyerId,
              seller_user_id: target.sellerUserId,
              caller_id: currentUserId,
              caller_role: target.callerRole,
              status: "ringing",
            })
            .select("id")
            .single();
          if (error) throw error;
          activeSessId = created.id;
          setCallState("ringing");
        } else {
          await db
            .from("marketplace_call_sessions")
            .update({ status: "active", answered_at: new Date().toISOString() })
            .eq("id", activeSessId);
          setCallState("connecting");
        }

        setSessionId(activeSessId);

        const pc = new RTCPeerConnection(ICE_SERVERS);
        pcRef.current = pc;
        stream.getAudioTracks().forEach((track) => pc.addTrack(track, stream));

        pc.ontrack = (ev) => {
          const remoteStream = ev.streams?.[0] || new MediaStream([ev.track]);
          if (remoteAudioRef.current) {
            remoteAudioRef.current.srcObject = remoteStream;
            remoteAudioRef.current.play().catch(() => {});
          }
        };

        pc.onconnectionstatechange = () => {
          if (pc.connectionState === "connected") {
            setCallState("active");
            if (!answeredAtRef.current) answeredAtRef.current = Date.now();
          } else if (["failed", "closed"].includes(pc.connectionState)) {
            setCallState("ended");
          }
        };

        const ch = supabase.channel(`order-call-${activeSessId}`, {
          config: { broadcast: { self: false } },
        });
        channelRef.current = ch;

        pc.onicecandidate = (ev) => {
          if (ev.candidate) {
            ch.send({
              type: "broadcast",
              event: "signal",
              payload: { kind: "ice", candidate: ev.candidate.toJSON(), from: currentUserId },
            });
          }
        };

        const flushIce = async () => {
          while (pendingIceRef.current.length > 0 && pc.remoteDescription) {
            const c = pendingIceRef.current.shift()!;
            await pc.addIceCandidate(new RTCIceCandidate(c)).catch(() => {});
          }
        };

        ch.on("broadcast", { event: "signal" }, async ({ payload }) => {
          if (!payload || payload.from === currentUserId) return;
          try {
            if (payload.kind === "offer" && payload.sdp) {
              await pc.setRemoteDescription(new RTCSessionDescription(payload.sdp));
              await flushIce();
              const answer = await pc.createAnswer();
              await pc.setLocalDescription(answer);
              ch.send({ type: "broadcast", event: "signal", payload: { kind: "answer", sdp: answer, from: currentUserId } });
              setCallState("active");
              if (!answeredAtRef.current) answeredAtRef.current = Date.now();
            } else if (payload.kind === "answer" && payload.sdp) {
              if (!pc.currentRemoteDescription) {
                await pc.setRemoteDescription(new RTCSessionDescription(payload.sdp));
                await flushIce();
                setCallState("active");
                if (!answeredAtRef.current) answeredAtRef.current = Date.now();
              }
            } else if (payload.kind === "ice" && payload.candidate) {
              if (pc.remoteDescription) {
                await pc.addIceCandidate(new RTCIceCandidate(payload.candidate)).catch(() => {});
              } else {
                pendingIceRef.current.push(payload.candidate);
              }
            } else if (payload.kind === "ready") {
              // Receiver answered — caller sends fresh SDP offer
              if (!target.isIncoming && pc.signalingState === "stable") {
                const offer = await pc.createOffer();
                await pc.setLocalDescription(offer);
                ch.send({ type: "broadcast", event: "signal", payload: { kind: "offer", sdp: offer, from: currentUserId } });
              }
            } else if (payload.kind === "hangup") {
              toast.info("Call ended by counterparty");
              setCallState("ended");
              await cleanupCall();
              onOpenChange(false);
            }
          } catch (err) {
            console.error("Order call signal error:", err);
          }
        }).subscribe(async (status) => {
          if (status === "SUBSCRIBED") {
            if (target.isIncoming) {
              ch.send({ type: "broadcast", event: "signal", payload: { kind: "ready", from: currentUserId } });
            } else {
              const offer = await pc.createOffer();
              await pc.setLocalDescription(offer);
              ch.send({ type: "broadcast", event: "signal", payload: { kind: "offer", sdp: offer, from: currentUserId } });
            }
          }
        });
      } catch (err: any) {
        setErrorMsg(err?.message || "Microphone access is required for masked voice calling.");
        setCallState("ended");
      }
    };

    init();
    return () => {
      cancelled = true;
      cleanupCall("ended");
    };
  }, [open, target?.orderItemId, target?.existingSessionId]);

  useEffect(() => {
    if (callState !== "active") return;
    const t = setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, [callState]);

  const toggleMute = () => {
    const next = !isMuted;
    localStreamRef.current?.getAudioTracks().forEach((tr) => {
      tr.enabled = !next;
    });
    setIsMuted(next);
  };

  const handleEndCall = async () => {
    try {
      channelRef.current?.send({
        type: "broadcast",
        event: "signal",
        payload: { kind: "hangup", from: currentUserId },
      });
    } catch {}
    await cleanupCall("ended");
    onOpenChange(false);
  };

  const mm = String(Math.floor(seconds / 60)).padStart(2, "0");
  const ss = String(seconds % 60).padStart(2, "0");

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) handleEndCall(); else onOpenChange(o); }}>
      <DialogContent className="max-w-sm rounded-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base">
            <ShieldCheck className="w-4 h-4 text-emerald-500" /> Privacy-Masked Order Call
          </DialogTitle>
          <DialogDescription className="text-xs">
            Encrypted in-app voice bridge. Phone numbers and personal contacts stay hidden from both parties.
          </DialogDescription>
        </DialogHeader>

        <audio ref={remoteAudioRef} autoPlay playsInline className="hidden" />

        {target && (
          <div className="space-y-4 py-2">
            <div className="rounded-xl border border-border bg-muted/30 p-3.5 space-y-1.5 text-xs">
              <div className="flex items-center justify-between gap-2">
                <Badge variant="outline" className="text-[10px]">
                  {target.orderNumber || `Order #${target.orderItemId.slice(0, 8)}`}
                </Badge>
                <Badge
                  className={`text-[10px] border-0 ${
                    callState === "active"
                      ? "bg-emerald-500/15 text-emerald-600"
                      : callState === "ended"
                        ? "bg-muted text-muted-foreground"
                        : "bg-amber-500/15 text-amber-600 animate-pulse"
                  }`}
                >
                  {callState === "ringing"
                    ? "Ringing..."
                    : callState === "connecting"
                      ? "Connecting audio..."
                      : callState === "active"
                        ? `Live · ${mm}:${ss}`
                        : "Call ended"}
                </Badge>
              </div>
              <p className="font-bold text-sm text-foreground flex items-center gap-1.5 pt-1">
                <Package className="w-3.5 h-3.5 text-primary shrink-0" />
                <span className="truncate">{target.productTitle}</span>
              </p>
              <p className="text-muted-foreground">Connected via: <strong>{target.maskedCounterpartyLabel}</strong></p>
            </div>

            {errorMsg ? (
              <p className="text-xs text-destructive bg-destructive/10 p-3 rounded-lg">{errorMsg}</p>
            ) : (
              <div className="flex items-center justify-center gap-4 pt-2">
                <Button
                  type="button"
                  variant={isMuted ? "secondary" : "outline"}
                  size="lg"
                  className="rounded-full h-12 w-12 p-0"
                  onClick={toggleMute}
                  title={isMuted ? "Unmute" : "Mute"}
                >
                  {isMuted ? <MicOff className="w-5 h-5 text-destructive" /> : <Mic className="w-5 h-5" />}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  className="rounded-full h-10 w-10"
                  onClick={() => remoteAudioRef.current?.play().catch(() => {})}
                  title="Ensure audio output"
                >
                  <Volume2 className="w-4 h-4" />
                </Button>
                <Button
                  type="button"
                  variant="destructive"
                  size="lg"
                  className="rounded-full h-12 px-6 gap-2"
                  onClick={handleEndCall}
                >
                  <PhoneOff className="w-4 h-4" /> End Call
                </Button>
              </div>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
