import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import {
  ArrowLeft,
  Award,
  Bookmark,
  BookmarkCheck,
  Building,
  Calendar,
  CheckCircle2,
  Clock,
  ExternalLink,
  FileCheck2,
  Globe,
  GraduationCap,
  ListChecks,
  Mail,
  MapPin,
  Send,
  Share2,
  Sparkles,
  Trophy,
  Users,
} from "lucide-react";

export interface DetailedOpportunity {
  id: string;
  creator_id: string;
  title: string;
  description: string | null;
  category: string;
  organization: string | null;
  location: string | null;
  is_remote: boolean;
  deadline: string | null;
  start_date: string | null;
  end_date: string | null;
  external_url: string | null;
  has_in_app_form: boolean;
  form_fields: any;
  eligibility: string | null;
  prize_amount: number;
  funding_type?: string | null;
  currency?: string | null;
  study_level?: string | null;
  country?: string | null;
  benefits?: string[] | null;
  required_documents?: string[] | null;
  application_steps?: string[] | null;
  contact_email?: string | null;
  banner_image_url?: string | null;
  logo_image_url?: string | null;
  is_approved: boolean;
  is_active: boolean;
  views_count: number;
  applications_count: number;
  tags: string[];
  created_at: string;
}

interface OpportunityDetailViewProps {
  opportunity: DetailedOpportunity;
  categoryLabel: string;
  categoryColorClass: string;
  relatedOpportunities: DetailedOpportunity[];
  isSaved: boolean;
  hasApplied: boolean;
  isExpired: boolean;
  daysLeft: number | null;
  onBack: () => void;
  onApply: () => void;
  onToggleSave: () => void;
  onShare: () => void;
  onSelectRelated: (opp: DetailedOpportunity) => void;
  onSelectTag: (tag: string) => void;
  onOpenCoach: () => void;
}

function formatDate(d: string | null): string {
  if (!d) return "Rolling / TBA";
  return new Date(d).toLocaleDateString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

function formatCurrency(amount: number, currency?: string | null): string {
  const code = (currency || "USD").toUpperCase();
  const symbols: Record<string, string> = {
    USD: "$",
    GBP: "£",
    EUR: "€",
    NGN: "₦",
    CAD: "CA$",
  };
  const sym = symbols[code] || `${code} `;
  return `${sym}${Number(amount).toLocaleString()}`;
}

/**
 * Full-page Scholarship & Opportunity Hub detail workspace replacing compact popups.
 */
export function OpportunityDetailView({
  opportunity,
  categoryLabel,
  categoryColorClass,
  relatedOpportunities,
  isSaved,
  hasApplied,
  isExpired,
  daysLeft,
  onBack,
  onApply,
  onToggleSave,
  onShare,
  onSelectRelated,
  onSelectTag,
  onOpenCoach,
}: OpportunityDetailViewProps) {
  const orgInitials = (opportunity.organization || opportunity.title || "SG")
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0] || "")
    .join("")
    .toUpperCase();

  const benefitsList = Array.isArray(opportunity.benefits)
    ? opportunity.benefits.filter(Boolean)
    : [];
  const requiredDocs = Array.isArray(opportunity.required_documents)
    ? opportunity.required_documents.filter(Boolean)
    : [];
  const appSteps = Array.isArray(opportunity.application_steps)
    ? opportunity.application_steps.filter(Boolean)
    : [];

  const fundingLabel = opportunity.funding_type
    ? opportunity.funding_type.replace(/_/g, " ")
    : opportunity.prize_amount > 0
      ? "Funded Award"
      : "Merit / Program Opportunity";

  return (
    <div className="min-h-screen bg-background pb-16">
      {/* Top Breadcrumb Navigation */}
      <header className="sticky top-0 z-30 border-b border-border/80 bg-background/95 backdrop-blur-md">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <Button variant="ghost" size="sm" onClick={onBack} className="shrink-0 gap-1.5">
              <ArrowLeft className="w-4 h-4" /> All Opportunities
            </Button>
            <Separator orientation="vertical" className="h-5 hidden sm:block" />
            <span className="text-xs text-muted-foreground truncate hidden sm:inline">
              {categoryLabel} / <strong className="text-foreground">{opportunity.title}</strong>
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <Button variant="outline" size="sm" onClick={onToggleSave} className="gap-1.5">
              {isSaved ? <BookmarkCheck className="w-4 h-4 text-primary" /> : <Bookmark className="w-4 h-4" />}
              <span className="hidden sm:inline">{isSaved ? "Saved" : "Save"}</span>
            </Button>
            <Button variant="outline" size="sm" onClick={onShare} className="gap-1.5">
              <Share2 className="w-4 h-4" />
              <span className="hidden sm:inline">Share</span>
            </Button>
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 sm:px-6 pt-6 space-y-6">
        {/* Scholarship Hub Hero Banner Card */}
        <section className="relative overflow-hidden rounded-2xl border border-border/80 bg-card shadow-sm">
          {opportunity.banner_image_url ? (
            <div className="h-44 sm:h-56 w-full relative overflow-hidden bg-muted">
              <img
                src={opportunity.banner_image_url}
                alt={opportunity.title}
                className="w-full h-full object-cover"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-background via-background/60 to-transparent" />
            </div>
          ) : (
            <div className="h-28 sm:h-36 w-full bg-gradient-to-r from-primary/20 via-emerald-500/15 to-amber-500/15 border-b border-border/40" />
          )}

          <div className="p-5 sm:p-8 -mt-10 relative z-10 space-y-5">
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
              <div className="flex items-start gap-4 min-w-0">
                <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-2xl border-2 border-background bg-card shadow-md flex items-center justify-center shrink-0 overflow-hidden">
                  {opportunity.logo_image_url ? (
                    <img
                      src={opportunity.logo_image_url}
                      alt={opportunity.organization || "Host logo"}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <span className="text-lg sm:text-xl font-extrabold text-primary">{orgInitials}</span>
                  )}
                </div>

                <div className="space-y-2 min-w-0 pt-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant="outline" className={`${categoryColorClass} border-0 font-semibold`}>
                      {categoryLabel}
                    </Badge>
                    <Badge variant="secondary" className="capitalize gap-1">
                      <Award className="w-3 h-3 text-primary" /> {fundingLabel}
                    </Badge>
                    {opportunity.study_level && (
                      <Badge variant="outline" className="gap-1">
                        <GraduationCap className="w-3 h-3" /> {opportunity.study_level}
                      </Badge>
                    )}
                    {opportunity.is_remote && <Badge variant="secondary">Remote / Global</Badge>}
                    {isExpired ? (
                      <Badge variant="destructive">Applications Closed</Badge>
                    ) : daysLeft !== null && daysLeft >= 0 && daysLeft <= 14 ? (
                      <Badge className="bg-amber-500/15 text-amber-500 border-amber-500/30">
                        <Clock className="w-3 h-3 mr-1" />
                        {daysLeft === 0 ? "Closes today" : `${daysLeft} day${daysLeft === 1 ? "" : "s"} left`}
                      </Badge>
                    ) : (
                      <Badge className="bg-emerald-500/15 text-emerald-500 border-emerald-500/30">
                        Open for Applications
                      </Badge>
                    )}
                  </div>

                  <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-foreground leading-tight">
                    {opportunity.title}
                  </h1>

                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs sm:text-sm text-muted-foreground">
                    {opportunity.organization && (
                      <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
                        <Building className="w-4 h-4 text-primary" /> {opportunity.organization}
                      </span>
                    )}
                    {(opportunity.country || opportunity.location) && (
                      <span className="inline-flex items-center gap-1.5">
                        <MapPin className="w-4 h-4 text-muted-foreground" />
                        {[opportunity.location, opportunity.country].filter(Boolean).join(" • ")}
                      </span>
                    )}
                    <span className="inline-flex items-center gap-1.5">
                      <Users className="w-4 h-4" /> {opportunity.applications_count} applicants · {opportunity.views_count} views
                    </span>
                  </div>
                </div>
              </div>

              {opportunity.prize_amount > 0 && (
                <div className="shrink-0 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-left md:text-right">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-emerald-500">
                    Award / Scholarship Value
                  </p>
                  <p className="text-2xl font-extrabold text-foreground">
                    {formatCurrency(opportunity.prize_amount, opportunity.currency)}
                  </p>
                </div>
              )}
            </div>
          </div>
        </section>

        {/* Two-Column Hub Body */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left Main Content (8 cols) */}
          <div className="lg:col-span-8 space-y-6">
            {/* Program Overview */}
            <Card className="border-border/80">
              <CardHeader className="pb-3">
                <CardTitle className="text-base sm:text-lg flex items-center gap-2">
                  <Globe className="w-4 h-4 text-primary" /> Program Overview &amp; Scope
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <p className="text-sm sm:text-[15px] text-foreground/90 whitespace-pre-line leading-relaxed">
                  {opportunity.description || "Detailed program description has not been provided yet."}
                </p>

                {opportunity.tags && opportunity.tags.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 pt-2">
                    {opportunity.tags.map((tag) => (
                      <button
                        key={tag}
                        type="button"
                        onClick={() => onSelectTag(tag)}
                        className="text-xs px-2.5 py-1 rounded-full bg-secondary/70 hover:bg-primary/15 hover:text-primary text-muted-foreground transition-colors"
                      >
                        #{tag}
                      </button>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>

            {/* Benefits & Coverage */}
            {benefitsList.length > 0 && (
              <Card className="border-border/80">
                <CardHeader className="pb-3">
                  <CardTitle className="text-base sm:text-lg flex items-center gap-2">
                    <Trophy className="w-4 h-4 text-emerald-500" /> Financial Coverage &amp; Benefits
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {benefitsList.map((benefit, idx) => (
                      <div
                        key={idx}
                        className="flex items-start gap-2.5 p-3 rounded-xl bg-emerald-500/5 border border-emerald-500/20 text-xs sm:text-sm text-foreground"
                      >
                        <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                        <span>{benefit}</span>
                      </div>
                    ))}
                  </div>
                </CardContent>
              </Card>
            )}

            {/* Eligibility Criteria */}
            <Card className="border-border/80">
              <CardHeader className="pb-3">
                <CardTitle className="text-base sm:text-lg flex items-center gap-2">
                  <ListChecks className="w-4 h-4 text-primary" /> Eligibility Criteria
                </CardTitle>
              </CardHeader>
              <CardContent>
                <p className="text-sm text-foreground/90 whitespace-pre-line leading-relaxed">
                  {opportunity.eligibility ||
                    "Open to eligible STEM and healthcare students meeting the host institution's academic standing requirements."}
                </p>
              </CardContent>
            </Card>

            {/* Required Documents Checklist */}
            {requiredDocs.length > 0 && (
              <Card className="border-border/80">
                <CardHeader className="pb-3">
                  <CardTitle className="text-base sm:text-lg flex items-center gap-2">
                    <FileCheck2 className="w-4 h-4 text-amber-500" /> Required Application Documents
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <ul className="space-y-2">
                    {requiredDocs.map((doc, idx) => (
                      <li
                        key={idx}
                        className="flex items-center gap-2.5 text-sm text-foreground p-2.5 rounded-lg bg-muted/40 border border-border/50"
                      >
                        <span className="w-5 h-5 rounded-full bg-primary/15 text-primary text-[11px] font-bold flex items-center justify-center shrink-0">
                          {idx + 1}
                        </span>
                        <span>{doc}</span>
                      </li>
                    ))}
                  </ul>
                </CardContent>
              </Card>
            )}

            {/* Selection Process / How to Apply */}
            {appSteps.length > 0 && (
              <Card className="border-border/80">
                <CardHeader className="pb-3">
                  <CardTitle className="text-base sm:text-lg flex items-center gap-2">
                    <Clock className="w-4 h-4 text-primary" /> Application &amp; Selection Steps
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <ol className="space-y-3 border-l-2 border-primary/30 pl-4 ml-2">
                    {appSteps.map((step, idx) => (
                      <li key={idx} className="relative text-sm text-foreground/90">
                        <span className="absolute -left-[25px] top-0.5 w-4 h-4 rounded-full bg-primary text-primary-foreground text-[10px] font-bold flex items-center justify-center">
                          {idx + 1}
                        </span>
                        {step}
                      </li>
                    ))}
                  </ol>
                </CardContent>
              </Card>
            )}
          </div>

          {/* Right Sticky Sidebar (4 cols) */}
          <aside className="lg:col-span-4 space-y-4 lg:sticky lg:top-20">
            <Card className="border-primary/30 shadow-sm">
              <CardHeader className="pb-3">
                <CardTitle className="text-base">Application Summary</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="space-y-2.5 text-xs sm:text-sm">
                  <div className="flex items-center justify-between py-1.5 border-b border-border/50">
                    <span className="text-muted-foreground flex items-center gap-1.5">
                      <Clock className="w-3.5 h-3.5" /> Deadline
                    </span>
                    <span className="font-semibold text-foreground">{formatDate(opportunity.deadline)}</span>
                  </div>
                  {opportunity.start_date && (
                    <div className="flex items-center justify-between py-1.5 border-b border-border/50">
                      <span className="text-muted-foreground flex items-center gap-1.5">
                        <Calendar className="w-3.5 h-3.5" /> Program Start
                      </span>
                      <span className="font-semibold text-foreground">{formatDate(opportunity.start_date)}</span>
                    </div>
                  )}
                  {opportunity.end_date && (
                    <div className="flex items-center justify-between py-1.5 border-b border-border/50">
                      <span className="text-muted-foreground flex items-center gap-1.5">
                        <Calendar className="w-3.5 h-3.5" /> Program End
                      </span>
                      <span className="font-semibold text-foreground">{formatDate(opportunity.end_date)}</span>
                    </div>
                  )}
                  <div className="flex items-center justify-between py-1.5 border-b border-border/50">
                    <span className="text-muted-foreground flex items-center gap-1.5">
                      <MapPin className="w-3.5 h-3.5" /> Mode / Region
                    </span>
                    <span className="font-semibold text-foreground text-right">
                      {opportunity.is_remote
                        ? "Remote / International"
                        : opportunity.country || opportunity.location || "On-site / Institutional"}
                    </span>
                  </div>
                  {opportunity.study_level && (
                    <div className="flex items-center justify-between py-1.5 border-b border-border/50">
                      <span className="text-muted-foreground flex items-center gap-1.5">
                        <GraduationCap className="w-3.5 h-3.5" /> Target Level
                      </span>
                      <span className="font-semibold text-foreground">{opportunity.study_level}</span>
                    </div>
                  )}
                  {opportunity.contact_email && (
                    <div className="flex items-center justify-between py-1.5 border-b border-border/50 gap-2">
                      <span className="text-muted-foreground flex items-center gap-1.5 shrink-0">
                        <Mail className="w-3.5 h-3.5" /> Contact
                      </span>
                      <a
                        href={`mailto:${opportunity.contact_email}`}
                        className="font-medium text-primary hover:underline truncate"
                      >
                        {opportunity.contact_email}
                      </a>
                    </div>
                  )}
                </div>

                <div className="space-y-2 pt-1">
                  {hasApplied ? (
                    <Button disabled className="w-full gap-2">
                      <CheckCircle2 className="w-4 h-4" /> Application Submitted
                    </Button>
                  ) : isExpired ? (
                    <Button disabled variant="secondary" className="w-full">
                      Application Window Closed
                    </Button>
                  ) : (
                    <Button className="w-full gap-2" size="lg" onClick={onApply}>
                      <Send className="w-4 h-4" />
                      {opportunity.external_url && !opportunity.has_in_app_form
                        ? "Apply on Official Portal"
                        : "Submit Application Now"}
                    </Button>
                  )}

                  {opportunity.external_url && (
                    <Button
                      variant="outline"
                      className="w-full gap-2"
                      onClick={() => window.open(opportunity.external_url!, "_blank", "noopener,noreferrer")}
                    >
                      <ExternalLink className="w-4 h-4" /> Visit Official Website
                    </Button>
                  )}

                  <div className="grid grid-cols-2 gap-2">
                    <Button variant="secondary" size="sm" onClick={onToggleSave} className="gap-1.5">
                      {isSaved ? <BookmarkCheck className="w-3.5 h-3.5 text-primary" /> : <Bookmark className="w-3.5 h-3.5" />}
                      {isSaved ? "Shortlisted" : "Shortlist"}
                    </Button>
                    <Button variant="secondary" size="sm" onClick={onShare} className="gap-1.5">
                      <Share2 className="w-3.5 h-3.5" /> Copy Link
                    </Button>
                  </div>
                </div>
              </CardContent>
            </Card>

            {/* AI Career Coach Prep Card */}
            <Card className="border-primary/25 bg-primary/5">
              <CardContent className="p-4 space-y-2.5">
                <p className="text-xs font-bold text-primary flex items-center gap-1.5">
                  <Sparkles className="w-4 h-4" /> Polish Your Statement of Purpose
                </p>
                <p className="text-xs text-muted-foreground leading-relaxed">
                  Review your CV, scholarship essay, and interview readiness with the STEM Genius AI Career Coach before applying.
                </p>
                <Button size="sm" variant="outline" className="w-full h-8 text-xs" onClick={onOpenCoach}>
                  Launch AI Career Coach →
                </Button>
              </CardContent>
            </Card>

            {/* Related Opportunities */}
            {relatedOpportunities.length > 0 && (
              <Card className="border-border/80">
                <CardHeader className="pb-2">
                  <CardTitle className="text-sm">Related Opportunities</CardTitle>
                </CardHeader>
                <CardContent className="space-y-2.5">
                  {relatedOpportunities.map((rel) => (
                    <button
                      key={rel.id}
                      type="button"
                      onClick={() => onSelectRelated(rel)}
                      className="w-full text-left p-2.5 rounded-xl border border-border/60 hover:border-primary/50 bg-secondary/20 transition-colors space-y-1"
                    >
                      <p className="text-xs font-semibold text-foreground line-clamp-2">{rel.title}</p>
                      <p className="text-[11px] text-muted-foreground truncate">
                        {rel.organization || rel.category}
                        {rel.prize_amount > 0 ? ` • ${formatCurrency(rel.prize_amount, rel.currency)}` : ""}
                      </p>
                    </button>
                  ))}
                </CardContent>
              </Card>
            )}
          </aside>
        </div>
      </main>
    </div>
  );
}
