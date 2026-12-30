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

async function notifyParty(
  serviceClient: any,
  userId: string,
  title: string,
  message: string,
  actionUrl: string
) {
  await serviceClient.from("notifications").insert({
    user_id: userId,
    type: "purchase",
    title,
    message,
    action_url: actionUrl,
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
    .eq("user_id", userId)
    .maybeSingle();
  let email = sellerProf?.email || null;
  if (!email) {
    const { data: userRes } = await serviceClient.auth.admin.getUserById(userId);
    email = userRes?.user?.email || null;
  }
  if (!email) return { emailSent: false };

  const normalizedAction = actionUrl.startsWith("http")
    ? actionUrl
    : `${appOrigin}${actionUrl.startsWith("/") ? actionUrl : `/${actionUrl}`}`;
  const html = `<div style="font-family:Inter,Arial,sans-serif;max-width:560px;margin:0 auto;padding:24px;border:1px solid #e2e8f0;border-radius:12px;"><h2 style="margin:0 0 12px;color:#0f172a;">${title}</h2><p style="margin:0 0 18px;color:#334155;">${message}</p><a href="${normalizedAction}" style="display:inline-block;padding:10px 16px;background:#2563eb;color:#ffffff;text-decoration:none;border-radius:8px;font-weight:600;">Open in STEM Genius</a><p style="margin:20px 0 0;color:#64748b;font-size:12px;">STEM Genius Marketplace Escrow</p></div>`;
  if (resendKey) {
    const r = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${resendKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from: fromAddress, to: [email], subject: title, html }),
    });
    return { emailSent: r.ok };
  }
  const transporter = nodemailer.createTransport({
    host: smtpHost,
    port: smtpPort,
    secure: smtpPort === 465,
    auth: { user: smtpUser, pass: smtpPass },
  });
  await transporter.sendMail({ from: fromAddress || smtpUser, to: email, subject: title, html });
  return { emailSent: true };
}

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
  const anonClient = createClient(supabaseUrl, Deno.env.get("SUPABASE_ANON_KEY") ?? "");
  const serviceClient = createClient(supabaseUrl, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "");

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) return jsonRes({ error: "Missing authorization" }, 401);
    const { data: authData } = await anonClient.auth.getUser(authHeader.replace("Bearer ", ""));
    const caller = authData?.user;
    if (!caller) return jsonRes({ error: "Unauthorized" }, 401);

    const body = await req.json().catch(() => ({}));
    const action = String(body?.action || "");
    const orderItemId = String(body?.orderItemId || "");

    const { data: adminRole } = await serviceClient
      .from("user_roles")
      .select("role")
      .eq("user_id", caller.id)
      .eq("role", "admin")
      .maybeSingle();
    const isAdmin = Boolean(adminRole);

    if (action === "process_due_releases") {
      const { data: count, error } = await serviceClient.rpc("process_due_escrow_releases");
      if (error) throw error;
      return jsonRes({ success: true, released_count: count || 0 });
    }

    if (!orderItemId) return jsonRes({ error: "orderItemId is required" }, 400);

    const { data: item, error: itemErr } = await serviceClient
      .from("marketplace_order_items")
      .select("*, marketplace_orders(*)")
      .eq("id", orderItemId)
      .single();
    if (itemErr || !item) return jsonRes({ error: "Order item not found" }, 404);

    if (action === "buyer_confirm_release") {
      if (caller.id !== item.buyer_id && !isAdmin) return jsonRes({ error: "Forbidden" }, 403);
      if (item.escrow_status === "frozen_dispute") {
        return jsonRes({ error: "Escrow is frozen due to an open dispute. Admin resolution required." }, 409);
      }

      await serviceClient
        .from("marketplace_order_items")
        .update({
          fulfilment_status: item.fulfilment_type === "physical" ? "delivered" : "completed",
          delivered_at: item.delivered_at || new Date().toISOString(),
          updated_at: new Date().toISOString(),
        })
        .eq("id", item.id);

      if (item.legacy_purchase_id) {
        await serviceClient
          .from("book_purchases")
          .update({ delivery_status: "delivered" })
          .eq("id", item.legacy_purchase_id);
      }

      const { data: released, error: relErr } = await serviceClient.rpc("release_pending_order_earnings", {
        p_order_item_id: item.id,
      });
      if (relErr) throw relErr;

      await notifyParty(
        serviceClient,
        item.seller_user_id,
        "Escrow Funds Released!",
        `Buyer confirmed receipt of "${item.title_snapshot}". ₦${Number(item.seller_net_amount).toLocaleString()} has been moved from Escrow Hold into your Available Balance.`,
        "/seller/dashboard?tab=finances"
      );

      return jsonRes({ success: true, released: Boolean(released), escrow_status: "released" });
    }

    if (action === "seller_update_fulfilment") {
      if (caller.id !== item.seller_user_id && !isAdmin) return jsonRes({ error: "Forbidden" }, 403);
      const nextStatus = String(body?.fulfilmentStatus || "");
      const trackingNumber = body?.trackingNumber ? String(body.trackingNumber) : null;
      const trackingCarrier = body?.trackingCarrier ? String(body.trackingCarrier) : null;

      const patch: Record<string, any> = {
        fulfilment_status: nextStatus,
        tracking_number: trackingNumber,
        tracking_carrier: trackingCarrier,
        updated_at: new Date().toISOString(),
      };
      if (nextStatus === "dispatched") patch.dispatched_at = new Date().toISOString();
      if (["delivered", "completed"].includes(nextStatus)) patch.delivered_at = new Date().toISOString();

      await serviceClient.from("marketplace_order_items").update(patch).eq("id", item.id);
      if (item.legacy_purchase_id) {
        await serviceClient
          .from("book_purchases")
          .update({
            delivery_status:
              nextStatus === "dispatched"
                ? "shipped"
                : nextStatus === "delivered" || nextStatus === "completed"
                  ? "delivered"
                  : "processing",
          })
          .eq("id", item.legacy_purchase_id);
      }

      let releaseAt: string | null = null;
      if (["dispatched", "delivered", "completed"].includes(nextStatus) && item.escrow_status === "held") {
        const { data: sched } = await serviceClient.rpc("schedule_order_escrow_release", {
          p_order_item_id: item.id,
        });
        releaseAt = sched || null;
      }

      await notifyParty(
        serviceClient,
        item.buyer_id,
        `Order Update: ${nextStatus.replace(/_/g, " ").toUpperCase()}`,
        `Your order "${item.title_snapshot}" is now ${nextStatus.replace(/_/g, " ")}.${trackingNumber ? ` Tracking: ${trackingCarrier || "Courier"} #${trackingNumber}.` : ""} Confirm receipt once verified to release Escrow.`,
        "/my-orders"
      );

      return jsonRes({ success: true, fulfilment_status: nextStatus, escrow_release_at: releaseAt });
    }

    if (action === "admin_release_escrow") {
      if (!isAdmin) return jsonRes({ error: "Admin required" }, 403);
      const { data: released, error: relErr } = await serviceClient.rpc("release_pending_order_earnings", {
        p_order_item_id: item.id,
      });
      if (relErr) throw relErr;

      if (body?.disputeId) {
        await serviceClient
          .from("marketplace_disputes")
          .update({
            status: "resolved_closed",
            resolution_notes: body?.notes || "Escrow released to seller by administration.",
            resolved_by: caller.id,
            resolved_at: new Date().toISOString(),
          })
          .eq("id", body.disputeId);
      }

      await notifyParty(
        serviceClient,
        item.seller_user_id,
        "Admin Released Escrow Funds",
        `₦${Number(item.seller_net_amount).toLocaleString()} for "${item.title_snapshot}" has been released to your Available Balance.`,
        "/seller/dashboard?tab=finances"
      );

      return jsonRes({ success: true, released: Boolean(released) });
    }

    if (action === "admin_refund_escrow") {
      if (!isAdmin) return jsonRes({ error: "Admin required" }, 403);
      const notes = String(body?.notes || "Escrow refunded to buyer by administrator");
      const order = item.marketplace_orders;
      let stripeRefundId: string | null = null;

      const stripeSecret = Deno.env.get("STRIPE_SECRET_KEY") || "";
      const paymentRef = order?.payment_reference || order?.stripe_session_id || "";

      if (stripeSecret && paymentRef) {
        const stripe = new Stripe(stripeSecret, { apiVersion: "2025-08-27.basil" });
        let paymentIntentId = paymentRef.startsWith("pi_") ? paymentRef : null;
        if (!paymentIntentId && paymentRef.startsWith("cs_")) {
          const sess = await stripe.checkout.sessions.retrieve(paymentRef).catch(() => null);
          if (sess?.payment_intent && typeof sess.payment_intent === "string") {
            paymentIntentId = sess.payment_intent;
          }
        }
        if (paymentIntentId && Number(order?.total_amount || 0) > 0) {
          const orderTotal = Number(order.total_amount);
          const itemLineTotal = Number(item.line_total || 0);
          const sessObj = await stripe.paymentIntents.retrieve(paymentIntentId).catch(() => null);
          const refundParams: Record<string, any> = {
            payment_intent: paymentIntentId,
            reason: "requested_by_customer",
            metadata: { marketplace_order_item_id: item.id, reason: notes },
          };
          if (sessObj?.amount && orderTotal > 0 && itemLineTotal < orderTotal) {
            refundParams.amount = Math.max(50, Math.round((itemLineTotal / orderTotal) * sessObj.amount));
          }
          const refund = await stripe.refunds.create(refundParams);
          stripeRefundId = refund.id;
        }
      }

      const { error: rfErr } = await serviceClient.rpc("admin_refund_escrow_item", {
        p_order_item_id: item.id,
        p_stripe_refund_id: stripeRefundId,
        p_notes: notes,
      });
      if (rfErr) throw rfErr;

      if (body?.disputeId) {
        await serviceClient
          .from("marketplace_disputes")
          .update({
            status: "resolved_refund",
            resolution_notes: notes,
            resolved_by: caller.id,
            resolved_at: new Date().toISOString(),
          })
          .eq("id", body.disputeId);
      }

      await Promise.all([
        notifyParty(
          serviceClient,
          item.buyer_id,
          "Escrow Refund Processed",
          `Your order "${item.title_snapshot}" has been refunded from Escrow.${stripeRefundId ? ` Stripe Refund ID: ${stripeRefundId}.` : ""}`,
          "/my-orders"
        ),
        notifyParty(
          serviceClient,
          item.seller_user_id,
          "Order Refunded from Escrow",
          `Order "${item.title_snapshot}" was refunded from Escrow (${notes}).`,
          "/seller/dashboard?tab=finances"
        ),
      ]);

      return jsonRes({ success: true, stripe_refund_id: stripeRefundId, escrow_status: "refunded" });
    }

    return jsonRes({ error: `Unknown action: ${action}` }, 400);
  } catch (err) {
    console.error("marketplace-escrow-ops error:", err);
    return jsonRes({ error: err instanceof Error ? err.message : "Escrow error" }, 500);
  }
});
