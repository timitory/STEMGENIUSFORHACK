import { useEffect } from "react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  CheckCircle2,
  Crown,
  Download,
  Flame,
  Home,
  Medal,
  Printer,
  RotateCw,
  Trophy,
  XCircle,
} from "lucide-react";
import {
  exportLiveQuizReportCsv,
  type LiveQuizSessionReport,
} from "@/lib/liveQuizService";
import { clinicalArenaAudio } from "@/lib/clinicalArenaAudio";

interface LiveQuizResultsPodiumProps {
  report: LiveQuizSessionReport;
  currentUserId: string | null;
  onRematch?: () => void;
  rematchLoading?: boolean;
  onBackToHub: () => void;
}

export function LiveQuizResultsPodium({
  report,
  currentUserId,
  onRematch,
  rematchLoading = false,
  onBackToHub,
}: LiveQuizResultsPodiumProps) {
  const { quiz, leaderboard, questions, question_stats, my_answers } = report;
  const first = leaderboard[0];
  const second = leaderboard[1];
  const third = leaderboard[2];
  const myIndex = leaderboard.findIndex((p) => p.user_id === currentUserId);
  const myStanding = myIndex >= 0 ? leaderboard[myIndex] : null;

  useEffect(() => {
    clinicalArenaAudio.playSfx("victory", quiz.audio_settings);
    if (quiz.audio_settings?.music_enabled && quiz.audio_settings?.play_in_leaderboard) {
      clinicalArenaAudio.syncBackgroundMusic(quiz.audio_settings, "leaderboard");
    }
    return () => {
      clinicalArenaAudio.stopMusic();
    };
  }, [quiz.audio_settings]);

  return (
    <div className="max-w-5xl mx-auto px-4 py-6 sm:py-8 space-y-6">
      {/* Header Banner */}
      <Card className="p-6 sm:p-8 bg-gradient-to-br from-amber-500/15 via-orange-500/10 to-purple-500/10 border-amber-500/30 text-center space-y-3">
        <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-amber-500/20 text-amber-600 dark:text-amber-300 text-xs font-bold">
          <Trophy className="w-4 h-4" /> FINAL STANDINGS
        </div>
        <h1 className="text-2xl sm:text-4xl font-black tracking-tight">{quiz.title}</h1>
        <p className="text-sm text-muted-foreground">
          {quiz.subject || "General STEM"} • {questions.length} Question
          {questions.length === 1 ? "" : "s"} • {leaderboard.length} Competitor
          {leaderboard.length === 1 ? "" : "s"}
        </p>

        <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => exportLiveQuizReportCsv(report)}
          >
            <Download className="w-4 h-4 mr-1.5" /> Export CSV
          </Button>
          <Button variant="outline" size="sm" onClick={() => window.print()}>
            <Printer className="w-4 h-4 mr-1.5" /> Print
          </Button>
          {report.is_host && onRematch && (
            <Button
              size="sm"
              disabled={rematchLoading}
              onClick={onRematch}
              className="bg-emerald-600 hover:bg-emerald-700 text-white"
            >
              <RotateCw className={`w-4 h-4 mr-1.5 ${rematchLoading ? "animate-spin" : ""}`} />
              {rematchLoading ? "Creating Rematch..." : "Host Rematch"}
            </Button>
          )}
          <Button size="sm" onClick={onBackToHub}>
            <Home className="w-4 h-4 mr-1.5" /> Live Quiz Hub
          </Button>
        </div>
      </Card>

      {/* Kahoot Top 3 Podium */}
      {leaderboard.length > 0 && (
        <Card className="p-6 sm:p-8">
          <div className="grid grid-cols-3 gap-3 sm:gap-6 items-end max-w-2xl mx-auto">
            {/* 2nd Place */}
            <div className="text-center space-y-2">
              {second ? (
                <>
                  <Medal className="w-7 h-7 mx-auto text-slate-400" />
                  <p className="font-bold text-sm sm:text-base truncate">{second.username}</p>
                  <p className="text-xs font-semibold text-muted-foreground">
                    {second.score} pts
                  </p>
                  <div className="h-24 sm:h-28 rounded-t-xl bg-gradient-to-t from-slate-500 to-slate-300 text-slate-950 font-black text-2xl flex items-center justify-center shadow-inner">
                    2
                  </div>
                </>
              ) : (
                <div className="h-24 rounded-t-xl bg-muted/40" />
              )}
            </div>

            {/* 1st Place */}
            <div className="text-center space-y-2">
              {first && (
                <>
                  <Crown className="w-9 h-9 mx-auto text-amber-500 fill-amber-400" />
                  <p className="font-black text-base sm:text-lg truncate">{first.username}</p>
                  <p className="text-xs font-bold text-amber-600 dark:text-amber-400">
                    {first.score} pts • {first.percentage}%
                  </p>
                  <div className="h-32 sm:h-40 rounded-t-xl bg-gradient-to-t from-amber-600 via-amber-500 to-yellow-300 text-amber-950 font-black text-3xl flex items-center justify-center shadow-lg">
                    1
                  </div>
                </>
              )}
            </div>

            {/* 3rd Place */}
            <div className="text-center space-y-2">
              {third ? (
                <>
                  <Medal className="w-7 h-7 mx-auto text-amber-700" />
                  <p className="font-bold text-sm sm:text-base truncate">{third.username}</p>
                  <p className="text-xs font-semibold text-muted-foreground">
                    {third.score} pts
                  </p>
                  <div className="h-20 rounded-t-xl bg-gradient-to-t from-amber-900 to-amber-600 text-white font-black text-2xl flex items-center justify-center shadow-inner">
                    3
                  </div>
                </>
              ) : (
                <div className="h-20 rounded-t-xl bg-muted/40" />
              )}
            </div>
          </div>
        </Card>
      )}

      {/* Personal Scorecard */}
      {myStanding && (
        <Card className="p-5 border-primary/40 bg-primary/5">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <p className="text-xs uppercase font-bold text-primary">Your Performance</p>
              <h2 className="text-xl font-extrabold">
                Rank #{myIndex + 1} — {myStanding.score} Points
              </h2>
            </div>
            <div className="flex flex-wrap gap-3 text-sm">
              <Badge variant="secondary" className="px-3 py-1">
                Accuracy: {myStanding.percentage}% ({myStanding.correct_count}/{questions.length})
              </Badge>
              <Badge variant="secondary" className="px-3 py-1 gap-1">
                <Flame className="w-3.5 h-3.5 text-orange-500" /> Streak: {myStanding.streak}
              </Badge>
              <Badge variant="secondary" className="px-3 py-1">
                Avg Time:{" "}
                {myStanding.correct_count + myStanding.incorrect_count > 0
                  ? (
                      myStanding.total_response_time_ms /
                      Math.max(1, myStanding.correct_count + myStanding.incorrect_count) /
                      1000
                    ).toFixed(2)
                  : "0.00"}
                s
              </Badge>
            </div>
          </div>
        </Card>
      )}

      {/* Full Leaderboard Table */}
      <Card className="p-5 sm:p-6 space-y-4">
        <h2 className="text-lg font-bold">Full Leaderboard</h2>
        {leaderboard.length === 0 ? (
          <p className="text-sm text-muted-foreground">No player submissions recorded.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b text-left text-xs text-muted-foreground">
                  <th className="py-2 pr-3">Rank</th>
                  <th className="py-2 pr-3">Player</th>
                  <th className="py-2 pr-3 text-right">Score</th>
                  <th className="py-2 pr-3 text-right">Correct</th>
                  <th className="py-2 pr-3 text-right">Accuracy</th>
                  <th className="py-2 text-right">Avg Time</th>
                </tr>
              </thead>
              <tbody>
                {leaderboard.map((p, idx) => {
                  const answered = p.correct_count + p.incorrect_count;
                  const avgSec =
                    answered > 0
                      ? (p.total_response_time_ms / answered / 1000).toFixed(2)
                      : "-";
                  return (
                    <tr
                      key={p.id}
                      className={`border-b last:border-0 ${
                        p.user_id === currentUserId ? "bg-primary/5 font-semibold" : ""
                      }`}
                    >
                      <td className="py-2.5 pr-3 font-bold">#{idx + 1}</td>
                      <td className="py-2.5 pr-3">{p.username}</td>
                      <td className="py-2.5 pr-3 text-right font-bold tabular-nums">{p.score}</td>
                      <td className="py-2.5 pr-3 text-right tabular-nums">
                        {p.correct_count}/{questions.length}
                      </td>
                      <td className="py-2.5 pr-3 text-right tabular-nums">{p.percentage}%</td>
                      <td className="py-2.5 text-right tabular-nums">{avgSec}s</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* Question Breakdown & Review */}
      <Card className="p-5 sm:p-6 space-y-4">
        <h2 className="text-lg font-bold">Question Review & Class Accuracy</h2>
        <div className="space-y-3">
          {questions.map((q, idx) => {
            const stat = question_stats.find((s) => s.question_id === q.id);
            const myAns = my_answers.find((a) => a.question_id === q.id);
            const correctDisplay =
              q.question_format === "short_answer"
                ? (q.accepted_answers ?? []).join(" / ")
                : q.question_format === "multiple_response"
                  ? (q.correct_indices ?? [])
                      .map((i) => q.options?.[i])
                      .filter(Boolean)
                      .join(", ")
                  : q.correct_answer !== null && q.options?.[q.correct_answer]
                    ? q.options[q.correct_answer]
                    : "N/A";

            return (
              <div key={q.id} className="rounded-xl border p-4 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Badge variant="outline">Q{idx + 1}</Badge>
                    {myAns && (
                      myAns.is_correct ? (
                        <Badge className="bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30 gap-1">
                          <CheckCircle2 className="w-3.5 h-3.5" /> +{myAns.points_earned} pts
                        </Badge>
                      ) : (
                        <Badge className="bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30 gap-1">
                          <XCircle className="w-3.5 h-3.5" /> Missed
                        </Badge>
                      )
                    )}
                  </div>
                  {stat && (
                    <span className="text-xs text-muted-foreground">
                      Class Accuracy: <strong>{stat.accuracy_pct}%</strong> ({stat.correct}/{stat.attempts}) • Avg {(stat.avg_response_ms / 1000).toFixed(1)}s
                    </span>
                  )}
                </div>

                <p className="font-semibold text-sm sm:text-base">{q.question_text}</p>
                <p className="text-xs sm:text-sm text-emerald-600 dark:text-emerald-400 font-medium">
                  Correct Answer: {correctDisplay}
                </p>
                {q.explanation && (
                  <p className="text-xs text-muted-foreground bg-muted/50 rounded-lg p-2.5">
                    {q.explanation}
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
