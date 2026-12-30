import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { formatHMS } from "@/lib/challengeArenaUtils";
import { ClinicalAttemptBundle } from "@/types/clinicalLab";
import {
  AlertTriangle,
  Award,
  CheckCircle2,
  Clock,
  RefreshCw,
  ShieldCheck,
  XCircle,
  BookOpen,
} from "lucide-react";
import { ClinicalDisclaimerBanner } from "./ClinicalDisclaimerBanner";
import { SpecimenMediaViewer } from "./SpecimenMediaViewer";

interface ClinicalAttemptResultsViewProps {
  bundle: ClinicalAttemptBundle;
  onRetry?: () => void;
  onBackToLab: () => void;
}

export function ClinicalAttemptResultsView({
  bundle,
  onRetry,
  onBackToLab,
}: ClinicalAttemptResultsViewProps) {
  const { attempt, stations, responses, answer_keys } = bundle;
  const pct = Number(attempt.percentage || 0);
  const passed = pct >= 50;
  const topicEntries = Object.entries(attempt.topic_breakdown || {});

  const weakTopics = topicEntries
    .filter(([, val]) => (val.max > 0 ? (val.earned / val.max) * 100 < 60 : false))
    .map(([topic]) => topic);

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-6 space-y-6">
      <ClinicalDisclaimerBanner compact />

      {/* Hero Score Card */}
      <Card className="p-6 glass-card border-primary/30 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Badge className={passed ? "bg-emerald-500/20 text-emerald-300 border-emerald-500/40" : "bg-rose-500/20 text-rose-300 border-rose-500/40"}>
                {passed ? "Passed Benchmark" : "Needs Further Practice"}
              </Badge>
              <Badge variant="outline" className="uppercase text-[10px]">
                {attempt.exam_type.replace("_", " ")} • {attempt.mode.replace("_", " ")}
              </Badge>
            </div>
            <h1 className="text-2xl font-extrabold text-foreground">{attempt.title}</h1>
            <p className="text-xs text-muted-foreground">
              {attempt.subject} {attempt.topic ? `• ${attempt.topic}` : ""}
            </p>
          </div>

          <div className="text-left sm:text-right">
            <p className="text-4xl font-black gradient-text-primary">{pct.toFixed(1)}%</p>
            <p className="text-xs text-muted-foreground">
              {attempt.total_score} / {attempt.max_score} marks
            </p>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="rounded-xl border border-border/60 bg-card/70 p-3">
            <p className="text-[11px] text-muted-foreground flex items-center gap-1">
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" /> Correct / Met
            </p>
            <p className="text-xl font-bold text-foreground mt-1">{attempt.correct_count}</p>
          </div>
          <div className="rounded-xl border border-border/60 bg-card/70 p-3">
            <p className="text-[11px] text-muted-foreground flex items-center gap-1">
              <XCircle className="h-3.5 w-3.5 text-rose-400" /> Incorrect
            </p>
            <p className="text-xl font-bold text-foreground mt-1">{attempt.incorrect_count}</p>
          </div>
          <div className="rounded-xl border border-border/60 bg-card/70 p-3">
            <p className="text-[11px] text-muted-foreground flex items-center gap-1">
              <AlertTriangle className="h-3.5 w-3.5 text-amber-400" /> Unanswered
            </p>
            <p className="text-xl font-bold text-foreground mt-1">{attempt.unanswered_count}</p>
          </div>
          <div className="rounded-xl border border-border/60 bg-card/70 p-3">
            <p className="text-[11px] text-muted-foreground flex items-center gap-1">
              <Clock className="h-3.5 w-3.5 text-primary" /> Time Taken
            </p>
            <p className="text-xl font-bold font-mono text-foreground mt-1">{formatHMS(attempt.time_taken_seconds)}</p>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          {onRetry && (
            <Button onClick={onRetry} className="gap-1.5">
              <RefreshCw className="h-4 w-4" />
              New Practical Session
            </Button>
          )}
          <Button variant="outline" onClick={onBackToLab} className="gap-1.5">
            <Award className="h-4 w-4" />
            Back to Clinical Lab
          </Button>
        </div>
      </Card>

      {/* Topic Performance & Recommendations */}
      {topicEntries.length > 0 && (
        <Card className="p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold text-foreground">Performance by Topic</h2>
            {weakTopics.length > 0 && (
              <Badge variant="outline" className="text-amber-300 border-amber-500/40">
                Focus Areas: {weakTopics.join(", ")}
              </Badge>
            )}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {topicEntries.map(([topic, stat]) => {
              const tPct = stat.max > 0 ? Math.round((stat.earned / stat.max) * 100) : 0;
              return (
                <div key={topic} className="rounded-xl border border-border/60 bg-card/50 p-3 space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-foreground">{topic}</span>
                    <span className="font-mono text-muted-foreground">
                      {stat.earned}/{stat.max} ({tPct}%)
                    </span>
                  </div>
                  <Progress value={tPct} className="h-2" />
                </div>
              );
            })}
          </div>
        </Card>
      )}

      {/* Station-by-Station Review */}
      <div className="space-y-4">
        <h2 className="text-base font-bold text-foreground flex items-center gap-2">
          <BookOpen className="h-4 w-4 text-primary" />
          Station-by-Station Review
        </h2>

        {!attempt.reveal_answers_after ? (
          <Card className="p-5 text-sm text-muted-foreground">
            Detailed answer keys and explanations are restricted by the examination administrator for this formal session.
          </Card>
        ) : (
          stations.map((st, idx) => {
            const resp = responses[st.id];
            const ak = answer_keys?.[st.id];
            const isCorrect = resp?.is_correct;
            const rubricItems = Array.isArray(resp?.rubric_breakdown) ? resp.rubric_breakdown : [];
            const aiFb = (resp?.ai_feedback || {}) as {
              communication_feedback?: string;
              clinical_reasoning_feedback?: string;
              omitted_questions?: string[];
            };
            const payload = (resp?.response_payload || {}) as {
              selectedIndex?: number;
              selectedIndices?: string[];
              selectedLabel?: string;
              selectedDiagnosis?: string;
              text?: string;
              numericValue?: string | number;
              pairs?: Record<string, string>;
              studentSummary?: string;
            };

            return (
              <Card key={st.id} className="p-5 space-y-3 border-border/70">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <Badge variant="outline" className="text-[10px]">Station {idx + 1}</Badge>
                      <span className="text-xs text-muted-foreground">{st.subject} {st.topic ? `• ${st.topic}` : ""}</span>
                    </div>
                    <h3 className="text-base font-bold text-foreground mt-1">{st.title}</h3>
                  </div>

                  <div className="flex items-center gap-2">
                    {resp?.grading_status === "flagged_for_review" && (
                      <Badge className="bg-amber-500/20 text-amber-300 border-amber-500/40 text-[10px]">
                        Flagged for Educator Review
                      </Badge>
                    )}
                    <Badge
                      className={
                        isCorrect
                          ? "bg-emerald-500/20 text-emerald-300 border-emerald-500/40"
                          : "bg-rose-500/20 text-rose-300 border-rose-500/40"
                      }
                    >
                      {resp?.score_awarded ?? 0} / {resp?.max_marks ?? st.max_marks} marks
                    </Badge>
                  </div>
                </div>

                <p className="text-sm text-muted-foreground">{st.question_prompt}</p>

                {(st.media?.length > 0 || st.pins_or_hotspots?.length > 0) && (
                  <SpecimenMediaViewer
                    media={st.media}
                    clinicalData={st.clinical_data}
                    pins={st.pins_or_hotspots}
                    showLabels
                  />
                )}

                {ak && Array.isArray(st.sub_questions) && st.sub_questions.length > 0 ? (
                  <div className="space-y-2">
                    {st.sub_questions.map((sq, sIdx) => {
                      const subRespMap = (
                        resp?.response_payload as {
                          sub_responses?: Record<string, { text?: string; selectedIndex?: number }>;
                        }
                      )?.sub_responses;
                      const userSub = subRespMap?.[sq.id];
                      const ansSub = ak.sub_answers?.find((a) => a.question_id === sq.id);
                      const breakdown = (
                        resp?.rubric_breakdown as unknown as {
                          sub_breakdown?: Array<{ question_id: string; is_correct: boolean; score_awarded: number; max_marks: number }>;
                        }
                      )?.sub_breakdown?.find((b) => b.question_id === sq.id);
                      const subCorrect = breakdown?.is_correct ?? false;

                      return (
                        <div key={sq.id} className="rounded-lg border p-3 text-xs space-y-1.5 bg-card/50">
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-1.5 font-semibold">
                              <Badge variant="outline" className="text-[10px]">
                                Q{sIdx + 1} {sq.pin_label ? `· ${sq.pin_label}` : ""}
                              </Badge>
                              <span>{sq.prompt}</span>
                            </div>
                            <Badge className={subCorrect ? "bg-emerald-500/20 text-emerald-400" : "bg-rose-500/20 text-rose-400"}>
                              {breakdown?.score_awarded ?? 0} / {sq.marks}
                            </Badge>
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            <div className="rounded bg-secondary/40 p-2">
                              <span className="text-[10px] uppercase text-muted-foreground block">Your Response</span>
                              <span>
                                {userSub?.selectedIndex !== undefined && sq.options?.[userSub.selectedIndex]
                                  ? sq.options[userSub.selectedIndex]
                                  : userSub?.text || "No answer"}
                              </span>
                            </div>
                            <div className="rounded bg-emerald-500/10 border border-emerald-500/20 p-2">
                              <span className="text-[10px] uppercase text-emerald-400 block">Verified Answer Key</span>
                              <span className="font-medium">
                                {ansSub?.correct_answer?.text ||
                                  (ansSub?.correct_answer?.selectedIndex !== undefined && sq.options
                                    ? sq.options[ansSub.correct_answer.selectedIndex]
                                    : "-")}
                              </span>
                            </div>
                          </div>
                          {ansSub?.explanation && (
                            <p className="text-[11px] text-muted-foreground italic">{ansSub.explanation}</p>
                          )}
                        </div>
                      );
                    })}
                  </div>
                ) : (ak && (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                    <div className="rounded-lg border border-border/60 bg-secondary/40 p-3 space-y-1">
                      <p className="font-semibold text-muted-foreground uppercase text-[10px]">Your Submission</p>
                      <p className="text-foreground">
                        {payload.selectedIndex !== undefined && Array.isArray(st.options)
                          ? st.options[payload.selectedIndex]
                          : payload.selectedIndices && Array.isArray(st.options)
                          ? payload.selectedIndices.map((i: string) => (st.options as string[])[Number(i)]).join(", ")
                          : payload.selectedLabel ||
                            payload.selectedDiagnosis ||
                            payload.text ||
                            (payload.numericValue !== undefined ? String(payload.numericValue) : null) ||
                            (payload.pairs ? JSON.stringify(payload.pairs) : null) ||
                            payload.studentSummary ||
                            "No response recorded"}
                      </p>
                    </div>

                    <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3 space-y-1">
                      <p className="font-semibold text-emerald-300 uppercase text-[10px]">Verified Answer / Model Standard</p>
                      <p className="text-foreground font-medium">
                        {ak.model_answer ||
                          ak.correct_answer?.text ||
                          ak.correct_answer?.diagnosis ||
                          (ak.correct_answer?.selectedIndex !== undefined && Array.isArray(st.options)
                            ? st.options[ak.correct_answer.selectedIndex]
                            : ak.correct_answer?.numericValue !== undefined
                            ? String(ak.correct_answer.numericValue)
                            : JSON.stringify(ak.correct_answer))}
                      </p>
                    </div>
                  </div>
                ))}

                {ak?.explanation && (
                  <div className="rounded-lg border border-primary/25 bg-primary/5 p-3 text-xs text-foreground/90 leading-relaxed">
                    <span className="font-semibold text-primary">Explanation: </span>
                    {ak.explanation}
                  </div>
                )}

                {/* OSCE / Viva Rubric Breakdown */}
                {rubricItems.length > 0 && (
                  <div className="space-y-2 pt-2 border-t border-border/60">
                    <p className="text-xs font-bold text-foreground flex items-center gap-1.5">
                      <ShieldCheck className="h-3.5 w-3.5 text-primary" />
                      Objective Rubric Criteria Breakdown
                    </p>
                    <div className="space-y-1.5">
                      {rubricItems.map((r, rIdx) => (
                        <div key={r.rubric_id || rIdx} className="rounded-lg border border-border/60 bg-card/60 p-2.5 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                          <div className="space-y-0.5">
                            <div className="flex items-center gap-1.5">
                              <span className="font-semibold text-foreground">{r.category}</span>
                              {r.is_critical_safety && (
                                <Badge variant="destructive" className="text-[9px] px-1.5 py-0">Critical Safety</Badge>
                              )}
                            </div>
                            <p className="text-muted-foreground">{r.criterion_text}</p>
                            <p className="text-[11px] text-primary/90 italic">Evidence: {r.evidence}</p>
                          </div>
                          <Badge variant={r.achieved ? "default" : "outline"} className="shrink-0 font-mono">
                            {r.awarded_marks} / {r.max_marks}
                          </Badge>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Interpretive AI Feedback */}
                {(aiFb.communication_feedback || aiFb.clinical_reasoning_feedback) && (
                  <div className="rounded-lg border border-border/60 bg-secondary/30 p-3 space-y-2 text-xs">
                    <p className="font-semibold text-foreground">AI Examiner Interpretive Feedback</p>
                    {aiFb.communication_feedback && (
                      <p className="text-muted-foreground">
                        <strong className="text-foreground">Communication:</strong> {aiFb.communication_feedback}
                      </p>
                    )}
                    {aiFb.clinical_reasoning_feedback && (
                      <p className="text-muted-foreground">
                        <strong className="text-foreground">Clinical Reasoning:</strong> {aiFb.clinical_reasoning_feedback}
                      </p>
                    )}
                    {Array.isArray(aiFb.omitted_questions) && aiFb.omitted_questions.length > 0 && (
                      <div>
                        <strong className="text-amber-300">Omitted Questions / Areas:</strong>
                        <ul className="list-disc pl-5 text-muted-foreground mt-0.5">
                          {aiFb.omitted_questions.map((q: string, qi: number) => (
                            <li key={qi}>{q}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                )}
              </Card>
            );
          })
        )}
      </div>
    </div>
  );
}
