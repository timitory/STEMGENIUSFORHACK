import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Loader2, AlertCircle } from "lucide-react";
import { ArenaCountdownOverlay } from "@/components/clinical/arena/ArenaCountdownOverlay";
import { LiveQuizWaitingRoom } from "./LiveQuizWaitingRoom";
import { LiveQuizLivePlayer } from "./LiveQuizLivePlayer";
import { LiveQuizResultsPodium } from "./LiveQuizResultsPodium";
import { useLiveQuizArena } from "@/hooks/useLiveQuizArena";
import { duplicateLiveQuizRoom } from "@/lib/liveQuizService";
import { clinicalArenaAudio } from "@/lib/clinicalArenaAudio";
import { toast } from "sonner";

interface LiveQuizSessionControllerProps {
  quizId: string | undefined;
}

export function LiveQuizSessionController({ quizId }: LiveQuizSessionControllerProps) {
  const navigate = useNavigate();
  const [rematchLoading, setRematchLoading] = useState(false);

  const arena = useLiveQuizArena(quizId);

  const handleExit = async () => {
    await arena.handleLeave();
    navigate("/live-quiz");
  };

  const handleRematch = async () => {
    if (!quizId) return;
    setRematchLoading(true);
    try {
      const cloned = await duplicateLiveQuizRoom(quizId);
      toast.success(`Rematch room created! PIN: ${cloned.invite_code}`);
      navigate(`/live-quiz/${cloned.id}/lobby`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to create rematch");
    } finally {
      setRematchLoading(false);
    }
  };

  if (arena.loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background p-6">
        <div className="text-center space-y-3">
          <Loader2 className="w-10 h-10 animate-spin text-primary mx-auto" />
          <p className="text-sm text-muted-foreground font-medium">
            Connecting to synchronized live quiz room...
          </p>
        </div>
      </div>
    );
  }

  if (arena.error || !arena.quiz) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background p-6">
        <Card className="max-w-md w-full p-6 text-center space-y-4">
          <AlertCircle className="w-10 h-10 text-destructive mx-auto" />
          <h2 className="text-lg font-bold">Unable to Join Live Quiz</h2>
          <p className="text-sm text-muted-foreground">
            {arena.error || "Live quiz room could not be found."}
          </p>
          <Button onClick={() => navigate("/live-quiz")} className="w-full">
            Back to Live Quiz Hub
          </Button>
        </Card>
      </div>
    );
  }

  const { quiz } = arena;

  if (quiz.phase === "completed" || quiz.status === "completed") {
    if (!arena.report) {
      return (
        <div className="min-h-screen flex items-center justify-center bg-background p-6">
          <Loader2 className="w-8 h-8 animate-spin text-primary" />
        </div>
      );
    }
    return (
      <div className="min-h-screen bg-background">
        <LiveQuizResultsPodium
          report={arena.report}
          currentUserId={arena.currentUserId}
          onRematch={arena.isHost ? handleRematch : undefined}
          rematchLoading={rematchLoading}
          onBackToHub={() => navigate("/live-quiz")}
        />
      </div>
    );
  }

  if (quiz.phase === "lobby" || quiz.status === "waiting") {
    return (
      <div className="min-h-screen bg-background">
        <LiveQuizWaitingRoom
          quiz={quiz}
          questions={arena.questions}
          participants={arena.participants}
          currentUserId={arena.currentUserId}
          isHost={arena.isHost}
          isMuted={arena.isMuted}
          onToggleMute={arena.handleToggleMute}
          onToggleReady={arena.handleToggleReady}
          onHostAction={arena.handleHostAction}
          onLeave={handleExit}
        />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background">
      {(quiz.phase === "countdown" || quiz.phase === "transition") && (
        <ArenaCountdownOverlay
          mode={quiz.phase === "countdown" ? "countdown" : "transition"}
          secondsLeft={arena.phaseCountdownSec}
          title={quiz.title}
          arenaModeLabel={quiz.subject || "Live Quiz"}
          completedStationNumber={(quiz.current_question_index ?? 0) + 1}
          nextStationNumber={(quiz.current_question_index ?? 0) + 2}
          reducedMotion={arena.reducedMotion}
          onUnlockAudio={() => clinicalArenaAudio.unlock()}
        />
      )}

      {arena.activeQuestion ? (
        <LiveQuizLivePlayer
          quiz={quiz}
          question={arena.activeQuestion}
          questionIndex={arena.activeQuestionIndex}
          totalQuestions={arena.questions.length}
          participants={arena.participants}
          currentUserId={arena.currentUserId}
          isHost={arena.isHost}
          serverOffsetMs={arena.serverOffsetMs}
          distribution={arena.distribution}
          mySubmittedResult={arena.mySubmittedResult}
          isMuted={arena.isMuted}
          volume={arena.volume}
          reducedMotion={arena.reducedMotion}
          onToggleMute={arena.handleToggleMute}
          onChangeVolume={arena.handleChangeVolume}
          onToggleReducedMotion={arena.onToggleReducedMotion}
          onSubmitAnswer={arena.handleSubmitAnswer}
          onHostAction={arena.handleHostAction}
          onExit={handleExit}
        />
      ) : (
        <div className="min-h-screen flex items-center justify-center p-6">
          <Loader2 className="w-8 h-8 animate-spin text-primary" />
        </div>
      )}
    </div>
  );
}
