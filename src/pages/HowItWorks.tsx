import { useEffect } from "react";
import { useNavigate, Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
  GraduationCap,
  UserPlus,
  Sparkles,
  BookOpen,
  Video,
  Stethoscope,
  Trophy,
  ArrowRight,
  CheckCircle2,
  Brain,
  Users,
  Radio,
  Compass,
} from "lucide-react";

const STEPS = [
  {
    step: "01",
    title: "Create Your Free Learning Account",
    subtitle: "Pick your programme, subjects & goals in under a minute",
    description:
      "Sign up as a secondary school student, university undergraduate, medical student, or educator. Your personalised dashboard adapts immediately to track scores, streaks, subject mastery, and global rank.",
    highlights: [
      "Instant access to Dashboard, AI Tutors & University Library",
      "Unified progress tracking across Mathematics, Science, Tech & Engineering",
      "Upgrade anytime to unlock extended Pro tools and Clinical Educator studio",
    ],
    icon: UserPlus,
    accent: "text-primary bg-primary/10 border-primary/25",
  },
  {
    step: "02",
    title: "Learn & Practise with AI, CBT & 3D Labs",
    subtitle: "Turn notes and past questions into active mastery",
    description:
      "Snap homework questions in AI Homework Helper, practise timed JAMB/WAEC/University CBT Past Questions, explore 3D Z-Anatomy dissection layers, or take timed Steeplechase & AI-patient OSCE practicals.",
    highlights: [
      "Step-by-step explanations with math & scientific notation rendering",
      "University Library collections linked directly to Steeplechase spotters",
      "Real-time Viva Voce voice & text oral examiners",
    ],
    icon: Brain,
    accent: "text-emerald-400 bg-emerald-500/10 border-emerald-500/25",
  },
  {
    step: "03",
    title: "Join Live Virtual Classes & 1-on-1 Tutoring",
    subtitle: "Interactive webinars, collaborative whiteboards & verified tutors",
    description:
      "Attend live classes with smooth two-way audio and video, raise your hand to speak, react in real time, vote on live polls, collaborate on the shared whiteboard, or book verified 1-on-1 tutors.",
    highlights: [
      "Pre-join camera & mic device check before entering every live room",
      "Public Live & Upcoming classes or private invite-link study rooms",
      "Recorded sessions automatically capture slides, whiteboard & audio",
    ],
    icon: Video,
    accent: "text-sky-400 bg-sky-500/10 border-sky-500/25",
  },
  {
    step: "04",
    title: "Compete, Measure Progress & Climb Ranks",
    subtitle: "Turn daily practice into measurable academic growth",
    description:
      "Every completed Challenge Arena quiz, CBT past-question set, and Clinical practical updates your subject progress bars, study streaks, accuracy analytics, and position on the global STEM Genius Leaderboard.",
    highlights: [
      "Subject-by-subject breakdown across Math, Science, Tech & Engineering",
      "Real-time Challenge Arena duels & multiplayer Live Quizzes",
      "Detailed Clinical Lab performance diagnostics highlighting weak topics",
    ],
    icon: Trophy,
    accent: "text-amber-400 bg-amber-500/10 border-amber-500/25",
  },
];

const TRACKS = [
  {
    title: "Secondary & Exam Candidates",
    desc: "JAMB, WAEC, NECO CBT drills, AI step-by-step homework solver, and streak leaderboards.",
    icon: BookOpen,
    route: "/past-questions",
  },
  {
    title: "Medical & Health Sciences",
    desc: "Z-Anatomy 3D layers, timed image Steeplechase, AI-patient OSCEs, Viva Voce & Case Simulations.",
    icon: Stethoscope,
    route: "/clinical-lab",
  },
  {
    title: "Educators, Hosts & Tutors",
    desc: "Host live interactive classes with polls & whiteboard, review submissions, and teach 1-on-1.",
    icon: Radio,
    route: "/virtual-classes",
  },
];

export default function HowItWorks() {
  const navigate = useNavigate();

  useEffect(() => {
    window.scrollTo(0, 0);
  }, []);

  return (
    <div className="min-h-screen bg-background text-foreground flex flex-col">
      {/* Top Navigation */}
      <header className="sticky top-0 z-50 w-full border-b border-border/50 bg-background/85 backdrop-blur-xl">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-3">
          <Link to="/" className="flex items-center gap-2.5 shrink-0">
            <div className="w-9 h-9 rounded-xl bg-primary flex items-center justify-center text-primary-foreground shadow-sm">
              <GraduationCap className="w-5 h-5" />
            </div>
            <span className="font-extrabold text-base sm:text-lg tracking-tight text-foreground">
              STEM Genius
            </span>
          </Link>

          <nav className="flex items-center gap-1.5 sm:gap-3">
            <Button variant="ghost" size="sm" onClick={() => navigate("/")} className="text-xs sm:text-sm">
              Home
            </Button>
            <Button variant="ghost" size="sm" onClick={() => navigate("/about")} className="text-xs sm:text-sm hidden sm:inline-flex">
              About Us
            </Button>
            <Button variant="ghost" size="sm" onClick={() => navigate("/#faq")} className="text-xs sm:text-sm hidden sm:inline-flex">
              FAQ
            </Button>
            <Button size="sm" onClick={() => navigate("/auth")} className="text-xs sm:text-sm font-semibold">
              Get Started
              <ArrowRight className="w-3.5 h-3.5 ml-1.5" />
            </Button>
          </nav>
        </div>
      </header>

      <main className="flex-1">
        {/* Hero */}
        <section className="relative overflow-hidden py-14 sm:py-24 px-4 border-b border-border/50">
          <div className="absolute top-10 left-1/2 -translate-x-1/2 w-[540px] h-[280px] bg-primary/15 blur-[120px] rounded-full pointer-events-none -z-10" />
          <div className="max-w-4xl mx-auto text-center space-y-5">
            <Badge className="bg-primary/15 text-primary border-primary/30 px-3.5 py-1 text-xs gap-1.5">
              <Compass className="w-3.5 h-3.5" />
              Platform Guide
            </Badge>
            <h1 className="text-3xl sm:text-5xl font-extrabold tracking-tight text-foreground leading-tight">
              How{" "}
              <span className="text-transparent bg-clip-text bg-gradient-to-r from-primary to-accent">
                STEM Genius
              </span>{" "}
              Works
            </h1>
            <p className="text-sm sm:text-lg text-muted-foreground max-w-2xl mx-auto leading-relaxed">
              From quick onboarding to daily AI-assisted practice, live virtual classes, medical practical simulations, and competitive rankings—here is how everything connects.
            </p>
            <div className="flex flex-wrap justify-center gap-3 pt-2">
              <Button size="lg" onClick={() => navigate("/auth")} className="font-semibold gap-2">
                Start Learning Free
                <ArrowRight className="w-4 h-4" />
              </Button>
              <Button size="lg" variant="outline" onClick={() => navigate("/about")} className="gap-2">
                Explore Platform Overview
              </Button>
            </div>
          </div>
        </section>

        {/* 4-Step Workflow */}
        <section className="py-14 sm:py-20 px-4">
          <div className="max-w-5xl mx-auto space-y-6">
            {STEPS.map((item) => {
              const Icon = item.icon;
              return (
                <Card
                  key={item.step}
                  className="p-6 sm:p-8 glass-card border-border/70 hover:border-primary/40 transition-all"
                >
                  <div className="flex flex-col md:flex-row gap-6 items-start">
                    <div className="flex items-center gap-3 shrink-0">
                      <span className="text-2xl sm:text-3xl font-black font-mono text-primary/40">
                        {item.step}
                      </span>
                      <div className={`w-12 h-12 rounded-2xl border flex items-center justify-center ${item.accent}`}>
                        <Icon className="w-6 h-6" />
                      </div>
                    </div>

                    <div className="space-y-3 flex-1">
                      <div>
                        <p className="text-xs font-semibold uppercase tracking-wider text-primary">
                          {item.subtitle}
                        </p>
                        <h2 className="text-xl sm:text-2xl font-bold text-foreground mt-0.5">
                          {item.title}
                        </h2>
                      </div>
                      <p className="text-sm text-muted-foreground leading-relaxed">
                        {item.description}
                      </p>
                      <ul className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                        {item.highlights.map((h) => (
                          <li key={h} className="flex items-start gap-2 text-xs text-foreground/90">
                            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                            <span>{h}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  </div>
                </Card>
              );
            })}
          </div>
        </section>

        {/* Pathways by Learner Type */}
        <section className="py-14 sm:py-20 px-4 bg-secondary/20 border-y border-border/50">
          <div className="max-w-6xl mx-auto space-y-10">
            <div className="text-center max-w-2xl mx-auto space-y-2">
              <Badge variant="outline" className="border-primary/30 text-primary text-xs">
                Built For Every Stage
              </Badge>
              <h2 className="text-2xl sm:text-3xl font-extrabold text-foreground">
                Choose Your Study Track
              </h2>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              {TRACKS.map((tr) => {
                const Icon = tr.icon;
                return (
                  <Card
                    key={tr.title}
                    onClick={() => navigate(tr.route)}
                    className="p-6 glass-card border-border/70 hover:border-primary/50 transition-all cursor-pointer flex flex-col justify-between space-y-4"
                  >
                    <div className="space-y-3">
                      <div className="w-11 h-11 rounded-xl bg-primary/15 border border-primary/25 flex items-center justify-center text-primary">
                        <Icon className="w-5 h-5" />
                      </div>
                      <h3 className="text-lg font-bold text-foreground">{tr.title}</h3>
                      <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed">
                        {tr.desc}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-primary">
                      Open Module <ArrowRight className="w-3.5 h-3.5" />
                    </div>
                  </Card>
                );
              })}
            </div>
          </div>
        </section>

        {/* Bottom CTA */}
        <section className="py-16 px-4 text-center">
          <div className="max-w-2xl mx-auto space-y-5">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-primary/10 text-primary text-xs font-semibold">
              <Sparkles className="w-3.5 h-3.5" />
              Ready When You Are
            </div>
            <h2 className="text-2xl sm:text-4xl font-extrabold text-foreground">
              Experience Unified STEM &amp; Clinical Learning
            </h2>
            <p className="text-sm text-muted-foreground">
              Jump directly into the Student Dashboard, try a live virtual classroom, or practise your first Challenge Arena quiz.
            </p>
            <div className="flex flex-wrap justify-center gap-3 pt-2">
              <Button size="lg" onClick={() => navigate("/dashboard")} className="font-semibold gap-2">
                <Users className="w-4 h-4" />
                Open Dashboard
              </Button>
              <Button size="lg" variant="outline" onClick={() => navigate("/leaderboard")}>
                View Leaderboard
              </Button>
            </div>
          </div>
        </section>
      </main>
    </div>
  );
}
