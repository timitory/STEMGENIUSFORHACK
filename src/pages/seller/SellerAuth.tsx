import { useEffect, useState } from "react";
import { useLocation, useNavigate, Link } from "react-router-dom";
import { Store, ShieldCheck, ArrowRight, CheckCircle2, Mail, Phone, Lock, User, ArrowLeft, Loader2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { toast } from "sonner";
import { fetchMySellerWorkspace, upsertSellerProfileDraft } from "@/lib/marketplaceService";

const getAppOrigin = () => {
  if (typeof window !== "undefined") {
    const { hostname, origin } = window.location;
    if (hostname === "localhost" || hostname === "127.0.0.1") {
      return origin;
    }
  }
  return "https://stemgenius.tech";
};

export default function SellerAuth() {
  const navigate = useNavigate();
  const location = useLocation();
  const defaultTab = location.pathname.includes("register") ? "register" : "login";

  const [activeTab, setActiveTab] = useState<"login" | "register">(defaultTab);
  const [checkingSession, setCheckingSession] = useState(true);
  const [existingUser, setExistingUser] = useState<any>(null);
  const [sellerStatus, setSellerStatus] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const [loginEmail, setLoginEmail] = useState("");
  const [loginPassword, setLoginPassword] = useState("");
  const [unconfirmedEmail, setUnconfirmedEmail] = useState("");
  const [resending, setResending] = useState(false);

  const [firstName, setFirstName] = useState("");
  const [middleName, setMiddleName] = useState("");
  const [lastName, setLastName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");

  useEffect(() => {
    setActiveTab(location.pathname.includes("register") ? "register" : "login");
  }, [location.pathname]);

  useEffect(() => {
    const checkExisting = async () => {
      try {
        const { data: { session } } = await supabase.auth.getSession();
        if (session?.user) {
          setExistingUser(session.user);
          const ws = await fetchMySellerWorkspace().catch(() => null);
          if (ws?.sellerProfile) {
            setSellerStatus(ws.sellerProfile.application_status);
          }
        }
      } finally {
        setCheckingSession(false);
      }
    };
    checkExisting();
  }, []);

  const routeAfterAuth = async () => {
    try {
      const ws = await fetchMySellerWorkspace();
      if (ws.sellerProfile?.application_status === "approved") {
        navigate("/seller/dashboard");
      } else if (ws.sellerProfile && ws.sellerProfile.application_status !== "draft") {
        navigate("/seller/verification");
      } else {
        navigate("/seller/onboarding");
      }
    } catch {
      navigate("/seller/onboarding");
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSubmitting(true);
    setUnconfirmedEmail("");
    try {
      const cleanEmail = loginEmail.trim().toLowerCase();
      const { error } = await supabase.auth.signInWithPassword({
        email: cleanEmail,
        password: loginPassword,
      });
      if (error) {
        if (error.message.toLowerCase().includes("email not confirmed")) {
          setUnconfirmedEmail(cleanEmail);
          toast.error("Please confirm your email first, or click Resend Confirmation below.");
          return;
        }
        if (error.message.toLowerCase().includes("invalid login credentials")) {
          toast.error("Invalid credentials. If you signed up with Google, sign in on /auth with Google or reset your password.");
          return;
        }
        throw error;
      }
      toast.success("Signed in to Seller Centre");
      await routeAfterAuth();
    } catch (err: any) {
      toast.error(err.message || "Sign in failed");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleResendSellerConfirmation = async (targetEmail: string) => {
    const clean = targetEmail.trim().toLowerCase();
    if (!clean) return;
    setResending(true);
    try {
      const { error } = await supabase.auth.resend({
        type: "signup",
        email: clean,
        options: { emailRedirectTo: `${getAppOrigin()}/seller/onboarding` },
      });
      if (error) throw error;
      toast.success(`Confirmation link sent to ${clean}.`);
    } catch (err: any) {
      toast.error(err.message || "Could not resend confirmation email");
    } finally {
      setResending(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanEmail = email.trim().toLowerCase();
    if (!firstName.trim() || !lastName.trim() || !cleanEmail || !phone.trim() || password.length < 6) {
      toast.error("Please fill all required fields (password minimum 6 characters).");
      return;
    }
    setIsSubmitting(true);
    try {
      const fullName = [firstName.trim(), middleName.trim(), lastName.trim()].filter(Boolean).join(" ");
      const { data, error } = await supabase.auth.signUp({
        email: cleanEmail,
        password,
        options: {
          emailRedirectTo: `${getAppOrigin()}/seller/onboarding`,
          data: {
            full_name: fullName,
            name: fullName,
            phone: phone.trim(),
          },
        },
      });
      if (error) throw error;

      if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
        toast.error(
          "An account with this email already exists on STEM Genius. Please sign in (or reset your password / use Google on /auth) to continue to Seller Onboarding."
        );
        setActiveTab("login");
        setLoginEmail(cleanEmail);
        return;
      }

      if (data.session && data.user) {
        await upsertSellerProfileDraft({
          first_name: firstName.trim(),
          middle_name: middleName.trim() || null,
          last_name: lastName.trim(),
          email: cleanEmail,
          phone: phone.trim(),
          onboarding_step: 2,
        });
        toast.success("Seller account created! Continue with KYC onboarding.");
        navigate("/seller/onboarding");
      } else {
        toast.success("Confirmation email sent! Verify your email, then sign in to finish onboarding.");
        setActiveTab("login");
        setLoginEmail(cleanEmail);
        setUnconfirmedEmail(cleanEmail);
      }
    } catch (err: any) {
      toast.error(err.message || "Could not register seller account");
    } finally {
      setIsSubmitting(false);
    }
  };

  if (checkingSession) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <Loader2 className="w-8 h-8 animate-spin text-primary" />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background flex flex-col">
      <header className="border-b border-border bg-card/80 backdrop-blur-sm">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <Button variant="ghost" size="sm" onClick={() => navigate("/marketplace")}>
              <ArrowLeft className="w-4 h-4 mr-1.5" />
              Marketplace
            </Button>
            <div className="hidden sm:flex items-center gap-2 pl-3 border-l border-border">
              <div className="w-8 h-8 rounded-lg bg-primary flex items-center justify-center">
                <Store className="w-4 h-4 text-primary-foreground" />
              </div>
              <div>
                <p className="text-sm font-bold leading-none">STEM Genius Seller Centre</p>
                <p className="text-[11px] text-muted-foreground">Merchant & Creator Workspace</p>
              </div>
            </div>
          </div>
          <Button variant="outline" size="sm" onClick={() => navigate("/dashboard")}>
            Student App
          </Button>
        </div>
      </header>

      <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 py-8 lg:py-12 grid lg:grid-cols-12 gap-8 items-center">
        {/* Value proposition */}
        <div className="lg:col-span-6 space-y-6">
          <Badge variant="outline" className="border-primary/30 text-primary bg-primary/5">
            STEM Genius Multi-Vendor Ecosystem
          </Badge>
          <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-foreground leading-tight">
            Launch Your Verified Storefront & Manage Products Professionally
          </h1>
          <p className="text-muted-foreground text-base leading-relaxed">
            Sell textbooks, video & audio courses, study guides, food & snacks, cosmetics, stationery, fashion, electronics, or professional services from one unified business workspace.
          </p>

          <div className="grid sm:grid-cols-2 gap-3 pt-2">
            {[
              { title: "One Account, Unlimited Catalogue", desc: "Manage physical SKUs, digital files, videos, audio & services with variants and collections." },
              { title: "Verified Merchant Trust", desc: "NIN & bank account KYC verification protects customers and earns a Verified Store badge." },
              { title: "Real-Time Ledger & Payouts", desc: "Track gross revenue, commissions, pending holds, net balances & payout transfers cleanly." },
              { title: "Single STEM Genius Login", desc: "Already have a STEM Genius account? Activate seller onboarding directly—no duplicate account." },
            ].map((item) => (
              <Card key={item.title} className="p-4 border-border/60 bg-card/60">
                <div className="flex items-start gap-2.5">
                  <CheckCircle2 className="w-4 h-4 text-primary shrink-0 mt-0.5" />
                  <div>
                    <p className="text-sm font-semibold text-foreground">{item.title}</p>
                    <p className="text-xs text-muted-foreground mt-1">{item.desc}</p>
                  </div>
                </div>
              </Card>
            ))}
          </div>
        </div>

        {/* Auth / Existing Session Card */}
        <div className="lg:col-span-6">
          {existingUser ? (
            <Card className="p-6 sm:p-8 border-border shadow-lg space-y-5">
              <div className="flex items-center gap-3">
                <div className="w-12 h-12 rounded-xl bg-primary/10 flex items-center justify-center">
                  <ShieldCheck className="w-6 h-6 text-primary" />
                </div>
                <div>
                  <h2 className="text-xl font-bold">Signed in to STEM Genius</h2>
                  <p className="text-xs text-muted-foreground">{existingUser.email}</p>
                </div>
              </div>

              <div className="p-4 rounded-xl bg-muted/50 border border-border text-sm space-y-1">
                <p className="font-medium text-foreground">
                  {sellerStatus
                    ? `Current Seller Status: ${sellerStatus.replace(/_/g, " ").toUpperCase()}`
                    : "No seller store application started yet"}
                </p>
                <p className="text-xs text-muted-foreground">
                  We link your Seller Centre directly to your existing STEM Genius account to avoid duplicate credentials.
                </p>
              </div>

              <div className="flex flex-col sm:flex-row gap-3">
                <Button className="flex-1" onClick={routeAfterAuth}>
                  {sellerStatus === "approved"
                    ? "Open Seller Centre"
                    : sellerStatus && sellerStatus !== "draft"
                      ? "View Verification Status"
                      : "Start / Continue Seller Onboarding"}
                  <ArrowRight className="w-4 h-4 ml-2" />
                </Button>
                <Button
                  variant="outline"
                  onClick={async () => {
                    await supabase.auth.signOut();
                    setExistingUser(null);
                    setSellerStatus(null);
                  }}
                >
                  Use Another Account
                </Button>
              </div>
            </Card>
          ) : (
            <Card className="p-6 sm:p-8 border-border shadow-lg">
              <Tabs value={activeTab} onValueChange={(v) => setActiveTab(v as "login" | "register")}>
                <TabsList className="grid grid-cols-2 w-full mb-6">
                  <TabsTrigger value="login">Seller Sign In</TabsTrigger>
                  <TabsTrigger value="register">Become a Seller</TabsTrigger>
                </TabsList>

                <TabsContent value="login">
                  <form onSubmit={handleLogin} className="space-y-4">
                    <div>
                      <Label htmlFor="seller-login-email">Email Address</Label>
                      <div className="relative mt-1.5">
                        <Mail className="w-4 h-4 text-muted-foreground absolute left-3 top-3" />
                        <Input
                          id="seller-login-email"
                          type="email"
                          required
                          placeholder="merchant@example.com"
                          className="pl-9"
                          value={loginEmail}
                          onChange={(e) => setLoginEmail(e.target.value)}
                        />
                      </div>
                    </div>
                    <div>
                      <Label htmlFor="seller-login-password">Password</Label>
                      <div className="relative mt-1.5">
                        <Lock className="w-4 h-4 text-muted-foreground absolute left-3 top-3" />
                        <Input
                          id="seller-login-password"
                          type="password"
                          required
                          placeholder="••••••••"
                          className="pl-9"
                          value={loginPassword}
                          onChange={(e) => setLoginPassword(e.target.value)}
                        />
                      </div>
                    </div>
                    <Button type="submit" className="w-full" disabled={isSubmitting}>
                      {isSubmitting ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : null}
                      Sign In to Seller Centre
                    </Button>
                    {unconfirmedEmail && (
                      <div className="rounded-md border border-amber-500/40 bg-amber-500/10 p-2.5 text-xs space-y-2">
                        <p>Pending email verification for <strong>{unconfirmedEmail}</strong>.</p>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="w-full"
                          disabled={resending}
                          onClick={() => handleResendSellerConfirmation(unconfirmedEmail)}
                        >
                          {resending ? "Sending..." : "Resend Confirmation Email"}
                        </Button>
                      </div>
                    )}
                    <p className="text-xs text-center text-muted-foreground">
                      <Link to="/reset-password" className="text-primary hover:underline">
                        Forgot password?
                      </Link>
                    </p>
                  </form>
                </TabsContent>

                <TabsContent value="register">
                  <form onSubmit={handleRegister} className="space-y-3.5">
                    <div className="grid sm:grid-cols-3 gap-3">
                      <div>
                        <Label htmlFor="reg-first">Legal First Name *</Label>
                        <div className="relative mt-1">
                          <User className="w-3.5 h-3.5 text-muted-foreground absolute left-2.5 top-3" />
                          <Input id="reg-first" required className="pl-8" value={firstName} onChange={(e) => setFirstName(e.target.value)} />
                        </div>
                      </div>
                      <div>
                        <Label htmlFor="reg-middle">Middle Name</Label>
                        <Input id="reg-middle" className="mt-1" placeholder="Optional" value={middleName} onChange={(e) => setMiddleName(e.target.value)} />
                      </div>
                      <div>
                        <Label htmlFor="reg-last">Legal Surname *</Label>
                        <Input id="reg-last" required className="mt-1" value={lastName} onChange={(e) => setLastName(e.target.value)} />
                      </div>
                    </div>

                    <div className="grid sm:grid-cols-2 gap-3">
                      <div>
                        <Label htmlFor="reg-email">Email Address *</Label>
                        <div className="relative mt-1">
                          <Mail className="w-3.5 h-3.5 text-muted-foreground absolute left-2.5 top-3" />
                          <Input id="reg-email" type="email" required className="pl-8" value={email} onChange={(e) => setEmail(e.target.value)} />
                        </div>
                      </div>
                      <div>
                        <Label htmlFor="reg-phone">Phone Number *</Label>
                        <div className="relative mt-1">
                          <Phone className="w-3.5 h-3.5 text-muted-foreground absolute left-2.5 top-3" />
                          <Input id="reg-phone" type="tel" required placeholder="+23480..." className="pl-8" value={phone} onChange={(e) => setPhone(e.target.value)} />
                        </div>
                      </div>
                    </div>

                    <div>
                      <Label htmlFor="reg-pass">Password * (min. 6 chars)</Label>
                      <div className="relative mt-1">
                        <Lock className="w-3.5 h-3.5 text-muted-foreground absolute left-2.5 top-3" />
                        <Input id="reg-pass" type="password" required minLength={6} className="pl-8" value={password} onChange={(e) => setPassword(e.target.value)} />
                      </div>
                    </div>

                    <Button type="submit" className="w-full" disabled={isSubmitting}>
                      {isSubmitting ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : null}
                      Create Seller Account & Begin Onboarding
                    </Button>
                  </form>
                </TabsContent>
              </Tabs>
            </Card>
          )}
        </div>
      </main>
    </div>
  );
}
