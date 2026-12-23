/**
 * create-tutor-checkout
 *
 * Creates a Stripe Checkout session for a paid tutor booking.
 * Called by the frontend when a student books a paid tutoring session.
 *
 * ⚠️  Nigerian marketplace note:
 * Stripe does not currently support NGN as a settlement currency for Nigerian
 * businesses. This function charges in USD (converted from NGN) to the student's
 * card and credits the platform account. Tutor payouts must currently be
 * handled separately (e.g. via bank transfer, Paystack, or Flutterwave).
 * Do NOT activate live payments until this limitation is confirmed acceptable.
 */

import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import Stripe from "https://esm.sh/stripe@18.5.0";
import { createClient } from "npm:@supabase/supabase-js@2.57.2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
};

const NGN_TO_USD_RATE = 1600; // Approximate rate — update regularly or use a live FX API
const MIN_STRIPE_AMOUNT_USD = 0.5;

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
    // ── 1. Authenticate the requesting user ──────────────────────────────
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) throw new Error("Missing Authorization header");
    const token = authHeader.replace("Bearer ", "");
    const { data: { user }, error: authError } = await anonClient.auth.getUser(token);
    if (authError || !user?.email) throw new Error("User not authenticated");

    // ── 2. Parse and validate request body ───────────────────────────────
    const body = await req.json();
    const { bookingId, fundingScope, requestId, programmeId, sessionId, amountNGN: requestedAmountNGN } = body;

    const origin = (req.headers.get("origin") || Deno.env.get("PUBLIC_APP_URL") || "https://stemgenius.tech").replace(/\/+$/, "");
    const stripe = new Stripe(Deno.env.get("STRIPE_SECRET_KEY") || "", {
      apiVersion: "2025-08-27.basil",
    });

    const existingCustomers = await stripe.customers.list({ email: user.email, limit: 1 });
    const customerId = existingCustomers.data[0]?.id;

    // ── 2B. Open Tutoring Request / Programme / Session Funding Checkout ──
    if (fundingScope && !bookingId) {
      let amountNGN = 0;
      let platformFee = 0;
      let tutorNet = 0;
      let targetRequestId: string | null = requestId || null;
      let targetProgrammeId: string | null = programmeId || null;
      let targetSessionId: string | null = sessionId || null;
      let targetTutorId: string | null = null;
      let label = "STEM Genius Tutoring Funding";
      let description = "Protected tutoring payment";
      let returnUrl = `${origin}/my-bookings`;

      if (fundingScope === "request") {
        if (!requestId) throw new Error("requestId is required for request funding");
        const { data: reqRow, error: reqErr } = await serviceClient
          .from("tutoring_requests")
          .select("*")
          .eq("id", requestId)
          .single();
        if (reqErr || !reqRow) throw new Error("Tutoring request not found");
        if (reqRow.student_id !== user.id) throw new Error("Unauthorized: not your tutoring request");
        if (reqRow.funding_status === "funded") throw new Error("This request is already funded");

        const derivedAmount = Number(requestedAmountNGN || reqRow.budget_fixed || reqRow.budget_max || reqRow.budget_min || 0);
        if (derivedAmount <= 0) throw new Error("Enter a valid funding amount greater than zero");

        amountNGN = derivedAmount;
        platformFee = Math.round(amountNGN * 0.15);
        tutorNet = amountNGN - platformFee;
        targetTutorId = reqRow.selected_tutor_id || null;
        label = `Fund Open Tutoring Request: ${reqRow.title}`;
        description = `Request #${reqRow.reference_code} • Escrow-held until lesson completion (₦${amountNGN.toLocaleString()})`;
        returnUrl = `${origin}/tutors?tab=my-requests&request=${reqRow.id}`;
      } else if (fundingScope === "programme") {
        if (!programmeId) throw new Error("programmeId is required for programme funding");
        const { data: prog, error: progErr } = await serviceClient
          .from("tutoring_programmes")
          .select("*, tutor_profiles(id, profiles:user_id(name))")
          .eq("id", programmeId)
          .single();
        if (progErr || !prog) throw new Error("Tutoring programme not found");
        if (prog.student_id !== user.id) throw new Error("Unauthorized: not your tutoring programme");

        const remaining = Math.max(0, Number(prog.agreed_total_price || 0) - Number(prog.amount_funded || 0));
        if (remaining <= 0) throw new Error("This programme is already fully funded");

        amountNGN = remaining;
        platformFee = Math.round(amountNGN * 0.15);
        tutorNet = amountNGN - platformFee;
        targetRequestId = prog.request_id || null;
        targetProgrammeId = prog.id;
        targetTutorId = prog.tutor_id;
        const tutorName = (prog.tutor_profiles as any)?.profiles?.name || "Selected Tutor";
        label = `Tutoring Programme: ${prog.title} (${tutorName})`;
        description = `Programme #${prog.reference_code} • ${prog.total_sessions} session(s) • ₦${amountNGN.toLocaleString()}`;
        returnUrl = `${origin}/my-bookings?tab=programmes&programme=${prog.id}`;
      } else if (fundingScope === "single_session") {
        if (!sessionId) throw new Error("sessionId is required for single_session funding");
        const { data: sess, error: sessErr } = await serviceClient
          .from("tutoring_programme_sessions")
          .select("*, tutoring_programmes(*)")
          .eq("id", sessionId)
          .single();
        if (sessErr || !sess || !sess.tutoring_programmes) throw new Error("Programme session not found");
        const prog = sess.tutoring_programmes;
        if (prog.student_id !== user.id) throw new Error("Unauthorized: not your tutoring session");
        if (sess.funding_status === "funded" || sess.funding_status === "released") {
          throw new Error("This session is already funded");
        }

        amountNGN = Number(sess.session_price || 0);
        if (amountNGN <= 0) throw new Error("Session price must be greater than zero");
        platformFee = Number(sess.platform_fee || Math.round(amountNGN * 0.15));
        tutorNet = Number(sess.tutor_net || amountNGN - platformFee);
        targetRequestId = prog.request_id || null;
        targetProgrammeId = prog.id;
        targetSessionId = sess.id;
        targetTutorId = prog.tutor_id;
        label = `${prog.title} — Session #${sess.session_number}`;
        description = `Programme #${prog.reference_code} • ${sess.duration_minutes} mins • ₦${amountNGN.toLocaleString()}`;
        returnUrl = `${origin}/my-bookings?tab=programmes&programme=${prog.id}`;
      } else {
        throw new Error("Unsupported fundingScope");
      }

      const { data: fundingRec, error: fundInsertErr } = await serviceClient
        .from("tutoring_funding_records")
        .insert({
          request_id: targetRequestId,
          programme_id: targetProgrammeId,
          session_id: targetSessionId,
          student_id: user.id,
          tutor_id: targetTutorId,
          funding_scope: fundingScope,
          amount_gross: amountNGN,
          platform_fee: platformFee,
          tutor_net: tutorNet,
          currency: "NGN",
          status: "awaiting_payment",
        })
        .select()
        .single();

      if (fundInsertErr || !fundingRec) {
        throw new Error(fundInsertErr?.message || "Could not initialize funding record");
      }

      if (targetRequestId) {
        await serviceClient
          .from("tutoring_requests")
          .update({ funding_status: "awaiting_payment", updated_at: new Date().toISOString() })
          .eq("id", targetRequestId)
          .eq("funding_status", "unfunded");
      }

      const amountUSD = Math.max(amountNGN / NGN_TO_USD_RATE, MIN_STRIPE_AMOUNT_USD);
      const amountCents = Math.round(amountUSD * 100);

      const session = await stripe.checkout.sessions.create({
        customer: customerId,
        customer_email: customerId ? undefined : user.email,
        line_items: [
          {
            price_data: {
              currency: "usd",
              unit_amount: amountCents,
              product_data: {
                name: label,
                description,
                metadata: {
                  tutoring_funding_id: fundingRec.id,
                  funding_scope: fundingScope,
                  original_ngn: amountNGN.toString(),
                },
              },
            },
            quantity: 1,
          },
        ],
        mode: "payment",
        success_url: `${returnUrl}${returnUrl.includes("?") ? "&" : "?"}payment=success&session_id={CHECKOUT_SESSION_ID}&funding_id=${fundingRec.id}`,
        cancel_url: `${returnUrl}${returnUrl.includes("?") ? "&" : "?"}payment=cancelled&funding_id=${fundingRec.id}`,
        metadata: {
          tutoring_funding_id: fundingRec.id,
          funding_scope: fundingScope,
          request_id: targetRequestId || "",
          programme_id: targetProgrammeId || "",
          session_id: targetSessionId || "",
          student_id: user.id,
        },
        expires_at: Math.floor(Date.now() / 1000) + 30 * 60,
      });

      await serviceClient
        .from("tutoring_funding_records")
        .update({ stripe_session_id: session.id })
        .eq("id", fundingRec.id);

      return new Response(
        JSON.stringify({ url: session.url, sessionId: session.id, fundingId: fundingRec.id }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" }, status: 200 }
      );
    }

    if (!bookingId) throw new Error("bookingId or fundingScope is required");

    // ── 3. Fetch the booking (service role, bypass RLS) ──────────────────
    const { data: booking, error: bookingError } = await serviceClient
      .from("tutor_bookings")
      .select(
        `*,
         tutor_profiles (
           id,
           hourly_rate,
           user_id,
           profiles:user_id (name)
         )`
      )
      .eq("id", bookingId)
      .single();

    if (bookingError || !booking) {
      throw new Error("Booking not found");
    }

    // Security: only the student who created the booking can pay for it
    if (booking.student_id !== user.id) {
      throw new Error("Unauthorised: this booking does not belong to you");
    }

    // Prevent double-payment
    if (booking.payment_status === "paid") {
      throw new Error("This booking has already been paid");
    }
    if (booking.status === "cancelled") {
      throw new Error("This booking has been cancelled and cannot be paid");
    }
    if (booking.is_free) {
      throw new Error("This is a free session and does not require payment");
    }

    const amountNGN = booking.amount_paid ?? 0;
    if (amountNGN <= 0) {
      throw new Error("Invalid booking amount");
    }

    const amountUSD = Math.max(amountNGN / NGN_TO_USD_RATE, MIN_STRIPE_AMOUNT_USD);
    const amountCents = Math.round(amountUSD * 100);

    const tutorName =
      (booking.tutor_profiles as any)?.profiles?.name || "Your Tutor";
    const sessionLabel = `${booking.duration_minutes}-min ${booking.subject} session with ${tutorName}`;

    const session = await stripe.checkout.sessions.create({
      customer: customerId,
      customer_email: customerId ? undefined : user.email,
      line_items: [
        {
          price_data: {
            currency: "usd",
            unit_amount: amountCents,
            product_data: {
              name: sessionLabel,
              description: `Booking ref: ${booking.booking_reference} | ₦${amountNGN.toLocaleString()} (charged in USD)`,
              metadata: {
                booking_id: bookingId,
                booking_reference: booking.booking_reference,
                original_ngn: amountNGN.toString(),
              },
            },
          },
          quantity: 1,
        },
      ],
      mode: "payment",
      success_url: `${origin}/tutoring/booking/${bookingId}?payment=success&session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${origin}/tutoring/booking/${bookingId}?payment=cancelled`,
      metadata: {
        booking_id: bookingId,
        student_id: user.id,
        booking_reference: booking.booking_reference,
      },
      // Expire the session after 30 minutes to prevent stale payments
      expires_at: Math.floor(Date.now() / 1000) + 30 * 60,
    });

    // ── 5. Record the pending Stripe session ID against the booking ───────
    await serviceClient
      .from("tutor_bookings")
      .update({
        payment_reference: session.id,
        payment_status: "pending",
      })
      .eq("id", bookingId);

    console.log(`Stripe tutor checkout created: ${session.id} for booking ${bookingId}`);

    return new Response(
      JSON.stringify({ url: session.url, sessionId: session.id }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" }, status: 200 }
    );
  } catch (error) {
    const msg = error instanceof Error ? error.message : "Unknown error";
    console.error("create-tutor-checkout error:", msg);
    return new Response(
      JSON.stringify({ error: msg }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" }, status: 500 }
    );
  }
});

