import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { Header } from "@/components/dashboard/Header";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "sonner";
import {
  evaluateOSCEOrVivaWithAI,
  fetchPublishedTemplates,
  getClinicalErrorMessage,
  recoverClinicalAttempt,
  sendVivaTurn,
  speakClinicalText,
  startClinicalExamAttempt,
  submitClinicalExamAttempt,
} from "@/lib/clinicalLabService";
import { computeRemainingSecondsFromDeadline } from "@/lib/challengeArenaUtils";
import { syncServerTimeOffset } from "@/lib/classroomTiming";
import {
  ClinicalAttemptBundle,
  ClinicalTemplate,
  ConversationTurn,
  UserProfileHeader,
} from "@/types/clinicalLab";
import { ClinicalTimerHeader } from "@/components/clinical/ClinicalTimerHeader";
import { VoiceConversationBar } from "@/components/clinical/VoiceConversationBar";
import { ClinicalAttemptResultsView } from "@/components/clinical/ClinicalAttemptResultsView";
import { ClinicalDisclaimerBanner } from "@/components/clinical/ClinicalDisclaimerBanner";
import { ArrowLeft, Loader2, Mic, Play, Sparkles, Volume2 } from "lucide-react";

export default function VivaVoceSimulator() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const attemptIdParam = searchParams.get("attemptId");

  const [profile, setProfile] = useState<UserProfileHeader | null>(null);
  const [templates, setTemplates] = useState<ClinicalTemplate[]>([]);
  const [loading, setLoading] = useState(true);
  const [starting, setStarting] = useState(false);
  const [sending, setSending] = useState(false);
  const [grading, setGrading] = useState(false);
  const [vivaMode, setVivaMode] = useState<"progressive" | "rapid_fire">("progressive");
  const [autoSpeak, setAutoSpeak] = useState(true);

  const [bundle, setBundle] = useState<ClinicalAttemptBundle | null>(null);
  const [currentIdx, setCurrentIdx] = useState(0);
  const [turnsByStation, setTurnsByStation] = useState<Record<string, ConversationTurn[]>>({});
  const [serverOffsetMs, setServerOffsetMs] = useState(0);
  const [remainingSeconds, setRemainingSeconds] = useState(300);
  const chatEndRef = useRef<HTMLDivElement>(null);

  const hydrate = useCallback((b: ClinicalAttemptBundle, offsetOverride?: number) => {
    setBundle(b);
    setCurrentIdx(b.attempt.current_station_index || 0);
    const map: Record<string, ConversationTurn[]> = {};
    Object.entries(b.responses || {}).forEach(([sid, resp]) => {
      map[sid] = resp.conversation_history || [];
    });
    setTurnsByStation(map);
    setRemainingSeconds(computeRemainingSecondsFromDeadline(b.attempt.expires_at, offsetOverride ?? serverOffsetMs));
  }, [serverOffsetMs]);

  useEffect(() => {
    supabase.auth.getSession().then(async ({ data: { session } }) => {
      if (!session?.user) {
        navigate("/auth");
        return;
      }
      try {
        const [offset, profRes, tplData] = await Promise.all([
          syncServerTimeOffset().catch(() => 0),
          supabase.from("profiles").select("*").eq("id", session.user.id).maybeSingle(),
          fetchPublishedTemplates("viva_voce"),
        ]);
        setServerOffsetMs(offset);
        setProfile(profRes.data);
        setTemplates(tplData);

        if (attemptIdParam) {
          const recovered = await recoverClinicalAttempt(attemptIdParam);
          hydrate(recovered, offset);
        }
      } finally {
        setLoading(false);
      }
    });
  }, [attemptIdParam, hydrate, navigate]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [turnsByStation, currentIdx]);

  useEffect(() => {
    if (!bundle || bundle.attempt.status !== "in_progress") return;
    const t = setInterval(() => {
      setRemainingSeconds(computeRemainingSecondsFromDeadline(bundle.attempt.expires_at, serverOffsetMs));
    }, 1000);
    return () => clearInterval(t);
  }, [bundle, serverOffsetMs]);

  const launchViva = async (tpl: ClinicalTemplate) => {
    try {
      setStarting(true);
      const b = await startClinicalExamAttempt({
        templateId: tpl.id,
        examType: "viva_voce",
        mode: "practice",
      });
      setSearchParams({ attemptId: b.attempt.id });
      hydrate(b);

      // Kick off first oral question automatically
      if (b.stations[0]) {
        const firstTurn = await sendVivaTurn({
          attemptId: b.attempt.id,
          stationId: b.stations[0].id,
          message: "__START_VIVA__",
          vivaMode,
        });
        setTurnsByStation((prev) => ({ ...prev, [b.stations[0].id]: firstTurn.conversation_history }));
        if (autoSpeak && firstTurn.reply) void speakClinicalText(firstTurn.reply, "emma");
      }
    } catch (err: unknown) {
      toast.error(getClinicalErrorMessage(err, "Failed to start Viva Voce"));
    } finally {
      setStarting(false);
    }
  };

  const handleSendAnswer = async (text: string) => {
    if (!bundle || !bundle.stations[currentIdx]) return;
    const st = bundle.stations[currentIdx];
    const currentTurns = turnsByStation[st.id] || [];
    setTurnsByStation((prev) => ({
      ...prev,
      [st.id]: [...currentTurns, { role: "student", text, timestamp: new Date().toISOString() }],
    }));

    try {
      setSending(true);
      const res = await sendVivaTurn({
        attemptId: bundle.attempt.id,
        stationId: st.id,
        message: text,
        vivaMode,
      });
      setTurnsByStation((prev) => ({ ...prev, [st.id]: res.conversation_history }));
      if (autoSpeak && res.reply) void speakClinicalText(res.reply, "emma");
    } catch (err: unknown) {
      toast.error(getClinicalErrorMessage(err, "Examiner error"));
    } finally {
      setSending(false);
    }
  };

  const handleSwitchStation = async (nextIdx: number) => {
    if (!bundle) return;
    setCurrentIdx(nextIdx);
    const st = bundle.stations[nextIdx];
    if (st && (!turnsByStation[st.id] || turnsByStation[st.id].length === 0)) {
      try {
        setSending(true);
        const res = await sendVivaTurn({
          attemptId: bundle.attempt.id,
          stationId: st.id,
          message: "__START_VIVA__",
          vivaMode,
        });
        setTurnsByStation((prev) => ({ ...prev, [st.id]: res.conversation_history }));
      } finally {
        setSending(false);
      }
    }
  };

  const handleFinishViva = async () => {
    if (!bundle || grading) return;
    try {
      setGrading(true);
      for (const st of bundle.stations) {
        if ((turnsByStation[st.id] || []).length > 0) {
          await evaluateOSCEOrVivaWithAI({ attemptId: bundle.attempt.id, stationId: st.id });
        }
      }
      const finalized = await submitClinicalExamAttempt(bundle.attempt.id);
      setBundle(finalized);
      toast.success("Viva Voce graded!");
    } catch (err: unknown) {
      toast.error(getClinicalErrorMessage(err, "Viva grading error"));
    } finally {
      setGrading(false);
    }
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
    const turns = turnsByStation[station.id] || [];

    return (
      <div className="min-h-screen bg-background flex flex-col">
        <ClinicalTimerHeader
          title={bundle.attempt.title}
          mode={vivaMode === "rapid_fire" ? "Rapid-Fire Viva" : "Progressive Viva"}
          currentIndex={currentIdx}
          totalStations={bundle.stations.length}
          stationRemainingSeconds={remainingSeconds}
          examRemainingSeconds={remainingSeconds}
          allowRevisit
          isSubmitting={grading}
          onExit={() => navigate("/clinical-lab")}
          onFinishExam={() => void handleFinishViva()}
        />

        <main className="flex-1 max-w-4xl w-full mx-auto px-4 sm:px-6 py-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-2">
              {bundle.stations.map((s, idx) => (
                <Button
                  key={s.id}
                  size="sm"
                  variant={idx === currentIdx ? "default" : "outline"}
                  onClick={() => void handleSwitchStation(idx)}
                >
                  Topic {idx + 1}: {s.subject}
                </Button>
              ))}
            </div>
            <Button
              size="sm"
              onClick={() => void handleFinishViva()}
              disabled={grading}
              className="bg-emerald-600 hover:bg-emerald-500 text-white gap-1.5"
            >
              {grading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
              End Viva &amp; Grade
            </Button>
          </div>

          <Card className="p-5 space-y-4">
            <div className="border-b border-border/60 pb-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-base font-bold text-foreground">{station.title}</h2>
                <Badge variant="outline">{station.topic || station.subject}</Badge>
              </div>
              <p className="text-xs text-muted-foreground mt-1">{station.candidate_instructions}</p>
            </div>

            <div className="space-y-3 max-h-[380px] overflow-y-auto pr-1">
              {turns.map((turn, idx) => {
                const isStudent = turn.role === "student";
                return (
                  <div key={idx} className={`flex ${isStudent ? "justify-end" : "justify-start"}`}>
                    <div
                      className={`max-w-[92%] sm:max-w-[85%] rounded-2xl px-3.5 sm:px-4 py-2.5 text-xs sm:text-sm break-words ${
                        isStudent
                          ? "bg-primary text-primary-foreground rounded-br-sm"
                          : "bg-amber-500/10 border border-amber-500/30 text-foreground rounded-bl-sm"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-3 mb-1">
                        <span className="text-[10px] font-bold uppercase opacity-75">
                          {isStudent ? "Candidate (You)" : "Senior Viva Examiner"}
                        </span>
                        {!isStudent && (
                          <button type="button" onClick={() => void speakClinicalText(turn.text, "emma")}>
                            <Volume2 className="h-3 w-3 opacity-75" />
                          </button>
                        )}
                      </div>
                      <p>{turn.text}</p>
                    </div>
                  </div>
                );
              })}
              {sending && (
                <div className="text-xs text-muted-foreground flex items-center gap-2">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" /> Examiner is formulating the next question...
                </div>
              )}
              <div ref={chatEndRef} />
            </div>

            <VoiceConversationBar
              placeholder="Answer the examiner orally via microphone or type concisely..."
              isSending={sending || grading}
              autoSpeakReplies={autoSpeak}
              onToggleAutoSpeak={setAutoSpeak}
              onSend={handleSendAnswer}
            />
          </Card>
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background flex flex-col">
      <Header profile={profile} />
      <main className="flex-1 max-w-5xl w-full mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-1">
            <Button variant="ghost" size="sm" onClick={() => navigate("/clinical-lab")} className="h-7 px-2 text-xs text-muted-foreground">
              <ArrowLeft className="h-3.5 w-3.5 mr-1" /> Back to Clinical Lab
            </Button>
            <h1 className="text-2xl sm:text-3xl font-extrabold text-foreground flex items-center gap-2.5">
              <Mic className="h-7 w-7 text-amber-400" />
              Viva Voce Oral Examination
            </h1>
            <p className="text-xs sm:text-sm text-muted-foreground">
              Interactive one-question-at-a-time oral examinations with adaptive follow-up questioning via voice or text.
            </p>
          </div>

          <div className="w-56">
            <Label className="text-xs mb-1 block">Questioning Style</Label>
            <Select value={vivaMode} onValueChange={(v) => setVivaMode(v as "progressive" | "rapid_fire")}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="progressive">Progressive Depth</SelectItem>
                <SelectItem value="rapid_fire">Rapid-Fire Recall</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>

        <ClinicalDisclaimerBanner compact />

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {templates.map((tpl) => (
            <Card key={tpl.id} className="p-5 flex flex-col justify-between gap-4 border-amber-500/30">
              <div className="space-y-2">
                <Badge variant="outline" className="text-[10px]">{tpl.subject}</Badge>
                <h3 className="text-lg font-bold text-foreground">{tpl.title}</h3>
                <p className="text-xs text-muted-foreground leading-relaxed">{tpl.description}</p>
              </div>
              <Button onClick={() => void launchViva(tpl)} disabled={starting} className="gap-1.5">
                {starting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />}
                Start Oral Examination
              </Button>
            </Card>
          ))}
        </div>
      </main>
    </div>
  );
}
