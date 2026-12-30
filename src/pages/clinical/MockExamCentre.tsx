import { useCallback, useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { Header } from "@/components/dashboard/Header";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { toast } from "sonner";
import {
  activateClinicalRoom,
  createClinicalRoom,
  fetchPublicClinicalRooms,
  fetchPublishedTemplates,
  fetchRoomParticipants,
  getClinicalErrorMessage,
  joinClinicalRoomByCode,
  recoverClinicalAttempt,
  saveClinicalStationResponse,
  startClinicalExamAttempt,
  submitClinicalExamAttempt,
} from "@/lib/clinicalLabService";
import { computeRemainingSecondsFromDeadline } from "@/lib/challengeArenaUtils";
import { syncServerTimeOffset } from "@/lib/classroomTiming";
import {
  ClinicalAttemptBundle,
  ClinicalExamMode,
  ClinicalExamParticipant,
  ClinicalExamRoom,
  ClinicalExamType,
  ClinicalTemplate,
  UserProfileHeader,
} from "@/types/clinicalLab";
import { ClinicalTimerHeader } from "@/components/clinical/ClinicalTimerHeader";
import { SpecimenMediaViewer } from "@/components/clinical/SpecimenMediaViewer";
import { StationQuestionInput, StationResponseValue } from "@/components/clinical/StationQuestionInput";
import { ClinicalAttemptResultsView } from "@/components/clinical/ClinicalAttemptResultsView";
import { ClinicalDisclaimerBanner } from "@/components/clinical/ClinicalDisclaimerBanner";
import { ArrowLeft, Copy, Loader2, Play, Trophy, Users } from "lucide-react";

export default function MockExamCentre() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const attemptIdParam = searchParams.get("attemptId");

  const [userId, setUserId] = useState<string | null>(null);
  const [profile, setProfile] = useState<UserProfileHeader | null>(null);
  const [templates, setTemplates] = useState<ClinicalTemplate[]>([]);
  const [publicRooms, setPublicRooms] = useState<ClinicalExamRoom[]>([]);
  const [loading, setLoading] = useState(true);
  const [starting, setStarting] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [examMode, setExamMode] = useState<ClinicalExamMode>("mock_exam");

  // Room state
  const [roomTitle, setRoomTitle] = useState("Friday Anatomy & ECG Circuit Challenge");
  const [roomTemplateId, setRoomTemplateId] = useState("");
  const [roomPublic, setRoomPublic] = useState(true);
  const [joinCode, setJoinCode] = useState("");
  const [activeRoom, setActiveRoom] = useState<ClinicalExamRoom | null>(null);
  const [participants, setParticipants] = useState<ClinicalExamParticipant[]>([]);

  // Active exam runner state
  const [bundle, setBundle] = useState<ClinicalAttemptBundle | null>(null);
  const [currentIdx, setCurrentIdx] = useState(0);
  const [draftResponses, setDraftResponses] = useState<Record<string, StationResponseValue>>({});
  const [serverOffsetMs, setServerOffsetMs] = useState(0);
  const [remainingSeconds, setRemainingSeconds] = useState(360);

  useEffect(() => {
    supabase.auth.getSession().then(async ({ data: { session } }) => {
      if (!session?.user) {
        navigate("/auth");
        return;
      }
      setUserId(session.user.id);
      try {
        const [offset, profRes, allTpls, rooms] = await Promise.all([
          syncServerTimeOffset().catch(() => 0),
          supabase.from("profiles").select("*").eq("id", session.user.id).maybeSingle(),
          fetchPublishedTemplates(),
          fetchPublicClinicalRooms(),
        ]);
        setServerOffsetMs(offset);
        setProfile(profRes.data);
        setTemplates(allTpls);
        if (allTpls[0]) setRoomTemplateId(allTpls[0].id);
        setPublicRooms(rooms);

        if (attemptIdParam) {
          const recovered = await recoverClinicalAttempt(attemptIdParam);
          setBundle(recovered);
          setCurrentIdx(recovered.attempt.current_station_index || 0);
          setRemainingSeconds(computeRemainingSecondsFromDeadline(recovered.attempt.expires_at, offset));
        }
      } finally {
        setLoading(false);
      }
    });
  }, [attemptIdParam, navigate]);

  const launchFromRoom = useCallback(async (room: ClinicalExamRoom) => {
    if (!room.template_id) return;
    const b = await startClinicalExamAttempt({
      templateId: room.template_id,
      roomId: room.id,
      examType: (room.exam_type as ClinicalExamType) || "mock_exam",
      mode: "challenge",
      allowRevisit: false,
    });
    setSearchParams({ attemptId: b.attempt.id });
    setBundle(b);
    setCurrentIdx(0);
    setDraftResponses({});
    setRemainingSeconds(computeRemainingSecondsFromDeadline(b.attempt.expires_at, serverOffsetMs));
  }, [serverOffsetMs, setSearchParams]);

  // Subscribe to Realtime updates when in a room
  useEffect(() => {
    if (!activeRoom) return;
    const channel = supabase
      .channel(`clinical-room-${activeRoom.id}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "clinical_exam_participants", filter: `room_id=eq.${activeRoom.id}` },
        async () => {
          const list = await fetchRoomParticipants(activeRoom.id);
          setParticipants(list);
        }
      )
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "clinical_exam_rooms", filter: `id=eq.${activeRoom.id}` },
        (payload) => {
          const updated = payload.new as ClinicalExamRoom;
          setActiveRoom(updated);
          if (updated.status === "active" && !bundle) {
            void launchFromRoom(updated);
          }
        }
      )
      .subscribe();

    return () => {
      void channel.unsubscribe();
    };
  }, [activeRoom, bundle, launchFromRoom]);

  const handleNextOrSubmit = useCallback(async (nextIdx: number | null) => {
    if (!bundle) return;
    const st = bundle.stations[currentIdx];
    if (st) {
      await saveClinicalStationResponse({
        attemptId: bundle.attempt.id,
        stationId: st.id,
        stationIndex: currentIdx,
        responsePayload: draftResponses[st.id] || {},
        nextStationIndex: nextIdx,
      }).catch(() => {});
    }
    if (nextIdx !== null) {
      setCurrentIdx(nextIdx);
    } else {
      try {
        setSubmitting(true);
        const completed = await submitClinicalExamAttempt(bundle.attempt.id);
        setBundle(completed);
        toast.success("Mock examination submitted!");
      } finally {
        setSubmitting(false);
      }
    }
  }, [bundle, currentIdx, draftResponses]);

  useEffect(() => {
    if (!bundle || bundle.attempt.status !== "in_progress") return;
    const t = setInterval(() => {
      const left = computeRemainingSecondsFromDeadline(bundle.attempt.expires_at, serverOffsetMs);
      setRemainingSeconds(left);
      if (left <= 0 && !submitting) {
        clearInterval(t);
        void handleNextOrSubmit(null);
      }
    }, 1000);
    return () => clearInterval(t);
  }, [bundle, serverOffsetMs, submitting, handleNextOrSubmit]);

  const launchMock = async (tpl: ClinicalTemplate, roomId: string | null = null) => {
    try {
      setStarting(true);
      const b = await startClinicalExamAttempt({
        templateId: tpl.id,
        roomId,
        examType: tpl.exam_type,
        mode: roomId ? "challenge" : examMode,
        allowRevisit: examMode === "practice",
      });
      setSearchParams({ attemptId: b.attempt.id });
      setBundle(b);
      setCurrentIdx(0);
      setDraftResponses({});
      setRemainingSeconds(computeRemainingSecondsFromDeadline(b.attempt.expires_at, serverOffsetMs));
    } catch (err: unknown) {
      toast.error(getClinicalErrorMessage(err, "Could not launch mock exam"));
    } finally {
      setStarting(false);
    }
  };

  const handleCreateRoom = async () => {
    if (!roomTemplateId) {
      toast.error("Select an examination template first");
      return;
    }
    try {
      const room = await createClinicalRoom({
        title: roomTitle,
        templateId: roomTemplateId,
        examType: "mock_exam",
        isPublic: roomPublic,
        stationDurationSeconds: 60,
      });
      const joined = await joinClinicalRoomByCode(room.room_code, profile?.name || "Host");
      setActiveRoom(joined.room);
      setParticipants(joined.participants);
      toast.success(`Room created! Invite code: ${room.room_code}`);
    } catch (err: unknown) {
      toast.error(getClinicalErrorMessage(err, "Failed to create room"));
    }
  };

  const handleJoinRoom = async (codeOverride?: string) => {
    const code = codeOverride || joinCode;
    if (!code.trim()) return;
    try {
      const res = await joinClinicalRoomByCode(code, profile?.name || "Candidate");
      setActiveRoom(res.room);
      setParticipants(res.participants);
      toast.success(`Joined room: ${res.room.title}`);
    } catch (err: unknown) {
      toast.error(getClinicalErrorMessage(err, "Failed to join room"));
    }
  };

  const handleHostStartRoom = async () => {
    if (!activeRoom) return;
    await activateClinicalRoom(activeRoom.id);
    await launchFromRoom(activeRoom);
  };

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    );
  }

  if (bundle && bundle.attempt.status !== "in_progress") {
    return (
      <div className="min-h-screen bg-background">
        <Header profile={profile} />
        <ClinicalAttemptResultsView
          bundle={bundle}
          onRetry={() => {
            setBundle(null);
            setSearchParams({});
          }}
          onBackToLab={() => navigate("/clinical-lab")}
        />
      </div>
    );
  }

  if (bundle && bundle.stations[currentIdx]) {
    const station = bundle.stations[currentIdx];
    const isLast = currentIdx >= bundle.stations.length - 1;
    return (
      <div className="min-h-screen bg-background flex flex-col overflow-x-hidden">
        <ClinicalTimerHeader
          title={bundle.attempt.title}
          mode={bundle.attempt.mode}
          currentIndex={currentIdx}
          totalStations={bundle.stations.length}
          stationRemainingSeconds={remainingSeconds}
          examRemainingSeconds={remainingSeconds}
          allowRevisit={bundle.attempt.allow_revisit}
          isSubmitting={submitting}
          onExit={() => navigate("/clinical-lab")}
          onFinishExam={() => void handleNextOrSubmit(null)}
        />
        <main className="flex-1 max-w-5xl w-full mx-auto px-3 sm:px-6 py-4 sm:py-6 space-y-4 sm:space-y-5">
          <Card className="p-5 sm:p-6 space-y-4">
            <Badge variant="outline">{station.subject} • {station.station_type}</Badge>
            <h2 className="text-lg font-bold text-foreground">{station.title}</h2>
            <SpecimenMediaViewer media={station.media} clinicalData={station.clinical_data} pins={station.pins_or_hotspots} />
            <p className="text-sm font-semibold text-foreground">{station.question_prompt}</p>
            <StationQuestionInput
              station={station}
              value={draftResponses[station.id] || {}}
              onChange={(payload) => setDraftResponses((prev) => ({ ...prev, [station.id]: payload }))}
            />
            <div className="flex justify-between pt-3 border-t border-border/60">
              <Button variant="outline" disabled={currentIdx === 0 || !bundle.attempt.allow_revisit} onClick={() => void handleNextOrSubmit(currentIdx - 1)}>
                Previous
              </Button>
              {!isLast ? (
                <Button onClick={() => void handleNextOrSubmit(currentIdx + 1)}>Save &amp; Next Station</Button>
              ) : (
                <Button onClick={() => void handleNextOrSubmit(null)} disabled={submitting} className="bg-emerald-600 hover:bg-emerald-500 text-white">
                  Submit Formal Mock
                </Button>
              )}
            </div>
          </Card>
        </main>
      </div>
    );
  }

  const mockTemplates = templates.filter((t) => t.exam_type === "mock_exam" || t.total_stations >= 2);

  return (
    <div className="min-h-screen bg-background flex flex-col">
      <Header profile={profile} />
      <main className="flex-1 max-w-6xl w-full mx-auto px-3 sm:px-6 py-4 sm:py-8 space-y-5 sm:space-y-6">
        <div className="space-y-1">
          <Button variant="ghost" size="sm" onClick={() => navigate("/clinical-lab")} className="h-7 px-2 text-xs text-muted-foreground">
            <ArrowLeft className="h-3.5 w-3.5 mr-1" /> Back to Clinical Lab
          </Button>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-foreground flex items-center gap-2.5">
            <Trophy className="h-7 w-7 text-purple-400" />
            Mock Examination Centre &amp; Multiplayer Rooms
          </h1>
          <p className="text-xs sm:text-sm text-muted-foreground">
            Attempt full-length combined practical mock exams or compete live with peers in synchronised examination rooms.
          </p>
        </div>

        <ClinicalDisclaimerBanner compact />

        <Tabs defaultValue="mocks" className="space-y-5">
          <TabsList>
            <TabsTrigger value="mocks" className="gap-1.5">
              <Trophy className="h-4 w-4" /> Full Mock Examinations
            </TabsTrigger>
            <TabsTrigger value="rooms" className="gap-1.5">
              <Users className="h-4 w-4" /> Multiplayer Exam Rooms
            </TabsTrigger>
          </TabsList>

          <TabsContent value="mocks" className="space-y-4">
            <div className="flex items-center gap-3">
              <Label className="text-xs">Mode:</Label>
              <Select value={examMode} onValueChange={(v) => setExamMode(v as ClinicalExamMode)}>
                <SelectTrigger className="w-56"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="mock_exam">Formal Mock Exam (Timed)</SelectItem>
                  <SelectItem value="practice">Practice Mode (Revisit Allowed)</SelectItem>
                  <SelectItem value="institutional">Institutional Assessment</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {mockTemplates.map((tpl) => (
                <Card key={tpl.id} className="p-5 flex flex-col justify-between gap-4 border-purple-500/30">
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5">
                        <Badge variant="outline" className="text-[10px] uppercase">{tpl.exam_type.replace("_", " ")}</Badge>
                        {tpl.created_by && (
                          <Badge className="text-[10px] bg-primary/15 text-primary border-primary/30">
                            Host / Community Quiz
                          </Badge>
                        )}
                      </div>
                      <span className="text-xs font-mono text-muted-foreground">{tpl.total_stations} stations</span>
                    </div>
                    <h3 className="text-base font-bold text-foreground">{tpl.title}</h3>
                    <p className="text-xs text-muted-foreground">{tpl.description}</p>
                  </div>
                  <Button onClick={() => void launchMock(tpl)} disabled={starting} className="gap-1.5">
                    {starting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />}
                    Start Examination
                  </Button>
                </Card>
              ))}
            </div>
          </TabsContent>

          <TabsContent value="rooms" className="space-y-5">
            <Card className="p-4 border-primary/40 bg-primary/10 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="space-y-1">
                <Badge className="bg-primary text-primary-foreground text-[10px]">UPGRADED MULTIPLAYER ENGINE</Badge>
                <p className="text-sm font-bold text-foreground">STEM Genius Clinical Arena is live!</p>
                <p className="text-xs text-muted-foreground">
                  Host Kahoot-style timed Steeplechase, OSCE rubric rooms &amp; live Viva Voce rooms with custom per-question durations, audio cues, and live charts.
                </p>
              </div>
              <Button size="sm" onClick={() => navigate("/clinical-lab/arena")} className="shrink-0">
                Open Clinical Arena
              </Button>
            </Card>
            {activeRoom ? (
              <Card className="p-5 space-y-4 border-primary/40">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <Badge className="mb-1">Room Code: {activeRoom.room_code}</Badge>
                    <h2 className="text-xl font-bold text-foreground">{activeRoom.title}</h2>
                    <p className="text-xs text-muted-foreground">Status: {activeRoom.status.toUpperCase()}</p>
                  </div>
                  <div className="flex gap-2">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        void navigator.clipboard?.writeText(activeRoom.room_code);
                        toast.success("Room code copied!");
                      }}
                    >
                      <Copy className="h-3.5 w-3.5 mr-1.5" /> Copy Code
                    </Button>
                    {activeRoom.host_id === userId && activeRoom.status === "lobby" && (
                      <Button size="sm" onClick={() => void handleHostStartRoom()}>
                        Start Room Exam Now
                      </Button>
                    )}
                  </div>
                </div>

                <div className="space-y-2">
                  <h3 className="text-xs font-bold uppercase text-muted-foreground">
                    Live Participants &amp; Leaderboard ({participants.length})
                  </h3>
                  <div className="divide-y divide-border/50 rounded-xl border border-border/60 bg-card/50">
                    {participants.map((p, idx) => (
                      <div key={p.id} className="p-3 flex items-center justify-between text-xs">
                        <span className="font-semibold text-foreground">
                          #{idx + 1} {p.display_name}
                        </span>
                        <div className="flex items-center gap-2">
                          <Badge variant={p.completed_at ? "default" : "outline"}>
                            {p.completed_at ? `${p.percentage}% (${p.score} pts)` : "Ready"}
                          </Badge>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </Card>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                <Card className="p-5 space-y-4">
                  <h3 className="text-base font-bold text-foreground">Create Multiplayer Practical Room</h3>
                  <div className="space-y-3">
                    <div className="space-y-1">
                      <Label className="text-xs">Room Title</Label>
                      <Input value={roomTitle} onChange={(e) => setRoomTitle(e.target.value)} />
                    </div>
                    <div className="space-y-1">
                      <Label className="text-xs">Examination Circuit</Label>
                      <Select value={roomTemplateId} onValueChange={setRoomTemplateId}>
                        <SelectTrigger><SelectValue /></SelectTrigger>
                        <SelectContent>
                          {mockTemplates.map((t) => (
                            <SelectItem key={t.id} value={t.id}>{t.title}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="flex items-center justify-between">
                      <Label className="text-xs">Public Room Listing</Label>
                      <Switch checked={roomPublic} onCheckedChange={setRoomPublic} />
                    </div>
                    <Button onClick={() => void handleCreateRoom()} className="w-full">
                      Create Room &amp; Get Invite Code
                    </Button>
                  </div>
                </Card>

                <Card className="p-5 space-y-4">
                  <h3 className="text-base font-bold text-foreground">Join Examination Room</h3>
                  <div className="flex gap-2">
                    <Input
                      value={joinCode}
                      onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                      placeholder="Enter 6-char room code..."
                    />
                    <Button onClick={() => void handleJoinRoom()}>Join</Button>
                  </div>

                  {publicRooms.length > 0 && (
                    <div className="space-y-2 pt-2 border-t border-border/60">
                      <p className="text-xs font-semibold text-muted-foreground">Active Public Rooms</p>
                      {publicRooms.map((r) => (
                        <div key={r.id} className="flex items-center justify-between rounded-lg border border-border/60 p-2.5 text-xs">
                          <div>
                            <p className="font-bold text-foreground">{r.title}</p>
                            <p className="text-muted-foreground">Code: {r.room_code}</p>
                          </div>
                          <Button size="sm" variant="outline" onClick={() => void handleJoinRoom(r.room_code)}>
                            Join
                          </Button>
                        </div>
                      ))}
                    </div>
                  )}
                </Card>
              </div>
            )}
          </TabsContent>
        </Tabs>
      </main>
    </div>
  );
}
