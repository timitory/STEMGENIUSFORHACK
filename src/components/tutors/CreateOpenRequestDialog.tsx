import { useState, useMemo } from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Plus,
  Trash2,
  Calendar,
  Clock,
  DollarSign,
  Sparkles,
  Loader2,
  ShieldCheck,
  Globe,
} from "lucide-react";
import { toast } from "sonner";
import SUBJECTED from "@/pages/Subjects";
import {
  createTutoringRequest,
  initiateOpenTutoringCheckout,
  DAY_NAMES,
} from "@/lib/openTutoringService";
import {
  TutoringRequest,
  TutoringRequestSchedule,
  TutoringPricingModel,
  TutoringBudgetType,
  TutoringDurationMode,
  TutoringFundingModel,
} from "@/types/tutorMarketplace";

interface CreateOpenRequestDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  studentId: string;
  initialSubject?: string;
  initialTopic?: string;
  onCreated?: (req: TutoringRequest) => void;
}

const TIMEZONES = [
  "Africa/Lagos",
  "Africa/Accra",
  "Africa/Nairobi",
  "Europe/London",
  "America/New_York",
  "UTC",
];

function diffMinutes(start: string, end: string): number {
  const [sh, sm] = start.split(":").map(Number);
  const [eh, em] = end.split(":").map(Number);
  const diff = (eh * 60 + em) - (sh * 60 + sm);
  return diff > 0 ? diff : 60;
}

export function CreateOpenRequestDialog({
  open,
  onOpenChange,
  studentId,
  initialSubject,
  initialTopic,
  onCreated,
}: CreateOpenRequestDialogProps) {
  const [title, setTitle] = useState("");
  const [subject, setSubject] = useState(initialSubject || "Mathematics");
  const [topicInput, setTopicInput] = useState("");
  const [topics, setTopics] = useState<string[]>(initialTopic ? [initialTopic] : []);
  const [description, setDescription] = useState("");
  const [academicLevel, setAcademicLevel] = useState("Undergraduate (100L - 300L)");
  const [preferredLanguage, setPreferredLanguage] = useState("English");
  const [teachingFormat, setTeachingFormat] = useState<"online" | "in_person" | "hybrid">("online");
  const [locationDetails, setLocationDetails] = useState("");
  const [learningObjectives, setLearningObjectives] = useState("");
  const [expectedOutcomes, setExpectedOutcomes] = useState("");

  // Budget
  const [pricingModel, setPricingModel] = useState<TutoringPricingModel>("per_hour");
  const [budgetType, setBudgetType] = useState<TutoringBudgetType>("fixed");
  const [budgetFixed, setBudgetFixed] = useState<string>("5000");
  const [budgetMin, setBudgetMin] = useState<string>("3500");
  const [budgetMax, setBudgetMax] = useState<string>("7000");

  // Duration & Flexible Schedule
  const [durationMode, setDurationMode] = useState<TutoringDurationMode>("weekly_recurring");
  const [totalWeeks, setTotalWeeks] = useState<number>(4);
  const [sessionDurationMinutes, setSessionDurationMinutes] = useState<number>(90);
  const [startDate, setStartDate] = useState<string>(() => {
    const d = new Date();
    d.setDate(d.getDate() + 2);
    return d.toISOString().split("T")[0];
  });
  const [endDate, setEndDate] = useState<string>("");
  const [applicationDeadline, setApplicationDeadline] = useState<string>("");
  const [timezone, setTimezone] = useState<string>("Africa/Lagos");
  const [isScheduleFlexible, setIsScheduleFlexible] = useState<boolean>(true);
  const [unavailableNotes, setUnavailableNotes] = useState<string>("");

  const [schedules, setSchedules] = useState<TutoringRequestSchedule[]>([
    {
      schedule_kind: "recurring_weekly",
      day_of_week: 1, // Monday
      slot_index: 1,
      start_time: "16:00",
      end_time: "18:00",
      duration_minutes: 120,
      is_flexible: false,
    },
    {
      schedule_kind: "recurring_weekly",
      day_of_week: 3, // Wednesday
      slot_index: 1,
      start_time: "17:00",
      end_time: "19:00",
      duration_minutes: 120,
      is_flexible: false,
    },
  ]);

  // Funding policy
  const [fundingModel, setFundingModel] = useState<TutoringFundingModel>("unfunded_first");
  const [allowUnfundedApplications, setAllowUnfundedApplications] = useState<boolean>(true);
  const [submitting, setSubmitting] = useState(false);

  const subjectOptions = useMemo(
    () => Array.from(new Set([...SUBJECTED.map((s) => s.value), "Anatomy", "Physiology", "Pathology", "Pharmacology", "Python Programming"])).sort(),
    []
  );

  // Compute expected total sessions & hours dynamically
  const computedTotals = useMemo(() => {
    if (durationMode === "one_time") {
      const hrs = Number(((schedules[0]?.duration_minutes || sessionDurationMinutes) / 60).toFixed(2));
      return { totalSessions: 1, totalHours: hrs, sessionsPerWeek: 1 };
    }
    const perWeek = Math.max(1, schedules.length);
    const weeks = durationMode === "multiple_sessions" ? 1 : Math.max(1, totalWeeks);
    const totalSessions = perWeek * weeks;
    const weeklyMins = schedules.reduce((acc, s) => acc + (s.duration_minutes || sessionDurationMinutes), 0);
    const totalHours = Number((((weeklyMins || sessionDurationMinutes) * weeks) / 60).toFixed(2));
    return { totalSessions, totalHours, sessionsPerWeek: perWeek };
  }, [durationMode, schedules, totalWeeks, sessionDurationMinutes]);

  const addTopic = () => {
    const t = topicInput.trim();
    if (!t || topics.includes(t)) return;
    setTopics((prev) => [...prev, t]);
    setTopicInput("");
  };

  const addScheduleSlot = () => {
    setSchedules((prev) => [
      ...prev,
      {
        schedule_kind: durationMode === "one_time" ? "one_time" : "recurring_weekly",
        day_of_week: 5,
        slot_index: prev.length + 1,
        specific_date: durationMode === "one_time" ? startDate : null,
        start_time: "15:00",
        end_time: "17:00",
        duration_minutes: 120,
        is_flexible: isScheduleFlexible,
      },
    ]);
  };

  const updateScheduleSlot = (idx: number, patch: Partial<TutoringRequestSchedule>) => {
    setSchedules((prev) =>
      prev.map((slot, i) => {
        if (i !== idx) return slot;
        const next = { ...slot, ...patch };
        if (patch.start_time || patch.end_time) {
          next.duration_minutes = diffMinutes(next.start_time, next.end_time);
        }
        return next;
      })
    );
  };

  const removeScheduleSlot = (idx: number) => {
    setSchedules((prev) => prev.filter((_, i) => i !== idx));
  };

  const estimatedTotalFundingNGN = useMemo(() => {
    const refVal =
      budgetType === "fixed"
        ? Number(budgetFixed || 0)
        : budgetType === "range"
        ? Number(budgetMax || budgetMin || 0)
        : Number(budgetFixed || 0);
    if (refVal <= 0) return 0;
    if (pricingModel === "per_hour") return Math.round(refVal * computedTotals.totalHours);
    if (pricingModel === "per_session") return Math.round(refVal * computedTotals.totalSessions);
    if (pricingModel === "per_week") return Math.round(refVal * Math.max(1, totalWeeks));
    return Math.round(refVal);
  }, [budgetType, budgetFixed, budgetMin, budgetMax, pricingModel, computedTotals, totalWeeks]);

  const handleSubmit = async (mode: "draft" | "open" | "fund_now") => {
    if (!title.trim() || !subject.trim() || !description.trim()) {
      toast.error("Please enter a request title, subject, and learning description.");
      return;
    }
    if (teachingFormat !== "online" && !locationDetails.trim()) {
      toast.error("Please enter your preferred city/location for in-person or hybrid tutoring.");
      return;
    }
    if (mode === "fund_now" && estimatedTotalFundingNGN <= 0) {
      toast.error("Please specify a valid numeric budget before funding the request.");
      return;
    }

    setSubmitting(true);
    try {
      const created = await createTutoringRequest({
        studentId,
        title,
        subject,
        topics,
        description,
        academicLevel,
        preferredLanguage,
        teachingFormat,
        locationDetails,
        learningObjectives,
        expectedOutcomes,
        pricingModel,
        budgetType,
        budgetFixed: budgetType === "fixed" || budgetType === "negotiable" ? Number(budgetFixed) || null : null,
        budgetMin: budgetType === "range" ? Number(budgetMin) || null : null,
        budgetMax: budgetType === "range" ? Number(budgetMax) || null : null,
        durationMode,
        totalWeeks: durationMode === "one_time" ? 1 : totalWeeks,
        sessionsPerWeek: computedTotals.sessionsPerWeek,
        sessionDurationMinutes,
        totalSessions: computedTotals.totalSessions,
        totalHours: computedTotals.totalHours,
        startDate: startDate || null,
        endDate: endDate || null,
        applicationDeadline: applicationDeadline ? new Date(applicationDeadline).toISOString() : null,
        timezone,
        isScheduleFlexible,
        unavailableNotes,
        allowUnfundedApplications: mode === "fund_now" ? false : allowUnfundedApplications,
        fundingModel: mode === "fund_now" ? "fully_funded" : fundingModel,
        publishStatus: mode === "draft" ? "draft" : "open",
        schedules,
      });

      if (mode === "fund_now") {
        toast.info("Request created! Redirecting to Stripe Escrow checkout to fund it...");
        const checkout = await initiateOpenTutoringCheckout({
          fundingScope: "request",
          requestId: created.id,
          amountNGN: estimatedTotalFundingNGN,
        });
        onOpenChange(false);
        onCreated?.(created);
        window.location.href = checkout.url;
        return;
      }

      toast.success(
        mode === "draft"
          ? "Tutoring request saved as draft."
          : `Request #${created.reference_code} published to verified tutors!`
      );
      onOpenChange(false);
      onCreated?.(created);
    } catch (err: any) {
      toast.error(err.message || "Could not create tutoring request");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="glass-card border-border/80 max-w-3xl max-h-[92vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="text-lg font-bold flex items-center gap-2">
            <Sparkles className="w-5 h-5 text-accent" />
            Find a Tutor — Create an Open Tutoring Request
          </DialogTitle>
          <DialogDescription className="text-xs text-muted-foreground">
            Describe what you want to learn, set your budget and multi-day schedule, and let verified STEM Genius tutors send tailored proposals.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-5 py-2 text-xs">
          {/* 1. Request Core Info */}
          <div className="space-y-3 p-4 rounded-xl bg-secondary/30 border border-border/50">
            <h4 className="font-bold text-sm text-foreground">1. What Do You Want to Learn?</h4>
            <div>
              <label className="font-semibold text-muted-foreground block mb-1">Request Title *</label>
              <Input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. I need a tutor to teach me Cardiovascular Physiology & Upper Limb Anatomy"
                className="bg-background/80 text-xs"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="font-semibold text-muted-foreground block mb-1">Subject *</label>
                <Select value={subject} onValueChange={setSubject}>
                  <SelectTrigger className="bg-background/80 text-xs h-9">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent className="max-h-60">
                    {subjectOptions.map((s) => (
                      <SelectItem key={s} value={s}>
                        {s}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <label className="font-semibold text-muted-foreground block mb-1">Academic Level</label>
                <Input
                  value={academicLevel}
                  onChange={(e) => setAcademicLevel(e.target.value)}
                  placeholder="e.g. 200L Medicine / SS3 WAEC"
                  className="bg-background/80 text-xs h-9"
                />
              </div>
              <div>
                <label className="font-semibold text-muted-foreground block mb-1">Preferred Language</label>
                <Input
                  value={preferredLanguage}
                  onChange={(e) => setPreferredLanguage(e.target.value)}
                  placeholder="English"
                  className="bg-background/80 text-xs h-9"
                />
              </div>
            </div>

            <div>
              <label className="font-semibold text-muted-foreground block mb-1">Specific Topics (Add multiple)</label>
              <div className="flex gap-2">
                <Input
                  value={topicInput}
                  onChange={(e) => setTopicInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      addTopic();
                    }
                  }}
                  placeholder="e.g. Brachial Plexus, Cardiac Cycle, Organic Mechanisms"
                  className="bg-background/80 text-xs h-9"
                />
                <Button type="button" size="sm" variant="outline" onClick={addTopic} className="h-9 px-3">
                  <Plus className="w-3.5 h-3.5 mr-1" /> Add
                </Button>
              </div>
              {topics.length > 0 && (
                <div className="flex flex-wrap gap-1.5 mt-2">
                  {topics.map((t) => (
                    <Badge key={t} variant="secondary" className="gap-1.5 text-[11px]">
                      {t}
                      <button
                        type="button"
                        onClick={() => setTopics((prev) => prev.filter((x) => x !== t))}
                        className="text-muted-foreground hover:text-destructive"
                      >
                        ×
                      </button>
                    </Badge>
                  ))}
                </div>
              )}
            </div>

            <div>
              <label className="font-semibold text-muted-foreground block mb-1">Detailed Description *</label>
              <Textarea
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Explain your current level, weak areas, upcoming exams, and teaching style you prefer..."
                className="bg-background/80 text-xs min-h-[70px]"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="font-semibold text-muted-foreground block mb-1">Learning Objectives</label>
                <Input
                  value={learningObjectives}
                  onChange={(e) => setLearningObjectives(e.target.value)}
                  placeholder="e.g. Master past exam essays and steeplechase IDs"
                  className="bg-background/80 text-xs h-9"
                />
              </div>
              <div>
                <label className="font-semibold text-muted-foreground block mb-1">Teaching Format</label>
                <Select value={teachingFormat} onValueChange={(v) => setTeachingFormat(v as any)}>
                  <SelectTrigger className="bg-background/80 text-xs h-9">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="online">Online Live Classroom (STEM Genius)</SelectItem>
                    <SelectItem value="in_person">In-Person Tutoring</SelectItem>
                    <SelectItem value="hybrid">Hybrid (Online + In-Person)</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            {teachingFormat !== "online" && (
              <div>
                <label className="font-semibold text-muted-foreground block mb-1">In-Person Location / City *</label>
                <Input
                  value={locationDetails}
                  onChange={(e) => setLocationDetails(e.target.value)}
                  placeholder="e.g. Yaba, Lagos (near UNILAG)"
                  className="bg-background/80 text-xs h-9"
                />
              </div>
            )}
          </div>

          {/* 2. Budget & Pricing Model */}
          <div className="space-y-3 p-4 rounded-xl bg-secondary/30 border border-border/50">
            <h4 className="font-bold text-sm text-foreground flex items-center gap-1.5">
              <DollarSign className="w-4 h-4 text-primary" />
              2. Budget &amp; Pricing Model
            </h4>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="font-semibold text-muted-foreground block mb-1">Pricing Unit</label>
                <Select value={pricingModel} onValueChange={(v) => setPricingModel(v as TutoringPricingModel)}>
                  <SelectTrigger className="bg-background/80 text-xs h-9">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="per_hour">Price Per Hour (₦/hr)</SelectItem>
                    <SelectItem value="per_session">Price Per Session</SelectItem>
                    <SelectItem value="per_week">Price Per Week</SelectItem>
                    <SelectItem value="programme">Complete Programme Total</SelectItem>
                    <SelectItem value="negotiable">Open / Negotiable</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div>
                <label className="font-semibold text-muted-foreground block mb-1">Budget Type</label>
                <Select value={budgetType} onValueChange={(v) => setBudgetType(v as TutoringBudgetType)}>
                  <SelectTrigger className="bg-background/80 text-xs h-9">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="fixed">Fixed Budget</SelectItem>
                    <SelectItem value="range">Min – Max Range</SelectItem>
                    <SelectItem value="negotiable">Negotiable Budget</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              {budgetType === "range" ? (
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="font-semibold text-muted-foreground block mb-1">Min (₦)</label>
                    <Input
                      type="number"
                      value={budgetMin}
                      onChange={(e) => setBudgetMin(e.target.value)}
                      className="bg-background/80 text-xs h-9"
                    />
                  </div>
                  <div>
                    <label className="font-semibold text-muted-foreground block mb-1">Max (₦)</label>
                    <Input
                      type="number"
                      value={budgetMax}
                      onChange={(e) => setBudgetMax(e.target.value)}
                      className="bg-background/80 text-xs h-9"
                    />
                  </div>
                </div>
              ) : (
                <div>
                  <label className="font-semibold text-muted-foreground block mb-1">
                    {budgetType === "negotiable" ? "Target Budget (₦, optional)" : "Fixed Amount (₦) *"}
                  </label>
                  <Input
                    type="number"
                    value={budgetFixed}
                    onChange={(e) => setBudgetFixed(e.target.value)}
                    className="bg-background/80 text-xs h-9"
                  />
                </div>
              )}
            </div>
          </div>

          {/* 3. Flexible Scheduling & Duration */}
          <div className="space-y-3 p-4 rounded-xl bg-secondary/30 border border-border/50">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="font-bold text-sm text-foreground flex items-center gap-1.5">
                <Calendar className="w-4 h-4 text-accent" />
                3. Flexible Schedule &amp; Duration
              </h4>
              <Badge variant="outline" className="text-[11px] border-primary/40 text-primary">
                {computedTotals.totalSessions} session(s) • {computedTotals.totalHours} total hrs
              </Badge>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <div>
                <label className="font-semibold text-muted-foreground block mb-1">Schedule Mode</label>
                <Select value={durationMode} onValueChange={(v) => setDurationMode(v as TutoringDurationMode)}>
                  <SelectTrigger className="bg-background/80 text-xs h-9">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="one_time">One-Time Session</SelectItem>
                    <SelectItem value="multiple_sessions">Multiple Sessions</SelectItem>
                    <SelectItem value="weekly_recurring">Weekly Recurring</SelectItem>
                    <SelectItem value="fixed_programme">Fixed-Duration Programme</SelectItem>
                    <SelectItem value="flexible_ongoing">Flexible Ongoing</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              {durationMode !== "one_time" && (
                <div>
                  <label className="font-semibold text-muted-foreground block mb-1">Number of Weeks</label>
                  <Input
                    type="number"
                    min={1}
                    max={52}
                    value={totalWeeks}
                    onChange={(e) => setTotalWeeks(Math.max(1, Number(e.target.value) || 1))}
                    className="bg-background/80 text-xs h-9"
                  />
                </div>
              )}

              <div>
                <label className="font-semibold text-muted-foreground block mb-1">Start Date</label>
                <Input
                  type="date"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  className="bg-background/80 text-xs h-9"
                />
              </div>

              <div>
                <label className="font-semibold text-muted-foreground block mb-1 flex items-center gap-1">
                  <Globe className="w-3 h-3" /> Timezone
                </label>
                <Select value={timezone} onValueChange={setTimezone}>
                  <SelectTrigger className="bg-background/80 text-xs h-9">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {TIMEZONES.map((tz) => (
                      <SelectItem key={tz} value={tz}>
                        {tz}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            {/* Multi-Day / Multiple-Daily Slots */}
            <div className="space-y-2 pt-1">
              <div className="flex items-center justify-between">
                <label className="font-semibold text-muted-foreground">
                  Session Days &amp; Times (you can add multiple slots on the same day)
                </label>
                <Button type="button" size="sm" variant="outline" onClick={addScheduleSlot} className="h-7 text-[11px] gap-1">
                  <Plus className="w-3 h-3" /> Add Time Slot
                </Button>
              </div>

              {schedules.map((slot, idx) => (
                <div
                  key={idx}
                  className="grid grid-cols-12 gap-2 items-center p-2 rounded-lg bg-background/60 border border-border/40"
                >
                  <div className="col-span-12 sm:col-span-4">
                    {durationMode === "one_time" ? (
                      <Input
                        type="date"
                        value={slot.specific_date || startDate}
                        onChange={(e) => updateScheduleSlot(idx, { specific_date: e.target.value })}
                        className="h-8 text-xs"
                      />
                    ) : (
                      <Select
                        value={String(slot.day_of_week ?? 1)}
                        onValueChange={(v) => updateScheduleSlot(idx, { day_of_week: Number(v) })}
                      >
                        <SelectTrigger className="h-8 text-xs">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {DAY_NAMES.map((d, dIdx) => (
                            <SelectItem key={d} value={String(dIdx)}>
                              {d}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    )}
                  </div>

                  <div className="col-span-5 sm:col-span-3">
                    <Input
                      type="time"
                      value={slot.start_time}
                      onChange={(e) => updateScheduleSlot(idx, { start_time: e.target.value })}
                      className="h-8 text-xs"
                    />
                  </div>
                  <div className="col-span-5 sm:col-span-3">
                    <Input
                      type="time"
                      value={slot.end_time}
                      onChange={(e) => updateScheduleSlot(idx, { end_time: e.target.value })}
                      className="h-8 text-xs"
                    />
                  </div>
                  <div className="col-span-2 flex items-center justify-end gap-1">
                    <span className="text-[10px] text-muted-foreground hidden sm:inline">
                      {slot.duration_minutes}m
                    </span>
                    {schedules.length > 1 && (
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        onClick={() => removeScheduleSlot(idx)}
                        className="h-7 w-7 text-muted-foreground hover:text-destructive"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </Button>
                    )}
                  </div>
                </div>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-4 pt-1">
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={isScheduleFlexible}
                  onChange={(e) => setIsScheduleFlexible(e.target.checked)}
                />
                <span>Open to tutor schedule recommendations / slight time adjustments</span>
              </label>
            </div>
          </div>

          {/* 4. Funding Model */}
          <div className="space-y-3 p-4 rounded-xl bg-secondary/30 border border-border/50">
            <h4 className="font-bold text-sm text-foreground flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-emerald-500" />
              4. Funding &amp; Application Policy
            </h4>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="font-semibold text-muted-foreground block mb-1">Funding Preference</label>
                <Select value={fundingModel} onValueChange={(v) => setFundingModel(v as TutoringFundingModel)}>
                  <SelectTrigger className="bg-background/80 text-xs h-9">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="unfunded_first">Receive Proposals First, Pay When Selecting</SelectItem>
                    <SelectItem value="fully_funded">Pre-Fund Full Amount (Escrow Badge)</SelectItem>
                    <SelectItem value="per_session">Pay Per Session</SelectItem>
                    <SelectItem value="programme">Programme Package Funding</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div>
                <label className="font-semibold text-muted-foreground block mb-1">Application Deadline (Optional)</label>
                <Input
                  type="date"
                  value={applicationDeadline}
                  onChange={(e) => setApplicationDeadline(e.target.value)}
                  className="bg-background/80 text-xs h-9"
                />
              </div>
            </div>
            {estimatedTotalFundingNGN > 0 && (
              <p className="text-[11px] text-muted-foreground">
                Estimated total programme value:{" "}
                <strong className="text-foreground">₦{estimatedTotalFundingNGN.toLocaleString()}</strong> (held in Escrow via Stripe if funded upfront).
              </p>
            )}
          </div>
        </div>

        <DialogFooter className="flex-wrap gap-2">
          <Button
            type="button"
            variant="ghost"
            disabled={submitting}
            onClick={() => void handleSubmit("draft")}
            className="text-xs"
          >
            Save Draft
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={submitting}
            onClick={() => void handleSubmit("open")}
            className="text-xs border-primary/40 text-primary"
          >
            {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin mr-1.5" />}
            Publish &amp; Receive Proposals
          </Button>
          <Button
            type="button"
            disabled={submitting || estimatedTotalFundingNGN <= 0}
            onClick={() => void handleSubmit("fund_now")}
            className="text-xs bg-emerald-600 hover:bg-emerald-500 text-white font-semibold gap-1.5"
          >
            <Clock className="w-3.5 h-3.5" />
            Fund ₦{estimatedTotalFundingNGN.toLocaleString()} &amp; Publish
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
