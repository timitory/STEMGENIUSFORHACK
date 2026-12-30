import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import heroCareerCoachImg from "@/assets/hero-career-coach.jpg";
import { PageHeroBanner } from "@/components/PageHeroBanner";
import {
  ArrowLeft, Sparkles, GraduationCap, TrendingUp, MapPin, History,
  ChevronDown, ChevronUp, Search, Copy, Download, Check, Compass,
  BookOpen, Award, Briefcase, Target, Rocket, Building2, CheckCircle2, X
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Progress } from "@/components/ui/progress";
import { Separator } from "@/components/ui/separator";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import ReactMarkdown from "react-markdown";

interface CareerAssessment {
  id: string;
  interests: string[] | null;
  skills: string[] | null;
  education_level: string | null;
  location: string | null;
  career_goals: string | null;
  ai_recommendations: any;
  created_at: string;
}

const INTEREST_OPTIONS = [
  "Mathematics", "Physics", "Chemistry", "Biology", "Computer Science",
  "Engineering", "Medicine", "Data Science", "Robotics", "Environmental Science",
  "Artificial Intelligence", "Astronomy", "Biotechnology", "Nanotechnology",
  "Architecture", "Business Administration", "Accounting", "Marketing", "Economics",
  "Entrepreneurship", "Graphic Design", "UI/UX Design", "Cybersecurity", "Software Development",
  "Mobile App Development", "Web Development", "Psychology", "Sociology", "Law",
  "Political Science", "International Relations", "Public Health", "Nursing", "Pharmacy",
  "Agriculture", "Food Science", "Geology", "Statistics", "Creative Writing",
  "Journalism", "Music", "Fine Arts", "Theatre Arts"
];

const SKILL_OPTIONS = [
  "Problem Solving", "Programming", "Critical Thinking", "Mathematics",
  "Communication", "Research", "Teamwork", "Leadership", "Creativity",
  "Data Analysis", "Project Management", "Public Speaking",
  "Time Management", "Adaptability", "Analytical Thinking", "Collaboration",
  "Decision Making", "Attention to Detail", "Technical Writing", "Coding",
  "Machine Learning", "Cybersecurity", "Design Thinking", "Negotiation",
  "Conflict Resolution", "Emotional Intelligence", "Entrepreneurial Skills",
  "Marketing Skills", "Financial Literacy", "Presentation Skills",
  "Networking", "Problem Diagnosis", "Strategic Planning", "Quality Assurance",
  "Customer Service", "Multi-tasking", "Product Design", "UX Research", "Data Visualization"
];

const CAREER_PRESETS = [
  {
    id: "clinical",
    label: "Clinical & Medical Sciences",
    subtitle: "MBBS, Public Health, Residency & Health Tech",
    interests: ["Medicine", "Biology", "Public Health", "Chemistry"],
    skills: ["Research", "Critical Thinking", "Problem Diagnosis", "Communication"],
    educationLevel: "undergraduate",
    goals: "Excel in clinical sciences, prepare for medical licensing/residency, and explore global public health fellowships.",
  },
  {
    id: "ai-swe",
    label: "AI & Software Engineering",
    subtitle: "Full-Stack, ML Systems & Global Tech Roles",
    interests: ["Computer Science", "Artificial Intelligence", "Software Development", "Mathematics"],
    skills: ["Programming", "Machine Learning", "Problem Solving", "Analytical Thinking"],
    educationLevel: "undergraduate",
    goals: "Build production AI/software systems, qualify for remote global engineering internships, and win tech scholarships.",
  },
  {
    id: "biotech",
    label: "Biotech & Biomedical Research",
    subtitle: "Genomics, Lab Diagnostics & PhD Track",
    interests: ["Biotechnology", "Biology", "Chemistry", "Pharmacy"],
    skills: ["Research", "Data Analysis", "Technical Writing", "Attention to Detail"],
    educationLevel: "graduate",
    goals: "Secure funded biomedical research fellowships, laboratory experience, and postgraduate grants abroad or locally.",
  },
  {
    id: "fintech-data",
    label: "Data Science & Quantitative Track",
    subtitle: "Analytics, Econometrics & Product Intelligence",
    interests: ["Data Science", "Statistics", "Mathematics", "Economics"],
    skills: ["Data Analysis", "Data Visualization", "Coding", "Strategic Planning"],
    educationLevel: "undergraduate",
    goals: "Transition into data science and quantitative analytics roles with strong portfolio projects and industry certifications.",
  },
];

const GOAL_SUGGESTIONS = [
  "Qualify for international MSc/PhD scholarships in STEM",
  "Land a high-growth software or AI internship within 6 months",
  "Prepare for top Nigerian universities & medical fellowship tracks",
  "Combine healthcare/clinical training with biomedical entrepreneurship",
];

const ROADMAP_PILLARS = [
  { icon: Compass, title: "Best-Fit Career Paths", desc: "Roles tailored to your exact strengths & interests" },
  { icon: GraduationCap, title: "Top Nigerian & Global Unis", desc: "Targeted institutions, degrees & admission prep" },
  { icon: Award, title: "Scholarships & Grants", desc: "Funded local & international programs to target" },
  { icon: Briefcase, title: "Salary & Market Outlook", desc: "Realistic progression, skill gaps & internships" },
];

export default function AICareerCoach() {
  const navigate = useNavigate();
  const [user, setUser] = useState<any>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [activeTab, setActiveTab] = useState("new");
  const [recommendations, setRecommendations] = useState("");
  const [assessmentHistory, setAssessmentHistory] = useState<CareerAssessment[]>([]);
  const [expandedHistory, setExpandedHistory] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const [selectedInterests, setSelectedInterests] = useState<string[]>([]);
  const [selectedSkills, setSelectedSkills] = useState<string[]>([]);
  const [educationLevel, setEducationLevel] = useState("");
  const [location, setLocation] = useState("Lagos, Nigeria");
  const [careerGoals, setCareerGoals] = useState("");

  const [interestSearch, setInterestSearch] = useState("");
  const [skillSearch, setSkillSearch] = useState("");
  const [historySearch, setHistorySearch] = useState("");

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      setUser(session?.user ?? null);
    });
  }, []);

  useEffect(() => {
    if (user) fetchHistory();
  }, [user]);

  const fetchHistory = async () => {
    if (!user) return;
    const { data, error } = await supabase
      .from("career_assessments")
      .select("*")
      .eq("user_id", user.id)
      .order("created_at", { ascending: false })
      .limit(20);

    if (data && !error) {
      setAssessmentHistory(data as unknown as CareerAssessment[]);
    }
  };

  const filteredInterests = useMemo(
    () =>
      INTEREST_OPTIONS.filter((i) =>
        i.toLowerCase().includes(interestSearch.trim().toLowerCase())
      ),
    [interestSearch]
  );

  const filteredSkills = useMemo(
    () =>
      SKILL_OPTIONS.filter((s) =>
        s.toLowerCase().includes(skillSearch.trim().toLowerCase())
      ),
    [skillSearch]
  );

  const filteredHistory = useMemo(() => {
    const q = historySearch.trim().toLowerCase();
    if (!q) return assessmentHistory;
    return assessmentHistory.filter(
      (a) =>
        (a.education_level || "").toLowerCase().includes(q) ||
        (a.location || "").toLowerCase().includes(q) ||
        (a.career_goals || "").toLowerCase().includes(q) ||
        (a.interests || []).some((i) => i.toLowerCase().includes(q)) ||
        (a.skills || []).some((s) => s.toLowerCase().includes(q))
    );
  }, [assessmentHistory, historySearch]);

  const readinessScore = useMemo(() => {
    let score = 0;
    if (selectedInterests.length > 0) score += 30;
    if (selectedSkills.length > 0) score += 30;
    if (educationLevel) score += 25;
    if (location.trim()) score += 7;
    if (careerGoals.trim()) score += 8;
    return Math.min(100, score);
  }, [selectedInterests, selectedSkills, educationLevel, location, careerGoals]);

  const toggleInterest = (interest: string) => {
    setSelectedInterests((prev) =>
      prev.includes(interest) ? prev.filter((i) => i !== interest) : [...prev, interest]
    );
  };

  const toggleSkill = (skill: string) => {
    setSelectedSkills((prev) =>
      prev.includes(skill) ? prev.filter((s) => s !== skill) : [...prev, skill]
    );
  };

  const applyPreset = (preset: (typeof CAREER_PRESETS)[number]) => {
    setSelectedInterests(preset.interests);
    setSelectedSkills(preset.skills);
    setEducationLevel(preset.educationLevel);
    setCareerGoals(preset.goals);
    toast.success(`Loaded "${preset.label}" track preset`);
  };

  const handleGetRecommendations = async () => {
    if (selectedInterests.length === 0 || selectedSkills.length === 0 || !educationLevel) {
      toast.error("Please select at least 1 interest, 1 skill, and your education level.");
      return;
    }

    setIsLoading(true);
    try {
      const { data, error } = await supabase.functions.invoke("career-coach", {
        body: {
          interests: selectedInterests,
          skills: selectedSkills,
          educationLevel,
          location,
          careerGoals,
        },
      });

      if (error) throw error;
      setRecommendations(data.recommendations);

      if (user) {
        await supabase.from("career_assessments").insert({
          user_id: user.id,
          interests: selectedInterests,
          skills: selectedSkills,
          education_level: educationLevel,
          location,
          career_goals: careerGoals,
          ai_recommendations: { content: data.recommendations },
        });
        fetchHistory();
      }

      toast.success("Personalized career roadmap generated!");
    } catch (error: any) {
      console.error("Error getting recommendations:", error);
      toast.error(error.message || "Failed to generate recommendations");
    } finally {
      setIsLoading(false);
    }
  };

  const loadFromHistory = (assessment: CareerAssessment) => {
    setSelectedInterests(assessment.interests || []);
    setSelectedSkills(assessment.skills || []);
    setEducationLevel(assessment.education_level || "");
    setLocation(assessment.location || "");
    setCareerGoals(assessment.career_goals || "");
    if (assessment.ai_recommendations?.content) {
      setRecommendations(assessment.ai_recommendations.content);
    }
    setActiveTab("new");
    toast.success("Assessment loaded into workspace");
  };

  const handleCopyReport = async () => {
    if (!recommendations) return;
    try {
      await navigator.clipboard.writeText(recommendations);
      setCopied(true);
      toast.success("Career roadmap copied to clipboard");
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error("Could not copy to clipboard");
    }
  };

  const handleDownloadReport = () => {
    if (!recommendations) return;
    const header = `# STEM Genius AI Career Roadmap\n\n- Education Level: ${educationLevel}\n- Location: ${location || "Nigeria"}\n- Interests: ${selectedInterests.join(", ")}\n- Skills: ${selectedSkills.join(", ")}\n\n---\n\n`;
    const blob = new Blob([header + recommendations], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `stem-genius-career-roadmap-${new Date().toISOString().slice(0, 10)}.md`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success("Downloaded career roadmap (.md)");
  };

  return (
    <div className="min-h-screen bg-background pb-14">
      {/* Sticky Top Header */}
      <header className="sticky top-0 z-30 border-b border-border/80 bg-background/95 backdrop-blur-md">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <Button variant="ghost" size="sm" onClick={() => navigate("/dashboard")} className="shrink-0">
              <ArrowLeft className="h-4 w-4 mr-1.5" /> Dashboard
            </Button>
            <Separator orientation="vertical" className="h-5 hidden sm:block" />
            <div className="hidden sm:flex items-center gap-2 min-w-0">
              <div className="w-7 h-7 rounded-lg bg-primary/15 text-primary flex items-center justify-center shrink-0">
                <Sparkles className="w-4 h-4" />
              </div>
              <span className="font-bold text-sm truncate">AI Career Intelligence Coach</span>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <Button variant="outline" size="sm" onClick={() => navigate("/career-opportunities")}>
              <Rocket className="w-3.5 h-3.5 mr-1.5 text-primary" /> Explore Opportunities
            </Button>
          </div>
        </div>
      </header>

      <div className="max-w-7xl mx-auto px-4 sm:px-6 pt-6 space-y-6">
        <PageHeroBanner
          image={heroCareerCoachImg}
          title="AI Career Coach & Pathway Studio"
          subtitle="Turn your interests, technical skills, and academic stage into a concrete STEM career, university, scholarship, and salary roadmap."
          badge="AI Career Guidance"
        />

        {/* Quick Career Track Presets */}
        <section className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
              <Target className="w-3.5 h-3.5 text-primary" /> Quick-Start Career Tracks (Optional 1-Click Prefill)
            </h2>
            {(selectedInterests.length > 0 || selectedSkills.length > 0) && (
              <button
                type="button"
                onClick={() => {
                  setSelectedInterests([]);
                  setSelectedSkills([]);
                  setEducationLevel("");
                  setCareerGoals("");
                }}
                className="text-xs text-muted-foreground hover:text-foreground inline-flex items-center gap-1"
              >
                <X className="w-3 h-3" /> Clear selections
              </button>
            )}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {CAREER_PRESETS.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => applyPreset(p)}
                className="text-left rounded-xl border border-border/70 bg-card hover:border-primary/50 hover:bg-primary/5 p-3.5 transition-all group"
              >
                <p className="font-semibold text-sm text-foreground group-hover:text-primary transition-colors">{p.label}</p>
                <p className="text-xs text-muted-foreground mt-0.5 line-clamp-1">{p.subtitle}</p>
              </button>
            ))}
          </div>
        </section>

        <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-6">
          <TabsList className="bg-muted/60 p-1 w-full sm:w-auto grid grid-cols-2 sm:inline-flex h-auto">
            <TabsTrigger value="new" className="gap-1.5 text-xs sm:text-sm py-2">
              <Sparkles className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
              <span className="truncate">Assessment Studio</span>
            </TabsTrigger>
            <TabsTrigger value="history" className="gap-1.5 text-xs sm:text-sm py-2">
              <History className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
              <span className="truncate">Saved ({assessmentHistory.length})</span>
            </TabsTrigger>
          </TabsList>

          <TabsContent value="new">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              {/* LEFT: Interactive Profile Builder (5 cols) */}
              <div className="lg:col-span-5 space-y-5">
                <Card className="p-5 sm:p-6 border-border/80 space-y-5">
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <h2 className="text-lg font-bold flex items-center gap-2">
                        <Compass className="w-5 h-5 text-primary" /> Build Your Profile
                      </h2>
                      <Badge variant={readinessScore >= 85 ? "default" : "secondary"} className="text-[11px]">
                        {readinessScore}% Ready
                      </Badge>
                    </div>
                    <Progress value={readinessScore} className="h-1.5" />
                    <p className="text-xs text-muted-foreground">
                      Select your disciplines, core skills, and current academic stage for tailored African & global guidance.
                    </p>
                  </div>

                  {/* Interests Picker */}
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between">
                      <Label className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                        1. Interests & Disciplines * ({selectedInterests.length} selected)
                      </Label>
                    </div>
                    <div className="relative">
                      <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                      <Input
                        value={interestSearch}
                        onChange={(e) => setInterestSearch(e.target.value)}
                        placeholder="Filter 40+ subjects (e.g. Medicine, AI, Robotics)..."
                        className="pl-8 h-8 text-xs"
                      />
                    </div>
                    <div className="flex flex-wrap gap-1.5 max-h-40 overflow-y-auto p-2 rounded-lg border border-border/60 bg-muted/20">
                      {filteredInterests.map((interest) => {
                        const active = selectedInterests.includes(interest);
                        return (
                          <Badge
                            key={interest}
                            variant={active ? "default" : "outline"}
                            className={`cursor-pointer text-xs transition-all ${active ? "shadow-xs" : "hover:border-primary/50 bg-background"}`}
                            onClick={() => toggleInterest(interest)}
                          >
                            {active && <Check className="w-3 h-3 mr-1" />}
                            {interest}
                          </Badge>
                        );
                      })}
                    </div>
                  </div>

                  {/* Skills Matrix */}
                  <div className="space-y-2.5">
                    <Label className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                      2. Core Strengths & Skills * ({selectedSkills.length} selected)
                    </Label>
                    <div className="relative">
                      <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                      <Input
                        value={skillSearch}
                        onChange={(e) => setSkillSearch(e.target.value)}
                        placeholder="Filter skills (e.g. Programming, Research, Leadership)..."
                        className="pl-8 h-8 text-xs"
                      />
                    </div>
                    <div className="flex flex-wrap gap-1.5 max-h-40 overflow-y-auto p-2 rounded-lg border border-border/60 bg-muted/20">
                      {filteredSkills.map((skill) => {
                        const active = selectedSkills.includes(skill);
                        return (
                          <Badge
                            key={skill}
                            variant={active ? "default" : "outline"}
                            className={`cursor-pointer text-xs transition-all ${active ? "shadow-xs" : "hover:border-primary/50 bg-background"}`}
                            onClick={() => toggleSkill(skill)}
                          >
                            {active && <Check className="w-3 h-3 mr-1" />}
                            {skill}
                          </Badge>
                        );
                      })}
                    </div>
                  </div>

                  {/* Education Level & Location */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <Label htmlFor="education" className="text-xs font-semibold">3. Education Stage *</Label>
                      <Select value={educationLevel} onValueChange={setEducationLevel}>
                        <SelectTrigger id="education" className="h-9 text-xs">
                          <SelectValue placeholder="Select level" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="secondary">Secondary School (SS1–SS3)</SelectItem>
                          <SelectItem value="undergraduate">Undergraduate / Uni</SelectItem>
                          <SelectItem value="graduate">Graduate / Postgraduate</SelectItem>
                          <SelectItem value="professional">Working Professional</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>

                    <div className="space-y-1.5">
                      <Label htmlFor="location" className="text-xs font-semibold flex items-center gap-1">
                        <MapPin className="w-3.5 h-3.5 text-primary" /> Current / Target Region
                      </Label>
                      <Input
                        id="location"
                        value={location}
                        onChange={(e) => setLocation(e.target.value)}
                        placeholder="e.g., Lagos, Nigeria / Global"
                        className="h-9 text-xs"
                      />
                    </div>
                  </div>

                  {/* Career Goals */}
                  <div className="space-y-2">
                    <Label htmlFor="goals" className="text-xs font-semibold">4. Career Aspirations & Timeline</Label>
                    <Textarea
                      id="goals"
                      value={careerGoals}
                      onChange={(e) => setCareerGoals(e.target.value)}
                      placeholder="Describe your target industry, exams, scholarships, or 2-year goal..."
                      rows={3}
                      className="text-sm"
                    />
                    <div className="flex flex-wrap gap-1.5">
                      {GOAL_SUGGESTIONS.map((g) => (
                        <button
                          key={g}
                          type="button"
                          onClick={() => setCareerGoals(g)}
                          className="text-[11px] px-2.5 py-1 rounded-full bg-muted/70 hover:bg-primary/10 hover:text-primary text-muted-foreground transition-colors text-left"
                        >
                          + {g}
                        </button>
                      ))}
                    </div>
                  </div>

                  <Button
                    onClick={handleGetRecommendations}
                    disabled={isLoading}
                    className="w-full"
                    size="lg"
                  >
                    {isLoading ? (
                      <>
                        <div className="w-4 h-4 border-2 border-primary-foreground border-t-transparent rounded-full animate-spin mr-2" />
                        Analyzing Your Career Profile...
                      </>
                    ) : (
                      <>
                        <TrendingUp className="mr-2 h-5 w-5" />
                        Generate AI Career Roadmap
                      </>
                    )}
                  </Button>
                </Card>
              </div>

              {/* RIGHT: Executive Career Report Panel (7 cols) */}
              <div className="lg:col-span-7">
                <Card className="p-5 sm:p-7 border-border/80 min-h-[540px] flex flex-col">
                  <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-border/70">
                    <div>
                      <Badge variant="outline" className="text-[10px] mb-1 text-primary border-primary/30">
                        AI Career Blueprint
                      </Badge>
                      <h2 className="text-xl font-bold flex items-center gap-2">
                        Personalized Career Roadmap
                      </h2>
                    </div>

                    {recommendations && (
                      <div className="flex flex-wrap items-center gap-2">
                        <Button size="sm" variant="outline" onClick={handleCopyReport} className="h-8 text-xs">
                          {copied ? <Check className="w-3.5 h-3.5 mr-1 text-emerald-500" /> : <Copy className="w-3.5 h-3.5 mr-1" />}
                          {copied ? "Copied" : "Copy"}
                        </Button>
                        <Button size="sm" variant="outline" onClick={handleDownloadReport} className="h-8 text-xs">
                          <Download className="w-3.5 h-3.5 mr-1" /> Export .md
                        </Button>
                        <Button size="sm" onClick={() => navigate("/career-opportunities")} className="h-8 text-xs">
                          <Rocket className="w-3.5 h-3.5 mr-1" /> Find Opportunities
                        </Button>
                      </div>
                    )}
                  </div>

                  {recommendations ? (
                    <div className="mt-5 space-y-4">
                      {/* Snapshot Metadata Bar */}
                      <div className="flex flex-wrap items-center gap-2 p-3 rounded-xl bg-muted/40 border border-border/60 text-xs">
                        {educationLevel && (
                          <Badge variant="secondary" className="capitalize gap-1">
                            <GraduationCap className="w-3 h-3" /> {educationLevel}
                          </Badge>
                        )}
                        {location && (
                          <Badge variant="outline" className="gap-1">
                            <MapPin className="w-3 h-3" /> {location}
                          </Badge>
                        )}
                        {selectedInterests.slice(0, 4).map((i) => (
                          <Badge key={i} variant="outline" className="border-primary/30 text-primary bg-primary/5">
                            {i}
                          </Badge>
                        ))}
                      </div>

                      <div className="prose prose-sm sm:prose-base max-w-none dark:prose-invert prose-headings:font-bold prose-headings:text-foreground prose-a:text-primary prose-strong:text-foreground overflow-y-auto max-h-[760px] pr-2">
                        <ReactMarkdown>{recommendations}</ReactMarkdown>
                      </div>
                    </div>
                  ) : (
                    <div className="flex-1 flex flex-col justify-center py-8 space-y-6">
                      <div className="text-center max-w-md mx-auto space-y-2">
                        <div className="w-14 h-14 rounded-2xl bg-primary/10 text-primary flex items-center justify-center mx-auto">
                          <GraduationCap className="w-7 h-7" />
                        </div>
                        <h3 className="text-lg font-bold">Ready to chart your STEM trajectory?</h3>
                        <p className="text-sm text-muted-foreground">
                          Complete the 4-step profile on the left (or pick a quick-start preset above) to generate your structured report covering:
                        </p>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        {ROADMAP_PILLARS.map((item) => (
                          <div key={item.title} className="p-4 rounded-xl border border-border/60 bg-muted/20 flex items-start gap-3">
                            <div className="w-9 h-9 rounded-lg bg-primary/10 text-primary flex items-center justify-center shrink-0">
                              <item.icon className="w-4 h-4" />
                            </div>
                            <div>
                              <p className="font-semibold text-sm">{item.title}</p>
                              <p className="text-xs text-muted-foreground mt-0.5">{item.desc}</p>
                            </div>
                          </div>
                        ))}
                      </div>

                      <div className="p-4 rounded-xl border border-emerald-500/20 bg-emerald-500/5 flex flex-wrap items-center justify-between gap-3 text-xs">
                        <div className="flex items-center gap-2">
                          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                          <span>Tailored for Nigerian universities (UI, OAU, UNILAG, ABU, FUTO) & global scholarship pipelines.</span>
                        </div>
                        <Button variant="link" size="sm" className="h-auto p-0 text-xs" onClick={() => navigate("/career-opportunities")}>
                          Browse Live Grants & Internships →
                        </Button>
                      </div>
                    </div>
                  )}
                </Card>
              </div>
            </div>
          </TabsContent>

          <TabsContent value="history">
            <Card className="p-5 sm:p-6 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-xl font-bold flex items-center gap-2">
                    <History className="w-5 h-5 text-primary" /> Saved Career Assessments
                  </h2>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    Reload any past career report into the studio or revisit recommended institutions and skill plans.
                  </p>
                </div>
                {assessmentHistory.length > 0 && (
                  <div className="relative w-full sm:w-64">
                    <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                    <Input
                      value={historySearch}
                      onChange={(e) => setHistorySearch(e.target.value)}
                      placeholder="Search past roadmaps..."
                      className="pl-8 h-9 text-xs"
                    />
                  </div>
                )}
              </div>

              {filteredHistory.length === 0 ? (
                <div className="text-center text-muted-foreground py-14 border border-dashed rounded-xl">
                  <BookOpen className="w-12 h-12 mx-auto mb-3 opacity-25" />
                  <p className="font-medium">No saved assessments found</p>
                  <p className="text-xs mt-1">Generate a career roadmap in the Studio tab to save it here automatically.</p>
                </div>
              ) : (
                <div className="space-y-3">
                  {filteredHistory.map((assessment) => (
                    <div key={assessment.id} className="border border-border/80 rounded-xl overflow-hidden bg-card">
                      <div
                        className="p-4 hover:bg-muted/30 transition-colors flex flex-wrap items-center justify-between gap-3 cursor-pointer"
                        onClick={() => setExpandedHistory(expandedHistory === assessment.id ? null : assessment.id)}
                      >
                        <div className="space-y-1.5 min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <Badge variant="outline" className="capitalize">{assessment.education_level || "General"}</Badge>
                            {assessment.location && (
                              <span className="text-xs text-muted-foreground flex items-center gap-1">
                                <Building2 className="w-3 h-3" /> {assessment.location}
                              </span>
                            )}
                            <span className="text-xs text-muted-foreground">
                              {new Date(assessment.created_at).toLocaleDateString()}
                            </span>
                          </div>
                          <div className="flex flex-wrap gap-1">
                            {assessment.interests?.slice(0, 4).map((interest) => (
                              <Badge key={interest} variant="secondary" className="text-xs">{interest}</Badge>
                            ))}
                            {assessment.interests && assessment.interests.length > 4 && (
                              <Badge variant="secondary" className="text-xs">+{assessment.interests.length - 4}</Badge>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={(e) => {
                              e.stopPropagation();
                              loadFromHistory(assessment);
                            }}
                          >
                            Load in Studio
                          </Button>
                          {expandedHistory === assessment.id ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                        </div>
                      </div>

                      {expandedHistory === assessment.id && (
                        <div className="p-4 sm:p-5 border-t border-border/70 bg-muted/15 space-y-4">
                          {assessment.career_goals && (
                            <div className="text-sm">
                              <span className="font-semibold">Goal: </span>
                              <span className="text-muted-foreground">{assessment.career_goals}</span>
                            </div>
                          )}
                          {assessment.ai_recommendations?.content && (
                            <div className="prose prose-sm max-w-none dark:prose-invert max-h-96 overflow-y-auto bg-background p-4 rounded-xl border border-border/60">
                              <ReactMarkdown>{assessment.ai_recommendations.content}</ReactMarkdown>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </Card>
          </TabsContent>
        </Tabs>
      </div>
    </div>
  );
}
