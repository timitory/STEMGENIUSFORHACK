import { useCallback, useEffect, useState } from "react";
import {
  Store, ShieldCheck, Package, Layers, Banknote, Scale, ScrollText,
  CheckCircle2, XCircle, Eye, AlertTriangle, Loader2, Plus, Trash2, Star, RefreshCw, Mail, Lock, Truck
} from "lucide-react";
import { AdminLogisticsTab } from "./AdminLogisticsTab";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Checkbox } from "@/components/ui/checkbox";
import { toast } from "sonner";
import {
  APPLICATION_STATUS_META,
  MarketplaceProduct,
  ProductCategory,
  ProductSubcategory,
  SellerApplicationStatus,
  SellerProfile,
  adminDecisionOnSeller,
  fetchMarketplaceCategories,
  getMarketplaceEmailStatus,
  invokeEscrowOp,
  invokeKycVerify,
  sendMarketplaceNotification,
  slugifyStoreName,
} from "@/lib/marketplaceService";

const db = supabase as any;

interface MarketplaceAdminManagementProps {
  onLogActivity: (action: string, targetType: string, targetId: string, details: string) => void;
  onRefreshParent?: () => void;
}

export function MarketplaceAdminManagement({ onLogActivity, onRefreshParent }: MarketplaceAdminManagementProps) {
  const [loading, setLoading] = useState(true);
  const [sellers, setSellers] = useState<SellerProfile[]>([]);
  const [stores, setStores] = useState<Record<string, any>>({});
  const [kycMap, setKycMap] = useState<Record<string, any>>({});
  const [docsMap, setDocsMap] = useState<Record<string, any[]>>({});
  const [products, setProducts] = useState<MarketplaceProduct[]>([]);
  const [categories, setCategories] = useState<ProductCategory[]>([]);
  const [subcategories, setSubcategories] = useState<ProductSubcategory[]>([]);
  const [payouts, setPayouts] = useState<any[]>([]);
  const [disputes, setDisputes] = useState<any[]>([]);
  const [auditLogs, setAuditLogs] = useState<any[]>([]);
  const [commissionRate, setCommissionRate] = useState("15");

  const [sellerFilter, setSellerFilter] = useState("all");
  const [inspectSeller, setInspectSeller] = useState<SellerProfile | null>(null);
  const [decisionNote, setDecisionNote] = useState("");
  const [internalNote, setInternalNote] = useState("");
  const [verifyKycAlso, setVerifyKycAlso] = useState(true);
  const [processing, setProcessing] = useState(false);

  const [prodFilter, setProdFilter] = useState("pending");
  const [rejectProd, setRejectProd] = useState<MarketplaceProduct | null>(null);
  const [rejectProdReason, setRejectProdReason] = useState("");

  // Category creation
  const [newCatName, setNewCatName] = useState("");
  const [newCatDesc, setNewCatDesc] = useState("");
  const [newSubParent, setNewSubParent] = useState("");
  const [newSubName, setNewSubName] = useState("");

  // Payout dialog
  const [payoutDialog, setPayoutDialog] = useState<any | null>(null);
  const [payoutStatus, setPayoutStatus] = useState<"approved" | "paid" | "rejected">("paid");
  const [payoutRef, setPayoutRef] = useState("");
  const [payoutNote, setPayoutNote] = useState("");

  // Dispute dialog & Escrow / Email ops
  const [dispDialog, setDispDialog] = useState<any | null>(null);
  const [dispStatus, setDispStatus] = useState("under_review");
  const [dispResolution, setDispResolution] = useState("");
  const [emailStatus, setEmailStatus] = useState<{ email_provider_active: boolean; provider: string; from_address?: string } | null>(null);
  const [testingEmail, setTestingEmail] = useState(false);
  const [processingEscrow, setProcessingEscrow] = useState(false);
  const [escrowActionId, setEscrowActionId] = useState<string | null>(null);

  const loadAdminMarketplaceData = useCallback(async () => {
    setLoading(true);
    try {
      const [spRes, stRes, kycRes, docRes, prodRes, catData, payRes, dispRes, logRes, setRes, emailRes] = await Promise.all([
        db.from("seller_profiles").select("*").order("created_at", { ascending: false }),
        db.from("seller_stores").select("*"),
        db.from("seller_kyc_records").select("*"),
        db.from("seller_documents").select("*").order("created_at", { ascending: false }),
        db.from("books").select("*").order("created_at", { ascending: false }),
        fetchMarketplaceCategories(true),
        db.from("seller_payouts").select("*").order("created_at", { ascending: false }),
        db.from("marketplace_disputes").select("*").order("created_at", { ascending: false }),
        db.from("marketplace_audit_logs").select("*").order("created_at", { ascending: false }).limit(80),
        db.from("marketplace_settings").select("*").eq("key", "commission_rate").maybeSingle(),
        getMarketplaceEmailStatus().catch(() => null),
      ]);

      setSellers(spRes.data || []);
      const sMap: Record<string, any> = {};
      for (const s of stRes.data || []) sMap[s.seller_id] = s;
      setStores(sMap);

      const kMap: Record<string, any> = {};
      for (const k of kycRes.data || []) kMap[k.seller_id] = k;
      setKycMap(kMap);

      const dMap: Record<string, any[]> = {};
      for (const d of docRes.data || []) {
        dMap[d.seller_id] = [...(dMap[d.seller_id] || []), d];
      }
      setDocsMap(dMap);

      setProducts(prodRes.data || []);
      setCategories(catData.categories);
      setSubcategories(catData.subcategories);
      setPayouts(payRes.data || []);
      setDisputes(dispRes.data || []);
      setAuditLogs(logRes.data || []);
      setEmailStatus(emailRes);
      if (setRes.data?.value?.rate != null) {
        setCommissionRate(String(Math.round(Number(setRes.data.value.rate) * 100)));
      }
    } catch (err: any) {
      toast.error(err.message || "Failed to load Marketplace Administration");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAdminMarketplaceData();
  }, [loadAdminMarketplaceData]);

  const handleSellerDecision = async (decision: SellerApplicationStatus) => {
    if (!inspectSeller) return;
    if (["rejected", "action_required", "suspended"].includes(decision) && !decisionNote.trim()) {
      toast.error("Please provide a clear reason or instructions for this status.");
      return;
    }
    setProcessing(true);
    try {
      await adminDecisionOnSeller({
        seller: inspectSeller,
        decision,
        reason: decisionNote.trim() || undefined,
        internalNotes: internalNote.trim() || undefined,
        kycStatus: decision === "approved" && verifyKycAlso ? "verified" : undefined,
      });
      toast.success(`Seller updated to ${APPLICATION_STATUS_META[decision].label}`);
      onLogActivity(`Seller ${decision}`, "seller_profile", inspectSeller.id, decisionNote.trim() || decision);
      setInspectSeller(null);
      await loadAdminMarketplaceData();
    } catch (err: any) {
      toast.error(err.message || "Failed to update seller");
    } finally {
      setProcessing(false);
    }
  };

  const handleViewDoc = async (docId: string) => {
    try {
      const res = await invokeKycVerify({ action: "get_kyc_document_url", documentId: docId });
      if (res?.signedUrl) window.open(res.signedUrl, "_blank", "noopener,noreferrer");
    } catch (err: any) {
      toast.error(err.message || "Could not open KYC document");
    }
  };

  const filteredSellers = sellers.filter((s) => {
    if (sellerFilter === "all") return true;
    if (sellerFilter === "pending_review") {
      return ["submitted", "under_review", "identity_verification_pending", "business_verification_pending", "action_required"].includes(s.application_status);
    }
    return s.application_status === sellerFilter;
  });

  const filteredProducts = products.filter((p) => {
    if (prodFilter === "pending") return !p.is_approved && p.moderation_status !== "rejected" && p.moderation_status !== "draft" && !p.is_archived;
    if (prodFilter === "approved") return p.is_approved && !p.is_archived;
    if (prodFilter === "rejected") return p.moderation_status === "rejected";
    return true;
  });

  if (loading) {
    return (
      <div className="py-20 flex items-center justify-center">
        <Loader2 className="w-8 h-8 animate-spin text-primary" />
      </div>
    );
  }

  const pendingSellersCount = sellers.filter((s) =>
    ["submitted", "under_review", "identity_verification_pending", "business_verification_pending"].includes(s.application_status)
  ).length;
  const pendingProductsCount = products.filter(
    (p) => !p.is_approved && p.moderation_status !== "rejected" && p.moderation_status !== "draft" && !p.is_archived
  ).length;
  const pendingPayoutsCount = payouts.filter((p) => p.status === "requested").length;
  const openDisputesCount = disputes.filter((d) => ["open", "under_review", "escalated"].includes(d.status)).length;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Marketplace Administration</h1>
          <p className="text-sm text-muted-foreground">Oversee Seller KYC, product moderation, dynamic categories, commissions, payouts & disputes</p>
        </div>
        <Button variant="outline" size="sm" onClick={loadAdminMarketplaceData}>
          <RefreshCw className="w-3.5 h-3.5 mr-1.5" /> Refresh
        </Button>
      </div>

      {/* KPI Banner */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Card className="p-4">
          <p className="text-xs text-muted-foreground">Sellers Pending Review</p>
          <p className="text-2xl font-bold mt-1">{pendingSellersCount}</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-muted-foreground">Listings Pending Moderation</p>
          <p className="text-2xl font-bold mt-1">{pendingProductsCount}</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-muted-foreground">Payouts Requested</p>
          <p className="text-2xl font-bold mt-1">{pendingPayoutsCount}</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-muted-foreground">Active Disputes</p>
          <p className="text-2xl font-bold mt-1">{openDisputesCount}</p>
        </Card>
      </div>

      {/* Live Transactional Email & Escrow Engine Status */}
      <Card className="p-4 flex flex-wrap items-center justify-between gap-3 border-border/70">
        <div className="flex items-start gap-2.5 text-xs">
          <Mail className={`w-4 h-4 mt-0.5 shrink-0 ${emailStatus?.email_provider_active ? "text-emerald-600" : "text-amber-500"}`} />
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <span className="font-bold text-sm">Transactional Email &amp; Escrow Engine</span>
              <Badge variant={emailStatus?.email_provider_active ? "default" : "secondary"} className="text-[10px]">
                {emailStatus?.email_provider_active
                  ? `Email Active (${emailStatus.provider})`
                  : "Email Standby (Add RESEND_API_KEY or SMTP_* in Supabase)"}
              </Badge>
            </div>
            <p className="text-muted-foreground mt-0.5">
              {emailStatus?.email_provider_active
                ? `Live seller & buyer emails dispatching from ${emailStatus.from_address || "configured sender"}.`
                : "In-app notifications are live; add RESEND_API_KEY or SMTP_HOST/SMTP_USER/SMTP_PASS in Supabase Edge Secrets to dispatch real emails."}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            variant="outline"
            disabled={testingEmail}
            onClick={async () => {
              setTestingEmail(true);
              try {
                const { data: { user } } = await supabase.auth.getUser();
                if (!user) throw new Error("Not signed in");
                const res = await sendMarketplaceNotification({
                  userId: user.id,
                  toEmail: user.email || undefined,
                  title: "STEM Genius Marketplace Email Test",
                  message: "Diagnostic transactional notification & email test from Marketplace Administration.",
                  type: "system",
                  actionUrl: "/admin",
                });
                if (res?.email_sent) {
                  toast.success(`Live email dispatched to ${user.email || "admin"} via ${emailStatus?.provider || "provider"}.`);
                } else {
                  toast.warning("In-app notification sent, but email provider is not active yet (missing RESEND_API_KEY / SMTP_* secrets).");
                }
              } catch (err: any) {
                toast.error(err.message || "Email test failed");
              } finally {
                setTestingEmail(false);
              }
            }}
          >
            {testingEmail ? <Loader2 className="w-3.5 h-3.5 mr-1 animate-spin" /> : <Mail className="w-3.5 h-3.5 mr-1" />}
            Test Email Dispatch
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={processingEscrow}
            onClick={async () => {
              setProcessingEscrow(true);
              try {
                const res = await invokeEscrowOp({ action: "process_due_releases" });
                const releasedCount = Number(res?.released_count ?? 0);
                toast.success(`Escrow sweep complete: ${releasedCount} due order(s) released.`);
                onLogActivity("Process due escrow releases", "marketplace_escrow", "sweep", `Released ${releasedCount} due escrow item(s)`);
                await loadAdminMarketplaceData();
              } catch (err: any) {
                toast.error(err.message || "Escrow sweep failed");
              } finally {
                setProcessingEscrow(false);
              }
            }}
          >
            {processingEscrow ? <Loader2 className="w-3.5 h-3.5 mr-1 animate-spin" /> : <Lock className="w-3.5 h-3.5 mr-1" />}
            Release Due Escrows
          </Button>
        </div>
      </Card>

      <Tabs defaultValue="sellers" className="space-y-4">
        <TabsList className="flex flex-wrap h-auto gap-1 bg-muted/60 p-1">
          <TabsTrigger value="sellers" className="text-xs"><Store className="w-3.5 h-3.5 mr-1.5" /> Sellers & KYC</TabsTrigger>
          <TabsTrigger value="moderation" className="text-xs"><Package className="w-3.5 h-3.5 mr-1.5" /> Product Moderation</TabsTrigger>
          <TabsTrigger value="categories" className="text-xs"><Layers className="w-3.5 h-3.5 mr-1.5" /> Categories</TabsTrigger>
          <TabsTrigger value="payouts" className="text-xs"><Banknote className="w-3.5 h-3.5 mr-1.5" /> Commissions & Payouts</TabsTrigger>
          <TabsTrigger value="disputes" className="text-xs"><Scale className="w-3.5 h-3.5 mr-1.5" /> Disputes</TabsTrigger>
          <TabsTrigger value="logistics" className="text-xs"><Truck className="w-3.5 h-3.5 mr-1.5" /> Delivery &amp; Logistics</TabsTrigger>
          <TabsTrigger value="audit" className="text-xs"><ScrollText className="w-3.5 h-3.5 mr-1.5" /> Audit Logs</TabsTrigger>
        </TabsList>

        {/* TAB 1: SELLERS & KYC */}
        <TabsContent value="sellers" className="space-y-4">
          <div className="flex gap-1.5 overflow-x-auto pb-1">
            {["all", "pending_review", "approved", "action_required", "rejected", "suspended"].map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setSellerFilter(st)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap ${
                  sellerFilter === st ? "bg-primary text-primary-foreground" : "bg-secondary text-muted-foreground"
                }`}
              >
                {st.replace(/_/g, " ").toUpperCase()}
              </button>
            ))}
          </div>

          {filteredSellers.length === 0 ? (
            <Card className="p-8 text-center text-sm text-muted-foreground">No seller records found in this status.</Card>
          ) : (
            <div className="space-y-2.5">
              {filteredSellers.map((s) => {
                const st = stores[s.id];
                const kyc = kycMap[s.id];
                const meta = APPLICATION_STATUS_META[s.application_status] || APPLICATION_STATUS_META.draft;
                return (
                  <Card key={s.id} className="p-4 flex flex-wrap items-center justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <p className="font-bold text-sm">{st?.store_name || s.business_name || `${s.first_name || ""} ${s.last_name || ""}`}</p>
                        <Badge className={meta.tone}>{meta.label}</Badge>
                        {kyc && (
                          <Badge variant="outline" className="text-[10px]">
                            KYC: {kyc.verification_status} ({kyc.nin_masked || "—"})
                          </Badge>
                        )}
                      </div>
                      <p className="text-xs text-muted-foreground mt-0.5">
                        {s.email} · {s.seller_type.replace(/_/g, " ")} · {s.state || "NG"} · Bank: {s.bank_name || "Unset"}
                      </p>
                    </div>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setInspectSeller(s);
                        setDecisionNote(s.action_required_notes || s.rejection_reason || "");
                        setInternalNote(s.admin_internal_notes || "");
                      }}
                    >
                      <Eye className="w-3.5 h-3.5 mr-1.5" /> Inspect & Decide
                    </Button>
                  </Card>
                );
              })}
            </div>
          )}
        </TabsContent>

        {/* TAB 2: PRODUCT MODERATION */}
        <TabsContent value="moderation" className="space-y-4">
          <div className="flex gap-2">
            {["pending", "approved", "rejected", "all"].map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => setProdFilter(f)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium capitalize ${
                  prodFilter === f ? "bg-primary text-primary-foreground" : "bg-secondary text-muted-foreground"
                }`}
              >
                {f}
              </button>
            ))}
          </div>

          <div className="space-y-2.5">
            {filteredProducts.map((p) => (
              <Card key={p.id} className="p-4 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  {p.cover_image_url && <img src={p.cover_image_url} alt="" className="w-12 h-12 rounded-lg object-cover shrink-0" />}
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <p className="font-bold text-sm truncate">{p.title}</p>
                      <Badge variant="outline" className="text-[10px]">{p.category}</Badge>
                      <Badge variant="secondary" className="text-[10px]">{p.product_type}</Badge>
                      {p.is_featured && <Badge className="text-[10px] bg-amber-500/15 text-amber-500 border-0">Featured</Badge>}
                    </div>
                    <p className="text-xs text-muted-foreground">₦{Number(p.price).toLocaleString()} · {p.requires_delivery ? `Stock: ${p.stock_quantity}` : "Digital/Service"}</p>
                  </div>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {!p.is_approved && (
                    <Button
                      size="sm"
                      onClick={async () => {
                        await db.from("books").update({ is_approved: true, moderation_status: "approved", moderation_reason: null }).eq("id", p.id);
                        await db.from("marketplace_audit_logs").insert({ action: "product_approved", entity_type: "product", entity_id: p.id, actor_role: "admin" });
                        await sendMarketplaceNotification({
                          userId: p.author_id,
                          title: "Listing Approved!",
                          message: `"${p.title}" is now live on the STEM Genius Marketplace.`,
                          actionUrl: "/seller/catalogue",
                        });
                        toast.success(`Approved "${p.title}"`);
                        onLogActivity("Approved marketplace product", "book", p.id, p.title);
                        await loadAdminMarketplaceData();
                        onRefreshParent?.();
                      }}
                    >
                      <CheckCircle2 className="w-3.5 h-3.5 mr-1" /> Approve
                    </Button>
                  )}
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={async () => {
                      await db.from("books").update({ is_featured: !p.is_featured }).eq("id", p.id);
                      toast.success(p.is_featured ? "Unfeatured" : "Marked Featured");
                      await loadAdminMarketplaceData();
                    }}
                  >
                    <Star className="w-3.5 h-3.5 mr-1" /> {p.is_featured ? "Unfeature" : "Feature"}
                  </Button>
                  <Button size="sm" variant="destructive" onClick={() => { setRejectProd(p); setRejectProdReason(""); }}>
                    <XCircle className="w-3.5 h-3.5 mr-1" /> Reject
                  </Button>
                </div>
              </Card>
            ))}
          </div>
        </TabsContent>

        {/* TAB 3: DYNAMIC CATEGORIES */}
        <TabsContent value="categories" className="space-y-6">
          <div className="grid md:grid-cols-2 gap-4">
            <Card className="p-4 space-y-3">
              <h3 className="font-bold text-sm">Add Marketplace Category</h3>
              <Input placeholder="Category Name (e.g. Campus Printing)" value={newCatName} onChange={(e) => setNewCatName(e.target.value)} />
              <Input placeholder="Description" value={newCatDesc} onChange={(e) => setNewCatDesc(e.target.value)} />
              <Button
                size="sm"
                onClick={async () => {
                  if (!newCatName.trim()) return;
                  const { error } = await db.from("product_categories").insert({
                    name: newCatName.trim(),
                    slug: slugifyStoreName(newCatName),
                    description: newCatDesc.trim() || null,
                    display_order: categories.length + 1,
                  });
                  if (error) return toast.error(error.message);
                  toast.success("Category added");
                  setNewCatName("");
                  setNewCatDesc("");
                  await loadAdminMarketplaceData();
                }}
              >
                <Plus className="w-3.5 h-3.5 mr-1" /> Create Category
              </Button>
            </Card>

            <Card className="p-4 space-y-3">
              <h3 className="font-bold text-sm">Add Subcategory</h3>
              <Select value={newSubParent} onValueChange={setNewSubParent}>
                <SelectTrigger><SelectValue placeholder="Choose parent category" /></SelectTrigger>
                <SelectContent>
                  {categories.map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}
                </SelectContent>
              </Select>
              <Input placeholder="Subcategory Name" value={newSubName} onChange={(e) => setNewSubName(e.target.value)} />
              <Button
                size="sm"
                onClick={async () => {
                  if (!newSubParent || !newSubName.trim()) return;
                  const { error } = await db.from("product_subcategories").insert({
                    category_id: newSubParent,
                    name: newSubName.trim(),
                    slug: slugifyStoreName(newSubName),
                  });
                  if (error) return toast.error(error.message);
                  toast.success("Subcategory added");
                  setNewSubName("");
                  await loadAdminMarketplaceData();
                }}
              >
                <Plus className="w-3.5 h-3.5 mr-1" /> Add Subcategory
              </Button>
            </Card>
          </div>

          <div className="space-y-2">
            {categories.map((c) => {
              const subs = subcategories.filter((s) => s.category_id === c.id);
              return (
                <Card key={c.id} className="p-4 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-sm">{c.name}</span>
                      <Badge variant={c.is_active ? "default" : "secondary"}>{c.is_active ? "Active" : "Inactive"}</Badge>
                    </div>
                    <p className="text-xs text-muted-foreground mt-0.5">{c.description}</p>
                    {subs.length > 0 && (
                      <div className="flex flex-wrap gap-1 mt-1.5">
                        {subs.map((s) => <Badge key={s.id} variant="outline" className="text-[10px]">{s.name}</Badge>)}
                      </div>
                    )}
                  </div>
                  <div className="flex gap-2">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={async () => {
                        await db.from("product_categories").update({ is_active: !c.is_active }).eq("id", c.id);
                        await loadAdminMarketplaceData();
                      }}
                    >
                      {c.is_active ? "Deactivate" : "Activate"}
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="text-destructive"
                      onClick={async () => {
                        await db.from("product_categories").delete().eq("id", c.id);
                        await loadAdminMarketplaceData();
                      }}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </Button>
                  </div>
                </Card>
              );
            })}
          </div>
        </TabsContent>

        {/* TAB 4: COMMISSIONS & PAYOUTS */}
        <TabsContent value="payouts" className="space-y-5">
          <Card className="p-4 flex flex-wrap items-end gap-3">
            <div>
              <Label className="text-xs">Global Marketplace Commission (%)</Label>
              <Input type="number" min="0" max="50" className="w-36 mt-1" value={commissionRate} onChange={(e) => setCommissionRate(e.target.value)} />
            </div>
            <Button
              size="sm"
              onClick={async () => {
                const rateDec = Math.max(0, Math.min(0.5, Number(commissionRate) / 100));
                await db.from("marketplace_settings").upsert({
                  key: "commission_rate",
                  value: { rate: rateDec, currency: "NGN" },
                });
                toast.success(`Commission updated to ${Math.round(rateDec * 100)}%`);
              }}
            >
              Update Commission Rate
            </Button>
          </Card>

          <div className="space-y-2.5">
            {payouts.length === 0 ? (
              <Card className="p-8 text-center text-sm text-muted-foreground">No seller payout requests yet.</Card>
            ) : (
              payouts.map((p) => (
                <Card key={p.id} className="p-4 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="font-bold text-sm">{p.payout_reference} · ₦{Number(p.amount).toLocaleString()}</p>
                    <p className="text-xs text-muted-foreground">{p.bank_name} · {p.account_number} · {p.account_holder_name}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge>{p.status.toUpperCase()}</Badge>
                    {!["paid", "rejected"].includes(p.status) && (
                      <Button size="sm" variant="outline" onClick={() => { setPayoutDialog(p); setPayoutStatus("paid"); setPayoutRef(""); setPayoutNote(""); }}>
                        Process Payout
                      </Button>
                    )}
                  </div>
                </Card>
              ))
            )}
          </div>
        </TabsContent>

        {/* TAB 5: DISPUTES */}
        <TabsContent value="disputes" className="space-y-3">
          {disputes.length === 0 ? (
            <Card className="p-8 text-center text-sm text-muted-foreground">No disputes or complaints logged.</Card>
          ) : (
            disputes.map((d) => (
              <Card key={d.id} className="p-4 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-bold text-sm">{d.case_number} · {d.subject}</span>
                    <Badge variant="outline">{d.category.replace(/_/g, " ")}</Badge>
                    <Badge>{d.status.replace(/_/g, " ")}</Badge>
                  </div>
                  <p className="text-xs text-muted-foreground mt-1">{d.description}</p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {d.order_item_id && !["resolved", "closed"].includes(d.status) && (
                    <>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={escrowActionId === `${d.id}_release`}
                        onClick={async () => {
                          setEscrowActionId(`${d.id}_release`);
                          try {
                            await invokeEscrowOp({
                              action: "admin_release_escrow",
                              orderItemId: d.order_item_id,
                              disputeId: d.id,
                            });
                            toast.success("Escrow released to seller wallet & case notified.");
                            onLogActivity("Admin released escrow", "marketplace_dispute", d.id, `Released order item ${d.order_item_id}`);
                            await loadAdminMarketplaceData();
                          } catch (err: any) {
                            toast.error(err.message || "Failed to release escrow");
                          } finally {
                            setEscrowActionId(null);
                          }
                        }}
                      >
                        <ShieldCheck className="w-3.5 h-3.5 mr-1 text-emerald-600" /> Release Escrow to Seller
                      </Button>
                      <Button
                        size="sm"
                        variant="destructive"
                        disabled={escrowActionId === `${d.id}_refund`}
                        onClick={async () => {
                          setEscrowActionId(`${d.id}_refund`);
                          try {
                            await invokeEscrowOp({
                              action: "admin_refund_escrow",
                              orderItemId: d.order_item_id,
                              disputeId: d.id,
                              reason: `Dispute ${d.case_number} resolved in buyer favour`,
                            });
                            toast.success("Buyer refunded via Stripe Escrow.");
                            onLogActivity("Admin refunded escrow", "marketplace_dispute", d.id, `Stripe refund on order item ${d.order_item_id}`);
                            await loadAdminMarketplaceData();
                          } catch (err: any) {
                            toast.error(err.message || "Stripe refund failed");
                          } finally {
                            setEscrowActionId(null);
                          }
                        }}
                      >
                        <XCircle className="w-3.5 h-3.5 mr-1" /> Refund Buyer via Stripe
                      </Button>
                    </>
                  )}
                  <Button size="sm" variant="outline" onClick={() => { setDispDialog(d); setDispStatus(d.status); setDispResolution(d.resolution_notes || ""); }}>
                    Update Case
                  </Button>
                </div>
              </Card>
            ))
          )}
        </TabsContent>

        {/* TAB 5B: DELIVERY & LOGISTICS */}
        <TabsContent value="logistics">
          <AdminLogisticsTab onLogActivity={onLogActivity} />
        </TabsContent>

        {/* TAB 6: AUDIT LOGS */}
        <TabsContent value="audit" className="space-y-2">
          {auditLogs.map((l) => (
            <Card key={l.id} className="p-3 text-xs flex flex-wrap justify-between gap-2">
              <div>
                <span className="font-semibold">{l.action}</span> · <span className="text-muted-foreground">{l.entity_type} ({l.entity_id})</span>
              </div>
              <span className="text-muted-foreground">{new Date(l.created_at).toLocaleString()}</span>
            </Card>
          ))}
        </TabsContent>
      </Tabs>

      {/* INSPECT SELLER DIALOG */}
      <Dialog open={Boolean(inspectSeller)} onOpenChange={(o) => !o && setInspectSeller(null)}>
        <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
          {inspectSeller && (
            <>
              <DialogHeader>
                <DialogTitle>Review Seller: {stores[inspectSeller.id]?.store_name || inspectSeller.business_name || inspectSeller.first_name}</DialogTitle>
                <DialogDescription>Masked KYC identity data & secure document inspection</DialogDescription>
              </DialogHeader>
              <div className="space-y-4 text-xs">
                <div className="grid sm:grid-cols-2 gap-3 p-3 rounded-lg bg-muted/40">
                  <div><strong>Legal Name:</strong> {inspectSeller.first_name} {inspectSeller.last_name}</div>
                  <div><strong>Email / Phone:</strong> {inspectSeller.email} · {inspectSeller.phone}</div>
                  <div><strong>Type:</strong> {inspectSeller.seller_type}</div>
                  <div><strong>CAC #:</strong> {inspectSeller.cac_number || "Not provided"}</div>
                  <div><strong>Address:</strong> {inspectSeller.residential_address}, {inspectSeller.city}, {inspectSeller.state}</div>
                  <div><strong>Bank:</strong> {inspectSeller.bank_name} · ****{(inspectSeller.account_number || "").slice(-4)} ({inspectSeller.account_holder_name})</div>
                </div>

                {kycMap[inspectSeller.id] && (
                  <div className="p-3 rounded-lg border border-border space-y-1">
                    <p className="font-bold flex items-center gap-1.5"><ShieldCheck className="w-4 h-4 text-primary" /> KYC Identity (Minimized)</p>
                    <p>Masked ID: {kycMap[inspectSeller.id].id_type} {kycMap[inspectSeller.id].nin_masked}</p>
                    <p>Provider: {kycMap[inspectSeller.id].provider_name} ({kycMap[inspectSeller.id].provider_environment}) · Status: {kycMap[inspectSeller.id].verification_status}</p>
                  </div>
                )}

                {(docsMap[inspectSeller.id] || []).length > 0 && (
                  <div className="space-y-1.5">
                    <p className="font-bold">KYC Documents (Signed Access Logged):</p>
                    {(docsMap[inspectSeller.id] || []).map((doc: any) => (
                      <div key={doc.id} className="flex items-center justify-between p-2 rounded border">
                        <span>{doc.document_type.replace(/_/g, " ")} · {doc.file_name}</span>
                        <Button size="sm" variant="ghost" onClick={() => handleViewDoc(doc.id)}><Eye className="w-3.5 h-3.5 mr-1" /> Open Signed URL</Button>
                      </div>
                    ))}
                  </div>
                )}

                <label className="flex items-center gap-2">
                  <Checkbox checked={verifyKycAlso} onCheckedChange={(v) => setVerifyKycAlso(Boolean(v))} />
                  Mark KYC verification record as &quot;verified&quot; upon approval
                </label>

                <div>
                  <Label>Decision Note / Message to Seller (Required for Reject / Action Required / Suspend)</Label>
                  <Textarea className="mt-1" rows={2} value={decisionNote} onChange={(e) => setDecisionNote(e.target.value)} />
                </div>
                <div>
                  <Label>Internal Admin Notes (Private)</Label>
                  <Textarea className="mt-1" rows={2} value={internalNote} onChange={(e) => setInternalNote(e.target.value)} />
                </div>
              </div>
              <DialogFooter className="flex flex-wrap gap-2">
                <Button disabled={processing} variant="outline" onClick={() => handleSellerDecision("action_required")}>
                  <AlertTriangle className="w-3.5 h-3.5 mr-1" /> Request Info
                </Button>
                <Button disabled={processing} variant="destructive" onClick={() => handleSellerDecision("rejected")}>
                  Reject
                </Button>
                {inspectSeller.application_status === "approved" ? (
                  <Button disabled={processing} variant="destructive" onClick={() => handleSellerDecision("suspended")}>
                    Suspend Seller
                  </Button>
                ) : (
                  <Button disabled={processing} onClick={() => handleSellerDecision("approved")}>
                    <CheckCircle2 className="w-3.5 h-3.5 mr-1" /> Approve Seller
                  </Button>
                )}
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* REJECT PRODUCT DIALOG */}
      <Dialog open={Boolean(rejectProd)} onOpenChange={(o) => !o && setRejectProd(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Reject Listing: {rejectProd?.title}</DialogTitle>
          </DialogHeader>
          <Textarea placeholder="Explain why this listing was rejected..." value={rejectProdReason} onChange={(e) => setRejectProdReason(e.target.value)} />
          <DialogFooter>
            <Button
              variant="destructive"
              onClick={async () => {
                if (!rejectProd) return;
                await db.from("books").update({ is_approved: false, moderation_status: "rejected", moderation_reason: rejectProdReason.trim() || "Rejected by moderation" }).eq("id", rejectProd.id);
                await sendMarketplaceNotification({
                  userId: rejectProd.author_id,
                  title: "Listing Needs Revision",
                  message: `"${rejectProd.title}" was rejected: ${rejectProdReason.trim() || "Policy review failed."}`,
                  actionUrl: "/seller/catalogue",
                });
                toast.success("Listing rejected");
                setRejectProd(null);
                await loadAdminMarketplaceData();
                onRefreshParent?.();
              }}
            >
              Confirm Rejection
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* PROCESS PAYOUT DIALOG */}
      <Dialog open={Boolean(payoutDialog)} onOpenChange={(o) => !o && setPayoutDialog(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Process Payout {payoutDialog?.payout_reference}</DialogTitle>
            <DialogDescription>₦{Number(payoutDialog?.amount || 0).toLocaleString()} to {payoutDialog?.bank_name} ({payoutDialog?.account_number})</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <Select value={payoutStatus} onValueChange={(v: any) => setPayoutStatus(v)}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="approved">Mark Approved</SelectItem>
                <SelectItem value="paid">Mark Paid (Disbursed)</SelectItem>
                <SelectItem value="rejected">Reject & Refund Balance</SelectItem>
              </SelectContent>
            </Select>
            <Input placeholder="Bank / Transfer Reference" value={payoutRef} onChange={(e) => setPayoutRef(e.target.value)} />
            <Textarea placeholder="Admin notes..." value={payoutNote} onChange={(e) => setPayoutNote(e.target.value)} />
          </div>
          <DialogFooter>
            <Button
              onClick={async () => {
                if (!payoutDialog) return;
                const { error } = await db.rpc("admin_process_seller_payout", {
                  p_payout_id: payoutDialog.id,
                  p_status: payoutStatus,
                  p_transfer_reference: payoutRef.trim() || null,
                  p_notes: payoutNote.trim() || null,
                });
                if (error) return toast.error(error.message);
                await sendMarketplaceNotification({
                  userId: payoutDialog.user_id,
                  title: `Payout ${payoutStatus.toUpperCase()}`,
                  message: `Your payout ${payoutDialog.payout_reference} (₦${Number(payoutDialog.amount).toLocaleString()}) is now ${payoutStatus}.`,
                  actionUrl: "/seller/dashboard?tab=payouts",
                });
                toast.success(`Payout marked ${payoutStatus}`);
                setPayoutDialog(null);
                await loadAdminMarketplaceData();
              }}
            >
              Submit Decision
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* DISPUTE CASE DIALOG */}
      <Dialog open={Boolean(dispDialog)} onOpenChange={(o) => !o && setDispDialog(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Resolve Dispute {dispDialog?.case_number}</DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <Select value={dispStatus} onValueChange={setDispStatus}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="under_review">Under Review</SelectItem>
                <SelectItem value="awaiting_seller">Awaiting Seller</SelectItem>
                <SelectItem value="awaiting_buyer">Awaiting Buyer</SelectItem>
                <SelectItem value="resolved_refund">Resolved (Refund)</SelectItem>
                <SelectItem value="resolved_closed">Resolved (Closed)</SelectItem>
              </SelectContent>
            </Select>
            <Textarea placeholder="Resolution summary..." value={dispResolution} onChange={(e) => setDispResolution(e.target.value)} />
          </div>
          <DialogFooter>
            <Button
              onClick={async () => {
                if (!dispDialog) return;
                await db.from("marketplace_disputes").update({
                  status: dispStatus,
                  resolution_notes: dispResolution.trim() || null,
                  resolved_at: dispStatus.startsWith("resolved") ? new Date().toISOString() : null,
                }).eq("id", dispDialog.id);
                toast.success("Dispute updated");
                setDispDialog(null);
                await loadAdminMarketplaceData();
              }}
            >
              Save Case Update
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
