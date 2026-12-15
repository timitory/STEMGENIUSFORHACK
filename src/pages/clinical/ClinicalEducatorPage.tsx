import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { Header } from "@/components/dashboard/Header";
import { Button } from "@/components/ui/button";
import { checkIsClinicalEducator } from "@/lib/clinicalLabService";
import { ClinicalEducatorStudio } from "@/components/clinical/ClinicalEducatorStudio";
import { UserProfileHeader } from "@/types/clinicalLab";
import { ArrowLeft, Loader2 } from "lucide-react";
import { toast } from "sonner";

export default function ClinicalEducatorPage() {
  const navigate = useNavigate();
  const [profile, setProfile] = useState<UserProfileHeader | null>(null);
  const [allowed, setAllowed] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    supabase.auth.getSession().then(async ({ data: { session } }) => {
      if (!session?.user) {
        navigate("/auth");
        return;
      }
      const [profRes, ok] = await Promise.all([
        supabase.from("profiles").select("*").eq("id", session.user.id).maybeSingle(),
        checkIsClinicalEducator(),
      ]);
      setProfile(profRes.data);
      if (!ok) {
        toast.error("Admin, Tutor, Pro, or approved contributor access is required for the Examination Studio.");
        navigate("/clinical-lab");
        return;
      }
      setAllowed(true);
      setLoading(false);
    });
  }, [navigate]);

  if (loading || !allowed) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background flex flex-col">
      <Header profile={profile} />
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-4">
        <Button
          variant="ghost"
          size="sm"
          onClick={() => navigate("/clinical-lab")}
          className="h-7 px-2 text-xs text-muted-foreground"
        >
          <ArrowLeft className="h-3.5 w-3.5 mr-1" /> Back to Clinical Lab
        </Button>
        <ClinicalEducatorStudio />
      </main>
    </div>
  );
}
