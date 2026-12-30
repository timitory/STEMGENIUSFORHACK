import { useState, useEffect } from "react";
import { useNavigate, useSearchParams, Link } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { AuthLayout } from "@/components/auth/AuthLayout";
import { toast } from "sonner";
import { z } from "zod";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";

const getAppOrigin = () => {
  if (typeof window !== "undefined") {
    const { hostname, origin } = window.location;
    if (hostname === "localhost" || hostname === "127.0.0.1") {
      return origin;
    }
  }
  return "https://stemgenius.tech";
};

const authSchema = z.object({
  email: z.string().email({ message: "Invalid email address" }),
  password: z.string().min(6, { message: "Password must be at least 6 characters" }),
  name: z.string().min(2, { message: "Name must be at least 2 characters" }).optional(),
});

const signupSchema = z.object({
  email: z.string().email({ message: "Invalid email address" }),
  password: z.string().min(6, { message: "Password must be at least 6 characters" }),
  name: z.string().min(2, { message: "Name must be at least 2 characters" }),
  phone: z.string().min(10, { message: "Phone number must be at least 10 characters" }),
  gender: z.enum(["male", "female", "other", "prefer_not_to_say"], { message: "Please select a gender" }),
  address: z.string().min(5, { message: "Address must be at least 5 characters" }),
});

export default function Auth() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [isLoading, setIsLoading] = useState(false);
  const rawReturnUrl = searchParams.get('returnUrl');
  const safeReturnUrl =
    rawReturnUrl && rawReturnUrl.startsWith('/') && !rawReturnUrl.startsWith('//')
      ? rawReturnUrl
      : '/dashboard';
  const [showEmailConfirmation, setShowEmailConfirmation] = useState(false);
  const [pendingConfirmationEmail, setPendingConfirmationEmail] = useState("");
  const [unconfirmedLoginEmail, setUnconfirmedLoginEmail] = useState("");
  const [existingAccountEmail, setExistingAccountEmail] = useState("");
  const [activeTab, setActiveTab] = useState<"signin" | "signup">("signin");
  const [isResendingConfirmation, setIsResendingConfirmation] = useState(false);
  const [showForgotPassword, setShowForgotPassword] = useState(false);
  const [resetEmail, setResetEmail] = useState("");
  const [formData, setFormData] = useState({
    email: "",
    password: "",
    name: "",
    phone: "",
    gender: "",
    address: "",
  });

  useEffect(() => {
    const handleAuthCallback = async () => {
      try {
        const urlErrorDesc = searchParams.get("error_description");
        if (urlErrorDesc) {
          toast.error(urlErrorDesc);
        }

        // Handle PKCE code (?code=...) from OAuth, email confirmation, or recovery
        const code = searchParams.get("code");
        if (code) {
          const { error: exchangeError } = await supabase.auth.exchangeCodeForSession(code);
          if (exchangeError) {
            console.debug("Auth code exchange notice:", exchangeError.message);
          }
        }

        // Handle token_hash links (?token_hash=...&type=...)
        const tokenHash = searchParams.get("token_hash");
        const otpType = searchParams.get("type") as
          | "signup"
          | "recovery"
          | "invite"
          | "magiclink"
          | "email_change"
          | "email"
          | null;
        if (tokenHash && otpType) {
          const { error: otpError } = await supabase.auth.verifyOtp({
            token_hash: tokenHash,
            type: otpType,
          });
          if (otpError) {
            toast.error(otpError.message || "Verification link is invalid or expired.");
          } else if (otpType === "recovery") {
            navigate("/reset-password", { replace: true });
            return;
          }
        }

        // Handle password reset redirect
        if (searchParams.get("reset") === "true" || otpType === "recovery") {
          navigate("/reset-password", { replace: true });
          return;
        }

        const { data: { session } } = await supabase.auth.getSession();

        if (session?.user) {
          const { data: existingProfile } = await supabase
            .from("profiles")
            .select("id")
            .eq("id", session.user.id)
            .maybeSingle();

          if (!existingProfile) {
            const { error: profileError } = await supabase.from("profiles").upsert(
              {
                id: session.user.id,
                name:
                  session.user.user_metadata?.full_name ||
                  session.user.user_metadata?.name ||
                  "User",
                email_confirmed: true,
              },
              { onConflict: "id" }
            );
            if (profileError) {
              console.error("Profile creation error:", profileError);
            }
          } else if (searchParams.get("confirmed") === "true") {
            await supabase
              .from("profiles")
              .update({ email_confirmed: true })
              .eq("id", session.user.id);
          }

          toast.success(
            searchParams.get("confirmed") === "true"
              ? "Email confirmed! Welcome to STEM Genius."
              : "Successfully signed in!"
          );
          navigate(safeReturnUrl, { replace: true });
          return;
        }

        if (searchParams.get("confirmed") === "true") {
          toast.success("Email confirmed successfully! You can now sign in.");
          navigate("/auth", { replace: true });
        }
      } catch (err) {
        console.error("Auth callback error:", err);
      }
    };

    handleAuthCallback();

    // Listen for auth state changes
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === "PASSWORD_RECOVERY") {
        navigate("/reset-password", { replace: true });
        return;
      }
      if (event === "SIGNED_IN" && session) {
        navigate(safeReturnUrl, { replace: true });
      }
    });

    return () => subscription.unsubscribe();
  }, [searchParams, navigate, safeReturnUrl]);

  const handleResendConfirmation = async (targetEmail: string) => {
    const cleanEmail = targetEmail.trim().toLowerCase();
    if (!cleanEmail) return;
    setIsResendingConfirmation(true);
    try {
      const { error } = await supabase.auth.resend({
        type: "signup",
        email: cleanEmail,
        options: {
          emailRedirectTo: `${getAppOrigin()}/auth?confirmed=true`,
        },
      });
      if (error) throw error;
      toast.success(`Confirmation email re-sent to ${cleanEmail}. Check your inbox and spam folder.`);
    } catch (error: unknown) {
      toast.error(error instanceof Error ? error.message : "Failed to resend confirmation email");
    } finally {
      setIsResendingConfirmation(false);
    }
  };

  const handleSignUp = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoading(true);

    try {
      const cleanEmail = formData.email.trim().toLowerCase();
      const validatedData = signupSchema.parse({
        ...formData,
        email: cleanEmail,
        name: formData.name.trim(),
        phone: formData.phone.trim(),
        address: formData.address.trim(),
      });

      const { data, error } = await supabase.auth.signUp({
        email: validatedData.email,
        password: validatedData.password,
        options: {
          emailRedirectTo: `${getAppOrigin()}/auth?confirmed=true`,
          data: {
            name: validatedData.name,
            full_name: validatedData.name,
            phone: validatedData.phone,
            gender: validatedData.gender,
            address: validatedData.address,
          },
        },
      });

      if (error) throw error;

      // Supabase returns identities: [] when an account already exists (e.g. Google OAuth or prior email signup)
      if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
        setExistingAccountEmail(validatedData.email);
        setResetEmail(validatedData.email);
        setActiveTab("signin");
        toast.error(
          "An account with this email already exists (such as a Google Sign-In account). Sign in with Google or set a password via Forgot Password."
        );
        return;
      }

      if (data.session && data.user) {
        const { error: profileError } = await supabase
          .from("profiles")
          .upsert(
            {
              id: data.user.id,
              name: validatedData.name,
              phone: validatedData.phone,
              gender: validatedData.gender,
              address: validatedData.address,
              email_confirmed: true,
            },
            { onConflict: "id" }
          );

        if (profileError) {
          console.error("Profile upsert error:", profileError);
        }

        toast.success("Account created! Welcome to STEM Genius.");
        navigate(safeReturnUrl, { replace: true });
        return;
      }

      setPendingConfirmationEmail(validatedData.email);
      setShowEmailConfirmation(true);
      setActiveTab("signin");
      setFormData({
        email: validatedData.email,
        password: "",
        name: "",
        phone: "",
        gender: "",
        address: "",
      });
    } catch (error: unknown) {
      if (error instanceof z.ZodError) {
        toast.error(error.errors[0].message);
      } else if (error instanceof Error) {
        toast.error(error.message || "Failed to create account");
      } else {
        toast.error("Failed to create account");
      }
    } finally {
      setIsLoading(false);
    }
  };

  const handleSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoading(true);
    setUnconfirmedLoginEmail("");

    try {
      const cleanEmail = formData.email.trim().toLowerCase();
      const validatedData = authSchema.parse({
        email: cleanEmail,
        password: formData.password,
      });

      const { error } = await supabase.auth.signInWithPassword({
        email: validatedData.email,
        password: validatedData.password,
      });

      if (error) {
        const msg = error.message.toLowerCase();
        if (msg.includes("email not confirmed")) {
          setUnconfirmedLoginEmail(validatedData.email);
          toast.error("Your email is not confirmed yet. Click 'Resend Confirmation Email' below.");
          return;
        }
        if (msg.includes("invalid login credentials")) {
          toast.error(
            "Invalid email or password. If you signed up with Google before, use 'Continue with Google' or click 'Forgot password?' to set a password."
          );
          return;
        }
        throw error;
      }

      navigate(safeReturnUrl, { replace: true });
    } catch (error: unknown) {
      if (error instanceof z.ZodError) {
        toast.error(error.errors[0].message);
      } else if (error instanceof Error) {
        toast.error(error.message || "Failed to sign in");
      } else {
        toast.error("Failed to sign in");
      }
    } finally {
      setIsLoading(false);
    }
  };

  const handleGoogleSignIn = async () => {
    try {
      setIsLoading(true);
      const { error } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: {
          redirectTo: `${getAppOrigin()}/auth`,
        },
      });

      if (error) throw error;
    } catch (error: unknown) {
      if (error instanceof Error) {
        toast.error(error.message || "Failed to sign in with Google");
      } else {
        toast.error("Failed to sign in with Google");
      }
      setIsLoading(false);
    }
  };

  const handleForgotPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoading(true);

    try {
      const cleanEmail = resetEmail.trim().toLowerCase();
      const { error } = await supabase.auth.resetPasswordForEmail(cleanEmail, {
        redirectTo: `${getAppOrigin()}/reset-password`,
      });

      if (error) throw error;

      toast.success("Password reset / setup link sent! Check your inbox.");
      setShowForgotPassword(false);
      setExistingAccountEmail("");
      setResetEmail("");
    } catch (error: unknown) {
      if (error instanceof Error) {
        toast.error(error.message || "Failed to send reset link");
      } else {
        toast.error("Failed to send reset link");
      }
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <AuthLayout>
      <Card className="p-6">
        <Tabs value={activeTab} onValueChange={(v) => setActiveTab(v as "signin" | "signup")} className="w-full">
          <TabsList className="grid w-full grid-cols-2 mb-6">
            <TabsTrigger value="signin">Sign In</TabsTrigger>
            <TabsTrigger value="signup">Sign Up</TabsTrigger>
          </TabsList>

          <TabsContent value="signin">
            <div className="space-y-4">
              <Button
                type="button"
                variant="outline"
                className="w-full"
                onClick={handleGoogleSignIn}
                disabled={isLoading}
              >
                <svg className="w-4 h-4 mr-2" viewBox="0 0 24 24">
                  <path
                    fill="currentColor"
                    d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                  />
                  <path
                    fill="currentColor"
                    d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                  />
                  <path
                    fill="currentColor"
                    d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
                  />
                  <path
                    fill="currentColor"
                    d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
                  />
                </svg>
                Continue with Google
              </Button>

              <div className="relative">
                <div className="absolute inset-0 flex items-center">
                  <span className="w-full border-t" />
                </div>
                <div className="relative flex justify-center text-xs uppercase">
                  <span className="bg-background px-2 text-muted-foreground">Or continue with</span>
                </div>
              </div>
            </div>

            <form onSubmit={handleSignIn} className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="signin-email">Email</Label>
                <Input
                  id="signin-email"
                  type="email"
                  placeholder="your@email.com"
                  value={formData.email}
                  onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                  required
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="signin-password">Password</Label>
                <Input
                  id="signin-password"
                  type="password"
                  placeholder="••••••••"
                  value={formData.password}
                  onChange={(e) => setFormData({ ...formData, password: e.target.value })}
                  required
                />
              </div>
              <div className="flex justify-end">
                <Button
                  type="button"
                  variant="link"
                  className="px-0 text-sm"
                  onClick={() => {
                    if (formData.email.trim()) setResetEmail(formData.email.trim().toLowerCase());
                    setShowForgotPassword(true);
                  }}
                >
                  Forgot password?
                </Button>
              </div>
              {unconfirmedLoginEmail && (
                <div className="rounded-md border border-amber-500/40 bg-amber-500/10 p-3 text-xs space-y-2">
                  <p className="font-medium text-foreground">
                    Email not confirmed for <span className="font-semibold">{unconfirmedLoginEmail}</span>.
                  </p>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="w-full"
                    disabled={isResendingConfirmation}
                    onClick={() => handleResendConfirmation(unconfirmedLoginEmail)}
                  >
                    {isResendingConfirmation ? "Resending..." : "Resend Confirmation Email"}
                  </Button>
                </div>
              )}
              {existingAccountEmail && (
                <div className="rounded-md border border-primary/40 bg-primary/5 p-3 text-xs space-y-2">
                  <p className="text-foreground">
                    An account already exists for <strong>{existingAccountEmail}</strong> (for example via Google Sign-In).
                    Continue with Google above, or click below to send a password setup link.
                  </p>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="w-full"
                    onClick={() => {
                      setResetEmail(existingAccountEmail);
                      setShowForgotPassword(true);
                    }}
                  >
                    Set / Reset Password via Email
                  </Button>
                </div>
              )}
              <Button type="submit" className="w-full" disabled={isLoading}>
                {isLoading ? "Signing in..." : "Sign In"}
              </Button>
            </form>
          </TabsContent>

          <TabsContent value="signup">
            <div className="space-y-4">
              <Button
                type="button"
                variant="outline"
                className="w-full"
                onClick={handleGoogleSignIn}
                disabled={isLoading}
              >
                <svg className="w-4 h-4 mr-2" viewBox="0 0 24 24">
                  <path
                    fill="currentColor"
                    d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                  />
                  <path
                    fill="currentColor"
                    d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                  />
                  <path
                    fill="currentColor"
                    d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
                  />
                  <path
                    fill="currentColor"
                    d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
                  />
                </svg>
                Continue with Google
              </Button>

              <div className="relative">
                <div className="absolute inset-0 flex items-center">
                  <span className="w-full border-t" />
                </div>
                <div className="relative flex justify-center text-xs uppercase">
                  <span className="bg-background px-2 text-muted-foreground">Or continue with</span>
                </div>
              </div>
            </div>

            <form onSubmit={handleSignUp} className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="signup-name">Full Name</Label>
                <Input
                  id="signup-name"
                  type="text"
                  placeholder="Your full name"
                  value={formData.name}
                  onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                  required
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="signup-email">Email</Label>
                <Input
                  id="signup-email"
                  type="email"
                  placeholder="your@email.com"
                  value={formData.email}
                  onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                  required
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="signup-phone">Phone Number</Label>
                <Input
                  id="signup-phone"
                  type="tel"
                  placeholder="+234 xxx xxx xxxx"
                  value={formData.phone}
                  onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                  required
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="signup-gender">Gender</Label>
                <Select value={formData.gender} onValueChange={(value) => setFormData({ ...formData, gender: value })}>
                  <SelectTrigger>
                    <SelectValue placeholder="Select gender" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="male">Male</SelectItem>
                    <SelectItem value="female">Female</SelectItem>
                    <SelectItem value="other">Other</SelectItem>
                    <SelectItem value="prefer_not_to_say">Prefer not to say</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label htmlFor="signup-address">Address</Label>
                <Input
                  id="signup-address"
                  type="text"
                  placeholder="Your address"
                  value={formData.address}
                  onChange={(e) => setFormData({ ...formData, address: e.target.value })}
                  required
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="signup-password">Password</Label>
                <Input
                  id="signup-password"
                  type="password"
                  placeholder="••••••••"
                  value={formData.password}
                  onChange={(e) => setFormData({ ...formData, password: e.target.value })}
                  required
                />
              </div>
              <Button type="submit" className="w-full" disabled={isLoading}>
                {isLoading ? "Creating account..." : "Create Account"}
              </Button>
              <p className="text-[11px] text-center text-muted-foreground pt-1 leading-relaxed">
                By creating an account, you agree to our{" "}
                <Link to="/terms" className="text-primary hover:underline font-medium">
                  Terms of Service
                </Link>{" "}
                and acknowledge our{" "}
                <Link to="/privacy" className="text-primary hover:underline font-medium">
                  Privacy Policy
                </Link>.
              </p>
            </form>
          </TabsContent>
        </Tabs>
      </Card>

      {/* Email Confirmation Dialog */}
      <Dialog open={showEmailConfirmation} onOpenChange={setShowEmailConfirmation}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Check Your Email</DialogTitle>
            <DialogDescription>
              We've sent a confirmation email to{" "}
              <span className="font-semibold text-foreground">{pendingConfirmationEmail || "your inbox"}</span>.
              Click the confirmation link to activate your account before signing in.
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-4">
            <p className="text-sm text-muted-foreground">
              Didn't receive the email? Check your spam folder or resend the confirmation email below.
            </p>
            <div className="flex flex-col sm:flex-row gap-2">
              {pendingConfirmationEmail && (
                <Button
                  type="button"
                  variant="outline"
                  disabled={isResendingConfirmation}
                  onClick={() => handleResendConfirmation(pendingConfirmationEmail)}
                  className="flex-1"
                >
                  {isResendingConfirmation ? "Resending..." : "Resend Email"}
                </Button>
              )}
              <Button
                onClick={() => {
                  setShowEmailConfirmation(false);
                  setActiveTab("signin");
                }}
                className="flex-1"
              >
                Go to Sign In
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Forgot Password Dialog */}
      <Dialog open={showForgotPassword} onOpenChange={setShowForgotPassword}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Reset Password</DialogTitle>
            <DialogDescription>
              Enter your email address and we'll send you a link to reset your password.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleForgotPassword} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="reset-email">Email</Label>
              <Input
                id="reset-email"
                type="email"
                placeholder="your@email.com"
                value={resetEmail}
                onChange={(e) => setResetEmail(e.target.value)}
                required
              />
            </div>
            <div className="flex gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setShowForgotPassword(false)}
                className="flex-1"
              >
                Cancel
              </Button>
              <Button type="submit" disabled={isLoading} className="flex-1">
                {isLoading ? "Sending..." : "Send Reset Link"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </AuthLayout>
  );
}
