import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  CheckCircle2,
  Copy,
  Lock,
  Play,
  ShieldCheck,
  Sparkles,
  Unlock,
  UserMinus,
  Users,
  Volume2,
  Wifi,
  WifiOff,
  Clock,
} from "lucide-react";
import { toast } from "sonner";
import type { ArenaParticipant, ArenaRoom } from "@/types/clinicalArena";

interface ArenaWaitingRoomProps {
  room: ArenaRoom;
  participants: ArenaParticipant[];
  currentUserId: string;
  isHost: boolean;
  onToggleReady: (ready: boolean) => void;
  onStartCountdown: () => void;
  onToggleLock: () => void;
  onKickParticipant: (userId: string) => void;
  onUnlockAudio: () => void;
  busy?: boolean;
}

export function ArenaWaitingRoom({
  room,
  participants,
  currentUserId,
  isHost,
  onToggleReady,
  onStartCountdown,
  onToggleLock,
  onKickParticipant,
  onUnlockAudio,
  busy = false,
}: ArenaWaitingRoomProps) {
  const myParticipant = participants.find((p) => p.user_id === currentUserId);
  const candidates = participants.filter((p) => p.user_id !== room.host_id && !p.is_removed);
  const readyCount = candidates.filter((p) => p.is_ready).length;

  const copyCode = async (withLink = false) => {
    const text = withLink
      ? `${window.location.origin}/clinical-lab/arena/${room.id}?code=${room.room_code}`
      : room.room_code;
    try {
      await navigator.clipboard.writeText(text);
      toast.success(withLink ? "Invite link copied!" : "Room code copied!");
    } catch {
      toast.info(`Share code: ${room.room_code}`);
    }
  };

  return (
    <div className="max-w-5xl w-full mx-auto px-3 sm:px-6 py-6 space-y-6">
      <Card className="p-6 sm:p-8 glass-card border-primary/30 relative overflow-hidden space-y-5">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <Badge className="bg-primary/20 text-primary border-primary/30 uppercase text-[10px]">
                <Sparkles className="w-3 h-3 mr-1" />
                {room.arena_mode.replace("_", " ")} ARENA
              </Badge>
              <Badge variant="outline" className="text-[10px]">
                {room.subject || "Medical Sciences"}
              </Badge>
              {room.is_locked && (
                <Badge variant="destructive" className="text-[10px] gap-1">
                  <Lock className="w-3 h-3" /> Room Locked
                </Badge>
              )}
              <Badge variant="outline" className="text-[10px] capitalize">
                Order: {room.question_order_mode.replace("_", " ")}
              </Badge>
            </div>
            <h1 className="text-2xl sm:text-3xl font-black text-foreground">{room.title}</h1>
            {room.description && (
              <p className="text-xs sm:text-sm text-muted-foreground max-w-2xl">
                {room.description}
              </p>
            )}
          </div>

          <div className="p-4 rounded-2xl bg-secondary/60 border border-primary/30 text-center space-y-2 shrink-0">
            <span className="text-[10px] uppercase tracking-widest text-muted-foreground font-bold block">
              ROOM ACCESS CODE
            </span>
            <div className="text-3xl font-black font-mono tracking-widest text-primary">
              {room.room_code}
            </div>
            <div className="flex items-center justify-center gap-1.5">
              <Button size="sm" variant="outline" onClick={() => void copyCode(false)} className="h-7 text-[11px] gap-1">
                <Copy className="w-3 h-3" /> Code
              </Button>
              <Button size="sm" variant="outline" onClick={() => void copyCode(true)} className="h-7 text-[11px] gap-1">
                <Copy className="w-3 h-3" /> Invite Link
              </Button>
            </div>
          </div>
        </div>

        {room.instructions && (
          <div className="p-4 rounded-xl bg-primary/10 border border-primary/20 text-xs text-foreground/90 space-y-1">
            <p className="font-bold text-primary flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4" /> Candidate Instructions &amp; Rules
            </p>
            <p className="leading-relaxed">{room.instructions}</p>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-border/50">
          <div className="flex flex-wrap items-center gap-4 text-xs text-muted-foreground">
            <span className="flex items-center gap-1.5 text-foreground font-semibold">
              <Users className="w-4 h-4 text-primary" />
              {candidates.length} Joined • {readyCount} Ready
            </span>
            <span className="flex items-center gap-1.5">
              <Clock className="w-4 h-4 text-accent" />
              {room.station_ids?.length || 0} Station(s) • Countdown: {room.countdown_seconds}s
            </span>
            <Button size="sm" variant="ghost" onClick={onUnlockAudio} className="h-7 text-xs gap-1 text-primary">
              <Volume2 className="w-3.5 h-3.5" /> Test / Enable Audio
            </Button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {!isHost ? (
              <Button
                size="sm"
                variant={myParticipant?.is_ready ? "default" : "outline"}
                onClick={() => onToggleReady(!myParticipant?.is_ready)}
                className={`gap-1.5 ${
                  myParticipant?.is_ready
                    ? "bg-emerald-600 hover:bg-emerald-500 text-white"
                    : "border-emerald-500/40 text-emerald-400"
                }`}
              >
                <CheckCircle2 className="w-4 h-4" />
                {myParticipant?.is_ready ? "Ready — Waiting for Host" : "Mark Ready"}
              </Button>
            ) : (
              <>
                <Button size="sm" variant="outline" onClick={onToggleLock} className="gap-1.5 text-xs">
                  {room.is_locked ? <Unlock className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />}
                  {room.is_locked ? "Unlock Room" : "Lock Room"}
                </Button>
                <Button
                  size="sm"
                  disabled={busy || (room.station_ids?.length || 0) === 0}
                  onClick={onStartCountdown}
                  className="bg-emerald-600 hover:bg-emerald-500 text-white font-bold gap-1.5 shadow-lg"
                >
                  <Play className="w-4 h-4" />
                  Start Countdown ({room.countdown_seconds}s)
                </Button>
              </>
            )}
          </div>
        </div>
      </Card>

      {/* Participant Roster Grid */}
      <Card className="p-5 glass-card border-border/60 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-bold text-foreground flex items-center gap-2">
            <Users className="w-4 h-4 text-primary" />
            Waiting Room Participants ({candidates.length} / {room.max_participants})
          </h2>
          {!isHost && (
            <span className="text-xs text-muted-foreground animate-pulse">
              Waiting for host to launch examination...
            </span>
          )}
        </div>

        {candidates.length === 0 ? (
          <div className="p-8 text-center text-xs text-muted-foreground border border-dashed border-border/60 rounded-xl">
            Share code <strong className="text-primary font-mono">{room.room_code}</strong> so medical students &amp; candidates can join this waiting room.
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {candidates.map((p) => {
              const label =
                room.privacy_mode === "anonymous" && !isHost && p.user_id !== currentUserId
                  ? p.anonymous_alias || "Candidate"
                  : p.display_name;
              const isDisconnected = p.connection_status === "disconnected";
              return (
                <div
                  key={p.id}
                  className={`p-3 rounded-xl border flex items-center justify-between gap-2 text-xs ${
                    p.is_ready
                      ? "bg-emerald-500/10 border-emerald-500/30"
                      : "bg-secondary/40 border-border/50"
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-8 h-8 rounded-full bg-primary/20 text-primary font-bold flex items-center justify-center shrink-0">
                      {label.charAt(0).toUpperCase()}
                    </div>
                    <div className="min-w-0">
                      <p className="font-bold text-foreground truncate">
                        {label}
                        {p.user_id === currentUserId && " (You)"}
                      </p>
                      <p className="text-[10px] text-muted-foreground flex items-center gap-1">
                        {isDisconnected ? (
                          <WifiOff className="w-3 h-3 text-destructive" />
                        ) : (
                          <Wifi className="w-3 h-3 text-emerald-400" />
                        )}
                        {p.is_ready ? "Ready" : "Joining / Preparing"}
                      </p>
                    </div>
                  </div>

                  {isHost && p.user_id !== currentUserId && (
                    <Button
                      size="icon"
                      variant="ghost"
                      onClick={() => onKickParticipant(p.user_id)}
                      title="Remove participant"
                      className="h-7 w-7 text-muted-foreground hover:text-destructive shrink-0"
                    >
                      <UserMinus className="w-3.5 h-3.5" />
                    </Button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </Card>
    </div>
  );
}
