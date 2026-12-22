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
  const appOrigin = (Deno.env.get("PUBLIC_APP_URL") || "https://stemgenius.tech").replace(/\/+$/, "");
  if (!resendKey && !(smtpHost && smtpUser && smtpPass)) return;

  const { data: sellerProf } = await serviceClient.from("seller_profiles").select("email").eq("user_id", userId).maybeSingle();
  let email = sellerProf?.email || null;
  if (!email) {
    const { data: authU } = await serviceClient.auth.admin.getUserById(userId);
    email = authU?.user?.email || null;
  }
  if (!email) return;

  const normalizedAction = actionUrl.startsWith("http") ? actionUrl : `${appOrigin}${actionUrl.startsWith("/") ? actionUrl : `/${actionUrl}`}`;
  const html = `<div style="font-family:sans-serif;max-width:560px;margin:0 auto;padding:24px;"><h2>${subject}</h2><p>${message}</p><a href="${normalizedAction}">View Details</a></div>`;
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

function normalizeWhatsAppPhone(rawPhone: string | null | undefined): string | null {
  if (!rawPhone) return null;
  const digits = rawPhone.replace(/[^\d]/g, "");
  if (!digits || digits.length < 10) return null;
  if (digits.startsWith("00")) return digits.slice(2);
  if (digits.startsWith("0") && digits.length === 11) return `234${digits.slice(1)}`;
  if (digits.length === 10 && /^[789]/.test(digits)) return `234${digits}`;
  return digits;
}

async function sendSellerWhatsAppAlert(serviceClient: any, sellerUserId: string, order: any, sellerItems: any[], appOrigin: string) {
  const { data: settingRow } = await serviceClient
    .from("marketplace_settings")
    .select("value")
    .eq("key", "seller_onboarding_requirements")
    .maybeSingle();
  if (settingRow?.value?.send_whatsapp_order_alerts === false) return;

  const metaToken = Deno.env.get("WHATSAPP_ACCESS_TOKEN") || "";
  const metaPhoneId = Deno.env.get("WHATSAPP_PHONE_NUMBER_ID") || "";
  const twilioSid = Deno.env.get("TWILIO_ACCOUNT_SID") || "";
  const twilioToken = Deno.env.get("TWILIO_AUTH_TOKEN") || "";
  const twilioFrom = Deno.env.get("TWILIO_WHATSAPP_FROM") || "";
  if (!(metaToken && metaPhoneId) && !(twilioSid && twilioToken && twilioFrom)) return;

  const { data: sellerProf } = await serviceClient.from("seller_profiles").select("phone, business_name, first_name").eq("user_id", sellerUserId).maybeSingle();
  const { data: store } = await serviceClient.from("seller_stores").select("support_phone, store_name").eq("user_id", sellerUserId).maybeSingle();
  const recipientDigits = normalizeWhatsAppPhone(store?.support_phone || sellerProf?.phone);
  if (!recipientDigits) return;

  const storeLabel = store?.store_name || sellerProf?.business_name || sellerProf?.first_name || "Seller";
  const grossSum = sellerItems.reduce((acc, it) => acc + Number(it.line_total || 0), 0);
  const netSum = sellerItems.reduce((acc, it) => acc + Number(it.seller_net_amount || 0), 0);
  const deliveryFeeSum = sellerItems.reduce((acc, it) => acc + Number(it.delivery_fee || 0), 0);
  const itemsText = sellerItems
    .map((it) => `• ${it.quantity}× ${it.title_snapshot}${it.variant_name ? ` (${it.variant_name})` : ""} — ₦${Number(it.line_total || 0).toLocaleString()}`)
    .join("\n");
  const destLabel = [order.delivery_city, order.delivery_state].filter(Boolean).join(", ");
  const hasEscrow = sellerItems.some((it) => it.fulfilment_type !== "digital");

  const bodyText =
    `STEM Genius Order Alert (${order.order_number})\n` +
    `Hello ${storeLabel},\n` +
    `A buyer's payment has been confirmed!\n\n` +
    `Items Ordered:\n${itemsText}\n` +
    (deliveryFeeSum > 0 ? `Delivery Fee: ₦${deliveryFeeSum.toLocaleString()}\n` : "") +
    (destLabel ? `Destination: ${destLabel}\n` : "") +
    `Order Total: ₦${grossSum.toLocaleString()}\n` +
    `Your Net Earnings: ₦${netSum.toLocaleString()} (${hasEscrow ? "Escrow Protected" : "Instant Digital"})\n\n` +
    `Manage & fulfil order: ${appOrigin}/seller/dashboard?tab=orders`;

  if (metaToken && metaPhoneId) {
    const apiVer = Deno.env.get("WHATSAPP_API_VERSION") || "v20.0";
    const templateName = Deno.env.get("WHATSAPP_TEMPLATE_NAME") || "";
    const templateLang = Deno.env.get("WHATSAPP_TEMPLATE_LANG") || "en_US";

    const payload = templateName
      ? {
          messaging_product: "whatsapp",
          recipient_type: "individual",
          to: recipientDigits,
          type: "template",
          template: {
            name: templateName,
            language: { code: templateLang },
            components: [
              {
                type: "body",
                parameters: [
                  { type: "text", text: storeLabel },
                  { type: "text", text: String(order.order_number || "") },
                  { type: "text", text: itemsText.replace(/\n/g, " | ").slice(0, 900) },
                  { type: "text", text: `₦${grossSum.toLocaleString()}` },
                ],
              },
            ],
          },
        }
      : {
          messaging_product: "whatsapp",
          recipient_type: "individual",
          to: recipientDigits,
          type: "text",
          text: { preview_url: false, body: bodyText },
        };

    const r = await fetch(`https://graph.facebook.com/${apiVer}/${metaPhoneId}/messages`, {
      method: "POST",
      headers: { Authorization: `Bearer ${metaToken}`, "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }).catch(() => null);
    if (r && !r.ok) {
      const errBody = await r.text().catch(() => "");
      console.error("Meta WhatsApp webhook alert error:", r.status, errBody);
    }
    return;
  }

  const normalizedFrom = twilioFrom.startsWith("whatsapp:") ? twilioFrom : `whatsapp:${twilioFrom}`;
  const form = new URLSearchParams({ From: normalizedFrom, To: `whatsapp:+${recipientDigits}`, Body: bodyText });
  await fetch(`https://api.twilio.com/2010-04-01/Accounts/${twilioSid}/Messages.json`, {
    method: "POST",
    headers: { Authorization: "Basic " + btoa(`${twilioSid}:${twilioToken}`), "Content-Type": "application/x-www-form-urlencoded" },
    body: form.toString(),
  }).catch(() => {});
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

        const appOrigin = (Deno.env.get("PUBLIC_APP_URL") || "https://stemgenius.tech").replace(/\/+$/, "");
        const itemsBySeller = new Map<string, any[]>();
        for (const it of items || []) {
          if (!it.seller_user_id) continue;
          const list = itemsBySeller.get(it.seller_user_id) || [];
          list.push(it);
          itemsBySeller.set(it.seller_user_id, list);
        }
        for (const [sellerUid, sellerItems] of itemsBySeller.entries()) {
          await sendSellerWhatsAppAlert(serviceClient, sellerUid, order, sellerItems, appOrigin).catch(() => {});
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
