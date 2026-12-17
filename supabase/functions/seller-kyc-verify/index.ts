import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { createClient } from "npm:@supabase/supabase-js@2.57.2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    headers: { ...corsHeaders, "Content-Type": "application/json" },
    status,
  });
}

async function sha256Hex(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function normalizeName(s: string | null | undefined): string[] {
  return (s || "")
    .toLowerCase()
    .replace(/[^a-z\s]/g, " ")
    .split(/\s+/)
    .filter(Boolean);
}

function computeNameMatchScore(submitted: string, verified: string): number {
  const a = normalizeName(submitted);
  const b = new Set(normalizeName(verified));
  if (a.length === 0 || b.size === 0) return 0;
  let matches = 0;
  for (const token of a) {
    if (b.has(token)) matches += 1;
  }
  return Math.round((matches / Math.max(a.length, b.size)) * 100);
}

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";

  const anonClient = createClient(supabaseUrl, anonKey);
  const serviceClient = createClient(supabaseUrl, serviceRoleKey);

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) return jsonResponse({ error: "Missing Authorization header" }, 401);
    const token = authHeader.replace("Bearer ", "");
    const { data: authData, error: authError } = await anonClient.auth.getUser(token);
    const user = authData?.user;
    if (authError || !user) return jsonResponse({ error: "Unauthorized" }, 401);

    const payload = await req.json().catch(() => ({}));
    const action = String(payload?.action || "verify_nin");

    const dojahAppId = Deno.env.get("DOJAH_APP_ID") || "";
    const dojahKey = Deno.env.get("DOJAH_PRIVATE_KEY") || "";
    const premblyKey = Deno.env.get("PREMBLY_API_KEY") || "";
    const qoreClientId = Deno.env.get("QOREID_CLIENT_ID") || "";
    const qoreSecret = Deno.env.get("QOREID_SECRET") || "";
    const paystackKey = Deno.env.get("PAYSTACK_SECRET_KEY") || "";
    const configuredNinProvider =
      dojahAppId && dojahKey
        ? "dojah"
        : premblyKey
          ? "prembly"
          : qoreClientId && qoreSecret
            ? "qoreid"
            : null;

    if (action === "provider_status") {
      return jsonResponse({
        nin_provider_active: Boolean(configuredNinProvider),
        nin_provider: configuredNinProvider || "manual_review",
        bank_provider_active: Boolean(paystackKey),
        bank_provider: paystackKey ? "paystack" : "manual_review",
        sandbox_supported: true,
      });
    }

    if (action === "get_kyc_document_url") {
      const documentId = String(payload?.documentId || "");
      if (!documentId) return jsonResponse({ error: "documentId is required" }, 400);

      const { data: doc, error: docErr } = await serviceClient
        .from("seller_documents")
        .select("*")
        .eq("id", documentId)
        .single();
      if (docErr || !doc) return jsonResponse({ error: "Document not found" }, 404);

      const { data: adminRole } = await serviceClient
        .from("user_roles")
        .select("role")
        .eq("user_id", user.id)
        .eq("role", "admin")
        .maybeSingle();

      const isAdmin = Boolean(adminRole);
      if (doc.user_id !== user.id && !isAdmin) {
        return jsonResponse({ error: "Forbidden" }, 403);
      }

      const { data: signed, error: signErr } = await serviceClient.storage
        .from("seller-kyc-documents")
        .createSignedUrl(doc.storage_path, 300);

      if (signErr || !signed?.signedUrl) {
        return jsonResponse({ error: signErr?.message || "Could not sign document URL" }, 500);
      }

      await serviceClient.from("marketplace_audit_logs").insert({
        actor_id: user.id,
        actor_role: isAdmin ? "admin" : "seller",
        action: "kyc_document_viewed",
        entity_type: "seller_document",
        entity_id: doc.id,
        details: { document_type: doc.document_type, seller_id: doc.seller_id },
      });

      return jsonResponse({ signedUrl: signed.signedUrl, expiresInSeconds: 300 });
    }

    if (action === "verify_bank_account") {
      const accountNumber = String(payload?.accountNumber || "").trim();
      const bankCode = String(payload?.bankCode || "").trim();
      const bankName = String(payload?.bankName || "").trim();
      const accountHolderInput = String(payload?.accountHolderName || "").trim();

      if (!/^\d{10}$/.test(accountNumber)) {
        return jsonResponse({ error: "NUBAN account number must be exactly 10 digits." }, 400);
      }

      const { data: seller } = await serviceClient
        .from("seller_profiles")
        .select("id")
        .eq("user_id", user.id)
        .maybeSingle();

      if (paystackKey && bankCode) {
        const res = await fetch(
          `https://api.paystack.co/bank/resolve?account_number=${encodeURIComponent(accountNumber)}&bank_code=${encodeURIComponent(bankCode)}`,
          { headers: { Authorization: `Bearer ${paystackKey}` } }
        );
        const body = await res.json().catch(() => ({}));
        if (res.ok && body?.status && body?.data?.account_name) {
          const resolvedName = String(body.data.account_name);
          const ref = `PSK-BANK-${Date.now()}`;
          if (seller?.id) {
            await serviceClient
              .from("seller_profiles")
              .update({
                bank_name: bankName || undefined,
                bank_code: bankCode,
                account_number: accountNumber,
                account_holder_name: resolvedName,
                bank_verified: true,
                bank_verification_reference: ref,
              })
              .eq("id", seller.id);
          }
          return jsonResponse({
            live_provider_active: true,
            provider: "paystack",
            bank_verified: true,
            account_holder_name: resolvedName,
            verification_reference: ref,
          });
        }

        return jsonResponse({
          live_provider_active: true,
          provider: "paystack",
          bank_verified: false,
          error: body?.message || "Could not resolve bank account number.",
        }, 422);
      }

      // Live Paystack key not configured: never claim live verification succeeded
      if (seller?.id) {
        await serviceClient
          .from("seller_profiles")
          .update({
            bank_name: bankName || undefined,
            bank_code: bankCode || null,
            account_number: accountNumber,
            account_holder_name: accountHolderInput || undefined,
            bank_verified: false,
            bank_verification_reference: "PENDING_MANUAL_BANK_CHECK",
          })
          .eq("id", seller.id);
      }

      return jsonResponse({
        live_provider_active: false,
        provider: "manual_review",
        bank_verified: false,
        account_holder_name: accountHolderInput,
        message: "Live bank verification API (PAYSTACK_SECRET_KEY) is not active. Account details saved for manual administrator verification.",
      });
    }

    if (action === "verify_nin") {
      const idType = String(payload?.idType || "NIN").toUpperCase();
      const rawId = String(payload?.nin || "").replace(/\s+/g, "");
      const firstName = String(payload?.firstName || "").trim();
      const lastName = String(payload?.lastName || "").trim();
      const dateOfBirth = String(payload?.dateOfBirth || "").trim();
      const ndpaConsent = Boolean(payload?.ndpaConsent);
      const sandboxMode = Boolean(payload?.sandboxMode);

      if (!ndpaConsent) {
        return jsonResponse({ error: "Explicit NDPA identity processing consent is required." }, 400);
      }
      if (idType === "NIN" && !/^\d{11}$/.test(rawId)) {
        return jsonResponse({ error: "NIN must be exactly 11 digits." }, 400);
      }
      if (rawId.length < 6) {
        return jsonResponse({ error: "Identification number is too short." }, 400);
      }

      const { data: seller, error: sellerErr } = await serviceClient
        .from("seller_profiles")
        .select("*")
        .eq("user_id", user.id)
        .single();
      if (sellerErr || !seller) {
        return jsonResponse({ error: "Seller onboarding profile must be created before KYC verification." }, 400);
      }

      const pepper = Deno.env.get("KYC_HASH_PEPPER") || serviceRoleKey.slice(0, 32) || "stemgenius-kyc-pepper";
      const ninHash = await sha256Hex(`${pepper}:${idType}:${rawId}`);
      const ninMasked = `${"*".repeat(Math.max(4, rawId.length - 4))}${rawId.slice(-4)}`;

      // Duplicate NIN / identity check across OTHER sellers
      const { data: dup } = await serviceClient
        .from("seller_kyc_records")
        .select("user_id")
        .eq("nin_hash", ninHash)
        .eq("verification_status", "verified")
        .neq("user_id", user.id)
        .maybeSingle();

      if (dup) {
        return jsonResponse({ error: "This identity number is already verified with another seller account." }, 409);
      }

      // Check attempt rate limit (max 6 per 24h unless admin resets)
      const { count: recentAttempts } = await serviceClient
        .from("seller_kyc_attempts")
        .select("*", { count: "exact", head: true })
        .eq("user_id", user.id)
        .gte("created_at", new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString());

      if ((recentAttempts || 0) >= 6) {
        return jsonResponse({
          error: "Maximum daily verification attempts reached. Please wait 24 hours or contact admin review.",
        }, 429);
      }

      const submittedFull = [firstName || seller.first_name, lastName || seller.last_name].filter(Boolean).join(" ").trim();
      const ref = `KYC-${idType}-${Date.now()}-${Math.random().toString(36).slice(2, 7).toUpperCase()}`;

      let verificationStatus = "pending_manual_review";
      let providerName = configuredNinProvider || (sandboxMode ? "sandbox_adapter" : "manual_review");
      let providerEnv: "live" | "sandbox" | "unconfigured" = configuredNinProvider ? "live" : (sandboxMode ? "sandbox" : "unconfigured");
      let nameScore: number | null = null;
      let dobMatch: boolean | null = null;
      let failureReason: string | null = null;
      let providerSummary: Record<string, unknown> = { masked_id: ninMasked };

      if (configuredNinProvider === "dojah") {
        const resp = await fetch(`https://api.dojah.io/api/v1/kyc/nin?nin=${encodeURIComponent(rawId)}`, {
          headers: { AppId: dojahAppId, Authorization: dojahKey },
        });
        const data = await resp.json().catch(() => ({}));
        const entity = data?.entity;
        if (resp.ok && entity) {
          const verifiedName = [entity.first_name, entity.middle_name, entity.last_name].filter(Boolean).join(" ");
          nameScore = computeNameMatchScore(submittedFull, verifiedName);
          dobMatch = dateOfBirth && entity.date_of_birth ? String(entity.date_of_birth).slice(0, 10) === dateOfBirth : null;
          verificationStatus = nameScore >= 60 && dobMatch !== false ? "verified" : "mismatch";
          if (verificationStatus === "mismatch") {
            failureReason = `Identity details mismatch (name match ${nameScore}%). Admin review required.`;
          }
          providerSummary = { provider: "dojah", name_match_score: nameScore, dob_match: dobMatch, masked_id: ninMasked };
        } else {
          verificationStatus = "failed";
          failureReason = data?.error || "Dojah NIN lookup did not confirm identity.";
        }
      } else if (configuredNinProvider === "prembly") {
        const resp = await fetch("https://api.prembly.com/identitypass/verification/vnin", {
          method: "POST",
          headers: { "x-api-key": premblyKey, "Content-Type": "application/json" },
          body: JSON.stringify({ number_nin: rawId }),
        });
        const data = await resp.json().catch(() => ({}));
        const entity = data?.data || data?.nin_data;
        if (resp.ok && data?.status && entity) {
          const verifiedName = [entity.firstname, entity.middlename, entity.surname].filter(Boolean).join(" ");
          nameScore = computeNameMatchScore(submittedFull, verifiedName);
          dobMatch = dateOfBirth && entity.birthdate ? String(entity.birthdate).slice(0, 10) === dateOfBirth : null;
          verificationStatus = nameScore >= 60 && dobMatch !== false ? "verified" : "mismatch";
          if (verificationStatus === "mismatch") {
            failureReason = `Identity name/DOB mismatch (${nameScore}%). Routed for manual review.`;
          }
          providerSummary = { provider: "prembly", name_match_score: nameScore, dob_match: dobMatch, masked_id: ninMasked };
        } else {
          verificationStatus = "failed";
          failureReason = data?.detail || data?.message || "Prembly verification failed.";
        }
      } else if (configuredNinProvider === "qoreid") {
        const authRes = await fetch("https://api.qoreid.com/token", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ clientId: qoreClientId, secret: qoreSecret }),
        });
        const authJson = await authRes.json().catch(() => ({}));
        const accessToken = authJson?.accessToken;
        if (authRes.ok && accessToken) {
          const resp = await fetch(`https://api.qoreid.com/v1/ng/identities/nin/${encodeURIComponent(rawId)}`, {
            method: "POST",
            headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
            body: JSON.stringify({ firstname: firstName || seller.first_name, lastname: lastName || seller.last_name }),
          });
          const data = await resp.json().catch(() => ({}));
          const entity = data?.nin;
          if (resp.ok && entity) {
            const verifiedName = [entity.firstname, entity.middlename, entity.lastname].filter(Boolean).join(" ");
            nameScore = computeNameMatchScore(submittedFull, verifiedName);
            dobMatch = dateOfBirth && entity.birthdate ? String(entity.birthdate).slice(0, 10) === dateOfBirth : null;
            verificationStatus = nameScore >= 60 && dobMatch !== false ? "verified" : "mismatch";
            providerSummary = { provider: "qoreid", name_match_score: nameScore, dob_match: dobMatch, masked_id: ninMasked };
          } else {
            verificationStatus = "failed";
            failureReason = data?.message || "QoreID verification failed.";
          }
        } else {
          verificationStatus = "inconclusive";
          failureReason = "Could not obtain QoreID access token.";
        }
      } else {
        // Honest fallback when external NIN API keys are unavailable:
        // NEVER mark an unperformed verification as 'verified' automatically.
        verificationStatus = "pending_manual_review";
        failureReason = "Live NIN provider API credentials are not configured; queued for administrator manual verification.";
        providerSummary = {
          live_provider_active: false,
          environment: providerEnv,
          note: "NIN hashed and masked securely; manual review required before live verification badge.",
        };
      }

      const { data: prevKyc } = await serviceClient
        .from("seller_kyc_records")
        .select("attempts_count")
        .eq("user_id", user.id)
        .maybeSingle();

      const { data: kycRecord, error: upsertErr } = await serviceClient
        .from("seller_kyc_records")
        .upsert(
          {
            seller_id: seller.id,
            user_id: user.id,
            id_type: idType,
            nin_hash: ninHash,
            nin_masked: ninMasked,
            provider_name: providerName,
            provider_environment: providerEnv,
            verification_status: verificationStatus,
            verification_reference: ref,
            name_match_score: nameScore,
            dob_match: dobMatch,
            submitted_full_name: submittedFull || null,
            submitted_dob: dateOfBirth || seller.date_of_birth || null,
            ndpa_consent_given: true,
            ndpa_consent_at: new Date().toISOString(),
            provider_summary: providerSummary,
            failure_reason: failureReason,
            verified_at: verificationStatus === "verified" ? new Date().toISOString() : null,
            attempts_count: (prevKyc?.attempts_count || 0) + 1,
            last_attempt_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
          },
          { onConflict: "user_id" }
        )
        .select("*")
        .single();

      if (upsertErr) throw upsertErr;

      await serviceClient.from("seller_kyc_attempts").insert({
        kyc_record_id: kycRecord.id,
        seller_id: seller.id,
        user_id: user.id,
        provider_name: providerName,
        provider_environment: providerEnv,
        outcome_status: verificationStatus,
        verification_reference: ref,
        name_match_score: nameScore,
        dob_match: dobMatch,
        failure_reason: failureReason,
        metadata: { id_type: idType, masked_id: ninMasked },
      });

      if (["draft", "submitted", "action_required"].includes(seller.application_status)) {
        await serviceClient
          .from("seller_profiles")
          .update({
            application_status: verificationStatus === "verified" ? "under_review" : "identity_verification_pending",
            ndpa_consent_accepted: true,
            ndpa_consent_at: new Date().toISOString(),
          })
          .eq("id", seller.id);
      }

      await serviceClient.from("marketplace_audit_logs").insert({
        actor_id: user.id,
        actor_role: "seller",
        action: "kyc_submission",
        entity_type: "seller_kyc",
        entity_id: kycRecord.id,
        details: {
          provider: providerName,
          environment: providerEnv,
          outcome: verificationStatus,
          masked_id: ninMasked,
        },
      });

      return jsonResponse({
        live_provider_active: Boolean(configuredNinProvider),
        provider_name: providerName,
        provider_environment: providerEnv,
        verification_status: verificationStatus,
        verification_reference: ref,
        nin_masked: ninMasked,
        name_match_score: nameScore,
        dob_match: dobMatch,
        failure_reason: failureReason,
      });
    }

    return jsonResponse({ error: `Unknown action: ${action}` }, 400);
  } catch (err) {
    console.error("seller-kyc-verify error:", err);
    return jsonResponse({ error: err instanceof Error ? err.message : "Internal error" }, 500);
  }
});
