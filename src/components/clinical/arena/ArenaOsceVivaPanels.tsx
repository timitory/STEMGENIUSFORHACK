import { useEffect, useState } from "react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import {
  CheckCircle2,
  ClipboardCheck,
  Loader2,
  Mic,
  MicOff,
  Save,
  Sparkles,
  Volume2,
} from "lucide-react";
import { toast } from "sonner";
import { VoiceConversationBar } from "@/components/clinical/VoiceConversationBar";
import { speakClinicalText } from "@/lib/clinicalLabService";
import {
  fetchArenaCandidateAnswersForHost,
  requestAiVivaAdvisory,
  requestParticipantMic,
  submitArenaOsceGrade,
  submitArenaVivaEntry,
} from "@/lib/clinicalArenaService";
import { clinicalArenaAudio } from "@/lib/clinicalArenaAudio";
import type {
  ArenaOsceAssessment,
  ArenaParticipant,
  ArenaRoom,
  ArenaStation,
  ArenaVivaAssessment,
} from "@/types/clinicalArena";

interface ArenaOscePanelProps {
  room: ArenaRoom;
  station: ArenaStation;
  participants: ArenaParticipant[];
  currentUserId: string;
  isHost: boolean;
  assessments: ArenaOsceAssessment[];
  onSubmittedCandidateResponse: (summary: string, checkedSteps: string[]) => Promise<void>;
  onGradeSaved: () => void;
}

export function ArenaOscePanel({
  room,
  station,
  participants,
  currentUserId,
  isHost,
  assessments,
  onSubmittedCandidateResponse,
  onGradeSaved,
}: ArenaOscePanelProps) {
  const candidates = participants.filter((p) => p.user_id !== room.host_id && !p.is_removed);
  const [selectedCandidateId, setSelectedCandidateId] = useState<string>(candidates[0]?.user_id || "");
  const [candidateNotes, setCandidateNotes] = useState("");
  const [checkedSteps, setCheckedSteps] = useState<string[]>([]);
  const [savingCandidate, setSavingCandidate] = useState(false);

  // Examiner state
  const rubrics =
    station.rubrics && station.rubrics.length > 0
      ? station.rubrics
      : [
          { id: "r1", category: "Introduction & Communication", criterion_text: "Greets patient, confirms identity, explains examination clearly", max_marks: 2, is_critical_safety: false },
          { id: "r2", category: "Clinical Examination", criterion_text: "Performs structured systematic assessment accurately", max_marks: 4, is_critical_safety: false },
          { id: "r3", category: "Patient Safety & Diagnosis", criterion_text: "Recognizes key clinical findings and safe management priorities", max_marks: 4, is_critical_safety: true },
        ];

  const [itemMarks, setItemMarks] = useState<Record<string, number>>(() =>
    Object.fromEntries(rubrics.map((r) => [r.id, r.max_marks]))
  );
  const [globalRating, setGlobalRating] =
    useState<ArenaOsceAssessment["global_rating"]>("clear_pass");
  const [criticalFail, setCriticalFail] = useState(false);
  const [examinerComments, setExaminerComments] = useState("");
  const [savingGrade, setSavingGrade] = useState(false);
  const [candidateSubmission, setCandidateSubmission] = useState<{
    text?: string;
    checked_steps?: string[];
  } | null>(null);

  useEffect(() => {
    if (!isHost || !selectedCandidateId) {
      setCandidateSubmission(null);
      return;
    }
    let active = true;
    void fetchArenaCandidateAnswersForHost(room.id).then((rows) => {
      if (!active) return;
      const match = rows.find(
        (r) => r.user_id === selectedCandidateId && r.station_id === station.id
      );
      setCandidateSubmission((match?.response_payload as any) || null);
    });
    return () => {
      active = false;
    };
  }, [isHost, room.id, station.id, selectedCandidateId, assessments.length]);

  useEffect(() => {
    if (!selectedCandidateId && candidates[0]) {
      setSelectedCandidateId(candidates[0].user_id);
    }
  }, [candidates, selectedCandidateId]);

  useEffect(() => {
    const existing = assessments.find(
      (a) => a.station_id === station.id && a.candidate_user_id === selectedCandidateId
    );
    if (existing) {
      const m: Record<string, number> = {};
      existing.checklist_scores.forEach((c) => {
        m[c.rubric_id] = c.awarded;
      });
      setItemMarks((prev) => ({ ...prev, ...m }));
      setGlobalRating(existing.global_rating || "clear_pass");
      setCriticalFail(Boolean(existing.critical_fail));
      setExaminerComments(existing.examiner_comments || "");
    }
  }, [assessments, selectedCandidateId, station.id]);

  const maxTotal = rubrics.reduce((acc, r) => acc + Number(r.max_marks), 0);
  const computedTotal = criticalFail
    ? 0
    : rubrics.reduce((acc, r) => acc + Math.max(0, Math.min(Number(r.max_marks), Number(itemMarks[r.id] || 0))), 0);

  const myAssessment = assessments.find(
    (a) => a.station_id === station.id && a.candidate_user_id === currentUserId
  );

  const handleSaveGrade = async () => {
    if (!selectedCandidateId) {
      toast.error("Select a candidate to grade");
      return;
    }
    setSavingGrade(true);
    try {
      await submitArenaOsceGrade({
        roomId: room.id,
        stationId: station.id,
        candidateUserId: selectedCandidateId,
        checklistScores: rubrics.map((r) => {
          const val = Number(itemMarks[r.id] || 0);
          return {
            rubric_id: r.id,
            criterion_text: r.criterion_text,
            awarded: val,
            max_marks: Number(r.max_marks),
            met: val >= Number(r.max_marks) * 0.5,
          };
        }),
        globalRating,
        criticalFail,
        totalMarks: computedTotal,
        maxMarks: maxTotal,
        comments: examinerComments,
      });
      toast.success("OSCE rubric grade saved & leaderboard updated!");
      onGradeSaved();
    } catch (err: any) {
      toast.error(err.message || "Failed to save OSCE grade");
    } finally {
      setSavingGrade(false);
    }
  };

  return (
    <div className="space-y-4">
      <Card className="p-4 sm:p-5 glass-card border-emerald-500/30 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Badge className="bg-emerald-500/20 text-emerald-400 border-emerald-500/40 text-[10px]">
            OSCE CLINICAL STATION
          </Badge>
          <span className="text-xs text-muted-foreground font-mono">Max {maxTotal} marks</span>
        </div>
        <h3 className="text-base sm:text-lg font-bold text-foreground">{station.title}</h3>
        {station.candidate_instructions && (
          <div className="p-3 rounded-lg bg-emerald-500/10 border border-emerald-500/25 text-xs leading-relaxed">
            <strong className="text-emerald-400 block mb-1">Candidate Instructions:</strong>
            {station.candidate_instructions}
          </div>
        )}
        <p className="text-sm font-semibold text-foreground">{station.question_prompt}</p>
      </Card>

      {!isHost ? (
        <Card className="p-4 sm:p-5 glass-card border-border/70 space-y-4">
          <div className="space-y-2">
            <p className="text-xs font-bold text-foreground flex items-center gap-1.5">
              <ClipboardCheck className="w-4 h-4 text-primary" />
              Structured Candidate Actions &amp; Clinical Formulation
            </p>
            <div className="space-y-1.5">
              {rubrics.map((r) => {
                const checked = checkedSteps.includes(r.id);
                return (
                  <label
                    key={r.id}
                    className={`flex items-start gap-2.5 p-2.5 rounded-lg border text-xs cursor-pointer ${
                      checked ? "bg-primary/10 border-primary/40" : "bg-secondary/30 border-border/40"
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() =>
                        setCheckedSteps((prev) =>
                          checked ? prev.filter((x) => x !== r.id) : [...prev, r.id]
                        )
                      }
                      className="mt-0.5"
                    />
                    <span>
                      <strong className="text-foreground">{r.category}:</strong> {r.criterion_text}
                    </span>
                  </label>
                );
              })}
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-muted-foreground">
              Examination Findings, Differential Diagnosis &amp; Management Plan
            </label>
            <Textarea
              value={candidateNotes}
              onChange={(e) => setCandidateNotes(e.target.value)}
              placeholder="Document your structured clinical findings, primary diagnosis, investigations, and immediate management..."
              className="min-h-[110px] text-xs"
            />
          </div>

          <Button
            size="sm"
            disabled={savingCandidate}
            onClick={async () => {
              setSavingCandidate(true);
              try {
                await onSubmittedCandidateResponse(candidateNotes, checkedSteps);
              } finally {
                setSavingCandidate(false);
              }
            }}
            className="gap-1.5"
          >
            {savingCandidate ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
            Submit Clinical Station Response
          </Button>

          {myAssessment && (
            <div className="p-3 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-xs">
              <strong>Examiner Grade Recorded:</strong> {myAssessment.total_marks}/{myAssessment.max_marks} (
              {myAssessment.global_rating.replace("_", " ")})
              {myAssessment.examiner_comments ? ` — ${myAssessment.examiner_comments}` : ""}
            </div>
          )}
        </Card>
      ) : (
        <Card className="p-4 sm:p-5 glass-card border-primary/30 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="text-sm font-bold text-foreground flex items-center gap-1.5">
              <ClipboardCheck className="w-4 h-4 text-primary" />
              Examiner Live OSCE Rubric Evaluation
            </h4>
            <select
              value={selectedCandidateId}
              onChange={(e) => setSelectedCandidateId(e.target.value)}
              className="h-8 rounded-md border bg-background px-2.5 text-xs"
            >
              {candidates.length === 0 ? (
                <option value="">No candidates yet</option>
              ) : (
                candidates.map((c) => (
                  <option key={c.user_id} value={c.user_id}>
                    {c.display_name} ({c.score} pts)
                  </option>
                ))
              )}
            </select>
          </div>

          <div className="p-3 rounded-lg bg-background/60 border border-border/60 text-xs space-y-1.5">
            <strong className="text-foreground block">Candidate Submitted Clinical Notes &amp; Checklist</strong>
            {candidateSubmission?.text ? (
              <>
                <p className="whitespace-pre-wrap text-foreground/90">{candidateSubmission.text}</p>
                {Array.isArray(candidateSubmission.checked_steps) && candidateSubmission.checked_steps.length > 0 && (
                  <p className="text-[11px] text-emerald-400">
                    Self-checked steps: {candidateSubmission.checked_steps.length}/{rubrics.length}
                  </p>
                )}
              </>
            ) : (
              <p className="text-muted-foreground italic">
                Candidate has not submitted written OSCE notes yet (observe live performance &amp; grade rubric below).
              </p>
            )}
          </div>

          <div className="space-y-2">
            {rubrics.map((r) => (
              <div
                key={r.id}
                className="p-3 rounded-lg bg-secondary/40 border border-border/50 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
              >
                <div>
                  <span className="font-bold text-foreground">{r.category}: </span>
                  <span className="text-muted-foreground">{r.criterion_text}</span>
                  {r.is_critical_safety && (
                    <Badge variant="destructive" className="ml-2 text-[9px]">
                      CRITICAL SAFETY
                    </Badge>
                  )}
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <Input
                    type="number"
                    min={0}
                    max={Number(r.max_marks)}
                    step="0.5"
                    value={itemMarks[r.id] ?? 0}
                    onChange={(e) =>
                      setItemMarks((prev) => ({
                        ...prev,
                        [r.id]: Number(e.target.value),
                      }))
                    }
                    className="w-16 h-7 text-xs font-mono"
                  />
                  <span className="text-muted-foreground">/ {r.max_marks}</span>
                </div>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div>
              <label className="font-semibold text-muted-foreground block mb-1">Global Rating</label>
              <select
                value={globalRating}
                onChange={(e) => setGlobalRating(e.target.value as ArenaOsceAssessment["global_rating"])}
                className="w-full h-9 rounded-md border bg-background px-2.5 text-xs"
              >
                <option value="distinction">Distinction</option>
                <option value="clear_pass">Clear Pass</option>
                <option value="borderline_pass">Borderline Pass</option>
                <option value="borderline_fail">Borderline Fail</option>
                <option value="clear_fail">Clear Fail</option>
              </select>
            </div>
            <div className="flex items-center justify-between p-2.5 rounded-lg border border-destructive/30 bg-destructive/5 mt-4 sm:mt-5">
              <span className="font-semibold text-destructive">Critical Fail Flag</span>
              <Switch checked={criticalFail} onCheckedChange={setCriticalFail} />
            </div>
          </div>

          <Textarea
            value={examinerComments}
            onChange={(e) => setExaminerComments(e.target.value)}
            placeholder="Examiner constructive feedback for candidate..."
            className="text-xs min-h-[60px]"
          />

          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-primary">
              Total Awarded: {computedTotal} / {maxTotal} marks
            </span>
            <Button size="sm" disabled={savingGrade || !selectedCandidateId} onClick={() => void handleSaveGrade()} className="gap-1.5">
              {savingGrade ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
              Save OSCE Assessment
            </Button>
          </div>
        </Card>
      )}
    </div>
  );
}

interface ArenaVivaPanelProps {
  room: ArenaRoom;
  station: ArenaStation;
  participants: ArenaParticipant[];
  currentUserId: string;
  isHost: boolean;
  assessments: ArenaVivaAssessment[];
  onRefresh: () => void;
  onSetSpeaker: (userId: string | null, openDiscussion?: boolean) => void;
}

export function ArenaVivaPanel({
  room,
  station,
  participants,
  currentUserId,
  isHost,
  assessments,
  onRefresh,
  onSetSpeaker,
}: ArenaVivaPanelProps) {
  const candidates = participants.filter((p) => p.user_id !== room.host_id && !p.is_removed);
  const myParticipant = participants.find((p) => p.user_id === currentUserId);
  const isMyTurnToSpeak =
    isHost || room.allow_open_discussion || room.active_speaker_id === currentUserId || Boolean(myParticipant?.mic_approved);

  const [selectedCandidateId, setSelectedCandidateId] = useState<string>(
    room.active_speaker_id || candidates[0]?.user_id || ""
  );
  const [followUpText, setFollowUpText] = useState("");
  const [examinerFeedback, setExaminerFeedback] = useState("");
  const [rubricScores, setRubricScores] = useState({
    knowledge_accuracy: 2,
    completeness: 1.5,
    clinical_reasoning: 2,
    communication: 1.5,
    relevance: 2,
  });
  const [aiAdvisory, setAiAdvisory] = useState<Record<string, unknown> | null>(null);
  const [runningAi, setRunningAi] = useState(false);
  const [savingGrade, setSavingGrade] = useState(false);
  const [sendingVoice, setSendingVoice] = useState(false);

  useEffect(() => {
    if (room.active_speaker_id) {
      setSelectedCandidateId(room.active_speaker_id);
    } else if (!selectedCandidateId && candidates[0]) {
      setSelectedCandidateId(candidates[0].user_id);
    }
  }, [room.active_speaker_id, candidates, selectedCandidateId]);

  const activeEntry = assessments.find(
    (v) => v.station_id === station.id && v.candidate_user_id === (isHost ? selectedCandidateId : currentUserId)
  );

  const readQuestionOutLoud = async () => {
    clinicalArenaAudio.setDucked(true);
    try {
      await speakClinicalText(`${station.question_prompt}. ${activeEntry?.follow_up_prompt || ""}`, "emma");
    } finally {
      clinicalArenaAudio.setDucked(false);
    }
  };

  const handleCandidateSubmitViva = async (text: string) => {
    if (!text.trim()) return;
    setSendingVoice(true);
    try {
      const mergedTranscript = activeEntry?.transcript_text
        ? `${activeEntry.transcript_text}\n${text.trim()}`
        : text.trim();
      await submitArenaVivaEntry({
        roomId: room.id,
        stationId: station.id,
        candidateUserId: currentUserId,
        responseMode: "hybrid",
        transcript: mergedTranscript,
        maxMarks: station.max_marks || 10,
      });
      toast.success("Viva oral/text response submitted!");
      onRefresh();
    } catch (err: any) {
      toast.error(err.message || "Could not submit Viva response");
    } finally {
      setSendingVoice(false);
    }
  };

  const handleRunAiAdvisory = async () => {
    if (!selectedCandidateId) return;
    setRunningAi(true);
    try {
      const adv = await requestAiVivaAdvisory({
        roomId: room.id,
        stationId: station.id,
        candidateUserId: selectedCandidateId,
        transcript: activeEntry?.transcript_text || "",
      });
      setAiAdvisory(adv);
      if (adv?.rubric_scores) {
        setRubricScores({
          knowledge_accuracy: Number(adv.rubric_scores.knowledge_accuracy ?? 1),
          completeness: Number(adv.rubric_scores.completeness ?? 1),
          clinical_reasoning: Number(adv.rubric_scores.clinical_reasoning ?? 1),
          communication: Number(adv.rubric_scores.communication ?? 1),
          relevance: Number(adv.rubric_scores.relevance ?? 1),
        });
      }
      if (adv?.advisory_feedback) setExaminerFeedback(adv.advisory_feedback);
      if (adv?.suggested_follow_up) setFollowUpText(adv.suggested_follow_up);
      toast.success("AI advisory analysis ready — review and adjust before saving.");
    } catch (err: any) {
      toast.error(err.message || "AI advisory unavailable");
    } finally {
      setRunningAi(false);
    }
  };

  const totalVivaScore = Math.min(
    Number(station.max_marks || 10),
    Object.values(rubricScores).reduce((a, b) => a + Number(b || 0), 0)
  );

  const handleSaveVivaGrade = async () => {
    if (!selectedCandidateId) return;
    setSavingGrade(true);
    try {
      await submitArenaVivaEntry({
        roomId: room.id,
        stationId: station.id,
        candidateUserId: selectedCandidateId,
        rubricScores,
        totalScore: Number(totalVivaScore.toFixed(1)),
        maxMarks: Number(station.max_marks || 10),
        feedback: examinerFeedback,
        followUp: followUpText,
        aiAdvisory: aiAdvisory,
      });
      toast.success("Viva score & feedback recorded!");
      onRefresh();
    } catch (err: any) {
      toast.error(err.message || "Failed to save Viva score");
    } finally {
      setSavingGrade(false);
    }
  };

  const activeSpeaker = participants.find((p) => p.user_id === room.active_speaker_id);

  return (
    <div className="space-y-4">
      <Card className="p-4 sm:p-5 glass-card border-amber-500/30 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <Badge className="bg-amber-500/20 text-amber-400 border-amber-500/40 text-[10px]">
              VIVA VOCE ORAL EXAMINATION
            </Badge>
            <Badge variant="outline" className="text-[10px] capitalize">
              Mode: {room.viva_participation_mode.replace("_", " ")}
            </Badge>
          </div>
          <Button size="sm" variant="outline" onClick={() => void readQuestionOutLoud()} className="h-7 text-xs gap-1">
            <Volume2 className="w-3.5 h-3.5" /> Read Question Aloud
          </Button>
        </div>

        <p className="text-sm sm:text-base font-bold text-foreground">{station.question_prompt}</p>
        {activeEntry?.follow_up_prompt && (
          <div className="p-3 rounded-lg bg-amber-500/10 border border-amber-500/30 text-xs">
            <strong className="text-amber-400">Examiner Follow-Up: </strong>
            {activeEntry.follow_up_prompt}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs pt-2 border-t border-border/40">
          <span>
            Active Speaker:{" "}
            <strong className="text-primary">
              {room.allow_open_discussion
                ? "Open Discussion Enabled"
                : activeSpeaker
                ? activeSpeaker.display_name
                : "Awaiting Host Selection"}
            </strong>
          </span>

          {!isHost && (
            <Button
              size="sm"
              variant={myParticipant?.mic_requested ? "default" : "outline"}
              onClick={() => void requestParticipantMic(room.id, currentUserId, !myParticipant?.mic_requested)}
              className="h-7 text-xs gap-1"
            >
              {myParticipant?.mic_requested ? <Mic className="w-3.5 h-3.5" /> : <MicOff className="w-3.5 h-3.5" />}
              {myParticipant?.mic_approved
                ? "Speaking Approved"
                : myParticipant?.mic_requested
                ? "Volunteered (Waiting)"
                : "Volunteer / Request Mic"}
            </Button>
          )}
        </div>
      </Card>

      {!isHost ? (
        <Card className="p-4 sm:p-5 glass-card border-border/70 space-y-3">
          {!isMyTurnToSpeak && (
            <div className="p-3 rounded-lg bg-secondary/50 border border-border/50 text-xs text-muted-foreground">
              Microphone speaking turn is currently assigned to another candidate. You can still volunteer above or prepare a text response if permitted.
            </div>
          )}

          {activeEntry?.transcript_text && (
            <div className="p-3 rounded-lg bg-primary/10 border border-primary/20 text-xs space-y-1">
              <strong className="text-primary block">Your Submitted Viva Response:</strong>
              <p className="whitespace-pre-wrap text-foreground/90">{activeEntry.transcript_text}</p>
            </div>
          )}

          <VoiceConversationBar
            placeholder="Use microphone for continuous voice dictation or type your viva answer..."
            disabled={!isMyTurnToSpeak && room.viva_participation_mode !== "private_individual"}
            isSending={sendingVoice}
            onSend={handleCandidateSubmitViva}
          />

          {activeEntry?.status === "graded" && (
            <div className="p-3 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-xs">
              <strong>Examiner Grade:</strong> {activeEntry.total_score}/{activeEntry.max_marks}
              {activeEntry.examiner_feedback ? ` — ${activeEntry.examiner_feedback}` : ""}
            </div>
          )}
        </Card>
      ) : (
        <Card className="p-4 sm:p-5 glass-card border-primary/30 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="text-sm font-bold text-foreground">Examiner Viva Selection &amp; Rubric Scoring</h4>
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={selectedCandidateId}
                onChange={(e) => setSelectedCandidateId(e.target.value)}
                className="h-8 rounded-md border bg-background px-2 text-xs"
              >
                {candidates.map((c) => (
                  <option key={c.user_id} value={c.user_id}>
                    {c.display_name} {c.mic_requested ? "✋" : ""} ({c.score} pts)
                  </option>
                ))}
              </select>
              <Button
                size="sm"
                variant="outline"
                onClick={() => selectedCandidateId && onSetSpeaker(selectedCandidateId)}
                className="h-8 text-xs gap-1"
              >
                <Mic className="w-3.5 h-3.5 text-emerald-400" /> Call to Speak
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  if (candidates.length === 0) return;
                  const pick = candidates[Math.floor(Math.random() * candidates.length)];
                  setSelectedCandidateId(pick.user_id);
                  onSetSpeaker(pick.user_id);
                }}
                className="h-8 text-xs"
              >
                Random Pick
              </Button>
              <Button
                size="sm"
                variant={room.allow_open_discussion ? "default" : "outline"}
                onClick={() => onSetSpeaker(null, !room.allow_open_discussion)}
                className="h-8 text-xs"
              >
                {room.allow_open_discussion ? "Open Mic: ON" : "Allow Open Discussion"}
              </Button>
            </div>
          </div>

          <div className="p-3 rounded-lg bg-secondary/40 border border-border/50 text-xs space-y-2">
            <div className="flex items-center justify-between">
              <strong className="text-foreground">Candidate Response Transcript</strong>
              <Button
                size="sm"
                variant="outline"
                disabled={runningAi || !activeEntry?.transcript_text}
                onClick={() => void handleRunAiAdvisory()}
                className="h-7 text-[11px] gap-1 border-accent/40 text-accent"
              >
                {runningAi ? <Loader2 className="w-3 h-3 animate-spin" /> : <Sparkles className="w-3 h-3" />}
                AI Rubric Advisor
              </Button>
            </div>
            <p className="text-muted-foreground whitespace-pre-wrap">
              {activeEntry?.transcript_text || "No response submitted yet from this candidate."}
            </p>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-xs">
            {(
              [
                ["knowledge_accuracy", "Knowledge (0-2)"],
                ["completeness", "Completeness (0-2)"],
                ["clinical_reasoning", "Reasoning (0-2)"],
                ["communication", "Communication (0-2)"],
                ["relevance", "Relevance (0-2)"],
              ] as const
            ).map(([k, label]) => (
              <div key={k} className="space-y-1">
                <label className="text-[10px] text-muted-foreground block">{label}</label>
                <Input
                  type="number"
                  min={0}
                  max={2}
                  step="0.5"
                  value={rubricScores[k]}
                  onChange={(e) =>
                    setRubricScores((prev) => ({
                      ...prev,
                      [k]: Math.max(0, Math.min(2, Number(e.target.value))),
                    }))
                  }
                  className="h-8 text-xs font-mono"
                />
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <Input
              value={followUpText}
              onChange={(e) => setFollowUpText(e.target.value)}
              placeholder="Optional follow-up question prompt..."
              className="h-9 text-xs"
            />
            <Input
              value={examinerFeedback}
              onChange={(e) => setExaminerFeedback(e.target.value)}
              placeholder="Examiner feedback..."
              className="h-9 text-xs"
            />
          </div>

          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-amber-400">
              Viva Total: {totalVivaScore.toFixed(1)} / {station.max_marks || 10} (Examiner holds final authority)
            </span>
            <Button size="sm" disabled={savingGrade || !selectedCandidateId} onClick={() => void handleSaveVivaGrade()} className="gap-1.5">
              {savingGrade ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
              Record Examiner Grade
            </Button>
          </div>
        </Card>
      )}
    </div>
  );
}
