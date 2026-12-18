import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import Stripe from "https://esm.sh/stripe@18.5.0";
import { createClient } from "npm:@supabase/supabase-js@2.57.2";
import nodemailer from "npm:nodemailer@6.9.16";

async function sendWebhookEmail(serviceClient: any, userId: string, subject: string, message: string, actionUrl: string) {
  const resendKey = Deno.env.get("RESEND_API_KEY") || "";
  const smtpHost = Deno.env.get("SMTP_HOST") || "";
  const smtpUser = Deno.env.get("SMTP_USER") || "";
  const smtpPass = Deno.env.get("SMTP_PASS") || "";
  const smtpPort = Number(Deno.env.get("SMTP_PORT") || 465);
  const fromAddress = Deno.env.get("MARKETPLACE_FROM_EMAIL") || "STEM Genius <noreply@stemgenius.tech>";
  const appOrigin = Deno.env.get("PUBLIC_APP_URL") || "https://stemgenius.netlify.app";
  if (!resendKey && !(smtpHost && smtpUser && smtpPass)) return;

  const { data: sellerProf } = await serviceClient.from("seller_profiles").select("email").eq("user_id", userId).maybeSingle();
  let email = sellerProf?.email || null;
  if (!email) {
    const { data: authU } = await serviceClient.auth.admin.getUserById(userId);
    email = authU?.user?.email || null;
  }
  if (!email) return;

  const html = `<div style="font-family:sans-serif;max-width:560px;margin:0 auto;padding:24px;"><h2>${subject}</h2><p>${message}</p><a href="${appOrigin}${actionUrl}">View Details</a></div>`;
  if (resendKey) {
    await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${resendKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from: fromAddress, to: [email], subject, html }),
    }).catch(() => {});
  } else {
    const transporter = nodemailer.createTransport({ host: smtpHost, port: smtpPort, secure: smtpPort === 465, auth: { user: smtpUser, pass: smtpPass } });
    await transporter.sendMail({ from: fromAddress || smtpUser, to: email, subject, html }).catch(() => {});
  }
}

serve(async (req) => {
  const signature = req.headers.get("stripe-signature");
  if (!signature) return new Response("Missing stripe-signature", { status: 400 });

  const stripeSecret = Deno.env.get("STRIPE_SECRET_KEY") || "";
  const webhookSecret =
    Deno.env.get("STRIPE_MARKETPLACE_WEBHOOK_SECRET") ||
    Deno.env.get("STRIPE_WEBHOOK_SECRET") ||
    "";

  if (!webhookSecret) {
    return new Response("Marketplace webhook secret not configured", { status: 503 });
  }

  const stripe = new Stripe(stripeSecret, { apiVersion: "2025-08-27.basil" });
  const serviceClient = createClient(
    Deno.env.get("SUPABASE_URL") ?? "",
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? ""
  );

  let event: Stripe.Event;
  const rawBody = await req.text();
  try {
    event = stripe.webhooks.constructEvent(rawBody, signature, webhookSecret);
  } catch (err) {
    console.error("Webhook signature invalid:", err);
    return new Response("Invalid signature", { status: 400 });
  }

  try {
    if (event.type === "checkout.session.completed") {
      const session = event.data.object as Stripe.Checkout.Session;
      if (session.payment_status !== "paid") return new Response("OK", { status: 200 });

      const orderId = session.metadata?.marketplace_order_id;
      const paymentRef = (session.payment_intent as string) || session.id;

      const { data: order } = orderId
        ? await serviceClient.from("marketplace_orders").select("*").eq("id", orderId).maybeSingle()
        : await serviceClient.from("marketplace_orders").select("*").eq("stripe_session_id", session.id).maybeSingle();

      if (order && order.payment_status !== "paid") {
        await serviceClient
          .from("marketplace_orders")
          .update({
            payment_status: "paid",
            order_status: "paid",
            payment_reference: paymentRef,
            paid_at: new Date().toISOString(),
          })
          .eq("id", order.id);

        await serviceClient
          .from("book_purchases")
          .update({ payment_status: "completed", stripe_payment_intent_id: paymentRef })
          .eq("stripe_payment_intent_id", session.id);

        const { data: items } = await serviceClient
          .from("marketplace_order_items")
          .select("*")
          .eq("order_id", order.id);

        for (const item of items || []) {
          await serviceClient.rpc("settle_marketplace_order_item", {
            p_order_item_id: item.id,
            p_payment_reference: paymentRef,
          });
          await serviceClient.from("shipment_tracking_events").insert({
            order_item_id: item.id,
            order_id: order.id,
            status: "payment_confirmed",
            tracking_source: "system",
            title: "Payment Confirmed & Protected in Escrow",
            notes: item.fulfilment_type === "digital" ? "Digital content unlocked." : "Seller notified to confirm and prepare order.",
            actor_role: "system",
          });
          await serviceClient.from("notifications").insert({
            user_id: item.seller_user_id,
            type: "purchase",
            title: `New Order ${order.order_number}: ${item.title_snapshot}`,
            message: `Payment verified via Stripe. ₦${Number(item.seller_net_amount).toLocaleString()} net credited (${item.fulfilment_type === "digital" ? "instant release" : "held in Escrow"}).`,
            action_url: "/seller/dashboard?tab=orders",
          });
          await sendWebhookEmail(
            serviceClient,
            item.seller_user_id,
            `New Order ${order.order_number}: ${item.title_snapshot}`,
            `You received an order for ${item.quantity}× ${item.title_snapshot}. Fulfil your order from your Seller Centre.`,
            "/seller/dashboard?tab=orders"
          );
        }

        await sendWebhookEmail(
          serviceClient,
          order.buyer_id,
          `Order ${order.order_number} Confirmed`,
          `Your payment of ₦${Number(order.total_amount).toLocaleString()} succeeded and is protected by STEM Genius Escrow.`,
          "/my-orders"
        );
      }
    } else if (event.type === "checkout.session.expired") {
      const session = event.data.object as Stripe.Checkout.Session;
      await serviceClient
        .from("marketplace_orders")
        .update({ payment_status: "failed" })
        .eq("stripe_session_id", session.id)
        .eq("payment_status", "pending");
      await serviceClient
        .from("book_purchases")
        .update({ payment_status: "failed" })
        .eq("stripe_payment_intent_id", session.id)
        .eq("payment_status", "pending");
    } else if (event.type === "charge.refunded") {
      const charge = event.data.object as Stripe.Charge;
      const paymentIntentId = typeof charge.payment_intent === "string" ? charge.payment_intent : "";
      if (paymentIntentId) {
        const { data: order } = await serviceClient
          .from("marketplace_orders")
          .select("id")
          .eq("payment_reference", paymentIntentId)
          .maybeSingle();
        if (order) {
          const { data: items } = await serviceClient
            .from("marketplace_order_items")
            .select("id")
            .eq("order_id", order.id);
          for (const it of items || []) {
            await serviceClient.rpc("admin_refund_escrow_item", {
              p_order_item_id: it.id,
              p_stripe_refund_id: charge.id,
              p_notes: "Stripe charge refunded webhook",
            });
          }
        }
      }
    }
    return new Response("OK", { status: 200 });
  } catch (err) {
    console.error("marketplace-webhook error:", err);
    return new Response("OK", { status: 200 });
  }
});
