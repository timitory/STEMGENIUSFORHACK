import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  ArrowLeft, ArrowRight, Check, CheckCircle2, ShieldCheck, Building2, Store,
  CreditCard, FileCheck2, ClipboardCheck, User, Loader2, Upload, AlertTriangle, Info, Lock
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Progress } from "@/components/ui/progress";
import { toast } from "sonner";
import {
  DEFAULT_SELLER_ONBOARDING_REQUIREMENTS,
  NIGERIAN_BANKS,
  NIGERIAN_STATES,
  ProductCategory,
  SELLER_TYPES,
  SellerDocument,
  SellerKycRecord,
  SellerOnboardingRequirements,
  SellerType,
  fetchMarketplaceCategories,
  fetchMySellerWorkspace,
  fetchSellerOnboardingRequirements,
  invokeKycVerify,
  sendMarketplaceNotification,
  slugifyStoreName,
  uploadMarketplaceMedia,
  uploadPrivateKycDocument,
  upsertSellerProfileDraft,
  upsertSellerStore,
} from "@/lib/marketplaceService";

const STAGES = [
  { id: 1, title: "Account", icon: User },
  { id: 2, title: "Personal", icon: User },
  { id: 3, title: "KYC & NIN", icon: ShieldCheck },
  { id: 4, title: "Business", icon: Building2 },
  { id: 5, title: "Storefront", icon: Store },
  { id: 6, title: "Banking", icon: CreditCard },
  { id: 7, title: "Agreements", icon: FileCheck2 },
  { id: 8, title: "Review", icon: ClipboardCheck },
];

const AGREEMENTS_LIST = [
  { key: "seller_terms", label: "Seller Terms and Conditions (v2026.1)" },
  { key: "marketplace_policies", label: "Marketplace Operating & Catalogue Policies" },
  { key: "prohibited_items", label: "Prohibited Products & Regulated Services Policy" },
  { key: "refund_return", label: "Refund, Cancellation and Return Policy" },
  { key: "customer_protection", label: "Customer Protection & Order Fulfilment Guarantee" },
  { key: "data_protection", label: "Nigeria Data Protection Act (NDPA) Obligations" },
  { key: "commission_structure", label: "Payment Settlement & Platform Commission Structure (15% standard)" },
  { key: "seller_conduct", label: "Merchant Code of Conduct & Anti-Fraud Policy" },
];

export default function SellerOnboarding() {
  const navigate = useNavigate();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [step, setStep] = useState(1);
  const [user, setUser] = useState<any>(null);
  const [sellerId, setSellerId] = useState<string | null>(null);
  const [categories, setCategories] = useState<ProductCategory[]>([]);
  const [providerStatus, setProviderStatus] = useState<{
    nin_provider_active: boolean;
    nin_provider: string;
    bank_provider_active: boolean;
  }>({ nin_provider_active: false, nin_provider: "manual_review", bank_provider_active: false });

  // Stage 1: Account & contact
  const [firstName, setFirstName] = useState("");
  const [middleName, setMiddleName] = useState("");
  const [lastName, setLastName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [emailVerified, setEmailVerified] = useState(false);
  const [phoneVerified, setPhoneVerified] = useState(false);

  // Stage 2: Personal
  const [dateOfBirth, setDateOfBirth] = useState("");
  const [gender, setGender] = useState("");
  const [nationality, setNationality] = useState("Nigerian");
  const [residentialAddress, setResidentialAddress] = useState("");
  const [stateName, setStateName] = useState("");
  const [lga, setLga] = useState("");
  const [city, setCity] = useState("");
  const [postalCode, setPostalCode] = useState("");

  // Stage 3: KYC
  const [ninInput, setNinInput] = useState("");
  const [idType, setIdType] = useState("NIN");
  const [ndpaConsent, setNdpaConsent] = useState(false);
  const [sandboxMode, setSandboxMode] = useState(false);
  const [kycRecord, setKycRecord] = useState<SellerKycRecord | null>(null);
  const [verifyingNin, setVerifyingNin] = useState(false);
  const [documents, setDocuments] = useState<SellerDocument[]>([]);
  const [uploadingDoc, setUploadingDoc] = useState(false);

  // Stage 4: Business
  const [sellerType, setSellerType] = useState<SellerType>("individual");
  const [businessName, setBusinessName] = useState("");
  const [businessDescription, setBusinessDescription] = useState("");
  const [businessAddress, setBusinessAddress] = useState("");
  const [businessState, setBusinessState] = useState("");
  const [businessEmail, setBusinessEmail] = useState("");
  const [businessPhone, setBusinessPhone] = useState("");
  const [cacNumber, setCacNumber] = useState("");
  const [websiteUrl, setWebsiteUrl] = useState("");
  const [instagramHandle, setInstagramHandle] = useState("");

  // Stage 5: Store
  const [storeName, setStoreName] = useState("");
  const [storeSlug, setStoreSlug] = useState("");
  const [storeTagline, setStoreTagline] = useState("");
  const [storeDescription, setStoreDescription] = useState("");
  const [primaryCategoryId, setPrimaryCategoryId] = useState("");
  const [supportEmail, setSupportEmail] = useState("");
  const [supportPhone, setSupportPhone] = useState("");
  const [storeLogoUrl, setStoreLogoUrl] = useState("");
  const [storeBannerUrl, setStoreBannerUrl] = useState("");
  const [shippingPolicy, setShippingPolicy] = useState("");
  const [returnPolicy, setReturnPolicy] = useState("");

  // Stage 6: Banking
  const [bankName, setBankName] = useState("");
  const [bankCode, setBankCode] = useState("");
  const [accountNumber, setAccountNumber] = useState("");
  const [accountHolderName, setAccountHolderName] = useState("");
  const [bankVerified, setBankVerified] = useState(false);
  const [verifyingBank, setVerifyingBank] = useState(false);

  // Stage 7: Agreements
  const [acceptedPolicies, setAcceptedPolicies] = useState<Record<string, boolean>>({});
  const [applicationStatus, setApplicationStatus] = useState("draft");
  const [reqConfig, setReqConfig] = useState<SellerOnboardingRequirements>(DEFAULT_SELLER_ONBOARDING_REQUIREMENTS);

  const isStageEnabled = (stageId: number, cfg = reqConfig) => {
    if (stageId === 2 && !cfg.collect_personal_info) return false;
    if (stageId === 3 && !cfg.collect_kyc_nin) return false;
    if (stageId === 4 && !cfg.collect_business_info) return false;
    if (stageId === 5 && !cfg.collect_storefront_info) return false;
    if (stageId === 6 && !cfg.collect_banking_payout) return false;
    if (stageId === 7 && !cfg.require_agreements) return false;
    return true;
  };

  useEffect(() => {
    const init = async () => {
      try {
        const { data: { session } } = await supabase.auth.getSession();
        if (!session?.user) {
          navigate("/seller/login");
          return;
        }
        setUser(session.user);
        setEmail(session.user.email || "");
        setEmailVerified(Boolean(session.user.email_confirmed_at));

        const [catData, ws, prov, loadedReqConfig] = await Promise.all([
          fetchMarketplaceCategories().catch(() => ({ categories: [], subcategories: [] })),
          fetchMySellerWorkspace().catch(() => null),
          invokeKycVerify({ action: "provider_status" }).catch(() => null),
          fetchSellerOnboardingRequirements().catch(() => DEFAULT_SELLER_ONBOARDING_REQUIREMENTS),
        ]);
        setCategories(catData.categories);
        if (prov) setProviderStatus(prov);
        setReqConfig(loadedReqConfig);

        // Pre-populate from auth profile if no seller profile yet
        const { data: userProfile } = await supabase
          .from("profiles")
          .select("name, phone")
          .eq("id", session.user.id)
          .maybeSingle();

        if (ws?.sellerProfile) {
          const sp = ws.sellerProfile;
          setSellerId(sp.id);
          setApplicationStatus(sp.application_status);
          if (sp.application_status === "approved") {
            navigate("/seller/dashboard");
            return;
          }
          setStep(Math.min(8, Math.max(1, sp.onboarding_step || 1)));
          setFirstName(sp.first_name || "");
          setMiddleName(sp.middle_name || "");
          setLastName(sp.last_name || "");
          setEmail(sp.email || session.user.email || "");
          setPhone(sp.phone || "");
          setEmailVerified(sp.email_verified || Boolean(session.user.email_confirmed_at));
          setPhoneVerified(sp.phone_verified);
          setDateOfBirth(sp.date_of_birth || "");
          setGender(sp.gender || "");
          setNationality(sp.nationality || "Nigerian");
          setResidentialAddress(sp.residential_address || "");
          setStateName(sp.state || "");
          setLga(sp.lga || "");
          setCity(sp.city || "");
          setPostalCode(sp.postal_code || "");
          setSellerType(sp.seller_type || "individual");
          setBusinessName(sp.business_name || "");
          setBusinessDescription(sp.business_description || "");
          setBusinessAddress(sp.business_address || "");
          setBusinessState(sp.business_state || "");
          setBusinessEmail(sp.business_email || "");
          setBusinessPhone(sp.business_phone || "");
          setCacNumber(sp.cac_number || "");
          setWebsiteUrl(sp.social_links?.website || "");
          setInstagramHandle(sp.social_links?.instagram || "");
          setBankName(sp.bank_name || "");
          setBankCode(sp.bank_code || "");
          setAccountNumber(sp.account_number || "");
          setAccountHolderName(sp.account_holder_name || "");
          setBankVerified(sp.bank_verified);
          setAcceptedPolicies(sp.accepted_policies || {});
          setNdpaConsent(sp.ndpa_consent_accepted);
        } else if (userProfile?.name) {
          const parts = userProfile.name.trim().split(/\s+/);
          setFirstName(parts[0] || "");
          setLastName(parts.slice(1).join(" ") || "");
          setPhone(userProfile.phone || "");
        }

        if (ws?.store) {
          const st = ws.store;
          setStoreName(st.store_name || "");
          setStoreSlug(st.store_slug || "");
          setStoreTagline(st.tagline || "");
          setStoreDescription(st.description || "");
          setPrimaryCategoryId(st.primary_category_id || "");
          setSupportEmail(st.support_email || "");
          setSupportPhone(st.support_phone || "");
          setStoreLogoUrl(st.logo_url || "");
          setStoreBannerUrl(st.banner_url || "");
          setShippingPolicy(st.policies?.shipping || "");
          setReturnPolicy(st.policies?.returns || "");
        }
        if (ws?.kycRecord) setKycRecord(ws.kycRecord);
        if (ws?.documents) setDocuments(ws.documents);
      } finally {
        setLoading(false);
      }
    };
    init();
  }, [navigate]);

  const buildProfilePayload = (targetStep: number) => ({
    onboarding_step: targetStep,
    seller_type: sellerType,
    first_name: firstName.trim() || null,
    middle_name: middleName.trim() || null,
    last_name: lastName.trim() || null,
    email: email.trim() || null,
    phone: phone.trim() || null,
    email_verified: emailVerified,
    phone_verified: phoneVerified,
    date_of_birth: dateOfBirth || null,
    gender: gender || null,
    nationality: nationality.trim() || "Nigerian",
    residential_address: residentialAddress.trim() || null,
    state: stateName || null,
    lga: lga.trim() || null,
    city: city.trim() || null,
    postal_code: postalCode.trim() || null,
    business_name: businessName.trim() || null,
    business_description: businessDescription.trim() || null,
    business_address: businessAddress.trim() || null,
    business_state: businessState || null,
    business_email: businessEmail.trim() || null,
    business_phone: businessPhone.trim() || null,
    cac_number: cacNumber.trim() || null,
    social_links: { website: websiteUrl.trim(), instagram: instagramHandle.trim() },
    bank_name: bankName || null,
    bank_code: bankCode || null,
    account_number: accountNumber.trim() || null,
    account_holder_name: accountHolderName.trim() || null,
    bank_verified: bankVerified,
    ndpa_consent_accepted: ndpaConsent,
    ndpa_consent_at: ndpaConsent ? new Date().toISOString() : null,
    accepted_policies: acceptedPolicies,
    agreements_accepted: !reqConfig.require_agreements || AGREEMENTS_LIST.every((a) => Boolean(acceptedPolicies[a.key])),
    agreements_accepted_at:
      !reqConfig.require_agreements || AGREEMENTS_LIST.every((a) => Boolean(acceptedPolicies[a.key]))
        ? new Date().toISOString()
        : null,
  });

  const saveDraftAndEnsureSeller = async (nextStep = step): Promise<string> => {
    setSaving(true);
    try {
      const saved = await upsertSellerProfileDraft(buildProfilePayload(nextStep));
      setSellerId(saved.id);
      if (storeName.trim()) {
        await upsertSellerStore(saved.id, {
          store_name: storeName.trim(),
          store_slug: storeSlug.trim() || slugifyStoreName(storeName),
          tagline: storeTagline.trim() || null,
          description: storeDescription.trim() || null,
          logo_url: storeLogoUrl || null,
          banner_url: storeBannerUrl || null,
          primary_category_id: primaryCategoryId || null,
          support_email: supportEmail.trim() || email.trim() || null,
          support_phone: supportPhone.trim() || phone.trim() || null,
          location_state: businessState || stateName || null,
          location_city: city.trim() || null,
          policies: { shipping: shippingPolicy.trim(), returns: returnPolicy.trim(), support_hours: "Mon-Sat 9am-6pm" },
        });
      }
      return saved.id;
    } finally {
      setSaving(false);
    }
  };

  const handleNext = async () => {
    if (step === 1 && (!firstName.trim() || !lastName.trim() || !email.trim() || !phone.trim())) {
      toast.error("First name, surname, email and phone are required.");
      return;
    }
    if (step === 2 && reqConfig.collect_personal_info) {
      if (reqConfig.require_date_of_birth && !dateOfBirth) {
        toast.error("Please enter your date of birth.");
        return;
      }
      if (reqConfig.require_gender && !gender) {
        toast.error("Please select your gender.");
        return;
      }
      if (reqConfig.require_residential_address && (!residentialAddress.trim() || !stateName || !city.trim())) {
        toast.error("Please complete residential address, state and city.");
        return;
      }
    }
    if (step === 3 && reqConfig.collect_kyc_nin) {
      if (reqConfig.require_nin && !kycRecord) {
        toast.error("Please submit your KYC identity details before continuing.");
        return;
      }
      if (reqConfig.require_id_card_doc && !documents.some((d) => d.document_type === "id_card")) {
        toast.error("Please upload your Government ID card or slip before continuing.");
        return;
      }
      if (reqConfig.require_address_proof_doc && !documents.some((d) => d.document_type === "proof_of_address")) {
        toast.error("Please upload proof of address before continuing.");
        return;
      }
    }
    if (step === 4 && reqConfig.collect_business_info) {
      const cacReq = sellerType === "individual" ? reqConfig.require_cac_for_individual : reqConfig.require_cac_for_business;
      if (cacReq && !cacNumber.trim()) {
        toast.error("Please enter your CAC registration number.");
        return;
      }
      if (reqConfig.require_cac_doc_for_business && sellerType !== "individual" && !documents.some((d) => d.document_type === "cac_certificate")) {
        toast.error("Please upload your CAC certificate or business permit.");
        return;
      }
    }
    if (step === 5 && reqConfig.collect_storefront_info && (!storeName.trim() || !storeSlug.trim())) {
      toast.error("Store name and unique store username/slug are required.");
      return;
    }
    if (
      step === 6 &&
      reqConfig.collect_banking_payout &&
      reqConfig.require_banking_details &&
      (!bankName || !/^\d{10}$/.test(accountNumber.trim()) || !accountHolderName.trim())
    ) {
      toast.error("Please select your bank and enter a valid 10-digit account number and holder name.");
      return;
    }
    if (step === 7 && reqConfig.require_agreements && !AGREEMENTS_LIST.every((a) => Boolean(acceptedPolicies[a.key]))) {
      toast.error("Please accept all seller agreements and marketplace policies.");
      return;
    }

    try {
      const enabledIds = STAGES.filter((s) => isStageEnabled(s.id)).map((s) => s.id);
      const next = enabledIds.find((id) => id > step) ?? 8;
      await saveDraftAndEnsureSeller(next);
      setStep(next);
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (err: any) {
      toast.error(err.message || "Could not save progress");
    }
  };

  const handleVerifyNin = async () => {
    if (!ndpaConsent) {
      toast.error("Please review and check the NDPA identity consent box first.");
      return;
    }
    if (idType === "NIN" && !/^\d{11}$/.test(ninInput.replace(/\s+/g, ""))) {
      toast.error("Please enter a valid 11-digit NIN.");
      return;
    }
    setVerifyingNin(true);
    try {
      await saveDraftAndEnsureSeller(3);
      const res = await invokeKycVerify({
        action: "verify_nin",
        idType,
        nin: ninInput.replace(/\s+/g, ""),
        firstName,
        lastName,
        dateOfBirth,
        ndpaConsent,
        sandboxMode,
      });
      const ws = await fetchMySellerWorkspace();
      if (ws.kycRecord) setKycRecord(ws.kycRecord);
      setNinInput("");
      if (res.verification_status === "verified") {
        toast.success("Identity verified with live provider!");
      } else if (!res.live_provider_active) {
        toast.info("Masked NIN recorded safely. Live verification key is inactive, queued for Admin KYC review.");
      } else {
        toast.warning(res.failure_reason || `KYC outcome: ${res.verification_status}`);
      }
    } catch (err: any) {
      toast.error(err.message || "KYC verification request failed");
    } finally {
      setVerifyingNin(false);
    }
  };

  const handleVerifyBank = async () => {
    if (!bankCode || !/^\d{10}$/.test(accountNumber.trim())) {
      toast.error("Select a bank and enter a valid 10-digit NUBAN account number.");
      return;
    }
    setVerifyingBank(true);
    try {
      await saveDraftAndEnsureSeller(6);
      const res = await invokeKycVerify({
        action: "verify_bank_account",
        bankCode,
        bankName,
        accountNumber: accountNumber.trim(),
        accountHolderName: accountHolderName.trim(),
      });
      if (res.account_holder_name) setAccountHolderName(res.account_holder_name);
      setBankVerified(Boolean(res.bank_verified));
      if (res.bank_verified) {
        toast.success(`Bank resolved: ${res.account_holder_name}`);
      } else {
        toast.info(res.message || "Bank details saved for manual verification.");
      }
    } catch (err: any) {
      toast.error(err.message || "Could not verify bank account");
    } finally {
      setVerifyingBank(false);
    }
  };

  const handleDocUpload = async (docType: SellerDocument["document_type"], file: File | undefined) => {
    if (!file) return;
    setUploadingDoc(true);
    try {
      const id = sellerId || (await saveDraftAndEnsureSeller(step));
      const doc = await uploadPrivateKycDocument(id, docType, file);
      setDocuments((prev) => [doc, ...prev]);
      toast.success("Document uploaded securely to private KYC vault.");
    } catch (err: any) {
      toast.error(err.message || "Document upload failed");
    } finally {
      setUploadingDoc(false);
    }
  };

  const handleStoreImageUpload = async (kind: "logo" | "banner", file: File | undefined) => {
    if (!file) return;
    try {
      const url = await uploadMarketplaceMedia(file, `store-${kind}`);
      if (kind === "logo") setStoreLogoUrl(url);
      else setStoreBannerUrl(url);
      toast.success(`Store ${kind} uploaded`);
    } catch (err: any) {
      toast.error(err.message || "Upload failed");
    }
  };

  const handleSubmitApplication = async () => {
    if (reqConfig.require_agreements && !AGREEMENTS_LIST.every((a) => Boolean(acceptedPolicies[a.key]))) {
      toast.error("Please accept all agreements in Stage 7 before submitting.");
      setStep(7);
      return;
    }
    if (reqConfig.collect_kyc_nin && reqConfig.require_nin && !kycRecord) {
      toast.error("Please complete Stage 3 KYC identity submission first.");
      setStep(3);
      return;
    }
    if (reqConfig.collect_kyc_nin && reqConfig.require_id_card_doc && !documents.some((d) => d.document_type === "id_card")) {
      toast.error("Please upload your Govt ID card document in Stage 3 before submitting.");
      setStep(3);
      return;
    }
    setSaving(true);
    try {
      const nextStatus =
        kycRecord?.verification_status === "verified"
          ? "under_review"
          : reqConfig.collect_kyc_nin && reqConfig.require_nin
            ? "identity_verification_pending"
            : "submitted";
      const saved = await upsertSellerProfileDraft({
        ...buildProfilePayload(8),
        application_status: nextStatus,
        submitted_at: new Date().toISOString(),
      });
      await saveDraftAndEnsureSeller(8);
      if (user?.id) {
        await sendMarketplaceNotification({
          userId: user.id,
          toEmail: email,
          title: "Seller Application Submitted",
          message: `Thank you ${firstName}! Your STEM Genius seller application (${storeName}) has been submitted and is currently ${nextStatus.replace(/_/g, " ")}.`,
          actionUrl: "/seller/verification",
        });
      }
      toast.success("Application submitted for verification!");
      navigate("/seller/verification", { state: { submittedId: saved.id } });
    } catch (err: any) {
      toast.error(err.message || "Submission failed");
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <Loader2 className="w-8 h-8 animate-spin text-primary" />
      </div>
    );
  }

  const allAgreed = AGREEMENTS_LIST.every((a) => Boolean(acceptedPolicies[a.key]));

  return (
    <div className="min-h-screen bg-background pb-12">
      <header className="sticky top-0 z-30 border-b border-border bg-card/90 backdrop-blur-md">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Button variant="ghost" size="sm" onClick={() => navigate("/marketplace")}>
              <ArrowLeft className="w-4 h-4 mr-1" /> Marketplace
            </Button>
            <div>
              <h1 className="text-sm sm:text-base font-bold">Seller Onboarding & KYC</h1>
              <p className="text-[11px] text-muted-foreground">Stage {step} of 8 · {STAGES[step - 1].title}</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" disabled={saving} onClick={() => saveDraftAndEnsureSeller(step).then(() => toast.success("Draft saved"))}>
              {saving ? <Loader2 className="w-3.5 h-3.5 mr-1 animate-spin" /> : null}
              Save Draft
            </Button>
            {applicationStatus !== "draft" && (
              <Button size="sm" variant="secondary" onClick={() => navigate("/seller/verification")}>
                Status Tracker
              </Button>
            )}
          </div>
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-4 sm:px-6 pt-6 space-y-6">
        {/* Progress header */}
        <Card className="p-4 sm:p-5 border-border/70">
          <div className="flex items-center justify-between text-xs text-muted-foreground mb-2">
            <span>Onboarding Progress</span>
            <span className="font-semibold text-foreground">{Math.round((step / 8) * 100)}%</span>
          </div>
          <Progress value={(step / 8) * 100} className="h-2 mb-4" />
          <div className="grid grid-cols-4 sm:grid-cols-8 gap-1.5">
            {STAGES.filter((s) => isStageEnabled(s.id)).map((s) => {
              const active = step === s.id;
              const done = step > s.id;
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => (done || s.id <= step ? setStep(s.id) : null)}
                  className={`flex flex-col items-center p-2 rounded-lg text-[11px] font-medium transition-colors ${
                    active
                      ? "bg-primary text-primary-foreground"
                      : done
                        ? "bg-primary/10 text-primary hover:bg-primary/20"
                        : "bg-muted/50 text-muted-foreground"
                  }`}
                >
                  <s.icon className="w-3.5 h-3.5 mb-1" />
                  <span className="truncate w-full text-center">{s.title}</span>
                </button>
              );
            })}
          </div>
        </Card>

        <Card className="p-5 sm:p-8 border-border/70">
          {/* STAGE 1 */}
          {step === 1 && (
            <div className="space-y-5">
              <div>
                <h2 className="text-xl font-bold">Stage 1: Account & Contact Information</h2>
                <p className="text-sm text-muted-foreground">Linked to your existing STEM Genius account ({user?.email}).</p>
              </div>
              <div className="grid sm:grid-cols-3 gap-4">
                <div>
                  <Label>Legal First Name *</Label>
                  <Input className="mt-1.5" value={firstName} onChange={(e) => setFirstName(e.target.value)} />
                </div>
                <div>
                  <Label>Middle Name (Optional)</Label>
                  <Input className="mt-1.5" value={middleName} onChange={(e) => setMiddleName(e.target.value)} />
                </div>
                <div>
                  <Label>Legal Surname *</Label>
                  <Input className="mt-1.5" value={lastName} onChange={(e) => setLastName(e.target.value)} />
                </div>
              </div>
              <div className="grid sm:grid-cols-2 gap-4">
                <div>
                  <Label>Account Email *</Label>
                  <div className="flex gap-2 mt-1.5">
                    <Input value={email} onChange={(e) => setEmail(e.target.value)} />
                    <Badge variant={emailVerified ? "default" : "secondary"} className="shrink-0 self-center">
                      {emailVerified ? "Verified" : "Unverified"}
                    </Badge>
                  </div>
                </div>
                <div>
                  <Label>Phone Number *</Label>
                  <div className="flex gap-2 mt-1.5">
                    <Input placeholder="+2348012345678" value={phone} onChange={(e) => setPhone(e.target.value)} />
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        if (!/^\+?\d{10,15}$/.test(phone.replace(/\s+/g, ""))) {
                          toast.error("Enter a valid phone number first.");
                          return;
                        }
                        setPhoneVerified(true);
                        toast.success("Phone contact confirmed on seller profile.");
                      }}
                    >
                      {phoneVerified ? "Confirmed" : "Confirm"}
                    </Button>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* STAGE 2 */}
          {step === 2 && (
            <div className="space-y-5">
              <div>
                <h2 className="text-xl font-bold">Stage 2: Personal Information</h2>
                <p className="text-sm text-muted-foreground">Used strictly for identity matching and Nigeria Data Protection Act compliance.</p>
              </div>
              <div className="grid sm:grid-cols-3 gap-4">
                <div>
                  <Label>Date of Birth {reqConfig.require_date_of_birth ? "*" : "(Optional)"}</Label>
                  <Input type="date" className="mt-1.5" value={dateOfBirth} onChange={(e) => setDateOfBirth(e.target.value)} />
                </div>
                <div>
                  <Label>Gender {reqConfig.require_gender ? "*" : "(Optional)"}</Label>
                  <Select value={gender} onValueChange={setGender}>
                    <SelectTrigger className="mt-1.5"><SelectValue placeholder="Select gender" /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="female">Female</SelectItem>
                      <SelectItem value="male">Male</SelectItem>
                      <SelectItem value="prefer_not_to_say">Prefer not to say</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div>
                  <Label>Nationality *</Label>
                  <Input className="mt-1.5" value={nationality} onChange={(e) => setNationality(e.target.value)} />
                </div>
              </div>
              <div>
                <Label>Residential Address {reqConfig.require_residential_address ? "*" : "(Optional)"}</Label>
                <Input className="mt-1.5" placeholder="Street & house number" value={residentialAddress} onChange={(e) => setResidentialAddress(e.target.value)} />
              </div>
              <div className="grid sm:grid-cols-4 gap-4">
                <div>
                  <Label>State *</Label>
                  <Select value={stateName} onValueChange={setStateName}>
                    <SelectTrigger className="mt-1.5"><SelectValue placeholder="Select state" /></SelectTrigger>
                    <SelectContent>
                      {NIGERIAN_STATES.map((s) => (
                        <SelectItem key={s} value={s}>{s}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div>
                  <Label>Local Government Area (LGA)</Label>
                  <Input className="mt-1.5" value={lga} onChange={(e) => setLga(e.target.value)} />
                </div>
                <div>
                  <Label>City *</Label>
                  <Input className="mt-1.5" value={city} onChange={(e) => setCity(e.target.value)} />
                </div>
                <div>
                  <Label>Postal Code</Label>
                  <Input className="mt-1.5" value={postalCode} onChange={(e) => setPostalCode(e.target.value)} />
                </div>
              </div>
            </div>
          )}

          {/* STAGE 3: KYC & NIN */}
          {step === 3 && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h2 className="text-xl font-bold">Stage 3: Identity Verification (KYC)</h2>
                  <p className="text-sm text-muted-foreground">Submit your Nigerian NIN securely. Your full NIN is never displayed back or exposed to admins.</p>
                </div>
                <Badge variant={providerStatus.nin_provider_active ? "default" : "outline"}>
                  Provider: {providerStatus.nin_provider_active ? providerStatus.nin_provider.toUpperCase() : "Manual Review / Sandbox"}
                </Badge>
              </div>

              {!providerStatus.nin_provider_active && (
                <Alert className="border-amber-500/40 bg-amber-500/10">
                  <AlertTriangle className="h-4 w-4 text-amber-500" />
                  <AlertDescription className="text-xs sm:text-sm">
                    <strong>Live NIN Provider API Keys Not Active:</strong> External NIN gateway keys (Dojah, Prembly, or QoreID) are not configured on this environment. Submitting your NIN hashes and masks it securely and routes your application for <strong>Administrator Manual Review</strong> (it will never be auto-marked as live verified).
                  </AlertDescription>
                </Alert>
              )}

              {kycRecord && (
                <div className="p-4 rounded-xl border border-border bg-muted/40 flex flex-wrap items-center justify-between gap-3">
                  <div className="space-y-1">
                    <p className="text-sm font-semibold flex items-center gap-2">
                      <Lock className="w-4 h-4 text-primary" />
                      Recorded {kycRecord.id_type}: {kycRecord.nin_masked}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      Ref: {kycRecord.verification_reference} · Environment: {kycRecord.provider_environment} · Attempts: {kycRecord.attempts_count}
                    </p>
                    {kycRecord.failure_reason && (
                      <p className="text-xs text-amber-600">{kycRecord.failure_reason}</p>
                    )}
                  </div>
                  <Badge variant={kycRecord.verification_status === "verified" ? "default" : "secondary"}>
                    {kycRecord.verification_status.replace(/_/g, " ").toUpperCase()}
                  </Badge>
                </div>
              )}

              <div className="grid sm:grid-cols-3 gap-4">
                <div>
                  <Label>ID Type</Label>
                  <Select value={idType} onValueChange={setIdType}>
                    <SelectTrigger className="mt-1.5"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="NIN">National Identification Number (NIN)</SelectItem>
                      <SelectItem value="PASSPORT">International Passport</SelectItem>
                      <SelectItem value="DRIVERS_LICENSE">Driver&apos;s Licence</SelectItem>
                      <SelectItem value="VOTERS_CARD">Voter&apos;s Card</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="sm:col-span-2">
                  <Label>11-Digit NIN / ID Number *</Label>
                  <Input
                    className="mt-1.5"
                    type="password"
                    autoComplete="off"
                    placeholder="Enter 11-digit NIN (stored hashed + masked only)"
                    value={ninInput}
                    onChange={(e) => setNinInput(e.target.value)}
                  />
                </div>
              </div>

              <div className="p-4 rounded-xl border border-border bg-card space-y-3">
                <div className="flex items-start gap-2.5">
                  <Checkbox id="ndpa-consent" checked={ndpaConsent} onCheckedChange={(v) => setNdpaConsent(Boolean(v))} />
                  <Label htmlFor="ndpa-consent" className="text-xs leading-relaxed cursor-pointer">
                    <strong>NDPA Identity Processing Consent:</strong> I consent to STEM Genius processing my submitted identification details solely for merchant KYC, fraud prevention, and payout compliance under the Nigeria Data Protection Act.
                  </Label>
                </div>
                {!providerStatus.nin_provider_active && (
                  <div className="flex items-start gap-2.5 pt-1">
                    <Checkbox id="sandbox-mode" checked={sandboxMode} onCheckedChange={(v) => setSandboxMode(Boolean(v))} />
                    <Label htmlFor="sandbox-mode" className="text-xs text-muted-foreground cursor-pointer">
                      Tag this submission as Test/Sandbox Review Environment (still requires admin verification).
                    </Label>
                  </div>
                )}
                <Button type="button" onClick={handleVerifyNin} disabled={verifyingNin}>
                  {verifyingNin ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <ShieldCheck className="w-4 h-4 mr-2" />}
                  {providerStatus.nin_provider_active ? "Verify Identity Now" : "Submit Masked ID for KYC Review"}
                </Button>
              </div>

              <div className="space-y-2">
                <Label>Supporting Identity / Address Document (Private Encrypted Storage)</Label>
                <div className="flex flex-wrap gap-2">
                  <label className="inline-flex items-center gap-2 px-3 py-2 rounded-lg border border-dashed border-border hover:border-primary cursor-pointer text-xs font-medium">
                    <Upload className="w-4 h-4 text-primary" />
                    {uploadingDoc ? "Uploading..." : `Upload Govt ID Card / Slip ${reqConfig.require_id_card_doc ? "(Required)" : "(Optional)"}`}
                    <input type="file" accept="image/*,.pdf" className="hidden" onChange={(e) => handleDocUpload("id_card", e.target.files?.[0])} />
                  </label>
                  <label className="inline-flex items-center gap-2 px-3 py-2 rounded-lg border border-dashed border-border hover:border-primary cursor-pointer text-xs font-medium">
                    <Upload className="w-4 h-4 text-primary" />
                    {`Upload Proof of Address ${reqConfig.require_address_proof_doc ? "(Required)" : "(Optional)"}`}
                    <input type="file" accept="image/*,.pdf" className="hidden" onChange={(e) => handleDocUpload("proof_of_address", e.target.files?.[0])} />
                  </label>
                </div>
                {documents.length > 0 && (
                  <div className="grid sm:grid-cols-2 gap-2 pt-2">
                    {documents.map((d) => (
                      <div key={d.id} className="text-xs p-2.5 rounded-lg bg-muted/50 border border-border flex items-center justify-between">
                        <span className="truncate">{d.document_type.replace(/_/g, " ")} · {d.file_name}</span>
                        <Badge variant="outline" className="text-[10px]">{d.review_status}</Badge>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* STAGE 4: BUSINESS */}
          {step === 4 && (
            <div className="space-y-5">
              <div>
                <h2 className="text-xl font-bold">Stage 4: Business & Seller Profile</h2>
                <p className="text-sm text-muted-foreground">Select the seller model that matches your activity. CAC registration is optional for individual sellers.</p>
              </div>
              <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {SELLER_TYPES.map((st) => (
                  <button
                    key={st.value}
                    type="button"
                    onClick={() => setSellerType(st.value)}
                    className={`p-3 rounded-xl border text-left transition-all ${
                      sellerType === st.value ? "border-primary bg-primary/5 ring-1 ring-primary/30" : "border-border hover:border-primary/40"
                    }`}
                  >
                    <p className="text-xs font-bold">{st.label}</p>
                    <p className="text-[11px] text-muted-foreground mt-1">{st.description}</p>
                  </button>
                ))}
              </div>
              <div className="grid sm:grid-cols-2 gap-4">
                <div>
                  <Label>Business / Trading Name</Label>
                  <Input className="mt-1.5" placeholder="e.g. MedNotes Hub or TastyBites" value={businessName} onChange={(e) => setBusinessName(e.target.value)} />
                </div>
                <div>
                  <Label>CAC Registration Number {SELLER_TYPES.find((s) => s.value === sellerType)?.cacRecommended ? "(Recommended)" : "(Optional)"}</Label>
                  <Input className="mt-1.5" placeholder="RC / BN number if registered" value={cacNumber} onChange={(e) => setCacNumber(e.target.value)} />
                </div>
              </div>
              <div>
                <Label>What will you sell or offer?</Label>
                <Textarea className="mt-1.5" rows={3} value={businessDescription} onChange={(e) => setBusinessDescription(e.target.value)} />
              </div>
              <div className="grid sm:grid-cols-2 gap-4">
                <div>
                  <Label>Business Operating Address</Label>
                  <Input className="mt-1.5" value={businessAddress} onChange={(e) => setBusinessAddress(e.target.value)} />
                </div>
                <div>
                  <Label>Operating State</Label>
                  <Select value={businessState} onValueChange={setBusinessState}>
                    <SelectTrigger className="mt-1.5"><SelectValue placeholder="Select state" /></SelectTrigger>
                    <SelectContent>
                      {NIGERIAN_STATES.map((s) => (
                        <SelectItem key={s} value={s}>{s}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div>
                  <Label>Website (Optional)</Label>
                  <Input className="mt-1.5" placeholder="https://..." value={websiteUrl} onChange={(e) => setWebsiteUrl(e.target.value)} />
                </div>
                <div>
                  <Label>Instagram / Social Handle (Optional)</Label>
                  <Input className="mt-1.5" placeholder="@yourstore" value={instagramHandle} onChange={(e) => setInstagramHandle(e.target.value)} />
                </div>
              </div>
              <div>
                <label className="inline-flex items-center gap-2 px-3 py-2 rounded-lg border border-dashed border-border hover:border-primary cursor-pointer text-xs font-medium">
                  <Upload className="w-4 h-4 text-primary" />
                  Upload CAC Certificate / Business Permit (Optional)
                  <input type="file" accept="image/*,.pdf" className="hidden" onChange={(e) => handleDocUpload("cac_certificate", e.target.files?.[0])} />
                </label>
              </div>
            </div>
          )}

          {/* STAGE 5: STOREFRONT */}
          {step === 5 && (
            <div className="space-y-5">
              <div>
                <h2 className="text-xl font-bold">Stage 5: Storefront Setup</h2>
                <p className="text-sm text-muted-foreground">Customize how customers see your store at <code className="text-xs bg-muted px-1.5 py-0.5 rounded">/marketplace/store/{storeSlug || "your-store"}</code>.</p>
              </div>
              <div className="grid sm:grid-cols-2 gap-4">
                <div>
                  <Label>Store Name *</Label>
                  <Input
                    className="mt-1.5"
                    value={storeName}
                    onChange={(e) => {
                      const val = e.target.value;
                      setStoreName(val);
                      if (!storeSlug) setStoreSlug(slugifyStoreName(val));
                    }}
                  />
                </div>
                <div>
                  <Label>Store Username / Slug *</Label>
                  <Input className="mt-1.5" value={storeSlug} onChange={(e) => setStoreSlug(slugifyStoreName(e.target.value))} />
                </div>
              </div>
              <div className="grid sm:grid-cols-2 gap-4">
                <div>
                  <Label>Primary Category</Label>
                  <Select value={primaryCategoryId} onValueChange={setPrimaryCategoryId}>
                    <SelectTrigger className="mt-1.5"><SelectValue placeholder="Choose main category" /></SelectTrigger>
                    <SelectContent>
                      {categories.map((c) => (
                        <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div>
                  <Label>Tagline</Label>
                  <Input className="mt-1.5" placeholder="Short value proposition" value={storeTagline} onChange={(e) => setStoreTagline(e.target.value)} />
                </div>
              </div>
              <div>
                <Label>Store Description</Label>
                <Textarea className="mt-1.5" rows={3} value={storeDescription} onChange={(e) => setStoreDescription(e.target.value)} />
              </div>
              <div className="grid sm:grid-cols-2 gap-4">
                <div>
                  <Label>Store Logo</Label>
                  <div className="mt-1.5 flex items-center gap-3">
                    {storeLogoUrl && <img src={storeLogoUrl} alt="Logo" className="w-12 h-12 rounded-lg object-cover border" />}
                    <Input type="file" accept="image/*" onChange={(e) => handleStoreImageUpload("logo", e.target.files?.[0])} />
                  </div>
                </div>
                <div>
                  <Label>Store Banner</Label>
                  <div className="mt-1.5 flex items-center gap-3">
                    {storeBannerUrl && <img src={storeBannerUrl} alt="Banner" className="w-20 h-12 rounded-lg object-cover border" />}
                    <Input type="file" accept="image/*" onChange={(e) => handleStoreImageUpload("banner", e.target.files?.[0])} />
                  </div>
                </div>
              </div>
              <div className="grid sm:grid-cols-2 gap-4">
                <div>
                  <Label>Shipping / Delivery Policy</Label>
                  <Input className="mt-1.5" placeholder="e.g. Same-day campus delivery; 2-4 days nationwide" value={shippingPolicy} onChange={(e) => setShippingPolicy(e.target.value)} />
                </div>
                <div>
                  <Label>Refund / Return Policy</Label>
                  <Input className="mt-1.5" placeholder="e.g. 7-day return on unopened physical goods" value={returnPolicy} onChange={(e) => setReturnPolicy(e.target.value)} />
                </div>
              </div>
            </div>
          )}

          {/* STAGE 6: BANKING */}
          {step === 6 && (
            <div className="space-y-5">
              <div>
                <h2 className="text-xl font-bold">Stage 6: Banking & Payout Verification</h2>
                <p className="text-sm text-muted-foreground">Provide your Nigerian bank account for marketplace sales payouts.</p>
              </div>
              <Alert>
                <Info className="h-4 w-4" />
                <AlertDescription className="text-xs">
                  {providerStatus.bank_provider_active
                    ? "Paystack NUBAN account verification is active."
                    : "Live Paystack NUBAN lookup key is not configured. Entered account details will be saved for administrator verification before payouts."}
                </AlertDescription>
              </Alert>
              <div className="grid sm:grid-cols-2 gap-4">
                <div>
                  <Label>Bank Name *</Label>
                  <Select
                    value={bankCode}
                    onValueChange={(code) => {
                      setBankCode(code);
                      const found = NIGERIAN_BANKS.find((b) => b.code === code);
                      if (found) setBankName(found.name);
                    }}
                  >
                    <SelectTrigger className="mt-1.5"><SelectValue placeholder="Select Nigerian bank" /></SelectTrigger>
                    <SelectContent>
                      {NIGERIAN_BANKS.map((b) => (
                        <SelectItem key={b.code} value={b.code}>{b.name}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div>
                  <Label>10-Digit Account Number *</Label>
                  <div className="flex gap-2 mt-1.5">
                    <Input maxLength={10} placeholder="0123456789" value={accountNumber} onChange={(e) => setAccountNumber(e.target.value.replace(/\D/g, ""))} />
                    <Button type="button" variant="outline" onClick={handleVerifyBank} disabled={verifyingBank}>
                      {verifyingBank ? <Loader2 className="w-4 h-4 animate-spin" /> : "Resolve"}
                    </Button>
                  </div>
                </div>
              </div>
              <div>
                <Label>Account Holder Name *</Label>
                <div className="flex gap-2 mt-1.5">
                  <Input value={accountHolderName} onChange={(e) => setAccountHolderName(e.target.value)} placeholder="Must match seller or registered business name" />
                  <Badge variant={bankVerified ? "default" : "secondary"} className="self-center shrink-0">
                    {bankVerified ? "API Verified" : "Pending Review"}
                  </Badge>
                </div>
              </div>
            </div>
          )}

          {/* STAGE 7: AGREEMENTS */}
          {step === 7 && (
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div>
                  <h2 className="text-xl font-bold">Stage 7: Seller Agreements & Policies</h2>
                  <p className="text-sm text-muted-foreground">Accept all compliance and conduct policies (Version 2026.1).</p>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    const next: Record<string, boolean> = {};
                    AGREEMENTS_LIST.forEach((a) => (next[a.key] = true));
                    setAcceptedPolicies(next);
                  }}
                >
                  Accept All Policies
                </Button>
              </div>
              <div className="space-y-2.5">
                {AGREEMENTS_LIST.map((ag) => (
                  <label
                    key={ag.key}
                    className="flex items-start gap-3 p-3.5 rounded-xl border border-border hover:border-primary/40 cursor-pointer bg-card/50"
                  >
                    <Checkbox
                      checked={Boolean(acceptedPolicies[ag.key])}
                      onCheckedChange={(v) => setAcceptedPolicies((prev) => ({ ...prev, [ag.key]: Boolean(v) }))}
                    />
                    <span className="text-sm font-medium">{ag.label}</span>
                  </label>
                ))}
              </div>
            </div>
          )}

          {/* STAGE 8: REVIEW */}
          {step === 8 && (
            <div className="space-y-5">
              <div>
                <h2 className="text-xl font-bold">Stage 8: Final Application Summary</h2>
                <p className="text-sm text-muted-foreground">Review every section before submitting your seller application for review.</p>
              </div>
              <div className="grid sm:grid-cols-2 gap-4 text-sm">
                <Card className="p-4 bg-muted/30 space-y-1.5">
                  <div className="flex justify-between"><span className="font-semibold">Personal & Contact</span><button type="button" onClick={() => setStep(1)} className="text-xs text-primary">Edit</button></div>
                  <p className="text-xs text-muted-foreground">{firstName} {middleName} {lastName}</p>
                  <p className="text-xs text-muted-foreground">{email} · {phone}</p>
                  <p className="text-xs text-muted-foreground">{residentialAddress}, {city}, {stateName}</p>
                </Card>
                <Card className="p-4 bg-muted/30 space-y-1.5">
                  <div className="flex justify-between"><span className="font-semibold">KYC Identity</span><button type="button" onClick={() => setStep(3)} className="text-xs text-primary">Edit</button></div>
                  <p className="text-xs text-muted-foreground">Masked ID: {kycRecord?.nin_masked || "Not submitted"}</p>
                  <p className="text-xs text-muted-foreground">Status: {kycRecord?.verification_status || "Pending"}</p>
                  <p className="text-xs text-muted-foreground">Documents uploaded: {documents.length}</p>
                </Card>
                <Card className="p-4 bg-muted/30 space-y-1.5">
                  <div className="flex justify-between"><span className="font-semibold">Business & Storefront</span><button type="button" onClick={() => setStep(5)} className="text-xs text-primary">Edit</button></div>
                  <p className="text-xs text-muted-foreground">Store: {storeName} (@{storeSlug})</p>
                  <p className="text-xs text-muted-foreground">Type: {sellerType.replace(/_/g, " ")} {cacNumber ? `· CAC: ${cacNumber}` : ""}</p>
                </Card>
                <Card className="p-4 bg-muted/30 space-y-1.5">
                  <div className="flex justify-between"><span className="font-semibold">Payout & Agreements</span><button type="button" onClick={() => setStep(6)} className="text-xs text-primary">Edit</button></div>
                  <p className="text-xs text-muted-foreground">{bankName} · ****{accountNumber.slice(-4)} ({accountHolderName})</p>
                  <p className="text-xs text-muted-foreground">Agreements: {allAgreed ? "All 8 Accepted" : "Incomplete"}</p>
                </Card>
              </div>
            </div>
          )}

          {/* Footer Navigation */}
          <div className="flex items-center justify-between pt-6 mt-6 border-t border-border">
            <Button
              type="button"
              variant="outline"
              disabled={step <= 1}
              onClick={() => {
                const enabledIds = STAGES.filter((s) => isStageEnabled(s.id)).map((s) => s.id);
                const prev = [...enabledIds].reverse().find((id) => id < step) ?? 1;
                setStep(prev);
              }}
            >
              <ArrowLeft className="w-4 h-4 mr-1.5" /> Previous
            </Button>

            {step < 8 ? (
              <Button type="button" onClick={handleNext} disabled={saving}>
                {saving ? <Loader2 className="w-4 h-4 mr-1.5 animate-spin" /> : null}
                Save & Continue
                <ArrowRight className="w-4 h-4 ml-1.5" />
              </Button>
            ) : (
              <Button type="button" onClick={handleSubmitApplication} disabled={saving}>
                {saving ? <Loader2 className="w-4 h-4 mr-1.5 animate-spin" /> : <Check className="w-4 h-4 mr-1.5" />}
                Submit Seller Application
              </Button>
            )}
          </div>
        </Card>
      </main>
    </div>
  );
}
