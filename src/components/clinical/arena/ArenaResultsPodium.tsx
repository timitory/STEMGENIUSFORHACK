import { useState } from "react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Award,
  BarChart3,
  BookOpen,
  CheckCircle2,
  Clock,
  Download,
  Loader2,
  Medal,
  Printer,
  RotateCcw,
  Trophy,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import { exportArenaReportCsv, publishArenaToMockBank } from "@/lib/clinicalArenaService";
import type { ArenaSessionReport } from "@/types/clinicalArena";

interface ArenaResultsPodiumProps {
  report: ArenaSessionReport;
  currentUserId: string;
  onBackToArena: () => void;
}

export function ArenaResultsPodium({
  report,
  currentUserId,
  onBackToArena,
}: ArenaResultsPodiumProps) {
  const room = report.room;
  const is_host = Boolean(report.is_host);
  const leaderboard = Array.isArray(report.leaderboard) ? report.leaderboard : [];
  const question_stats = Array.isArray(report.question_stats) ? report.question_stats : [];
  const stations = Array.isArray(report.stations) ? report.stations : [];
  const my_answers = Array.isArray(report.my_answers) ? report.my_answers : [];
  const osce_assessments = Array.isArray(report.osce_assessments) ? report.osce_assessments : [];
  const viva_assessments = Array.isArray(report.viva_assessments) ? report.viva_assessments : [];

  const [publishingBank, setPublishingBank] = useState(false);
  const [publishedBankId, setPublishedBankId] = useState<string | null>(room.template_id || null);

  const handlePublishToBank = async () => {
    setPublishingBank(true);
    try {
      const res = await publishArenaToMockBank(room.id);
      setPublishedBankId(res.template_id);
      toast.success(`"${res.title}" added to Mock Examination Centre Bank for solo & group practice!`);
    } catch (err: any) {
      toast.error(err.message || "Could not add quiz to Mock Examination Centre");
    } finally {
      setPublishingBank(false);
    }
  };

  const top3 = leaderboard.slice(0, 3);
  const myRank = leaderboard.findIndex((p) => p.user_id === currentUserId) + 1;
  const myEntry = leaderboard.find((p) => p.user_id === currentUserId);

  const avgScore =
    leaderboard.length > 0
      ? Math.round(leaderboard.reduce((acc, p) => acc + Number(p.score || 0), 0) / leaderboard.length)
      : 0;
  const avgAccuracy =
    leaderboard.length > 0
      ? Math.round(leaderboard.reduce((acc, p) => acc + Number(p.percentage || 0), 0) / leaderboard.length)
      : 0;
  const highestScore = leaderboard[0]?.score ?? 0;

  return (
    <div className="max-w-6xl w-full mx-auto px-3 sm:px-6 py-6 sm:py-8 space-y-6">
      {/* Header & Exports */}
      <Card className="p-6 glass-card border-primary/30 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <Badge className="bg-emerald-500/20 text-emerald-400 border-emerald-500/40 text-[10px]">
              EXAMINATION COMPLETED
            </Badge>
            <Badge variant="outline" className="text-[10px] uppercase">
              {room.arena_mode.replace("_", " ")} • {room.room_code}
            </Badge>
          </div>
          <h1 className="text-2xl sm:text-3xl font-black text-foreground">{room.title} — Results &amp; Analytics</h1>
          <p className="text-xs text-muted-foreground">
            {leaderboard.length} Ranked Candidate(s) • {stations.length} Station(s)
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {is_host && (
            <>
              <Button
                size="sm"
                variant={publishedBankId ? "secondary" : "default"}
                disabled={publishingBank || Boolean(publishedBankId)}
                onClick={() => void handlePublishToBank()}
                className="gap-1.5 text-xs"
              >
                {publishingBank ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <BookOpen className="w-3.5 h-3.5" />
                )}
                {publishedBankId ? "Added to Mock Exam Bank" : "Add to Mock Exam Bank"}
              </Button>
              <Button size="sm" variant="outline" onClick={() => exportArenaReportCsv(report)} className="gap-1.5 text-xs">
                <Download className="w-3.5 h-3.5" /> Export CSV
              </Button>
              <Button size="sm" variant="outline" onClick={() => window.print()} className="gap-1.5 text-xs">
                <Printer className="w-3.5 h-3.5" /> Print / PDF
              </Button>
            </>
          )}
          <Button size="sm" onClick={onBackToArena} className="gap-1.5 text-xs">
            <RotateCcw className="w-3.5 h-3.5" /> Back to Clinical Arena
          </Button>
        </div>
      </Card>

      {/* Top-3 Podium Presentation */}
      {top3.length > 0 && room.leaderboard_mode !== "none" && (
        <Card className="p-6 sm:p-8 glass-card border-amber-500/30 bg-gradient-to-b from-amber-500/10 via-background to-background space-y-6">
          <div className="text-center space-y-1">
            <Trophy className="w-9 h-9 text-amber-400 mx-auto" />
            <h2 className="text-xl font-black text-foreground">Top 3 Podium Champions</h2>
            <p className="text-xs text-muted-foreground">Ranked by Total Score → Accuracy → Fastest Response Time</p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 items-end max-w-3xl mx-auto">
            {/* 2nd Place */}
            {top3[1] && (
              <div className="order-2 sm:order-1 p-5 rounded-2xl bg-slate-800/70 border border-slate-400/40 text-center space-y-1.5">
                <Medal className="w-7 h-7 text-slate-300 mx-auto" />
                <span className="text-[10px] font-bold uppercase text-slate-300">2nd Position</span>
                <p className="font-bold text-sm text-foreground truncate">{top3[1].display_name}</p>
                <p className="text-2xl font-black text-slate-200">{Number(top3[1].score).toLocaleString()} pts</p>
                <p className="text-[11px] text-muted-foreground">{top3[1].percentage}% accuracy</p>
              </div>
            )}

            {/* 1st Place */}
            {top3[0] && (
              <div className="order-1 sm:order-2 p-6 sm:py-8 rounded-2xl bg-amber-500/15 border-2 border-amber-400/60 text-center space-y-2 shadow-xl">
                <Trophy className="w-10 h-10 text-amber-400 mx-auto" />
                <span className="text-[11px] font-extrabold uppercase text-amber-300">1st Position Champion</span>
                <p className="font-black text-base text-foreground truncate">{top3[0].display_name}</p>
                <p className="text-3xl font-black text-amber-400">{Number(top3[0].score).toLocaleString()} pts</p>
                <p className="text-xs text-muted-foreground">{top3[0].percentage}% accuracy</p>
              </div>
            )}

            {/* 3rd Place */}
            {top3[2] && (
              <div className="order-3 p-4 rounded-2xl bg-orange-950/40 border border-orange-500/40 text-center space-y-1">
                <Award className="w-6 h-6 text-orange-400 mx-auto" />
                <span className="text-[10px] font-bold uppercase text-orange-300">3rd Position</span>
                <p className="font-bold text-sm text-foreground truncate">{top3[2].display_name}</p>
                <p className="text-xl font-black text-orange-300">{Number(top3[2].score).toLocaleString()} pts</p>
                <p className="text-[11px] text-muted-foreground">{top3[2].percentage}% accuracy</p>
              </div>
            )}
          </div>
        </Card>
      )}

      {/* Personal Candidate Scorecard */}
      {myEntry && (
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
          <Card className="p-4 glass-card border-primary/30">
            <span className="text-[10px] uppercase text-muted-foreground font-semibold">Your Position</span>
            <p className="text-2xl font-black text-primary mt-0.5">#{myRank || "-"}</p>
          </Card>
          <Card className="p-4 glass-card border-border/60">
            <span className="text-[10px] uppercase text-muted-foreground font-semibold">Your Score</span>
            <p className="text-2xl font-black text-foreground mt-0.5">{Number(myEntry.score).toLocaleString()}</p>
          </Card>
          <Card className="p-4 glass-card border-border/60">
            <span className="text-[10px] uppercase text-muted-foreground font-semibold">Accuracy</span>
            <p className="text-2xl font-black text-emerald-400 mt-0.5">{myEntry.percentage}%</p>
          </Card>
          <Card className="p-4 glass-card border-border/60">
            <span className="text-[10px] uppercase text-muted-foreground font-semibold">Correct / Wrong</span>
            <p className="text-2xl font-black text-foreground mt-0.5">
              {myEntry.correct_count}/{myEntry.incorrect_count}
            </p>
          </Card>
          <Card className="p-4 glass-card border-border/60">
            <span className="text-[10px] uppercase text-muted-foreground font-semibold">Avg Speed</span>
            <p className="text-2xl font-black text-accent mt-0.5">
              {(
                (myEntry.total_response_time_ms || 0) /
                Math.max(1, myEntry.correct_count + myEntry.incorrect_count) /
                1000
              ).toFixed(1)}
              s
            </p>
          </Card>
        </div>
      )}

      {/* Host Summary Metrics */}
      {is_host && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <Card className="p-4 glass-card border-border/60">
            <span className="text-[10px] uppercase text-muted-foreground font-semibold">Total Candidates</span>
            <p className="text-2xl font-black text-foreground mt-0.5">{leaderboard.length}</p>
          </Card>
          <Card className="p-4 glass-card border-border/60">
            <span className="text-[10px] uppercase text-muted-foreground font-semibold">Mean Score</span>
            <p className="text-2xl font-black text-primary mt-0.5">{avgScore} pts</p>
          </Card>
          <Card className="p-4 glass-card border-border/60">
            <span className="text-[10px] uppercase text-muted-foreground font-semibold">Highest Score</span>
            <p className="text-2xl font-black text-emerald-400 mt-0.5">{highestScore} pts</p>
          </Card>
          <Card className="p-4 glass-card border-border/60">
            <span className="text-[10px] uppercase text-muted-foreground font-semibold">Cohort Accuracy</span>
            <p className="text-2xl font-black text-accent mt-0.5">{avgAccuracy}%</p>
          </Card>
        </div>
      )}

      {/* Full Ranked Leaderboard */}
      {room.leaderboard_mode !== "none" && (
        <Card className="p-5 glass-card border-border/60 space-y-3">
          <h3 className="text-sm font-bold text-foreground flex items-center gap-2">
            <BarChart3 className="w-4 h-4 text-primary" />
            Final Examination Standings
          </h3>
          <div className="divide-y divide-border/40">
            {leaderboard.map((p, idx) => (
              <div key={p.user_id} className="py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-3">
                  <span className="w-7 text-center font-mono font-bold text-muted-foreground">#{idx + 1}</span>
                  <span className="font-bold text-foreground">
                    {p.display_name}
                    {p.user_id === currentUserId && " (You)"}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  <span className="text-muted-foreground">
                    {p.correct_count} ✓ / {p.incorrect_count} ✗
                  </span>
                  <Badge variant="outline" className="text-[10px] font-mono">
                    {p.percentage}%
                  </Badge>
                  <span className="font-black text-primary w-20 text-right">{Number(p.score).toLocaleString()} pts</span>
                </div>
              </div>
            ))}
          </div>
        </Card>
      )}

      {/* Station-by-Station Review & Host Question Analytics */}
      <Card className="p-5 glass-card border-border/60 space-y-4">
        <h3 className="text-sm font-bold text-foreground">Question &amp; Station Performance Review</h3>
        <div className="space-y-3">
          {stations.map((st, idx) => {
            const myAns = my_answers.find((a) => a.station_id === st.id) as any;
            const qStat = question_stats.find((q) => q.station_id === st.id);
            const osceGrade = osce_assessments.find((o) => o.station_id === st.id);
            const vivaGrade = viva_assessments.find((v) => v.station_id === st.id);

            return (
              <div key={st.id} className="p-4 rounded-xl bg-secondary/35 border border-border/50 space-y-2 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Badge variant="outline" className="font-mono text-[10px]">
                      Station {idx + 1}
                    </Badge>
                    <span className="font-bold text-foreground">{st.title}</span>
                  </div>
                  {myAns && (
                    <Badge
                      className={`text-[10px] ${
                        myAns.is_correct
                          ? "bg-emerald-500/20 text-emerald-400 border-emerald-500/40"
                          : "bg-destructive/20 text-destructive border-destructive/40"
                      }`}
                    >
                      {myAns.is_correct ? (
                        <CheckCircle2 className="w-3 h-3 mr-1" />
                      ) : (
                        <XCircle className="w-3 h-3 mr-1" />
                      )}
                      {myAns.points_awarded} pts ({(Number(myAns.response_time_ms || 0) / 1000).toFixed(1)}s)
                    </Badge>
                  )}
                  {qStat && (
                    <span className="text-[11px] text-muted-foreground flex items-center gap-1">
                      <Clock className="w-3 h-3" />
                      Cohort Accuracy: <strong>{qStat.accuracy_pct}%</strong> • Avg {(qStat.avg_response_ms / 1000).toFixed(1)}s
                    </span>
                  )}
                </div>

                <p className="text-foreground/90">{st.question_prompt}</p>

                {st.answer_key?.explanation && (room.reveal_answers_mode !== "after_exam" || room.phase === "completed") && (
                  <p className="p-2.5 rounded-lg bg-primary/10 border border-primary/20 text-foreground/90">
                    <strong>Explanation:</strong> {st.answer_key.explanation}
                  </p>
                )}

                {osceGrade && (
                  <p className="p-2.5 rounded-lg bg-emerald-500/10 border border-emerald-500/30">
                    <strong>OSCE Score:</strong> {osceGrade.total_marks}/{osceGrade.max_marks} ({osceGrade.global_rating.replace("_", " ")})
                    {osceGrade.examiner_comments ? ` — ${osceGrade.examiner_comments}` : ""}
                  </p>
                )}

                {vivaGrade && (
                  <p className="p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/30">
                    <strong>Viva Score:</strong> {vivaGrade.total_score}/{vivaGrade.max_marks}
                    {vivaGrade.examiner_feedback ? ` — ${vivaGrade.examiner_feedback}` : ""}
                  </p>
                )}
              </div>
            );
          })}
        </div>
      </Card>
    </div>
  );
}
