import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  ArrowLeft, ShoppingCart, Trash2, Plus, Minus, CreditCard,
  Truck, ShoppingBag, Package, Tag, Loader2, ShieldCheck
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import {
  CartItem,
  NIGERIAN_STATES,
  clearCartItems,
  getCartItems,
  removeFromCart,
  subscribeCart,
  updateCartItemQty,
} from "@/lib/marketplaceService";

const db = supabase as any;

export default function Cart() {
  const navigate = useNavigate();
  const [user, setUser] = useState<any>(null);
  const [cartItems, setCartItems] = useState<CartItem[]>(() => getCartItems());
  const [promoCode, setPromoCode] = useState("");
  const [appliedPromo, setAppliedPromo] = useState<any>(null);
  const [isLoading, setIsLoading] = useState(false);

  const [deliveryInfo, setDeliveryInfo] = useState({
    address: "",
    city: "",
    state: "",
    phone: "",
  });

  useEffect(() => {
    supabase.auth.getUser().then(({ data }) => {
      setUser(data.user ?? null);
    });
    return subscribeCart(setCartItems);
  }, []);

  const hasPhysical = cartItems.some((i) => i.requiresDelivery);
  const subtotal = cartItems.reduce((s, i) => s + Number(i.price) * i.quantity, 0);
  const deliveryTotal = cartItems.reduce((s, i) => s + (i.requiresDelivery ? Number(i.deliveryFee || 0) * i.quantity : 0), 0);

  let discountAmount = 0;
  if (appliedPromo) {
    const eligibleSub = appliedPromo.user_id
      ? cartItems.filter((i) => i.sellerUserId === appliedPromo.user_id).reduce((s, i) => s + i.price * i.quantity, 0)
      : subtotal;
    if (eligibleSub > 0 && subtotal >= Number(appliedPromo.min_order_amount || 0)) {
      discountAmount =
        appliedPromo.discount_type === "percentage"
          ? Math.round((eligibleSub * Number(appliedPromo.discount_value)) / 100)
          : Math.min(eligibleSub, Number(appliedPromo.discount_value));
    }
  }
  const grandTotal = Math.max(0, subtotal + deliveryTotal - discountAmount);

  const handleApplyPromo = async () => {
    if (!promoCode.trim()) return;
    const { data } = await db
      .from("marketplace_promotions")
      .select("*")
      .eq("code", promoCode.trim().toUpperCase())
      .eq("is_active", true)
      .maybeSingle();

    if (!data) {
      toast.error("Promo code not found or inactive");
      return;
    }
    setAppliedPromo(data);
    toast.success(`Applied ${data.code}: ${data.title}`);
  };

  const handleCheckout = async () => {
    if (cartItems.length === 0) return toast.error("Your cart is empty");
    if (!user) {
      toast.error("Please sign in to complete checkout");
      navigate("/auth?returnUrl=/cart");
      return;
    }
    if (hasPhysical && (!deliveryInfo.address.trim() || !deliveryInfo.city.trim() || !deliveryInfo.state || !deliveryInfo.phone.trim())) {
      toast.error("Please enter your delivery address, city, state and phone number.");
      return;
    }

    setIsLoading(true);
    try {
      const { data, error } = await supabase.functions.invoke("create-checkout", {
        body: {
          cartItems: cartItems.map((c) => ({
            bookId: c.bookId,
            variantId: c.variantId || null,
            quantity: c.quantity,
          })),
          deliveryInfo: hasPhysical ? deliveryInfo : undefined,
          promoCode: appliedPromo?.code || undefined,
        },
      });
      if (error) throw error;

      if (data?.freeOrder) {
        clearCartItems();
        toast.success(`Order ${data.orderNumber} completed!`);
        navigate("/my-orders");
        return;
      }

      if (data?.url) {
        window.location.href = data.url;
      } else {
        throw new Error("Checkout URL was not returned");
      }
    } catch (err: any) {
      toast.error(err.message || "Checkout failed");
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-background flex flex-col">
      <header className="border-b border-border bg-card px-4 sm:px-6 py-4">
        <div className="max-w-6xl mx-auto flex items-center justify-between">
          <div className="flex items-center gap-3">
            <Button variant="ghost" size="icon" onClick={() => navigate("/marketplace")}>
              <ArrowLeft className="w-5 h-5" />
            </Button>
            <div>
              <h1 className="text-xl sm:text-2xl font-bold flex items-center gap-2">
                <ShoppingCart className="w-5 h-5 text-primary" /> Shopping Cart
              </h1>
              <p className="text-xs text-muted-foreground">{cartItems.length} item line(s)</p>
            </div>
          </div>
          {cartItems.length > 0 && (
            <Button variant="outline" size="sm" onClick={() => { clearCartItems(); toast.success("Cart cleared"); }}>
              <Trash2 className="w-4 h-4 mr-1.5" /> Clear Cart
            </Button>
          )}
        </div>
      </header>

      <main className="flex-1 max-w-6xl w-full mx-auto p-4 sm:p-6">
        {cartItems.length === 0 ? (
          <Card className="p-12 text-center space-y-4">
            <ShoppingBag className="w-16 h-16 mx-auto text-muted-foreground/30" />
            <h2 className="text-xl font-bold">Your cart is empty</h2>
            <p className="text-sm text-muted-foreground">Discover books, courses, snacks, cosmetics, stationery & services in the Marketplace.</p>
            <Button onClick={() => navigate("/marketplace")}>Browse Marketplace</Button>
          </Card>
        ) : (
          <div className="grid lg:grid-cols-3 gap-6">
            <div className="lg:col-span-2 space-y-4">
              {cartItems.map((item) => (
                <Card key={`${item.bookId}-${item.variantId || "base"}`} className="p-4 flex gap-4">
                  <div className="w-20 h-24 rounded-lg bg-muted overflow-hidden shrink-0">
                    {item.coverImage ? (
                      <img src={item.coverImage} alt={item.title} className="w-full h-full object-cover" />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center"><Package className="w-6 h-6 text-muted-foreground/40" /></div>
                    )}
                  </div>
                  <div className="flex-1 min-w-0 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <h3 className="font-bold text-sm truncate">{item.title}</h3>
                        <p className="text-xs text-muted-foreground">
                          {item.storeName || "STEM Genius Seller"} · {item.productType}
                          {item.variantName ? ` · ${item.variantName}` : ""}
                        </p>
                      </div>
                      <Button variant="ghost" size="icon" className="text-destructive h-7 w-7" onClick={() => removeFromCart(item.bookId, item.variantId)}>
                        <Trash2 className="w-4 h-4" />
                      </Button>
                    </div>
                    <div className="flex items-center justify-between flex-wrap gap-2">
                      <div className="flex items-center gap-2">
                        <Button size="icon" variant="outline" className="h-7 w-7" onClick={() => updateCartItemQty(item.bookId, item.variantId, -1)}>
                          <Minus className="w-3 h-3" />
                        </Button>
                        <span className="text-sm font-semibold w-6 text-center">{item.quantity}</span>
                        <Button size="icon" variant="outline" className="h-7 w-7" onClick={() => updateCartItemQty(item.bookId, item.variantId, 1)}>
                          <Plus className="w-3 h-3" />
                        </Button>
                      </div>
                      <div className="text-right">
                        <p className="font-bold text-sm text-primary">₦{(item.price * item.quantity).toLocaleString()}</p>
                        {item.requiresDelivery && (
                          <p className="text-[11px] text-muted-foreground flex items-center justify-end gap-1">
                            <Truck className="w-3 h-3" /> +₦{(item.deliveryFee * item.quantity).toLocaleString()} shipping
                          </p>
                        )}
                      </div>
                    </div>
                  </div>
                </Card>
              ))}

              {hasPhysical && (
                <Card className="p-5 space-y-4">
                  <h3 className="font-bold text-sm flex items-center gap-2">
                    <Truck className="w-4 h-4 text-primary" /> Delivery Address (for Physical Items)
                  </h3>
                  <div className="grid sm:grid-cols-2 gap-3">
                    <div className="sm:col-span-2">
                      <Label className="text-xs">Street Address *</Label>
                      <Input className="mt-1" value={deliveryInfo.address} onChange={(e) => setDeliveryInfo({ ...deliveryInfo, address: e.target.value })} />
                    </div>
                    <div>
                      <Label className="text-xs">City *</Label>
                      <Input className="mt-1" value={deliveryInfo.city} onChange={(e) => setDeliveryInfo({ ...deliveryInfo, city: e.target.value })} />
                    </div>
                    <div>
                      <Label className="text-xs">State *</Label>
                      <Select value={deliveryInfo.state} onValueChange={(st) => setDeliveryInfo({ ...deliveryInfo, state: st })}>
                        <SelectTrigger className="mt-1"><SelectValue placeholder="Select state" /></SelectTrigger>
                        <SelectContent>
                          {NIGERIAN_STATES.map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="sm:col-span-2">
                      <Label className="text-xs">Recipient Phone *</Label>
                      <Input className="mt-1" placeholder="+234..." value={deliveryInfo.phone} onChange={(e) => setDeliveryInfo({ ...deliveryInfo, phone: e.target.value })} />
                    </div>
                  </div>
                </Card>
              )}
            </div>

            <div className="space-y-4">
              <Card className="p-5 space-y-4">
                <h2 className="font-bold">Order Summary</h2>
                <div className="flex gap-2">
                  <Input placeholder="Promo code" className="uppercase" value={promoCode} onChange={(e) => setPromoCode(e.target.value)} />
                  <Button variant="outline" onClick={handleApplyPromo}><Tag className="w-4 h-4" /></Button>
                </div>
                {appliedPromo && (
                  <Badge variant="secondary" className="text-xs">Applied: {appliedPromo.code}</Badge>
                )}

                <Separator />
                <div className="space-y-2 text-sm">
                  <div className="flex justify-between"><span className="text-muted-foreground">Subtotal</span><span>₦{subtotal.toLocaleString()}</span></div>
                  <div className="flex justify-between"><span className="text-muted-foreground">Delivery</span><span>₦{deliveryTotal.toLocaleString()}</span></div>
                  {discountAmount > 0 && (
                    <div className="flex justify-between text-emerald-500"><span>Discount</span><span>-₦{discountAmount.toLocaleString()}</span></div>
                  )}
                  <Separator />
                  <div className="flex justify-between font-extrabold text-base">
                    <span>Total</span>
                    <span className="text-primary">₦{grandTotal.toLocaleString()}</span>
                  </div>
                </div>

                <div className="rounded-lg border border-emerald-500/25 bg-emerald-500/5 p-3 text-xs flex items-start gap-2">
                  <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                  <span className="text-muted-foreground leading-relaxed">
                    <strong className="text-foreground">Stripe Escrow Protection:</strong> Funds for physical &amp; service orders are held securely in Escrow until delivery or service completion is confirmed.
                  </span>
                </div>

                <Button className="w-full" size="lg" disabled={isLoading} onClick={handleCheckout}>
                  {isLoading ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <CreditCard className="w-4 h-4 mr-2" />}
                  {grandTotal <= 0 ? "Complete Free Order" : "Proceed to Secure Checkout"}
                </Button>
              </Card>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
