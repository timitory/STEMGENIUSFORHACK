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
  const appOrigin = Deno.env.get("PUBLIC_APP_URL") || "https://stemgenius.netlify.app";
  if (!resendKey && !(smtpHost && smtpUser && smtpPass)) return false;

  const { data: sellerProf } = await serviceClient.from("seller_profiles").select("email").eq("user_id", userId).maybeSingle();
  let email = sellerProf?.email || null;
  if (!email) {
    const { data: authU } = await serviceClient.auth.admin.getUserById(userId);
    email = authU?.user?.email || null;
  }
  if (!email) return false;

  const html = `<div style="font-family:Inter,Arial,sans-serif;max-width:560px;margin:0 auto;padding:24px;border:1px solid #e2e8f0;border-radius:12px;"><h2 style="margin:0 0 12px;">${subject}</h2><p style="margin:0 0 18px;color:#334155;">${message}</p><a href="${appOrigin}${actionUrl}" style="display:inline-block;padding:10px 16px;background:#2563eb;color:#fff;text-decoration:none;border-radius:8px;font-weight:600;">View Order</a></div>`;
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
