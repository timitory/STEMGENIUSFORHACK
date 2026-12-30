import { useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import {
  ArrowLeft, Package, Download, Clock, CheckCircle2, Truck, ShoppingBag,
  AlertTriangle, Loader2, Lock, ShieldCheck, KeyRound, Phone, RotateCcw,
  ShoppingCart, MessageCircle, ExternalLink, MapPin
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import {
  addToCart,
  buyerConfirmOrderReceipt,
  clearCartItems,
  issueDeliveryCode,
  submitReturnRequest,
} from "@/lib/marketplaceService";
import { OrderCallDialog, OrderCallTarget } from "@/components/marketplace/OrderCallDialog";
import { OrderChat } from "@/components/marketplace/OrderChat";

const db = supabase as any;

const statusConfig: Record<string, { icon: React.ReactNode; color: string; label: string }> = {
  completed: { icon: <CheckCircle2 className="w-3.5 h-3.5" />, color: "bg-emerald-500/10 text-emerald-500 border-emerald-500/20", label: "Completed" },
  delivery_confirmed: { icon: <CheckCircle2 className="w-3.5 h-3.5" />, color: "bg-emerald-500/10 text-emerald-500 border-emerald-500/20", label: "Delivery Confirmed" },
  access_granted: { icon: <CheckCircle2 className="w-3.5 h-3.5" />, color: "bg-emerald-500/10 text-emerald-500 border-emerald-500/20", label: "Access Granted" },
  delivered: { icon: <CheckCircle2 className="w-3.5 h-3.5" />, color: "bg-emerald-500/10 text-emerald-500 border-emerald-500/20", label: "Delivered" },
  out_for_delivery: { icon: <Truck className="w-3.5 h-3.5" />, color: "bg-blue-500/10 text-blue-500 border-blue-500/20", label: "Out for Delivery" },
  in_transit: { icon: <Truck className="w-3.5 h-3.5" />, color: "bg-blue-500/10 text-blue-500 border-blue-500/20", label: "In Transit" },
  dispatched: { icon: <Truck className="w-3.5 h-3.5" />, color: "bg-blue-500/10 text-blue-500 border-blue-500/20", label: "Dispatched" },
  shipped: { icon: <Truck className="w-3.5 h-3.5" />, color: "bg-blue-500/10 text-blue-500 border-blue-500/20", label: "Shipped" },
  awaiting_pickup: { icon: <MapPin className="w-3.5 h-3.5" />, color: "bg-indigo-500/10 text-indigo-500 border-indigo-500/20", label: "Ready for Pickup" },
  ready_for_dispatch: { icon: <Package className="w-3.5 h-3.5" />, color: "bg-indigo-500/10 text-indigo-500 border-indigo-500/20", label: "Ready for Dispatch" },
  accepted: { icon: <CheckCircle2 className="w-3.5 h-3.5" />, color: "bg-purple-500/10 text-purple-500 border-purple-500/20", label: "Accepted by Seller" },
  processing: { icon: <Package className="w-3.5 h-3.5" />, color: "bg-purple-500/10 text-purple-500 border-purple-500/20", label: "Preparing & Packaging" },
  awaiting_seller_confirmation: { icon: <Clock className="w-3.5 h-3.5" />, color: "bg-amber-500/10 text-amber-500 border-amber-500/20", label: "Awaiting Seller Acceptance" },
  delivery_failed: { icon: <AlertTriangle className="w-3.5 h-3.5" />, color: "bg-rose-500/10 text-rose-500 border-rose-500/20", label: "Delivery Failed" },
  rejected: { icon: <AlertTriangle className="w-3.5 h-3.5" />, color: "bg-rose-500/10 text-rose-500 border-rose-500/20", label: "Rejected / Refunded" },
  pending: { icon: <Clock className="w-3.5 h-3.5" />, color: "bg-amber-500/10 text-amber-500 border-amber-500/20", label: "Pending" },
};

const escrowBadgeConfig: Record<string, { icon: React.ReactNode; color: string; label: string }> = {
  held: { icon: <Lock className="w-3 h-3" />, color: "bg-amber-500/10 text-amber-600 border-amber-500/30", label: "Escrow Held" },
  release_scheduled: { icon: <Clock className="w-3 h-3" />, color: "bg-blue-500/10 text-blue-600 border-blue-500/30", label: "Escrow Releasing" },
  released: { icon: <ShieldCheck className="w-3 h-3" />, color: "bg-emerald-500/10 text-emerald-600 border-emerald-500/30", label: "Escrow Released" },
  frozen_dispute: { icon: <AlertTriangle className="w-3 h-3" />, color: "bg-rose-500/10 text-rose-600 border-rose-500/30", label: "Escrow Frozen (Dispute)" },
  refunded: { icon: <CheckCircle2 className="w-3 h-3" />, color: "bg-slate-500/10 text-slate-600 border-slate-500/30", label: "Refunded" },
};

export default function MyOrders() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const [orders, setOrders] = useState<any[]>([]);
  const [legacyOrders, setLegacyOrders] = useState<any[]>([]);
  const [storeNamesByUser, setStoreNamesByUser] = useState<Record<string, string>>({});
  const [returnsByItem, setReturnsByItem] = useState<Record<string, any>>({});
  const [isLoading, setIsLoading] = useState(true);
  const [userId, setUserId] = useState<string | null>(null);

  // Modals: Timeline, OTP, Return, Dispute, Call, Chat
  const [trackTarget, setTrackTarget] = useState<any | null>(null);
  const [timelineEvents, setTimelineEvents] = useState<any[]>([]);
  const [loadingTimeline, setLoadingTimeline] = useState(false);

  const [otpModal, setOtpModal] = useState<{ item: any; code: string; tokenType: string; expiresAt: string } | null>(null);
  const [issuingOtpId, setIssuingOtpId] = useState<string | null>(null);

  const [returnTarget, setReturnTarget] = useState<any | null>(null);
  const [retReason, setRetReason] = useState("damaged_product");
  const [retResolution, setRetResolution] = useState<"refund" | "replacement" | "redelivery">("refund");
  const [retDesc, setRetDesc] = useState("");
  const [submittingRet, setSubmittingRet] = useState(false);

  const [disputeTarget, setDisputeTarget] = useState<any | null>(null);
  const [dispCategory, setDispCategory] = useState("item_not_received");
  const [dispSubject, setDispSubject] = useState("");
  const [dispDesc, setDispDesc] = useState("");

  // Privacy-masked In-App Call state + Realtime Incoming Call Listener
  const [callOpen, setCallOpen] = useState(false);
  const [callTarget, setCallTarget] = useState<OrderCallTarget | null>(null);
  const [incomingCall, setIncomingCall] = useState<any | null>(null);
  const [chatTarget, setChatTarget] = useState<{ purchaseId: string; otherUserName: string } | null>(null);

  const loadOrders = async () => {
    setIsLoading(true);
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) {
        navigate("/auth");
        return;
      }
      setUserId(user.id);

      const [oiRes, bpRes, retRes] = await Promise.all([
        db
          .from("marketplace_order_items")
          .select("*, marketplace_orders!inner(*), books(id, title, price, delivery_fee, cover_image_url, product_type, requires_delivery, author_id, pdf_url)")
          .eq("buyer_id", user.id)
          .eq("marketplace_orders.payment_status", "paid")
          .order("created_at", { ascending: false }),
        supabase
          .from("book_purchases")
          .select("*, books!book_purchases_book_id_fkey(id, title, price, delivery_fee, cover_image_url, product_type, requires_delivery, author_id, pdf_url)")
          .eq("buyer_id", user.id)
          .eq("payment_status", "completed")
          .order("purchased_at", { ascending: false }),
        db.from("return_requests").select("*").eq("buyer_id", user.id).order("created_at", { ascending: false }),
      ]);

      const modernItems = oiRes.data || [];
      const coveredLegacyIds = new Set(modernItems.map((m: any) => m.legacy_purchase_id).filter(Boolean));
      const fallbackLegacy = (bpRes.data || []).filter((bp: any) => !coveredLegacyIds.has(bp.id));

      setOrders(modernItems);
      setLegacyOrders(fallbackLegacy);

      const retMap: Record<string, any> = {};
      for (const r of retRes.data || []) {
        if (!retMap[r.order_item_id]) retMap[r.order_item_id] = r;
      }
      setReturnsByItem(retMap);

      const sellerUids = Array.from(
        new Set([...modernItems.map((m: any) => m.seller_user_id), ...fallbackLegacy.map((l: any) => l.books?.author_id)].filter(Boolean))
      );
      if (sellerUids.length > 0) {
        const { data: stores } = await db
          .from("seller_stores")
          .select("user_id, store_name")
          .in("user_id", sellerUids);
        const sMap: Record<string, string> = {};
        for (const s of stores || []) sMap[s.user_id] = s.store_name;
        setStoreNamesByUser(sMap);
      }
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    const paymentStatus = searchParams.get("payment");
    const sessionId = searchParams.get("session_id");
    if (paymentStatus === "success" && sessionId) {
      supabase.functions
        .invoke("verify-payment", { body: { sessionId } })
        .then(({ data }) => {
          if (data?.success) {
            clearCartItems();
            toast.success(`Order ${data.orderNumber || ""} confirmed & protected by Escrow!`);
          }
        })
        .finally(() => {
          setSearchParams({});
          loadOrders();
        });
    } else {
      loadOrders();
    }
  }, []);

  // Realtime incoming call listener from seller (zero contact info exposed)
  useEffect(() => {
    if (!userId) return;
    const ch = supabase
      .channel(`buyer-incoming-calls-${userId}`)
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "marketplace_call_sessions",
          filter: `buyer_id=eq.${userId}`,
        },
        (payload) => {
          const row = payload.new as any;
          if (row.caller_id !== userId && row.status === "ringing") {
            setIncomingCall(row);
          }
        }
      )
      .on(
        "postgres_changes",
        {
          event: "UPDATE",
          schema: "public",
          table: "marketplace_call_sessions",
          filter: `buyer_id=eq.${userId}`,
        },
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
  }, [userId]);

  const openTrackingModal = async (item: any) => {
    setTrackTarget(item);
    setTimelineEvents([]);
    if (!item.isModern) return;
    setLoadingTimeline(true);
    try {
      const { data } = await db
        .from("shipment_tracking_events")
        .select("*")
        .eq("order_item_id", item.id)
        .order("created_at", { ascending: true });
      setTimelineEvents(data || []);
    } finally {
      setLoadingTimeline(false);
    }
  };

  const handleGenerateOtp = async (item: any) => {
    setIssuingOtpId(item.id);
    try {
      const res = await issueDeliveryCode(item.id);
      setOtpModal({ item, code: res.code, tokenType: res.tokenType, expiresAt: res.expiresAt });
    } catch (err: any) {
      toast.error(err.message || "Could not generate private code");
    } finally {
      setIssuingOtpId(null);
    }
  };

  const handleReorder = (item: any, goToCart = true) => {
    const product = item.books || {};
    addToCart({
      bookId: item.product_id,
      variantId: item.variant_id || null,
      variantName: item.variant_name || null,
      title: item.title_snapshot,
      price: Number(item.unit_price ?? product.price ?? item.line_total ?? 0),
      quantity: Math.max(1, Number(item.quantity || 1)),
      coverImage: product.cover_image_url || null,
      productType: item.product_type || product.product_type || "physical",
      requiresDelivery: item.fulfilment_type === "physical" || Boolean(product.requires_delivery),
      deliveryFee: Number(item.delivery_fee ?? product.delivery_fee ?? 0),
      sellerUserId: item.seller_user_id,
      storeName: storeNamesByUser[item.seller_user_id] || "STEM Genius Seller",
    });
    toast.success("Added item back to your cart!");
    if (goToCart) navigate("/cart");
  };

  const handleStartMaskedCall = (item: any) => {
    const storeLabel = storeNamesByUser[item.seller_user_id] || "Verified Store";
    setCallTarget({
      orderItemId: item.id,
      orderId: item.order_id,
      productId: item.product_id,
      productTitle: item.title_snapshot,
      orderNumber: item.marketplace_orders?.order_number || null,
      buyerId: item.buyer_id,
      sellerUserId: item.seller_user_id,
      callerRole: "buyer",
      maskedCounterpartyLabel: `Store: ${storeLabel}`,
      isIncoming: false,
    });
    setCallOpen(true);
  };

  if (isLoading) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <Loader2 className="w-8 h-8 animate-spin text-primary" />
      </div>
    );
  }

  const allOrders = [
    ...orders.map((m) => ({ ...m, isModern: true })),
    ...legacyOrders.map((l) => ({
      id: l.id,
      isModern: false,
      product_id: l.book_id,
      seller_user_id: l.books?.author_id,
      buyer_id: userId,
      title_snapshot: l.books?.title || "Product",
      quantity: 1,
      unit_price: Number(l.purchase_price || 0),
      delivery_fee: Number(l.delivery_fee || 0),
      line_total: Number(l.purchase_price) + Number(l.delivery_fee || 0),
      fulfilment_type: l.books?.requires_delivery ? "physical" : "digital",
      fulfilment_status: l.books?.requires_delivery ? (l.delivery_status || "processing") : "access_granted",
      delivery_method: l.books?.requires_delivery ? "seller_arranged" : "digital",
      legacy_purchase_id: l.id,
      created_at: l.purchased_at,
      books: l.books,
      marketplace_orders: {
        delivery_city: l.delivery_city,
        delivery_state: l.delivery_state,
      },
    })),
  ];

  const digitalOrders = allOrders.filter((o) => o.fulfilment_type === "digital");
  const physicalOrders = allOrders.filter((o) => o.fulfilment_type !== "digital");

  const OrderRow = ({ item }: { item: any }) => {
    const st = statusConfig[item.fulfilment_status] || statusConfig.pending;
    const storeLabel = storeNamesByUser[item.seller_user_id] || "STEM Genius Seller";
    const existingRet = returnsByItem[item.id];
    const isCompleted = ["delivered", "delivery_confirmed", "completed", "access_granted"].includes(item.fulfilment_status);

    return (
      <Card className="p-4 sm:p-5 space-y-3 border-border/80">
        <div className="flex gap-4">
          <div
            className="w-16 h-20 rounded-lg bg-muted overflow-hidden shrink-0 cursor-pointer"
            onClick={() => navigate(`/marketplace/book/${item.product_id}`)}
          >
            {item.books?.cover_image_url ? (
              <img src={item.books.cover_image_url} alt="" className="w-full h-full object-cover" />
            ) : (
              <div className="w-full h-full flex items-center justify-center"><Package className="w-6 h-6 text-muted-foreground/40" /></div>
            )}
          </div>
          <div className="flex-1 min-w-0">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <h3
                  className="font-bold text-sm truncate cursor-pointer hover:text-primary"
                  onClick={() => navigate(`/marketplace/book/${item.product_id}`)}
                >
                  {item.quantity > 1 ? `${item.quantity}× ` : ""}{item.title_snapshot}
                  {item.variant_name ? ` (${item.variant_name})` : ""}
                </h3>
                <p className="text-xs text-muted-foreground mt-0.5">
                  {item.marketplace_orders?.order_number ? `${item.marketplace_orders.order_number} · ` : ""}
                  {storeLabel} · {new Date(item.created_at).toLocaleDateString()}
                </p>
              </div>
              <span className="font-bold text-sm text-primary shrink-0">₦{Number(item.line_total).toLocaleString()}</span>
            </div>

            <div className="flex flex-wrap items-center gap-1.5 mt-2">
              <Badge variant="outline" className={`text-xs gap-1 ${st.color}`}>
                {st.icon} {st.label}
              </Badge>
              {item.isModern && item.escrow_status && escrowBadgeConfig[item.escrow_status] && (
                <Badge variant="outline" className={`text-xs gap-1 ${escrowBadgeConfig[item.escrow_status].color}`}>
                  {escrowBadgeConfig[item.escrow_status].icon}
                  {escrowBadgeConfig[item.escrow_status].label}
                </Badge>
              )}
              {item.delivery_method && item.delivery_method !== "digital" && (
                <Badge variant="secondary" className="text-[10px] capitalize">
                  {item.delivery_method.replace(/_/g, " ")}
                </Badge>
              )}
              {item.tracking_number && (
                <Badge variant="secondary" className="text-[11px]">
                  {item.tracking_carrier || "Courier"} #{item.tracking_number}
                </Badge>
              )}
              {existingRet && (
                <Badge className="text-[10px] bg-amber-500/15 text-amber-600 border-0">
                  Return: {existingRet.status.replace(/_/g, " ")}
                </Badge>
              )}
            </div>

            {item.delivery_method === "self_pickup" && item.pickup_location ? (
              <p className="text-xs text-muted-foreground mt-1.5 flex items-center gap-1">
                <MapPin className="w-3 h-3 text-emerald-600" /> Pickup: {item.pickup_location}
              </p>
            ) : (
              item.marketplace_orders?.delivery_city && (
                <p className="text-xs text-muted-foreground mt-1.5 flex items-center gap-1">
                  <Truck className="w-3 h-3" /> {item.marketplace_orders.delivery_city}, {item.marketplace_orders.delivery_state}
                </p>
              )
            )}
          </div>
        </div>

        <div className="flex flex-wrap gap-2 pt-2.5 border-t border-border/60">
          {item.fulfilment_type === "digital" ? (
            <Button size="sm" variant="outline" onClick={() => navigate(`/marketplace/book/${item.product_id}`)}>
              <Download className="w-3.5 h-3.5 mr-1" /> Open Content
            </Button>
          ) : (
            <Button size="sm" variant="outline" onClick={() => openTrackingModal(item)}>
              <Truck className="w-3.5 h-3.5 mr-1" /> Track Timeline
            </Button>
          )}

          {/* Private 6-Digit Delivery OTP / Self-Pickup Verification Code */}
          {item.isModern && item.fulfilment_type === "physical" && !["rejected", "cancelled", "refunded", "delivery_confirmed", "completed"].includes(item.fulfilment_status) && (
            <Button
              size="sm"
              variant="secondary"
              disabled={issuingOtpId === item.id}
              onClick={() => handleGenerateOtp(item)}
            >
              {issuingOtpId === item.id ? <Loader2 className="w-3.5 h-3.5 mr-1 animate-spin" /> : <KeyRound className="w-3.5 h-3.5 mr-1 text-primary" />}
              {item.delivery_method === "self_pickup" ? "Get Pickup Code" : "Get Delivery OTP"}
            </Button>
          )}

          {/* Re-order / Buy Again (Always Enabled!) */}
          <Button size="sm" variant="outline" onClick={() => handleReorder(item, true)} className="border-primary/40 text-primary hover:bg-primary/5">
            <ShoppingCart className="w-3.5 h-3.5 mr-1" /> Buy Again
          </Button>

          {/* Privacy-Masked Call Seller */}
          {item.isModern && (
            <Button size="sm" variant="outline" onClick={() => handleStartMaskedCall(item)}>
              <Phone className="w-3.5 h-3.5 mr-1 text-emerald-600" /> Call Seller (Masked)
            </Button>
          )}

          {item.legacy_purchase_id && (
            <Button
              size="sm"
              variant="ghost"
              onClick={() => setChatTarget({ purchaseId: item.legacy_purchase_id, otherUserName: storeLabel })}
            >
              <MessageCircle className="w-3.5 h-3.5 mr-1" /> Message
            </Button>
          )}

          {item.isModern &&
            item.fulfilment_type !== "digital" &&
            (item.escrow_status === "held" ||
              item.escrow_status === "release_scheduled" ||
              (!item.escrow_status && !isCompleted)) && (
              <Button
                size="sm"
                onClick={async () => {
                  try {
                    await buyerConfirmOrderReceipt(item.id);
                    toast.success("Confirmed receipt! Escrow funds released to seller.");
                    await loadOrders();
                  } catch (err: any) {
                    toast.error(err.message || "Failed to confirm receipt");
                  }
                }}
              >
                <ShieldCheck className="w-3.5 h-3.5 mr-1" /> Confirm Received
              </Button>
            )}

          <div className="ml-auto flex gap-1">
            {item.isModern && item.fulfilment_type !== "digital" && !existingRet && (
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  setReturnTarget(item);
                  setRetReason("damaged_product");
                  setRetResolution("refund");
                  setRetDesc("");
                }}
              >
                <RotateCcw className="w-3.5 h-3.5 mr-1" /> Return
              </Button>
            )}
            <Button
              size="sm"
              variant="ghost"
              className="text-amber-600"
              onClick={() => {
                setDisputeTarget(item);
                setDispSubject(`Issue with ${item.title_snapshot}`);
                setDispDesc("");
              }}
            >
              <AlertTriangle className="w-3.5 h-3.5 mr-1" /> Report Issue
            </Button>
          </div>
        </div>
      </Card>
    );
  };

  return (
    <div className="min-h-screen bg-background pb-14">
      <div className="max-w-5xl mx-auto p-4 sm:p-6 lg:p-8 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Button variant="ghost" onClick={() => navigate("/marketplace")}>
            <ArrowLeft className="mr-2 h-4 w-4" /> Back to Marketplace
          </Button>
          <Button variant="outline" size="sm" onClick={() => navigate("/cart")}>
            <ShoppingCart className="w-4 h-4 mr-1.5" /> Open Cart
          </Button>
        </div>

        {/* Live Incoming Call Alert from Seller (Privacy Masked) */}
        {incomingCall && (
          <Card className="p-4 border-emerald-500 bg-emerald-500/10 flex flex-wrap items-center justify-between gap-3 animate-pulse">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-full bg-emerald-500 text-white flex items-center justify-center shrink-0">
                <Phone className="w-5 h-5" />
              </div>
              <div>
                <p className="font-bold text-sm">Incoming Order Call from Seller</p>
                <p className="text-xs text-muted-foreground">
                  Product: <strong>{incomingCall.product_title}</strong> ({incomingCall.order_number || "Order"}) · Contacts hidden
                </p>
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
                    callerRole: "buyer",
                    maskedCounterpartyLabel: `Store: ${storeNamesByUser[incomingCall.seller_user_id] || "Verified Store"}`,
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

        <div>
          <h1 className="text-2xl sm:text-3xl font-bold flex items-center gap-3">
            <ShoppingBag className="w-7 h-7 text-primary" /> My Orders &amp; Deliveries
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            {allOrders.length} total purchase(s) · Track shipments, manage Escrow OTPs, call stores privately, or buy again anytime.
          </p>
        </div>

        {allOrders.length === 0 ? (
          <Card className="p-12 text-center space-y-4">
            <ShoppingBag className="w-16 h-16 mx-auto text-muted-foreground/30" />
            <h2 className="text-lg font-semibold">No orders yet</h2>
            <Button onClick={() => navigate("/marketplace")}>Browse Marketplace</Button>
          </Card>
        ) : (
          <Tabs defaultValue="all">
            <TabsList className="mb-4">
              <TabsTrigger value="all">All ({allOrders.length})</TabsTrigger>
              <TabsTrigger value="digital">Digital ({digitalOrders.length})</TabsTrigger>
              <TabsTrigger value="physical">Physical &amp; Services ({physicalOrders.length})</TabsTrigger>
            </TabsList>
            <TabsContent value="all" className="space-y-3">{allOrders.map((o) => <OrderRow key={o.id} item={o} />)}</TabsContent>
            <TabsContent value="digital" className="space-y-3">{digitalOrders.map((o) => <OrderRow key={o.id} item={o} />)}</TabsContent>
            <TabsContent value="physical" className="space-y-3">{physicalOrders.map((o) => <OrderRow key={o.id} item={o} />)}</TabsContent>
          </Tabs>
        )}
      </div>

      {/* Visual Delivery Timeline Dialog */}
      <Dialog open={Boolean(trackTarget)} onOpenChange={(o) => !o && setTrackTarget(null)}>
        <DialogContent className="max-w-lg max-h-[85vh] overflow-y-auto">
          {trackTarget && (
            <>
              <DialogHeader>
                <DialogTitle>Shipment &amp; Fulfilment Timeline</DialogTitle>
                <DialogDescription>
                  {trackTarget.marketplace_orders?.order_number || trackTarget.id.slice(0, 8)} · {trackTarget.title_snapshot}
                </DialogDescription>
              </DialogHeader>
              <div className="space-y-4 text-xs">
                <div className="rounded-xl border border-border bg-muted/30 p-3.5 space-y-1.5">
                  <div className="flex flex-wrap justify-between gap-2">
                    <span><strong>Delivery Method:</strong> {(trackTarget.delivery_method || "seller_arranged").replace(/_/g, " ")}</span>
                    <Badge variant="outline" className="text-[10px] capitalize">
                      Source: {(trackTarget.tracking_source || "seller").replace(/_/g, " ")}
                    </Badge>
                  </div>
                  {trackTarget.tracking_carrier && (
                    <p><strong>Logistics / Carrier:</strong> {trackTarget.tracking_carrier} {trackTarget.tracking_number ? `(#${trackTarget.tracking_number})` : ""}</p>
                  )}
                  {trackTarget.tracking_url && (
                    <a href={trackTarget.tracking_url} target="_blank" rel="noreferrer" className="text-primary inline-flex items-center gap-1 hover:underline">
                      Open Courier Tracking Link <ExternalLink className="w-3 h-3" />
                    </a>
                  )}
                  {trackTarget.tracking_source === "seller" && (
                    <p className="text-[11px] text-amber-600 pt-1">
                      Note: Tracking updates on seller-arranged deliveries are provided directly by the seller. Use your Delivery OTP only upon physical inspection.
                    </p>
                  )}
                </div>

                {loadingTimeline ? (
                  <div className="py-8 flex justify-center"><Loader2 className="w-6 h-6 animate-spin text-primary" /></div>
                ) : timelineEvents.length === 0 ? (
                  <p className="text-muted-foreground py-4 text-center">Order is confirmed and awaiting the first fulfilment update from the seller.</p>
                ) : (
                  <div className="relative pl-5 space-y-4 border-l-2 border-primary/30 ml-2">
                    {timelineEvents.map((ev) => (
                      <div key={ev.id} className="relative">
                        <span className="absolute -left-[27px] top-1 w-3 h-3 rounded-full bg-primary ring-4 ring-background" />
                        <div className="flex items-center justify-between gap-2">
                          <p className="font-bold text-foreground">{ev.title}</p>
                          <span className="text-[10px] text-muted-foreground">{new Date(ev.created_at).toLocaleString()}</span>
                        </div>
                        {ev.notes && <p className="text-muted-foreground mt-0.5">{ev.notes}</p>}
                        {ev.location && <p className="text-[11px] text-primary mt-0.5">{ev.location}</p>}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* Private Delivery / Self-Pickup OTP Modal */}
      <Dialog open={Boolean(otpModal)} onOpenChange={(o) => !o && setOtpModal(null)}>
        <DialogContent className="max-w-sm text-center">
          {otpModal && (
            <>
              <DialogHeader>
                <DialogTitle>{otpModal.tokenType === "pickup_code" ? "Private Self-Pickup Code" : "Private Delivery Verification OTP"}</DialogTitle>
                <DialogDescription>{otpModal.item.title_snapshot}</DialogDescription>
              </DialogHeader>
              <div className="py-4 space-y-3">
                <div className="p-4 rounded-2xl bg-primary/10 border border-primary/30 font-mono text-3xl font-extrabold tracking-[0.25em] text-primary">
                  {otpModal.code}
                </div>
                <p className="text-xs text-muted-foreground leading-relaxed">
                  Keep this code private. Only share this 6-digit code with the rider or seller <strong>after</strong> you have physically received and inspected your item.
                </p>
                <p className="text-[11px] text-muted-foreground">
                  Expires: {new Date(otpModal.expiresAt).toLocaleDateString()} · Single-use code
                </p>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* Return Request Modal */}
      <Dialog open={Boolean(returnTarget)} onOpenChange={(o) => !o && setReturnTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Request Return or Replacement</DialogTitle>
            <DialogDescription>Escrow payout is paused immediately once submitted.</DialogDescription>
          </DialogHeader>
          <div className="space-y-3 text-xs">
            <div>
              <Label>Return Reason</Label>
              <Select value={retReason} onValueChange={setRetReason}>
                <SelectTrigger className="mt-1"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="damaged_product">Damaged Product</SelectItem>
                  <SelectItem value="wrong_product">Wrong Product Delivered</SelectItem>
                  <SelectItem value="missing_item">Missing Item / Parts</SelectItem>
                  <SelectItem value="incomplete_order">Incomplete Order</SelectItem>
                  <SelectItem value="not_as_described">Product Not as Described</SelectItem>
                  <SelectItem value="quality_issue">Quality / Freshness Issue</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label>Requested Resolution</Label>
              <Select value={retResolution} onValueChange={(v: any) => setRetResolution(v)}>
                <SelectTrigger className="mt-1"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="refund">Full Refund via Stripe Escrow</SelectItem>
                  <SelectItem value="replacement">Replacement Item</SelectItem>
                  <SelectItem value="redelivery">Re-delivery Attempt</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label>Details *</Label>
              <Textarea rows={3} className="mt-1" placeholder="Explain what arrived and why you are requesting a return..." value={retDesc} onChange={(e) => setRetDesc(e.target.value)} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setReturnTarget(null)}>Cancel</Button>
            <Button
              disabled={submittingRet}
              onClick={async () => {
                if (!returnTarget || !retDesc.trim()) return toast.error("Please provide details");
                setSubmittingRet(true);
                try {
                  await submitReturnRequest({
                    orderItemId: returnTarget.id,
                    reason: retReason,
                    description: retDesc.trim(),
                    requestedResolution: retResolution,
                  });
                  toast.success("Return request submitted & Escrow paused!");
                  setReturnTarget(null);
                  await loadOrders();
                } catch (err: any) {
                  toast.error(err.message || "Could not submit return request");
                } finally {
                  setSubmittingRet(false);
                }
              }}
            >
              {submittingRet ? "Submitting..." : "Submit Return Request"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Report Issue / Dispute Modal */}
      <Dialog open={Boolean(disputeTarget)} onOpenChange={(o) => !o && setDisputeTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Report Order Issue / Dispute</DialogTitle>
            <DialogDescription>Our marketplace resolution team reviews all disputes carefully.</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div>
              <Label className="text-xs">Issue Type</Label>
              <Select value={dispCategory} onValueChange={setDispCategory}>
                <SelectTrigger className="mt-1"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="item_not_received">Item not received</SelectItem>
                  <SelectItem value="damaged_item">Damaged or defective item</SelectItem>
                  <SelectItem value="wrong_item">Wrong product delivered</SelectItem>
                  <SelectItem value="rider_misconduct">Rider misconduct / Delivery issue</SelectItem>
                  <SelectItem value="refund_request">Refund / cancellation request</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label className="text-xs">Subject</Label>
              <Input className="mt-1" value={dispSubject} onChange={(e) => setDispSubject(e.target.value)} />
            </div>
            <div>
              <Label className="text-xs">Description *</Label>
              <Textarea rows={3} className="mt-1" value={dispDesc} onChange={(e) => setDispDesc(e.target.value)} placeholder="Describe the issue..." />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDisputeTarget(null)}>Cancel</Button>
            <Button
              onClick={async () => {
                if (!disputeTarget || !dispDesc.trim()) return toast.error("Please describe the issue");
                const caseNo = `DSP-${Date.now().toString(36).toUpperCase()}`;
                const { error } = await db.from("marketplace_disputes").insert({
                  case_number: caseNo,
                  order_id: disputeTarget.order_id || null,
                  order_item_id: disputeTarget.isModern ? disputeTarget.id : null,
                  legacy_purchase_id: disputeTarget.legacy_purchase_id || null,
                  product_id: disputeTarget.product_id,
                  reporter_id: userId,
                  reporter_role: "buyer",
                  seller_user_id: disputeTarget.seller_user_id,
                  category: dispCategory,
                  subject: dispSubject,
                  description: dispDesc,
                });
                if (error) return toast.error(error.message);
                toast.success(`Dispute ${caseNo} submitted cleanly.`);
                setDisputeTarget(null);
              }}
            >
              Submit Report
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Masked Voice Call Modal */}
      <OrderCallDialog open={callOpen} onOpenChange={setCallOpen} target={callTarget} currentUserId={userId} />

      {/* Order Chat Drawer */}
      {chatTarget && userId && (
        <OrderChat
          purchaseId={chatTarget.purchaseId}
          currentUserId={userId}
          otherUserName={chatTarget.otherUserName}
        />
      )}
    </div>
  );
}
