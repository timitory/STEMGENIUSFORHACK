import { useMemo, useState } from "react";
import {
  TrendingUp, ShoppingBag, Package, Wallet, Banknote, AlertTriangle,
  Eye, Star, Tag, MessageSquare, LifeBuoy, Store, ShieldCheck, Settings,
  Truck, CheckCircle2, Loader2, ExternalLink, Send, Plus, Lock, Clock
} from "lucide-react";
import { ResponsiveContainer, AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip } from "recharts";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "sonner";
import {
  MarketplaceProduct,
  NIGERIAN_BANKS,
  SellerDocument,
  SellerKycRecord,
  SellerProfile,
  SellerStore,
  SellerWallet,
  invokeKycVerify,
  slugifyStoreName,
  updateOrderItemFulfilment,
  uploadMarketplaceMedia,
  upsertSellerProfileDraft,
  upsertSellerStore,
} from "@/lib/marketplaceService";
import { SellerSection } from "./SellerSidebar";

const db = supabase as any;

interface SellerOperationsModuleProps {
  section: Exclude<SellerSection, "catalogue" | "products" | "collections" | "inventory">;
  seller: SellerProfile;
  store: SellerStore | null;
  kyc: SellerKycRecord | null;
  documents: SellerDocument[];
  wallet: SellerWallet | null;
  products: MarketplaceProduct[];
  orderItems: any[];
  ledger: any[];
  payouts: any[];
  promotions: any[];
  reviews: any[];
  disputes: any[];
  onRefresh: () => Promise<void>;
  onNavigateSection: (sec: SellerSection) => void;
}

export function SellerOperationsModule({
  section,
  seller,
  store,
  kyc,
  documents,
  wallet,
  products,
  orderItems,
  ledger,
  payouts,
  promotions,
  reviews,
  disputes,
  onRefresh,
  onNavigateSection,
}: SellerOperationsModuleProps) {
  // Store editor state
  const [stName, setStName] = useState(store?.store_name || "");
  const [stSlug, setStSlug] = useState(store?.store_slug || "");
  const [stTagline, setStTagline] = useState(store?.tagline || "");
  const [stDesc, setStDesc] = useState(store?.description || "");
  const [stAnnouncement, setStAnnouncement] = useState(store?.announcement || "");
  const [stShipping, setStShipping] = useState(store?.policies?.shipping || "");
  const [stReturns, setStReturns] = useState(store?.policies?.returns || "");
  const [stSupportEmail, setStSupportEmail] = useState(store?.support_email || "");
  const [stSupportPhone, setStSupportPhone] = useState(store?.support_phone || "");
  const [stLogo, setStLogo] = useState(store?.logo_url || "");
  const [stBanner, setStBanner] = useState(store?.banner_url || "");
  const [savingStore, setSavingStore] = useState(false);

  // Orders filter & tracking modal state
  const [orderSearch, setOrderSearch] = useState("");
  const [orderStatusFilter, setOrderStatusFilter] = useState("all");
  const [trackingDraft, setTrackingDraft] = useState<Record<string, { carrier: string; number: string }>>({});

  // Payout state
  const [payoutAmount, setPayoutAmount] = useState("");
  const [requestingPayout, setRequestingPayout] = useState(false);

  // Promo state
  const [promoCode, setPromoCode] = useState("");
  const [promoTitle, setPromoTitle] = useState("");
  const [promoType, setPromoType] = useState<"percentage" | "fixed">("percentage");
  const [promoVal, setPromoVal] = useState("10");
  const [promoMin, setPromoMin] = useState("0");

  // Review reply state
  const [replyDraft, setReplyDraft] = useState<Record<string, string>>({});

  // Support / Dispute filing state
  const [dispSubject, setDispSubject] = useState("");
  const [dispDesc, setDispDesc] = useState("");

  // Settings bank/phone state
  const [phoneEdit, setPhoneEdit] = useState(seller.phone || "");
  const [bankCodeEdit, setBankCodeEdit] = useState(seller.bank_code || "");
  const [bankNameEdit, setBankNameEdit] = useState(seller.bank_name || "");
  const [acctNumEdit, setAcctNumEdit] = useState(seller.account_number || "");
  const [acctHolderEdit, setAcctHolderEdit] = useState(seller.account_holder_name || "");

  // Order message quick composer
  const [activeChatPurchaseId, setActiveChatPurchaseId] = useState<string | null>(null);
  const [chatMsgs, setChatMsgs] = useState<any[]>([]);
  const [chatText, setChatText] = useState("");

  // Real computed metrics
  const paidOrders = useMemo(
    () => orderItems.filter((o) => o.marketplace_orders?.payment_status === "paid"),
    [orderItems]
  );
  const pendingOrders = useMemo(
    () => paidOrders.filter((o) => ["pending", "processing", "booking_requested", "accepted", "in_progress"].includes(o.fulfilment_status)),
    [paidOrders]
  );
  const completedOrders = useMemo(
    () => paidOrders.filter((o) => ["delivered", "completed", "access_granted"].includes(o.fulfilment_status)),
    [paidOrders]
  );
  const activeProducts = products.filter((p) => p.is_approved && !p.is_archived);
  const pendingApprovalProducts = products.filter((p) => !p.is_approved && p.moderation_status !== "rejected" && p.moderation_status !== "draft" && !p.is_archived);
  const lowStockProducts = products.filter((p) => p.requires_delivery && (p.stock_quantity ?? 0) <= (p.low_stock_threshold ?? 5));
  const totalViews = products.reduce((s, p) => s + (p.views_count || 0), 0) + (store?.views_count || 0);
  const conversionRate = totalViews > 0 ? ((paidOrders.length / totalViews) * 100).toFixed(1) : "0.0";

  const chartSeries = useMemo(() => {
    const byDay: Record<string, { day: string; gross: number; net: number; orders: number }> = {};
    for (const item of paidOrders) {
      const d = new Date(item.created_at).toLocaleDateString("en-NG", { month: "short", day: "numeric" });
      if (!byDay[d]) byDay[d] = { day: d, gross: 0, net: 0, orders: 0 };
      byDay[d].gross += Number(item.line_total || 0);
      byDay[d].net += Number(item.seller_net_amount || 0);
      byDay[d].orders += 1;
    }
    return Object.values(byDay).slice(-14);
  }, [paidOrders]);

  const customersList = useMemo(() => {
    const map = new Map<string, { buyerId: string; name: string; orders: number; totalSpent: number; lastOrder: string }>();
    for (const item of paidOrders) {
      const cur = map.get(item.buyer_id) || {
        buyerId: item.buyer_id,
        name: item.buyer_name || "Customer",
        orders: 0,
        totalSpent: 0,
        lastOrder: item.created_at,
      };
      cur.orders += 1;
      cur.totalSpent += Number(item.line_total || 0);
      if (new Date(item.created_at) > new Date(cur.lastOrder)) cur.lastOrder = item.created_at;
      map.set(item.buyer_id, cur);
    }
    return Array.from(map.values()).sort((a, b) => b.totalSpent - a.totalSpent);
  }, [paidOrders]);

  // =========================================================================
  // OVERVIEW
  // =========================================================================
  if (section === "overview") {
    const kpis = [
      { label: "Total Revenue", value: `₦${Number(wallet?.total_gross_sales || 0).toLocaleString()}`, icon: TrendingUp },
      { label: "Available Balance", value: `₦${Number(wallet?.available_balance || 0).toLocaleString()}`, icon: Wallet },
      { label: "Escrow Held (Pending)", value: `₦${Number(wallet?.pending_balance || 0).toLocaleString()}`, icon: Lock },
      { label: "Total Paid Orders", value: String(paidOrders.length), icon: ShoppingBag },
      { label: "Pending Fulfilment", value: String(pendingOrders.length), icon: Truck },
      { label: "Active Listings", value: String(activeProducts.length), icon: Package },
      { label: "Pending Approvals", value: String(pendingApprovalProducts.length), icon: CheckCircle2 },
      { label: "Store & Listing Views", value: `${totalViews.toLocaleString()} (${conversionRate}% conv)`, icon: Eye },
    ];

    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-2xl font-bold">Welcome back, {seller.first_name || store?.store_name}</h2>
            <p className="text-sm text-muted-foreground">Real-time business overview across your storefront, orders & finances</p>
          </div>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" onClick={() => onNavigateSection("orders")}>View Orders</Button>
            <Button size="sm" onClick={() => onNavigateSection("products")}><Plus className="w-4 h-4 mr-1" /> Add Product</Button>
          </div>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          {kpis.map((k) => (
            <Card key={k.label} className="p-4 border-border/70">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-medium text-muted-foreground">{k.label}</span>
                <k.icon className="w-4 h-4 text-primary" />
              </div>
              <p className="text-lg sm:text-xl font-bold mt-1.5">{k.value}</p>
            </Card>
          ))}
        </div>

        {lowStockProducts.length > 0 && (
          <Card className="p-4 border-amber-500/40 bg-amber-500/5 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 text-sm">
              <AlertTriangle className="w-5 h-5 text-amber-500 shrink-0" />
              <span><strong>{lowStockProducts.length} listing(s)</strong> are at or below your low-stock threshold.</span>
            </div>
            <Button size="sm" variant="outline" onClick={() => onNavigateSection("inventory")}>Update Inventory</Button>
          </Card>
        )}

        <div className="grid lg:grid-cols-3 gap-6">
          <Card className="lg:col-span-2 p-5">
            <h3 className="font-bold text-sm mb-4">Revenue Trend</h3>
            {chartSeries.length === 0 ? (
              <div className="h-56 flex items-center justify-center text-xs text-muted-foreground">
                Revenue chart will populate automatically from completed marketplace orders.
              </div>
            ) : (
              <div className="h-56">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={chartSeries}>
                    <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                    <XAxis dataKey="day" tick={{ fontSize: 11 }} />
                    <YAxis tick={{ fontSize: 11 }} />
                    <Tooltip />
                    <Area type="monotone" dataKey="gross" stroke="hsl(var(--primary))" fill="hsl(var(--primary) / 0.15)" name="Gross (₦)" />
                    <Area type="monotone" dataKey="net" stroke="#10b981" fill="rgba(16,185,129,0.12)" name="Net (₦)" />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            )}
          </Card>

          <Card className="p-5 space-y-3">
            <h3 className="font-bold text-sm">Recent Orders</h3>
            {paidOrders.length === 0 ? (
              <p className="text-xs text-muted-foreground py-8 text-center">No paid orders yet.</p>
            ) : (
              <div className="space-y-2.5">
                {paidOrders.slice(0, 5).map((o) => (
                  <div key={o.id} className="p-2.5 rounded-lg bg-muted/40 border border-border/60 text-xs flex justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-medium truncate">{o.title_snapshot}</p>
                      <p className="text-[11px] text-muted-foreground">{o.buyer_name || "Buyer"} · {o.fulfilment_status}</p>
                    </div>
                    <span className="font-bold text-emerald-500 shrink-0">₦{Number(o.seller_net_amount).toLocaleString()}</span>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      </div>
    );
  }

  // =========================================================================
  // ORDERS
  // =========================================================================
  if (section === "orders") {
    const filteredOrders = orderItems.filter((o) => {
      if (orderStatusFilter !== "all" && o.fulfilment_status !== orderStatusFilter) return false;
      if (orderSearch.trim()) {
        const q = orderSearch.toLowerCase();
        if (
          !o.title_snapshot.toLowerCase().includes(q) &&
          !(o.marketplace_orders?.order_number || "").toLowerCase().includes(q) &&
          !(o.buyer_name || "").toLowerCase().includes(q)
        ) {
          return false;
        }
      }
      return true;
    });

    const getStatusesForType = (fulfilmentType: string) => {
      if (fulfilmentType === "physical") return ["processing", "dispatched", "delivered", "cancelled"];
      if (fulfilmentType === "service") return ["accepted", "in_progress", "completed", "cancelled"];
      if (fulfilmentType === "appointment") return ["booking_requested", "confirmed", "completed", "cancelled"];
      return ["access_granted", "completed"];
    };

    return (
      <div className="space-y-5">
        <div>
          <h2 className="text-2xl font-bold">Order & Fulfilment Management</h2>
          <p className="text-sm text-muted-foreground">Track and fulfil physical, digital, service and appointment orders isolated to your store.</p>
        </div>

        <div className="flex flex-wrap gap-2.5">
          <Input placeholder="Search order #, product or buyer..." className="max-w-xs h-9 text-xs" value={orderSearch} onChange={(e) => setOrderSearch(e.target.value)} />
          <Select value={orderStatusFilter} onValueChange={setOrderStatusFilter}>
            <SelectTrigger className="w-44 h-9 text-xs"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Fulfilment States</SelectItem>
              <SelectItem value="pending">Pending</SelectItem>
              <SelectItem value="processing">Processing</SelectItem>
              <SelectItem value="dispatched">Dispatched</SelectItem>
              <SelectItem value="delivered">Delivered</SelectItem>
              <SelectItem value="access_granted">Access Granted</SelectItem>
              <SelectItem value="in_progress">In Progress</SelectItem>
              <SelectItem value="completed">Completed</SelectItem>
            </SelectContent>
          </Select>
        </div>

        {filteredOrders.length === 0 ? (
          <Card className="p-10 text-center border-dashed">
            <ShoppingBag className="w-10 h-10 mx-auto mb-2 text-muted-foreground/40" />
            <p className="text-sm text-muted-foreground">No orders found matching your filters.</p>
          </Card>
        ) : (
          <div className="space-y-3">
            {filteredOrders.map((item) => {
              const ord = item.marketplace_orders;
              const draft = trackingDraft[item.id] || {
                carrier: item.tracking_carrier || "",
                number: item.tracking_number || "",
              };
              const opts = getStatusesForType(item.fulfilment_type);
              return (
                <Card key={item.id} className="p-4 border-border/70 space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-xs font-mono text-muted-foreground">{ord?.order_number || item.id.slice(0, 8)}</span>
                        <Badge variant={ord?.payment_status === "paid" ? "default" : "secondary"} className="text-[10px]">
                          Payment: {ord?.payment_status || "pending"}
                        </Badge>
                        {item.escrow_status && (
                          <Badge
                            variant="outline"
                            className={`text-[10px] gap-1 ${
                              item.escrow_status === "released"
                                ? "border-emerald-500/40 text-emerald-600 bg-emerald-500/10"
                                : item.escrow_status === "frozen_dispute"
                                  ? "border-rose-500/40 text-rose-600 bg-rose-500/10"
                                  : item.escrow_status === "refunded"
                                    ? "border-slate-500/40 text-slate-600 bg-slate-500/10"
                                    : item.escrow_status === "release_scheduled"
                                      ? "border-blue-500/40 text-blue-600 bg-blue-500/10"
                                      : "border-amber-500/40 text-amber-600 bg-amber-500/10"
                            }`}
                          >
                            {item.escrow_status === "released" ? (
                              <ShieldCheck className="w-3 h-3" />
                            ) : item.escrow_status === "release_scheduled" ? (
                              <Clock className="w-3 h-3" />
                            ) : (
                              <Lock className="w-3 h-3" />
                            )}
                            {item.escrow_status === "held"
                              ? "Escrow Held"
                              : item.escrow_status === "release_scheduled"
                                ? `Auto-Release ${item.escrow_release_at ? new Date(item.escrow_release_at).toLocaleDateString() : "Scheduled"}`
                                : item.escrow_status === "released"
                                  ? "Escrow Released"
                                  : item.escrow_status === "frozen_dispute"
                                    ? "Dispute Frozen"
                                    : "Refunded"}
                          </Badge>
                        )}
                        <Badge variant="outline" className="text-[10px] capitalize">{item.fulfilment_type}</Badge>
                      </div>
                      <h4 className="font-bold text-sm mt-1">
                        {item.quantity}× {item.title_snapshot} {item.variant_name ? `(${item.variant_name})` : ""}
                      </h4>
                      <p className="text-xs text-muted-foreground">
                        Buyer: {item.buyer_name || "Customer"} · {new Date(item.created_at).toLocaleString()}
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="text-sm font-bold">₦{Number(item.line_total).toLocaleString()}</p>
                      <p className="text-[11px] text-emerald-500">Net: ₦{Number(item.seller_net_amount).toLocaleString()}</p>
                    </div>
                  </div>

                  {ord?.delivery_address && (
                    <p className="text-xs bg-muted/40 p-2.5 rounded-lg text-muted-foreground">
                      Delivery: {ord.delivery_address}, {ord.delivery_city}, {ord.delivery_state} · Phone: {ord.delivery_phone}
                    </p>
                  )}

                  {ord?.payment_status === "paid" && (
                    <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-border/60">
                      <Select
                        value={item.fulfilment_status}
                        onValueChange={async (nextStatus) => {
                          try {
                            await updateOrderItemFulfilment({
                              orderItemId: item.id,
                              fulfilmentStatus: nextStatus,
                              trackingCarrier: draft.carrier,
                              trackingNumber: draft.number,
                              legacyPurchaseId: item.legacy_purchase_id,
                            });
                            toast.success(`Order updated to ${nextStatus.replace(/_/g, " ")}`);
                            await onRefresh();
                          } catch (err: any) {
                            toast.error(err.message || "Update failed");
                          }
                        }}
                      >
                        <SelectTrigger className="w-44 h-8 text-xs"><SelectValue /></SelectTrigger>
                        <SelectContent>
                          {opts.map((st) => (
                            <SelectItem key={st} value={st}>{st.replace(/_/g, " ").toUpperCase()}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>

                      {item.fulfilment_type === "physical" && (
                        <>
                          <Input
                            placeholder="Courier / Carrier"
                            className="w-36 h-8 text-xs"
                            value={draft.carrier}
                            onChange={(e) => setTrackingDraft((prev) => ({ ...prev, [item.id]: { ...draft, carrier: e.target.value } }))}
                          />
                          <Input
                            placeholder="Tracking Number"
                            className="w-40 h-8 text-xs"
                            value={draft.number}
                            onChange={(e) => setTrackingDraft((prev) => ({ ...prev, [item.id]: { ...draft, number: e.target.value } }))}
                          />
                          <Button
                            size="sm"
                            variant="outline"
                            className="h-8 text-xs"
                            onClick={async () => {
                              await updateOrderItemFulfilment({
                                orderItemId: item.id,
                                fulfilmentStatus: item.fulfilment_status === "pending" ? "dispatched" : item.fulfilment_status,
                                trackingCarrier: draft.carrier,
                                trackingNumber: draft.number,
                                legacyPurchaseId: item.legacy_purchase_id,
                              });
                              toast.success("Tracking details saved");
                              await onRefresh();
                            }}
                          >
                            Save Tracking
                          </Button>
                        </>
                      )}
                    </div>
                  )}
                </Card>
              );
            })}
          </div>
        )}
      </div>
    );
  }

  // =========================================================================
  // CUSTOMERS
  // =========================================================================
  if (section === "customers") {
    return (
      <div className="space-y-5">
        <div>
          <h2 className="text-2xl font-bold">Customers</h2>
          <p className="text-sm text-muted-foreground">{customersList.length} verified buyer(s) from completed orders</p>
        </div>
        {customersList.length === 0 ? (
          <Card className="p-10 text-center text-sm text-muted-foreground">No completed customer orders yet.</Card>
        ) : (
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {customersList.map((c) => (
              <Card key={c.buyerId} className="p-4 space-y-1.5">
                <p className="font-bold text-sm">{c.name}</p>
                <p className="text-xs text-muted-foreground">{c.orders} order(s) · Last: {new Date(c.lastOrder).toLocaleDateString()}</p>
                <p className="text-sm font-semibold text-primary">Total Spend: ₦{c.totalSpent.toLocaleString()}</p>
              </Card>
            ))}
          </div>
        )}
      </div>
    );
  }

  // =========================================================================
  // MY STORE
  // =========================================================================
  if (section === "store") {
    return (
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-2xl font-bold">My Storefront Settings</h2>
            <p className="text-sm text-muted-foreground">Manage your public brand, logo, banner, policies and announcement.</p>
          </div>
          {store?.store_slug && (
            <Button variant="outline" size="sm" onClick={() => window.open(`/marketplace/store/${store.store_slug}`, "_blank")}>
              <ExternalLink className="w-3.5 h-3.5 mr-1.5" /> Preview Storefront
            </Button>
          )}
        </div>
        <Card className="p-5 sm:p-6 space-y-4">
          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <Label>Store Name</Label>
              <Input className="mt-1" value={stName} onChange={(e) => setStName(e.target.value)} />
            </div>
            <div>
              <Label>Store URL Slug</Label>
              <Input className="mt-1" value={stSlug} onChange={(e) => setStSlug(slugifyStoreName(e.target.value))} />
            </div>
          </div>
          <div>
            <Label>Tagline</Label>
            <Input className="mt-1" value={stTagline} onChange={(e) => setStTagline(e.target.value)} />
          </div>
          <div>
            <Label>Announcement Banner (Optional)</Label>
            <Input className="mt-1" placeholder="e.g. Same-day dispatch on orders before 2PM!" value={stAnnouncement} onChange={(e) => setStAnnouncement(e.target.value)} />
          </div>
          <div>
            <Label>Store Bio / Description</Label>
            <Textarea className="mt-1" rows={3} value={stDesc} onChange={(e) => setStDesc(e.target.value)} />
          </div>
          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <Label>Logo</Label>
              <div className="mt-1 flex items-center gap-3">
                {stLogo && <img src={stLogo} alt="" className="w-12 h-12 rounded-lg object-cover border" />}
                <Input type="file" accept="image/*" onChange={async (e) => { const f = e.target.files?.[0]; if (f) setStLogo(await uploadMarketplaceMedia(f, "store-logo")); }} />
              </div>
            </div>
            <div>
              <Label>Banner</Label>
              <div className="mt-1 flex items-center gap-3">
                {stBanner && <img src={stBanner} alt="" className="w-20 h-12 rounded-lg object-cover border" />}
                <Input type="file" accept="image/*" onChange={async (e) => { const f = e.target.files?.[0]; if (f) setStBanner(await uploadMarketplaceMedia(f, "store-banner")); }} />
              </div>
            </div>
            <div>
              <Label>Support Email</Label>
              <Input className="mt-1" value={stSupportEmail} onChange={(e) => setStSupportEmail(e.target.value)} />
            </div>
            <div>
              <Label>Support Phone</Label>
              <Input className="mt-1" value={stSupportPhone} onChange={(e) => setStSupportPhone(e.target.value)} />
            </div>
            <div>
              <Label>Shipping Policy</Label>
              <Input className="mt-1" value={stShipping} onChange={(e) => setStShipping(e.target.value)} />
            </div>
            <div>
              <Label>Returns Policy</Label>
              <Input className="mt-1" value={stReturns} onChange={(e) => setStReturns(e.target.value)} />
            </div>
          </div>
          <Button
            disabled={savingStore}
            onClick={async () => {
              setSavingStore(true);
              try {
                await upsertSellerStore(seller.id, {
                  store_name: stName.trim() || "My Store",
                  store_slug: stSlug.trim(),
                  tagline: stTagline.trim() || null,
                  description: stDesc.trim() || null,
                  announcement: stAnnouncement.trim() || null,
                  support_email: stSupportEmail.trim() || null,
                  support_phone: stSupportPhone.trim() || null,
                  logo_url: stLogo || null,
                  banner_url: stBanner || null,
                  policies: { shipping: stShipping.trim(), returns: stReturns.trim() },
                });
                toast.success("Storefront updated!");
                await onRefresh();
              } catch (err: any) {
                toast.error(err.message || "Update failed");
              } finally {
                setSavingStore(false);
              }
            }}
          >
            {savingStore ? <Loader2 className="w-4 h-4 mr-1.5 animate-spin" /> : null}
            Save Storefront Settings
          </Button>
        </Card>
      </div>
    );
  }

  // =========================================================================
  // PROMOTIONS
  // =========================================================================
  if (section === "promotions") {
    return (
      <div className="space-y-6">
        <div>
          <h2 className="text-2xl font-bold">Promotions & Discount Codes</h2>
          <p className="text-sm text-muted-foreground">Create store-wide discount codes verified automatically during customer checkout.</p>
        </div>
        <Card className="p-5 space-y-4">
          <h3 className="font-bold text-sm">Create Promo Code</h3>
          <div className="grid sm:grid-cols-5 gap-3 items-end">
            <div>
              <Label className="text-xs">Code *</Label>
              <Input className="mt-1 uppercase" placeholder="STEM15" value={promoCode} onChange={(e) => setPromoCode(e.target.value.toUpperCase())} />
            </div>
            <div>
              <Label className="text-xs">Title *</Label>
              <Input className="mt-1" placeholder="Exam Season Offer" value={promoTitle} onChange={(e) => setPromoTitle(e.target.value)} />
            </div>
            <div>
              <Label className="text-xs">Type</Label>
              <Select value={promoType} onValueChange={(v: any) => setPromoType(v)}>
                <SelectTrigger className="mt-1"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="percentage">Percentage (%)</SelectItem>
                  <SelectItem value="fixed">Fixed Amount (₦)</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label className="text-xs">Discount Value</Label>
              <Input type="number" min="1" className="mt-1" value={promoVal} onChange={(e) => setPromoVal(e.target.value)} />
            </div>
            <div>
              <Label className="text-xs">Min Order (₦)</Label>
              <Input type="number" min="0" className="mt-1" value={promoMin} onChange={(e) => setPromoMin(e.target.value)} />
            </div>
          </div>
          <Button
            size="sm"
            onClick={async () => {
              if (!promoCode.trim() || !promoTitle.trim()) {
                toast.error("Promo code and title are required");
                return;
              }
              const { error } = await db.from("marketplace_promotions").insert({
                seller_id: seller.id,
                user_id: seller.user_id,
                code: promoCode.trim().toUpperCase(),
                title: promoTitle.trim(),
                discount_type: promoType,
                discount_value: Number(promoVal || 10),
                min_order_amount: Number(promoMin || 0),
                is_active: true,
              });
              if (error) {
                toast.error(error.message);
                return;
              }
              toast.success("Promo code activated!");
              setPromoCode("");
              setPromoTitle("");
              await onRefresh();
            }}
          >
            <Tag className="w-3.5 h-3.5 mr-1.5" /> Launch Promotion
          </Button>
        </Card>

        <div className="space-y-2.5">
          {promotions.map((pr) => (
            <Card key={pr.id} className="p-4 flex items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <Badge className="font-mono">{pr.code}</Badge>
                  <span className="font-semibold text-sm">{pr.title}</span>
                  <Badge variant={pr.is_active ? "default" : "secondary"}>{pr.is_active ? "Active" : "Paused"}</Badge>
                </div>
                <p className="text-xs text-muted-foreground mt-1">
                  {pr.discount_type === "percentage" ? `${pr.discount_value}% off` : `₦${Number(pr.discount_value).toLocaleString()} off`} · Min order ₦{Number(pr.min_order_amount).toLocaleString()} · Used {pr.used_count} times
                </p>
              </div>
              <Button
                size="sm"
                variant="outline"
                onClick={async () => {
                  await db.from("marketplace_promotions").update({ is_active: !pr.is_active }).eq("id", pr.id);
                  await onRefresh();
                }}
              >
                {pr.is_active ? "Pause" : "Activate"}
              </Button>
            </Card>
          ))}
        </div>
      </div>
    );
  }

  // =========================================================================
  // FINANCES & PAYOUTS
  // =========================================================================
  if (section === "finances" || section === "payouts") {
    return (
      <div className="space-y-6">
        <div>
          <h2 className="text-2xl font-bold">{section === "finances" ? "Finances & Ledger" : "Payouts & Withdrawals"}</h2>
          <p className="text-sm text-muted-foreground">Protected wallet ledger backed by server-verified order settlements.</p>
        </div>

        <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
          {[
            { label: "Gross Sales", val: wallet?.total_gross_sales || 0 },
            { label: "Commission Paid", val: wallet?.total_commission_paid || 0 },
            { label: "Net Earned", val: wallet?.total_net_earned || 0 },
            { label: "Available Balance", val: wallet?.available_balance || 0 },
            { label: "Escrow Held (Pending Delivery)", val: wallet?.pending_balance || 0 },
          ].map((b) => (
            <Card key={b.label} className="p-4">
              <p className="text-[11px] text-muted-foreground">{b.label}</p>
              <p className="text-lg font-bold mt-1">₦{Number(b.val).toLocaleString()}</p>
            </Card>
          ))}
        </div>

        {section === "payouts" && (
          <Card className="p-5 space-y-4">
            <h3 className="font-bold text-sm">Request Withdrawal</h3>
            <p className="text-xs text-muted-foreground">
              Destination Bank: <strong>{seller.bank_name || "Unset"}</strong> · ****{(seller.account_number || "").slice(-4)} ({seller.account_holder_name || "—"}) · Minimum withdrawal: ₦2,000
            </p>
            <div className="flex flex-wrap gap-3">
              <Input
                type="number"
                min="2000"
                placeholder="Amount in NGN (₦)"
                className="max-w-xs"
                value={payoutAmount}
                onChange={(e) => setPayoutAmount(e.target.value)}
              />
              <Button
                disabled={requestingPayout}
                onClick={async () => {
                  const amt = Number(payoutAmount);
                  if (!Number.isFinite(amt) || amt < 2000) {
                    toast.error("Enter an amount of at least ₦2,000");
                    return;
                  }
                  setRequestingPayout(true);
                  try {
                    const { error } = await db.rpc("request_seller_payout", { p_amount: amt });
                    if (error) throw error;
                    toast.success("Payout request submitted cleanly!");
                    setPayoutAmount("");
                    await onRefresh();
                  } catch (err: any) {
                    toast.error(err.message || "Payout request failed");
                  } finally {
                    setRequestingPayout(false);
                  }
                }}
              >
                {requestingPayout ? <Loader2 className="w-4 h-4 mr-1.5 animate-spin" /> : null}
                Request Payout
              </Button>
            </div>
          </Card>
        )}

        <Card className="p-5 space-y-3">
          <h3 className="font-bold text-sm">{section === "payouts" ? "Payout History" : "Transaction Ledger"}</h3>
          {section === "payouts" ? (
            payouts.length === 0 ? (
              <p className="text-xs text-muted-foreground py-4">No payout requests yet.</p>
            ) : (
              <div className="space-y-2">
                {payouts.map((p) => (
                  <div key={p.id} className="p-3 rounded-lg border border-border/70 flex flex-wrap justify-between gap-2 text-xs">
                    <div>
                      <p className="font-semibold">{p.payout_reference} · ₦{Number(p.amount).toLocaleString()}</p>
                      <p className="text-muted-foreground">{p.bank_name} (****{p.account_number.slice(-4)}) · {new Date(p.created_at).toLocaleString()}</p>
                      {p.admin_notes && <p className="text-primary mt-0.5">{p.admin_notes}</p>}
                    </div>
                    <Badge variant={p.status === "paid" ? "default" : p.status === "rejected" || p.status === "failed" ? "destructive" : "secondary"}>
                      {p.status.toUpperCase()}
                    </Badge>
                  </div>
                ))}
              </div>
            )
          ) : ledger.length === 0 ? (
            <p className="text-xs text-muted-foreground py-4">No financial ledger entries yet.</p>
          ) : (
            <div className="space-y-2">
              {ledger.map((l) => (
                <div key={l.id} className="p-3 rounded-lg border border-border/70 flex flex-wrap justify-between gap-2 text-xs">
                  <div>
                    <p className="font-semibold">{l.description}</p>
                    <p className="text-muted-foreground">Ref: {l.reference} · {new Date(l.created_at).toLocaleString()}</p>
                  </div>
                  <div className="text-right">
                    <p className={`font-bold ${l.direction === "credit" ? "text-emerald-500" : "text-amber-500"}`}>
                      {l.direction === "credit" ? "+" : "-"}₦{Number(l.net_amount).toLocaleString()}
                    </p>
                    {Number(l.fee_amount) > 0 && <p className="text-[10px] text-muted-foreground">Fee: ₦{Number(l.fee_amount).toLocaleString()}</p>}
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>
    );
  }

  // =========================================================================
  // ANALYTICS
  // =========================================================================
  if (section === "analytics") {
    const productStats = products
      .map((p) => {
        const items = paidOrders.filter((o) => o.product_id === p.id);
        const rev = items.reduce((s, o) => s + Number(o.line_total || 0), 0);
        return { ...p, salesCount: items.reduce((s, o) => s + (o.quantity || 1), 0), salesRevenue: rev };
      })
      .sort((a, b) => b.salesRevenue - a.salesRevenue);

    return (
      <div className="space-y-6">
        <div>
          <h2 className="text-2xl font-bold">Store Performance & Analytics</h2>
          <p className="text-sm text-muted-foreground">Conversion: {conversionRate}% · Store Views: {store?.views_count || 0}</p>
        </div>
        <Card className="p-5">
          <h3 className="font-bold text-sm mb-3">Top Performing Products</h3>
          <div className="space-y-2.5">
            {productStats.slice(0, 10).map((p) => (
              <div key={p.id} className="p-3 rounded-lg bg-muted/30 flex items-center justify-between text-xs">
                <div>
                  <p className="font-semibold">{p.title}</p>
                  <p className="text-muted-foreground">{p.views_count || 0} views · {p.salesCount} units sold · ⭐ {p.rating_average || 0}</p>
                </div>
                <span className="font-bold text-primary">₦{p.salesRevenue.toLocaleString()}</span>
              </div>
            ))}
          </div>
        </Card>
      </div>
    );
  }

  // =========================================================================
  // REVIEWS & RATINGS
  // =========================================================================
  if (section === "reviews") {
    return (
      <div className="space-y-5">
        <div>
          <h2 className="text-2xl font-bold">Customer Reviews & Ratings</h2>
          <p className="text-sm text-muted-foreground">{reviews.length} customer review(s) across your catalogue</p>
        </div>
        {reviews.length === 0 ? (
          <Card className="p-10 text-center text-sm text-muted-foreground">
            <Star className="w-8 h-8 mx-auto mb-2 opacity-30" /> No product reviews received yet.
          </Card>
        ) : (
          <div className="space-y-3">
            {reviews.map((rev) => (
              <Card key={rev.id} className="p-4 space-y-2">
                <div className="flex items-center justify-between">
                  <p className="font-semibold text-sm">{rev.product_title || "Product"} · {"⭐".repeat(rev.rating)}</p>
                  <span className="text-xs text-muted-foreground">{new Date(rev.created_at).toLocaleDateString()}</span>
                </div>
                <p className="text-xs text-muted-foreground">{rev.comment}</p>
                {rev.seller_reply ? (
                  <p className="text-xs bg-primary/5 p-2 rounded border-l-2 border-primary">
                    <strong>Your Reply:</strong> {rev.seller_reply}
                  </p>
                ) : (
                  <div className="flex gap-2 pt-1">
                    <Input
                      placeholder="Write a helpful reply..."
                      className="h-8 text-xs"
                      value={replyDraft[rev.id] || ""}
                      onChange={(e) => setReplyDraft((prev) => ({ ...prev, [rev.id]: e.target.value }))}
                    />
                    <Button
                      size="sm"
                      onClick={async () => {
                        const txt = (replyDraft[rev.id] || "").trim();
                        if (!txt) return;
                        await db.from("product_reviews").update({ seller_reply: txt, seller_replied_at: new Date().toISOString() }).eq("id", rev.id);
                        toast.success("Reply posted");
                        await onRefresh();
                      }}
                    >
                      Reply
                    </Button>
                  </div>
                )}
              </Card>
            ))}
          </div>
        )}
      </div>
    );
  }

  // =========================================================================
  // MESSAGES
  // =========================================================================
  if (section === "messages") {
    const ordersWithLegacy = orderItems.filter((o) => o.legacy_purchase_id);
    const loadThread = async (purchaseId: string) => {
      setActiveChatPurchaseId(purchaseId);
      const { data } = await supabase
        .from("order_messages")
        .select("*")
        .eq("purchase_id", purchaseId)
        .order("created_at", { ascending: true });
      setChatMsgs(data || []);
    };

    return (
      <div className="space-y-5">
        <div>
          <h2 className="text-2xl font-bold">Order Messages</h2>
          <p className="text-sm text-muted-foreground">Communicate directly with customers regarding active orders.</p>
        </div>
        <div className="grid md:grid-cols-3 gap-4">
          <Card className="p-3 space-y-1.5 max-h-[450px] overflow-y-auto">
            {ordersWithLegacy.length === 0 ? (
              <p className="text-xs text-muted-foreground p-4 text-center">No order threads yet.</p>
            ) : (
              ordersWithLegacy.map((o) => (
                <button
                  key={o.id}
                  type="button"
                  onClick={() => loadThread(o.legacy_purchase_id)}
                  className={`w-full text-left p-2.5 rounded-lg text-xs border transition-colors ${
                    activeChatPurchaseId === o.legacy_purchase_id ? "bg-primary/10 border-primary/30" : "border-border/50 hover:bg-muted/50"
                  }`}
                >
                  <p className="font-semibold truncate">{o.title_snapshot}</p>
                  <p className="text-[11px] text-muted-foreground">{o.buyer_name || "Buyer"}</p>
                </button>
              ))
            )}
          </Card>

          <Card className="md:col-span-2 p-4 flex flex-col min-h-[380px]">
            {!activeChatPurchaseId ? (
              <div className="flex-1 flex items-center justify-center text-xs text-muted-foreground">
                <MessageSquare className="w-5 h-5 mr-2 opacity-40" /> Select an order thread to view messages.
              </div>
            ) : (
              <>
                <div className="flex-1 overflow-y-auto space-y-2 mb-3 max-h-[300px]">
                  {chatMsgs.map((m) => (
                    <div
                      key={m.id}
                      className={`p-2.5 rounded-lg text-xs max-w-[80%] ${
                        m.sender_id === seller.user_id ? "ml-auto bg-primary text-primary-foreground" : "bg-muted"
                      }`}
                    >
                      {m.message}
                    </div>
                  ))}
                </div>
                <div className="flex gap-2">
                  <Input placeholder="Reply to buyer..." value={chatText} onChange={(e) => setChatText(e.target.value)} />
                  <Button
                    size="sm"
                    onClick={async () => {
                      if (!chatText.trim()) return;
                      await supabase.from("order_messages").insert({
                        purchase_id: activeChatPurchaseId,
                        sender_id: seller.user_id,
                        message: chatText.trim(),
                      });
                      setChatText("");
                      await loadThread(activeChatPurchaseId);
                    }}
                  >
                    <Send className="w-3.5 h-3.5" />
                  </Button>
                </div>
              </>
            )}
          </Card>
        </div>
      </div>
    );
  }

  // =========================================================================
  // SUPPORT & DISPUTES
  // =========================================================================
  if (section === "support") {
    return (
      <div className="space-y-6">
        <div>
          <h2 className="text-2xl font-bold">Seller Support & Dispute Centre</h2>
          <p className="text-sm text-muted-foreground">Respond to buyer cases or raise a marketplace support ticket.</p>
        </div>
        <Card className="p-5 space-y-3">
          <h3 className="font-bold text-sm">Open Support Ticket</h3>
          <Input placeholder="Subject" value={dispSubject} onChange={(e) => setDispSubject(e.target.value)} />
          <Textarea placeholder="Describe the issue..." rows={3} value={dispDesc} onChange={(e) => setDispDesc(e.target.value)} />
          <Button
            size="sm"
            onClick={async () => {
              if (!dispSubject.trim() || !dispDesc.trim()) return;
              const caseNum = `CASE-${Date.now().toString(36).toUpperCase()}`;
              await db.from("marketplace_disputes").insert({
                case_number: caseNum,
                reporter_id: seller.user_id,
                reporter_role: "seller",
                seller_user_id: seller.user_id,
                category: "other",
                subject: dispSubject.trim(),
                description: dispDesc.trim(),
                status: "open",
              });
              toast.success(`Support case ${caseNum} opened`);
              setDispSubject("");
              setDispDesc("");
              await onRefresh();
            }}
          >
            <LifeBuoy className="w-3.5 h-3.5 mr-1.5" /> Submit Ticket
          </Button>
        </Card>
        <div className="space-y-2">
          {disputes.map((d) => (
            <Card key={d.id} className="p-4 text-xs flex justify-between gap-2">
              <div>
                <p className="font-bold">{d.case_number} · {d.subject}</p>
                <p className="text-muted-foreground mt-0.5">{d.description}</p>
                {d.resolution_notes && <p className="text-emerald-500 mt-1">Resolution: {d.resolution_notes}</p>}
              </div>
              <Badge variant="outline">{d.status}</Badge>
            </Card>
          ))}
        </div>
      </div>
    );
  }

  // =========================================================================
  // COMPLIANCE & SETTINGS
  // =========================================================================
  if (section === "compliance") {
    return (
      <div className="space-y-5">
        <h2 className="text-2xl font-bold">Documents & Compliance</h2>
        <Card className="p-5 space-y-2 text-xs">
          <p className="font-bold text-sm flex items-center gap-2"><ShieldCheck className="w-4 h-4 text-primary" /> Verification Summary</p>
          <p>Seller Status: <Badge>{seller.application_status.toUpperCase()}</Badge></p>
          <p>KYC Identity: {kyc ? `${kyc.id_type} (${kyc.nin_masked}) — ${kyc.verification_status}` : "Not verified"}</p>
          <p>Agreements Accepted: {seller.agreements_accepted ? `Yes (${seller.agreements_version})` : "No"}</p>
          <p>Private Documents Stored: {documents.length}</p>
        </Card>
      </div>
    );
  }

  // SETTINGS
  return (
    <div className="space-y-5">
      <h2 className="text-2xl font-bold">Seller Account & Bank Settings</h2>
      <Card className="p-5 space-y-4">
        <div className="grid sm:grid-cols-2 gap-4">
          <div>
            <Label>Contact Phone</Label>
            <Input className="mt-1" value={phoneEdit} onChange={(e) => setPhoneEdit(e.target.value)} />
          </div>
          <div>
            <Label>Bank Name</Label>
            <Select
              value={bankCodeEdit}
              onValueChange={(code) => {
                setBankCodeEdit(code);
                const b = NIGERIAN_BANKS.find((x) => x.code === code);
                if (b) setBankNameEdit(b.name);
              }}
            >
              <SelectTrigger className="mt-1"><SelectValue placeholder="Choose bank" /></SelectTrigger>
              <SelectContent>
                {NIGERIAN_BANKS.map((b) => <SelectItem key={b.code} value={b.code}>{b.name}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label>10-Digit Account Number</Label>
            <Input className="mt-1" maxLength={10} value={acctNumEdit} onChange={(e) => setAcctNumEdit(e.target.value.replace(/\D/g, ""))} />
          </div>
          <div>
            <Label>Account Holder Name</Label>
            <Input className="mt-1" value={acctHolderEdit} onChange={(e) => setAcctHolderEdit(e.target.value)} />
          </div>
        </div>
        <div className="flex gap-2">
          <Button
            onClick={async () => {
              await upsertSellerProfileDraft({
                phone: phoneEdit.trim() || null,
                bank_code: bankCodeEdit || null,
                bank_name: bankNameEdit || null,
                account_number: acctNumEdit.trim() || null,
                account_holder_name: acctHolderEdit.trim() || null,
              });
              toast.success("Account settings saved");
              await onRefresh();
            }}
          >
            <Settings className="w-4 h-4 mr-1.5" /> Save Settings
          </Button>
          <Button
            variant="outline"
            onClick={async () => {
              if (!bankCodeEdit || !/^\d{10}$/.test(acctNumEdit)) return toast.error("Enter bank & 10-digit NUBAN");
              const res = await invokeKycVerify({
                action: "verify_bank_account",
                bankCode: bankCodeEdit,
                bankName: bankNameEdit,
                accountNumber: acctNumEdit,
                accountHolderName: acctHolderEdit,
              });
              if (res?.account_holder_name) setAcctHolderEdit(res.account_holder_name);
              toast.info(res?.message || (res?.bank_verified ? "Bank verified!" : "Saved for manual check"));
            }}
          >
            Verify Bank
          </Button>
        </div>
      </Card>
    </div>
  );
}
