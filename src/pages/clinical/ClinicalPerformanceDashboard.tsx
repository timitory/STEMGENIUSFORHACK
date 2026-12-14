import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { Header } from "@/components/dashboard/Header";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  fetchStudentClinicalAnalytics,
  recoverClinicalAttempt,
} from "@/lib/clinicalLabService";
import { ClinicalAttemptBundle, ClinicalStudentAnalytics, UserProfileHeader } from "@/types/clinicalLab";
import { ClinicalAttemptResultsView } from "@/components/clinical/ClinicalAttemptResultsView";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  CartesianGrid,
} from "recharts";
import { ArrowLeft, Award, BarChart3, Clock, Eye, Loader2, Sparkles, TrendingUp } from "lucide-react";

export default function ClinicalPerformanceDashboard() {
  const navigate = useNavigate();
  const [profile, setProfile] = useState<UserProfileHeader | null>(null);
  const [analytics, setAnalytics] = useState<ClinicalStudentAnalytics | null>(null);
  const [selectedReview, setSelectedReview] = useState<ClinicalAttemptBundle | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    supabase.auth.getSession().then(async ({ data: { session } }) => {
      if (!session?.user) {
        navigate("/auth");
        return;
      }
      try {
        const [profRes, data] = await Promise.all([
          supabase.from("profiles").select("*").eq("id", session.user.id).maybeSingle(),
          fetchStudentClinicalAnalytics(),
        ]);
        setProfile(profRes.data);
        setAnalytics(data);
      } finally {
        setLoading(false);
      }
    });
  }, [navigate]);

  const handleOpenReview = async (attemptId: string) => {
    const bundle = await recoverClinicalAttempt(attemptId);
    setSelectedReview(bundle);
  };

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    );
  }

  if (selectedReview) {
    return (
      <div className="min-h-screen bg-background">
        <Header profile={profile} />
        <ClinicalAttemptResultsView
          bundle={selectedReview}
          onBackToLab={() => setSelectedReview(null)}
        />
      </div>
    );
  }

  const summary = analytics?.summary || {
    total_attempts: 0,
    average_score: 0,
    best_score: 0,
    pass_rate: 0,
    total_time_minutes: 0,
  };
  const weakSubjects = (analytics?.by_subject || []).filter((s) => s.avg_percentage < 65);
  const strongSubjects = (analytics?.by_subject || []).filter((s) => s.avg_percentage >= 75);

  return (
    <div className="min-h-screen bg-background flex flex-col">
      <Header profile={profile} />
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-6">
        <div className="space-y-1">
          <Button variant="ghost" size="sm" onClick={() => navigate("/clinical-lab")} className="h-7 px-2 text-xs text-muted-foreground">
            <ArrowLeft className="h-3.5 w-3.5 mr-1" /> Back to Clinical Lab
          </Button>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-foreground flex items-center gap-2.5">
            <BarChart3 className="h-7 w-7 text-yellow-400" />
            My Clinical Performance &amp; Competency Dashboard
          </h1>
          <p className="text-xs sm:text-sm text-muted-foreground">
            Track examination scores, identify weak practical domains, and revisit completed stations.
          </p>
        </div>

        {/* Summary KPIs */}
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
          <Card className="p-4 glass-card">
            <p className="text-[10px] uppercase text-muted-foreground">Exams Attempted</p>
            <p className="text-2xl font-black text-foreground mt-1">{summary.total_attempts}</p>
          </Card>
          <Card className="p-4 glass-card">
            <p className="text-[10px] uppercase text-muted-foreground">Average Score</p>
            <p className="text-2xl font-black text-primary mt-1">{summary.average_score}%</p>
          </Card>
          <Card className="p-4 glass-card">
            <p className="text-[10px] uppercase text-muted-foreground">Best Score</p>
            <p className="text-2xl font-black text-emerald-400 mt-1">{summary.best_score}%</p>
          </Card>
          <Card className="p-4 glass-card">
            <p className="text-[10px] uppercase text-muted-foreground">Pass Rate</p>
            <p className="text-2xl font-black text-amber-400 mt-1">{summary.pass_rate}%</p>
          </Card>
          <Card className="p-4 glass-card col-span-2 sm:col-span-1">
            <p className="text-[10px] uppercase text-muted-foreground flex items-center gap-1">
              <Clock className="h-3 w-3" /> Practice Time
            </p>
            <p className="text-2xl font-black text-foreground mt-1">{summary.total_time_minutes}m</p>
          </Card>
        </div>

        {/* Personalized Recommendations */}
        <Card className="p-5 border-primary/30 bg-primary/5 space-y-2">
          <h2 className="text-sm font-bold text-primary flex items-center gap-1.5">
            <Sparkles className="h-4 w-4" />
            Personalised Clinical Study Recommendations
          </h2>
          {summary.total_attempts === 0 ? (
            <p className="text-xs text-muted-foreground">
              Complete your first Steeplechase, OSCE, or Clinical Interpretation session to unlock tailored competency insights.
            </p>
          ) : (
            <p className="text-xs sm:text-sm text-foreground/90 leading-relaxed">
              {strongSubjects.length > 0
                ? `You perform strongly in ${strongSubjects.map((s) => s.subject).join(", ")}. `
                : ""}
              {weakSubjects.length > 0
                ? `Prioritise targeted practical drills in ${weakSubjects.map((s) => `${s.subject} (${s.avg_percentage}%)`).join(", ")}.`
                : "Your current scores across attempted subjects are consistently above the 65% target benchmark—challenge yourself with timed formal mocks!"}
            </p>
          )}
        </Card>

        {/* Charts */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <Card className="p-5 space-y-3">
            <h3 className="text-sm font-bold text-foreground flex items-center gap-2">
              <TrendingUp className="h-4 w-4 text-primary" />
              Subject Performance (%)
            </h3>
            <div className="h-64">
              {analytics?.by_subject && analytics.by_subject.length > 0 ? (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={analytics.by_subject}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.08)" />
                    <XAxis dataKey="subject" tick={{ fontSize: 11, fill: "#94a3b8" }} />
                    <YAxis domain={[0, 100]} tick={{ fontSize: 11, fill: "#94a3b8" }} />
                    <Tooltip />
                    <Bar dataKey="avg_percentage" name="Average %" fill="#a855f7" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              ) : (
                <div className="h-full flex items-center justify-center text-xs text-muted-foreground">
                  No subject data yet.
                </div>
              )}
            </div>
          </Card>

          <Card className="p-5 space-y-3">
            <h3 className="text-sm font-bold text-foreground flex items-center gap-2">
              <Award className="h-4 w-4 text-amber-400" />
              Modality Competency Breakdown
            </h3>
            <div className="h-64">
              {analytics?.by_type && analytics.by_type.length > 0 ? (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={analytics.by_type}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.08)" />
                    <XAxis dataKey="exam_type" tick={{ fontSize: 11, fill: "#94a3b8" }} />
                    <YAxis domain={[0, 100]} tick={{ fontSize: 11, fill: "#94a3b8" }} />
                    <Tooltip />
                    <Bar dataKey="avg_percentage" name="Average %" fill="#10b981" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              ) : (
                <div className="h-full flex items-center justify-center text-xs text-muted-foreground">
                  Complete exams across modalities to view breakdown.
                </div>
              )}
            </div>
          </Card>
        </div>

        {/* Examination History */}
        <Card className="p-5 space-y-3">
          <h3 className="text-sm font-bold text-foreground">Examination History</h3>
          {(analytics?.recent_attempts || []).length === 0 ? (
            <p className="text-xs text-muted-foreground">No completed examinations yet.</p>
          ) : (
            <div className="divide-y divide-border/50">
              {analytics!.recent_attempts.map((att) => (
                <div key={att.id} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-bold text-foreground">{att.title}</span>
                      <Badge variant="outline" className="text-[10px] uppercase">{att.exam_type.replace("_", " ")}</Badge>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {att.subject} • {new Date(att.submitted_at || att.created_at).toLocaleString()}
                    </p>
                  </div>
                  <div className="flex items-center gap-3">
                    <Badge className={att.percentage >= 50 ? "bg-emerald-500/20 text-emerald-300" : "bg-rose-500/20 text-rose-300"}>
                      {att.percentage}% ({att.total_score}/{att.max_score})
                    </Badge>
                    <Button size="sm" variant="outline" onClick={() => void handleOpenReview(att.id)} className="h-8 text-xs gap-1">
                      <Eye className="h-3.5 w-3.5" /> Review
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      </main>
    </div>
  );
}
