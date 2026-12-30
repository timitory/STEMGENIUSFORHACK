import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  BarChart3,
  Clock,
  Eye,
  FastForward,
  Lock,
  Pause,
  Play,
  Plus,
  ShieldAlert,
  Square,
  Unlock,
  Users,
} from "lucide-react";
import type { ArenaParticipant, ArenaRoom } from "@/types/clinicalArena";

interface ArenaHostControlPanelProps {
  room: ArenaRoom;
  participants: ArenaParticipant[];
  submittedCount: number;
  totalStations: number;
  onAction: (
    action:
      | "pause"
      | "resume"
      | "extend_timer"
      | "reveal_stage"
      | "activate_question"
      | "start_transition"
      | "toggle_lock"
      | "complete",
    payload?: Record<string, unknown>
  ) => void;
  busy?: boolean;
}

export function ArenaHostControlPanel({
  room,
  participants,
  submittedCount,
  totalStations,
  onAction,
  busy = false,
}: ArenaHostControlPanelProps) {
  const candidates = participants.filter((p) => p.user_id !== room.host_id && !p.is_removed);
  const connected = candidates.filter((p) => p.connection_status === "connected").length;
  const disconnected = candidates.length - connected;
  const isLast = room.current_question_index >= Math.max(0, totalStations - 1);

  return (
    <Card className="p-4 glass-card border-primary/40 bg-primary/5 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <Badge className="bg-primary text-primary-foreground text-[10px]">
            HOST LIVE CONTROL CENTRE
          </Badge>
          <Badge variant="outline" className="text-[10px] font-mono">
            Phase: {room.phase.toUpperCase()}
          </Badge>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="flex items-center gap-1 text-emerald-400 font-semibold">
            <Users className="w-3.5 h-3.5" /> {connected} Online
          </span>
          {disconnected > 0 && (
            <span className="text-amber-400 font-semibold">• {disconnected} Reconnecting</span>
          )}
          <span className="text-muted-foreground">
            • {submittedCount}/{candidates.length} Submitted
          </span>
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        {room.allow_pausing && (
          room.phase === "paused" ? (
            <Button size="sm" disabled={busy} onClick={() => onAction("resume")} className="h-8 text-xs gap-1 bg-emerald-600 hover:bg-emerald-500 text-white">
              <Play className="w-3.5 h-3.5" /> Resume
            </Button>
          ) : (
            <Button size="sm" variant="outline" disabled={busy} onClick={() => onAction("pause")} className="h-8 text-xs gap-1">
              <Pause className="w-3.5 h-3.5" /> Pause
            </Button>
          )
        )}

        <Button
          size="sm"
          variant="outline"
          disabled={busy}
          onClick={() => onAction("extend_timer", { seconds: 15 })}
          className="h-8 text-xs gap-1"
        >
          <Plus className="w-3.5 h-3.5" /> +15s
        </Button>

        <Button
          size="sm"
          variant="outline"
          disabled={busy}
          onClick={() => onAction("extend_timer", { seconds: 30 })}
          className="h-8 text-xs gap-1"
        >
          <Clock className="w-3.5 h-3.5" /> +30s
        </Button>

        <Button
          size="sm"
          variant="outline"
          disabled={busy}
          onClick={() =>
            onAction("reveal_stage", {
              chart_revealed: true,
              answer_revealed: false,
              explanation_revealed: false,
            })
          }
          className="h-8 text-xs gap-1"
        >
          <BarChart3 className="w-3.5 h-3.5 text-sky-400" /> Reveal Chart
        </Button>

        <Button
          size="sm"
          variant="outline"
          disabled={busy}
          onClick={() =>
            onAction("reveal_stage", {
              chart_revealed: true,
              answer_revealed: true,
              explanation_revealed: true,
            })
          }
          className="h-8 text-xs gap-1"
        >
          <Eye className="w-3.5 h-3.5 text-emerald-400" /> Reveal Answer &amp; Explanation
        </Button>

        {!isLast ? (
          <>
            <Button
              size="sm"
              disabled={busy}
              onClick={() => onAction("start_transition")}
              className="h-8 text-xs gap-1 bg-accent hover:bg-accent/90 text-accent-foreground"
            >
              <FastForward className="w-3.5 h-3.5" /> Station Transition
            </Button>
            <Button
              size="sm"
              disabled={busy}
              onClick={() =>
                onAction("activate_question", {
                  question_index: room.current_question_index + 1,
                })
              }
              className="h-8 text-xs gap-1"
            >
              <FastForward className="w-3.5 h-3.5" /> Next Station ({room.current_question_index + 2}/{totalStations})
            </Button>
          </>
        ) : (
          <Button
            size="sm"
            disabled={busy}
            onClick={() => onAction("complete")}
            className="h-8 text-xs gap-1 bg-emerald-600 hover:bg-emerald-500 text-white"
          >
            <Square className="w-3.5 h-3.5" /> Finish &amp; Show Podium
          </Button>
        )}

        <Button
          size="sm"
          variant="outline"
          disabled={busy}
          onClick={() => onAction("toggle_lock")}
          className="h-8 text-xs gap-1"
        >
          {room.is_locked ? <Unlock className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />}
          {room.is_locked ? "Unlock" : "Lock"}
        </Button>

        <Button
          size="sm"
          variant="destructive"
          disabled={busy}
          onClick={() => {
            if (confirm("End the multiplayer examination now for all participants?")) {
              onAction("complete");
            }
          }}
          className="h-8 text-xs gap-1 ml-auto"
        >
          <ShieldAlert className="w-3.5 h-3.5" /> End Session
        </Button>
      </div>
    </Card>
  );
}
