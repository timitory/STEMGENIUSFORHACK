import { useState, useEffect, useCallback, useMemo } from "react";
import * as XLSX from "xlsx";
import { supabase } from "@/integrations/supabase/client";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Progress } from "@/components/ui/progress";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  ArrowLeft,
  BarChart3,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  Eye,
  FileSpreadsheet,
  Lock,
  LockOpen,
  Search,
  Settings,
  Trophy,
  Users,
  XCircle,
  Calculator,
  Calendar,
  AlertCircle,
  Loader2,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import { toast } from "sonner";
import { formatHMS } from "@/lib/challengeArenaUtils";

export interface AnalyticsQuizMeta {
  id: string;
  creator_id: string;
  title: string;
  description?: string | null;
  subject: string;
  topic?: string | null;
  difficulty: string;
  quiz_code: string;
  is_public?: boolean;
  is_timed?: boolean;
  total_time?: number | null;
  total_questions?: number | null;
  is_closed?: boolean;
  closed_at?: string | null;
  availability_mode?: "always" | "scheduled" | "duration" | string;
  available_from?: string | null;
  available_until?: string | null;
  availability_duration_minutes?: number | null;
  activated_at?: string | null;
  allow_calculator?: boolean;
  created_at?: string;
}

export interface AnalyticsAttemptRow {
  id: string;
  user_id: string | null;
  participant_name: string;
  participant_class: string | null;
  attempt_number: number;
  status: "in_progress" | "completed" | "expired" | string;
  score: number;
  max_score: number;
  total_points: number;
  percentage: number;
  correct_answers: number;
  incorrect_answers: number;
  unanswered_questions: number;
  total_questions: number;
  time_taken: number | null;
  started_at: string;
  expires_at: string | null;
  submitted_at: string | null;
  completed_at: string | null;
  answers: Array<number | null>;
}

export interface QuestionStatRow {
  question_id: string;
  order_index: number;
  question: string;
  options: string[];
  correct_answer: number;
  explanation?: string | null;
  points: number;
  answered_count: number;
  correct_count: number;
  incorrect_count: number;
  skipped_count: number;
  accuracy_pct: number;
  option_counts: number[];
}

export interface AnalyticsResponse {
  quiz: AnalyticsQuizMeta;
  availability: {
    is_open: boolean;
    reason: string;
    message: string;
    opens_at?: string | null;
    closes_at?: string | null;
  };
  summary: {
    total_attempts: number;
    completed_attempts: number;
    in_progress_attempts: number;
    unique_participants: number;
    average_score: number;
    average_percentage: number;
    highest_score: number;
    lowest_score: number;
    average_time_seconds: number;
    pass_rate: number;
  };
  attempts: AnalyticsAttemptRow[];
  question_analysis: QuestionStatRow[];
}

interface QuizCreatorAnalyticsProps {
  quizId: string;
  onBack: () => void;
  onQuizUpdated?: () => void;
  onPreviewQuiz?: (quizCode: string) => void;
}

function toDatetimeLocalValue(iso?: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => n.toString().padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(
    d.getMinutes()
  )}`;
}

export function QuizCreatorAnalytics({
  quizId,
  onBack,
  onQuizUpdated,
  onPreviewQuiz,
}: QuizCreatorAnalyticsProps) {
  const [data, setData] = useState<AnalyticsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Filters & pagination for Individual Attempts
  const [searchQuery, setSearchQuery] = useState("");
  const [classFilter, setClassFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [sortBy, setSortBy] = useState<"newest" | "highest" | "lowest" | "fastest">("newest");
  const [page, setPage] = useState(1);
  const PAGE_SIZE = 15;

  // Attempt Detail Modal
  const [selectedAttemptDetail, setSelectedAttemptDetail] = useState<{
    attempt: AnalyticsAttemptRow;
    questions: Array<{
      id: string;
      question: string;
      options: string[];
      correct_answer: number;
      explanation?: string | null;
      points: number;
    }>;
  } | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);

  // Quiz Settings & Availability Controls
  const [availabilityMode, setAvailabilityMode] = useState<"always" | "scheduled" | "duration">("always");
  const [availableFrom, setAvailableFrom] = useState("");
  const [availableUntil, setAvailableUntil] = useState("");
  const [availabilityDurationMins, setAvailabilityDurationMins] = useState("60");
  const [allowCalculator, setAllowCalculator] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);
  const [togglingClose, setTogglingClose] = useState(false);

  const callRpc = async <T,>(fn: string, params: Record<string, unknown>): Promise<T> => {
    const client = supabase as unknown as {
      rpc: (name: string, args: Record<string, unknown>) => Promise<{ data: T | null; error: Error | null }>;
    };
    const { data: res, error: rpcErr } = await client.rpc(fn, params);
    if (rpcErr) throw rpcErr;
    return res as T;
  };

  const updateQuizFields = async (id: string, fields: Record<string, unknown>) => {
    const client = supabase as unknown as {
      from: (table: string) => {
        update: (vals: Record<string, unknown>) => {
          eq: (col: string, val: string) => Promise<{ error: Error | null }>;
        };
      };
    };
    const { error: updErr } = await client.from("quizzes").update(fields).eq("id", id);
    if (updErr) throw updErr;
  };

  const loadAnalytics = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const parsed = await callRpc<AnalyticsResponse>("get_quiz_creator_analytics", {
        p_quiz_id: quizId,
      });
      setData(parsed);

      setAvailabilityMode(
        (parsed.quiz.availability_mode as "always" | "scheduled" | "duration") || "always"
      );
      setAvailableFrom(toDatetimeLocalValue(parsed.quiz.available_from));
      setAvailableUntil(toDatetimeLocalValue(parsed.quiz.available_until));
      setAvailabilityDurationMins(String(parsed.quiz.availability_duration_minutes || 60));
      setAllowCalculator(Boolean(parsed.quiz.allow_calculator));
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to load quiz analytics");
    } finally {
      setLoading(false);
    }
  }, [quizId]);

  useEffect(() => {
    void loadAnalytics();
  }, [loadAnalytics]);

  const shareLink = data?.quiz.quiz_code
    ? `${window.location.origin}/stem-challenge-arena?code=${data.quiz.quiz_code}`
    : "";

  const handleCopyShareLink = async () => {
    if (!shareLink) return;
    try {
      await navigator.clipboard.writeText(shareLink);
      toast.success("Quiz link copied! Anyone can open this link to take the quiz.");
    } catch {
      toast.info(`Share Code: ${data?.quiz.quiz_code}`);
    }
  };

  const handleInspectAttempt = async (attemptId: string) => {
    setLoadingDetail(true);
    try {
      const detail = await callRpc<{
        attempt: AnalyticsAttemptRow & { user_answers?: Array<number | null> };
        questions: Array<{
          id: string;
          question: string;
          options: string[];
          correct_answer: number;
          explanation?: string | null;
          points: number;
        }>;
      }>("get_quiz_attempt_detail", { p_attempt_id: attemptId, p_attempt_token: null });
      setSelectedAttemptDetail({
        attempt: detail.attempt,
        questions: detail.questions || [],
      });
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Could not load attempt breakdown");
    } finally {
      setLoadingDetail(false);
    }
  };

  const handleToggleClosed = async () => {
    if (!data) return;
    setTogglingClose(true);
    try {
      const nextClosed = !data.quiz.is_closed;
      await updateQuizFields(data.quiz.id, {
        is_closed: nextClosed,
        closed_at: nextClosed ? new Date().toISOString() : null,
        updated_at: new Date().toISOString(),
      });
      toast.success(nextClosed ? "Quiz manually closed. New attempts are blocked." : "Quiz reopened!");
      await loadAnalytics();
      onQuizUpdated?.();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Failed to update quiz status");
    } finally {
      setTogglingClose(false);
    }
  };

  const handleSaveSettings = async () => {
    if (!data) return;
    if (availabilityMode === "scheduled" && availableFrom && availableUntil) {
      if (new Date(availableUntil).getTime() <= new Date(availableFrom).getTime()) {
        toast.error("Closing date/time must be after opening date/time.");
        return;
      }
    }
    if (availabilityMode === "duration") {
      const mins = parseInt(availabilityDurationMins, 10);
      if (!Number.isFinite(mins) || mins < 1) {
        toast.error("Availability duration must be at least 1 minute.");
        return;
      }
    }

    setSavingSettings(true);
    try {
      const updates: Record<string, unknown> = {
        availability_mode: availabilityMode,
        allow_calculator: allowCalculator,
        updated_at: new Date().toISOString(),
      };

      if (availabilityMode === "scheduled") {
        updates.available_from = availableFrom ? new Date(availableFrom).toISOString() : null;
        updates.available_until = availableUntil ? new Date(availableUntil).toISOString() : null;
        updates.availability_duration_minutes = null;
      } else if (availabilityMode === "duration") {
        updates.availability_duration_minutes = Math.max(1, parseInt(availabilityDurationMins, 10) || 60);
        updates.activated_at = data.quiz.activated_at || new Date().toISOString();
        updates.available_from = null;
        updates.available_until = null;
      } else {
        updates.available_from = null;
        updates.available_until = null;
        updates.availability_duration_minutes = null;
      }

      await updateQuizFields(data.quiz.id, updates);

      toast.success("Quiz availability & assessment settings saved!");
      await loadAnalytics();
      onQuizUpdated?.();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Could not save quiz settings");
    } finally {
      setSavingSettings(false);
    }
  };

  const distinctClasses = useMemo(() => {
    if (!data) return [];
    const set = new Set<string>();
    data.attempts.forEach((a) => {
      if (a.participant_class) set.add(a.participant_class);
    });
    return Array.from(set).sort();
  }, [data]);

  const filteredAttempts = useMemo(() => {
    if (!data) return [];
    const q = searchQuery.toLowerCase().trim();
    const list = data.attempts.filter((a) => {
      if (q) {
        const matchesName = (a.participant_name || "").toLowerCase().includes(q);
        const matchesClass = (a.participant_class || "").toLowerCase().includes(q);
        if (!matchesName && !matchesClass) return false;
      }
      if (classFilter !== "all" && (a.participant_class || "") !== classFilter) return false;
      if (statusFilter !== "all" && a.status !== statusFilter) return false;
      return true;
    });

    list.sort((a, b) => {
      if (sortBy === "highest") return b.score - a.score;
      if (sortBy === "lowest") return a.score - b.score;
      if (sortBy === "fastest") return (a.time_taken ?? 999999) - (b.time_taken ?? 999999);
      return (
        new Date(b.submitted_at || b.started_at).getTime() -
        new Date(a.submitted_at || a.started_at).getTime()
      );
    });

    return list;
  }, [data, searchQuery, classFilter, statusFilter, sortBy]);

  const participantRollup = useMemo(() => {
    if (!data) return [];
    const map = new Map<
      string,
      {
        key: string;
        name: string;
        className: string;
        attempts: number;
        completed: number;
        bestScore: number;
        bestPct: number;
        latestScore: number;
        avgTime: number;
        latestAt: string;
      }
    >();

    data.attempts.forEach((a) => {
      const key = (a.user_id || a.participant_name || a.id).toLowerCase();
      const existing = map.get(key);
      if (!existing) {
        map.set(key, {
          key,
          name: a.participant_name,
          className: a.participant_class || "—",
          attempts: 1,
          completed: a.status === "completed" ? 1 : 0,
          bestScore: a.score,
          bestPct: Number(a.percentage || 0),
          latestScore: a.score,
          avgTime: a.time_taken || 0,
          latestAt: a.submitted_at || a.started_at,
        });
      } else {
        existing.attempts += 1;
        if (a.status === "completed") existing.completed += 1;
        existing.bestScore = Math.max(existing.bestScore, a.score);
        existing.bestPct = Math.max(existing.bestPct, Number(a.percentage || 0));
      }
    });

    const q = searchQuery.toLowerCase().trim();
    return Array.from(map.values()).filter(
      (p) => !q || p.name.toLowerCase().includes(q) || p.className.toLowerCase().includes(q)
    );
  }, [data, searchQuery]);

  const totalPages = Math.max(1, Math.ceil(filteredAttempts.length / PAGE_SIZE));
  const pagedAttempts = filteredAttempts.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  const exportAnalytics = (format: "csv" | "xlsx") => {
    if (!data) return;
    const rows = filteredAttempts.map((a) => ({
      Participant_Name: a.participant_name,
      Class: a.participant_class || "",
      Attempt_Number: a.attempt_number,
      Status: a.status,
      Score: a.score,
      Max_Score: a.max_score,
      Percentage: `${a.percentage}%`,
      Correct_Answers: a.correct_answers,
      Incorrect_Answers: a.incorrect_answers,
      Unanswered: a.unanswered_questions,
      Total_Questions: a.total_questions,
      Time_Taken: a.time_taken ? formatHMS(a.time_taken) : "—",
      Started_At: a.started_at ? new Date(a.started_at).toLocaleString() : "",
      Submitted_At: a.submitted_at ? new Date(a.submitted_at).toLocaleString() : "",
    }));

    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Attempts");

    const qRows = data.question_analysis.map((q, idx) => ({
      Question_No: idx + 1,
      Question: q.question,
      Points: q.points,
      Correct_Count: q.correct_count,
      Incorrect_Count: q.incorrect_count,
      Skipped_Count: q.skipped_count,
      Accuracy_Pct: `${q.accuracy_pct}%`,
    }));
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(qRows), "Question_Analysis");

    const safeSlug = (data.quiz.title || data.quiz.quiz_code)
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .slice(0, 40);

    if (format === "xlsx") {
      XLSX.writeFile(wb, `${safeSlug}-analytics.xlsx`);
    } else {
      const csvStr = XLSX.utils.sheet_to_csv(ws);
      const blob = new Blob([csvStr], { type: "text/csv;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${safeSlug}-attempts.csv`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    }
    toast.success(`Analytics exported as ${format.toUpperCase()}`);
  };

  if (loading) {
    return (
      <Card className="p-10 text-center space-y-3">
        <Loader2 className="w-8 h-8 mx-auto animate-spin text-primary" />
        <p className="text-sm text-muted-foreground">Loading quiz analytics & participant records...</p>
      </Card>
    );
  }

  if (error || !data) {
    return (
      <Card className="p-8 text-center space-y-4">
        <AlertCircle className="w-10 h-10 mx-auto text-destructive" />
        <p className="text-sm text-foreground font-medium">{error || "Unable to load analytics"}</p>
        <Button variant="outline" onClick={onBack}>
          <ArrowLeft className="w-4 h-4 mr-2" /> Back
        </Button>
      </Card>
    );
  }

  const { quiz, availability, summary, question_analysis } = data;

  return (
    <div className="space-y-5">
      {/* Header Bar */}
      <Card className="p-4 sm:p-5 bg-card border-border/70 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <Button variant="ghost" size="icon" onClick={onBack} className="shrink-0 mt-0.5">
              <ArrowLeft className="w-5 h-5" />
            </Button>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-xl font-bold text-foreground">{quiz.title}</h2>
                <Badge variant={availability.is_open ? "default" : "destructive"}>
                  {availability.is_open
                    ? "Open"
                    : availability.reason === "closed"
                    ? "Closed Manually"
                    : availability.reason === "not_started"
                    ? "Scheduled (Upcoming)"
                    : "Expired"}
                </Badge>
                {quiz.allow_calculator && (
                  <Badge variant="outline" className="text-primary border-primary/40">
                    <Calculator className="w-3 h-3 mr-1" /> Calculator On
                  </Badge>
                )}
              </div>
              <p className="text-xs sm:text-sm text-muted-foreground mt-1">
                {quiz.subject} • Code: <code className="font-mono font-bold text-primary">{quiz.quiz_code}</code> •{" "}
                {quiz.is_timed ? `Timer: ${formatHMS(quiz.total_time || 0)}` : "Untimed"}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" size="sm" onClick={handleCopyShareLink}>
              <Copy className="w-3.5 h-3.5 mr-1.5" />
              Copy Share Link
            </Button>
            {onPreviewQuiz && (
              <Button variant="outline" size="sm" onClick={() => onPreviewQuiz(quiz.quiz_code)}>
                <Eye className="w-3.5 h-3.5 mr-1.5" />
                Open Quiz View
              </Button>
            )}
            <Button
              variant={quiz.is_closed ? "default" : "destructive"}
              size="sm"
              disabled={togglingClose}
              onClick={handleToggleClosed}
            >
              {quiz.is_closed ? (
                <>
                  <LockOpen className="w-3.5 h-3.5 mr-1.5" /> Reopen Quiz
                </>
              ) : (
                <>
                  <Lock className="w-3.5 h-3.5 mr-1.5" /> Close Quiz
                </>
              )}
            </Button>
          </div>
        </div>
      </Card>

      {/* Main Analytics Tabs */}
      <Tabs defaultValue="overview" className="space-y-4">
        <TabsList className="grid grid-cols-2 sm:grid-cols-5 w-full h-auto gap-1 p-1">
          <TabsTrigger value="overview" className="text-xs sm:text-sm py-2">
            Overview
          </TabsTrigger>
          <TabsTrigger value="attempts" className="text-xs sm:text-sm py-2">
            Attempts ({data.attempts.length})
          </TabsTrigger>
          <TabsTrigger value="participants" className="text-xs sm:text-sm py-2">
            Participants ({summary.unique_participants})
          </TabsTrigger>
          <TabsTrigger value="questions" className="text-xs sm:text-sm py-2">
            Questions ({question_analysis.length})
          </TabsTrigger>
          <TabsTrigger value="settings" className="text-xs sm:text-sm py-2">
            Settings
          </TabsTrigger>
        </TabsList>

        {/* OVERVIEW TAB */}
        <TabsContent value="overview" className="space-y-4">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <Card className="p-4">
              <p className="text-xs text-muted-foreground flex items-center gap-1.5">
                <Users className="w-3.5 h-3.5 text-primary" /> Total Attempts
              </p>
              <p className="text-2xl font-bold mt-1">{summary.total_attempts}</p>
              <p className="text-[11px] text-muted-foreground">
                {summary.completed_attempts} completed • {summary.unique_participants} unique
              </p>
            </Card>
            <Card className="p-4">
              <p className="text-xs text-muted-foreground flex items-center gap-1.5">
                <BarChart3 className="w-3.5 h-3.5 text-primary" /> Average Score
              </p>
              <p className="text-2xl font-bold mt-1">{summary.average_percentage}%</p>
              <p className="text-[11px] text-muted-foreground">{summary.average_score} pts mean</p>
            </Card>
            <Card className="p-4">
              <p className="text-xs text-muted-foreground flex items-center gap-1.5">
                <Trophy className="w-3.5 h-3.5 text-accent" /> High / Low Score
              </p>
              <p className="text-2xl font-bold mt-1">
                {summary.highest_score} <span className="text-sm font-normal text-muted-foreground">/ {summary.lowest_score}</span>
              </p>
              <p className="text-[11px] text-muted-foreground">Pass rate (≥50%): {summary.pass_rate}%</p>
            </Card>
            <Card className="p-4">
              <p className="text-xs text-muted-foreground flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5 text-primary" /> Avg Completion Time
              </p>
              <p className="text-2xl font-bold font-mono mt-1">{formatHMS(summary.average_time_seconds)}</p>
              <p className="text-[11px] text-muted-foreground">{availability.message}</p>
            </Card>
          </div>

          <Card className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h4 className="font-semibold text-sm">Export Assessment Report</h4>
              <p className="text-xs text-muted-foreground">
                Download participant scores, class tags, timestamps, and question-by-question breakdown.
              </p>
            </div>
            <div className="flex gap-2">
              <Button variant="outline" size="sm" onClick={() => exportAnalytics("csv")}>
                <Download className="w-3.5 h-3.5 mr-1.5" /> Export CSV
              </Button>
              <Button size="sm" onClick={() => exportAnalytics("xlsx")}>
                <FileSpreadsheet className="w-3.5 h-3.5 mr-1.5" /> Export Excel (.xlsx)
              </Button>
            </div>
          </Card>
        </TabsContent>

        {/* INDIVIDUAL ATTEMPTS TAB */}
        <TabsContent value="attempts" className="space-y-4">
          <Card className="p-4 space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
              <div className="relative">
                <Search className="w-4 h-4 absolute left-2.5 top-2.5 text-muted-foreground" />
                <Input
                  value={searchQuery}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    setPage(1);
                  }}
                  placeholder="Search participant or class..."
                  className="pl-8 text-xs sm:text-sm"
                />
              </div>

              <Select
                value={classFilter}
                onValueChange={(v) => {
                  setClassFilter(v);
                  setPage(1);
                }}
              >
                <SelectTrigger className="text-xs sm:text-sm">
                  <SelectValue placeholder="Filter by class" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Classes</SelectItem>
                  {distinctClasses.map((cls) => (
                    <SelectItem key={cls} value={cls}>
                      {cls}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              <Select
                value={statusFilter}
                onValueChange={(v) => {
                  setStatusFilter(v);
                  setPage(1);
                }}
              >
                <SelectTrigger className="text-xs sm:text-sm">
                  <SelectValue placeholder="Filter by status" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Statuses</SelectItem>
                  <SelectItem value="completed">Completed</SelectItem>
                  <SelectItem value="in_progress">In Progress</SelectItem>
                </SelectContent>
              </Select>

              <Select value={sortBy} onValueChange={(v) => setSortBy(v as "newest" | "highest" | "lowest" | "fastest")}>
                <SelectTrigger className="text-xs sm:text-sm">
                  <SelectValue placeholder="Sort attempts" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="newest">Newest First</SelectItem>
                  <SelectItem value="highest">Highest Score</SelectItem>
                  <SelectItem value="lowest">Lowest Score</SelectItem>
                  <SelectItem value="fastest">Fastest Completion</SelectItem>
                </SelectContent>
              </Select>
            </div>

            {pagedAttempts.length === 0 ? (
              <div className="py-10 text-center text-sm text-muted-foreground">
                No quiz attempts match the current filter.
              </div>
            ) : (
              <div className="space-y-2.5">
                {pagedAttempts.map((a) => (
                  <Card key={a.id} className="p-3.5 bg-secondary/25 border-border/60">
                    <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-semibold text-sm text-foreground">{a.participant_name}</span>
                          {a.participant_class && (
                            <Badge variant="outline" className="text-[11px]">
                              {a.participant_class}
                            </Badge>
                          )}
                          <Badge variant="secondary" className="text-[11px]">
                            Attempt #{a.attempt_number}
                          </Badge>
                          <Badge variant={a.status === "completed" ? "default" : "outline"} className="text-[11px]">
                            {a.status === "completed" ? "Completed" : "In Progress"}
                          </Badge>
                        </div>
                        <p className="text-xs text-muted-foreground">
                          Started: {new Date(a.started_at).toLocaleString()}
                          {a.submitted_at ? ` • Submitted: ${new Date(a.submitted_at).toLocaleString()}` : ""}
                          {a.time_taken ? ` • Duration: ${formatHMS(a.time_taken)}` : ""}
                        </p>
                      </div>

                      <div className="flex items-center justify-between md:justify-end gap-4">
                        <div className="text-left md:text-right">
                          <p className="text-base font-bold text-primary">
                            {a.score}/{a.max_score || a.total_points} ({a.percentage}%)
                          </p>
                          <p className="text-[11px] text-muted-foreground">
                            ✓ {a.correct_answers} • ✕ {a.incorrect_answers} • ○ {a.unanswered_questions}
                          </p>
                        </div>

                        <Button
                          size="sm"
                          variant="outline"
                          disabled={loadingDetail}
                          onClick={() => handleInspectAttempt(a.id)}
                        >
                          <Eye className="w-3.5 h-3.5 mr-1.5" /> Inspect
                        </Button>
                      </div>
                    </div>
                  </Card>
                ))}
              </div>
            )}

            {totalPages > 1 && (
              <div className="flex items-center justify-between pt-2">
                <p className="text-xs text-muted-foreground">
                  Page {page} of {totalPages} ({filteredAttempts.length} records)
                </p>
                <div className="flex gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={page <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={page >= totalPages}
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  >
                    <ChevronRight className="w-4 h-4" />
                  </Button>
                </div>
              </div>
            )}
          </Card>
        </TabsContent>

        {/* PARTICIPANTS SUMMARY TAB */}
        <TabsContent value="participants" className="space-y-3">
          <Card className="p-4 space-y-3">
            {participantRollup.length === 0 ? (
              <p className="text-sm text-muted-foreground text-center py-8">No participants yet.</p>
            ) : (
              <div className="space-y-2">
                {participantRollup.map((p) => (
                  <Card key={p.key} className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-secondary/20">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-sm">{p.name}</span>
                        {p.className !== "—" && <Badge variant="outline">{p.className}</Badge>}
                      </div>
                      <p className="text-xs text-muted-foreground">
                        {p.attempts} attempt(s) ({p.completed} completed)
                      </p>
                    </div>
                    <div className="text-left sm:text-right">
                      <p className="text-sm font-bold text-primary">Best: {p.bestScore} pts ({p.bestPct}%)</p>
                    </div>
                  </Card>
                ))}
              </div>
            )}
          </Card>
        </TabsContent>

        {/* QUESTION ANALYSIS TAB */}
        <TabsContent value="questions" className="space-y-3">
          {question_analysis.map((q, idx) => (
            <Card key={q.question_id} className="p-4 space-y-3">
              <div className="flex items-start justify-between gap-3">
                <p className="font-semibold text-sm text-foreground">
                  Q{idx + 1}. {q.question}
                </p>
                <Badge variant={q.accuracy_pct >= 60 ? "default" : "destructive"} className="shrink-0">
                  {q.accuracy_pct}% correct
                </Badge>
              </div>
              <Progress value={q.accuracy_pct} className="h-2" />
              <div className="flex flex-wrap gap-3 text-xs text-muted-foreground">
                <span className="text-primary font-medium">Correct: {q.correct_count}</span>
                <span className="text-destructive font-medium">Incorrect: {q.incorrect_count}</span>
                <span>Skipped: {q.skipped_count}</span>
                <span>Points: {q.points}</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                {(q.options || []).map((opt, optIdx) => {
                  const chosenCount = q.option_counts?.[optIdx] || 0;
                  const isCorrect = optIdx === q.correct_answer;
                  return (
                    <div
                      key={optIdx}
                      className={`text-xs p-2.5 rounded-lg border flex items-center justify-between gap-2 ${
                        isCorrect
                          ? "border-primary bg-primary/10 font-medium"
                          : "border-border bg-secondary/40"
                      }`}
                    >
                      <span className="truncate">
                        {String.fromCharCode(65 + optIdx)}. {opt}
                      </span>
                      <Badge variant={isCorrect ? "default" : "secondary"} className="shrink-0 text-[10px]">
                        {chosenCount} selected
                      </Badge>
                    </div>
                  );
                })}
              </div>
            </Card>
          ))}
        </TabsContent>

        {/* SETTINGS & AVAILABILITY CONTROLS TAB */}
        <TabsContent value="settings" className="space-y-4">
          <Card className="p-5 space-y-5">
            <div className="flex items-center gap-2 border-b border-border pb-3">
              <Settings className="w-4 h-4 text-primary" />
              <h3 className="font-semibold text-base">Quiz Availability & Assessment Controls</h3>
            </div>

            <div className="space-y-3">
              <Label className="text-sm font-medium flex items-center gap-2">
                <Calendar className="w-4 h-4 text-primary" />
                Availability Mode
              </Label>
              <Select
                value={availabilityMode}
                onValueChange={(v: "always" | "scheduled" | "duration") => setAvailabilityMode(v)}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="always">Always Open (until manually closed)</SelectItem>
                  <SelectItem value="scheduled">Scheduled Date & Time Window</SelectItem>
                  <SelectItem value="duration">Active for Fixed Duration (Minutes)</SelectItem>
                </SelectContent>
              </Select>
            </div>

            {availabilityMode === "scheduled" && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3.5 rounded-lg bg-secondary/40 border border-border/60">
                <div>
                  <Label className="text-xs">Opens At</Label>
                  <Input
                    type="datetime-local"
                    value={availableFrom}
                    onChange={(e) => setAvailableFrom(e.target.value)}
                    className="mt-1"
                  />
                </div>
                <div>
                  <Label className="text-xs">Closes At</Label>
                  <Input
                    type="datetime-local"
                    value={availableUntil}
                    onChange={(e) => setAvailableUntil(e.target.value)}
                    className="mt-1"
                  />
                </div>
              </div>
            )}

            {availabilityMode === "duration" && (
              <div className="p-3.5 rounded-lg bg-secondary/40 border border-border/60">
                <Label className="text-xs">Open Duration From Activation (Minutes)</Label>
                <Input
                  type="number"
                  min={1}
                  value={availabilityDurationMins}
                  onChange={(e) => setAvailabilityDurationMins(e.target.value)}
                  className="mt-1 max-w-xs"
                />
              </div>
            )}

            <div className="flex items-center justify-between gap-4 p-3.5 rounded-lg bg-secondary/40 border border-border/60">
              <div>
                <p className="text-sm font-medium flex items-center gap-2">
                  <Calculator className="w-4 h-4 text-primary" />
                  Allow On-Screen Calculator
                </p>
                <p className="text-xs text-muted-foreground">
                  When enabled, participants can use the built-in STEM calculator during their attempt.
                </p>
              </div>
              <Switch checked={allowCalculator} onCheckedChange={setAllowCalculator} />
            </div>

            <div className="flex flex-wrap gap-3">
              <Button onClick={handleSaveSettings} disabled={savingSettings}>
                {savingSettings ? "Saving..." : "Save Availability & Calculator Settings"}
              </Button>
              <Button variant="outline" onClick={handleCopyShareLink}>
                <Copy className="w-4 h-4 mr-2" /> Copy Shareable Quiz Link
              </Button>
            </div>
          </Card>
        </TabsContent>
      </Tabs>

      {/* Individual Attempt Breakdown Modal */}
      <Dialog
        open={Boolean(selectedAttemptDetail)}
        onOpenChange={(open) => {
          if (!open) setSelectedAttemptDetail(null);
        }}
      >
        <DialogContent className="max-w-3xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              Attempt Breakdown — {selectedAttemptDetail?.attempt.participant_name}
              {selectedAttemptDetail?.attempt.participant_class
                ? ` (${selectedAttemptDetail.attempt.participant_class})`
                : ""}
            </DialogTitle>
          </DialogHeader>

          {selectedAttemptDetail && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-center">
                <Card className="p-2.5">
                  <p className="text-[11px] text-muted-foreground">Score</p>
                  <p className="font-bold text-base text-primary">
                    {selectedAttemptDetail.attempt.score}/{selectedAttemptDetail.attempt.max_score}
                  </p>
                </Card>
                <Card className="p-2.5">
                  <p className="text-[11px] text-muted-foreground">Accuracy</p>
                  <p className="font-bold text-base">{selectedAttemptDetail.attempt.percentage}%</p>
                </Card>
                <Card className="p-2.5">
                  <p className="text-[11px] text-muted-foreground">Correct / Wrong</p>
                  <p className="font-bold text-base">
                    {selectedAttemptDetail.attempt.correct_answers} / {selectedAttemptDetail.attempt.incorrect_answers}
                  </p>
                </Card>
                <Card className="p-2.5">
                  <p className="text-[11px] text-muted-foreground">Duration</p>
                  <p className="font-bold font-mono text-base">
                    {formatHMS(selectedAttemptDetail.attempt.time_taken || 0)}
                  </p>
                </Card>
              </div>

              <div className="space-y-3">
                {selectedAttemptDetail.questions.map((q, idx) => {
                  const chosen =
                    Array.isArray((selectedAttemptDetail.attempt as AnalyticsAttemptRow & { user_answers?: Array<number | null> }).user_answers)
                      ? (selectedAttemptDetail.attempt as AnalyticsAttemptRow & { user_answers?: Array<number | null> }).user_answers![idx]
                      : selectedAttemptDetail.attempt.answers?.[idx];
                  const isAnswered = chosen !== null && chosen !== undefined;
                  const isCorrect = isAnswered && chosen === q.correct_answer;

                  return (
                    <Card
                      key={q.id || idx}
                      className={`p-3.5 border ${
                        !isAnswered
                          ? "border-border"
                          : isCorrect
                          ? "border-primary/40 bg-primary/5"
                          : "border-destructive/40 bg-destructive/5"
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2 mb-2">
                        <p className="text-sm font-medium">
                          Q{idx + 1}. {q.question}
                        </p>
                        <Badge variant={isCorrect ? "default" : "secondary"} className="shrink-0">
                          {isCorrect ? `+${q.points}` : "0"}/{q.points}
                        </Badge>
                      </div>
                      <div className="space-y-1.5">
                        {q.options.map((opt, optIdx) => {
                          const isChosen = chosen === optIdx;
                          const isKey = optIdx === q.correct_answer;
                          return (
                            <div
                              key={optIdx}
                              className={`text-xs p-2 rounded border flex items-center gap-2 ${
                                isKey
                                  ? "border-primary bg-primary/10"
                                  : isChosen && !isCorrect
                                  ? "border-destructive bg-destructive/10"
                                  : "border-border/60 bg-background/60"
                              }`}
                            >
                              {isKey && <CheckCircle2 className="w-3.5 h-3.5 text-primary shrink-0" />}
                              {isChosen && !isKey && <XCircle className="w-3.5 h-3.5 text-destructive shrink-0" />}
                              <span className="flex-1">
                                {String.fromCharCode(65 + optIdx)}. {opt}
                              </span>
                              {isChosen && (
                                <span className="text-[10px] font-semibold uppercase text-muted-foreground">
                                  Selected
                                </span>
                              )}
                            </div>
                          );
                        })}
                      </div>
                      {q.explanation && (
                        <p className="text-xs text-muted-foreground mt-2 bg-secondary/50 p-2 rounded">
                          <span className="font-semibold">Explanation: </span>
                          {q.explanation}
                        </p>
                      )}
                    </Card>
                  );
                })}
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
