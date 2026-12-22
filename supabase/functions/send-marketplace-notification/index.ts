import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { createClient } from "npm:@supabase/supabase-js@2.57.2";
import nodemailer from "npm:nodemailer@6.9.16";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

async function dispatchTransactionalEmail(params: {
  toEmail: string;
  subject: string;
  message: string;
  actionUrl?: string;
}): Promise<{ sent: boolean; provider: string; error?: string }> {
  const resendKey = Deno.env.get("RESEND_API_KEY") || "";
  const fromAddress = Deno.env.get("MARKETPLACE_FROM_EMAIL") || "STEM Genius <noreply@stemgenius.tech>";
  const smtpHost = Deno.env.get("SMTP_HOST") || "";
  const smtpPort = Number(Deno.env.get("SMTP_PORT") || 465);
  const smtpUser = Deno.env.get("SMTP_USER") || "";
  const smtpPass = Deno.env.get("SMTP_PASS") || "";
  const appOrigin = (Deno.env.get("PUBLIC_APP_URL") || "https://stemgenius.tech").replace(/\/+$/, "");

  const fullActionUrl = params.actionUrl?.startsWith("http")
    ? params.actionUrl
    : `${appOrigin}${(params.actionUrl || "/seller/dashboard").startsWith("/") ? params.actionUrl || "/seller/dashboard" : `/${params.actionUrl}`}`;

  const html = `
    <div style="font-family:Inter,Arial,sans-serif;max-width:580px;margin:0 auto;padding:24px;border:1px solid #e2e8f0;border-radius:12px;">
      <h2 style="margin:0 0 12px;color:#0f172a;font-size:20px;">${params.subject}</h2>
      <p style="margin:0 0 20px;color:#334155;font-size:15px;line-height:1.6;">${params.message}</p>
      <a href="${fullActionUrl}" style="display:inline-block;padding:10px 18px;background:#2563eb;color:#ffffff;text-decoration:none;border-radius:8px;font-weight:600;font-size:14px;">Open in STEM Genius</a>
      <p style="margin:24px 0 0;color:#64748b;font-size:12px;">STEM Genius Marketplace & Seller Ecosystem</p>
    </div>
  `;

  if (resendKey) {
    try {
      const resp = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { Authorization: `Bearer ${resendKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({ from: fromAddress, to: [params.toEmail], subject: params.subject, html }),
      });
      if (!resp.ok) {
        const errText = await resp.text().catch(() => "Resend error");
        return { sent: false, provider: "resend", error: errText };
      }
      return { sent: true, provider: "resend" };
    } catch (e) {
      return { sent: false, provider: "resend", error: e instanceof Error ? e.message : "Resend fetch error" };
    }
  }

  if (smtpHost && smtpUser && smtpPass) {
    try {
      const transporter = nodemailer.createTransport({
        host: smtpHost,
        port: smtpPort,
        secure: smtpPort === 465,
        auth: { user: smtpUser, pass: smtpPass },
      });
      await transporter.sendMail({
        from: fromAddress || smtpUser,
        to: params.toEmail,
        subject: params.subject,
        html,
      });
      return { sent: true, provider: "smtp" };
    } catch (e) {
      return { sent: false, provider: "smtp", error: e instanceof Error ? e.message : "SMTP error" };
    }
  }

  return { sent: false, provider: "none" };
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
    if (!authHeader) {
      return new Response(JSON.stringify({ error: "Missing authorization" }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
        status: 401,
      });
    }
    const { data: authData } = await anonClient.auth.getUser(authHeader.replace("Bearer ", ""));
    const caller = authData?.user;
    if (!caller) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
        status: 401,
      });
    }

    const body = await req.json().catch(() => ({}));
    const { action = "send", userId, toEmail, toPhone, title, message, type = "system", actionUrl = "/seller/dashboard", data = {} } = body;

    const resendConfigured = Boolean(Deno.env.get("RESEND_API_KEY"));
    const smtpConfigured = Boolean(Deno.env.get("SMTP_HOST") && Deno.env.get("SMTP_USER") && Deno.env.get("SMTP_PASS"));
    const metaWhatsappConfigured = Boolean(Deno.env.get("WHATSAPP_ACCESS_TOKEN") && Deno.env.get("WHATSAPP_PHONE_NUMBER_ID"));
    const twilioWhatsappConfigured = Boolean(Deno.env.get("TWILIO_ACCOUNT_SID") && Deno.env.get("TWILIO_AUTH_TOKEN") && Deno.env.get("TWILIO_WHATSAPP_FROM"));

    if (action === "status") {
      return new Response(
        JSON.stringify({
          email_provider_active: resendConfigured || smtpConfigured,
          provider: resendConfigured ? "resend" : smtpConfigured ? "smtp" : "none",
          from_address: Deno.env.get("MARKETPLACE_FROM_EMAIL") || "STEM Genius <noreply@stemgenius.tech>",
          whatsapp_provider_active: metaWhatsappConfigured || twilioWhatsappConfigured,
          whatsapp_provider: metaWhatsappConfigured ? "meta_cloud_api" : twilioWhatsappConfigured ? "twilio_whatsapp" : "none",
          app_origin: (Deno.env.get("PUBLIC_APP_URL") || "https://stemgenius.tech").replace(/\/+$/, ""),
        }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" }, status: 200 }
      );
    }

    if (action === "test_whatsapp") {
      const { data: adminRole } = await serviceClient
        .from("user_roles")
        .select("role")
        .eq("user_id", caller.id)
        .eq("role", "admin")
        .maybeSingle();
      if (!adminRole) {
        return new Response(JSON.stringify({ error: "Admin role required" }), {
          headers: { ...corsHeaders, "Content-Type": "application/json" },
          status: 403,
        });
      }
      const digits = String(toPhone || "").replace(/[^\d]/g, "");
      const normalized = digits.startsWith("00")
        ? digits.slice(2)
        : digits.startsWith("0") && digits.length === 11
          ? `234${digits.slice(1)}`
          : digits.length === 10 && /^[789]/.test(digits)
            ? `234${digits}`
            : digits;

      if (!normalized || normalized.length < 10) {
        return new Response(JSON.stringify({ error: "Valid recipient phone number required (e.g. 2348012345678)" }), {
          headers: { ...corsHeaders, "Content-Type": "application/json" },
          status: 400,
        });
      }

      const metaToken = Deno.env.get("WHATSAPP_ACCESS_TOKEN") || "";
      const metaPhoneId = Deno.env.get("WHATSAPP_PHONE_NUMBER_ID") || "";
      const twilioSid = Deno.env.get("TWILIO_ACCOUNT_SID") || "";
      const twilioToken = Deno.env.get("TWILIO_AUTH_TOKEN") || "";
      const twilioFrom = Deno.env.get("TWILIO_WHATSAPP_FROM") || "";

      if (metaToken && metaPhoneId) {
        const apiVer = Deno.env.get("WHATSAPP_API_VERSION") || "v20.0";
        const templateName = Deno.env.get("WHATSAPP_TEMPLATE_NAME") || "";
        const templateLang = Deno.env.get("WHATSAPP_TEMPLATE_LANG") || "en_US";
        const payload = templateName
          ? {
              messaging_product: "whatsapp",
              recipient_type: "individual",
              to: normalized,
              type: "template",
              template: { name: templateName, language: { code: templateLang } },
            }
          : {
              messaging_product: "whatsapp",
              recipient_type: "individual",
              to: normalized,
              type: "text",
              text: { preview_url: false, body: "STEM Genius WhatsApp Order Alert diagnostic test succeeded." },
            };

        const r = await fetch(`https://graph.facebook.com/${apiVer}/${metaPhoneId}/messages`, {
          method: "POST",
          headers: { Authorization: `Bearer ${metaToken}`, "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        const respText = await r.text();
        return new Response(
          JSON.stringify({
            sent: r.ok,
            provider: "meta_cloud_api",
            http_status: r.status,
            details: respText,
          }),
          { headers: { ...corsHeaders, "Content-Type": "application/json" }, status: 200 }
        );
      }

      if (twilioSid && twilioToken && twilioFrom) {
        const normalizedFrom = twilioFrom.startsWith("whatsapp:") ? twilioFrom : `whatsapp:${twilioFrom}`;
        const form = new URLSearchParams({
          From: normalizedFrom,
          To: `whatsapp:+${normalized}`,
          Body: "STEM Genius WhatsApp Order Alert diagnostic test succeeded.",
        });
        const r = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${twilioSid}/Messages.json`, {
          method: "POST",
          headers: { Authorization: "Basic " + btoa(`${twilioSid}:${twilioToken}`), "Content-Type": "application/x-www-form-urlencoded" },
          body: form.toString(),
        });
        const respText = await r.text();
        return new Response(
          JSON.stringify({
            sent: r.ok,
            provider: "twilio_whatsapp",
            http_status: r.status,
            details: respText,
          }),
          { headers: { ...corsHeaders, "Content-Type": "application/json" }, status: 200 }
        );
      }

      return new Response(
        JSON.stringify({ sent: false, provider: "none", error: "WhatsApp API secrets not configured in Supabase Edge Secrets." }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" }, status: 200 }
      );
    }

    const targetUid = userId || caller.id;
    const { data: adminRole } = await serviceClient
      .from("user_roles")
      .select("role")
      .eq("user_id", caller.id)
      .eq("role", "admin")
      .maybeSingle();

    if (!adminRole && caller.id !== targetUid) {
      return new Response(JSON.stringify({ error: "Forbidden" }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
        status: 403,
      });
    }

    if (!title || !message) {
      return new Response(JSON.stringify({ error: "title and message are required" }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
        status: 400,
      });
    }

    await serviceClient.from("notifications").insert({
      user_id: targetUid,
      type,
      title,
      message,
      action_url: actionUrl,
      data,
    });

    let targetEmail = toEmail;
    if (!targetEmail) {
      const { data: sellerProf } = await serviceClient
        .from("seller_profiles")
        .select("email")
        .eq("user_id", targetUid)
        .maybeSingle();
      targetEmail = sellerProf?.email || null;
      if (!targetEmail) {
        const { data: authUser } = await serviceClient.auth.admin.getUserById(targetUid);
        targetEmail = authUser?.user?.email || null;
      }
    }

    const emailResult = targetEmail
      ? await dispatchTransactionalEmail({ toEmail: targetEmail, subject: title, message, actionUrl })
      : { sent: false, provider: "none", error: "No recipient email found" };

    return new Response(
      JSON.stringify({
        success: true,
        in_app_sent: true,
        email_sent: emailResult.sent,
        email_provider: emailResult.provider,
        email_provider_active: resendConfigured || smtpConfigured,
        email_error: emailResult.error || null,
      }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" }, status: 200 }
    );
  } catch (err) {
    return new Response(JSON.stringify({ error: err instanceof Error ? err.message : "Error" }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
      status: 500,
    });
  }
});
