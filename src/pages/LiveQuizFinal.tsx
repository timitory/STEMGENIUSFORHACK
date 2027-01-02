import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Loader2, AlertCircle } from "lucide-react";
import { LiveQuizResultsPodium } from "@/components/liveQuiz/LiveQuizResultsPodium";
import {
  duplicateLiveQuizRoom,
  fetchLiveQuizSessionReport,
  type LiveQuizSessionReport,
} from "@/lib/liveQuizService";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";

export const LiveQuizFinal: React.FC = () => {
  const navigate = useNavigate();
  const { quizId } = useParams<{ quizId: string }>();
  const [report, setReport] = useState<LiveQuizSessionReport | null>(null);
  const [userId, setUserId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [rematchLoading, setRematchLoading] = useState(false);

  useEffect(() => {
    let active = true;
    const load = async () => {
      if (!quizId) {
        setError("Quiz ID is missing");
        setLoading(false);
        return;
      }
      try {
        const [{ data: authData }, rep] = await Promise.all([
          supabase.auth.getUser(),
          fetchLiveQuizSessionReport(quizId),
        ]);
        if (!active) return;
        setUserId(authData.user?.id ?? null);
        setReport(rep);
      } catch (err) {
        if (active) {
          setError(err instanceof Error ? err.message : "Failed to load quiz results");
        }
      } finally {
        if (active) setLoading(false);
      }
    };
    load();
    return () => {
      active = false;
    };
  }, [quizId]);

  const handleRematch = async () => {
    if (!quizId) return;
    setRematchLoading(true);
    try {
      const cloned = await duplicateLiveQuizRoom(quizId);
      toast.success(`Rematch lobby ready! PIN: ${cloned.invite_code}`);
      navigate(`/live-quiz/${cloned.id}/lobby`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to launch rematch");
    } finally {
      setRematchLoading(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <Loader2 className="w-8 h-8 animate-spin text-primary" />
      </div>
    );
  }

  if (error || !report) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background p-4">
        <Card className="max-w-md w-full p-6 text-center space-y-4">
          <AlertCircle className="w-10 h-10 text-destructive mx-auto" />
          <p className="text-sm text-muted-foreground">{error || "Report unavailable"}</p>
          <Button onClick={() => navigate("/live-quiz")}>Back to Live Quiz Hub</Button>
        </Card>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background">
      <LiveQuizResultsPodium
        report={report}
        currentUserId={userId}
        onRematch={report.is_host ? handleRematch : undefined}
        rematchLoading={rematchLoading}
        onBackToHub={() => navigate("/live-quiz")}
      />
    </div>
  );
};
