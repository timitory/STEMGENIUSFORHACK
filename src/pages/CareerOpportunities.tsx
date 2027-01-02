import { useEffect, useMemo, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import heroOpportunitiesImg from "@/assets/hero-opportunities.jpg";
import { PageHeroBanner } from "@/components/PageHeroBanner";
import {
  OpportunityDetailView,
  type DetailedOpportunity,
} from "@/components/opportunities/OpportunityDetailView";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Separator } from "@/components/ui/separator";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { toast } from "sonner";
import {
  ArrowLeft, Search, MapPin, Calendar, Globe, Trophy, GraduationCap,
  Briefcase, Plus, ExternalLink, Clock, Users, Rocket, Send, Eye,
  BookOpen, Zap, Building, Share2, AlertCircle, Bookmark, BookmarkCheck,
  SlidersHorizontal, Sparkles, PanelLeftClose, PanelLeftOpen, CheckCircle2, X
} from "lucide-react";

const CATEGORIES = [
  { value: "hackathon", label: "Hackathon", icon: Zap, color: "bg-primary/15 text-primary" },
  { value: "scholarship", label: "Scholarship", icon: GraduationCap, color: "bg-emerald-500/15 text-emerald-600" },
  { value: "grant", label: "Grant", icon: Trophy, color: "bg-amber-500/15 text-amber-600" },
  { value: "training", label: "Training", icon: BookOpen, color: "bg-blue-500/15 text-blue-600" },
  { value: "class", label: "Class / Bootcamp", icon: GraduationCap, color: "bg-indigo-500/15 text-indigo-600" },
  { value: "event", label: "Event / Summit", icon: Calendar, color: "bg-purple-500/15 text-purple-600" },
  { value: "internship", label: "Internship", icon: Briefcase, color: "bg-teal-500/15 text-teal-600" },
  { value: "fellowship", label: "Fellowship", icon: Users, color: "bg-rose-500/15 text-rose-600" },
  { value: "competition", label: "Competition", icon: Trophy, color: "bg-orange-500/15 text-orange-600" },
  { value: "funding", label: "Startup Funding", icon: Rocket, color: "bg-emerald-500/15 text-emerald-600" },
  { value: "other", label: "Other", icon: Globe, color: "bg-muted text-muted-foreground" },
];

const SAVED_OPPS_KEY = "stemgenius_saved_opportunities_v1";

type Opportunity = DetailedOpportunity;

interface Application {
  id: string;
  opportunity_id: string;
  status: string;
  submitted_at: string;
  form_data: any;
}

export default function CareerOpportunities() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { opportunityId: paramOpportunityId } = useParams<{ opportunityId?: string }>();
  const targetOpportunityId = paramOpportunityId || searchParams.get("id");
  const actionFromUrl = searchParams.get("action");

  const [unavailableLink, setUnavailableLink] = useState(false);
  const [user, setUser] = useState<any>(null);
  const [opportunities, setOpportunities] = useState<Opportunity[]>([]);
  const [myApplications, setMyApplications] = useState<Application[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  // Filters & Layout
  const [searchQuery, setSearchQuery] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [workModeFilter, setWorkModeFilter] = useState<"all" | "remote" | "onsite">("all");
  const [fundedOnly, setFundedOnly] = useState(false);
  const [includeExpired, setIncludeExpired] = useState(false);
  const [savedOnly, setSavedOnly] = useState(false);
  const [sortBy, setSortBy] = useState<"newest" | "deadline" | "prize" | "popular">("newest");
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [mobileFilterOpen, setMobileFilterOpen] = useState(false);
  const [activeTab, setActiveTab] = useState("browse");

  const [savedIds, setSavedIds] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem(SAVED_OPPS_KEY);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  });

  // Post opportunity modal
  const [showPostDialog, setShowPostDialog] = useState(false);
  const [postForm, setPostForm] = useState({
    title: "", description: "", category: "scholarship" as string, organization: "",
    location: "", country: "", is_remote: false, deadline: "", start_date: "", end_date: "",
    external_url: "", has_in_app_form: false, eligibility: "", prize_amount: 0,
    funding_type: "partial_funding", currency: "USD", study_level: "Undergraduate / MBBS",
    benefits: "", required_documents: "", application_steps: "", contact_email: "",
    banner_image_url: "", tags: ""
  });
  const [isPosting, setIsPosting] = useState(false);

  // Apply & Detail state (dedicated detail workspace view)
  const [showApplyDialog, setShowApplyDialog] = useState(false);
  const [selectedOpportunity, setSelectedOpportunity] = useState<Opportunity | null>(null);
  const [applicationData, setApplicationData] = useState<Record<string, string>>({});
  const [isApplying, setIsApplying] = useState(false);
  const [showDetailView, setShowDetailView] = useState(false);

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      setUser(session?.user ?? null);
    });
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_, session) => {
      setUser(session?.user ?? null);
    });
    return () => subscription.unsubscribe();
  }, []);

  useEffect(() => {
    loadOpportunities();
    if (user) loadMyApplications();
  }, [user]);

  const loadOpportunities = async () => {
    try {
      const { data, error } = await supabase
        .from("opportunities")
        .select("*")
        .eq("is_active", true)
        .order("created_at", { ascending: false });
      if (error) throw error;
      setOpportunities((data as unknown as Opportunity[]) || []);
    } catch (e: any) {
      console.error(e);
      if (user) toast.error("Failed to load opportunities");
    } finally {
      setIsLoading(false);
    }
  };

  const loadMyApplications = async () => {
    try {
      const { data, error } = await supabase
        .from("opportunity_applications")
        .select("*")
        .eq("user_id", user.id)
        .order("submitted_at", { ascending: false });
      if (error) throw error;
      setMyApplications((data as unknown as Application[]) || []);
    } catch (e: any) {
      console.error(e);
    }
  };

  const toggleSaveOpportunity = (oppId: string, e?: React.MouseEvent) => {
    e?.stopPropagation();
    setSavedIds((prev) => {
      const exists = prev.includes(oppId);
      const next = exists ? prev.filter((x) => x !== oppId) : [...prev, oppId];
      try {
        localStorage.setItem(SAVED_OPPS_KEY, JSON.stringify(next));
      } catch {}
      toast.success(exists ? "Removed from saved list" : "Saved to your shortlist");
      return next;
    });
  };

  const handlePostOpportunity = async () => {
    if (!postForm.title.trim()) {
      toast.error("Title is required");
      return;
    }
    setIsPosting(true);
    try {
      const { error } = await supabase.from("opportunities").insert({
        creator_id: user.id,
        title: postForm.title.trim(),
        description: postForm.description.trim() || null,
        category: postForm.category as any,
        organization: postForm.organization.trim() || null,
        location: postForm.location.trim() || null,
        is_remote: postForm.is_remote,
        deadline: postForm.deadline || null,
        start_date: postForm.start_date || null,
        end_date: postForm.end_date || null,
        external_url: postForm.external_url.trim() || null,
        has_in_app_form: postForm.has_in_app_form,
        form_fields: postForm.has_in_app_form
          ? [
              { name: "full_name", label: "Full Name", type: "text", required: true },
              { name: "email", label: "Email Address", type: "email", required: true },
              { name: "motivation", label: "Why are you interested?", type: "textarea", required: true },
              { name: "experience", label: "Relevant Experience", type: "textarea", required: false },
            ]
          : [],
        eligibility: postForm.eligibility.trim() || null,
        prize_amount: postForm.prize_amount || 0,
        funding_type: postForm.funding_type || null,
        currency: postForm.currency || "USD",
        study_level: postForm.study_level.trim() || null,
        country: postForm.country.trim() || null,
        benefits: postForm.benefits
          ? postForm.benefits.split(/\r?\n|,/).map((s) => s.trim()).filter(Boolean)
          : [],
        required_documents: postForm.required_documents
          ? postForm.required_documents.split(/\r?\n/).map((s) => s.trim()).filter(Boolean)
          : [],
        application_steps: postForm.application_steps
          ? postForm.application_steps.split(/\r?\n/).map((s) => s.trim()).filter(Boolean)
          : [],
        contact_email: postForm.contact_email.trim() || null,
        banner_image_url: postForm.banner_image_url.trim() || null,
        tags: postForm.tags ? postForm.tags.split(",").map((t) => t.trim()).filter(Boolean) : [],
      } as any);
      if (error) throw error;
      toast.success("Opportunity posted successfully!");
      setShowPostDialog(false);
      setPostForm({
        title: "", description: "", category: "scholarship", organization: "",
        location: "", country: "", is_remote: false, deadline: "", start_date: "", end_date: "",
        external_url: "", has_in_app_form: false, eligibility: "", prize_amount: 0,
        funding_type: "partial_funding", currency: "USD", study_level: "Undergraduate / MBBS",
        benefits: "", required_documents: "", application_steps: "", contact_email: "",
        banner_image_url: "", tags: ""
      });
      loadOpportunities();
    } catch (e: any) {
      console.error(e);
      toast.error("Failed to post opportunity");
    } finally {
      setIsPosting(false);
    }
  };

  const handleShareOpportunity = async (opp: Opportunity) => {
    const shareUrl = `${window.location.origin}/opportunities/${opp.id}`;
    if (navigator.share) {
      try {
        await navigator.share({
          title: opp.title,
          text: `${opp.title}${opp.organization ? ` - ${opp.organization}` : ""}`,
          url: shareUrl,
        });
        return;
      } catch {}
    }
    try {
      await navigator.clipboard.writeText(shareUrl);
      toast.success("Opportunity link copied to clipboard!");
    } catch {
      toast.error("Failed to copy link");
    }
  };

  useEffect(() => {
    if (!targetOpportunityId || isLoading) return;
    const match = opportunities.find((o) => o.id === targetOpportunityId);
    if (match) {
      setUnavailableLink(false);
      setSelectedOpportunity(match);
      if (actionFromUrl === "apply" && user && (match.has_in_app_form || !match.external_url)) {
        if (!myApplications.some((a) => a.opportunity_id === match.id)) {
          setShowApplyDialog(true);
        } else {
          setShowDetailView(true);
        }
      } else {
        setShowDetailView(true);
      }
    } else {
      supabase
        .from("opportunities")
        .select("*")
        .eq("id", targetOpportunityId)
        .eq("is_approved", true)
        .eq("is_active", true)
        .maybeSingle()
        .then(({ data }) => {
          if (data) {
            const opp = data as unknown as Opportunity;
            setUnavailableLink(false);
            setSelectedOpportunity(opp);
            if (actionFromUrl === "apply" && user && (opp.has_in_app_form || !opp.external_url)) {
              setShowApplyDialog(true);
            } else {
              setShowDetailView(true);
            }
          } else {
            setUnavailableLink(true);
          }
        });
    }
  }, [targetOpportunityId, actionFromUrl, opportunities, isLoading, user]);

  const hasApplied = (oppId: string) => myApplications.some((a) => a.opportunity_id === oppId);
  const isOpportunityExpired = (d: string | null) => Boolean(d && new Date(d).getTime() < Date.now());
  const daysUntilDeadline = (d: string | null) => {
    if (!d) return null;
    return Math.ceil((new Date(d).getTime() - Date.now()) / 86400000);
  };

  const handleApply = async () => {
    if (!selectedOpportunity) return;
    if (!user) {
      const returnUrl = `/opportunities/${selectedOpportunity.id}?action=apply`;
      navigate(`/auth?mode=login&returnUrl=${encodeURIComponent(returnUrl)}`);
      return;
    }
    if (hasApplied(selectedOpportunity.id)) {
      toast.info("You have already applied for this opportunity.");
      return;
    }
    if (isOpportunityExpired(selectedOpportunity.deadline)) {
      toast.error("The deadline for this opportunity has passed.");
      return;
    }
    setIsApplying(true);
    try {
      const { error } = await supabase.from("opportunity_applications").insert({
        opportunity_id: selectedOpportunity.id,
        user_id: user.id,
        form_data: applicationData,
      } as any);
      if (error) {
        if (error.code === "23505") {
          toast.error("You've already applied");
          return;
        }
        throw error;
      }
      await supabase.rpc("increment_opportunity_applications" as any, { opp_id: selectedOpportunity.id });
      toast.success("Application submitted!");
      setShowApplyDialog(false);
      setApplicationData({});
      loadMyApplications();
      loadOpportunities();
    } catch (e: any) {
      console.error(e);
      toast.error("Failed to submit application");
    } finally {
      setIsApplying(false);
    }
  };

  const openDetail = (opp: Opportunity) => {
    setSelectedOpportunity(opp);
    setShowDetailView(true);
    window.scrollTo({ top: 0, behavior: "smooth" });
    supabase.rpc("increment_opportunity_views" as any, { opp_id: opp.id }).then(() => {}, console.error);
  };

  const openApply = (opp: Opportunity) => {
    setSelectedOpportunity(opp);
    setApplicationData({});
    if (opp.external_url && !opp.has_in_app_form) {
      window.open(opp.external_url, "_blank");
      return;
    }
    if (!user) {
      const returnUrl = `/opportunities/${opp.id}?action=apply`;
      toast.info("Please log in or register to complete your application.");
      navigate(`/auth?mode=login&returnUrl=${encodeURIComponent(returnUrl)}`);
      return;
    }
    if (hasApplied(opp.id)) {
      toast.info("You have already applied for this opportunity.");
      return;
    }
    if (isOpportunityExpired(opp.deadline)) {
      toast.error("This opportunity has expired.");
      return;
    }
    setShowApplyDialog(true);
  };

  const categoryCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const o of opportunities) {
      counts[o.category] = (counts[o.category] || 0) + 1;
    }
    return counts;
  }, [opportunities]);

  const portalStats = useMemo(() => {
    const open = opportunities.filter((o) => !isOpportunityExpired(o.deadline));
    const remote = open.filter((o) => o.is_remote).length;
    const totalFunding = open.reduce((sum, o) => sum + Number(o.prize_amount || 0), 0);
    const closingSoon = open.filter((o) => {
      const d = daysUntilDeadline(o.deadline);
      return d !== null && d >= 0 && d <= 14;
    });
    return { openCount: open.length, remoteCount: remote, totalFunding, closingSoon };
  }, [opportunities]);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = opportunities.filter((o) => {
      const matchesSearch =
        !q ||
        o.title.toLowerCase().includes(q) ||
        (o.description || "").toLowerCase().includes(q) ||
        (o.organization || "").toLowerCase().includes(q) ||
        (o.tags || []).some((t) => t.toLowerCase().includes(q));
      const matchesCategory = categoryFilter === "all" || o.category === categoryFilter;
      const matchesMode =
        workModeFilter === "all" ||
        (workModeFilter === "remote" && o.is_remote) ||
        (workModeFilter === "onsite" && !o.is_remote);
      const matchesFunded = !fundedOnly || Number(o.prize_amount || 0) > 0;
      const matchesExpired = includeExpired || !isOpportunityExpired(o.deadline);
      const matchesSaved = !savedOnly || savedIds.includes(o.id);
      return matchesSearch && matchesCategory && matchesMode && matchesFunded && matchesExpired && matchesSaved;
    });

    list.sort((a, b) => {
      if (sortBy === "deadline") {
        const ta = a.deadline ? new Date(a.deadline).getTime() : Number.MAX_SAFE_INTEGER;
        const tb = b.deadline ? new Date(b.deadline).getTime() : Number.MAX_SAFE_INTEGER;
        return ta - tb;
      }
      if (sortBy === "prize") return Number(b.prize_amount || 0) - Number(a.prize_amount || 0);
      if (sortBy === "popular") return (b.views_count || 0) - (a.views_count || 0);
      return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
    });
    return list;
  }, [opportunities, searchQuery, categoryFilter, workModeFilter, fundedOnly, includeExpired, savedOnly, savedIds, sortBy]);

  const activeFilterCount = [
    categoryFilter !== "all",
    workModeFilter !== "all",
    fundedOnly,
    includeExpired,
    savedOnly,
    searchQuery.trim() !== "",
  ].filter(Boolean).length;

  const resetFilters = () => {
    setSearchQuery("");
    setCategoryFilter("all");
    setWorkModeFilter("all");
    setFundedOnly(false);
    setIncludeExpired(false);
    setSavedOnly(false);
  };

  const getCategoryInfo = (cat: string) => CATEGORIES.find((c) => c.value === cat) || CATEGORIES[CATEGORIES.length - 1];
  const formatDate = (d: string | null) =>
    d ? new Date(d).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : null;

  const FilterSidebarBody = () => (
    <div className="space-y-5">
      <div className="flex items-center justify-between">
        <h3 className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
          <SlidersHorizontal className="w-3.5 h-3.5" /> Refine Results
        </h3>
        {activeFilterCount > 0 && (
          <button type="button" onClick={resetFilters} className="text-xs text-primary hover:underline font-medium">
            Reset ({activeFilterCount})
          </button>
        )}
      </div>

      {/* Category List */}
      <div className="space-y-1.5">
        <Label className="text-xs font-semibold">Category</Label>
        <div className="space-y-1 max-h-64 overflow-y-auto pr-1">
          <button
            type="button"
            onClick={() => setCategoryFilter("all")}
            className={`w-full flex items-center justify-between text-xs px-2.5 py-2 rounded-lg transition-colors ${
              categoryFilter === "all" ? "bg-primary text-primary-foreground font-semibold" : "hover:bg-muted text-foreground"
            }`}
          >
            <span>All Opportunities</span>
            <span className="opacity-75">{opportunities.length}</span>
          </button>
          {CATEGORIES.map((c) => {
            const Icon = c.icon;
            const count = categoryCounts[c.value] || 0;
            return (
              <button
                key={c.value}
                type="button"
                onClick={() => setCategoryFilter(c.value)}
                className={`w-full flex items-center justify-between text-xs px-2.5 py-1.5 rounded-lg transition-colors ${
                  categoryFilter === c.value ? "bg-primary text-primary-foreground font-semibold" : "hover:bg-muted text-muted-foreground hover:text-foreground"
                }`}
              >
                <span className="flex items-center gap-2 truncate">
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">{c.label}</span>
                </span>
                <span className="text-[11px] opacity-75">{count}</span>
              </button>
            );
          })}
        </div>
      </div>

      <Separator />

      {/* Work Mode */}
      <div className="space-y-1.5">
        <Label className="text-xs font-semibold">Location Mode</Label>
        <Select value={workModeFilter} onValueChange={(v: any) => setWorkModeFilter(v)}>
          <SelectTrigger className="h-9 text-xs"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Locations</SelectItem>
            <SelectItem value="remote">Remote / Online Only</SelectItem>
            <SelectItem value="onsite">In-Person / Local Only</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {/* Toggles */}
      <div className="space-y-3 pt-1">
        <div className="flex items-center justify-between">
          <Label htmlFor="funded-only" className="text-xs cursor-pointer">Funded / Paid Prize Only</Label>
          <Switch id="funded-only" checked={fundedOnly} onCheckedChange={setFundedOnly} />
        </div>
        <div className="flex items-center justify-between">
          <Label htmlFor="saved-only" className="text-xs cursor-pointer">Saved Shortlist ({savedIds.length})</Label>
          <Switch id="saved-only" checked={savedOnly} onCheckedChange={setSavedOnly} />
        </div>
        <div className="flex items-center justify-between">
          <Label htmlFor="include-exp" className="text-xs cursor-pointer">Include Expired</Label>
          <Switch id="include-exp" checked={includeExpired} onCheckedChange={setIncludeExpired} />
        </div>
      </div>

      <Separator />

      {/* AI Career Coach Cross-Link Card */}
      <div className="rounded-xl border border-primary/25 bg-primary/5 p-3.5 space-y-2">
        <p className="text-xs font-bold flex items-center gap-1.5 text-primary">
          <Sparkles className="w-3.5 h-3.5" /> Application Readiness Tip
        </p>
        <p className="text-[11px] text-muted-foreground leading-relaxed">
          Not sure which scholarships or fellowships fit your background? Let the AI Career Coach map your best options first.
        </p>
        <Button size="sm" variant="outline" className="w-full h-8 text-xs" onClick={() => navigate("/ai-career-coach")}>
          Open AI Career Coach →
        </Button>
      </div>
    </div>
  );

  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <div className="w-14 h-14 rounded-full border-4 border-primary border-t-transparent animate-spin" />
      </div>
    );
  }

  if (showDetailView && selectedOpportunity) {
    const catInfo = getCategoryInfo(selectedOpportunity.category);
    const related = opportunities
      .filter(
        (o) =>
          o.id !== selectedOpportunity.id &&
          (o.category === selectedOpportunity.category || !isOpportunityExpired(o.deadline))
      )
      .slice(0, 4);

    return (
      <>
        <OpportunityDetailView
          opportunity={selectedOpportunity}
          categoryLabel={catInfo.label}
          categoryColorClass={catInfo.color}
          relatedOpportunities={related}
          isSaved={savedIds.includes(selectedOpportunity.id)}
          hasApplied={hasApplied(selectedOpportunity.id)}
          isExpired={isOpportunityExpired(selectedOpportunity.deadline)}
          daysLeft={daysUntilDeadline(selectedOpportunity.deadline)}
          onBack={() => {
            setShowDetailView(false);
            if (targetOpportunityId) navigate("/career-opportunities");
          }}
          onApply={() => openApply(selectedOpportunity)}
          onToggleSave={() => toggleSaveOpportunity(selectedOpportunity.id)}
          onShare={() => handleShareOpportunity(selectedOpportunity)}
          onSelectRelated={(rel) => openDetail(rel)}
          onSelectTag={(tag) => {
            setSearchQuery(tag);
            setShowDetailView(false);
          }}
          onOpenCoach={() => navigate("/ai-career-coach")}
        />

        {/* Preserve in-app Application modal when Apply is clicked from the Detail View */}
        <Dialog open={showApplyDialog} onOpenChange={setShowApplyDialog}>
          <DialogContent className="max-w-md">
            <DialogHeader>
              <DialogTitle>Apply: {selectedOpportunity.title}</DialogTitle>
              <DialogDescription>Fill out the application details below to submit.</DialogDescription>
            </DialogHeader>
            <div className="space-y-4">
              {((selectedOpportunity.form_fields as any[]) || [
                { name: "full_name", label: "Full Name", type: "text", required: true },
                { name: "email", label: "Email Address", type: "email", required: true },
                { name: "motivation", label: "Why are you interested?", type: "textarea", required: true },
                { name: "experience", label: "Relevant Experience", type: "textarea", required: false },
              ]).map((field: any) => (
                <div key={field.name}>
                  <Label>{field.label} {field.required && <span className="text-destructive">*</span>}</Label>
                  {field.type === "textarea" ? (
                    <Textarea
                      value={applicationData[field.name] || ""}
                      onChange={(e) => setApplicationData((prev) => ({ ...prev, [field.name]: e.target.value }))}
                      className="mt-1"
                    />
                  ) : (
                    <Input
                      type={field.type || "text"}
                      value={applicationData[field.name] || ""}
                      onChange={(e) => setApplicationData((prev) => ({ ...prev, [field.name]: e.target.value }))}
                      className="mt-1"
                    />
                  )}
                </div>
              ))}
              <Button onClick={handleApply} disabled={isApplying} className="w-full gap-2">
                {isApplying ? "Submitting..." : <><Send className="w-4 h-4" /> Submit Application</>}
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      </>
    );
  }

  return (
    <div className="min-h-screen bg-background pb-14">
      {/* Sticky Top Header */}
      <header className="sticky top-0 z-30 border-b border-border/80 bg-background/95 backdrop-blur-md">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <Button variant="ghost" size="sm" onClick={() => navigate("/dashboard")} className="shrink-0">
              <ArrowLeft className="w-4 h-4 mr-1.5" /> Dashboard
            </Button>
            <Separator orientation="vertical" className="h-5 hidden sm:block" />
            <div className="hidden sm:flex items-center gap-2 min-w-0">
              <div className="w-7 h-7 rounded-lg bg-primary/15 text-primary flex items-center justify-center shrink-0">
                <Rocket className="w-4 h-4" />
              </div>
              <span className="font-bold text-sm truncate">Career &amp; Opportunities Hub</span>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <Button variant="outline" size="sm" onClick={() => navigate("/ai-career-coach")} className="hidden sm:inline-flex gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-primary" /> AI Career Coach
            </Button>
            <Button
              size="sm"
              onClick={() => {
                if (!user) {
                  navigate(`/auth?mode=login&returnUrl=${encodeURIComponent("/career-opportunities")}`);
                  return;
                }
                setShowPostDialog(true);
              }}
              className="gap-1.5"
            >
              <Plus className="w-4 h-4" /> Post Opportunity
            </Button>
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 sm:px-6 pt-6 space-y-6">
        <PageHeroBanner
          image={heroOpportunitiesImg}
          title="STEM Opportunities & Global Fellowships"
          subtitle="Curated scholarships, research fellowships, internships, hackathons, grants, and competitions for African and global STEM talent."
          badge="Verified Opportunities"
        />

        {/* Portal Summary Strip */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <Card className="p-4 border-border/70">
            <p className="text-[11px] font-medium text-muted-foreground">Active Listings</p>
            <p className="text-xl font-extrabold mt-1 text-foreground">{portalStats.openCount}</p>
          </Card>
          <Card className="p-4 border-border/70">
            <p className="text-[11px] font-medium text-muted-foreground">Remote / Global Open</p>
            <p className="text-xl font-extrabold mt-1 text-primary">{portalStats.remoteCount}</p>
          </Card>
          <Card className="p-4 border-border/70">
            <p className="text-[11px] font-medium text-muted-foreground">Closing Within 14 Days</p>
            <p className="text-xl font-extrabold mt-1 text-amber-500">{portalStats.closingSoon.length}</p>
          </Card>
          <Card className="p-4 border-border/70">
            <p className="text-[11px] font-medium text-muted-foreground">My Applications &amp; Saved</p>
            <p className="text-xl font-extrabold mt-1 text-emerald-600">
              {myApplications.length} <span className="text-xs font-normal text-muted-foreground">applied · {savedIds.length} saved</span>
            </p>
          </Card>
        </div>

        {unavailableLink && (
          <Card className="p-4 border-destructive/40 bg-destructive/10 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-sm text-foreground">
              <AlertCircle className="w-4 h-4 text-destructive shrink-0" />
              <span>This opportunity is no longer available or has been removed.</span>
            </div>
            <Button variant="ghost" size="sm" onClick={() => { setUnavailableLink(false); navigate("/career-opportunities"); }}>
              Browse All
            </Button>
          </Card>
        )}

        <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-5">
          <TabsList className="bg-muted/60 p-1">
            <TabsTrigger value="browse">Browse All ({filtered.length})</TabsTrigger>
            <TabsTrigger value="my-applications">My Applications ({myApplications.length})</TabsTrigger>
            <TabsTrigger value="my-posts">My Posts</TabsTrigger>
          </TabsList>

          <TabsContent value="browse" className="space-y-5">
            {/* Search & Sort Toolbar */}
            <div className="flex flex-wrap items-center gap-2.5">
              <Button
                variant="outline"
                size="sm"
                className="hidden lg:inline-flex"
                onClick={() => setSidebarOpen((v) => !v)}
              >
                {sidebarOpen ? <PanelLeftClose className="w-4 h-4 mr-1.5" /> : <PanelLeftOpen className="w-4 h-4 mr-1.5" />}
                {sidebarOpen ? "Hide Filters" : "Show Filters"}
              </Button>

              <Sheet open={mobileFilterOpen} onOpenChange={setMobileFilterOpen}>
                <SheetTrigger asChild>
                  <Button variant="outline" size="sm" className="lg:hidden">
                    <SlidersHorizontal className="w-4 h-4 mr-1.5" />
                    Filters {activeFilterCount > 0 ? `(${activeFilterCount})` : ""}
                  </Button>
                </SheetTrigger>
                <SheetContent side="left" className="w-80 overflow-y-auto">
                  <SheetHeader className="mb-4">
                    <SheetTitle>Filter Opportunities</SheetTitle>
                  </SheetHeader>
                  <FilterSidebarBody />
                </SheetContent>
              </Sheet>

              <div className="relative flex-1 min-w-[200px]">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                <Input
                  placeholder="Search scholarships, internships, organizations, or #tags..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="pl-9 h-9"
                />
              </div>

              <Select value={sortBy} onValueChange={(v: any) => setSortBy(v)}>
                <SelectTrigger className="w-48 h-9 text-xs"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="newest">Sort: Newest Listed</SelectItem>
                  <SelectItem value="deadline">Sort: Closing Soonest</SelectItem>
                  <SelectItem value="prize">Sort: Highest Award ($)</SelectItem>
                  <SelectItem value="popular">Sort: Most Viewed</SelectItem>
                </SelectContent>
              </Select>
            </div>

            {/* Active Filter Chips */}
            {activeFilterCount > 0 && (
              <div className="flex flex-wrap items-center gap-2">
                {categoryFilter !== "all" && (
                  <Badge variant="secondary" className="gap-1 text-xs">
                    {getCategoryInfo(categoryFilter).label}
                    <button type="button" onClick={() => setCategoryFilter("all")}><X className="w-3 h-3" /></button>
                  </Badge>
                )}
                {workModeFilter !== "all" && (
                  <Badge variant="secondary" className="gap-1 text-xs capitalize">
                    {workModeFilter}
                    <button type="button" onClick={() => setWorkModeFilter("all")}><X className="w-3 h-3" /></button>
                  </Badge>
                )}
                {fundedOnly && (
                  <Badge variant="secondary" className="gap-1 text-xs">
                    Funded Only
                    <button type="button" onClick={() => setFundedOnly(false)}><X className="w-3 h-3" /></button>
                  </Badge>
                )}
                {savedOnly && (
                  <Badge variant="secondary" className="gap-1 text-xs">
                    Saved Shortlist
                    <button type="button" onClick={() => setSavedOnly(false)}><X className="w-3 h-3" /></button>
                  </Badge>
                )}
              </div>
            )}

            {/* Main 2-Column Body */}
            <div className="flex gap-6 items-start">
              {sidebarOpen && (
                <aside className="hidden lg:block w-64 xl:w-72 shrink-0 sticky top-20 rounded-xl border border-border bg-card p-4 shadow-xs">
                  <FilterSidebarBody />
                </aside>
              )}

              <div className="flex-1 min-w-0">
                {filtered.length === 0 ? (
                  <Card className="text-center py-16 px-6 border-dashed">
                    <Rocket className="w-12 h-12 mx-auto mb-4 text-muted-foreground/30" />
                    <p className="text-lg font-semibold">No opportunities match your filters</p>
                    <p className="text-sm text-muted-foreground mt-1 mb-4">
                      Try clearing your search or category filter, or post a new STEM opportunity for the community.
                    </p>
                    {activeFilterCount > 0 && (
                      <Button variant="outline" size="sm" onClick={resetFilters}>Reset All Filters</Button>
                    )}
                  </Card>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                    {filtered.map((opp) => {
                      const cat = getCategoryInfo(opp.category);
                      const Icon = cat.icon;
                      const applied = hasApplied(opp.id);
                      const saved = savedIds.includes(opp.id);
                      const dLeft = daysUntilDeadline(opp.deadline);
                      const expired = isOpportunityExpired(opp.deadline);
                      const orgInitial = (opp.organization || opp.title || "S").slice(0, 2).toUpperCase();

                      return (
                        <Card
                          key={opp.id}
                          className="flex flex-col justify-between border-border/80 hover:border-primary/45 hover:shadow-md transition-all cursor-pointer group"
                          onClick={() => openDetail(opp)}
                        >
                          <div>
                            <CardHeader className="pb-3 space-y-2.5">
                              <div className="flex items-start justify-between gap-2">
                                <Badge variant="outline" className={`${cat.color} border-0 text-[11px] font-medium`}>
                                  <Icon className="w-3 h-3 mr-1" /> {cat.label}
                                </Badge>
                                <div className="flex items-center gap-1">
                                  {dLeft !== null && dLeft >= 0 && dLeft <= 7 && (
                                    <Badge variant="destructive" className="text-[10px]">
                                      <Clock className="w-2.5 h-2.5 mr-1" /> {dLeft === 0 ? "Due today" : `${dLeft}d left`}
                                    </Badge>
                                  )}
                                  <button
                                    type="button"
                                    onClick={(e) => toggleSaveOpportunity(opp.id, e)}
                                    className="p-1 rounded-md text-muted-foreground hover:text-primary hover:bg-muted transition-colors"
                                    title={saved ? "Remove bookmark" : "Save opportunity"}
                                  >
                                    {saved ? <BookmarkCheck className="w-4 h-4 text-primary" /> : <Bookmark className="w-4 h-4" />}
                                  </button>
                                </div>
                              </div>

                              <div className="flex items-start gap-2.5">
                                <div className="w-9 h-9 rounded-lg bg-primary/10 text-primary font-bold text-xs flex items-center justify-center shrink-0 mt-0.5">
                                  {orgInitial}
                                </div>
                                <div className="min-w-0">
                                  <CardTitle className="text-base leading-snug group-hover:text-primary transition-colors line-clamp-2">
                                    {opp.title}
                                  </CardTitle>
                                  {opp.organization && (
                                    <CardDescription className="flex items-center gap-1 text-xs mt-1 truncate">
                                      <Building className="w-3 h-3 shrink-0" /> {opp.organization}
                                    </CardDescription>
                                  )}
                                </div>
                              </div>
                            </CardHeader>

                            <CardContent className="pb-3 space-y-3">
                              {opp.description && (
                                <p className="text-xs sm:text-sm text-muted-foreground line-clamp-2 leading-relaxed">
                                  {opp.description}
                                </p>
                              )}

                              <div className="flex flex-wrap gap-1.5 text-[11px] text-muted-foreground">
                                {(opp.is_remote || opp.location) && (
                                  <Badge variant="secondary" className="font-normal gap-1 text-[11px]">
                                    <MapPin className="w-3 h-3" /> {opp.is_remote ? "Remote" : opp.location}
                                  </Badge>
                                )}
                                {opp.deadline && (
                                  <Badge variant="outline" className="font-normal gap-1 text-[11px]">
                                    <Calendar className="w-3 h-3" /> Due {formatDate(opp.deadline)}
                                  </Badge>
                                )}
                                {opp.prize_amount > 0 && (
                                  <Badge className="bg-emerald-500/15 text-emerald-600 border-0 font-semibold gap-1 text-[11px]">
                                    <Trophy className="w-3 h-3" /> ${Number(opp.prize_amount).toLocaleString()}
                                  </Badge>
                                )}
                              </div>

                              {opp.tags && opp.tags.length > 0 && (
                                <div className="flex flex-wrap gap-1">
                                  {opp.tags.slice(0, 3).map((tag) => (
                                    <button
                                      key={tag}
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        setSearchQuery(tag);
                                      }}
                                      className="text-[10px] px-2 py-0.5 rounded bg-muted/70 hover:bg-primary/10 hover:text-primary text-muted-foreground"
                                    >
                                      #{tag}
                                    </button>
                                  ))}
                                </div>
                              )}
                            </CardContent>
                          </div>

                          <CardFooter className="pt-3 border-t border-border/60">
                            <div className="flex items-center justify-between w-full gap-2">
                              <div className="flex items-center gap-3 text-xs text-muted-foreground">
                                <span className="flex items-center gap-1"><Eye className="w-3 h-3" /> {opp.views_count}</span>
                                <span className="flex items-center gap-1"><Users className="w-3 h-3" /> {opp.applications_count}</span>
                              </div>
                              <div className="flex items-center gap-1">
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleShareOpportunity(opp);
                                  }}
                                  className="px-2 h-8 text-muted-foreground hover:text-foreground"
                                  title="Share opportunity"
                                >
                                  <Share2 className="w-3.5 h-3.5" />
                                </Button>
                                {applied ? (
                                  <Badge variant="secondary" className="text-xs gap-1">
                                    <CheckCircle2 className="w-3 h-3 text-emerald-500" /> Applied
                                  </Badge>
                                ) : expired ? (
                                  <Badge variant="outline" className="text-xs text-muted-foreground">Closed</Badge>
                                ) : (
                                  <Button
                                    size="sm"
                                    variant="default"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      openApply(opp);
                                    }}
                                    className="text-xs h-8"
                                  >
                                    Apply <Send className="w-3 h-3 ml-1" />
                                  </Button>
                                )}
                              </div>
                            </div>
                          </CardFooter>
                        </Card>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </TabsContent>

          <TabsContent value="my-applications">
            {myApplications.length === 0 ? (
              <Card className="text-center py-16 border-dashed">
                <Send className="w-12 h-12 mx-auto mb-3 text-muted-foreground/30" />
                <p className="text-lg font-semibold">No applications submitted yet</p>
                <p className="text-sm text-muted-foreground mt-1 mb-4">
                  Explore open scholarships, fellowships, and hackathons to apply directly.
                </p>
                <Button size="sm" onClick={() => setActiveTab("browse")}>Browse Opportunities</Button>
              </Card>
            ) : (
              <div className="space-y-3">
                {myApplications.map((app) => {
                  const opp = opportunities.find((o) => o.id === app.opportunity_id);
                  return (
                    <Card key={app.id} className="hover:border-primary/40 transition-colors">
                      <CardContent className="p-4 flex flex-wrap items-center justify-between gap-3">
                        <div>
                          <p className="font-semibold text-foreground">{opp?.title || "Opportunity"}</p>
                          <p className="text-xs text-muted-foreground mt-0.5">
                            {opp?.organization ? `${opp.organization} · ` : ""}Applied {formatDate(app.submitted_at)}
                          </p>
                        </div>
                        <div className="flex items-center gap-2">
                          <Badge variant={app.status === "accepted" ? "default" : app.status === "rejected" ? "destructive" : "secondary"} className="capitalize">
                            {app.status}
                          </Badge>
                          {opp && (
                            <Button size="sm" variant="outline" onClick={() => openDetail(opp)}>View</Button>
                          )}
                        </div>
                      </CardContent>
                    </Card>
                  );
                })}
              </div>
            )}
          </TabsContent>

          <TabsContent value="my-posts">
            <MyPostedOpportunities userId={user?.id} onRefresh={loadOpportunities} />
          </TabsContent>
        </Tabs>
      </main>

      {/* Apply Dialog */}
      <Dialog open={showApplyDialog} onOpenChange={setShowApplyDialog}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Apply: {selectedOpportunity?.title}</DialogTitle>
            <DialogDescription>Fill out the application details below to submit.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            {((selectedOpportunity?.form_fields as any[]) || [
              { name: "full_name", label: "Full Name", type: "text", required: true },
              { name: "email", label: "Email Address", type: "email", required: true },
              { name: "motivation", label: "Why are you interested?", type: "textarea", required: true },
              { name: "experience", label: "Relevant Experience", type: "textarea", required: false },
            ]).map((field: any) => (
              <div key={field.name}>
                <Label>{field.label} {field.required && <span className="text-destructive">*</span>}</Label>
                {field.type === "textarea" ? (
                  <Textarea
                    value={applicationData[field.name] || ""}
                    onChange={(e) => setApplicationData((prev) => ({ ...prev, [field.name]: e.target.value }))}
                    className="mt-1"
                  />
                ) : (
                  <Input
                    type={field.type || "text"}
                    value={applicationData[field.name] || ""}
                    onChange={(e) => setApplicationData((prev) => ({ ...prev, [field.name]: e.target.value }))}
                    className="mt-1"
                  />
                )}
              </div>
            ))}
            <Button onClick={handleApply} disabled={isApplying} className="w-full gap-2">
              {isApplying ? "Submitting..." : <><Send className="w-4 h-4" /> Submit Application</>}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Post Dialog */}
      <Dialog open={showPostDialog} onOpenChange={setShowPostDialog}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Post a Scholarship or STEM Opportunity</DialogTitle>
            <DialogDescription>Publish detailed scholarship, fellowship, internship, grant, or competition listings for students.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div><Label>Title *</Label><Input value={postForm.title} onChange={(e) => setPostForm((f) => ({ ...f, title: e.target.value }))} className="mt-1" placeholder="e.g. Chevening / Wellcome Medical Research Scholarship 2027" /></div>
            <div><Label>Overview &amp; Description</Label><Textarea value={postForm.description} onChange={(e) => setPostForm((f) => ({ ...f, description: e.target.value }))} className="mt-1" rows={4} placeholder="Full description of the scholarship, programme aims, and host institution..." /></div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <Label>Category *</Label>
                <Select value={postForm.category} onValueChange={(v) => setPostForm((f) => ({ ...f, category: v }))}>
                  <SelectTrigger className="mt-1"><SelectValue /></SelectTrigger>
                  <SelectContent>{CATEGORIES.map((c) => <SelectItem key={c.value} value={c.value}>{c.label}</SelectItem>)}</SelectContent>
                </Select>
              </div>
              <div>
                <Label>Funding Type</Label>
                <Select value={postForm.funding_type} onValueChange={(v) => setPostForm((f) => ({ ...f, funding_type: v }))}>
                  <SelectTrigger className="mt-1"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="full_funding">Full Funding / Tuition + Stipend</SelectItem>
                    <SelectItem value="partial_funding">Partial Funding / Grant</SelectItem>
                    <SelectItem value="paid_internship">Paid Stipend / Salary</SelectItem>
                    <SelectItem value="cash_prize">Cash Prize / Seed Award</SelectItem>
                    <SelectItem value="unpaid_merit">Merit Recognition / Access</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label>Target Study Level</Label>
                <Input value={postForm.study_level} onChange={(e) => setPostForm((f) => ({ ...f, study_level: e.target.value }))} className="mt-1" placeholder="e.g. Undergraduate / MBBS / MSc" />
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div><Label>Organization / Host</Label><Input value={postForm.organization} onChange={(e) => setPostForm((f) => ({ ...f, organization: e.target.value }))} className="mt-1" placeholder="e.g. University of Oxford" /></div>
              <div><Label>Country</Label><Input value={postForm.country} onChange={(e) => setPostForm((f) => ({ ...f, country: e.target.value }))} className="mt-1" placeholder="e.g. United Kingdom" /></div>
              <div><Label>City / Campus</Label><Input value={postForm.location} onChange={(e) => setPostForm((f) => ({ ...f, location: e.target.value }))} className="mt-1" placeholder="City or Campus" /></div>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div><Label>Deadline</Label><Input type="date" value={postForm.deadline} onChange={(e) => setPostForm((f) => ({ ...f, deadline: e.target.value }))} className="mt-1" /></div>
              <div><Label>Start Date</Label><Input type="date" value={postForm.start_date} onChange={(e) => setPostForm((f) => ({ ...f, start_date: e.target.value }))} className="mt-1" /></div>
              <div>
                <Label>Currency</Label>
                <Select value={postForm.currency} onValueChange={(v) => setPostForm((f) => ({ ...f, currency: v }))}>
                  <SelectTrigger className="mt-1"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="USD">USD ($)</SelectItem>
                    <SelectItem value="GBP">GBP (£)</SelectItem>
                    <SelectItem value="EUR">EUR (€)</SelectItem>
                    <SelectItem value="NGN">NGN (₦)</SelectItem>
                    <SelectItem value="CAD">CAD (CA$)</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div><Label>Award Value</Label><Input type="number" value={postForm.prize_amount || ""} onChange={(e) => setPostForm((f) => ({ ...f, prize_amount: Number(e.target.value) }))} className="mt-1" placeholder="e.g. 15000" /></div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div><Label>Eligibility Criteria</Label><Textarea value={postForm.eligibility} onChange={(e) => setPostForm((f) => ({ ...f, eligibility: e.target.value }))} className="mt-1" rows={2} placeholder="Who is eligible to apply..." /></div>
              <div><Label>Benefits Covered (one per line)</Label><Textarea value={postForm.benefits} onChange={(e) => setPostForm((f) => ({ ...f, benefits: e.target.value }))} className="mt-1" rows={2} placeholder={"Full tuition waiver\nMonthly living stipend\nReturn airfare"} /></div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div><Label>Required Documents (one per line)</Label><Textarea value={postForm.required_documents} onChange={(e) => setPostForm((f) => ({ ...f, required_documents: e.target.value }))} className="mt-1" rows={2} placeholder={"Academic transcript\nStatement of purpose\n2 Recommendation letters"} /></div>
              <div><Label>Application Steps (one per line)</Label><Textarea value={postForm.application_steps} onChange={(e) => setPostForm((f) => ({ ...f, application_steps: e.target.value }))} className="mt-1" rows={2} placeholder={"Create portal account\nUpload academic documents\nComplete shortlisting interview"} /></div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div><Label>External Portal URL</Label><Input value={postForm.external_url} onChange={(e) => setPostForm((f) => ({ ...f, external_url: e.target.value }))} className="mt-1" placeholder="https://..." /></div>
              <div><Label>Contact Email (Optional)</Label><Input type="email" value={postForm.contact_email} onChange={(e) => setPostForm((f) => ({ ...f, contact_email: e.target.value }))} className="mt-1" placeholder="scholarships@institution.edu" /></div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div><Label>Banner Image URL (Optional)</Label><Input value={postForm.banner_image_url} onChange={(e) => setPostForm((f) => ({ ...f, banner_image_url: e.target.value }))} className="mt-1" placeholder="https://..." /></div>
              <div><Label>Tags (comma-separated)</Label><Input value={postForm.tags} onChange={(e) => setPostForm((f) => ({ ...f, tags: e.target.value }))} className="mt-1" placeholder="Medicine, Scholarship, STEM, Africa" /></div>
            </div>
            <div className="flex flex-wrap items-center gap-6">
              <div className="flex items-center gap-2"><Switch checked={postForm.is_remote} onCheckedChange={(v) => setPostForm((f) => ({ ...f, is_remote: v }))} /><Label>Remote / International</Label></div>
              <div className="flex items-center gap-2"><Switch checked={postForm.has_in_app_form} onCheckedChange={(v) => setPostForm((f) => ({ ...f, has_in_app_form: v }))} /><Label>Enable In-App Application Form</Label></div>
            </div>
            <Button onClick={handlePostOpportunity} disabled={isPosting} className="w-full">
              {isPosting ? "Publishing Opportunity..." : "Publish Opportunity"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function MyPostedOpportunities({ userId, onRefresh }: { userId: string | undefined; onRefresh: () => void }) {
  const [posts, setPosts] = useState<Opportunity[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!userId) {
      setLoading(false);
      return;
    }
    supabase
      .from("opportunities")
      .select("*")
      .eq("creator_id", userId)
      .order("created_at", { ascending: false })
      .then(({ data, error }) => {
        if (!error) setPosts((data as unknown as Opportunity[]) || []);
        setLoading(false);
      });
  }, [userId]);

  const handleDelete = async (id: string) => {
    const { error } = await supabase.from("opportunities").delete().eq("id", id);
    if (error) {
      toast.error("Failed to delete");
      return;
    }
    setPosts((p) => p.filter((o) => o.id !== id));
    onRefresh();
    toast.success("Opportunity deleted");
  };

  if (loading) return <div className="text-center py-8 text-muted-foreground">Loading...</div>;
  if (posts.length === 0) {
    return (
      <Card className="text-center py-16 border-dashed text-muted-foreground">
        <Plus className="w-12 h-12 mx-auto mb-3 opacity-30" />
        <p className="text-lg font-semibold text-foreground">No posted opportunities yet</p>
        <p className="text-sm mt-1">Click &quot;Post Opportunity&quot; above to share with the community.</p>
      </Card>
    );
  }

  return (
    <div className="space-y-3">
      {posts.map((p) => (
        <Card key={p.id}>
          <CardContent className="p-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="font-semibold text-foreground">{p.title}</p>
              <p className="text-xs text-muted-foreground mt-0.5">
                {p.applications_count} applications · {p.views_count} views
              </p>
            </div>
            <Button variant="destructive" size="sm" onClick={() => handleDelete(p.id)}>Delete</Button>
          </CardContent>
        </Card>
      ))}
    </div>
  );
}
