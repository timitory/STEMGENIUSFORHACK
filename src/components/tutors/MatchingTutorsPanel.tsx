import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  GraduationCap,
  Star,
  ShieldCheck,
  ArrowRight,
  Sparkles,
  CalendarPlus,
} from "lucide-react";
import {
  matchTutorsToContent,
  type MatchedTutorResult,
} from "@/lib/tutorMatcher";

interface MatchingTutorsPanelProps {
  subject?: string | null;
  topics?: Array<string | null | undefined>;
  examBody?: string | null;
  category?: string | null;
  courseCode?: string | null;
  title?: string | null;
  description?: string | null;
  heading?: string;
  subtitle?: string;
  limit?: number;
  compact?: boolean;
  className?: string;
}

export function MatchingTutorsPanel({
  subject,
  topics,
  examBody,
  category,
  courseCode,
  title,
  description,
  heading,
  subtitle,
  limit = 3,
  compact = false,
  className = "",
}: MatchingTutorsPanelProps) {
  const navigate = useNavigate();
  const [matches, setMatches] = useState<MatchedTutorResult[]>([]);
  const [loading, setLoading] = useState(true);

  const topicsKey = (topics || []).filter(Boolean).join("|");

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    matchTutorsToContent({
      subject,
      topics,
      examBody,
      category,
      courseCode,
      title,
      description,
      limit,
    })
      .then((res) => {
        if (!cancelled) setMatches(res);
      })
      .catch(() => {
        if (!cancelled) setMatches([]);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [subject, topicsKey, examBody, category, courseCode, title, description, limit]);

  if (loading || matches.length === 0) return null;

  const subjectLabel =
    subject && subject !== "all"
      ? subject
      : topics?.find(Boolean) || title || category || "this topic";

  const browseUrl = `/tutors?${new URLSearchParams({
    ...(subject && subject !== "all" ? { subject } : {}),
    ...(subjectLabel && subjectLabel !== "this topic" ? { q: String(subjectLabel) } : {}),
  }).toString()}`;

  const openRequestUrl = `/tutors?${new URLSearchParams({
    tab: "open-requests",
    create: "1",
    ...(subject && subject !== "all" ? { subject } : {}),
    ...(topicsKey ? { topic: topicsKey.split("|")[0] } : {}),
  }).toString()}`;

  return (
    <Card
      className={`${
        compact ? "p-4" : "p-5 sm:p-6"
      } glass-card border-primary/25 bg-gradient-to-br from-primary/5 via-background to-accent/5 space-y-4 ${className}`}
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="space-y-0.5">
          <div className="flex items-center gap-2">
            <div className="p-1.5 rounded-lg bg-primary/15 text-primary">
              <GraduationCap className="w-4 h-4" />
            </div>
            <h3 className="text-sm sm:text-base font-bold text-foreground">
              {heading || `Verified Tutors for ${subjectLabel}`}
            </h3>
          </div>
          <p className="text-xs text-muted-foreground">
            {subtitle ||
              "Need 1-on-1 or guided explanations on these past questions? Connect directly with verified STEM Genius tutors."}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => navigate(openRequestUrl)}
            className="h-8 text-xs border-accent/40 text-accent hover:bg-accent/10 gap-1.5"
          >
            <CalendarPlus className="w-3.5 h-3.5" />
            Post Open Request
          </Button>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={() => navigate(browseUrl)}
            className="h-8 text-xs text-primary hover:bg-primary/10 gap-1"
          >
            All Tutors <ArrowRight className="w-3.5 h-3.5" />
          </Button>
        </div>
      </div>

      <div className={`grid grid-cols-1 ${matches.length >= 2 ? "md:grid-cols-2" : ""} ${matches.length >= 3 && !compact ? "lg:grid-cols-3" : ""} gap-3`}>
        {matches.map(({ tutor, matchedTerms, matchKind }) => {
          const tutorName = tutor.profiles?.name || "Verified Tutor";
          const hasFree = Boolean(tutor.offers_free_sessions);
          const rateLabel = hasFree && Number(tutor.hourly_rate || 0) === 0
            ? "Free Intro"
            : `₦${Number(tutor.hourly_rate || 0).toLocaleString()}/hr`;

          return (
            <div
              key={tutor.id}
              className="p-3.5 rounded-xl bg-card/80 border border-border/60 hover:border-primary/40 transition-all flex flex-col justify-between gap-3"
            >
              <div className="space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-9 h-9 rounded-full bg-primary/15 text-primary font-bold text-xs flex items-center justify-center shrink-0">
                      {tutorName.charAt(0).toUpperCase()}
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs sm:text-sm font-bold text-foreground truncate flex items-center gap-1">
                        {tutorName}
                        <ShieldCheck className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                      </p>
                      <p className="text-[11px] text-muted-foreground truncate">
                        {tutor.experience_years || 1}+ yrs exp • {tutor.total_sessions_completed || 0} sessions
                      </p>
                    </div>
                  </div>
                  <Badge
                    variant="outline"
                    className={`text-[10px] shrink-0 ${
                      matchKind === "exact"
                        ? "border-emerald-500/40 text-emerald-400 bg-emerald-500/10"
                        : matchKind === "topic"
                        ? "border-primary/40 text-primary bg-primary/10"
                        : "border-border text-muted-foreground"
                    }`}
                  >
                    {matchKind === "exact" ? "Direct Match" : matchKind === "topic" ? "Topic Match" : "Related STEM"}
                  </Badge>
                </div>

                <p className="text-xs text-foreground/90 line-clamp-2 leading-snug">
                  {tutor.headline}
                </p>

                <div className="flex flex-wrap gap-1">
                  {matchedTerms.map((term) => (
                    <Badge key={term} className="text-[10px] bg-primary/15 text-primary border-0 px-1.5 py-0">
                      <Sparkles className="w-2.5 h-2.5 mr-1" />
                      {term}
                    </Badge>
                  ))}
                  {tutor.subjects.slice(0, 3).map((s) => (
                    <Badge key={s} variant="secondary" className="text-[10px] px-1.5 py-0">
                      {s}
                    </Badge>
                  ))}
                </div>
              </div>

              <div className="pt-2 border-t border-border/40 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs">
                  <span className="flex items-center gap-0.5 text-amber-400 font-semibold">
                    <Star className="w-3.5 h-3.5 fill-amber-400" />
                    {Number(tutor.rating_average || 5).toFixed(1)}
                  </span>
                  <span className="text-muted-foreground">•</span>
                  <span className="font-bold text-foreground">{rateLabel}</span>
                </div>

                <Button
                  type="button"
                  size="sm"
                  onClick={() => navigate(`/tutor/${tutor.id}`)}
                  className="h-7 px-2.5 text-[11px] font-semibold gap-1"
                >
                  View &amp; Book
                  <ArrowRight className="w-3 h-3" />
                </Button>
              </div>
            </div>
          );
        })}
      </div>
    </Card>
  );
}
