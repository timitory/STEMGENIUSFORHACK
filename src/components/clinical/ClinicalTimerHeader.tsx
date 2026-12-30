import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { formatHMS } from "@/lib/challengeArenaUtils";
import { ArrowLeft, CheckCircle2, Clock, Lock, ShieldCheck } from "lucide-react";

interface ClinicalTimerHeaderProps {
  title: string;
  mode: string;
  currentIndex: number;
  totalStations: number;
  stationRemainingSeconds: number;
  examRemainingSeconds: number;
  allowRevisit: boolean;
  allowEarlySubmit?: boolean;
  isSubmitting?: boolean;
  onExit: () => void;
  onFinishExam: () => void;
}

export function ClinicalTimerHeader({
  title,
  mode,
  currentIndex,
  totalStations,
  stationRemainingSeconds,
  examRemainingSeconds,
  allowRevisit,
  allowEarlySubmit = true,
  isSubmitting = false,
  onExit,
  onFinishExam,
}: ClinicalTimerHeaderProps) {
  const progressPct = totalStations > 0 ? Math.round(((currentIndex + 1) / totalStations) * 100) : 0;
  const isStationCritical = stationRemainingSeconds <= 10;
  const isExamCritical = examRemainingSeconds <= 30;

  return (
    <div className="sticky top-0 z-30 border-b border-border/60 bg-background/95 backdrop-blur-md">
      <div className="mx-auto max-w-7xl px-2.5 sm:px-6 py-2.5 sm:py-3 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0 max-w-full">
            <Button variant="ghost" size="sm" onClick={onExit} className="h-8 px-2 text-xs gap-1 shrink-0">
              <ArrowLeft className="h-3.5 w-3.5" />
              <span className="hidden xs:inline">Exit</span>
            </Button>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5">
                <h1 className="text-xs sm:text-base font-bold text-foreground truncate max-w-[180px] sm:max-w-none">{title}</h1>
                <Badge variant="outline" className="text-[10px] uppercase tracking-wider shrink-0">
                  {mode.replace("_", " ")}
                </Badge>
                {!allowRevisit && (
                  <Badge className="bg-amber-500/15 text-amber-300 border-amber-500/30 text-[10px] gap-1 hidden sm:inline-flex">
                    <Lock className="h-2.5 w-2.5" />
                    Strict Mode
                  </Badge>
                )}
              </div>
              <p className="text-[11px] text-muted-foreground">
                Station {currentIndex + 1} of {totalStations}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 sm:gap-3 w-full sm:w-auto justify-between sm:justify-end">
            <div className="flex items-center gap-1.5">
              <div
                className={`flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] sm:text-xs font-mono font-bold ${
                  isStationCritical
                    ? "border-destructive/60 bg-destructive/15 text-destructive animate-pulse"
                    : "border-primary/40 bg-primary/10 text-primary"
                }`}
                title="Current station timer"
              >
                <Clock className="h-3 w-3 sm:h-3.5 sm:w-3.5" />
                <span>{formatHMS(stationRemainingSeconds)}</span>
              </div>

              <div
                className={`flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] sm:text-xs font-mono font-semibold ${
                  isExamCritical
                    ? "border-destructive/50 bg-destructive/10 text-destructive"
                    : "border-border bg-card text-foreground"
                }`}
                title="Total exam time remaining (server-authoritative)"
              >
                <ShieldCheck className="h-3 w-3 sm:h-3.5 sm:w-3.5 text-emerald-400" />
                <span>Tot {formatHMS(examRemainingSeconds)}</span>
              </div>
            </div>

            {allowEarlySubmit && (
              <Button
                size="sm"
                onClick={onFinishExam}
                disabled={isSubmitting}
                className="h-8 text-xs gap-1 bg-emerald-600 hover:bg-emerald-500 text-white"
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                {isSubmitting ? "Submitting..." : "Finish"}
              </Button>
            )}
          </div>
        </div>

        <Progress value={progressPct} className="h-1.5" />
      </div>
    </div>
  );
}
