import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { BarChart3, Lock, Users } from "lucide-react";
import type { ArenaQuestionDistribution } from "@/types/clinicalArena";

interface ArenaDistributionChartProps {
  options: string[];
  distribution: ArenaQuestionDistribution | null;
  correctIndex?: number | null;
  answerRevealed: boolean;
}

const OPTION_LETTERS = ["A", "B", "C", "D", "E", "F"];
const BAR_COLORS = [
  "bg-rose-500",
  "bg-sky-500",
  "bg-amber-500",
  "bg-emerald-500",
  "bg-violet-500",
  "bg-cyan-500",
];

export function ArenaDistributionChart({
  options,
  distribution,
  correctIndex,
  answerRevealed,
}: ArenaDistributionChartProps) {
  if (!distribution) return null;

  const pendingCount = Math.max(
    0,
    distribution.total_participants - distribution.submitted_count
  );
  const completionPct =
    distribution.total_participants > 0
      ? Math.round((distribution.submitted_count / distribution.total_participants) * 100)
      : 0;

  return (
    <Card className="p-4 glass-card border-border/70 space-y-3">
      {/* Live Participant Activity Indicator */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-2 font-bold text-foreground">
          <Users className="w-4 h-4 text-primary" />
          <span>Candidate Activity</span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="outline" className="text-[10px] border-emerald-500/40 text-emerald-400">
            {distribution.submitted_count} Answered ({completionPct}%)
          </Badge>
          <Badge variant="outline" className="text-[10px]">
            {pendingCount} Remaining
          </Badge>
        </div>
      </div>

      {!distribution.can_view_chart ? (
        <div className="p-3 rounded-lg bg-secondary/40 border border-border/40 text-xs text-muted-foreground flex items-center gap-2">
          <Lock className="w-4 h-4 text-amber-400 shrink-0" />
          <span>
            Answer distribution chart is protected until you submit your own answer or the host reveals results.
          </span>
        </div>
      ) : options.length > 0 ? (
        <div className="space-y-2 pt-1">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
            <BarChart3 className="w-4 h-4 text-accent" />
            <span>Live Response Distribution</span>
          </div>
          {options.map((opt, idx) => {
            const bucket = distribution.distribution.find((d) => d.option_index === idx);
            const count = bucket?.count ?? 0;
            const pct = bucket?.percentage ?? 0;
            const isCorrectOpt = answerRevealed && correctIndex === idx;

            return (
              <div key={idx} className="space-y-1 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate font-medium text-foreground">
                    <strong className="mr-1.5">{OPTION_LETTERS[idx] || idx + 1}.</strong>
                    {opt}
                    {isCorrectOpt && (
                      <Badge className="ml-2 bg-emerald-500/20 text-emerald-400 border-emerald-500/40 text-[9px]">
                        CORRECT
                      </Badge>
                    )}
                  </span>
                  <span className="font-mono text-[11px] text-muted-foreground shrink-0">
                    {count} ({pct}%)
                  </span>
                </div>
                <div className="h-2.5 w-full rounded-full bg-secondary overflow-hidden">
                  <div
                    className={`h-full transition-all duration-500 ${
                      isCorrectOpt
                        ? "bg-emerald-500"
                        : BAR_COLORS[idx % BAR_COLORS.length]
                    }`}
                    style={{ width: `${Math.max(pct, count > 0 ? 4 : 0)}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      ) : null}
    </Card>
  );
}
