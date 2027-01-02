import { useState, useEffect } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { Header } from "@/components/dashboard/Header";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription } from "@/components/ui/dialog";
import {
  GraduationCap, Calendar, DollarSign, Clock, Star, Video, 
  ShieldCheck, ArrowRight, CheckCircle2, AlertCircle, Building2, 
  Send, Users, BookOpen, Loader2, Bell, Sparkles, Layers, Camera
} from "lucide-react";
import { TutorAvatar } from "@/components/tutors/TutorAvatar";
import { toast } from "sonner";
import { 
  checkUserTutorStatus, 
  fetchUserBookings, 
  fetchTutorWallet, 
  updateTutorBankDetails, 
  fetchTutorReviews 
} from "@/lib/tutorService";
import { fetchUserProgrammes } from "@/lib/openTutoringService";
import { TutorOpenBoardSection } from "@/components/tutors/TutorOpenBoardSection";
import { TutoringProgrammesManager } from "@/components/tutors/TutoringProgrammesManager";
import {
  syncServerTimeOffset,
  evaluateJoinAccess,
  formatCountdownDuration,
  sendSessionReminderNotification,
  TUTOR_ROOM_JOIN_WINDOW_MINUTES,
} from "@/lib/classroomTiming";
import { TutorProfile, TutorBooking, TutorWallet, TutorReview, TutoringProgramme } from "@/types/tutorMarketplace";

export default function TutorDashboard() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [user, setUser] = useState<any>(null);
  const [profile, setProfile] = useState<any>(null);
  const [tutor, setTutor] = useState<TutorProfile | null>(null);
  const [bookings, setBookings] = useState<TutorBooking[]>([]);
  const [programmes, setProgrammes] = useState<TutoringProgramme[]>([]);
  const [wallet, setWallet] = useState<TutorWallet | null>(null);
  const [reviews, setReviews] = useState<TutorReview[]>([]);
  const [loading, setLoading] = useState(true);

  // Bank update modal
  const [bankModalOpen, setBankModalOpen] = useState(false);
  const [bankName, setBankName] = useState("");
  const [accountNumber, setAccountNumber] = useState("");
  const [accountName, setAccountName] = useState("");
  const [isUpdatingBank, setIsUpdatingBank] = useState(false);
  const [uploadingHeadshot, setUploadingHeadshot] = useState(false);
  const [serverOffsetMs, setServerOffsetMs] = useState(0);
  const [, setClockTick] = useState(0);

  useEffect(() => {
    syncServerTimeOffset().then(setServerOffsetMs).catch(() => {});
    const timer = setInterval(() => setClockTick((t) => t + 1), 1000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      setUser(session?.user ?? null);
      if (!session?.user) {
        navigate("/auth");
        return;
      }
      loadTutorData(session.user.id);
    });
  }, [navigate]);

  const loadTutorData = async (userId: string) => {
    try {
      setLoading(true);
      const [profileRes, tutorData] = await Promise.all([
        supabase.from("profiles").select("*").eq("id", userId).maybeSingle(),
        checkUserTutorStatus(userId),
      ]);

      if (profileRes.data) setProfile(profileRes.data);

      if (!tutorData || tutorData.verification_status !== "verified") {
        toast.error("You need an approved tutor account to view this dashboard");
        navigate("/tutors");
        return;
      }

      setTutor(tutorData);

      const [bookingsData, walletData, reviewsData, programmesData] = await Promise.all([
        fetchUserBookings(userId, "tutor"),
        fetchTutorWallet(tutorData.id),
        fetchTutorReviews(tutorData.id),
        fetchUserProgrammes(userId, "tutor", tutorData.id),
      ]);

      setBookings(bookingsData);
      setWallet(walletData);
      setReviews(reviewsData);
      setProgrammes(programmesData);

      if (walletData) {
        setBankName(walletData.bank_name || "");
        setAccountNumber(walletData.account_number || "");
        setAccountName(walletData.account_name || "");
      }
    } catch (err) {
      console.error("Error loading tutor dashboard:", err);
      toast.error("Failed to load dashboard data");
    } finally {
      setLoading(false);
    }
  };

  const handleSaveBank = async () => {
    if (!tutor || !accountNumber.trim() || !bankName.trim() || !accountName.trim()) {
      toast.error("Please fill in all bank details");
      return;
    }

    setIsUpdatingBank(true);
    try {
      await updateTutorBankDetails(tutor.id, {
        bankName: bankName.trim(),
        accountNumber: accountNumber.trim(),
        accountName: accountName.trim(),
      });
      toast.success("Bank details saved for automated payouts!");
      setBankModalOpen(false);
      const updatedWallet = await fetchTutorWallet(tutor.id);
      setWallet(updatedWallet);
    } catch (err: any) {
      toast.error(err.message || "Failed to update bank details");
    } finally {
      setIsUpdatingBank(false);
    }
  };

  const handleUploadHeadshot = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || !user?.id) return;
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      toast.error("Please choose a JPG, PNG, or WebP photo.");
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      toast.error("Headshot must be smaller than 5 MB.");
      return;
    }
    setUploadingHeadshot(true);
    try {
      const ext = file.name.split(".").pop()?.toLowerCase() || "jpg";
      const filePath = `${user.id}/tutor-headshot-${Date.now()}.${ext}`;
      const { error: upErr } = await supabase.storage
        .from("avatars")
        .upload(filePath, file, { contentType: file.type, upsert: true });
      if (upErr) throw upErr;
      const { data: urlData } = supabase.storage.from("avatars").getPublicUrl(filePath);
      const { error: profErr } = await supabase
        .from("profiles")
        .update({ avatar_url: urlData.publicUrl })
        .eq("id", user.id);
      if (profErr) throw profErr;
      setProfile((prev: any) => ({ ...prev, avatar_url: urlData.publicUrl }));
      toast.success("Professional headshot updated!");
    } catch (err: any) {
      toast.error(err?.message || "Could not upload headshot.");
    } finally {
      setUploadingHeadshot(false);
    }
  };

  if (loading || !tutor) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <div className="text-center space-y-3">
          <Loader2 className="w-10 h-10 animate-spin text-primary mx-auto" />
          <p className="text-sm text-muted-foreground">Loading your Tutor Portal...</p>
        </div>
      </div>
    );
  }

  const upcomingBookings = bookings.filter((b) => b.status === "scheduled");

  return (
    <div className="min-h-screen bg-background flex flex-col">
      <Header userName={profile?.name || "Tutor"} isPremium={profile?.is_premium || false} onSignOut={() => supabase.auth.signOut()} />

      <main className="flex-1 overflow-y-auto">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 space-y-8">
          {/* Top Banner */}
          <div className="glass-card p-6 sm:p-8 rounded-2xl border border-border/80 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-6">
            <div className="flex flex-col sm:flex-row items-start sm:items-center gap-5">
              <div className="flex flex-col items-center gap-2 shrink-0">
                <TutorAvatar
                  name={profile?.name || "Tutor"}
                  avatarUrl={profile?.avatar_url}
                  size="xl"
                  verified
                />
                <label className="inline-flex items-center gap-1 cursor-pointer text-[11px] font-semibold text-primary hover:underline">
                  {uploadingHeadshot ? (
                    <Loader2 className="w-3 h-3 animate-spin" />
                  ) : (
                    <Camera className="w-3 h-3" />
                  )}
                  <span>{profile?.avatar_url ? "Change Headshot" : "Upload Headshot"}</span>
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    className="hidden"
                    disabled={uploadingHeadshot}
                    onChange={handleUploadHeadshot}
                  />
                </label>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center gap-2">
                  <Badge className="bg-primary/20 text-primary border-primary/30 text-xs">
                    <ShieldCheck className="w-3.5 h-3.5 mr-1" />
                    Verified STEM Tutor
                  </Badge>
                  <span className="text-xs text-muted-foreground">Rating: {tutor.rating_average} ★</span>
                </div>
                <h1 className="text-2xl sm:text-3xl font-extrabold text-foreground">
                  Tutor Command Center
                </h1>
                <p className="text-xs sm:text-sm text-muted-foreground">
                  Manage your scheduled lessons, student attendance, wallet payouts, and feedback.
                </p>
              </div>
            </div>

            <Button
              onClick={() => navigate("/tutors")}
              variant="outline"
              className="text-xs border-border/60 gap-1.5"
            >
              <Users className="w-4 h-4 text-primary" />
              Public Directory
            </Button>
          </div>

          {/* Metrics Row */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            <Card className="p-4 glass-card border-border/60 space-y-1">
              <span className="text-[11px] font-semibold text-muted-foreground uppercase">Available Balance</span>
              <p className="text-2xl font-extrabold text-accent">
                ₦{wallet?.available_balance ? Number(wallet.available_balance).toLocaleString() : "0"}
              </p>
              <span className="text-[10px] text-muted-foreground">Ready for withdrawal</span>
            </Card>

            <Card className="p-4 glass-card border-border/60 space-y-1">
              <span className="text-[11px] font-semibold text-muted-foreground uppercase">Pending Clearance</span>
              <p className="text-2xl font-extrabold text-foreground">
                ₦{wallet?.pending_balance ? Number(wallet.pending_balance).toLocaleString() : "0"}
              </p>
              <span className="text-[10px] text-muted-foreground">Clears upon lesson completion</span>
            </Card>

            <Card className="p-4 glass-card border-border/60 space-y-1">
              <span className="text-[11px] font-semibold text-muted-foreground uppercase">Lessons Taught</span>
              <p className="text-2xl font-extrabold text-primary">
                {tutor.total_sessions_completed}
              </p>
              <span className="text-[10px] text-muted-foreground">{upcomingBookings.length} upcoming</span>
            </Card>

            <Card className="p-4 glass-card border-border/60 space-y-1">
              <span className="text-[11px] font-semibold text-muted-foreground uppercase">Hourly Rate</span>
              <p className="text-2xl font-extrabold text-foreground">
                ₦{tutor.hourly_rate.toLocaleString()}
              </p>
              <span className="text-[10px] text-muted-foreground">Per 60 minutes</span>
            </Card>
          </div>

          {/* Main Tabs */}
          <Tabs defaultValue={searchParams.get("tab") || "bookings"} className="space-y-6">
            <TabsList className="bg-secondary/60 p-1 border border-border/50 flex flex-wrap h-auto">
              <TabsTrigger value="bookings" className="gap-2">
                <Calendar className="w-4 h-4" />
                Scheduled Lessons ({upcomingBookings.length})
              </TabsTrigger>
              <TabsTrigger value="opportunities" className="gap-2">
                <Sparkles className="w-4 h-4 text-accent" />
                Open Student Requests
              </TabsTrigger>
              <TabsTrigger value="programmes" className="gap-2">
                <Layers className="w-4 h-4 text-primary" />
                Programmes ({programmes.length})
              </TabsTrigger>
              <TabsTrigger value="payouts" className="gap-2">
                <DollarSign className="w-4 h-4" />
                Wallet & Payouts
              </TabsTrigger>
              <TabsTrigger value="reviews" className="gap-2">
                <Star className="w-4 h-4" />
                Student Reviews ({reviews.length})
              </TabsTrigger>
            </TabsList>

            <TabsContent value="opportunities" className="space-y-4">
              <TutorOpenBoardSection tutor={tutor} />
            </TabsContent>

            <TabsContent value="programmes" className="space-y-4">
              {user?.id && (
                <TutoringProgrammesManager
                  programmes={programmes}
                  role="tutor"
                  currentUserId={user.id}
                  serverOffsetMs={serverOffsetMs}
                  onRefresh={() => void loadTutorData(user.id)}
                />
              )}
            </TabsContent>

            {/* TAB 1: SCHEDULED LESSONS */}
            <TabsContent value="bookings" className="space-y-4">
              {bookings.length === 0 ? (
                <Card className="p-12 text-center glass-card border-border/60">
                  <Calendar className="w-12 h-12 text-muted-foreground/30 mx-auto mb-3" />
                  <h3 className="text-base font-bold text-foreground">No Bookings Yet</h3>
                  <p className="text-xs text-muted-foreground max-w-sm mx-auto mt-1">
                    When students book lessons from your profile, they will appear here with one-click entry to the tutoring room.
                  </p>
                </Card>
              ) : (
                <div className="space-y-3">
                  {bookings.map((b) => {
                    const access = evaluateJoinAccess({
                      scheduledStart: b.scheduled_start,
                      scheduledEnd: b.scheduled_end,
                      durationMinutes: b.duration_minutes,
                      status: b.status,
                      endedAt: b.ended_at,
                      isInstant: b.is_instant,
                      isHostBypass: false,
                      joinWindowMinutes: TUTOR_ROOM_JOIN_WINDOW_MINUTES,
                      serverOffsetMs,
                    });
                    return (
                    <Card
                      key={b.id}
                      className="p-5 glass-card border-border/60 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4"
                    >
                      <div className="space-y-1.5">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-bold text-sm text-foreground">{b.subject}</span>
                          <Badge variant="outline" className="text-[10px] text-primary border-primary/30">
                            {b.session_format === "group" ? "Group" : "1-on-1"}
                          </Badge>
                          {b.is_instant && (
                            <Badge className="bg-amber-500/20 text-amber-400 border-amber-500/30 text-[10px]">
                              Instant
                            </Badge>
                          )}
                          <Badge
                            variant="secondary"
                            className={`text-[10px] ${
                              b.status === "scheduled" || b.status === "in_progress"
                                ? "bg-primary/20 text-primary"
                                : "text-muted-foreground"
                            }`}
                          >
                            {b.status.toUpperCase()}
                          </Badge>
                        </div>
                        <p className="text-xs text-muted-foreground">
                          Student: <span className="font-semibold text-foreground">{b.student?.name || "Student"}</span> • Ref: {b.booking_reference}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          Time: {b.is_instant ? "Instant Session" : new Date(b.scheduled_start).toLocaleString()} ({b.duration_minutes} mins)
                        </p>
                        {access.reason === "too_early" && (
                          <p className="text-[11px] text-amber-400 font-medium flex items-center gap-1">
                            <Bell className="w-3 h-3" />
                            Entry opens 8 mins before start (in{" "}
                            {formatCountdownDuration(Math.ceil(access.msUntilWindowOpens / 1000))})
                          </p>
                        )}
                      </div>

                      <div className="flex items-center gap-4 w-full sm:w-auto justify-between sm:justify-end">
                        <div className="text-right">
                          <span className="text-sm font-extrabold text-accent">
                            {b.is_free ? "FREE" : `₦${b.tutor_earnings.toLocaleString()}`}
                          </span>
                          <p className="text-[10px] text-muted-foreground">Your Net Earnings</p>
                        </div>

                        <Button
                          size="sm"
                          variant={access.canJoin ? "default" : "outline"}
                          onClick={() => {
                            if (!access.canJoin) {
                              if (access.reason === "too_early") {
                                toast.info(
                                  `Both tutor and student can enter 8 minutes before start (opens in ${formatCountdownDuration(
                                    Math.ceil(access.msUntilWindowOpens / 1000)
                                  )}).`
                                );
                                if (user) {
                                  void sendSessionReminderNotification({
                                    userId: user.id,
                                    sessionKey: `tutor_bk_${b.id}`,
                                    title: `Reminder: ${b.subject} Lesson`,
                                    message: `Your tutoring room opens at ${new Date(
                                      access.unlocksAtMs
                                    ).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })} (8 mins before start).`,
                                    actionUrl: `/tutor-dashboard`,
                                  });
                                }
                              } else {
                                toast.error("This tutoring session has already ended or been cancelled.");
                              }
                              return;
                            }
                            navigate(`/tutoring/room/${b.room_id}`);
                          }}
                          className={
                            access.canJoin
                              ? "bg-primary hover:bg-primary/90 text-primary-foreground font-semibold text-xs h-9 gap-1.5"
                              : "border-amber-500/40 text-amber-400 text-xs h-9 gap-1.5"
                          }
                        >
                          {access.canJoin ? <Video className="w-4 h-4" /> : <Bell className="w-4 h-4" />}
                          {access.canJoin
                            ? "Enter Tutoring Room"
                            : access.reason === "too_early"
                            ? `Opens in ${formatCountdownDuration(Math.ceil(access.msUntilWindowOpens / 1000))}`
                            : "Session Closed"}
                        </Button>
                      </div>
                    </Card>
                  );
                  })}
                </div>
              )}
            </TabsContent>

            {/* TAB 2: WALLET & PAYOUTS */}
            <TabsContent value="payouts" className="space-y-6">
              <Card className="p-6 glass-card border-border/60 space-y-4">
                <div className="flex items-center justify-between border-b border-border/40 pb-3">
                  <h3 className="font-bold text-sm text-foreground flex items-center gap-2">
                    <Building2 className="w-4 h-4 text-primary" />
                    Bank Account Details for Automated Payouts
                  </h3>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => setBankModalOpen(true)}
                    className="text-xs border-border/60"
                  >
                    Edit Bank Info
                  </Button>
                </div>

                {wallet?.account_number ? (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-1">
                    <div className="p-3 rounded-lg bg-secondary/40 border border-border/40">
                      <span className="text-[10px] text-muted-foreground uppercase block">Bank Name</span>
                      <p className="text-xs font-bold text-foreground mt-0.5">{wallet.bank_name}</p>
                    </div>
                    <div className="p-3 rounded-lg bg-secondary/40 border border-border/40">
                      <span className="text-[10px] text-muted-foreground uppercase block">Account Number</span>
                      <p className="text-xs font-bold font-mono text-foreground mt-0.5">{wallet.account_number}</p>
                    </div>
                    <div className="p-3 rounded-lg bg-secondary/40 border border-border/40">
                      <span className="text-[10px] text-muted-foreground uppercase block">Account Name</span>
                      <p className="text-xs font-bold text-foreground mt-0.5">{wallet.account_name}</p>
                    </div>
                  </div>
                ) : (
                  <div className="p-6 text-center rounded-xl bg-secondary/20 border border-border/40 space-y-2">
                    <p className="text-xs text-muted-foreground">
                      No bank details configured. Add your Nigerian bank account to receive automated lesson payouts.
                    </p>
                    <Button
                      size="sm"
                      onClick={() => setBankModalOpen(true)}
                      className="bg-primary hover:bg-primary/90 text-primary-foreground text-xs"
                    >
                      Add Bank Account
                    </Button>
                  </div>
                )}
              </Card>
            </TabsContent>

            {/* TAB 3: REVIEWS */}
            <TabsContent value="reviews" className="space-y-4">
              {reviews.length === 0 ? (
                <Card className="p-12 text-center glass-card border-border/60">
                  <Star className="w-12 h-12 text-muted-foreground/30 mx-auto mb-3" />
                  <h3 className="text-base font-bold text-foreground">No Student Reviews Yet</h3>
                  <p className="text-xs text-muted-foreground max-w-sm mx-auto mt-1">
                    Student feedback from completed tutoring sessions will appear here.
                  </p>
                </Card>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {reviews.map((rev) => (
                    <Card key={rev.id} className="p-4 glass-card border-border/60 space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-foreground">
                          {rev.student?.name || "Student"}
                        </span>
                        <div className="flex items-center gap-1">
                          {Array.from({ length: rev.rating }).map((_, i) => (
                            <Star key={i} className="w-3 h-3 text-accent fill-accent" />
                          ))}
                        </div>
                      </div>
                      <p className="text-xs text-muted-foreground">{rev.review_text}</p>
                      <span className="text-[10px] text-muted-foreground/60 block pt-1">
                        {new Date(rev.created_at).toLocaleDateString()}
                      </span>
                    </Card>
                  ))}
                </div>
              )}
            </TabsContent>
          </Tabs>
        </div>
      </main>

      {/* BANK DETAILS MODAL */}
      <Dialog open={bankModalOpen} onOpenChange={setBankModalOpen}>
        <DialogContent className="glass-card border-border/80 max-w-md">
          <DialogHeader>
            <DialogTitle className="text-lg font-bold text-foreground flex items-center gap-2">
              <Building2 className="w-5 h-5 text-primary" />
              Configure Payout Bank Account
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              Funds are automatically settled to this Nigerian bank account via Paystack Transfer API.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-2">
            <div>
              <label className="text-xs text-muted-foreground font-semibold block mb-1">
                Bank Name *
              </label>
              <Input
                placeholder="e.g. GTBank, Access Bank, Zenith Bank, Kuda"
                value={bankName}
                onChange={(e) => setBankName(e.target.value)}
                className="bg-secondary/40 text-xs"
              />
            </div>

            <div>
              <label className="text-xs text-muted-foreground font-semibold block mb-1">
                Account Number (10 Digits) *
              </label>
              <Input
                placeholder="0123456789"
                maxLength={10}
                value={accountNumber}
                onChange={(e) => setAccountNumber(e.target.value)}
                className="bg-secondary/40 text-xs font-mono"
              />
            </div>

            <div>
              <label className="text-xs text-muted-foreground font-semibold block mb-1">
                Account Name *
              </label>
              <Input
                placeholder="Exact name matching your bank account"
                value={accountName}
                onChange={(e) => setAccountName(e.target.value)}
                className="bg-secondary/40 text-xs"
              />
            </div>
          </div>

          <DialogFooter className="gap-2 sm:gap-0">
            <Button
              variant="outline"
              onClick={() => setBankModalOpen(false)}
              className="border-border/60 text-xs"
            >
              Cancel
            </Button>
            <Button
              onClick={handleSaveBank}
              disabled={isUpdatingBank}
              className="bg-primary hover:bg-primary/90 text-primary-foreground font-semibold text-xs gap-1.5"
            >
              {isUpdatingBank && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              Save Bank Account
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

