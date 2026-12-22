import { supabase } from "@/integrations/supabase/client";

const db = supabase as any;

export type SellerApplicationStatus =
  | "draft"
  | "submitted"
  | "under_review"
  | "identity_verification_pending"
  | "business_verification_pending"
  | "action_required"
  | "approved"
  | "rejected"
  | "suspended"
  | "deactivated";

export type SellerType =
  | "individual"
  | "registered_business"
  | "sole_proprietor"
  | "company"
  | "educational_creator"
  | "service_provider"
  | "institution";

export type ProductType =
  | "physical"
  | "digital"
  | "book"
  | "video"
  | "audio"
  | "course"
  | "service"
  | "appointment"
  | "subscription"
  | "bundle"
  | "academic_material";

export interface ProductCategory {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  icon_name: string | null;
  image_url: string | null;
  allowed_product_types: string[];
  display_order: number;
  is_active: boolean;
  is_restricted: boolean;
  restriction_note: string | null;
}

export interface ProductSubcategory {
  id: string;
  category_id: string;
  name: string;
  slug: string;
  description: string | null;
  display_order: number;
  is_active: boolean;
}

export interface SellerProfile {
  id: string;
  user_id: string;
  application_status: SellerApplicationStatus;
  onboarding_step: number;
  seller_type: SellerType;
  first_name: string | null;
  middle_name: string | null;
  last_name: string | null;
  email: string | null;
  phone: string | null;
  email_verified: boolean;
  phone_verified: boolean;
  date_of_birth: string | null;
  gender: string | null;
  nationality: string | null;
  residential_address: string | null;
  state: string | null;
  lga: string | null;
  city: string | null;
  postal_code: string | null;
  business_name: string | null;
  business_description: string | null;
  business_address: string | null;
  business_state: string | null;
  business_email: string | null;
  business_phone: string | null;
  cac_number: string | null;
  social_links: Record<string, string>;
  bank_name: string | null;
  bank_code: string | null;
  account_number: string | null;
  account_holder_name: string | null;
  bank_verified: boolean;
  bank_verification_reference: string | null;
  agreements_accepted: boolean;
  agreements_accepted_at: string | null;
  agreements_version: string | null;
  accepted_policies: Record<string, boolean>;
  ndpa_consent_accepted: boolean;
  ndpa_consent_at: string | null;
  submitted_at: string | null;
  reviewed_at: string | null;
  approved_at: string | null;
  rejection_reason: string | null;
  action_required_notes: string | null;
  admin_internal_notes: string | null;
  status_history: Array<{ status: string; note?: string; at: string; by?: string }>;
  created_at: string;
  updated_at: string;
}

export interface SellerStore {
  id: string;
  seller_id: string;
  user_id: string;
  store_name: string;
  store_slug: string;
  tagline: string | null;
  description: string | null;
  logo_url: string | null;
  banner_url: string | null;
  primary_category_id: string | null;
  product_categories: string[];
  support_email: string | null;
  support_phone: string | null;
  location_state: string | null;
  location_city: string | null;
  policies: { shipping?: string; returns?: string; support_hours?: string };
  announcement: string | null;
  is_verified: boolean;
  is_active: boolean;
  views_count: number;
  rating_average: number;
  reviews_count: number;
  created_at: string;
  updated_at: string;
}

export interface SellerKycRecord {
  id: string;
  seller_id: string;
  user_id: string;
  id_type: string;
  nin_masked: string | null;
  provider_name: string;
  provider_environment: string;
  verification_status: string;
  verification_reference: string | null;
  name_match_score: number | null;
  dob_match: boolean | null;
  submitted_full_name: string | null;
  ndpa_consent_given: boolean;
  failure_reason: string | null;
  manual_review_notes: string | null;
  attempts_count: number;
  last_attempt_at: string | null;
  verified_at: string | null;
}

export interface SellerDocument {
  id: string;
  seller_id: string;
  user_id: string;
  document_type: string;
  file_name: string;
  storage_path: string;
  mime_type: string | null;
  file_size_bytes: number | null;
  review_status: string;
  review_notes: string | null;
  created_at: string;
}

export interface ProductVariant {
  id: string;
  product_id: string;
  seller_user_id: string;
  name: string;
  sku: string | null;
  attributes: Record<string, string>;
  price: number;
  compare_at_price: number | null;
  stock_quantity: number;
  image_url: string | null;
  is_active: boolean;
}

export interface MarketplaceProduct {
  id: string;
  author_id: string;
  seller_id: string | null;
  store_id: string | null;
  category_id: string | null;
  subcategory_id: string | null;
  title: string;
  description: string | null;
  cover_image_url: string | null;
  pdf_url: string | null;
  video_url: string | null;
  audio_url: string | null;
  preview_url: string | null;
  price: number;
  compare_at_price: number | null;
  is_free: boolean;
  category: string;
  product_type: string;
  book_type: string;
  requires_delivery: boolean;
  delivery_fee: number | null;
  stock_quantity: number | null;
  low_stock_threshold: number;
  has_variants: boolean;
  sku: string | null;
  slug: string | null;
  weight_kg: number | null;
  dimensions: Record<string, any> | null;
  file_format: string | null;
  duration_seconds: number | null;
  delivery_method: string | null;
  turnaround_days: number | null;
  return_policy: string | null;
  tags: string[];
  is_approved: boolean;
  is_featured: boolean;
  is_archived: boolean;
  moderation_status: string;
  moderation_reason: string | null;
  downloads_count: number;
  views_count: number;
  rating_average: number;
  reviews_count: number;
  metadata: Record<string, any> | null;
  created_at: string;
  updated_at: string;
  seller_stores?: Partial<SellerStore> | null;
}

export interface ProductCollection {
  id: string;
  seller_id: string;
  store_id: string;
  user_id: string;
  name: string;
  slug: string;
  description: string | null;
  cover_image_url: string | null;
  is_featured: boolean;
  is_published: boolean;
  display_order: number;
  items_count?: number;
}

export interface SellerWallet {
  id: string;
  seller_id: string;
  user_id: string;
  available_balance: number;
  pending_balance: number;
  total_gross_sales: number;
  total_commission_paid: number;
  total_net_earned: number;
  total_withdrawn: number;
  total_refunded: number;
  currency: string;
}

export interface CartItem {
  bookId: string;
  variantId?: string | null;
  variantName?: string | null;
  title: string;
  price: number;
  quantity: number;
  coverImage?: string | null;
  productType: string;
  requiresDelivery: boolean;
  deliveryFee: number;
  sellerUserId: string;
  storeName?: string | null;
}

export const SELLER_TYPES: { value: SellerType; label: string; description: string; cacRecommended?: boolean }[] = [
  { value: "individual", label: "Individual Seller", description: "Students or individuals selling permitted items, notes or goods" },
  { value: "educational_creator", label: "Educational Content Creator", description: "Authors, lecturers, tutors publishing books, videos, audio or courses" },
  { value: "service_provider", label: "Independent Service Provider", description: "Freelancers offering tutoring, design, dev, printing, delivery or coaching" },
  { value: "sole_proprietor", label: "Sole Proprietor", description: "Registered Nigerian business enterprise", cacRecommended: true },
  { value: "registered_business", label: "Registered Business / Merchant", description: "Established retail or wholesale vendor", cacRecommended: true },
  { value: "company", label: "Limited Liability Company", description: "Incorporated entity with CAC registration", cacRecommended: true },
  { value: "institution", label: "Institution / Organization", description: "Departments, societies, bookshops or academic bodies", cacRecommended: true },
];

export const PRODUCT_TYPE_OPTIONS: { value: ProductType; label: string; desc: string; isDeliveryDefault: boolean }[] = [
  { value: "physical", label: "Physical Product", desc: "Food, snacks, cosmetics, fashion, electronics, lab supplies, etc.", isDeliveryDefault: true },
  { value: "book", label: "Book / Textbook", desc: "Digital e-book or physical printed copy", isDeliveryDefault: false },
  { value: "digital", label: "Digital Download", desc: "Study notes, PDFs, templates, software, past questions", isDeliveryDefault: false },
  { value: "video", label: "Video Course / Lecture", desc: "Recorded video training, tutorials or webinars", isDeliveryDefault: false },
  { value: "audio", label: "Audio / Audiobook", desc: "Audiobooks, lectures, revision audio or educational podcasts", isDeliveryDefault: false },
  { value: "course", label: "Structured Learning Package", desc: "Multi-module course or exam bundle", isDeliveryDefault: false },
  { value: "service", label: "Service Listing", desc: "Design, coding, tutoring, printing, editing, coaching, delivery", isDeliveryDefault: false },
  { value: "appointment", label: "Appointment Service", desc: "Scheduled consultation or session booking", isDeliveryDefault: false },
  { value: "bundle", label: "Product Bundle", desc: "Grouped physical or digital items offered together", isDeliveryDefault: false },
];

export const NIGERIAN_STATES = [
  "Abia","Adamawa","Akwa Ibom","Anambra","Bauchi","Bayelsa","Benue","Borno","Cross River",
  "Delta","Ebonyi","Edo","Ekiti","Enugu","FCT Abuja","Gombe","Imo","Jigawa","Kaduna","Kano",
  "Katsina","Kebbi","Kogi","Kwara","Lagos","Nasarawa","Niger","Ogun","Ondo","Osun","Oyo",
  "Plateau","Rivers","Sokoto","Taraba","Yobe","Zamfara",
];

export const NIGERIAN_BANKS: { name: string; code: string }[] = [
  { name: "Access Bank", code: "044" },
  { name: "First Bank of Nigeria", code: "011" },
  { name: "Guaranty Trust Bank (GTBank)", code: "058" },
  { name: "United Bank for Africa (UBA)", code: "033" },
  { name: "Zenith Bank", code: "057" },
  { name: "Kuda Microfinance Bank", code: "50211" },
  { name: "Moniepoint Microfinance Bank", code: "50515" },
  { name: "OPay Digital Services", code: "999992" },
  { name: "PalmPay", code: "999991" },
  { name: "Fidelity Bank", code: "070" },
  { name: "First City Monument Bank (FCMB)", code: "214" },
  { name: "Stanbic IBTC Bank", code: "221" },
  { name: "Sterling Bank", code: "232" },
  { name: "Union Bank", code: "032" },
  { name: "Wema Bank", code: "035" },
  { name: "Polaris Bank", code: "076" },
  { name: "Keystone Bank", code: "082" },
  { name: "Unity Bank", code: "215" },
  { name: "Providus Bank", code: "101" },
  { name: "Ecobank Nigeria", code: "050" },
];

export const APPLICATION_STATUS_META: Record<SellerApplicationStatus, { label: string; tone: string }> = {
  draft: { label: "Draft", tone: "bg-secondary text-muted-foreground" },
  submitted: { label: "Submitted", tone: "bg-blue-500/15 text-blue-500" },
  under_review: { label: "Under Review", tone: "bg-indigo-500/15 text-indigo-500" },
  identity_verification_pending: { label: "Identity Verification Pending", tone: "bg-amber-500/15 text-amber-500" },
  business_verification_pending: { label: "Business Verification Pending", tone: "bg-amber-500/15 text-amber-500" },
  action_required: { label: "Action Required", tone: "bg-orange-500/15 text-orange-500" },
  approved: { label: "Approved", tone: "bg-emerald-500/15 text-emerald-500" },
  rejected: { label: "Rejected", tone: "bg-destructive/15 text-destructive" },
  suspended: { label: "Suspended", tone: "bg-destructive/15 text-destructive" },
  deactivated: { label: "Deactivated", tone: "bg-muted text-muted-foreground" },
};

export function slugifyStoreName(input: string): string {
  return input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
}

// ============================================================================
// REAL CART STORAGE (NO MOCK ITEMS)
// ============================================================================
const CART_STORAGE_KEY = "stemgenius_marketplace_cart_v2";
const CART_EVENT = "sg-cart-updated";

export function getCartItems(): CartItem[] {
  try {
    const raw = localStorage.getItem(CART_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((i) => i && i.bookId && i.title) : [];
  } catch {
    return [];
  }
}

function saveCartItems(items: CartItem[]) {
  localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(items));
  window.dispatchEvent(new CustomEvent(CART_EVENT, { detail: items }));
}

export function addToCart(item: CartItem) {
  const items = getCartItems();
  const idx = items.findIndex(
    (x) => x.bookId === item.bookId && (x.variantId || null) === (item.variantId || null)
  );
  if (idx >= 0) {
    items[idx] = { ...items[idx], quantity: items[idx].quantity + Math.max(1, item.quantity || 1) };
  } else {
    items.push({ ...item, quantity: Math.max(1, item.quantity || 1) });
  }
  saveCartItems(items);
  return items;
}

export function updateCartItemQty(bookId: string, variantId: string | null | undefined, delta: number) {
  const items = getCartItems().map((x) => {
    if (x.bookId === bookId && (x.variantId || null) === (variantId || null)) {
      return { ...x, quantity: Math.max(1, x.quantity + delta) };
    }
    return x;
  });
  saveCartItems(items);
  return items;
}

export function removeFromCart(bookId: string, variantId?: string | null) {
  const items = getCartItems().filter(
    (x) => !(x.bookId === bookId && (x.variantId || null) === (variantId || null))
  );
  saveCartItems(items);
  return items;
}

export function clearCartItems() {
  saveCartItems([]);
}

export function subscribeCart(listener: (items: CartItem[]) => void) {
  const handler = () => listener(getCartItems());
  window.addEventListener(CART_EVENT, handler);
  window.addEventListener("storage", handler);
  return () => {
    window.removeEventListener(CART_EVENT, handler);
    window.removeEventListener("storage", handler);
  };
}

// ============================================================================
// DATABASE & EDGE FUNCTION OPERATIONS
// ============================================================================
export async function fetchMarketplaceCategories(includeInactive = false): Promise<{
  categories: ProductCategory[];
  subcategories: ProductSubcategory[];
}> {
  let catQ = db.from("product_categories").select("*").order("display_order", { ascending: true });
  let subQ = db.from("product_subcategories").select("*").order("display_order", { ascending: true });
  if (!includeInactive) {
    catQ = catQ.eq("is_active", true);
    subQ = subQ.eq("is_active", true);
  }
  const [cRes, sRes] = await Promise.all([catQ, subQ]);
  if (cRes.error) throw cRes.error;
  if (sRes.error) throw sRes.error;
  return { categories: cRes.data || [], subcategories: sRes.data || [] };
}

export async function fetchMySellerWorkspace(): Promise<{
  sellerProfile: SellerProfile | null;
  store: SellerStore | null;
  kycRecord: SellerKycRecord | null;
  documents: SellerDocument[];
  wallet: SellerWallet | null;
}> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error("Not authenticated");

  const [spRes, stRes, kycRes, docRes, walRes] = await Promise.all([
    db.from("seller_profiles").select("*").eq("user_id", user.id).maybeSingle(),
    db.from("seller_stores").select("*").eq("user_id", user.id).maybeSingle(),
    db.from("seller_kyc_records").select("*").eq("user_id", user.id).maybeSingle(),
    db.from("seller_documents").select("*").eq("user_id", user.id).order("created_at", { ascending: false }),
    db.from("seller_wallets").select("*").eq("user_id", user.id).maybeSingle(),
  ]);

  return {
    sellerProfile: spRes.data || null,
    store: stRes.data || null,
    kycRecord: kycRes.data || null,
    documents: docRes.data || [],
    wallet: walRes.data || null,
  };
}

export async function upsertSellerProfileDraft(payload: Partial<SellerProfile>): Promise<SellerProfile> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error("Authentication required");

  const { data: existing } = await db
    .from("seller_profiles")
    .select("*")
    .eq("user_id", user.id)
    .maybeSingle();

  if (existing) {
    const safeUpdate = { ...payload };
    delete (safeUpdate as any).id;
    delete (safeUpdate as any).user_id;
    // Do not allow self-promoting to approved or clearing suspended status
    if (["approved", "suspended", "deactivated"].includes(existing.application_status)) {
      delete (safeUpdate as any).application_status;
    }
    const { data, error } = await db
      .from("seller_profiles")
      .update({ ...safeUpdate, updated_at: new Date().toISOString() })
      .eq("id", existing.id)
      .select("*")
      .single();
    if (error) throw error;
    return data;
  }

  const { data, error } = await db
    .from("seller_profiles")
    .insert({
      user_id: user.id,
      email: payload.email || user.email || null,
      email_verified: Boolean(user.email_confirmed_at),
      ...payload,
      application_status: payload.application_status === "submitted" ? "submitted" : "draft",
    })
    .select("*")
    .single();
  if (error) throw error;
  return data;
}

export async function upsertSellerStore(sellerId: string, payload: Partial<SellerStore>): Promise<SellerStore> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error("Authentication required");

  const { data: existing } = await db
    .from("seller_stores")
    .select("*")
    .eq("user_id", user.id)
    .maybeSingle();

  const desiredSlug = slugifyStoreName(payload.store_slug || payload.store_name || `store-${user.id.slice(0, 6)}`);

  if (existing) {
    const { data, error } = await db
      .from("seller_stores")
      .update({ ...payload, store_slug: desiredSlug || existing.store_slug, updated_at: new Date().toISOString() })
      .eq("id", existing.id)
      .select("*")
      .single();
    if (error) throw error;
    return data;
  }

  const { data, error } = await db
    .from("seller_stores")
    .insert({
      seller_id: sellerId,
      user_id: user.id,
      store_name: payload.store_name || "My STEM Store",
      store_slug: desiredSlug || `store-${Date.now()}`,
      description: payload.description || null,
      tagline: payload.tagline || null,
      logo_url: payload.logo_url || null,
      banner_url: payload.banner_url || null,
      primary_category_id: payload.primary_category_id || null,
      product_categories: payload.product_categories || [],
      support_email: payload.support_email || null,
      support_phone: payload.support_phone || null,
      location_state: payload.location_state || null,
      location_city: payload.location_city || null,
      policies: payload.policies || { shipping: "", returns: "", support_hours: "" },
    })
    .select("*")
    .single();
  if (error) throw error;
  return data;
}

export async function uploadMarketplaceMedia(file: File, folder = "general"): Promise<string> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error("Authentication required");
  const cleanName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
  const path = `${user.id}/${folder}/${Date.now()}_${cleanName}`;
  const { error } = await supabase.storage.from("marketplace-media").upload(path, file, { upsert: false });
  if (error) throw error;
  const { data: { publicUrl } } = supabase.storage.from("marketplace-media").getPublicUrl(path);
  return publicUrl;
}

export async function uploadPrivateKycDocument(
  sellerId: string,
  documentType: SellerDocument["document_type"],
  file: File
): Promise<SellerDocument> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error("Authentication required");
  const cleanName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
  const storagePath = `${user.id}/${documentType}/${Date.now()}_${cleanName}`;
  const { error: uploadErr } = await supabase.storage
    .from("seller-kyc-documents")
    .upload(storagePath, file, { upsert: false });
  if (uploadErr) throw uploadErr;

  const { data, error } = await db
    .from("seller_documents")
    .insert({
      seller_id: sellerId,
      user_id: user.id,
      document_type: documentType,
      file_name: file.name,
      storage_path: storagePath,
      mime_type: file.type || null,
      file_size_bytes: file.size || null,
      review_status: "pending",
    })
    .select("*")
    .single();
  if (error) throw error;
  return data;
}

export async function invokeKycVerify(body: Record<string, any>) {
  const { data, error } = await supabase.functions.invoke("seller-kyc-verify", { body });
  if (error) throw error;
  return data;
}

export async function sendMarketplaceNotification(params: {
  userId: string;
  toEmail?: string;
  title: string;
  message: string;
  type?: string;
  actionUrl?: string;
  data?: Record<string, any>;
}) {
  try {
    const { data, error } = await supabase.functions.invoke("send-marketplace-notification", { body: params });
    if (error) throw error;
    return data;
  } catch {
    // Fallback to direct RPC so in-app notification still succeeds even if edge function isn't deployed
    await db.from("notifications").insert({
      user_id: params.userId,
      type: params.type || "system",
      title: params.title,
      message: params.message,
      action_url: params.actionUrl || "/seller/dashboard",
      data: params.data || {},
    });
    return { in_app_sent: true, email_sent: false, email_provider_active: false };
  }
}

export async function adminDecisionOnSeller(params: {
  seller: SellerProfile;
  decision: SellerApplicationStatus;
  reason?: string;
  internalNotes?: string;
  kycStatus?: string;
}) {
  const { data: { user: admin } } = await supabase.auth.getUser();
  if (!admin) throw new Error("Admin session required");

  const nextHistory = [
    ...(Array.isArray(params.seller.status_history) ? params.seller.status_history : []),
    { status: params.decision, note: params.reason || undefined, at: new Date().toISOString(), by: admin.id },
  ];

  const updatePayload: Record<string, any> = {
    application_status: params.decision,
    reviewed_at: new Date().toISOString(),
    reviewed_by: admin.id,
    status_history: nextHistory,
    updated_at: new Date().toISOString(),
  };
  if (params.internalNotes !== undefined) updatePayload.admin_internal_notes = params.internalNotes;
  if (params.decision === "approved") {
    updatePayload.approved_at = new Date().toISOString();
    updatePayload.rejection_reason = null;
    updatePayload.action_required_notes = null;
  } else if (params.decision === "rejected") {
    updatePayload.rejection_reason = params.reason || "Application did not meet marketplace verification requirements.";
  } else if (params.decision === "action_required") {
    updatePayload.action_required_notes = params.reason || "Additional verification details requested.";
  } else if (params.decision === "suspended") {
    updatePayload.rejection_reason = params.reason || "Account suspended for policy review.";
  }

  const { error: spErr } = await db.from("seller_profiles").update(updatePayload).eq("id", params.seller.id);
  if (spErr) throw spErr;

  // Activate or deactivate public storefront automatically
  if (params.decision === "approved") {
    await db
      .from("seller_stores")
      .update({ is_active: true, is_verified: true, updated_at: new Date().toISOString() })
      .eq("seller_id", params.seller.id);
  } else if (["rejected", "suspended", "deactivated"].includes(params.decision)) {
    await db
      .from("seller_stores")
      .update({ is_active: false, updated_at: new Date().toISOString() })
      .eq("seller_id", params.seller.id);
  }

  if (params.kycStatus) {
    await db
      .from("seller_kyc_records")
      .update({
        verification_status: params.kycStatus,
        manual_reviewed_by: admin.id,
        manual_reviewed_at: new Date().toISOString(),
        manual_review_notes: params.reason || null,
        verified_at: params.kycStatus === "verified" ? new Date().toISOString() : null,
      })
      .eq("seller_id", params.seller.id);
  }

  await db.from("marketplace_audit_logs").insert({
    actor_id: admin.id,
    actor_role: "admin",
    action: `seller_${params.decision}`,
    entity_type: "seller_profile",
    entity_id: params.seller.id,
    details: { reason: params.reason, kycStatus: params.kycStatus },
  });

  await db.from("activity_logs").insert({
    admin_id: admin.id,
    action: `Seller ${params.decision}`,
    target_type: "seller_profile",
    target_id: params.seller.id,
    details: params.reason || `Updated seller application status to ${params.decision}`,
  });

  await sendMarketplaceNotification({
    userId: params.seller.user_id,
    toEmail: params.seller.email || undefined,
    title:
      params.decision === "approved"
        ? "Your STEM Genius Seller Store is Approved!"
        : `Seller Application Update: ${APPLICATION_STATUS_META[params.decision].label}`,
    message:
      params.decision === "approved"
        ? "Congratulations! Your store and seller verification have been approved. You can now manage your catalogue and receive orders."
        : params.reason || `Your seller status changed to ${APPLICATION_STATUS_META[params.decision].label}.`,
    actionUrl: params.decision === "approved" ? "/seller/dashboard" : "/seller/verification",
  });
}

export async function invokeEscrowOp(body: Record<string, any>) {
  const { data, error } = await supabase.functions.invoke("marketplace-escrow-ops", { body });
  if (error) throw error;
  return data;
}

export interface SellerOnboardingRequirements {
  collect_personal_info: boolean;
  require_date_of_birth: boolean;
  require_gender: boolean;
  require_residential_address: boolean;
  collect_kyc_nin: boolean;
  require_nin: boolean;
  collect_business_info: boolean;
  require_cac_for_business: boolean;
  require_cac_for_individual: boolean;
  collect_storefront_info: boolean;
  collect_banking_payout: boolean;
  require_banking_details: boolean;
  require_id_card_doc: boolean;
  require_address_proof_doc: boolean;
  require_cac_doc_for_business: boolean;
  require_agreements: boolean;
  send_whatsapp_order_alerts: boolean;
}

export const DEFAULT_SELLER_ONBOARDING_REQUIREMENTS: SellerOnboardingRequirements = {
  collect_personal_info: true,
  require_date_of_birth: true,
  require_gender: false,
  require_residential_address: true,
  collect_kyc_nin: true,
  require_nin: true,
  collect_business_info: true,
  require_cac_for_business: true,
  require_cac_for_individual: false,
  collect_storefront_info: true,
  collect_banking_payout: true,
  require_banking_details: true,
  require_id_card_doc: true,
  require_address_proof_doc: false,
  require_cac_doc_for_business: true,
  require_agreements: true,
  send_whatsapp_order_alerts: true,
};

export async function fetchSellerOnboardingRequirements(): Promise<SellerOnboardingRequirements> {
  const { data } = await db
    .from("marketplace_settings")
    .select("value")
    .eq("key", "seller_onboarding_requirements")
    .maybeSingle();
  return {
    ...DEFAULT_SELLER_ONBOARDING_REQUIREMENTS,
    ...(data?.value || {}),
  };
}

export async function saveSellerOnboardingRequirements(reqs: SellerOnboardingRequirements) {
  const { error } = await db
    .from("marketplace_settings")
    .upsert({
      key: "seller_onboarding_requirements",
      value: reqs,
      updated_at: new Date().toISOString(),
    });
  if (error) throw error;
}

export async function getMarketplaceEmailStatus() {
  const { data, error } = await supabase.functions.invoke("send-marketplace-notification", {
    body: { action: "status" },
  });
  if (error) {
    return {
      email_provider_active: false,
      provider: "none",
      whatsapp_provider_active: false,
      whatsapp_provider: "none",
    };
  }
  return data;
}

export async function updateOrderItemFulfilment(params: {
  orderItemId: string;
  fulfilmentStatus: string;
  trackingNumber?: string;
  trackingCarrier?: string;
  trackingNotes?: string;
  legacyPurchaseId?: string | null;
}) {
  return invokeEscrowOp({
    action: "seller_update_fulfilment",
    orderItemId: params.orderItemId,
    fulfilmentStatus: params.fulfilmentStatus,
    trackingNumber: params.trackingNumber,
    trackingCarrier: params.trackingCarrier,
  });
}

export async function buyerConfirmOrderReceipt(orderItemId: string) {
  return invokeEscrowOp({
    action: "buyer_confirm_release",
    orderItemId,
  });
}

// ============================================================================
// DELIVERY, FULFILMENT, RETURNS & MASKED ORDER CALLING HELPERS
// ============================================================================

export interface DeliveryAddress {
  id: string;
  user_id: string;
  label: string;
  recipient_name: string;
  phone: string;
  state: string;
  lga: string | null;
  city: string;
  street_address: string;
  estate: string | null;
  landmark: string | null;
  instructions: string | null;
  is_default: boolean;
}

export interface SellerDeliverySettings {
  id?: string;
  seller_id?: string;
  user_id?: string;
  seller_arranged_enabled: boolean;
  platform_logistics_enabled: boolean;
  self_pickup_enabled: boolean;
  express_enabled: boolean;
  scheduled_enabled: boolean;
  base_delivery_fee: number;
  express_surcharge: number;
  free_delivery_threshold: number | null;
  preparation_hours: number;
  standard_eta_days: string;
  express_eta_days: string;
  pickup_location: string | null;
  pickup_instructions: string | null;
  pickup_hours: string | null;
  operating_days: string[];
  food_cutoff_hour: number | null;
}

export interface DeliveryZone {
  id: string;
  zone_name: string;
  state: string;
  lga_or_city: string | null;
  base_fee: number;
  per_kg_fee: number;
  express_fee: number | null;
  min_days: number;
  max_days: number;
  is_active: boolean;
}

export async function invokeDeliveryOp(body: Record<string, any>) {
  const { data, error } = await supabase.functions.invoke("marketplace-delivery-ops", { body });
  if (error) throw error;
  if (data?.error) throw new Error(data.error);
  return data;
}

export async function quoteCheckoutDelivery(params: {
  state: string;
  sellerGroups: Array<{
    sellerUserId: string;
    method?: string;
    speed?: string;
    items: { price: number; quantity: number; deliveryFee: number; weightKg?: number }[];
  }>;
}) {
  return invokeDeliveryOp({ action: "quote_checkout_delivery", ...params });
}

export async function fetchDeliveryAddresses(): Promise<DeliveryAddress[]> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return [];
  const { data } = await db
    .from("delivery_addresses")
    .select("*")
    .eq("user_id", user.id)
    .order("is_default", { ascending: false })
    .order("created_at", { ascending: false });
  return (data || []) as DeliveryAddress[];
}

export async function saveDeliveryAddress(addr: Omit<DeliveryAddress, "id" | "user_id"> & { id?: string }) {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error("Not authenticated");
  if (addr.is_default) {
    await db.from("delivery_addresses").update({ is_default: false }).eq("user_id", user.id);
  }
  const payload = {
    user_id: user.id,
    label: addr.label || "Home",
    recipient_name: addr.recipient_name,
    phone: addr.phone,
    state: addr.state,
    lga: addr.lga || null,
    city: addr.city,
    street_address: addr.street_address,
    estate: addr.estate || null,
    landmark: addr.landmark || null,
    instructions: addr.instructions || null,
    is_default: Boolean(addr.is_default),
    updated_at: new Date().toISOString(),
  };
  if (addr.id) {
    const { data, error } = await db.from("delivery_addresses").update(payload).eq("id", addr.id).eq("user_id", user.id).select("*").single();
    if (error) throw error;
    return data as DeliveryAddress;
  }
  const { data, error } = await db.from("delivery_addresses").insert(payload).select("*").single();
  if (error) throw error;
  return data as DeliveryAddress;
}

export async function deleteDeliveryAddress(addressId: string) {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return;
  await db.from("delivery_addresses").delete().eq("id", addressId).eq("user_id", user.id);
}

export async function fetchSellerDeliveryConfig(userId: string) {
  const [{ data: settings }, { data: zones }] = await Promise.all([
    db.from("seller_delivery_settings").select("*").eq("user_id", userId).maybeSingle(),
    db.from("delivery_zones").select("*").eq("user_id", userId).order("created_at", { ascending: false }),
  ]);
  return {
    settings: settings as SellerDeliverySettings | null,
    zones: (zones || []) as DeliveryZone[],
  };
}

export async function saveSellerDeliveryConfig(sellerId: string, userId: string, settings: SellerDeliverySettings) {
  const payload = { ...settings, seller_id: sellerId, user_id: userId, updated_at: new Date().toISOString() };
  delete (payload as any).id;
  const { data, error } = await db
    .from("seller_delivery_settings")
    .upsert(payload, { onConflict: "user_id" })
    .select("*")
    .single();
  if (error) throw error;
  return data as SellerDeliverySettings;
}

export async function issueDeliveryCode(orderItemId: string): Promise<{ code: string; tokenType: string; expiresAt: string }> {
  return invokeDeliveryOp({ action: "issue_delivery_code", orderItemId });
}

export async function verifyDeliveryCode(orderItemId: string, code: string, proofUrl?: string) {
  return invokeDeliveryOp({ action: "verify_delivery_code", orderItemId, code, proofUrl });
}

export async function updateDeliveryFulfilmentStage(params: {
  orderItemId: string;
  fulfilmentStatus: string;
  notes?: string;
  trackingNumber?: string;
  trackingCarrier?: string;
  trackingUrl?: string;
  riderName?: string;
  riderPhone?: string;
  dispatchEvidenceUrl?: string;
  failureReason?: string;
  location?: string;
  rejectionReason?: string;
}) {
  return invokeDeliveryOp({ action: "update_fulfilment_stage", ...params });
}

export async function submitReturnRequest(params: {
  orderItemId: string;
  reason: string;
  description: string;
  requestedResolution: "refund" | "replacement" | "redelivery";
  evidenceUrls?: string[];
}) {
  return invokeDeliveryOp({ action: "submit_return_request", ...params });
}
