import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  ArrowLeft, ShoppingCart, Trash2, Plus, Minus, CreditCard, Truck, ShoppingBag,
  Package, Tag, Loader2, ShieldCheck, MapPin, Store, CheckCircle2, Zap
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import { Switch } from "@/components/ui/switch";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import {
  CartItem,
  DeliveryAddress,
  NIGERIAN_STATES,
  clearCartItems,
  deleteDeliveryAddress,
  fetchDeliveryAddresses,
  getCartItems,
  quoteCheckoutDelivery,
  removeFromCart,
  saveDeliveryAddress,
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

  // Delivery Address Book
  const [addresses, setAddresses] = useState<DeliveryAddress[]>([]);
  const [selectedAddressId, setSelectedAddressId] = useState<string>("");
  const [addrModalOpen, setAddrModalOpen] = useState(false);
  const [savingAddr, setSavingAddr] = useState(false);
  const [addrDraft, setAddrDraft] = useState({
    id: undefined as string | undefined,
    label: "Home",
    recipient_name: "",
    phone: "",
    state: "Lagos",
    lga: "",
    city: "",
    street_address: "",
    estate: "",
    landmark: "",
    instructions: "",
    is_default: true,
  });

  // Fallback inline address if user has no saved address yet
  const [deliveryInfo, setDeliveryInfo] = useState({
    recipientName: "",
    address: "",
    city: "",
    state: "",
    lga: "",
    landmark: "",
    instructions: "",
    phone: "",
  });

  // Per-seller delivery choices & quotes
  const [sellerChoices, setSellerChoices] = useState<Record<string, { method: string; speed: string }>>({});
  const [sellerQuotes, setSellerQuotes] = useState<Record<string, any>>({});
  const [quoting, setQuoting] = useState(false);

  useEffect(() => {
    supabase.auth.getUser().then(({ data }) => {
      const u = data.user ?? null;
      setUser(u);
      if (u) {
        fetchDeliveryAddresses().then((list) => {
          setAddresses(list);
          const def = list.find((a) => a.is_default) || list[0];
          if (def) setSelectedAddressId(def.id);
        });
      }
    });
    return subscribeCart(setCartItems);
  }, []);

  const hasPhysical = cartItems.some((i) => i.requiresDelivery);

  const selectedAddress = useMemo(
    () => addresses.find((a) => a.id === selectedAddressId) || null,
    [addresses, selectedAddressId]
  );

  const activeDeliveryInfo = useMemo(() => {
    if (selectedAddress) {
      return {
        recipientName: selectedAddress.recipient_name,
        address: [selectedAddress.street_address, selectedAddress.estate].filter(Boolean).join(", "),
        city: selectedAddress.city,
        state: selectedAddress.state,
        lga: selectedAddress.lga || "",
        landmark: selectedAddress.landmark || "",
        instructions: selectedAddress.instructions || "",
        phone: selectedAddress.phone,
      };
    }
    return deliveryInfo;
  }, [selectedAddress, deliveryInfo]);

  // Group physical items by seller so each vendor can use its own delivery method/zone rate
  const sellerPhysicalGroups = useMemo(() => {
    const map = new Map<string, { sellerUserId: string; storeName: string; items: CartItem[] }>();
    for (const item of cartItems) {
      if (!item.requiresDelivery) continue;
      const g = map.get(item.sellerUserId) || {
        sellerUserId: item.sellerUserId,
        storeName: item.storeName || "STEM Genius Seller",
        items: [],
      };
      g.items.push(item);
      map.set(item.sellerUserId, g);
    }
    return Array.from(map.values());
  }, [cartItems]);

  // Refresh live backend quotes whenever cart items, state, or seller delivery selections change
  useEffect(() => {
    if (!hasPhysical || sellerPhysicalGroups.length === 0) {
      setSellerQuotes({});
      return;
    }
    let cancelled = false;
    setQuoting(true);
    quoteCheckoutDelivery({
      state: activeDeliveryInfo.state || "",
      sellerGroups: sellerPhysicalGroups.map((g) => ({
        sellerUserId: g.sellerUserId,
        method: sellerChoices[g.sellerUserId]?.method,
        speed: sellerChoices[g.sellerUserId]?.speed,
        items: g.items.map((i) => ({
          price: i.price,
          quantity: i.quantity,
          deliveryFee: i.deliveryFee,
        })),
      })),
    })
      .then((res) => {
        if (cancelled) return;
        const next: Record<string, any> = {};
        for (const q of res?.quotes || []) next[q.sellerUserId] = q;
        setSellerQuotes(next);
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setQuoting(false);
      });
    return () => {
      cancelled = true;
    };
  }, [hasPhysical, sellerPhysicalGroups, activeDeliveryInfo.state, sellerChoices]);

  const subtotal = cartItems.reduce((s, i) => s + Number(i.price) * i.quantity, 0);
  const deliveryTotal = useMemo(() => {
    if (!hasPhysical) return 0;
    if (Object.keys(sellerQuotes).length > 0) {
      return sellerPhysicalGroups.reduce((sum, g) => {
        const q = sellerQuotes[g.sellerUserId];
        if (q) return sum + Number(q.finalFee || 0);
        return sum + g.items.reduce((s, i) => s + Number(i.deliveryFee || 0) * i.quantity, 0);
      }, 0);
    }
    return cartItems.reduce((s, i) => s + (i.requiresDelivery ? Number(i.deliveryFee || 0) * i.quantity : 0), 0);
  }, [hasPhysical, sellerQuotes, sellerPhysicalGroups, cartItems]);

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

  const handleSaveAddress = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!addrDraft.recipient_name.trim() || !addrDraft.phone.trim() || !addrDraft.city.trim() || !addrDraft.street_address.trim()) {
      toast.error("Recipient name, phone, city, and street address are required");
      return;
    }
    setSavingAddr(true);
    try {
      const saved = await saveDeliveryAddress(addrDraft);
      const list = await fetchDeliveryAddresses();
      setAddresses(list);
      setSelectedAddressId(saved.id);
      setAddrModalOpen(false);
      toast.success("Delivery address saved!");
    } catch (err: any) {
      toast.error(err.message || "Could not save address");
    } finally {
      setSavingAddr(false);
    }
  };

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
    if (hasPhysical) {
      const allPickup = sellerPhysicalGroups.every((g) => sellerChoices[g.sellerUserId]?.method === "self_pickup");
      if (!allPickup && (!activeDeliveryInfo.address.trim() || !activeDeliveryInfo.city.trim() || !activeDeliveryInfo.state || !activeDeliveryInfo.phone.trim())) {
        toast.error("Please select or enter a complete Nigerian delivery address and recipient phone.");
        return;
      }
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
          deliveryAddressId: selectedAddress?.id || null,
          deliveryInfo: hasPhysical ? activeDeliveryInfo : undefined,
          sellerDeliveryChoices: sellerChoices,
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
                <ShoppingCart className="w-5 h-5 text-primary" /> Shopping Cart &amp; Delivery Checkout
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
            <p className="text-sm text-muted-foreground">Discover books, courses, snacks, cosmetics, stationery &amp; services in the Marketplace.</p>
            <Button onClick={() => navigate("/marketplace")}>Browse Marketplace</Button>
          </Card>
        ) : (
          <div className="grid lg:grid-cols-3 gap-6 items-start">
            <div className="lg:col-span-2 space-y-5">
              {/* Cart Items */}
              <div className="space-y-3">
                {cartItems.map((item) => (
                  <Card key={`${item.bookId}-${item.variantId || "base"}`} className="p-4 flex gap-4">
                    <div className="w-20 h-24 rounded-lg bg-muted overflow-hidden shrink-0 cursor-pointer" onClick={() => navigate(`/marketplace/book/${item.bookId}`)}>
                      {item.coverImage ? (
                        <img src={item.coverImage} alt={item.title} className="w-full h-full object-cover" />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center"><Package className="w-6 h-6 text-muted-foreground/40" /></div>
                      )}
                    </div>
                    <div className="flex-1 min-w-0 space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <h3 className="font-bold text-sm truncate cursor-pointer hover:text-primary" onClick={() => navigate(`/marketplace/book/${item.bookId}`)}>{item.title}</h3>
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
                          <Badge variant="outline" className="text-[10px]">
                            {item.requiresDelivery ? "Physical Delivery" : "Instant / Digital / Service"}
                          </Badge>
                        </div>
                      </div>
                    </div>
                  </Card>
                ))}
              </div>

              {/* Delivery Address Book (When Cart Has Physical Items) */}
              {hasPhysical && (
                <Card className="p-5 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="font-bold text-sm flex items-center gap-2">
                      <MapPin className="w-4 h-4 text-primary" /> 1. Select or Add Delivery Address
                    </h3>
                    {user && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          setAddrDraft({
                            id: undefined,
                            label: "Home",
                            recipient_name: "",
                            phone: "",
                            state: "Lagos",
                            lga: "",
                            city: "",
                            street_address: "",
                            estate: "",
                            landmark: "",
                            instructions: "",
                            is_default: addresses.length === 0,
                          });
                          setAddrModalOpen(true);
                        }}
                      >
                        <Plus className="w-3.5 h-3.5 mr-1" /> Add New Address
                      </Button>
                    )}
                  </div>

                  {addresses.length > 0 ? (
                    <div className="grid sm:grid-cols-2 gap-3">
                      {addresses.map((addr) => {
                        const selected = selectedAddressId === addr.id;
                        return (
                          <div
                            key={addr.id}
                            onClick={() => setSelectedAddressId(addr.id)}
                            className={`p-3.5 rounded-xl border cursor-pointer transition-all text-xs space-y-1 ${
                              selected ? "border-primary bg-primary/5 shadow-xs" : "border-border hover:border-primary/40"
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex items-center gap-1.5 font-bold">
                                <Badge variant={selected ? "default" : "outline"} className="text-[10px]">{addr.label}</Badge>
                                <span>{addr.recipient_name}</span>
                              </div>
                              <div className="flex items-center gap-1">
                                {addr.is_default && <Badge variant="secondary" className="text-[9px]">Default</Badge>}
                                <button
                                  type="button"
                                  className="text-muted-foreground hover:text-destructive p-0.5"
                                  onClick={async (e) => {
                                    e.stopPropagation();
                                    await deleteDeliveryAddress(addr.id);
                                    const list = await fetchDeliveryAddresses();
                                    setAddresses(list);
                                    if (selectedAddressId === addr.id) setSelectedAddressId(list[0]?.id || "");
                                  }}
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>
                            <p className="text-muted-foreground">{addr.street_address}{addr.estate ? `, ${addr.estate}` : ""}</p>
                            <p className="text-muted-foreground">{addr.city}{addr.lga ? `, ${addr.lga}` : ""}, {addr.state}</p>
                            {addr.landmark && <p className="text-[11px] text-primary">Landmark: {addr.landmark}</p>}
                            <p className="font-mono text-[11px]">{addr.phone}</p>
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="grid sm:grid-cols-2 gap-3">
                      <div>
                        <Label className="text-xs">Recipient Name *</Label>
                        <Input className="mt-1" value={deliveryInfo.recipientName} onChange={(e) => setDeliveryInfo({ ...deliveryInfo, recipientName: e.target.value })} />
                      </div>
                      <div>
                        <Label className="text-xs">Recipient Phone *</Label>
                        <Input className="mt-1" placeholder="+234..." value={deliveryInfo.phone} onChange={(e) => setDeliveryInfo({ ...deliveryInfo, phone: e.target.value })} />
                      </div>
                      <div className="sm:col-span-2">
                        <Label className="text-xs">Street Address *</Label>
                        <Input className="mt-1" value={deliveryInfo.address} onChange={(e) => setDeliveryInfo({ ...deliveryInfo, address: e.target.value })} />
                      </div>
                      <div>
                        <Label className="text-xs">City / Town *</Label>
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
                      <div>
                        <Label className="text-xs">Nearest Landmark</Label>
                        <Input className="mt-1" placeholder="e.g. Opposite UNILAG Gate" value={deliveryInfo.landmark} onChange={(e) => setDeliveryInfo({ ...deliveryInfo, landmark: e.target.value })} />
                      </div>
                      <div>
                        <Label className="text-xs">Delivery Instructions</Label>
                        <Input className="mt-1" placeholder="Call on arrival / Security gate" value={deliveryInfo.instructions} onChange={(e) => setDeliveryInfo({ ...deliveryInfo, instructions: e.target.value })} />
                      </div>
                    </div>
                  )}
                </Card>
              )}

              {/* Per-Seller Delivery Method Selection (Multi-Vendor Support) */}
              {hasPhysical && sellerPhysicalGroups.length > 0 && (
                <Card className="p-5 space-y-4">
                  <div className="flex items-center justify-between">
                    <h3 className="font-bold text-sm flex items-center gap-2">
                      <Truck className="w-4 h-4 text-primary" /> 2. Choose Delivery Method per Store
                    </h3>
                    {quoting && <Loader2 className="w-4 h-4 animate-spin text-muted-foreground" />}
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Each seller fulfils and tracks their shipment independently. Choose your preferred delivery speed or pickup option per store.
                  </p>

                  <div className="space-y-4">
                    {sellerPhysicalGroups.map((group) => {
                      const q = sellerQuotes[group.sellerUserId];
                      const sel = sellerChoices[group.sellerUserId] || {
                        method: q?.selectedMethod || "seller_arranged",
                        speed: q?.selectedSpeed || "standard",
                      };

                      const setChoice = (method: string, speed = "standard") => {
                        setSellerChoices((prev) => ({ ...prev, [group.sellerUserId]: { method, speed } }));
                      };

                      const opts = q?.options;

                      return (
                        <div key={group.sellerUserId} className="rounded-xl border border-border/80 p-4 space-y-3 bg-muted/15">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <Store className="w-4 h-4 text-primary" />
                              <span className="font-bold text-sm">{q?.storeName || group.storeName}</span>
                              {q?.zoneName && <Badge variant="outline" className="text-[10px]">{q.zoneName}</Badge>}
                            </div>
                            <span className="font-bold text-sm text-primary">
                              Delivery: {q ? `₦${Number(q.finalFee).toLocaleString()}` : "Calculated at checkout"}
                            </span>
                          </div>

                          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2.5 text-xs">
                            {/* Seller-Arranged Standard */}
                            <button
                              type="button"
                              onClick={() => setChoice("seller_arranged", "standard")}
                              className={`text-left p-3 rounded-lg border transition-all ${
                                sel.method === "seller_arranged" && sel.speed !== "express"
                                  ? "border-primary bg-primary/10"
                                  : "border-border bg-background hover:border-primary/40"
                              }`}
                            >
                              <div className="flex justify-between font-semibold">
                                <span>Seller Standard</span>
                                <span>₦{Number(opts?.seller_arranged?.standardFee ?? group.items.reduce((s, i) => s + i.deliveryFee * i.quantity, 0)).toLocaleString()}</span>
                              </div>
                              <p className="text-[11px] text-muted-foreground mt-1">{opts?.seller_arranged?.standardEta || "2-4 business days"}</p>
                            </button>

                            {/* Express if Seller Supports */}
                            {opts?.seller_arranged?.expressEnabled && (
                              <button
                                type="button"
                                onClick={() => setChoice("seller_arranged", "express")}
                                className={`text-left p-3 rounded-lg border transition-all ${
                                  sel.method === "seller_arranged" && sel.speed === "express"
                                    ? "border-primary bg-primary/10"
                                    : "border-border bg-background hover:border-primary/40"
                                }`}
                              >
                                <div className="flex justify-between font-semibold">
                                  <span className="flex items-center gap-1"><Zap className="w-3 h-3 text-amber-500" /> Express</span>
                                  <span>₦{Number(opts.seller_arranged.expressFee).toLocaleString()}</span>
                                </div>
                                <p className="text-[11px] text-muted-foreground mt-1">{opts.seller_arranged.expressEta}</p>
                              </button>
                            )}

                            {/* STEM Genius Logistics */}
                            {opts?.platform_logistics?.enabled && (
                              <button
                                type="button"
                                onClick={() => setChoice("platform_logistics", "standard")}
                                className={`text-left p-3 rounded-lg border transition-all ${
                                  sel.method === "platform_logistics"
                                    ? "border-primary bg-primary/10"
                                    : "border-border bg-background hover:border-primary/40"
                                }`}
                              >
                                <div className="flex justify-between font-semibold">
                                  <span>STEM Genius Logistics</span>
                                  <span>₦{Number(opts.platform_logistics.fee).toLocaleString()}</span>
                                </div>
                                <p className="text-[11px] text-muted-foreground mt-1">{opts.platform_logistics.eta}</p>
                              </button>
                            )}

                            {/* Self-Pickup */}
                            {opts?.self_pickup?.enabled && (
                              <button
                                type="button"
                                onClick={() => setChoice("self_pickup", "pickup")}
                                className={`text-left p-3 rounded-lg border transition-all ${
                                  sel.method === "self_pickup"
                                    ? "border-primary bg-primary/10"
                                    : "border-border bg-background hover:border-primary/40"
                                }`}
                              >
                                <div className="flex justify-between font-semibold text-emerald-600">
                                  <span>Self-Pickup</span>
                                  <span>₦0 (Free)</span>
                                </div>
                                <p className="text-[11px] text-muted-foreground mt-1 line-clamp-1">{opts.self_pickup.pickupLocation}</p>
                              </button>
                            )}
                          </div>

                          {sel.method === "self_pickup" && opts?.self_pickup?.pickupLocation && (
                            <div className="p-2.5 rounded-lg bg-emerald-500/10 border border-emerald-500/20 text-xs flex items-start gap-2">
                              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                              <div>
                                <p className="font-semibold">Pickup Hub: {opts.self_pickup.pickupLocation}</p>
                                {opts.self_pickup.pickupHours && <p className="text-muted-foreground">{opts.self_pickup.pickupHours}</p>}
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </Card>
              )}
            </div>

            <div className="space-y-4">
              <Card className="p-5 space-y-4 sticky top-6">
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
                  <div className="flex justify-between"><span className="text-muted-foreground">Total Delivery</span><span>₦{deliveryTotal.toLocaleString()}</span></div>
                  {discountAmount > 0 && (
                    <div className="flex justify-between text-emerald-500"><span>Discount</span><span>-₦{discountAmount.toLocaleString()}</span></div>
                  )}
                  <Separator />
                  <div className="flex justify-between font-extrabold text-base">
                    <span>Total Payable</span>
                    <span className="text-primary">₦{grandTotal.toLocaleString()}</span>
                  </div>
                </div>

                <div className="rounded-lg border border-emerald-500/25 bg-emerald-500/5 p-3 text-xs flex items-start gap-2">
                  <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                  <span className="text-muted-foreground leading-relaxed">
                    <strong className="text-foreground">Stripe Escrow &amp; Delivery OTP Protection:</strong> Funds for physical &amp; service orders are held securely until confirmed received via private OTP.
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

      {/* Add Address Modal */}
      <Dialog open={addrModalOpen} onOpenChange={setAddrModalOpen}>
        <DialogContent className="max-w-lg max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Save Nigerian Delivery Address</DialogTitle>
            <DialogDescription>Reuse saved addresses cleanly across multi-vendor checkouts.</DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSaveAddress} className="space-y-3.5 text-xs">
            <div className="grid sm:grid-cols-2 gap-3">
              <div>
                <Label>Label</Label>
                <Input className="mt-1" placeholder="Home / Hostel / Office" value={addrDraft.label} onChange={(e) => setAddrDraft({ ...addrDraft, label: e.target.value })} />
              </div>
              <div>
                <Label>Recipient Full Name *</Label>
                <Input className="mt-1" required value={addrDraft.recipient_name} onChange={(e) => setAddrDraft({ ...addrDraft, recipient_name: e.target.value })} />
              </div>
              <div>
                <Label>Recipient Phone *</Label>
                <Input className="mt-1" required placeholder="+234..." value={addrDraft.phone} onChange={(e) => setAddrDraft({ ...addrDraft, phone: e.target.value })} />
              </div>
              <div>
                <Label>State *</Label>
                <Select value={addrDraft.state} onValueChange={(s) => setAddrDraft({ ...addrDraft, state: s })}>
                  <SelectTrigger className="mt-1"><SelectValue /></SelectTrigger>
                  <SelectContent>{NIGERIAN_STATES.map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}</SelectContent>
                </Select>
              </div>
              <div>
                <Label>City / Town *</Label>
                <Input className="mt-1" required value={addrDraft.city} onChange={(e) => setAddrDraft({ ...addrDraft, city: e.target.value })} />
              </div>
              <div>
                <Label>LGA (Optional)</Label>
                <Input className="mt-1" value={addrDraft.lga} onChange={(e) => setAddrDraft({ ...addrDraft, lga: e.target.value })} />
              </div>
              <div className="sm:col-span-2">
                <Label>Street Address *</Label>
                <Input className="mt-1" required value={addrDraft.street_address} onChange={(e) => setAddrDraft({ ...addrDraft, street_address: e.target.value })} />
              </div>
              <div>
                <Label>Estate / Hall / Neighbourhood</Label>
                <Input className="mt-1" value={addrDraft.estate} onChange={(e) => setAddrDraft({ ...addrDraft, estate: e.target.value })} />
              </div>
              <div>
                <Label>Nearest Landmark</Label>
                <Input className="mt-1" value={addrDraft.landmark} onChange={(e) => setAddrDraft({ ...addrDraft, landmark: e.target.value })} />
              </div>
              <div className="sm:col-span-2">
                <Label>Delivery Instructions</Label>
                <Input className="mt-1" placeholder="Call on arrival..." value={addrDraft.instructions} onChange={(e) => setAddrDraft({ ...addrDraft, instructions: e.target.value })} />
              </div>
            </div>
            <div className="flex items-center gap-2">
              <Switch checked={addrDraft.is_default} onCheckedChange={(v) => setAddrDraft({ ...addrDraft, is_default: v })} />
              <Label>Set as default delivery address</Label>
            </div>
            <Button type="submit" className="w-full" disabled={savingAddr}>
              {savingAddr ? "Saving..." : "Save Address"}
            </Button>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
