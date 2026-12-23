import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { Header } from "@/components/dashboard/Header";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { CLINICAL_LAB_SECTIONS } from "@/data/clinicalReferenceData";
import {
  checkIsClinicalEducator,
  fetchActiveInProgressAttempt,
  fetchStudentClinicalAnalytics,
} from "@/lib/clinicalLabService";
import { ClinicalExamType, UserProfileHeader } from "@/types/clinicalLab";
import { ClinicalDisclaimerBanner } from "@/components/clinical/ClinicalDisclaimerBanner";
import {
  Activity,
  ArrowLeft,
  ArrowRight,
  BarChart3,
  Bone,
  ClipboardCheck,
  FileSearch,
  FlaskConical,
  Mic,
  Radio,
  ShieldCheck,
  Stethoscope,
  Timer,
  Trophy,
  UserCheck,
} from "lucide-react";

const SECTION_ICONS: Record<string, React.ReactNode> = {
  steeplechase: <Timer className="h-5 w-5 text-violet-400" />,
  osce: <UserCheck className="h-5 w-5 text-emerald-400" />,
  cases: <Stethoscope className="h-5 w-5 text-sky-400" />,
  viva: <Mic className="h-5 w-5 text-amber-400" />,
  anatomy3d: <Bone className="h-5 w-5 text-rose-400" />,
  interpretation: <Activity className="h-5 w-5 text-cyan-400" />,
  procedures: <ClipboardCheck className="h-5 w-5 text-lime-400" />,
  mock: <Trophy className="h-5 w-5 text-purple-400" />,
  performance: <BarChart3 className="h-5 w-5 text-yellow-400" />,
};

export default function ClinicalLabHub() {
  const navigate = useNavigate();
  const [profile, setProfile] = useState<UserProfileHeader | null>(null);
  const [isEducator, setIsEducator] = useState(false);
  const [stats, setStats] = useState({ total_attempts: 0, average_score: 0, best_score: 0, pass_rate: 0 });
  const [inProgressAttempt, setInProgressAttempt] = useState<{
    id: string;
    title: string;
    exam_type: ClinicalExamType;
    expires_at: string;
  } | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    supabase.auth.getSession().then(async ({ data: { session } }) => {
      if (!session?.user) {
        navigate("/auth");
        return;
      }
      try {
        const [profRes, edFlag, analyticsRes, activeAttempt] = await Promise.all([
          supabase.from("profiles").select("*").eq("id", session.user.id).maybeSingle(),
          checkIsClinicalEducator(),
          fetchStudentClinicalAnalytics().catch(() => null),
          fetchActiveInProgressAttempt(session.user.id),
        ]);

        setProfile(profRes.data);
        setIsEducator(edFlag);
        if (analyticsRes?.summary) setStats(analyticsRes.summary);
        if (activeAttempt) setInProgressAttempt(activeAttempt);
      } finally {
        setLoading(false);
      }
    });
  }, [navigate]);

  const resumeInProgress = () => {
    if (!inProgressAttempt) return;
    const map: Record<string, string> = {
      steeplechase: "/clinical-lab/steeplechase",
      osce: "/clinical-lab/osce",
      clinical_case: "/clinical-lab/cases",
      viva_voce: "/clinical-lab/viva",
      anatomy_3d: "/clinical-lab/anatomy-3d",
      interpretation: "/clinical-lab/interpretation",
      procedural: "/clinical-lab/procedures",
      mock_exam: "/clinical-lab/mock-exams",
    };
    const base = map[inProgressAttempt.exam_type] || "/clinical-lab/steeplechase";
    navigate(`${base}?attemptId=${inProgressAttempt.id}`);
  };

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <div className="w-10 h-10 rounded-full border-2 border-primary border-t-transparent animate-spin" />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background flex flex-col overflow-x-hidden">
      <Header profile={profile} />

      <main className="flex-1 max-w-7xl w-full mx-auto px-3 sm:px-6 py-4 sm:py-8 space-y-5 sm:space-y-6">
        {/* Top Hero */}
        <div className="relative overflow-hidden rounded-2xl border border-primary/25 bg-gradient-to-br from-primary/15 via-card to-emerald-500/10 p-4 sm:p-8">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
            <div className="space-y-3 max-w-2xl">
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => navigate("/dashboard")}
                  className="h-7 px-2 text-xs text-muted-foreground hover:text-foreground"
                >
                  <ArrowLeft className="h-3.5 w-3.5 mr-1" /> Dashboard
                </Button>
                <Badge className="bg-primary/20 text-primary border-primary/30 gap-1">
                  <FlaskConical className="h-3 w-3" />
                  Medical &amp; Health Sciences Simulation Suite
                </Badge>
              </div>

              <h1 className="text-2xl sm:text-4xl font-black tracking-tight text-foreground">
                STEM Genius <span className="gradient-text-primary">Clinical &amp; Practical Lab</span>
              </h1>
              <p className="text-sm text-muted-foreground leading-relaxed">
                Immersive medical practical examination environment: timed Steeplechase circuits, AI Simulated Patient OSCE stations, diagnostic ECG/Radiology/Lab interpretation, interactive 3D anatomy spotters, Viva Voce examiners, and procedural checklists.
              </p>

              <div className="flex flex-wrap gap-2 pt-1">
                <Button onClick={() => navigate("/clinical-lab/arena")} className="gap-1.5 bg-gradient-to-r from-primary to-accent text-primary-foreground shadow-md">
                  <Radio className="h-4 w-4" />
                  Launch Clinical Arena (Live Multiplayer)
                </Button>
                <Button variant="secondary" onClick={() => navigate("/clinical-lab/steeplechase")} className="gap-1.5">
                  <Timer className="h-4 w-4" />
                  Start Steeplechase
                </Button>
                <Button variant="outline" onClick={() => navigate("/clinical-lab/osce")} className="gap-1.5">
                  <UserCheck className="h-4 w-4" />
                  Enter OSCE Station
                </Button>
                <Button variant="outline" onClick={() => navigate("/past-questions/university")} className="gap-1.5">
                  <FileSearch className="h-4 w-4" />
                  University Library
                </Button>
                {isEducator && (
                  <Button
                    variant="outline"
                    onClick={() => navigate("/clinical-lab/educator")}
                    className="gap-1.5 border-primary/40 text-primary"
                  >
                    <ShieldCheck className="h-4 w-4" />
                    Educator &amp; Exam Studio
                  </Button>
                )}
              </div>
            </div>

            {/* Quick KPIs */}
            <div className="grid grid-cols-2 gap-3 w-full lg:w-auto lg:min-w-[240px]">
              <div className="rounded-xl glass-card p-3.5">
                <p className="text-[10px] uppercase tracking-wider text-muted-foreground">Practical Attempts</p>
                <p className="text-2xl font-extrabold text-foreground mt-1">{stats.total_attempts}</p>
              </div>
              <div className="rounded-xl glass-card p-3.5">
                <p className="text-[10px] uppercase tracking-wider text-muted-foreground">Average Score</p>
                <p className="text-2xl font-extrabold text-primary mt-1">{stats.average_score}%</p>
              </div>
              <div className="rounded-xl glass-card p-3.5">
                <p className="text-[10px] uppercase tracking-wider text-muted-foreground">Best Score</p>
                <p className="text-2xl font-extrabold text-emerald-400 mt-1">{stats.best_score}%</p>
              </div>
              <div className="rounded-xl glass-card p-3.5">
                <p className="text-[10px] uppercase tracking-wider text-muted-foreground">Pass Rate</p>
                <p className="text-2xl font-extrabold text-amber-400 mt-1">{stats.pass_rate}%</p>
              </div>
            </div>
          </div>
        </div>

        {/* Recovery Banner if student refreshed mid-exam */}
        {inProgressAttempt && (
          <Card className="p-4 border-emerald-500/40 bg-emerald-500/10 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <p className="text-sm font-bold text-emerald-300">Active Examination Session Found</p>
              <p className="text-xs text-muted-foreground">
                You have an ongoing session: <strong>{inProgressAttempt.title}</strong>. Server timer is still tracking your progress.
              </p>
            </div>
            <Button onClick={resumeInProgress} size="sm" className="bg-emerald-600 hover:bg-emerald-500 text-white shrink-0">
              Resume Examination
            </Button>
          </Card>
        )}

        <ClinicalDisclaimerBanner />

        {/* Unified Clinical Arena Feature Highlight */}
        <Card className="p-4 sm:p-5 border-primary/40 bg-gradient-to-r from-primary/15 via-background to-accent/10 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <Badge className="bg-primary text-primary-foreground text-[10px] uppercase">
                NEW • LIVE MULTIPLAYER
              </Badge>
              <span className="text-xs font-mono text-muted-foreground">
                Steeplechase • OSCE • Viva Voce
              </span>
            </div>
            <h2 className="text-base sm:text-lg font-extrabold text-foreground">
              STEM Genius Clinical Arena
            </h2>
            <p className="text-xs text-muted-foreground max-w-2xl">
              Compete or assess cohorts in real time with server-synchronized countdown timers, per-question timing, anatomical click-to-identify targets, live response bar charts &amp; podium analytics.
            </p>
          </div>
          <Button onClick={() => navigate("/clinical-lab/arena")} className="gap-1.5 shrink-0">
            <Radio className="h-4 w-4" /> Open Clinical Arena
          </Button>
        </Card>

        {/* 9 Core Sections A-I */}
        <section className="space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-lg font-bold text-foreground">Examination &amp; Simulation Suites</h2>
              <p className="text-xs text-muted-foreground">Choose a practical examination modality or learning environment</p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {CLINICAL_LAB_SECTIONS.map((sec) => (
              <Card
                key={sec.id}
                onClick={() => navigate(sec.path)}
                className={`group cursor-pointer p-5 bg-gradient-to-br ${sec.accent} hover:scale-[1.01] transition-all duration-200 flex flex-col justify-between gap-4`}
              >
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2.5">
                      <div className="h-10 w-10 rounded-xl bg-background/80 border border-border/60 flex items-center justify-center">
                        {SECTION_ICONS[sec.id]}
                      </div>
                      <span className="text-xs font-mono font-bold text-muted-foreground">
                        SECTION {sec.letter}
                      </span>
                    </div>
                    <Badge variant="outline" className="text-[10px] bg-background/60">
                      {sec.badge}
                    </Badge>
                  </div>

                  <div>
                    <h3 className="text-base font-bold text-foreground group-hover:text-primary transition-colors">
                      {sec.title}
                    </h3>
                    <p className="text-xs text-muted-foreground mt-1 leading-relaxed">
                      {sec.subtitle}
                    </p>
                  </div>
                </div>

                <div className="flex items-center justify-between pt-2 border-t border-border/40 text-xs font-semibold text-primary">
                  <span>Enter Suite</span>
                  <ArrowRight className="h-4 w-4 group-hover:translate-x-1 transition-transform" />
                </div>
              </Card>
            ))}
          </div>
        </section>
      </main>
    </div>
  );
}
