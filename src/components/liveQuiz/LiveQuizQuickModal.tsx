import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import {
  ArrowRight,
  Headphones,
  Loader2,
  Plus,
  Radio,
  Sparkles,
  Trophy,
  Users,
} from "lucide-react";
import {
  fetchLiveQuizHubLists,
  joinLiveQuizByCode,
  type LiveQuizRoom,
} from "@/lib/liveQuizService";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";

interface LiveQuizQuickModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  defaultTab?: "join" | "browse";
}

export function LiveQuizQuickModal({
  open,
  onOpenChange,
}: LiveQuizQuickModalProps) {
  const navigate = useNavigate();
  const [pin, setPin] = useState("");
  const [nickname, setNickname] = useState("");
  const [joining, setJoining] = useState(false);
  const [loadingRooms, setLoadingRooms] = useState(false);
  const [publicRooms, setPublicRooms] = useState<LiveQuizRoom[]>([]);

  useEffect(() => {
    if (!open) return;
    let active = true;
    const loadRooms = async () => {
      setLoadingRooms(true);
      try {
        const {
          data: { user },
        } = await supabase.auth.getUser();
        if (user && active) {
          const { publicRooms: rooms } = await fetchLiveQuizHubLists(user.id);
          if (active) setPublicRooms(rooms);
        }
      } catch {
        // non-blocking
      } finally {
        if (active) setLoadingRooms(false);
      }
    };
    loadRooms();
    return () => {
      active = false;
    };
  }, [open]);

  const handleJoinPin = async (codeOverride?: string) => {
    const cleanCode = (codeOverride ?? pin).trim().toUpperCase();
    if (!cleanCode) {
      toast.error("Please enter a Game PIN");
      return;
    }
    setJoining(true);
    try {
      const { quiz } = await joinLiveQuizByCode(cleanCode, nickname);
      onOpenChange(false);
      navigate(
        quiz.phase === "lobby" || quiz.status === "waiting"
          ? `/live-quiz/${quiz.id}/lobby`
          : `/live-quiz/${quiz.id}/play`
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not join room");
    } finally {
      setJoining(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-xl font-extrabold">
            <Trophy className="w-5 h-5 text-amber-500" />
            Live Multiplayer Quiz Arena
          </DialogTitle>
          <DialogDescription>
            Enter a Game PIN to compete live with text, audio sound, or visual quizzes—just like Kahoot.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-5 pt-2">
          {/* PIN Entry Form */}
          <Card className="p-4 bg-gradient-to-br from-indigo-500/10 via-purple-500/5 to-transparent border-primary/30 space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label className="text-xs font-bold uppercase tracking-wider">
                  Game PIN
                </Label>
                <Input
                  value={pin}
                  onChange={(e) => setPin(e.target.value.toUpperCase())}
                  placeholder="e.g. A7K9M2"
                  maxLength={8}
                  className="text-center font-mono text-lg font-extrabold tracking-[0.2em] uppercase h-11"
                  onKeyDown={(e) => {
                    if (e.key === "Enter") handleJoinPin();
                  }}
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs font-bold uppercase tracking-wider">
                  Nickname (optional)
                </Label>
                <Input
                  value={nickname}
                  onChange={(e) => setNickname(e.target.value)}
                  placeholder="Your display name"
                  className="h-11"
                  onKeyDown={(e) => {
                    if (e.key === "Enter") handleJoinPin();
                  }}
                />
              </div>
            </div>

            <div className="flex flex-col sm:flex-row gap-2">
              <Button
                className="flex-1 font-bold h-10 bg-gradient-to-r from-indigo-600 to-purple-600 text-white"
                disabled={joining || !pin.trim()}
                onClick={() => handleJoinPin()}
              >
                {joining ? (
                  <>
                    <Loader2 className="w-4 h-4 mr-2 animate-spin" /> Joining...
                  </>
                ) : (
                  <>
                    Join with PIN <ArrowRight className="w-4 h-4 ml-1.5" />
                  </>
                )}
              </Button>
              <Button
                variant="outline"
                className="h-10 font-semibold"
                onClick={() => {
                  onOpenChange(false);
                  navigate("/live-quiz/create");
                }}
              >
                <Plus className="w-4 h-4 mr-1.5" /> Host Quiz
              </Button>
            </div>
          </Card>

          {/* Live Public Lobbies */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                <Radio className="w-3.5 h-3.5 text-emerald-500 animate-pulse" />
                Live Public Rooms
              </h3>
              <Button
                variant="link"
                size="sm"
                className="h-auto p-0 text-xs"
                onClick={() => {
                  onOpenChange(false);
                  navigate("/live-quiz");
                }}
              >
                Open Full Hub →
              </Button>
            </div>

            {loadingRooms ? (
              <div className="py-6 text-center text-xs text-muted-foreground">
                <Loader2 className="w-4 h-4 animate-spin mx-auto mb-1" />
                Checking active live rooms...
              </div>
            ) : publicRooms.length === 0 ? (
              <div className="rounded-xl border border-dashed p-5 text-center space-y-2">
                <Sparkles className="w-6 h-6 text-primary mx-auto opacity-70" />
                <p className="text-xs font-medium">No open public rooms right now.</p>
                <p className="text-[11px] text-muted-foreground">
                  Have a PIN from a teacher or friend? Enter it above, or host your own room!
                </p>
              </div>
            ) : (
              <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
                {publicRooms.map((room) => (
                  <div
                    key={room.id}
                    className="flex items-center justify-between gap-3 rounded-xl border p-3 hover:border-primary/50 transition-colors"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex items-center gap-1.5">
                        <p className="font-bold text-sm truncate">{room.title}</p>
                        <Badge
                          variant="secondary"
                          className="text-[10px] font-mono shrink-0"
                        >
                          {room.invite_code}
                        </Badge>
                      </div>
                      <p className="text-[11px] text-muted-foreground flex items-center gap-2">
                        <span>{room.subject || "General STEM"}</span>
                        <span>• {room.questions_count} Qs</span>
                        <span className="inline-flex items-center gap-0.5 capitalize text-emerald-600 dark:text-emerald-400 font-medium">
                          <Users className="w-3 h-3" /> {room.phase.replace(/_/g, " ")}
                        </span>
                      </p>
                    </div>
                    <Button
                      size="sm"
                      disabled={joining}
                      onClick={() => handleJoinPin(room.invite_code)}
                      className="shrink-0"
                    >
                      Join
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="flex items-center gap-2 text-[11px] text-muted-foreground border-t pt-3">
            <Headphones className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
            Supports synchronized text MCQs, True/False, Short Answer, Audio Sound Clips & Speed Streaks.
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
