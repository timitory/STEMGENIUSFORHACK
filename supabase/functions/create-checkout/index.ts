import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import Stripe from "https://esm.sh/stripe@18.5.0";
import { createClient } from "npm:@supabase/supabase-js@2.57.2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

interface CartRequestItem {
  bookId: string;
  variantId?: string | null;
  quantity?: number;
}

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  const anonClient = createClient(
    Deno.env.get("SUPABASE_URL") ?? "",
    Deno.env.get("SUPABASE_ANON_KEY") ?? ""
  );
  const serviceClient = createClient(
    Deno.env.get("SUPABASE_URL") ?? "",
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? ""
  );

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) throw new Error("Missing Authorization header");
    const token = authHeader.replace("Bearer ", "");
    const { data: authData } = await anonClient.auth.getUser(token);
    const user = authData.user;
    if (!user?.email) throw new Error("User not authenticated or email not available");

    const body = await req.json();
    const { bookId, variantId, quantity, cartItems, deliveryInfo, promoCode } = body;

    const requestedItems: CartRequestItem[] = Array.isArray(cartItems) && cartItems.length > 0
      ? cartItems
      : bookId
        ? [{ bookId, variantId: variantId || null, quantity: quantity || 1 }]
        : [];

    if (requestedItems.length === 0) {
      throw new Error("No products specified for checkout");
    }

    const { data: commissionSetting } = await serviceClient
      .from("marketplace_settings")
      .select("value")
      .eq("key", "commission_rate")
      .maybeSingle();
    const defaultCommissionRate = Number((commissionSetting?.value as any)?.rate ?? 0.15);

    const bookIds = Array.from(new Set(requestedItems.map((i) => i.bookId)));
    const { data: products, error: prodErr } = await serviceClient
      .from("books")
      .select("*")
      .in("id", bookIds);

    if (prodErr || !products || products.length === 0) {
      throw new Error("Requested products not found");
    }
    const productMap = new Map(products.map((p: any) => [p.id, p]));

    const variantIds = requestedItems.map((i) => i.variantId).filter(Boolean) as string[];
    const variantMap = new Map<string, any>();
    if (variantIds.length > 0) {
      const { data: variants } = await serviceClient
        .from("product_variants")
        .select("*")
        .in("id", variantIds);
      for (const v of variants || []) variantMap.set(v.id, v);
    }

    const authorIds = Array.from(new Set(products.map((p: any) => p.author_id)));
    const { data: sellerProfiles } = await serviceClient
      .from("seller_profiles")
      .select("id, user_id, application_status, commission_rate_override")
      .in("user_id", authorIds);
    const sellerMap = new Map((sellerProfiles || []).map((s: any) => [s.user_id, s]));

    let subtotalNGN = 0;
    let deliveryTotalNGN = 0;
    const preparedItems: any[] = [];

    for (const reqItem of requestedItems) {
      const prod = productMap.get(reqItem.bookId);
      if (!prod) throw new Error(`Product ${reqItem.bookId} not found`);
      if (!prod.is_approved || prod.is_archived) {
        throw new Error(`"${prod.title}" is not currently available for purchase`);
      }

      const seller = sellerMap.get(prod.author_id);
      if (seller && ["suspended", "rejected", "deactivated"].includes(seller.application_status)) {
        throw new Error(`The store offering "${prod.title}" is temporarily unavailable`);
      }

      const qty = Math.max(1, Math.min(50, Math.floor(Number(reqItem.quantity || 1))));
      const variant = reqItem.variantId ? variantMap.get(reqItem.variantId) : null;
      const availableStock = variant ? Number(variant.stock_quantity ?? 0) : Number(prod.stock_quantity ?? 0);

      if ((prod.requires_delivery || variant) && availableStock < qty) {
        throw new Error(`Insufficient stock for "${prod.title}"${variant ? ` (${variant.name})` : ""}`);
      }

      const unitPrice = prod.is_free ? 0 : Number(variant ? variant.price : prod.price);
      const itemDeliveryFee = prod.requires_delivery ? Number(prod.delivery_fee || 0) * qty : 0;
      const lineTotal = unitPrice * qty + itemDeliveryFee;

      subtotalNGN += unitPrice * qty;
      deliveryTotalNGN += itemDeliveryFee;

      const fulfilmentType =
        prod.product_type === "appointment"
          ? "appointment"
          : prod.product_type === "service"
            ? "service"
            : prod.requires_delivery || prod.product_type === "physical" || prod.book_type === "paperback"
              ? "physical"
              : "digital";

      const commRate = Number(seller?.commission_rate_override ?? defaultCommissionRate);
      preparedItems.push({
        prod,
        variant,
        seller,
        qty,
        unitPrice,
        itemDeliveryFee,
        lineTotal,
        fulfilmentType,
        commRate,
      });
    }

    // Optional promo validation
    let discountTotalNGN = 0;
    let appliedPromoCode: string | null = null;
    if (promoCode && typeof promoCode === "string" && promoCode.trim()) {
      const codeUpper = promoCode.trim().toUpperCase();
      const { data: promo } = await serviceClient
        .from("marketplace_promotions")
        .select("*")
        .eq("code", codeUpper)
        .eq("is_active", true)
        .maybeSingle();

      if (promo) {
        const now = Date.now();
        const afterStart = !promo.starts_at || new Date(promo.starts_at).getTime() <= now;
        const beforeEnd = !promo.expires_at || new Date(promo.expires_at).getTime() >= now;
        const underLimit = !promo.max_uses || promo.used_count < promo.max_uses;
        const meetsMin = subtotalNGN >= Number(promo.min_order_amount || 0);
        if (afterStart && beforeEnd && underLimit && meetsMin) {
          const eligibleSubtotal = promo.user_id
            ? preparedItems
                .filter((p) => p.prod.author_id === promo.user_id)
                .reduce((s, p) => s + p.unitPrice * p.qty, 0)
            : subtotalNGN;

          if (eligibleSubtotal > 0) {
            discountTotalNGN =
              promo.discount_type === "percentage"
                ? Math.round((eligibleSubtotal * Number(promo.discount_value)) / 100)
                : Math.min(eligibleSubtotal, Number(promo.discount_value));
            appliedPromoCode = promo.code;
          }
        }
      }
    }

    const totalAmountNGN = Math.max(0, subtotalNGN + deliveryTotalNGN - discountTotalNGN);
    const orderNumber = `SG-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;

    const { data: order, error: orderErr } = await serviceClient
      .from("marketplace_orders")
      .insert({
        order_number: orderNumber,
        buyer_id: user.id,
        subtotal: subtotalNGN,
        delivery_total: deliveryTotalNGN,
        discount_total: discountTotalNGN,
        total_amount: totalAmountNGN,
        currency: "NGN",
        promo_code: appliedPromoCode,
        payment_provider: totalAmountNGN <= 0 ? "free" : "stripe",
        payment_status: totalAmountNGN <= 0 ? "paid" : "pending",
        delivery_address: deliveryInfo?.address || null,
        delivery_city: deliveryInfo?.city || null,
        delivery_state: deliveryInfo?.state || null,
        delivery_phone: deliveryInfo?.phone || null,
        paid_at: totalAmountNGN <= 0 ? new Date().toISOString() : null,
      })
      .select("*")
      .single();

    if (orderErr || !order) {
      throw new Error(orderErr?.message || "Failed to initialize marketplace order");
    }

    // Free order path (instant fulfilment without Stripe)
    if (totalAmountNGN <= 0) {
      for (const item of preparedItems) {
        const { data: bp } = await serviceClient
          .from("book_purchases")
          .insert({
            book_id: item.prod.id,
            buyer_id: user.id,
            purchase_price: 0,
            delivery_address: deliveryInfo?.address || null,
            delivery_city: deliveryInfo?.city || null,
            delivery_state: deliveryInfo?.state || null,
            delivery_phone: deliveryInfo?.phone || null,
            delivery_fee: 0,
            payment_status: "completed",
            stripe_payment_intent_id: `FREE-${orderNumber}`,
            delivery_status: item.fulfilmentType === "physical" ? "processing" : null,
          })
          .select("id")
          .single();

        const { data: orderItem } = await serviceClient
          .from("marketplace_order_items")
          .insert({
            order_id: order.id,
            buyer_id: user.id,
            product_id: item.prod.id,
            variant_id: item.variant?.id || null,
            seller_user_id: item.prod.author_id,
            seller_id: item.seller?.id || item.prod.seller_id || null,
            store_id: item.prod.store_id || null,
            legacy_purchase_id: bp?.id || null,
            title_snapshot: item.prod.title,
            variant_name: item.variant?.name || null,
            product_type: item.prod.product_type,
            quantity: item.qty,
            unit_price: 0,
            delivery_fee: 0,
            line_total: 0,
            commission_rate: item.commRate,
            commission_amount: 0,
            seller_net_amount: 0,
            fulfilment_type: item.fulfilmentType,
            fulfilment_status: item.fulfilmentType === "digital" ? "access_granted" : "processing",
          })
          .select("id")
          .single();

        if (orderItem?.id) {
          await serviceClient.rpc("settle_marketplace_order_item", {
            p_order_item_id: orderItem.id,
            p_payment_reference: `FREE-${orderNumber}`,
          });
        }
      }

      return new Response(
        JSON.stringify({ freeOrder: true, orderId: order.id, orderNumber }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" }, status: 200 }
      );
    }

    const stripe = new Stripe(Deno.env.get("STRIPE_SECRET_KEY") || "", {
      apiVersion: "2025-08-27.basil",
    });

    const customers = await stripe.customers.list({ email: user.email, limit: 1 });
    const customerId = customers.data.length > 0 ? customers.data[0].id : undefined;

    const exchangeRate = 1420;
    const totalAmountUSD = Math.max(totalAmountNGN / exchangeRate, 0.5);
    const origin = req.headers.get("origin") || "https://stemgenius.netlify.app";

    const isSingleDirect = !Array.isArray(cartItems) && Boolean(bookId);
    const successUrl = isSingleDirect
      ? `${origin}/marketplace/book/${bookId}?payment=success&session_id={CHECKOUT_SESSION_ID}`
      : `${origin}/my-orders?payment=success&session_id={CHECKOUT_SESSION_ID}&order=${orderNumber}`;
    const cancelUrl = isSingleDirect
      ? `${origin}/marketplace/book/${bookId}?payment=cancelled`
      : `${origin}/cart?payment=cancelled`;

    const summaryTitle =
      preparedItems.length === 1
        ? preparedItems[0].prod.title
        : `STEM Genius Marketplace Order (${preparedItems.length} items)`;

    const stripeProduct = await stripe.products.create({
      name: summaryTitle,
      metadata: {
        marketplace_order_id: order.id,
        order_number: orderNumber,
        original_price_ngn: totalAmountNGN.toString(),
      },
    });

    const stripePrice = await stripe.prices.create({
      product: stripeProduct.id,
      unit_amount: Math.round(totalAmountUSD * 100),
      currency: "usd",
    });

    const session = await stripe.checkout.sessions.create({
      customer: customerId,
      customer_email: customerId ? undefined : user.email,
      line_items: [{ price: stripePrice.id, quantity: 1 }],
      mode: "payment",
      success_url: successUrl,
      cancel_url: cancelUrl,
      metadata: {
        marketplace_order_id: order.id,
        order_number: orderNumber,
        book_id: preparedItems[0].prod.id,
        buyer_id: user.id,
      },
    });

    await serviceClient
      .from("marketplace_orders")
      .update({ stripe_session_id: session.id, payment_reference: session.id })
      .eq("id", order.id);

    // Create order items + backward-compatible pending book_purchases rows
    const discountRatio = subtotalNGN > 0 ? discountTotalNGN / subtotalNGN : 0;
    for (const item of preparedItems) {
      const itemDiscount = Math.round(item.unitPrice * item.qty * discountRatio);
      const netLineTotal = Math.max(0, item.lineTotal - itemDiscount);
      const commAmt = Number((netLineTotal * item.commRate).toFixed(2));
      const sellerNet = Number((netLineTotal - commAmt).toFixed(2));

      const { data: bp } = await serviceClient
        .from("book_purchases")
        .insert({
          book_id: item.prod.id,
          buyer_id: user.id,
          purchase_price: netLineTotal,
          delivery_address: deliveryInfo?.address || null,
          delivery_city: deliveryInfo?.city || null,
          delivery_state: deliveryInfo?.state || null,
          delivery_phone: deliveryInfo?.phone || null,
          delivery_fee: item.itemDeliveryFee,
          payment_status: "pending",
          stripe_payment_intent_id: session.id,
          delivery_status: item.fulfilmentType === "physical" ? "pending" : null,
        })
        .select("id")
        .single();

      await serviceClient.from("marketplace_order_items").insert({
        order_id: order.id,
        buyer_id: user.id,
        product_id: item.prod.id,
        variant_id: item.variant?.id || null,
        seller_user_id: item.prod.author_id,
        seller_id: item.seller?.id || item.prod.seller_id || null,
        store_id: item.prod.store_id || null,
        legacy_purchase_id: bp?.id || null,
        title_snapshot: item.prod.title,
        variant_name: item.variant?.name || null,
        product_type: item.prod.product_type,
        quantity: item.qty,
        unit_price: item.unitPrice,
        delivery_fee: item.itemDeliveryFee,
        line_total: netLineTotal,
        commission_rate: item.commRate,
        commission_amount: commAmt,
        seller_net_amount: sellerNet,
        fulfilment_type: item.fulfilmentType,
        fulfilment_status: "pending",
      });
    }

    return new Response(
      JSON.stringify({ url: session.url, orderId: order.id, orderNumber }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" }, status: 200 }
    );
  } catch (error) {
    console.error("Error creating checkout:", error);
    const errorMessage = error instanceof Error ? error.message : "Unknown error";
    return new Response(JSON.stringify({ error: errorMessage }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
      status: 500,
    });
  }
});
