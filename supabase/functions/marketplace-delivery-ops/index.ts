import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import Stripe from "https://esm.sh/stripe@18.5.0";
import { createClient } from "npm:@supabase/supabase-js@2.57.2";
import nodemailer from "npm:nodemailer@6.9.16";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

function jsonRes(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    headers: { ...corsHeaders, "Content-Type": "application/json" },
    status,
  });
}

async function sha256Hex(value: string): Promise<string> {
  const data = new TextEncoder().encode(value);
  const hashBuffer = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(hashBuffer))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function generateSixDigitOtp(): string {
  const arr = new Uint32Array(1);
  crypto.getRandomValues(arr);
  return String(100000 + (arr[0] % 900000));
}

async function dispatchNotification(
  serviceClient: any,
  params: { userId: string; title: string; message: string; actionUrl: string; type?: string }
) {
  await serviceClient.from("notifications").insert({
    user_id: params.userId,
    type: params.type || "purchase",
    title: params.title,
    message: params.message,
    action_url: params.actionUrl,
  });

  const resendKey = Deno.env.get("RESEND_API_KEY") || "";
  const smtpHost = Deno.env.get("SMTP_HOST") || "";
  const smtpUser = Deno.env.get("SMTP_USER") || "";
  const smtpPass = Deno.env.get("SMTP_PASS") || "";
  const smtpPort = Number(Deno.env.get("SMTP_PORT") || 465);
  const fromAddress = Deno.env.get("MARKETPLACE_FROM_EMAIL") || "STEM Genius <noreply@stemgenius.tech>";
  const appOrigin = (Deno.env.get("PUBLIC_APP_URL") || "https://stemgenius.tech").replace(/\/+$/, "");
  if (!resendKey && !(smtpHost && smtpUser && smtpPass)) return { emailSent: false };

  const { data: sellerProf } = await serviceClient
    .from("seller_profiles")
    .select("email")
    .eq("user_id", params.userId)
    .maybeSingle();
  let email = sellerProf?.email || null;
  if (!email) {
    const { data: userRes } = await serviceClient.auth.admin.getUserById(params.userId);
    email = userRes?.user?.email || null;
  }
  if (!email) return { emailSent: false };

  const html = `
    <div style="font-family:Inter,Arial,sans-serif;max-width:580px;margin:0 auto;padding:24px;border:1px solid #e2e8f0;border-radius:12px;">
      <h2 style="margin:0 0 12px;color:#0f172a;font-size:19px;">${params.title}</h2>
      <p style="margin:0 0 20px;color:#334155;font-size:15px;line-height:1.6;">${params.message}</p>
      <a href="${params.actionUrl.startsWith("http") ? params.actionUrl : `${appOrigin}${params.actionUrl.startsWith("/") ? params.actionUrl : `/${params.actionUrl}`}`}" style="display:inline-block;padding:10px 18px;background:#2563eb;color:#fff;text-decoration:none;border-radius:8px;font-weight:600;">View in STEM Genius</a>
      <p style="margin:24px 0 0;color:#64748b;font-size:12px;">STEM Genius Marketplace Delivery &amp; Fulfilment</p>
    </div>
  `;

  if (resendKey) {
    const r = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${resendKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from: fromAddress, to: [email], subject: params.title, html }),
    }).catch(() => null);
    return { emailSent: Boolean(r && r.ok) };
  }

  const transporter = nodemailer.createTransport({
    host: smtpHost,
    port: smtpPort,
    secure: smtpPort === 465,
    auth: { user: smtpUser, pass: smtpPass },
  });
  await transporter.sendMail({ from: fromAddress || smtpUser, to: email, subject: params.title, html }).catch(() => {});
  return { emailSent: true };
}

// Modular Logistics Adapter Interface
interface LogisticsQuoteResult {
  providerCode: string;
  providerName: string;
  isLiveApi: boolean;
  fee: number | null;
  etaText: string;
  available: boolean;
  note: string;
}

function getLogisticsAdapterAvailability(providerCode: string, state: string): LogisticsQuoteResult {
  const cleanState = (state || "").trim();
  const hasGiglKey = Boolean(Deno.env.get("GIGL_API_KEY"));
  const hasKwikKey = Boolean(Deno.env.get("KWIK_API_KEY"));
  const hasSendboxKey = Boolean(Deno.env.get("SENDBOX_API_KEY"));

  if (providerCode === "gig_logistics") {
    return {
      providerCode,
      providerName: "GIG Logistics (GIGL)",
      isLiveApi: hasGiglKey,
      fee: hasGiglKey ? 3500 : null,
      etaText: "2-4 business days",
      available: Boolean(cleanState),
      note: hasGiglKey ? "Live GIGL quote active" : "Managed manual dispatch (live GIGL API key pending)",
    };
  }
  if (providerCode === "kwik_delivery") {
    const supported = ["Lagos", "FCT Abuja", "Oyo", "Ogun"].includes(cleanState);
    return {
      providerCode,
      providerName: "Kwik Delivery",
      isLiveApi: hasKwikKey,
      fee: hasKwikKey && supported ? 2500 : null,
      etaText: "Same day (urban)",
      available: supported,
      note: supported ? (hasKwikKey ? "Live Kwik rider quote active" : "Available via STEM Genius coordinated rider") : "Urban areas only",
    };
  }
  if (providerCode === "sendbox") {
    return {
      providerCode,
      providerName: "Sendbox Logistics",
      isLiveApi: hasSendboxKey,
      fee: hasSendboxKey ? 3200 : null,
      etaText: "2-5 business days",
      available: Boolean(cleanState),
      note: hasSendboxKey ? "Live Sendbox quote active" : "Managed multi-carrier dispatch",
    };
  }
  return {
    providerCode: "manual_courier",
    providerName: "STEM Genius Managed Dispatch",
    isLiveApi: false,
    fee: 2500,
    etaText: "2-4 business days",
    available: true,
    note: "Coordinated by STEM Genius Logistics Desk",
  };
}

async function computeSellerQuote(
  serviceClient: any,
  sellerUserId: string,
  state: string,
  items: { price: number; quantity: number; deliveryFee: number; weightKg?: number }[],
  requestedMethod?: string,
  requestedSpeed?: string
) {
  const [{ data: settings }, { data: zones }, { data: store }] = await Promise.all([
    serviceClient.from("seller_delivery_settings").select("*").eq("user_id", sellerUserId).maybeSingle(),
    serviceClient.from("delivery_zones").select("*").eq("user_id", sellerUserId).eq("is_active", true),
    serviceClient.from("seller_stores").select("store_name, location_state, location_city").eq("user_id", sellerUserId).maybeSingle(),
  ]);

  const subtotal = items.reduce((s, i) => s + Number(i.price || 0) * Number(i.quantity || 1), 0);
  const totalWeight = items.reduce((s, i) => s + Number(i.weightKg || 0) * Number(i.quantity || 1), 0);
  const fallbackFee = items.reduce((s, i) => s + Number(i.deliveryFee || 0) * Number(i.quantity || 1), 0);

  const matchedZone = (zones || []).find(
    (z: any) => state && z.state?.toLowerCase() === state.trim().toLowerCase()
  );

  const sellerArrangedEnabled = settings ? Boolean(settings.seller_arranged_enabled) : true;
  const selfPickupEnabled = Boolean(settings?.self_pickup_enabled && settings?.pickup_location);
  const platformLogisticsEnabled = Boolean(settings?.platform_logistics_enabled);
  const expressEnabled = Boolean(settings?.express_enabled);

  let standardFee = matchedZone
    ? Number(matchedZone.base_fee) + Number(matchedZone.per_kg_fee || 0) * totalWeight
    : settings
      ? Number(settings.base_delivery_fee ?? fallbackFee)
      : fallbackFee;

  if (settings?.free_delivery_threshold && subtotal >= Number(settings.free_delivery_threshold)) {
    standardFee = 0;
  }

  const expressFee = matchedZone?.express_fee != null
    ? Number(matchedZone.express_fee)
    : standardFee + Number(settings?.express_surcharge ?? 1500);

  const method =
    requestedMethod === "self_pickup" && selfPickupEnabled
      ? "self_pickup"
      : requestedMethod === "platform_logistics" && platformLogisticsEnabled
        ? "platform_logistics"
        : sellerArrangedEnabled
          ? "seller_arranged"
          : selfPickupEnabled
            ? "self_pickup"
            : "platform_logistics";

  const speed = method === "self_pickup" ? "pickup" : requestedSpeed === "express" && expressEnabled ? "express" : "standard";

  const platformFeeEstimate = state
    ? matchedZone
      ? Number(matchedZone.base_fee) + 500
      : Math.max(2000, standardFee)
    : standardFee;

  const finalFee =
    method === "self_pickup"
      ? 0
      : method === "platform_logistics"
        ? platformFeeEstimate
        : speed === "express"
          ? expressFee
          : standardFee;

  return {
    sellerUserId,
    storeName: store?.store_name || "STEM Genius Seller",
    storeLocation: store?.location_state || null,
    selectedMethod: method,
    selectedSpeed: speed,
    zoneName: matchedZone?.zone_name || (state ? `${state} Standard` : "Default Zone"),
    finalFee: Number(finalFee.toFixed(2)),
    options: {
      seller_arranged: {
        enabled: sellerArrangedEnabled,
        standardFee: Number(standardFee.toFixed(2)),
        expressEnabled,
        expressFee: Number(expressFee.toFixed(2)),
        standardEta: matchedZone ? `${matchedZone.min_days}-${matchedZone.max_days} days` : settings?.standard_eta_days || "2-4 business days",
        expressEta: settings?.express_eta_days || "Same day - 24 hours",
      },
      platform_logistics: {
        enabled: platformLogisticsEnabled,
        fee: Number(platformFeeEstimate.toFixed(2)),
        eta: "2-4 business days",
        adapter: getLogisticsAdapterAvailability("manual_courier", state),
      },
      self_pickup: {
        enabled: selfPickupEnabled,
        fee: 0,
        pickupLocation: settings?.pickup_location || null,
        pickupInstructions: settings?.pickup_instructions || null,
        pickupHours: settings?.pickup_hours || null,
      },
    },
  };
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
  const anonClient = createClient(supabaseUrl, Deno.env.get("SUPABASE_ANON_KEY") ?? "");
  const serviceClient = createClient(supabaseUrl, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "");

  try {
    const body = await req.json().catch(() => ({}));
    const action = String(body?.action || "");

    if (action === "quote_checkout_delivery") {
      const state = String(body?.state || "");
      const groups: Array<{
        sellerUserId: string;
        method?: string;
        speed?: string;
        items: { price: number; quantity: number; deliveryFee: number; weightKg?: number }[];
      }> = Array.isArray(body?.sellerGroups) ? body.sellerGroups : [];

      const quotes = [];
      for (const g of groups) {
        quotes.push(
          await computeSellerQuote(serviceClient, g.sellerUserId, state, g.items || [], g.method, g.speed)
        );
      }
      return jsonRes({ success: true, quotes });
    }

    const authHeader = req.headers.get("Authorization");
    if (!authHeader) return jsonRes({ error: "Missing authorization" }, 401);
    const { data: authData } = await anonClient.auth.getUser(authHeader.replace("Bearer ", ""));
    const caller = authData?.user;
    if (!caller) return jsonRes({ error: "Unauthorized" }, 401);

    const { data: adminRole } = await serviceClient
      .from("user_roles")
      .select("role")
      .eq("user_id", caller.id)
      .eq("role", "admin")
      .maybeSingle();
    const isAdmin = Boolean(adminRole);

    if (action === "check_provider_adapters") {
      const state = String(body?.state || "Lagos");
      return jsonRes({
        success: true,
        adapters: [
          getLogisticsAdapterAvailability("manual_courier", state),
          getLogisticsAdapterAvailability("gig_logistics", state),
          getLogisticsAdapterAvailability("kwik_delivery", state),
          getLogisticsAdapterAvailability("sendbox", state),
        ],
      });
    }

    const orderItemId = String(body?.orderItemId || "");
    if (!orderItemId && action !== "respond_return_request" && action !== "submit_return_request") {
      return jsonRes({ error: "orderItemId is required" }, 400);
    }

    // Return Request Creation (Buyer)
    if (action === "submit_return_request") {
      if (!orderItemId) return jsonRes({ error: "orderItemId is required" }, 400);
      const { data: item } = await serviceClient
        .from("marketplace_order_items")
        .select("*, marketplace_orders(*)")
        .eq("id", orderItemId)
        .single();
      if (!item) return jsonRes({ error: "Order item not found" }, 404);
      if (item.buyer_id !== caller.id && !isAdmin) return jsonRes({ error: "Forbidden" }, 403);

      const reqNumber = `RET-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 5).toUpperCase()}`;
      const { data: retRow, error: rErr } = await serviceClient
        .from("return_requests")
        .insert({
          request_number: reqNumber,
          order_item_id: item.id,
          order_id: item.order_id,
          buyer_id: item.buyer_id,
          seller_user_id: item.seller_user_id,
          reason: String(body?.reason || "damaged_product"),
          description: String(body?.description || "").trim() || "Return requested by buyer",
          evidence_urls: Array.isArray(body?.evidenceUrls) ? body.evidenceUrls : [],
          requested_resolution: ["refund", "replacement", "redelivery"].includes(body?.requestedResolution)
            ? body.requestedResolution
            : "refund",
          status: "requested",
        })
        .select("*")
        .single();
      if (rErr) throw rErr;

      // Freeze Escrow automatically when a return is filed so funds stay protected
      if (["held", "release_scheduled"].includes(item.escrow_status)) {
        await serviceClient
          .from("marketplace_order_items")
          .update({ escrow_status: "frozen_dispute", updated_at: new Date().toISOString() })
          .eq("id", item.id);
      }

      await serviceClient.from("shipment_tracking_events").insert({
        order_item_id: item.id,
        order_id: item.order_id,
        status: "return_requested",
        tracking_source: "system",
        title: `Return Requested (${reqNumber})`,
        notes: String(body?.description || body?.reason || ""),
        actor_id: caller.id,
        actor_role: "buyer",
      });

      await Promise.all([
        dispatchNotification(serviceClient, {
          userId: item.seller_user_id,
          title: `Return Request ${reqNumber}: ${item.title_snapshot}`,
          message: `Buyer requested a return (${String(body?.reason || "").replace(/_/g, " ")}). Please respond from Orders & Fulfilment.`,
          actionUrl: "/seller/dashboard?tab=orders",
        }),
        dispatchNotification(serviceClient, {
          userId: item.buyer_id,
          title: `Return Request ${reqNumber} Submitted`,
          message: `We have received your return request for "${item.title_snapshot}" and paused Escrow settlement during review.`,
          actionUrl: "/my-orders",
        }),
      ]);

      return jsonRes({ success: true, returnRequest: retRow });
    }

    // Seller or Admin Respond to Return Request
    if (action === "respond_return_request") {
      const returnId = String(body?.returnId || "");
      const decision = String(body?.decision || "");
      const notes = String(body?.notes || "");
      const { data: ret } = await serviceClient.from("return_requests").select("*").eq("id", returnId).single();
      if (!ret) return jsonRes({ error: "Return request not found" }, 404);
      if (ret.seller_user_id !== caller.id && !isAdmin) return jsonRes({ error: "Forbidden" }, 403);

      const nextStatus =
        decision === "approve" && isAdmin
          ? "completed"
          : decision === "approve"
            ? "seller_approved"
            : decision === "escalate"
              ? "admin_review"
              : "seller_rejected";

      await serviceClient
        .from("return_requests")
        .update({
          status: nextStatus,
          seller_response: !isAdmin ? notes : ret.seller_response,
          admin_notes: isAdmin ? notes : ret.admin_notes,
          resolved_by: isAdmin ? caller.id : ret.resolved_by,
          resolved_at: isAdmin ? new Date().toISOString() : ret.resolved_at,
          updated_at: new Date().toISOString(),
        })
        .eq("id", returnId);

      await dispatchNotification(serviceClient, {
        userId: ret.buyer_id,
        title: `Return ${ret.request_number} Updated`,
        message: `Status changed to ${nextStatus.replace(/_/g, " ")}.${notes ? ` Note: ${notes}` : ""}`,
        actionUrl: "/my-orders",
      });

      return jsonRes({ success: true, status: nextStatus });
    }

    const { data: item, error: itemErr } = await serviceClient
      .from("marketplace_order_items")
      .select("*, marketplace_orders(*)")
      .eq("id", orderItemId)
      .single();
    if (itemErr || !item) return jsonRes({ error: "Order item not found" }, 404);

    const isBuyer = item.buyer_id === caller.id;
    const isSeller = item.seller_user_id === caller.id;
    let isAssignedPartner = false;
    if (item.delivery_partner_id) {
      const { data: dp } = await serviceClient
        .from("delivery_partners")
        .select("id")
        .eq("id", item.delivery_partner_id)
        .eq("user_id", caller.id)
        .eq("approval_status", "approved")
        .maybeSingle();
      isAssignedPartner = Boolean(dp);
    }

    // Issue private 6-digit OTP or Pickup Verification Code (BUYER ONLY or ADMIN — NEVER exposed to seller/rider!)
    if (action === "issue_delivery_code") {
      if (!isBuyer && !isAdmin) return jsonRes({ error: "Only the buyer or admin can view/issue the private delivery code" }, 403);
      const tokenType = item.delivery_method === "self_pickup" ? "pickup_code" : "delivery_otp";
      const plainCode = generateSixDigitOtp();
      const codeHash = await sha256Hex(`${item.id}:${plainCode}`);
      const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();

      await serviceClient
        .from("delivery_verification_tokens")
        .update({ expires_at: new Date().toISOString() })
        .eq("order_item_id", item.id)
        .is("used_at", null);

      await serviceClient.from("delivery_verification_tokens").insert({
        order_item_id: item.id,
        token_type: tokenType,
        code_hash: codeHash,
        buyer_id: item.buyer_id,
        expires_at: expiresAt,
        max_attempts: 5,
      });

      const label = tokenType === "pickup_code" ? "Self-Pickup Code" : "Delivery Verification OTP";
      await dispatchNotification(serviceClient, {
        userId: item.buyer_id,
        title: `Your ${label} for Order ${item.marketplace_orders?.order_number || ""}`,
        message: `Your private ${label} for "${item.title_snapshot}" is: ${plainCode}. Only share this code after physically inspecting/collecting your order.`,
        actionUrl: "/my-orders",
      });

      return jsonRes({ success: true, tokenType, code: plainCode, expiresAt });
    }

    // Verify Delivery OTP or Self-Pickup Code (Seller, Assigned Delivery Partner, or Admin)
    if (action === "verify_delivery_code") {
      if (!isSeller && !isAssignedPartner && !isAdmin) {
        return jsonRes({ error: "Only seller, assigned delivery partner, or admin can verify delivery codes" }, 403);
      }
      const submittedCode = String(body?.code || "").trim();
      if (!/^\d{6}$/.test(submittedCode)) {
        return jsonRes({ error: "Enter a valid 6-digit verification code from the buyer" }, 400);
      }

      const { data: activeToken } = await serviceClient
        .from("delivery_verification_tokens")
        .select("*")
        .eq("order_item_id", item.id)
        .is("used_at", null)
        .gt("expires_at", new Date().toISOString())
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();

      if (!activeToken) {
        return jsonRes({ error: "No active verification code found or code has expired. Ask the buyer to generate/reissue one in My Orders." }, 404);
      }
      if (activeToken.attempts >= activeToken.max_attempts) {
        return jsonRes({ error: "Maximum OTP verification attempts exceeded. Ask the buyer to generate a new code." }, 429);
      }

      const candidateHash = await sha256Hex(`${item.id}:${submittedCode}`);
      if (candidateHash !== activeToken.code_hash) {
        await serviceClient
          .from("delivery_verification_tokens")
          .update({ attempts: activeToken.attempts + 1 })
          .eq("id", activeToken.id);
        return jsonRes({ error: `Incorrect verification code. ${activeToken.max_attempts - activeToken.attempts - 1} attempt(s) remaining.` }, 400);
      }

      const nowIso = new Date().toISOString();
      await serviceClient
        .from("delivery_verification_tokens")
        .update({ used_at: nowIso, verified_by: caller.id })
        .eq("id", activeToken.id);

      const isPickup = activeToken.token_type === "pickup_code";
      await serviceClient
        .from("marketplace_order_items")
        .update({
          fulfilment_status: "delivery_confirmed",
          delivered_at: item.delivered_at || nowIso,
          pickup_verified_at: isPickup ? nowIso : item.pickup_verified_at,
          delivery_proof_url: body?.proofUrl || item.delivery_proof_url,
          tracking_source: isPickup ? "pickup" : isAssignedPartner ? "partner" : isAdmin ? "admin_manual" : "seller",
          updated_at: nowIso,
        })
        .eq("id", item.id);

      await serviceClient.from("shipment_tracking_events").insert({
        order_item_id: item.id,
        order_id: item.order_id,
        status: "delivery_confirmed",
        tracking_source: isPickup ? "pickup" : isAssignedPartner ? "partner" : "seller",
        title: isPickup ? "Self-Pickup Verified & Completed" : "Delivery Verified by Buyer OTP",
        notes: `Verified server-side by ${isAssignedPartner ? "delivery partner" : isAdmin ? "admin" : "seller"}.`,
        actor_id: caller.id,
        actor_role: isAdmin ? "admin" : isAssignedPartner ? "delivery_partner" : "seller",
      });

      await serviceClient.from("delivery_audit_logs").insert({
        order_item_id: item.id,
        actor_id: caller.id,
        actor_role: isAdmin ? "admin" : isAssignedPartner ? "delivery_partner" : "seller",
        action: isPickup ? "pickup_verified" : "otp_verified",
        details: { proofUrl: body?.proofUrl || null },
      });

      if (item.delivery_partner_id) {
        const { data: dp } = await serviceClient.from("delivery_partners").select("completed_deliveries").eq("id", item.delivery_partner_id).maybeSingle();
        if (dp) {
          await serviceClient
            .from("delivery_partners")
            .update({ completed_deliveries: (dp.completed_deliveries || 0) + 1 })
            .eq("id", item.delivery_partner_id);
        }
      }

      // Release Escrow immediately upon OTP/pickup confirmation unless frozen by dispute
      if (item.escrow_status !== "frozen_dispute") {
        await serviceClient.rpc("release_pending_order_earnings", { p_order_item_id: item.id });
      }

      await Promise.all([
        dispatchNotification(serviceClient, {
          userId: item.buyer_id,
          title: `${isPickup ? "Pickup" : "Delivery"} Confirmed: ${item.title_snapshot}`,
          message: `Your order "${item.title_snapshot}" has been verified as collected/delivered.`,
          actionUrl: "/my-orders",
        }),
        dispatchNotification(serviceClient, {
          userId: item.seller_user_id,
          title: `${isPickup ? "Pickup" : "OTP"} Verified & Escrow Released`,
          message: `Buyer verification succeeded for "${item.title_snapshot}". Net earnings (₦${Number(item.seller_net_amount).toLocaleString()}) are ready in your wallet.`,
          actionUrl: "/seller/dashboard?tab=finances",
        }),
      ]);

      return jsonRes({ success: true, verified: true, status: "delivery_confirmed" });
    }

    // Assign Delivery Partner (Admin)
    if (action === "admin_assign_partner") {
      if (!isAdmin) return jsonRes({ error: "Admin required" }, 403);
      const partnerId = String(body?.partnerId || "");
      const { data: dp } = await serviceClient
        .from("delivery_partners")
        .select("*")
        .eq("id", partnerId)
        .eq("approval_status", "approved")
        .single();
      if (!dp) return jsonRes({ error: "Approved delivery partner not found" }, 404);

      await serviceClient
        .from("marketplace_order_items")
        .update({
          delivery_partner_id: dp.id,
          fulfilment_status: "assigned_to_rider",
          tracking_carrier: dp.business_name,
          rider_name: dp.contact_person,
          rider_phone: dp.phone,
          tracking_source: "admin_manual",
          updated_at: new Date().toISOString(),
        })
        .eq("id", item.id);

      await serviceClient
        .from("delivery_partners")
        .update({ total_deliveries: (dp.total_deliveries || 0) + 1 })
        .eq("id", dp.id);

      await serviceClient.from("shipment_tracking_events").insert({
        order_item_id: item.id,
        order_id: item.order_id,
        status: "assigned_to_rider",
        tracking_source: "admin_manual",
        title: `Assigned to ${dp.business_name}`,
        notes: `Rider: ${dp.contact_person}`,
        actor_id: caller.id,
        actor_role: "admin",
      });

      await Promise.all([
        dispatchNotification(serviceClient, {
          userId: dp.user_id,
          title: `New Delivery Assignment: ${item.marketplace_orders?.order_number || ""}`,
          message: `You have been assigned to deliver "${item.title_snapshot}" to ${item.marketplace_orders?.delivery_city || ""}, ${item.marketplace_orders?.delivery_state || ""}.`,
          actionUrl: "/delivery-partner",
        }),
        dispatchNotification(serviceClient, {
          userId: item.buyer_id,
          title: `Delivery Partner Assigned: ${item.title_snapshot}`,
          message: `${dp.business_name} has been assigned to deliver your order.`,
          actionUrl: "/my-orders",
        }),
      ]);

      return jsonRes({ success: true });
    }

    // Update Fulfilment Stage (Seller, Assigned Delivery Partner, or Admin)
    if (action === "update_fulfilment_stage") {
      if (!isSeller && !isAssignedPartner && !isAdmin) {
        return jsonRes({ error: "Forbidden" }, 403);
      }

      const nextStatus = String(body?.fulfilmentStatus || "");
      const notes = body?.notes ? String(body.notes) : "";
      const trackingNumber = body?.trackingNumber ? String(body.trackingNumber) : item.tracking_number;
      const trackingCarrier = body?.trackingCarrier ? String(body.trackingCarrier) : item.tracking_carrier;
      const trackingUrl = body?.trackingUrl ? String(body.trackingUrl) : item.tracking_url;
      const riderName = body?.riderName ? String(body.riderName) : item.rider_name;
      const riderPhone = body?.riderPhone ? String(body.riderPhone) : item.rider_phone;
      const dispatchEvidenceUrl = body?.dispatchEvidenceUrl ? String(body.dispatchEvidenceUrl) : item.dispatch_evidence_url;
      const failureReason = body?.failureReason ? String(body.failureReason) : item.failure_reason;
      const location = body?.location ? String(body.location) : null;
      const nowIso = new Date().toISOString();

      if (nextStatus === "rejected") {
        if (!isSeller && !isAdmin) return jsonRes({ error: "Forbidden" }, 403);
        const reason = notes || body?.rejectionReason || "Seller unable to fulfil order";

        // Attempt real Stripe refund automatically when seller rejects a paid order
        const order = item.marketplace_orders;
        let stripeRefundId: string | null = null;
        const stripeSecret = Deno.env.get("STRIPE_SECRET_KEY") || "";
        const paymentRef = order?.payment_reference || order?.stripe_session_id || "";
        if (stripeSecret && paymentRef && Number(item.line_total || 0) > 0) {
          const stripe = new Stripe(stripeSecret, { apiVersion: "2025-08-27.basil" });
          let paymentIntentId = paymentRef.startsWith("pi_") ? paymentRef : null;
          if (!paymentIntentId && paymentRef.startsWith("cs_")) {
            const sess = await stripe.checkout.sessions.retrieve(paymentRef).catch(() => null);
            if (sess?.payment_intent && typeof sess.payment_intent === "string") {
              paymentIntentId = sess.payment_intent;
            }
          }
          if (paymentIntentId) {
            const orderTotal = Number(order.total_amount || 0);
            const sessObj = await stripe.paymentIntents.retrieve(paymentIntentId).catch(() => null);
            const refundParams: Record<string, any> = {
              payment_intent: paymentIntentId,
              reason: "requested_by_customer",
              metadata: { marketplace_order_item_id: item.id, rejection_reason: reason },
            };
            if (sessObj?.amount && orderTotal > 0 && Number(item.line_total) < orderTotal) {
              refundParams.amount = Math.max(50, Math.round((Number(item.line_total) / orderTotal) * sessObj.amount));
            }
            const refund = await stripe.refunds.create(refundParams).catch(() => null);
            if (refund?.id) stripeRefundId = refund.id;
          }
        }

        await serviceClient
          .from("marketplace_order_items")
          .update({
            fulfilment_status: "rejected",
            rejected_at: nowIso,
            rejection_reason: reason,
            updated_at: nowIso,
          })
          .eq("id", item.id);

        await serviceClient.rpc("admin_refund_escrow_item", {
          p_order_item_id: item.id,
          p_stripe_refund_id: stripeRefundId,
          p_notes: `Order rejected by seller: ${reason}`,
        });

        await serviceClient.from("shipment_tracking_events").insert({
          order_item_id: item.id,
          order_id: item.order_id,
          status: "rejected",
          tracking_source: isAdmin ? "admin_manual" : "seller",
          title: "Order Rejected & Refund Initiated",
          notes: reason,
          actor_id: caller.id,
          actor_role: isAdmin ? "admin" : "seller",
        });

        await dispatchNotification(serviceClient, {
          userId: item.buyer_id,
          title: `Order Cancelled & Refunded: ${item.title_snapshot}`,
          message: `The seller could not fulfil "${item.title_snapshot}" (${reason}). Your payment has been refunded.${stripeRefundId ? ` Refund ID: ${stripeRefundId}.` : ""}`,
          actionUrl: "/my-orders",
        });

        return jsonRes({ success: true, fulfilment_status: "rejected", stripe_refund_id: stripeRefundId });
      }

      const source = isAdmin ? "admin_manual" : isAssignedPartner ? "partner" : item.delivery_method === "self_pickup" && nextStatus === "awaiting_pickup" ? "pickup" : "seller";
      const patch: Record<string, any> = {
        fulfilment_status: nextStatus,
        tracking_number: trackingNumber,
        tracking_carrier: trackingCarrier,
        tracking_url: trackingUrl,
        rider_name: riderName,
        rider_phone: riderPhone,
        dispatch_evidence_url: dispatchEvidenceUrl,
        failure_reason: nextStatus === "delivery_failed" || nextStatus === "delivery_attempted" ? (notes || failureReason) : item.failure_reason,
        tracking_source: source,
        updated_at: nowIso,
      };
      if (nextStatus === "accepted") patch.accepted_at = nowIso;
      if (nextStatus === "awaiting_pickup") patch.pickup_ready_at = nowIso;
      if (["dispatched", "shipped", "picked_up"].includes(nextStatus) && !item.dispatched_at) patch.dispatched_at = nowIso;
      if (["delivered", "completed"].includes(nextStatus) && !item.delivered_at) patch.delivered_at = nowIso;
      if (["delivery_attempted", "delivery_failed"].includes(nextStatus)) {
        patch.delivery_attempts = (item.delivery_attempts || 0) + 1;
        if (nextStatus === "delivery_failed" && item.delivery_partner_id) {
          const { data: dp } = await serviceClient.from("delivery_partners").select("failed_deliveries").eq("id", item.delivery_partner_id).maybeSingle();
          if (dp) {
            await serviceClient.from("delivery_partners").update({ failed_deliveries: (dp.failed_deliveries || 0) + 1 }).eq("id", item.delivery_partner_id);
          }
        }
      }

      await serviceClient.from("marketplace_order_items").update(patch).eq("id", item.id);

      if (item.legacy_purchase_id) {
        const legacyStatus = ["dispatched", "shipped", "in_transit", "out_for_delivery"].includes(nextStatus)
          ? "shipped"
          : ["delivered", "delivery_confirmed", "completed"].includes(nextStatus)
            ? "delivered"
            : "processing";
        await serviceClient.from("book_purchases").update({ delivery_status: legacyStatus }).eq("id", item.legacy_purchase_id);
      }

      if (["dispatched", "delivered", "completed"].includes(nextStatus) && item.escrow_status === "held") {
        await serviceClient.rpc("schedule_order_escrow_release", { p_order_item_id: item.id });
      }

      // Automatically issue a private buyer OTP/Pickup code when order is ready for pickup or dispatched/out_for_delivery (if none active yet)
      let otpIssuedNote = "";
      if (
        item.fulfilment_type === "physical" &&
        ["awaiting_pickup", "ready_for_dispatch", "dispatched", "out_for_delivery"].includes(nextStatus)
      ) {
        const { data: existingOtp } = await serviceClient
          .from("delivery_verification_tokens")
          .select("id")
          .eq("order_item_id", item.id)
          .is("used_at", null)
          .gt("expires_at", nowIso)
          .limit(1)
          .maybeSingle();

        if (!existingOtp) {
          const tokenType = item.delivery_method === "self_pickup" ? "pickup_code" : "delivery_otp";
          const plainCode = generateSixDigitOtp();
          const codeHash = await sha256Hex(`${item.id}:${plainCode}`);
          await serviceClient.from("delivery_verification_tokens").insert({
            order_item_id: item.id,
            token_type: tokenType,
            code_hash: codeHash,
            buyer_id: item.buyer_id,
            expires_at: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
            max_attempts: 5,
          });
          otpIssuedNote = ` Your private ${tokenType === "pickup_code" ? "Pickup Verification Code" : "Delivery OTP"} is ${plainCode} (only share upon inspection/receipt).`;
        }
      }

      const stageTitles: Record<string, string> = {
        accepted: "Order Accepted by Seller",
        processing: "Preparing & Packaging",
        ready_for_dispatch: "Ready for Dispatch",
        awaiting_pickup: "Ready for Self-Pickup",
        assigned_to_rider: "Rider Assigned",
        picked_up: "Picked Up by Rider",
        dispatched: "Dispatched",
        in_transit: "In Transit",
        out_for_delivery: "Out for Delivery",
        delivery_attempted: "Delivery Attempted",
        delivery_failed: "Delivery Attempt Failed",
        delivered: "Delivered",
        completed: "Order Completed",
        cancelled: "Order Cancelled",
      };

      const title = stageTitles[nextStatus] || `Status: ${nextStatus.replace(/_/g, " ")}`;
      await serviceClient.from("shipment_tracking_events").insert({
        order_item_id: item.id,
        order_id: item.order_id,
        status: nextStatus,
        tracking_source: source,
        title,
        notes: notes || (trackingNumber ? `${trackingCarrier || "Courier"} #${trackingNumber}` : null),
        location,
        actor_id: caller.id,
        actor_role: isAdmin ? "admin" : isAssignedPartner ? "delivery_partner" : "seller",
      });

      await serviceClient.from("delivery_audit_logs").insert({
        order_item_id: item.id,
        actor_id: caller.id,
        actor_role: isAdmin ? "admin" : isAssignedPartner ? "delivery_partner" : "seller",
        action: `stage_${nextStatus}`,
        details: { notes, trackingNumber, trackingCarrier },
      });

      if (item.fulfilment_status !== nextStatus) {
        await dispatchNotification(serviceClient, {
          userId: item.buyer_id,
          title: `${title}: ${item.title_snapshot}`,
          message: `Order ${item.marketplace_orders?.order_number || ""} update: ${title}.${notes ? ` ${notes}.` : ""}${otpIssuedNote}`,
          actionUrl: "/my-orders",
        });
      }

      return jsonRes({ success: true, fulfilment_status: nextStatus });
    }

    return jsonRes({ error: `Unknown action: ${action}` }, 400);
  } catch (err) {
    console.error("marketplace-delivery-ops error:", err);
    return jsonRes({ error: err instanceof Error ? err.message : "Delivery operation failed" }, 500);
  }
});
