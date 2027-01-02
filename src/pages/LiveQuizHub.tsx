import { useCallback, useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import {
  ArrowLeft,
  ArrowRight,
  BarChart3,
  Crown,
  Headphones,
  Loader2,
  Play,
  Plus,
  Radio,
  RotateCw,
  Sparkles,
  Trophy,
  Users,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  duplicateLiveQuizRoom,
  fetchLiveQuizHubLists,
  joinLiveQuizByCode,
  type LiveQuizRoom,
} from "@/lib/liveQuizService";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";

export const LiveQuizHub: React.FC = () => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  const [inviteCode, setInviteCode] = useState(
    (searchParams.get("pin") ?? "").toUpperCase()
  );
  const [nickname, setNickname] = useState("");
  const [joining, setJoining] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [rematchingId, setRematchingId] = useState<string | null>(null);

  const [publicRooms, setPublicRooms] = useState<LiveQuizRoom[]>([]);
  const [hostedRooms, setHostedRooms] = useState<LiveQuizRoom[]>([]);
  const [joinedRooms, setJoinedRooms] = useState<LiveQuizRoom[]>([]);

  const loadHub = useCallback(async () => {
    setLoading(true);
    try {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) {
        setLoading(false);
        return;
      }
      const lists = await fetchLiveQuizHubLists(user.id);
      setPublicRooms(lists.publicRooms);
      setHostedRooms(lists.hostedRooms);
      setJoinedRooms(lists.joinedRooms);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load live quizzes");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadHub();
  }, [loadHub]);

  const handleJoin = async (codeOverride?: string) => {
    const cleanPin = (codeOverride ?? inviteCode).trim().toUpperCase();
    if (!cleanPin) {
      setError("Please enter a Game PIN");
      return;
    }
    setJoining(true);
    setError(null);
    try {
      const { quiz } = await joinLiveQuizByCode(cleanPin, nickname);
      toast.success(`Joined "${quiz.title}"!`);
      if (quiz.phase === "completed" || quiz.status === "completed") {
        navigate(`/live-quiz/${quiz.id}/final`);
      } else if (quiz.phase === "lobby" || quiz.status === "waiting") {
        navigate(`/live-quiz/${quiz.id}/lobby`);
      } else {
        navigate(`/live-quiz/${quiz.id}/play`);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to join quiz";
      setError(msg);
      toast.error(msg);
    } finally {
      setJoining(false);
    }
  };

  const handleRematch = async (quizId: string) => {
    setRematchingId(quizId);
    try {
      const cloned = await duplicateLiveQuizRoom(quizId);
      toast.success(`Rematch lobby created! PIN: ${cloned.invite_code}`);
      navigate(`/live-quiz/${cloned.id}/lobby`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not duplicate quiz");
    } finally {
      setRematchingId(null);
    }
  };

  const openRoom = (room: LiveQuizRoom) => {
    if (room.phase === "completed" || room.status === "completed") {
      navigate(`/live-quiz/${room.id}/final`);
    } else if (room.phase === "lobby" || room.status === "waiting") {
      navigate(`/live-quiz/${room.id}/lobby`);
    } else {
      navigate(`/live-quiz/${room.id}/play`);
    }
  };

  const renderRoomCard = (room: LiveQuizRoom, isOwner: boolean) => {
    const isCompleted = room.phase === "completed" || room.status === "completed";
    const isLive =
      !isCompleted && room.phase !== "lobby" && room.status !== "waiting";

    return (
      <Card
        key={room.id}
        className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:border-primary/50 transition-colors"
      >
        <div className="space-y-1 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="font-bold text-base truncate">{room.title}</h3>
            <Badge variant="outline" className="font-mono text-xs">
              PIN: {room.invite_code}
            </Badge>
            {isLive && (
              <Badge className="bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 border-emerald-500/30">
                <Radio className="w-3 h-3 mr-1 animate-pulse" /> Live Now
              </Badge>
            )}
            {isCompleted && <Badge variant="secondary">Completed</Badge>}
            {!isLive && !isCompleted && (
              <Badge className="bg-indigo-500/15 text-indigo-600 dark:text-indigo-300 border-indigo-500/30">
                In Lobby
              </Badge>
            )}
          </div>
          <p className="text-xs text-muted-foreground flex flex-wrap items-center gap-2">
            <span>{room.subject || "General STEM"}</span>
            <span>• {room.questions_count} Questions</span>
            <span>• {room.time_per_question}s timer</span>
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {isOwner && isCompleted && (
            <Button
              size="sm"
              variant="outline"
              disabled={rematchingId === room.id}
              onClick={() => handleRematch(room.id)}
            >
              <RotateCw
                className={`w-3.5 h-3.5 mr-1 ${
                  rematchingId === room.id ? "animate-spin" : ""
                }`}
              />
              Rematch
            </Button>
          )}
          <Button size="sm" onClick={() => openRoom(room)}>
            {isCompleted ? (
              <>
                <BarChart3 className="w-3.5 h-3.5 mr-1.5" /> Podium & Report
              </>
            ) : (
              <>
                <Play className="w-3.5 h-3.5 mr-1.5 fill-current" />{" "}
                {isOwner ? "Enter Room" : "Join"}
              </>
            )}
          </Button>
        </div>
      </Card>
    );
  };

  return (
    <div className="min-h-screen bg-background py-6 sm:py-8 px-4">
      <div className="max-w-5xl mx-auto space-y-6">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <Button
              variant="ghost"
              size="icon"
              onClick={() => navigate("/dashboard")}
            >
              <ArrowLeft className="w-5 h-5" />
            </Button>
            <div>
              <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight flex items-center gap-2">
                <Trophy className="w-7 h-7 text-amber-500" />
                Live Quiz Arena
              </h1>
              <p className="text-xs sm:text-sm text-muted-foreground">
                Synchronized multiplayer Kahoot-style competitions with text, sound clips & speed streaks
              </p>
            </div>
          </div>

          <Button
            size="lg"
            onClick={() => navigate("/live-quiz/create")}
            className="bg-gradient-to-r from-indigo-600 to-purple-600 hover:from-indigo-700 hover:to-purple-700 text-white font-bold shadow-md"
          >
            <Plus className="w-4 h-4 mr-2" /> Host New Live Quiz
          </Button>
        </div>

        {/* Kahoot Join Hero Card */}
        <Card className="p-6 sm:p-8 bg-gradient-to-br from-indigo-950 via-slate-900 to-purple-950 text-white border-primary/30 shadow-xl">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 items-center">
            <div className="space-y-3">
              <Badge className="bg-amber-400/20 text-amber-300 border-amber-400/40">
                <Sparkles className="w-3.5 h-3.5 mr-1" /> Instant PIN Join
              </Badge>
              <h2 className="text-2xl sm:text-3xl font-extrabold">
                Got a Game PIN? Jump right in!
              </h2>
              <p className="text-sm text-slate-300">
                Compete simultaneously with synchronized server timers, live response charts, streak bonuses, audio sound questions, and final champion podiums.
              </p>
              <div className="flex flex-wrap gap-3 text-xs text-indigo-200 pt-1">
                <span className="inline-flex items-center gap-1">
                  <Headphones className="w-3.5 h-3.5" /> Audio & Text Quizzes
                </span>
                <span className="inline-flex items-center gap-1">
                  <Users className="w-3.5 h-3.5" /> Live Standings
                </span>
                <span className="inline-flex items-center gap-1">
                  <Crown className="w-3.5 h-3.5" /> Podium & Analytics
                </span>
              </div>
            </div>

            <div className="bg-white/10 backdrop-blur-md rounded-2xl p-5 border border-white/15 space-y-3">
              <div className="space-y-1.5">
                <Label className="text-xs uppercase tracking-wider text-indigo-200">
                  6-Character Game PIN
                </Label>
                <Input
                  value={inviteCode}
                  onChange={(e) => {
                    setInviteCode(e.target.value.toUpperCase());
                    setError(null);
                  }}
                  placeholder="ENTER PIN"
                  maxLength={8}
                  className="bg-slate-950/60 border-white/25 text-white text-center font-mono text-2xl font-black tracking-[0.25em] h-12 uppercase placeholder:text-slate-500"
                  onKeyDown={(e) => {
                    if (e.key === "Enter") handleJoin();
                  }}
                />
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs uppercase tracking-wider text-indigo-200">
                  Display Nickname (optional)
                </Label>
                <Input
                  value={nickname}
                  onChange={(e) => setNickname(e.target.value)}
                  placeholder="Defaults to your profile name"
                  className="bg-slate-950/60 border-white/25 text-white placeholder:text-slate-500"
                  onKeyDown={(e) => {
                    if (e.key === "Enter") handleJoin();
                  }}
                />
              </div>

              {error && (
                <p className="text-xs text-rose-300 font-medium">{error}</p>
              )}

              <Button
                size="lg"
                disabled={joining || !inviteCode.trim()}
                onClick={() => handleJoin()}
                className="w-full font-bold bg-amber-400 hover:bg-amber-300 text-slate-950"
              >
                {joining ? (
                  <>
                    <Loader2 className="w-4 h-4 mr-2 animate-spin" /> Connecting...
                  </>
                ) : (
                  <>
                    Enter Game <ArrowRight className="w-4 h-4 ml-2" />
                  </>
                )}
              </Button>
            </div>
          </div>
        </Card>

        {/* Room Discovery & History Tabs */}
        <Tabs defaultValue="public" className="space-y-4">
          <TabsList className="grid w-full grid-cols-3 max-w-md">
            <TabsTrigger value="public">
              Open Rooms ({publicRooms.length})
            </TabsTrigger>
            <TabsTrigger value="hosted">
              Hosted ({hostedRooms.length})
            </TabsTrigger>
            <TabsTrigger value="joined">
              Joined ({joinedRooms.length})
            </TabsTrigger>
          </TabsList>

          <TabsContent value="public" className="space-y-3">
            {loading ? (
              <Card className="p-8 text-center text-sm text-muted-foreground">
                <Loader2 className="w-6 h-6 animate-spin mx-auto mb-2" />
                Loading active rooms...
              </Card>
            ) : publicRooms.length === 0 ? (
              <Card className="p-8 text-center space-y-2 text-muted-foreground">
                <Sparkles className="w-8 h-8 mx-auto opacity-50" />
                <p className="font-semibold text-foreground">No live public lobbies right now</p>
                <p className="text-xs">
                  Create a quiz room to invite classmates, or enter a Game PIN above.
                </p>
              </Card>
            ) : (
              publicRooms.map((r) => renderRoomCard(r, false))
            )}
          </TabsContent>

          <TabsContent value="hosted" className="space-y-3">
            {hostedRooms.length === 0 ? (
              <Card className="p-8 text-center space-y-2 text-muted-foreground">
                <p className="font-semibold text-foreground">You haven&apos;t hosted any quizzes yet</p>
                <Button size="sm" onClick={() => navigate("/live-quiz/create")}>
                  Host Your First Live Quiz
                </Button>
              </Card>
            ) : (
              hostedRooms.map((r) => renderRoomCard(r, true))
            )}
          </TabsContent>

          <TabsContent value="joined" className="space-y-3">
            {joinedRooms.length === 0 ? (
              <Card className="p-8 text-center text-sm text-muted-foreground">
                Quizzes you join will appear here for quick rematch & report access.
              </Card>
            ) : (
              joinedRooms.map((r) => renderRoomCard(r, false))
            )}
          </TabsContent>
        </Tabs>
      </div>
    </div>
  );
};
