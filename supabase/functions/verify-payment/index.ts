import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import Stripe from "https://esm.sh/stripe@18.5.0";
import { createClient } from "npm:@supabase/supabase-js@2.57.2";
import nodemailer from "npm:nodemailer@6.9.16";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

async function sendRealTimeEmail(serviceClient: any, userId: string, subject: string, message: string, actionUrl: string) {
  const resendKey = Deno.env.get("RESEND_API_KEY") || "";
  const smtpHost = Deno.env.get("SMTP_HOST") || "";
  const smtpUser = Deno.env.get("SMTP_USER") || "";
  const smtpPass = Deno.env.get("SMTP_PASS") || "";
  const smtpPort = Number(Deno.env.get("SMTP_PORT") || 465);
  const fromAddress = Deno.env.get("MARKETPLACE_FROM_EMAIL") || "STEM Genius <noreply@stemgenius.tech>";
  const appOrigin = (Deno.env.get("PUBLIC_APP_URL") || "https://stemgenius.tech").replace(/\/+$/, "");
  if (!resendKey && !(smtpHost && smtpUser && smtpPass)) return false;

  const { data: sellerProf } = await serviceClient.from("seller_profiles").select("email").eq("user_id", userId).maybeSingle();
  let email = sellerProf?.email || null;
  if (!email) {
    const { data: authU } = await serviceClient.auth.admin.getUserById(userId);
    email = authU?.user?.email || null;
  }
  if (!email) return false;

  const normalizedAction = actionUrl.startsWith("http") ? actionUrl : `${appOrigin}${actionUrl.startsWith("/") ? actionUrl : `/${actionUrl}`}`;
  const html = `<div style="font-family:Inter,Arial,sans-serif;max-width:560px;margin:0 auto;padding:24px;border:1px solid #e2e8f0;border-radius:12px;"><h2 style="margin:0 0 12px;">${subject}</h2><p style="margin:0 0 18px;color:#334155;">${message}</p><a href="${normalizedAction}" style="display:inline-block;padding:10px 16px;background:#2563eb;color:#fff;text-decoration:none;border-radius:8px;font-weight:600;">View Order</a></div>`;
  if (resendKey) {
    const r = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${resendKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from: fromAddress, to: [email], subject, html }),
    });
    return r.ok;
  }
  const transporter = nodemailer.createTransport({ host: smtpHost, port: smtpPort, secure: smtpPort === 465, auth: { user: smtpUser, pass: smtpPass } });
  await transporter.sendMail({ from: fromAddress || smtpUser, to: email, subject, html });
  return true;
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

async function sendSellerWhatsAppAlert(
  serviceClient: any,
  sellerUserId: string,
  order: any,
  sellerItems: any[],
  appOrigin: string
): Promise<{ sent: boolean; provider: string; error?: string }> {
  const { data: settingRow } = await serviceClient
    .from("marketplace_settings")
    .select("value")
    .eq("key", "seller_onboarding_requirements")
    .maybeSingle();
  if (settingRow?.value?.send_whatsapp_order_alerts === false) {
    return { sent: false, provider: "disabled_by_admin" };
  }

  const metaToken = Deno.env.get("WHATSAPP_ACCESS_TOKEN") || "";
  const metaPhoneId = Deno.env.get("WHATSAPP_PHONE_NUMBER_ID") || "";
  const twilioSid = Deno.env.get("TWILIO_ACCOUNT_SID") || "";
  const twilioToken = Deno.env.get("TWILIO_AUTH_TOKEN") || "";
  const twilioFrom = Deno.env.get("TWILIO_WHATSAPP_FROM") || "";

  if (!(metaToken && metaPhoneId) && !(twilioSid && twilioToken && twilioFrom)) {
    return { sent: false, provider: "none" };
  }

  const { data: sellerProf } = await serviceClient
    .from("seller_profiles")
    .select("phone, business_name, first_name")
    .eq("user_id", sellerUserId)
    .maybeSingle();
  const { data: store } = await serviceClient
    .from("seller_stores")
    .select("support_phone, store_name")
    .eq("user_id", sellerUserId)
    .maybeSingle();

  const recipientDigits = normalizeWhatsAppPhone(store?.support_phone || sellerProf?.phone);
  if (!recipientDigits) return { sent: false, provider: "none", error: "Seller phone unavailable" };

  const storeLabel = store?.store_name || sellerProf?.business_name || sellerProf?.first_name || "Seller";
  const grossSum = sellerItems.reduce((acc, it) => acc + Number(it.line_total || 0), 0);
  const netSum = sellerItems.reduce((acc, it) => acc + Number(it.seller_net_amount || 0), 0);
  const deliveryFeeSum = sellerItems.reduce((acc, it) => acc + Number(it.delivery_fee || 0), 0);
  const itemsText = sellerItems
    .map(
      (it) =>
        `• ${it.quantity}× ${it.title_snapshot}${it.variant_name ? ` (${it.variant_name})` : ""} — ₦${Number(it.line_total || 0).toLocaleString()}`
    )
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
      console.error("Meta WhatsApp API error:", r.status, errBody);
      return { sent: false, provider: "meta_cloud_api", error: errBody || `HTTP ${r.status}` };
    }
    return { sent: Boolean(r && r.ok), provider: "meta_cloud_api" };
  }

  const normalizedFrom = twilioFrom.startsWith("whatsapp:") ? twilioFrom : `whatsapp:${twilioFrom}`;
  const form = new URLSearchParams({
    From: normalizedFrom,
    To: `whatsapp:+${recipientDigits}`,
    Body: bodyText,
  });
  const authHeader = "Basic " + btoa(`${twilioSid}:${twilioToken}`);
  const r = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${twilioSid}/Messages.json`, {
    method: "POST",
    headers: { Authorization: authHeader, "Content-Type": "application/x-www-form-urlencoded" },
    body: form.toString(),
  }).catch(() => null);
  return { sent: Boolean(r && r.ok), provider: "twilio_whatsapp" };
}

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  const serviceClient = createClient(
    Deno.env.get("SUPABASE_URL") ?? "",
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? ""
  );

  try {
    const { sessionId } = await req.json();
    if (!sessionId) throw new Error("Session ID is required");

    const stripe = new Stripe(Deno.env.get("STRIPE_SECRET_KEY") || "", {
      apiVersion: "2025-08-27.basil",
    });

    const session = await stripe.checkout.sessions.retrieve(sessionId);

    if (session.payment_status === "paid") {
      const paymentRef = (session.payment_intent as string) || sessionId;
      const tutoringFundingId = session.metadata?.tutoring_funding_id;

      if (tutoringFundingId) {
        const { data: settleRes } = await serviceClient.rpc("settle_tutoring_funding_record", {
          p_funding_id: tutoringFundingId,
          p_payment_intent: paymentRef,
          p_stripe_session_id: session.id,
        });
        const { data: fRec } = await serviceClient
          .from("tutoring_funding_records")
          .select("student_id, tutor_id, request_id, programme_id, amount_gross")
          .eq("id", tutoringFundingId)
          .maybeSingle();

        if (fRec && !(settleRes as any)?.already_settled) {
          await serviceClient.from("notifications").insert({
            user_id: fRec.student_id,
            type: "system",
            title: "Tutoring Funding Confirmed",
            message: `Your payment of ₦${Number(fRec.amount_gross || 0).toLocaleString()} is confirmed and protected in STEM Genius Escrow.`,
            action_url: fRec.programme_id ? "/my-bookings?tab=programmes" : "/tutors?tab=my-requests",
          });
          await sendRealTimeEmail(
            serviceClient,
            fRec.student_id,
            "Tutoring Funding Confirmed",
            `Your payment of ₦${Number(fRec.amount_gross || 0).toLocaleString()} is verified and held safely until lessons are completed.`,
            fRec.programme_id ? "/my-bookings?tab=programmes" : "/tutors?tab=my-requests"
          );
          if (fRec.tutor_id) {
            const { data: tp } = await serviceClient
              .from("tutor_profiles")
              .select("user_id")
              .eq("id", fRec.tutor_id)
              .maybeSingle();
            if (tp?.user_id) {
              await serviceClient.from("notifications").insert({
                user_id: tp.user_id,
                type: "system",
                title: "Tutoring Programme Funded",
                message: `Student payment of ₦${Number(fRec.amount_gross || 0).toLocaleString()} was confirmed. Sessions are now active!`,
                action_url: "/tutor/dashboard",
              });
              await sendRealTimeEmail(
                serviceClient,
                tp.user_id,
                "Tutoring Programme Funded",
                `Student payment of ₦${Number(fRec.amount_gross || 0).toLocaleString()} was confirmed. You can now launch scheduled lessons.`,
                "/tutor/dashboard"
              );
            }
          }
        }

        return new Response(
          JSON.stringify({
            success: true,
            status: "paid",
            tutoringFundingId,
          }),
          { headers: { ...corsHeaders, "Content-Type": "application/json" }, status: 200 }
        );
      }

      const orderIdFromMeta = session.metadata?.marketplace_order_id;

      let order: any = null;
      if (orderIdFromMeta) {
        const { data: ord } = await serviceClient.from("marketplace_orders").select("*").eq("id", orderIdFromMeta).maybeSingle();
        order = ord;
      } else {
        const { data: ord } = await serviceClient.from("marketplace_orders").select("*").eq("stripe_session_id", sessionId).maybeSingle();
        order = ord;
      }

      const wasAlreadyPaid = order?.payment_status === "paid";

      if (order && !wasAlreadyPaid) {
        await serviceClient
          .from("marketplace_orders")
          .update({
            payment_status: "paid",
            order_status: "paid",
            payment_reference: paymentRef,
            paid_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
          })
          .eq("id", order.id);

        if (order.promo_code) {
          const { data: promo } = await serviceClient
            .from("marketplace_promotions")
            .select("id, used_count")
            .eq("code", order.promo_code)
            .maybeSingle();
          if (promo) {
            await serviceClient
              .from("marketplace_promotions")
              .update({ used_count: (promo.used_count || 0) + 1 })
              .eq("id", promo.id);
          }
        }
      }

      const { data: updatedPurchases } = await serviceClient
        .from("book_purchases")
        .update({ payment_status: "completed", stripe_payment_intent_id: paymentRef })
        .eq("stripe_payment_intent_id", sessionId)
        .select("*, books!book_purchases_book_id_fkey(author_id, title, requires_delivery)");

      if (order) {
        const { data: orderItems } = await serviceClient
          .from("marketplace_order_items")
          .select("*")
          .eq("order_id", order.id);

        for (const item of orderItems || []) {
          await serviceClient.rpc("settle_marketplace_order_item", {
            p_order_item_id: item.id,
            p_payment_reference: paymentRef,
          });

          if (!wasAlreadyPaid) {
            await serviceClient.from("shipment_tracking_events").insert({
              order_item_id: item.id,
              order_id: order.id,
              status: "payment_confirmed",
              tracking_source: "system",
              title: "Payment Confirmed & Protected in Escrow",
              notes: item.fulfilment_type === "digital" ? "Digital content unlocked immediately." : "Seller notified to accept and prepare your order.",
              actor_role: "system",
            });
            const escrowNote =
              item.fulfilment_type === "digital"
                ? `Instant digital sale settled (₦${Number(item.seller_net_amount).toLocaleString()} net).`
                : `Funds held safely in STEM Genius Escrow (₦${Number(item.seller_net_amount).toLocaleString()} net) and release automatically after delivery confirmation.`;
            const sellerSubject = `New Order ${order.order_number}: ${item.title_snapshot}`;
            const sellerMsg = `${item.quantity}× ${item.title_snapshot}. ${escrowNote}`;

            await serviceClient.from("notifications").insert({
              user_id: item.seller_user_id,
              type: "purchase",
              title: sellerSubject,
              message: sellerMsg,
              action_url: "/seller/dashboard?tab=orders",
            });
            await sendRealTimeEmail(serviceClient, item.seller_user_id, sellerSubject, sellerMsg, "/seller/dashboard?tab=orders");
          }
        }

        if (!wasAlreadyPaid) {
          const appOrigin = (Deno.env.get("PUBLIC_APP_URL") || "https://stemgenius.tech").replace(/\/+$/, "");
          const itemsBySeller = new Map<string, any[]>();
          for (const it of orderItems || []) {
            if (!it.seller_user_id) continue;
            const list = itemsBySeller.get(it.seller_user_id) || [];
            list.push(it);
            itemsBySeller.set(it.seller_user_id, list);
          }
          for (const [sellerUid, sellerItems] of itemsBySeller.entries()) {
            await sendSellerWhatsAppAlert(serviceClient, sellerUid, order, sellerItems, appOrigin).catch((e) =>
              console.error("WhatsApp alert skipped/error:", e)
            );
          }

          const buyerSubject = `Order ${order.order_number} Confirmed & Escrow Protected`;
          const buyerMsg = `Your payment of ₦${Number(order.total_amount).toLocaleString()} was verified. Physical & service payments are protected in STEM Genius Escrow until completion.`;
          await serviceClient.from("notifications").insert({
            user_id: order.buyer_id,
            type: "purchase",
            title: buyerSubject,
            message: buyerMsg,
            action_url: "/my-orders",
          });
          await sendRealTimeEmail(serviceClient, order.buyer_id, buyerSubject, buyerMsg, "/my-orders");
        }
      }

      for (const purchase of updatedPurchases || []) {
        const sellerId = (purchase as any).books?.author_id;
        if (sellerId) {
          await serviceClient.from("seller_notifications").insert({
            seller_id: sellerId,
            purchase_id: purchase.id,
            type: "new_order",
          });
        }
      }

      return new Response(
        JSON.stringify({
          success: true,
          status: "paid",
          orderId: order?.id,
          orderNumber: order?.order_number,
          purchaseId: updatedPurchases?.[0]?.id,
        }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" }, status: 200 }
      );
    }

    return new Response(
      JSON.stringify({ success: false, status: session.payment_status }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" }, status: 200 }
    );
  } catch (error) {
    console.error("Error verifying payment:", error);
    const errorMessage = error instanceof Error ? error.message : "Unknown error";
    return new Response(
      JSON.stringify({ error: errorMessage }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" }, status: 500 }
    );
  }
});
