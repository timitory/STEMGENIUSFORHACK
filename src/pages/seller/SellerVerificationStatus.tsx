import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  ArrowLeft, CheckCircle2, Clock, ShieldCheck, AlertTriangle,
  XCircle, Store, FileText, Eye, RefreshCw, Loader2, ArrowRight
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { toast } from "sonner";
import {
  APPLICATION_STATUS_META,
  SellerDocument,
  SellerKycRecord,
  SellerProfile,
  SellerStore,
  fetchMySellerWorkspace,
  invokeKycVerify,
} from "@/lib/marketplaceService";

export default function SellerVerificationStatus() {
  const navigate = useNavigate();
  const [loading, setLoading] = useState(true);
  const [seller, setSeller] = useState<SellerProfile | null>(null);
  const [store, setStore] = useState<SellerStore | null>(null);
  const [kyc, setKyc] = useState<SellerKycRecord | null>(null);
  const [docs, setDocs] = useState<SellerDocument[]>([]);

  const loadWorkspace = async () => {
    setLoading(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.user) {
        navigate("/seller/login");
        return;
      }
      const ws = await fetchMySellerWorkspace();
      if (!ws.sellerProfile) {
        navigate("/seller/onboarding");
        return;
      }
      setSeller(ws.sellerProfile);
      setStore(ws.store);
      setKyc(ws.kycRecord);
      setDocs(ws.documents);
    } catch (err: any) {
      toast.error(err.message || "Could not load verification status");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadWorkspace();
  }, []);

  const handleOpenDocument = async (docId: string) => {
    try {
      const res = await invokeKycVerify({ action: "get_kyc_document_url", documentId: docId });
      if (res?.signedUrl) window.open(res.signedUrl, "_blank", "noopener,noreferrer");
    } catch (err: any) {
      toast.error(err.message || "Failed to generate secure document link");
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <Loader2 className="w-8 h-8 animate-spin text-primary" />
      </div>
    );
  }

  if (!seller) return null;

  const meta = APPLICATION_STATUS_META[seller.application_status] || APPLICATION_STATUS_META.draft;
  const isApproved = seller.application_status === "approved";
  const isRestricted = ["rejected", "suspended", "deactivated"].includes(seller.application_status);
  const needsAction = ["draft", "action_required"].includes(seller.application_status);

  return (
    <div className="min-h-screen bg-background pb-12">
      <header className="border-b border-border bg-card">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <Button variant="ghost" size="sm" onClick={() => navigate("/marketplace")}>
              <ArrowLeft className="w-4 h-4 mr-1" /> Marketplace
            </Button>
            <h1 className="text-base font-bold">Seller Verification & Approval Status</h1>
          </div>
          <Button variant="outline" size="sm" onClick={loadWorkspace}>
            <RefreshCw className="w-3.5 h-3.5 mr-1.5" /> Refresh
          </Button>
        </div>
      </header>

      <main className="max-w-4xl mx-auto px-4 sm:px-6 py-8 space-y-6">
        <Card className="p-6 border-border">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="flex items-start gap-4">
              <div className={`w-12 h-12 rounded-xl flex items-center justify-center ${isApproved ? "bg-emerald-500/10 text-emerald-500" : isRestricted ? "bg-destructive/10 text-destructive" : "bg-amber-500/10 text-amber-500"}`}>
                {isApproved ? <CheckCircle2 className="w-6 h-6" /> : isRestricted ? <XCircle className="w-6 h-6" /> : <Clock className="w-6 h-6" />}
              </div>
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <h2 className="text-xl font-bold">{store?.store_name || seller.business_name || "Seller Application"}</h2>
                  <Badge className={meta.tone}>{meta.label}</Badge>
                </div>
                <p className="text-xs text-muted-foreground mt-1">
                  Submitted: {seller.submitted_at ? new Date(seller.submitted_at).toLocaleString() : "Draft not yet submitted"}
                </p>
              </div>
            </div>

            <div className="flex gap-2">
              {isApproved ? (
                <Button onClick={() => navigate("/seller/dashboard")}>
                  <Store className="w-4 h-4 mr-2" /> Enter Seller Centre
                  <ArrowRight className="w-4 h-4 ml-2" />
                </Button>
              ) : !isRestricted ? (
                <Button variant={needsAction ? "default" : "outline"} onClick={() => navigate("/seller/onboarding")}>
                  {needsAction ? "Update & Resubmit Application" : "View / Edit Onboarding"}
                </Button>
              ) : null}
            </div>
          </div>

          {seller.action_required_notes && (
            <Alert className="mt-4 border-orange-500/40 bg-orange-500/10">
              <AlertTriangle className="h-4 w-4 text-orange-500" />
              <AlertDescription className="text-sm">
                <strong>Admin Request:</strong> {seller.action_required_notes}
              </AlertDescription>
            </Alert>
          )}

          {seller.rejection_reason && (
            <Alert className="mt-4 border-destructive/40 bg-destructive/10">
              <XCircle className="h-4 w-4 text-destructive" />
              <AlertDescription className="text-sm">
                <strong>Reason:</strong> {seller.rejection_reason}
              </AlertDescription>
            </Alert>
          )}
        </Card>

        <div className="grid md:grid-cols-2 gap-6">
          <Card className="p-5 space-y-3">
            <h3 className="font-bold flex items-center gap-2 text-sm">
              <ShieldCheck className="w-4 h-4 text-primary" /> Identity & Banking KYC
            </h3>
            <div className="space-y-2 text-xs">
              <div className="flex justify-between py-1.5 border-b border-border/50">
                <span className="text-muted-foreground">ID Type / Masked Reference</span>
                <span className="font-medium">{kyc ? `${kyc.id_type} ${kyc.nin_masked}` : "Not submitted"}</span>
              </div>
              <div className="flex justify-between py-1.5 border-b border-border/50">
                <span className="text-muted-foreground">KYC Status</span>
                <Badge variant="outline">{kyc?.verification_status || "not_started"}</Badge>
              </div>
              <div className="flex justify-between py-1.5 border-b border-border/50">
                <span className="text-muted-foreground">Verification Provider</span>
                <span className="font-medium">{kyc?.provider_name || "manual_review"} ({kyc?.provider_environment || "unconfigured"})</span>
              </div>
              <div className="flex justify-between py-1.5">
                <span className="text-muted-foreground">Payout Bank</span>
                <span className="font-medium">
                  {seller.bank_name ? `${seller.bank_name} (****${(seller.account_number || "").slice(-4)})` : "Not added"}
                </span>
              </div>
            </div>
          </Card>

          <Card className="p-5 space-y-3">
            <h3 className="font-bold flex items-center gap-2 text-sm">
              <FileText className="w-4 h-4 text-primary" /> Submitted KYC Documents ({docs.length})
            </h3>
            {docs.length === 0 ? (
              <p className="text-xs text-muted-foreground py-4">No supporting documents uploaded yet.</p>
            ) : (
              <div className="space-y-2">
                {docs.map((d) => (
                  <div key={d.id} className="flex items-center justify-between p-2.5 rounded-lg bg-muted/40 border border-border text-xs">
                    <div className="min-w-0">
                      <p className="font-medium truncate">{d.file_name}</p>
                      <p className="text-[11px] text-muted-foreground capitalize">{d.document_type.replace(/_/g, " ")} · {d.review_status}</p>
                    </div>
                    <Button variant="ghost" size="sm" onClick={() => handleOpenDocument(d.id)}>
                      <Eye className="w-3.5 h-3.5 mr-1" /> View
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>

        {/* Audit History */}
        <Card className="p-5 space-y-3">
          <h3 className="font-bold text-sm">Application Status History</h3>
          {(seller.status_history || []).length === 0 ? (
            <p className="text-xs text-muted-foreground">Application created on {new Date(seller.created_at).toLocaleString()}.</p>
          ) : (
            <div className="space-y-2">
              {[...seller.status_history].reverse().map((h, i) => (
                <div key={i} className="flex items-start justify-between text-xs p-2.5 rounded-lg bg-muted/30">
                  <div>
                    <span className="font-semibold capitalize">{String(h.status).replace(/_/g, " ")}</span>
                    {h.note && <p className="text-muted-foreground mt-0.5">{h.note}</p>}
                  </div>
                  <span className="text-muted-foreground shrink-0">{new Date(h.at).toLocaleString()}</span>
                </div>
              ))}
            </div>
          )}
        </Card>
      </main>
    </div>
  );
}
