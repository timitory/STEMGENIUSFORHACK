import { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import {
  GraduationCap,
  Bell,
  Sparkles,
  ShoppingCart,
  Crown,
  User,
  ShieldCheck,
  Menu,
  Gamepad2,
  BookOpen,
  Users,
  Video,
  Calendar,
  Brain,
  LogOut,
  Stethoscope,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { supabase } from "@/integrations/supabase/client";

interface HeaderProps {
  userName?: string;
  isPremium?: boolean;
  onSignOut?: () => void;
  profile?: {
    name?: string | null;
    is_premium?: boolean | null;
  } | null;
}

export function Header({ userName, isPremium, onSignOut, profile }: HeaderProps) {
  const navigate = useNavigate();
  const [isAdmin, setIsAdmin] = useState(false);

  const effectiveName = userName || profile?.name || "Student";
  const effectivePremium = Boolean(isPremium ?? profile?.is_premium);
  const handleSignOut = async () => {
    if (onSignOut) {
      onSignOut();
      return;
    }
    await supabase.auth.signOut();
    navigate("/");
  };

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      if (session?.user) {
        supabase
          .from("user_roles")
          .select("role")
          .eq("user_id", session.user.id)
          .eq("role", "admin")
          .maybeSingle()
          .then(({ data }) => setIsAdmin(!!data));
      }
    });
  }, []);

  return (
    <header className="sticky top-0 z-40 w-full border-b border-border/40 bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/60 overflow-x-clip">
      <div className="mx-auto flex h-14 w-full max-w-screen-2xl items-center justify-between gap-2 px-3 sm:px-4">
        {/* Brand */}
        <button
          type="button"
          className="flex items-center gap-2 min-w-0 shrink-0 text-left"
          onClick={() => navigate("/dashboard")}
        >
          <div className="w-8 h-8 rounded-lg bg-primary flex items-center justify-center glow-primary shrink-0">
            <GraduationCap className="w-5 h-5 text-primary-foreground" />
          </div>
          <span className="font-extrabold text-sm sm:text-base tracking-tight text-foreground truncate">
            STEM Genius
          </span>
        </button>

        {/* Right Header Navigation & Responsive Hamburger Dropdown */}
        <div className="flex items-center gap-1 sm:gap-1.5 min-w-0 shrink-0">
          {/* Desktop Inline Links — progressively hidden into the hamburger dropdown on smaller screens */}
          <div className="hidden md:flex items-center gap-1">
            <Button
              variant="ghost"
              size="sm"
              className="gap-1.5 text-foreground hover:text-primary hover:bg-primary/10 h-8 px-2.5 text-xs font-semibold"
              onClick={() => navigate("/past-questions")}
              title="Past Questions & Exam Hub"
            >
              <BookOpen className="w-3.5 h-3.5 text-primary" />
              <span>Past Questions</span>
            </Button>

            <Button
              variant="ghost"
              size="sm"
              className="gap-1.5 text-foreground hover:text-accent hover:bg-accent/10 h-8 px-2.5 text-xs font-semibold"
              onClick={() => navigate("/tutors")}
              title="Tutor Marketplace"
            >
              <Users className="w-3.5 h-3.5 text-accent" />
              <span>Find Tutor</span>
            </Button>

            <Button
              variant="ghost"
              size="sm"
              className="hidden lg:inline-flex gap-1.5 text-foreground hover:text-primary hover:bg-primary/10 h-8 px-2.5 text-xs font-semibold"
              onClick={() => navigate("/my-bookings")}
              title="My Booked Tutoring Sessions"
            >
              <Calendar className="w-3.5 h-3.5 text-primary" />
              <span>My Bookings</span>
            </Button>

            <Button
              variant="ghost"
              size="sm"
              className="hidden xl:inline-flex gap-1.5 text-foreground hover:text-primary hover:bg-primary/10 h-8 px-2.5 text-xs font-semibold"
              onClick={() => navigate("/virtual-classes")}
              title="Live Classes & Webinars"
            >
              <Video className="w-3.5 h-3.5 text-destructive" />
              <span>Live Classes</span>
            </Button>

            <Button
              variant="ghost"
              size="sm"
              className="hidden xl:inline-flex gap-1.5 text-foreground hover:text-primary hover:bg-primary/10 h-8 px-2.5 text-xs font-semibold"
              onClick={() => navigate("/ai-chat")}
              title="STEM Genius AI Conversational Chat"
            >
              <Brain className="w-3.5 h-3.5 text-primary" />
              <span>AI Chat</span>
            </Button>

            <Button
              variant="ghost"
              size="sm"
              className="hidden lg:inline-flex gap-1.5 text-foreground hover:text-emerald-400 hover:bg-emerald-500/10 h-8 px-2.5 text-xs font-semibold"
              onClick={() => navigate("/clinical-lab")}
              title="Clinical & Practical Lab"
            >
              <Stethoscope className="w-3.5 h-3.5 text-emerald-400" />
              <span>Clinical Lab</span>
            </Button>
          </div>

          {effectivePremium && (
            <Badge className="gap-1 bg-accent/15 text-accent border-accent/20 hover:bg-accent/20 h-6 text-[10px] font-semibold px-1.5 sm:px-2 shrink-0">
              <Crown className="w-2.5 h-2.5" />
              <span className="hidden xs:inline sm:inline">PRO</span>
            </Badge>
          )}

          <Button
            disabled
            variant="ghost"
            size="icon"
            className="h-8 w-8 text-muted-foreground hover:text-foreground hidden xl:inline-flex"
            onClick={() => navigate("/live-quiz")}
            title="Live Quiz"
          >
            <Gamepad2 className="w-4 h-4" />
          </Button>

          <Button
            variant="ghost"
            size="icon"
            className="h-8 w-8 text-muted-foreground hover:text-foreground hidden md:inline-flex"
            onClick={() => navigate("/my-profile")}
            title="My Profile"
          >
            <User className="w-4 h-4" />
          </Button>

          <Button
            variant="ghost"
            size="icon"
            className="relative h-8 w-8 text-muted-foreground hover:text-foreground shrink-0"
            onClick={() => navigate("/notifications")}
            title="Notifications"
          >
            <Bell className="w-4 h-4" />
            <span className="absolute top-1.5 right-1.5 w-1.5 h-1.5 bg-primary rounded-full" />
          </Button>

          <Button
            variant="ghost"
            size="icon"
            className="h-8 w-8 text-muted-foreground hover:text-foreground hidden lg:inline-flex"
            onClick={() => navigate("/cart")}
            title="Cart"
          >
            <ShoppingCart className="w-4 h-4" />
          </Button>

          <div className="hidden xl:block w-px h-5 bg-border mx-1" />

          <Button
            variant="ghost"
            size="sm"
            onClick={() => void handleSignOut()}
            className="h-8 px-3 text-xs text-muted-foreground hover:text-foreground hidden xl:inline-flex"
          >
            Sign Out
          </Button>

          {/* Hamburger Dropdown Menu (mobile + overflow navigation on tablet/small laptops) */}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                className="xl:hidden h-9 w-9 text-foreground shrink-0"
                aria-label="Open navigation menu"
              >
                <Menu className="w-5 h-5" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent
              align="end"
              className="w-64 max-h-[82dvh] overflow-y-auto p-1.5 bg-card border-border/80 shadow-xl"
            >
              <DropdownMenuLabel className="px-2 py-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-foreground truncate">{effectiveName}</p>
                    <p className="text-[10px] font-normal text-muted-foreground">STEM Genius Navigation</p>
                  </div>
                  {effectivePremium && (
                    <Badge className="gap-1 bg-accent/15 text-accent border-accent/20 text-[9px] shrink-0">
                      <Crown className="w-2.5 h-2.5" />
                      PRO
                    </Badge>
                  )}
                </div>
              </DropdownMenuLabel>

              <DropdownMenuSeparator />

              <DropdownMenuItem
                onClick={() => navigate("/past-questions")}
                className="gap-2.5 text-xs font-medium cursor-pointer md:hidden"
              >
                <BookOpen className="w-4 h-4 text-primary" />
                Past Questions
              </DropdownMenuItem>
              <DropdownMenuItem
                onClick={() => navigate("/tutors")}
                className="gap-2.5 text-xs font-medium cursor-pointer md:hidden"
              >
                <Users className="w-4 h-4 text-accent" />
                Find Tutor
              </DropdownMenuItem>
              <DropdownMenuItem
                onClick={() => navigate("/my-bookings")}
                className="gap-2.5 text-xs font-medium cursor-pointer lg:hidden"
              >
                <Calendar className="w-4 h-4 text-primary" />
                My Bookings
              </DropdownMenuItem>
              <DropdownMenuItem
                onClick={() => navigate("/virtual-classes")}
                className="gap-2.5 text-xs font-medium cursor-pointer"
              >
                <Video className="w-4 h-4 text-destructive" />
                Live Classes
              </DropdownMenuItem>
              <DropdownMenuItem
                onClick={() => navigate("/ai-chat")}
                className="gap-2.5 text-xs font-medium cursor-pointer"
              >
                <Brain className="w-4 h-4 text-primary" />
                AI Chat
              </DropdownMenuItem>
              <DropdownMenuItem
                onClick={() => navigate("/clinical-lab")}
                className="gap-2.5 text-xs font-medium cursor-pointer"
              >
                <Stethoscope className="w-4 h-4 text-emerald-400" />
                Clinical &amp; Practical Lab
              </DropdownMenuItem>

              <DropdownMenuSeparator />

              <DropdownMenuItem
                onClick={() => navigate("/my-profile")}
                className="gap-2.5 text-xs cursor-pointer md:hidden"
              >
                <User className="w-4 h-4" />
                My Profile
              </DropdownMenuItem>
              <DropdownMenuItem
                onClick={() => navigate("/notifications")}
                className="gap-2.5 text-xs cursor-pointer md:hidden"
              >
                <Bell className="w-4 h-4" />
                Notifications
              </DropdownMenuItem>
              <DropdownMenuItem
                onClick={() => navigate("/cart")}
                className="gap-2.5 text-xs cursor-pointer lg:hidden"
              >
                <ShoppingCart className="w-4 h-4" />
                Cart
              </DropdownMenuItem>
              <DropdownMenuItem
                onClick={() => navigate("/about")}
                className="gap-2.5 text-xs cursor-pointer"
              >
                <Sparkles className="w-4 h-4 text-primary" />
                About Us
              </DropdownMenuItem>
              {isAdmin && (
                <DropdownMenuItem
                  onClick={() => navigate("/admin")}
                  className="gap-2.5 text-xs font-semibold text-primary cursor-pointer"
                >
                  <ShieldCheck className="w-4 h-4 text-primary" />
                  Admin Portal
                </DropdownMenuItem>
              )}

              <DropdownMenuSeparator />

              <DropdownMenuItem
                onClick={() => void handleSignOut()}
                className="gap-2.5 text-xs text-destructive font-semibold cursor-pointer"
              >
                <LogOut className="w-4 h-4" />
                Sign Out
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
    </header>
  );
}
