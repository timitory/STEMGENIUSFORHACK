import { useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import {
  ArrowLeft, Package, Download, Clock, CheckCircle2, Truck,
  ShoppingBag, AlertTriangle, Loader2, Lock, ShieldCheck
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { clearCartItems, buyerConfirmOrderReceipt } from "@/lib/marketplaceService";

const db = supabase as any;

const statusConfig: Record<string, { icon: React.ReactNode; color: string; label: string }> = {
  completed: { icon: <CheckCircle2 className="w-3.5 h-3.5" />, color: "bg-emerald-500/10 text-emerald-500 border-emerald-500/20", label: "Completed" },
  access_granted: { icon: <CheckCircle2 className="w-3.5 h-3.5" />, color: "bg-emerald-500/10 text-emerald-500 border-emerald-500/20", label: "Access Granted" },
  delivered: { icon: <CheckCircle2 className="w-3.5 h-3.5" />, color: "bg-emerald-500/10 text-emerald-500 border-emerald-500/20", label: "Delivered" },
  dispatched: { icon: <Truck className="w-3.5 h-3.5" />, color: "bg-blue-500/10 text-blue-500 border-blue-500/20", label: "Dispatched" },
  shipped: { icon: <Truck className="w-3.5 h-3.5" />, color: "bg-blue-500/10 text-blue-500 border-blue-500/20", label: "Shipped" },
  processing: { icon: <Package className="w-3.5 h-3.5" />, color: "bg-purple-500/10 text-purple-500 border-purple-500/20", label: "Processing" },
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
  const [isLoading, setIsLoading] = useState(true);
  const [userId, setUserId] = useState<string | null>(null);

  const [disputeTarget, setDisputeTarget] = useState<any | null>(null);
  const [dispCategory, setDispCategory] = useState("item_not_received");
  const [dispSubject, setDispSubject] = useState("");
  const [dispDesc, setDispDesc] = useState("");

  const loadOrders = async () => {
    setIsLoading(true);
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) {
        navigate("/auth");
        return;
      }
      setUserId(user.id);

      const [oiRes, bpRes] = await Promise.all([
        db
          .from("marketplace_order_items")
          .select("*, marketplace_orders!inner(*), books(title, cover_image_url, product_type, requires_delivery, author_id, pdf_url)")
          .eq("buyer_id", user.id)
          .eq("marketplace_orders.payment_status", "paid")
          .order("created_at", { ascending: false }),
        supabase
          .from("book_purchases")
          .select("*, books!book_purchases_book_id_fkey(title, cover_image_url, product_type, requires_delivery, author_id, pdf_url)")
          .eq("buyer_id", user.id)
          .eq("payment_status", "completed")
          .order("purchased_at", { ascending: false }),
      ]);

      const modernItems = oiRes.data || [];
      const coveredLegacyIds = new Set(modernItems.map((m: any) => m.legacy_purchase_id).filter(Boolean));
      const fallbackLegacy = (bpRes.data || []).filter((bp: any) => !coveredLegacyIds.has(bp.id));

      setOrders(modernItems);
      setLegacyOrders(fallbackLegacy);
    } catch (err: any) {
      toast.error(err.message || "Failed to load orders");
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
            toast.success("Payment verified and order confirmed!");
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
      title_snapshot: l.books?.title || "Product",
      quantity: 1,
      line_total: Number(l.purchase_price) + Number(l.delivery_fee || 0),
      fulfilment_type: l.books?.requires_delivery ? "physical" : "digital",
      fulfilment_status: l.books?.requires_delivery ? (l.delivery_status || "processing") : "access_granted",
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
    return (
      <Card className="p-4 space-y-3">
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
                <h3 className="font-bold text-sm truncate cursor-pointer hover:text-primary" onClick={() => navigate(`/marketplace/book/${item.product_id}`)}>
                  {item.quantity > 1 ? `${item.quantity}× ` : ""}{item.title_snapshot}
                </h3>
                <p className="text-xs text-muted-foreground mt-0.5">
                  {item.marketplace_orders?.order_number ? `${item.marketplace_orders.order_number} · ` : ""}
                  {new Date(item.created_at).toLocaleDateString()}
                </p>
              </div>
              <span className="font-bold text-sm text-primary shrink-0">₦{Number(item.line_total).toLocaleString()}</span>
            </div>

            <div className="flex flex-wrap items-center gap-2 mt-2">
              <Badge variant="outline" className={`text-xs gap-1 ${st.color}`}>
                {st.icon} {st.label}
              </Badge>
              {item.isModern && item.escrow_status && escrowBadgeConfig[item.escrow_status] && (
                <Badge variant="outline" className={`text-xs gap-1 ${escrowBadgeConfig[item.escrow_status].color}`}>
                  {escrowBadgeConfig[item.escrow_status].icon}
                  {escrowBadgeConfig[item.escrow_status].label}
                  {item.escrow_status === "release_scheduled" && item.escrow_release_at
                    ? ` (${new Date(item.escrow_release_at).toLocaleDateString()})`
                    : ""}
                </Badge>
              )}
              {item.tracking_number && (
                <Badge variant="secondary" className="text-[11px]">
                  Tracking: {item.tracking_carrier || "Courier"} #{item.tracking_number}
                </Badge>
              )}
            </div>

            {item.marketplace_orders?.delivery_city && (
              <p className="text-xs text-muted-foreground mt-1.5 flex items-center gap-1">
                <Truck className="w-3 h-3" /> {item.marketplace_orders.delivery_city}, {item.marketplace_orders.delivery_state}
              </p>
            )}
          </div>
        </div>

        <div className="flex flex-wrap gap-2 pt-2 border-t border-border/60">
          <Button size="sm" variant="outline" onClick={() => navigate(`/marketplace/book/${item.product_id}`)}>
            {item.fulfilment_type === "digital" ? <><Download className="w-3.5 h-3.5 mr-1" /> Open Content</> : "View Order & Chat"}
          </Button>
          {item.isModern &&
            item.fulfilment_type !== "digital" &&
            (item.escrow_status === "held" ||
              item.escrow_status === "release_scheduled" ||
              (!item.escrow_status && item.fulfilment_status !== "delivered" && item.fulfilment_status !== "completed")) && (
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
              <ShieldCheck className="w-3.5 h-3.5 mr-1" /> Confirm Received & Release Escrow
            </Button>
          )}
          <Button
            size="sm"
            variant="ghost"
            className="text-amber-600 ml-auto"
            onClick={() => {
              setDisputeTarget(item);
              setDispSubject(`Issue with ${item.title_snapshot}`);
              setDispDesc("");
            }}
          >
            <AlertTriangle className="w-3.5 h-3.5 mr-1" /> Report Issue
          </Button>
        </div>
      </Card>
    );
  };

  return (
    <div className="min-h-screen bg-background pb-12">
      <div className="max-w-4xl mx-auto p-4 sm:p-6 lg:p-8 space-y-6">
        <Button variant="ghost" onClick={() => navigate("/marketplace")}>
          <ArrowLeft className="mr-2 h-4 w-4" /> Back to Marketplace
        </Button>

        <div>
          <h1 className="text-2xl sm:text-3xl font-bold flex items-center gap-3">
            <ShoppingBag className="w-7 h-7 text-primary" /> My Orders
          </h1>
          <p className="text-sm text-muted-foreground mt-1">{allOrders.length} total purchase(s)</p>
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
              <TabsTrigger value="physical">Physical & Services ({physicalOrders.length})</TabsTrigger>
            </TabsList>
            <TabsContent value="all" className="space-y-3">{allOrders.map((o) => <OrderRow key={o.id} item={o} />)}</TabsContent>
            <TabsContent value="digital" className="space-y-3">{digitalOrders.map((o) => <OrderRow key={o.id} item={o} />)}</TabsContent>
            <TabsContent value="physical" className="space-y-3">{physicalOrders.map((o) => <OrderRow key={o.id} item={o} />)}</TabsContent>
          </Tabs>
        )}
      </div>

      <Dialog open={Boolean(disputeTarget)} onOpenChange={(o) => !o && setDisputeTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Report Order Issue / Request Refund</DialogTitle>
            <DialogDescription>Submit a dispute to STEM Genius Marketplace Administration.</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <Select value={dispCategory} onValueChange={setDispCategory}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="item_not_received">Item Not Received</SelectItem>
                <SelectItem value="damaged_or_defective">Damaged or Defective</SelectItem>
                <SelectItem value="not_as_described">Not As Described</SelectItem>
                <SelectItem value="refund_request">Refund Request</SelectItem>
                <SelectItem value="service_issue">Service Not Delivered</SelectItem>
              </SelectContent>
            </Select>
            <Input value={dispSubject} onChange={(e) => setDispSubject(e.target.value)} placeholder="Subject" />
            <Textarea rows={3} value={dispDesc} onChange={(e) => setDispDesc(e.target.value)} placeholder="Explain what happened..." />
          </div>
          <DialogFooter>
            <Button
              onClick={async () => {
                if (!userId || !disputeTarget || !dispDesc.trim()) return;
                const caseNumber = `CASE-${Date.now().toString(36).toUpperCase()}`;
                await db.from("marketplace_disputes").insert({
                  case_number: caseNumber,
                  order_id: disputeTarget.isModern ? disputeTarget.order_id : null,
                  order_item_id: disputeTarget.isModern ? disputeTarget.id : null,
                  legacy_purchase_id: disputeTarget.isModern ? disputeTarget.legacy_purchase_id : disputeTarget.id,
                  product_id: disputeTarget.product_id,
                  reporter_id: userId,
                  reporter_role: "buyer",
                  seller_user_id: disputeTarget.seller_user_id || null,
                  category: dispCategory,
                  subject: dispSubject.trim(),
                  description: dispDesc.trim(),
                });
                toast.success(`Dispute ${caseNumber} submitted for review`);
                setDisputeTarget(null);
              }}
            >
              Submit Complaint
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
