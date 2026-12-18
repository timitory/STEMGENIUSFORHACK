import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Truck, Package, CheckCircle2, XCircle, Clock, ShieldCheck, KeyRound,
  Phone, Plus, Trash2, MapPin, RotateCcw, AlertTriangle, Loader2, Lock
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "sonner";
import {
  DeliveryZone,
  NIGERIAN_STATES,
  SellerDeliverySettings,
  SellerProfile,
  fetchSellerDeliveryConfig,
  invokeDeliveryOp,
  saveSellerDeliveryConfig,
  updateDeliveryFulfilmentStage,
  uploadMarketplaceMedia,
  verifyDeliveryCode,
} from "@/lib/marketplaceService";
import { OrderCallDialog, OrderCallTarget } from "@/components/marketplace/OrderCallDialog";

const db = supabase as any;

interface SellerFulfilmentManagerProps {
  mode: "orders" | "delivery_settings";
  seller: SellerProfile;
  orderItems: any[];
  onRefresh: () => Promise<void>;
}

const DEFAULT_SETTINGS: SellerDeliverySettings = {
  seller_arranged_enabled: true,
  platform_logistics_enabled: false,
  self_pickup_enabled: false,
  express_enabled: false,
  scheduled_enabled: false,
  base_delivery_fee: 1500,
  express_surcharge: 1500,
  free_delivery_threshold: null,
  preparation_hours: 24,
  standard_eta_days: "2-4 business days",
  express_eta_days: "Same day - 24 hours",
  pickup_location: "",
  pickup_instructions: "",
  pickup_hours: "Mon - Sat, 9:00 AM - 5:00 PM",
  operating_days: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat"],
  food_cutoff_hour: 18,
};

export function SellerFulfilmentManager({ mode, seller, orderItems, onRefresh }: SellerFulfilmentManagerProps) {
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [methodFilter, setMethodFilter] = useState("all");

  // Dispatch / Fulfilment Modal
  const [dispatchTarget, setDispatchTarget] = useState<any | null>(null);
  const [nextStage, setNextStage] = useState("processing");
  const [carrier, setCarrier] = useState("");
  const [trackingNo, setTrackingNo] = useState("");
  const [trackingUrl, setTrackingUrl] = useState("");
  const [riderName, setRiderName] = useState("");
  const [riderPhone, setRiderPhone] = useState("");
  const [stageNotes, setStageNotes] = useState("");
  const [evidenceUrl, setEvidenceUrl] = useState("");
  const [savingStage, setSavingStage] = useState(false);

  // Reject Order Modal
  const [rejectTarget, setRejectTarget] = useState<any | null>(null);
  const [rejectReason, setRejectReason] = useState("");

  // OTP Verification Modal
  const [otpTarget, setOtpTarget] = useState<any | null>(null);
  const [otpCodeInput, setOtpCodeInput] = useState("");
  const [verifyingOtp, setVerifyingOtp] = useState(false);

  // Masked Call Dialog + Realtime Incoming Buyer Call Listener
  const [callOpen, setCallOpen] = useState(false);
  const [callTarget, setCallTarget] = useState<OrderCallTarget | null>(null);
  const [incomingCall, setIncomingCall] = useState<any | null>(null);

  // Return Requests for this Seller
  const [returns, setReturns] = useState<any[]>([]);

  // Delivery Settings & Zones
  const [delivSettings, setDelivSettings] = useState<SellerDeliverySettings>(DEFAULT_SETTINGS);
  const [zones, setZones] = useState<DeliveryZone[]>([]);
  const [savingSettings, setSavingSettings] = useState(false);
  const [newZone, setNewZone] = useState({
    zone_name: "",
    state: "Lagos",
    lga_or_city: "",
    base_fee: "1500",
    per_kg_fee: "0",
    express_fee: "3000",
    min_days: "1",
    max_days: "3",
  });

  const loadExtras = useCallback(async () => {
    const [{ settings, zones: z }, retRes] = await Promise.all([
      fetchSellerDeliveryConfig(seller.user_id),
      db.from("return_requests").select("*").eq("seller_user_id", seller.user_id).order("created_at", { ascending: false }),
    ]);
    if (settings) setDelivSettings(settings);
    setZones(z);
    setReturns(retRes.data || []);
  }, [seller.user_id]);

  useEffect(() => {
    loadExtras();
  }, [loadExtras]);

  // Realtime listener for incoming privacy-masked calls from buyers
  useEffect(() => {
    const ch = supabase
      .channel(`seller-incoming-calls-${seller.user_id}`)
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "marketplace_call_sessions", filter: `seller_user_id=eq.${seller.user_id}` },
        (payload) => {
          const row = payload.new as any;
          if (row.caller_id !== seller.user_id && row.status === "ringing") {
            setIncomingCall(row);
          }
        }
      )
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "marketplace_call_sessions", filter: `seller_user_id=eq.${seller.user_id}` },
        (payload) => {
          const row = payload.new as any;
          if (["ended", "declined", "missed"].includes(row.status)) {
            setIncomingCall((cur: any) => (cur?.id === row.id ? null : cur));
          }
        }
      )
      .subscribe();
    return () => {
      supabase.removeChannel(ch);
    };
  }, [seller.user_id]);

  const paidOrders = useMemo(() => orderItems.filter((o) => o.marketplace_orders?.payment_status === "paid"), [orderItems]);

  const metrics = useMemo(() => {
    const total = paidOrders.length;
    const awaiting = paidOrders.filter((o) => ["pending", "awaiting_seller_confirmation"].includes(o.fulfilment_status)).length;
    const inProgress = paidOrders.filter((o) => ["accepted", "processing", "ready_for_dispatch", "awaiting_pickup", "assigned_to_rider", "picked_up", "dispatched", "shipped", "in_transit", "out_for_delivery"].includes(o.fulfilment_status)).length;
    const completed = paidOrders.filter((o) => ["delivered", "delivery_confirmed", "completed", "access_granted"].includes(o.fulfilment_status)).length;
    const failed = paidOrders.filter((o) => ["delivery_failed", "rejected", "cancelled"].includes(o.fulfilment_status)).length;
    const successRate = total > 0 ? Math.round((completed / total) * 100) : 100;
    return { total, awaiting, inProgress, completed, failed, successRate };
  }, [paidOrders]);

  const filteredOrders = useMemo(() => {
    const q = search.trim().toLowerCase();
    return orderItems.filter((o) => {
      if (statusFilter !== "all" && o.fulfilment_status !== statusFilter) return false;
      if (methodFilter !== "all" && (o.delivery_method || "seller_arranged") !== methodFilter) return false;
      if (q) {
        const hay = `${o.title_snapshot} ${o.marketplace_orders?.order_number || ""} ${o.buyer_name || ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [orderItems, statusFilter, methodFilter, search]);

  const openManageDrawer = (item: any) => {
    setDispatchTarget(item);
    setNextStage(
      item.fulfilment_status === "awaiting_seller_confirmation" || item.fulfilment_status === "pending"
        ? "accepted"
        : item.fulfilment_status
    );
    setCarrier(item.tracking_carrier || "");
    setTrackingNo(item.tracking_number || "");
    setTrackingUrl(item.tracking_url || "");
    setRiderName(item.rider_name || "");
    setRiderPhone(item.rider_phone || "");
    setEvidenceUrl(item.dispatch_evidence_url || "");
    setStageNotes("");
  };

  const handleSaveStage = async () => {
    if (!dispatchTarget) return;
    setSavingStage(true);
    try {
      await updateDeliveryFulfilmentStage({
        orderItemId: dispatchTarget.id,
        fulfilmentStatus: nextStage,
        notes: stageNotes.trim() || undefined,
        trackingCarrier: carrier.trim() || undefined,
        trackingNumber: trackingNo.trim() || undefined,
        trackingUrl: trackingUrl.trim() || undefined,
        riderName: riderName.trim() || undefined,
        riderPhone: riderPhone.trim() || undefined,
        dispatchEvidenceUrl: evidenceUrl || undefined,
      });
      toast.success(`Updated order to ${nextStage.replace(/_/g, " ")}`);
      setDispatchTarget(null);
      await onRefresh();
    } catch (err: any) {
      toast.error(err.message || "Update failed");
    } finally {
      setSavingStage(false);
    }
  };

  // =========================================================================
  // DELIVERY SETTINGS & ZONES MODE
  // =========================================================================
  if (mode === "delivery_settings") {
    return (
      <div className="space-y-6">
        <div>
          <h2 className="text-2xl font-bold">Delivery &amp; Fulfilment Settings</h2>
          <p className="text-sm text-muted-foreground">
            Configure Seller-Arranged zones, Express rates, Free Delivery thresholds, and Self-Pickup locations.
          </p>
        </div>

        <Card className="p-5 sm:p-6 space-y-5">
          <h3 className="font-bold text-sm">Supported Fulfilment Methods</h3>
          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
            <label className="p-3 rounded-xl border border-border flex items-center justify-between gap-2 cursor-pointer">
              <div><p className="font-semibold">Seller-Arranged</p><p className="text-muted-foreground">Your own rider / courier</p></div>
              <Switch checked={delivSettings.seller_arranged_enabled} onCheckedChange={(v) => setDelivSettings({ ...delivSettings, seller_arranged_enabled: v })} />
            </label>
            <label className="p-3 rounded-xl border border-border flex items-center justify-between gap-2 cursor-pointer">
              <div><p className="font-semibold">STEM Genius Logistics</p><p className="text-muted-foreground">Approved courier partners</p></div>
              <Switch checked={delivSettings.platform_logistics_enabled} onCheckedChange={(v) => setDelivSettings({ ...delivSettings, platform_logistics_enabled: v })} />
            </label>
            <label className="p-3 rounded-xl border border-border flex items-center justify-between gap-2 cursor-pointer">
              <div><p className="font-semibold">Self-Pickup</p><p className="text-muted-foreground">Verify with buyer OTP</p></div>
              <Switch checked={delivSettings.self_pickup_enabled} onCheckedChange={(v) => setDelivSettings({ ...delivSettings, self_pickup_enabled: v })} />
            </label>
            <label className="p-3 rounded-xl border border-border flex items-center justify-between gap-2 cursor-pointer">
              <div><p className="font-semibold">Express Delivery</p><p className="text-muted-foreground">Same-day / 24h option</p></div>
              <Switch checked={delivSettings.express_enabled} onCheckedChange={(v) => setDelivSettings({ ...delivSettings, express_enabled: v })} />
            </label>
          </div>

          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
            <div>
              <Label>Base Delivery Fee (₦)</Label>
              <Input type="number" className="mt-1" value={delivSettings.base_delivery_fee} onChange={(e) => setDelivSettings({ ...delivSettings, base_delivery_fee: Number(e.target.value) })} />
            </div>
            <div>
              <Label>Express Surcharge (₦)</Label>
              <Input type="number" className="mt-1" value={delivSettings.express_surcharge} onChange={(e) => setDelivSettings({ ...delivSettings, express_surcharge: Number(e.target.value) })} />
            </div>
            <div>
              <Label>Free Delivery Above (₦)</Label>
              <Input type="number" placeholder="Optional" className="mt-1" value={delivSettings.free_delivery_threshold ?? ""} onChange={(e) => setDelivSettings({ ...delivSettings, free_delivery_threshold: e.target.value ? Number(e.target.value) : null })} />
            </div>
            <div>
              <Label>Prep / Handling Time (Hrs)</Label>
              <Input type="number" className="mt-1" value={delivSettings.preparation_hours} onChange={(e) => setDelivSettings({ ...delivSettings, preparation_hours: Number(e.target.value) })} />
            </div>
            <div>
              <Label>Standard ETA Text</Label>
              <Input className="mt-1" value={delivSettings.standard_eta_days} onChange={(e) => setDelivSettings({ ...delivSettings, standard_eta_days: e.target.value })} />
            </div>
            <div>
              <Label>Express ETA Text</Label>
              <Input className="mt-1" value={delivSettings.express_eta_days} onChange={(e) => setDelivSettings({ ...delivSettings, express_eta_days: e.target.value })} />
            </div>
            <div>
              <Label>Food Order Cutoff Hour (0-23)</Label>
              <Input type="number" min="0" max="23" className="mt-1" value={delivSettings.food_cutoff_hour ?? 18} onChange={(e) => setDelivSettings({ ...delivSettings, food_cutoff_hour: Number(e.target.value) })} />
            </div>
          </div>

          {delivSettings.self_pickup_enabled && (
            <div className="grid sm:grid-cols-3 gap-4 p-4 rounded-xl border border-emerald-500/30 bg-emerald-500/5 text-xs">
              <div>
                <Label>Pickup Address *</Label>
                <Input className="mt-1" placeholder="Shop 4, Student Union Building..." value={delivSettings.pickup_location || ""} onChange={(e) => setDelivSettings({ ...delivSettings, pickup_location: e.target.value })} />
              </div>
              <div>
                <Label>Operating Hours</Label>
                <Input className="mt-1" value={delivSettings.pickup_hours || ""} onChange={(e) => setDelivSettings({ ...delivSettings, pickup_hours: e.target.value })} />
              </div>
              <div>
                <Label>Pickup Instructions</Label>
                <Input className="mt-1" value={delivSettings.pickup_instructions || ""} onChange={(e) => setDelivSettings({ ...delivSettings, pickup_instructions: e.target.value })} />
              </div>
            </div>
          )}

          <Button
            disabled={savingSettings}
            onClick={async () => {
              setSavingSettings(true);
              try {
                await saveSellerDeliveryConfig(seller.id, seller.user_id, delivSettings);
                toast.success("Delivery & Pickup configuration saved!");
                await loadExtras();
              } catch (err: any) {
                toast.error(err.message || "Save failed");
              } finally {
                setSavingSettings(false);
              }
            }}
          >
            {savingSettings ? "Saving..." : "Save Delivery Configuration"}
          </Button>
        </Card>

        {/* Destination Zones */}
        <Card className="p-5 sm:p-6 space-y-4">
          <h3 className="font-bold text-sm">Destination Delivery Zones (By Nigerian State)</h3>
          <div className="grid sm:grid-cols-6 gap-2 items-end text-xs">
            <div>
              <Label>Zone Name *</Label>
              <Input className="mt-1" placeholder="Lagos Mainland" value={newZone.zone_name} onChange={(e) => setNewZone({ ...newZone, zone_name: e.target.value })} />
            </div>
            <div>
              <Label>State *</Label>
              <Select value={newZone.state} onValueChange={(s) => setNewZone({ ...newZone, state: s })}>
                <SelectTrigger className="mt-1"><SelectValue /></SelectTrigger>
                <SelectContent>{NIGERIAN_STATES.map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div>
              <Label>Base Fee (₦)</Label>
              <Input type="number" className="mt-1" value={newZone.base_fee} onChange={(e) => setNewZone({ ...newZone, base_fee: e.target.value })} />
            </div>
            <div>
              <Label>Express Fee (₦)</Label>
              <Input type="number" className="mt-1" value={newZone.express_fee} onChange={(e) => setNewZone({ ...newZone, express_fee: e.target.value })} />
            </div>
            <div>
              <Label>Max Days</Label>
              <Input type="number" className="mt-1" value={newZone.max_days} onChange={(e) => setNewZone({ ...newZone, max_days: e.target.value })} />
            </div>
            <Button
              size="sm"
              onClick={async () => {
                if (!newZone.zone_name.trim()) return toast.error("Zone name required");
                const { error } = await db.from("delivery_zones").insert({
                  seller_id: seller.id,
                  user_id: seller.user_id,
                  zone_name: newZone.zone_name.trim(),
                  state: newZone.state,
                  base_fee: Number(newZone.base_fee || 0),
                  per_kg_fee: Number(newZone.per_kg_fee || 0),
                  express_fee: newZone.express_fee ? Number(newZone.express_fee) : null,
                  min_days: 1,
                  max_days: Number(newZone.max_days || 3),
                });
                if (error) return toast.error(error.message);
                toast.success("Delivery zone added");
                setNewZone({ ...newZone, zone_name: "" });
                await loadExtras();
              }}
            >
              <Plus className="w-3.5 h-3.5 mr-1" /> Add Zone
            </Button>
          </div>

          <div className="space-y-2">
            {zones.map((z) => (
              <div key={z.id} className="p-3 rounded-lg border border-border/70 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div>
                  <span className="font-bold">{z.zone_name}</span> · <Badge variant="outline">{z.state}</Badge> · Standard ₦{Number(z.base_fee).toLocaleString()} {z.express_fee != null ? `· Express ₦${Number(z.express_fee).toLocaleString()}` : ""} · ETA {z.min_days}-{z.max_days} days
                </div>
                <Button
                  size="sm"
                  variant="ghost"
                  className="text-destructive"
                  onClick={async () => {
                    await db.from("delivery_zones").delete().eq("id", z.id);
                    await loadExtras();
                  }}
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </Button>
              </div>
            ))}
          </div>
        </Card>
      </div>
    );
  }

  // =========================================================================
  // ORDERS & FULFILMENT WORKSPACE
  // =========================================================================
  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-2xl font-bold">Orders &amp; Fulfilment</h2>
        <p className="text-sm text-muted-foreground">Accept orders, dispatch riders, verify buyer OTPs, respond to returns &amp; place privacy-masked buyer calls.</p>
      </div>

      {/* Live Incoming Call Alert from Buyer */}
      {incomingCall && (
        <Card className="p-4 border-emerald-500 bg-emerald-500/10 flex flex-wrap items-center justify-between gap-3 animate-pulse">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-full bg-emerald-500 text-white flex items-center justify-center"><Phone className="w-4 h-4" /></div>
            <div>
              <p className="font-bold text-sm">Incoming Order Call from Verified Buyer</p>
              <p className="text-xs text-muted-foreground">Product: <strong>{incomingCall.product_title}</strong> ({incomingCall.order_number || "Order"}) · Contacts hidden</p>
            </div>
          </div>
          <div className="flex gap-2">
            <Button
              size="sm"
              onClick={() => {
                setCallTarget({
                  orderItemId: incomingCall.order_item_id,
                  orderId: incomingCall.order_id,
                  productId: incomingCall.product_id,
                  productTitle: incomingCall.product_title,
                  orderNumber: incomingCall.order_number,
                  buyerId: incomingCall.buyer_id,
                  sellerUserId: incomingCall.seller_user_id,
                  callerRole: "seller",
                  maskedCounterpartyLabel: `Verified Buyer (${incomingCall.order_number || "Order"})`,
                  existingSessionId: incomingCall.id,
                  isIncoming: true,
                });
                setIncomingCall(null);
                setCallOpen(true);
              }}
            >
              Answer Masked Call
            </Button>
            <Button
              size="sm"
              variant="destructive"
              onClick={async () => {
                await db.from("marketplace_call_sessions").update({ status: "declined", ended_at: new Date().toISOString() }).eq("id", incomingCall.id);
                setIncomingCall(null);
              }}
            >
              Decline
            </Button>
          </div>
        </Card>
      )}

      {/* Fulfilment KPIs */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
        <Card className="p-3.5"><p className="text-[11px] text-muted-foreground">Paid Orders</p><p className="text-xl font-bold">{metrics.total}</p></Card>
        <Card className="p-3.5"><p className="text-[11px] text-muted-foreground">Awaiting Acceptance</p><p className="text-xl font-bold text-amber-500">{metrics.awaiting}</p></Card>
        <Card className="p-3.5"><p className="text-[11px] text-muted-foreground">In Fulfilment / Transit</p><p className="text-xl font-bold text-blue-500">{metrics.inProgress}</p></Card>
        <Card className="p-3.5"><p className="text-[11px] text-muted-foreground">Delivered / Completed</p><p className="text-xl font-bold text-emerald-600">{metrics.completed}</p></Card>
        <Card className="p-3.5"><p className="text-[11px] text-muted-foreground">Fulfilment Success Rate</p><p className="text-xl font-bold">{metrics.successRate}%</p></Card>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap gap-2.5">
        <Input placeholder="Search order #, product or buyer..." className="max-w-xs h-9 text-xs" value={search} onChange={(e) => setSearch(e.target.value)} />
        <Select value={statusFilter} onValueChange={setStatusFilter}>
          <SelectTrigger className="w-48 h-9 text-xs"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Fulfilment States</SelectItem>
            <SelectItem value="awaiting_seller_confirmation">Awaiting Acceptance</SelectItem>
            <SelectItem value="accepted">Accepted</SelectItem>
            <SelectItem value="processing">Preparing</SelectItem>
            <SelectItem value="ready_for_dispatch">Ready for Dispatch</SelectItem>
            <SelectItem value="awaiting_pickup">Ready for Pickup</SelectItem>
            <SelectItem value="dispatched">Dispatched</SelectItem>
            <SelectItem value="in_transit">In Transit</SelectItem>
            <SelectItem value="out_for_delivery">Out for Delivery</SelectItem>
            <SelectItem value="delivery_failed">Delivery Failed</SelectItem>
            <SelectItem value="delivery_confirmed">Delivery Verified</SelectItem>
            <SelectItem value="delivered">Delivered</SelectItem>
            <SelectItem value="completed">Completed</SelectItem>
            <SelectItem value="rejected">Rejected / Refunded</SelectItem>
          </SelectContent>
        </Select>
        <Select value={methodFilter} onValueChange={setMethodFilter}>
          <SelectTrigger className="w-44 h-9 text-xs"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Delivery Methods</SelectItem>
            <SelectItem value="seller_arranged">Seller-Arranged</SelectItem>
            <SelectItem value="platform_logistics">STEM Genius Logistics</SelectItem>
            <SelectItem value="self_pickup">Self-Pickup</SelectItem>
            <SelectItem value="digital">Digital</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {/* Order Cards */}
      {filteredOrders.length === 0 ? (
        <Card className="p-10 text-center border-dashed">
          <Package className="w-10 h-10 mx-auto mb-2 text-muted-foreground/40" />
          <p className="text-sm text-muted-foreground">No orders found matching your filters.</p>
        </Card>
      ) : (
        <div className="space-y-3">
          {filteredOrders.map((item) => {
            const ord = item.marketplace_orders;
            const awaitingAccept = item.fulfilment_status === "awaiting_seller_confirmation" || item.fulfilment_status === "pending";
            const terminal = ["rejected", "cancelled", "refunded", "delivery_confirmed", "completed"].includes(item.fulfilment_status);

            return (
              <Card key={item.id} className="p-4 border-border/80 space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-xs font-mono text-muted-foreground">{ord?.order_number || item.id.slice(0, 8)}</span>
                      <Badge variant={ord?.payment_status === "paid" ? "default" : "secondary"} className="text-[10px]">
                        Payment: {ord?.payment_status || "pending"}
                      </Badge>
                      <Badge variant="outline" className="text-[10px] capitalize">
                        {(item.fulfilment_status || "pending").replace(/_/g, " ")}
                      </Badge>
                      {item.delivery_method && item.delivery_method !== "digital" && (
                        <Badge variant="secondary" className="text-[10px] capitalize">
                          {item.delivery_method.replace(/_/g, " ")}
                        </Badge>
                      )}
                      {item.escrow_status && (
                        <Badge variant="outline" className="text-[10px] gap-1">
                          <Lock className="w-2.5 h-2.5" /> {item.escrow_status.replace(/_/g, " ")}
                        </Badge>
                      )}
                    </div>
                    <h4 className="font-bold text-sm mt-1">
                      {item.quantity}× {item.title_snapshot} {item.variant_name ? `(${item.variant_name})` : ""}
                    </h4>
                    <p className="text-xs text-muted-foreground">
                      Order placed {new Date(item.created_at).toLocaleString()}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-sm font-bold">₦{Number(item.line_total).toLocaleString()}</p>
                    <p className="text-[11px] text-emerald-500">Net: ₦{Number(item.seller_net_amount).toLocaleString()}</p>
                  </div>
                </div>

                {ord?.delivery_address && item.delivery_method !== "self_pickup" && (
                  <p className="text-xs bg-muted/40 p-2.5 rounded-lg text-muted-foreground">
                    <strong>Destination:</strong> {ord.delivery_address}, {ord.delivery_city}, {ord.delivery_state}
                    {ord.delivery_landmark ? ` (Landmark: ${ord.delivery_landmark})` : ""}
                  </p>
                )}

                {ord?.payment_status === "paid" && (
                  <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-border/60">
                    {awaitingAccept && !terminal && (
                      <>
                        <Button
                          size="sm"
                          onClick={async () => {
                            await updateDeliveryFulfilmentStage({ orderItemId: item.id, fulfilmentStatus: "accepted" });
                            toast.success("Order accepted!");
                            await onRefresh();
                          }}
                        >
                          <CheckCircle2 className="w-3.5 h-3.5 mr-1" /> Accept Order
                        </Button>
                        <Button
                          size="sm"
                          variant="destructive"
                          onClick={() => {
                            setRejectTarget(item);
                            setRejectReason("");
                          }}
                        >
                          <XCircle className="w-3.5 h-3.5 mr-1" /> Reject &amp; Refund
                        </Button>
                      </>
                    )}

                    {!terminal && (
                      <Button size="sm" variant="outline" onClick={() => openManageDrawer(item)}>
                        <Truck className="w-3.5 h-3.5 mr-1" /> Manage Dispatch / Stage
                      </Button>
                    )}

                    {item.fulfilment_type === "physical" && !terminal && (
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => {
                          setOtpTarget(item);
                          setOtpCodeInput("");
                        }}
                      >
                        <KeyRound className="w-3.5 h-3.5 mr-1 text-primary" /> Verify Buyer OTP
                      </Button>
                    )}

                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setCallTarget({
                          orderItemId: item.id,
                          orderId: item.order_id,
                          productId: item.product_id,
                          productTitle: item.title_snapshot,
                          orderNumber: ord?.order_number || null,
                          buyerId: item.buyer_id,
                          sellerUserId: seller.user_id,
                          callerRole: "seller",
                          maskedCounterpartyLabel: `Verified Buyer (${ord?.order_number || "Order"})`,
                          isIncoming: false,
                        });
                        setCallOpen(true);
                      }}
                    >
                      <Phone className="w-3.5 h-3.5 mr-1 text-emerald-600" /> Call Buyer (Masked)
                    </Button>
                  </div>
                )}
              </Card>
            );
          })}
        </div>
      )}

      {/* Return Requests Section */}
      {returns.length > 0 && (
        <Card className="p-5 space-y-3">
          <h3 className="font-bold text-sm flex items-center gap-2"><RotateCcw className="w-4 h-4 text-amber-500" /> Buyer Return Requests ({returns.length})</h3>
          {returns.map((r) => (
            <div key={r.id} className="p-3.5 rounded-xl border border-border/70 flex flex-wrap items-center justify-between gap-3 text-xs">
              <div>
                <p className="font-bold">{r.request_number} · {r.reason.replace(/_/g, " ")} ({r.requested_resolution})</p>
                <p className="text-muted-foreground mt-0.5">{r.description}</p>
              </div>
              <div className="flex items-center gap-2">
                <Badge>{r.status.replace(/_/g, " ")}</Badge>
                {r.status === "requested" && (
                  <>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={async () => {
                        await invokeDeliveryOp({ action: "respond_return_request", returnId: r.id, decision: "approve", notes: "Seller agreed to return/replacement" });
                        toast.success("Return approved");
                        await loadExtras();
                      }}
                    >
                      Approve
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={async () => {
                        await invokeDeliveryOp({ action: "respond_return_request", returnId: r.id, decision: "escalate", notes: "Escalated to STEM Genius Admin" });
                        toast.info("Escalated to admin review");
                        await loadExtras();
                      }}
                    >
                      Escalate
                    </Button>
                  </>
                )}
              </div>
            </div>
          ))}
        </Card>
      )}

      {/* Dispatch & Stage Update Modal */}
      <Dialog open={Boolean(dispatchTarget)} onOpenChange={(o) => !o && setDispatchTarget(null)}>
        <DialogContent className="max-w-lg max-h-[85vh] overflow-y-auto">
          {dispatchTarget && (
            <>
              <DialogHeader>
                <DialogTitle>Update Order &amp; Dispatch Details</DialogTitle>
                <DialogDescription>{dispatchTarget.title_snapshot}</DialogDescription>
              </DialogHeader>
              <div className="space-y-3 text-xs">
                <div>
                  <Label>Fulfilment Stage</Label>
                  <Select value={nextStage} onValueChange={setNextStage}>
                    <SelectTrigger className="mt-1"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="accepted">Order Accepted</SelectItem>
                      <SelectItem value="processing">Preparing &amp; Packaging</SelectItem>
                      <SelectItem value="ready_for_dispatch">Ready for Dispatch</SelectItem>
                      <SelectItem value="awaiting_pickup">Ready for Buyer Self-Pickup</SelectItem>
                      <SelectItem value="dispatched">Dispatched</SelectItem>
                      <SelectItem value="in_transit">In Transit</SelectItem>
                      <SelectItem value="out_for_delivery">Out for Delivery</SelectItem>
                      <SelectItem value="delivery_attempted">Delivery Attempted</SelectItem>
                      <SelectItem value="delivery_failed">Delivery Failed</SelectItem>
                      <SelectItem value="delivered">Delivered</SelectItem>
                      <SelectItem value="completed">Completed</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="grid sm:grid-cols-2 gap-3">
                  <div>
                    <Label>Courier / Logistics Company</Label>
                    <Input className="mt-1" placeholder="e.g. GIGL / Dispatch Rider" value={carrier} onChange={(e) => setCarrier(e.target.value)} />
                  </div>
                  <div>
                    <Label>Tracking Reference</Label>
                    <Input className="mt-1" value={trackingNo} onChange={(e) => setTrackingNo(e.target.value)} />
                  </div>
                  <div>
                    <Label>Rider Name</Label>
                    <Input className="mt-1" value={riderName} onChange={(e) => setRiderName(e.target.value)} />
                  </div>
                  <div>
                    <Label>Rider Phone</Label>
                    <Input className="mt-1" value={riderPhone} onChange={(e) => setRiderPhone(e.target.value)} />
                  </div>
                </div>
                <div>
                  <Label>Tracking URL (Optional)</Label>
                  <Input className="mt-1" placeholder="https://..." value={trackingUrl} onChange={(e) => setTrackingUrl(e.target.value)} />
                </div>
                <div>
                  <Label>Parcel / Dispatch Photo Evidence</Label>
                  <Input
                    type="file"
                    accept="image/*"
                    className="mt-1"
                    onChange={async (e) => {
                      const f = e.target.files?.[0];
                      if (!f) return;
                      const url = await uploadMarketplaceMedia(f, "dispatch-evidence");
                      setEvidenceUrl(url);
                      toast.success("Dispatch evidence uploaded");
                    }}
                  />
                </div>
                <div>
                  <Label>Update / Delivery Notes</Label>
                  <Textarea rows={2} className="mt-1" value={stageNotes} onChange={(e) => setStageNotes(e.target.value)} placeholder="Notes sent to buyer timeline..." />
                </div>
              </div>
              <DialogFooter>
                <Button variant="outline" onClick={() => setDispatchTarget(null)}>Cancel</Button>
                <Button disabled={savingStage} onClick={handleSaveStage}>
                  {savingStage ? "Saving..." : "Save & Notify Buyer"}
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* Reject Order Modal */}
      <Dialog open={Boolean(rejectTarget)} onOpenChange={(o) => !o && setRejectTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Reject Order &amp; Refund Buyer</DialogTitle>
            <DialogDescription>Rejecting a paid order immediately refunds the buyer via Stripe Escrow.</DialogDescription>
          </DialogHeader>
          <Textarea rows={3} placeholder="Mandatory rejection reason (e.g. out of stock in requested colour)..." value={rejectReason} onChange={(e) => setRejectReason(e.target.value)} />
          <DialogFooter>
            <Button variant="outline" onClick={() => setRejectTarget(null)}>Cancel</Button>
            <Button
              variant="destructive"
              onClick={async () => {
                if (!rejectTarget || !rejectReason.trim()) return toast.error("Rejection reason is required");
                await updateDeliveryFulfilmentStage({
                  orderItemId: rejectTarget.id,
                  fulfilmentStatus: "rejected",
                  rejectionReason: rejectReason.trim(),
                });
                toast.success("Order rejected and Stripe refund initiated.");
                setRejectTarget(null);
                await onRefresh();
              }}
            >
              Confirm Reject &amp; Refund
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Verify Buyer OTP / Pickup Code Modal */}
      <Dialog open={Boolean(otpTarget)} onOpenChange={(o) => !o && setOtpTarget(null)}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Verify Buyer Delivery / Pickup Code</DialogTitle>
            <DialogDescription>Enter the 6-digit OTP presented by the buyer upon physical inspection/collection.</DialogDescription>
          </DialogHeader>
          <Input
            maxLength={6}
            placeholder="6-digit OTP"
            className="text-center font-mono text-2xl tracking-[0.25em] h-12"
            value={otpCodeInput}
            onChange={(e) => setOtpCodeInput(e.target.value.replace(/\D/g, ""))}
          />
          <DialogFooter>
            <Button variant="outline" onClick={() => setOtpTarget(null)}>Cancel</Button>
            <Button
              disabled={verifyingOtp}
              onClick={async () => {
                if (!otpTarget || !/^\d{6}$/.test(otpCodeInput)) return toast.error("Enter a valid 6-digit OTP");
                setVerifyingOtp(true);
                try {
                  await verifyDeliveryCode(otpTarget.id, otpCodeInput);
                  toast.success("Code verified! Delivery confirmed & Escrow released.");
                  setOtpTarget(null);
                  await onRefresh();
                } catch (err: any) {
                  toast.error(err.message || "OTP verification failed");
                } finally {
                  setVerifyingOtp(false);
                }
              }}
            >
              {verifyingOtp ? "Verifying..." : "Verify & Complete"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Privacy-Masked Call Modal */}
      <OrderCallDialog open={callOpen} onOpenChange={setCallOpen} target={callTarget} currentUserId={seller.user_id} />
    </div>
  );
}
