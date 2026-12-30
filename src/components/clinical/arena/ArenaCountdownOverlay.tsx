import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Sparkles, Volume2 } from "lucide-react";

interface ArenaCountdownOverlayProps {
  mode: "countdown" | "transition";
  secondsLeft: number;
  title: string;
  arenaModeLabel: string;
  completedStationNumber?: number;
  nextStationNumber?: number;
  reducedMotion?: boolean;
  onUnlockAudio?: () => void;
}

export function ArenaCountdownOverlay({
  mode,
  secondsLeft,
  title,
  arenaModeLabel,
  completedStationNumber = 1,
  nextStationNumber = 2,
  reducedMotion = false,
  onUnlockAudio,
}: ArenaCountdownOverlayProps) {
  const displayNum = Math.max(0, Math.ceil(secondsLeft));
  const label = displayNum === 0 ? "GO!" : String(displayNum);

  return (
    <div
      onClick={onUnlockAudio}
      className="fixed inset-0 z-50 bg-slate-950/95 backdrop-blur-md flex items-center justify-center p-4"
    >
      <Card className="w-full max-w-xl p-8 sm:p-12 glass-card border-primary/40 text-center space-y-6 shadow-2xl">
        <div className="flex items-center justify-center gap-2">
          <Badge className="bg-primary/20 text-primary border-primary/30 uppercase text-[11px] tracking-wider">
            <Sparkles className="w-3.5 h-3.5 mr-1" />
            {arenaModeLabel}
          </Badge>
          {mode === "transition" && (
            <Badge variant="outline" className="border-amber-500/40 text-amber-400 text-[11px]">
              STATION TRANSITION
            </Badge>
          )}
        </div>

        {mode === "countdown" ? (
          <>
            <div className="space-y-2">
              <h2 className="text-xl sm:text-2xl font-extrabold text-foreground">{title}</h2>
              <p className="text-xs sm:text-sm text-muted-foreground">
                All candidates synchronized to server clock — prepare to respond!
              </p>
            </div>
            <div
              className={`w-36 h-36 sm:w-44 sm:h-44 rounded-full mx-auto flex items-center justify-center border-4 ${
                displayNum === 0
                  ? "border-emerald-400 bg-emerald-500/20 text-emerald-300"
                  : "border-primary bg-primary/15 text-primary"
              } ${!reducedMotion ? "animate-pulse" : ""}`}
            >
              <span className="text-6xl sm:text-7xl font-black font-mono tracking-tighter">
                {label}
              </span>
            </div>
          </>
        ) : (
          <>
            <div className="space-y-2">
              <p className="text-xs font-bold uppercase tracking-widest text-emerald-400">
                STATION {String(completedStationNumber).padStart(2, "0")} COMPLETED
              </p>
              <h2 className="text-2xl sm:text-3xl font-black text-foreground">
                PREPARE FOR STATION {String(nextStationNumber).padStart(2, "0")}
              </h2>
              <p className="text-xs sm:text-sm text-muted-foreground">
                Responses saved securely. Moving to the next examination stage shortly.
              </p>
            </div>
            <div className="space-y-2">
              <span className="text-xs uppercase tracking-wider text-muted-foreground block">
                Next Station Starts In
              </span>
              <div
                className={`text-5xl sm:text-6xl font-black font-mono text-accent ${
                  !reducedMotion ? "animate-bounce" : ""
                }`}
              >
                {displayNum}
              </div>
            </div>
          </>
        )}

        <p className="text-[11px] text-muted-foreground flex items-center justify-center gap-1.5">
          <Volume2 className="w-3.5 h-3.5 text-primary" />
          Tap anywhere if your browser muted sound effects
        </p>
      </Card>
    </div>
  );
}
