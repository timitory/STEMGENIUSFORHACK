-- ============================================================================
-- STEM GENIUS MARKETPLACE & SELLER ECOSYSTEM UPGRADE MIGRATION
-- Preserves all existing tables (books, book_purchases, product_images,
-- marketplace_settings, seller_notifications, order_messages) while building
-- multi-vendor seller onboarding, KYC, stores, collections, variants,
-- multi-item orders, wallets, ledgers, payouts, reviews, disputes, & audit logs.
-- ============================================================================

-- 1. DYNAMIC PRODUCT CATEGORIES & SUBCATEGORIES
CREATE TABLE IF NOT EXISTS public.product_categories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  description TEXT,
  icon_name TEXT DEFAULT 'Package',
  image_url TEXT,
  allowed_product_types TEXT[] NOT NULL DEFAULT ARRAY['physical','digital','book','video','audio','service','course','bundle'],
  attributes_schema JSONB NOT NULL DEFAULT '[]'::jsonb,
  display_order INTEGER NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT true,
  is_restricted BOOLEAN NOT NULL DEFAULT false,
  restriction_note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.product_subcategories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  category_id UUID NOT NULL REFERENCES public.product_categories(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  slug TEXT NOT NULL,
  description TEXT,
  display_order INTEGER NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(category_id, slug)
);

-- Seed core marketplace categories dynamically (admins can add/edit/deactivate freely)
INSERT INTO public.product_categories (name, slug, description, icon_name, allowed_product_types, display_order) VALUES
  ('Education & Learning', 'education-learning', 'Lecture notes, study guides, past questions, exam prep & research materials', 'GraduationCap', ARRAY['book','digital','academic_material','video','audio','course','bundle'], 1),
  ('Books & Publications', 'books-publications', 'Textbooks, e-books, academic journals and printed publications', 'BookOpen', ARRAY['book','digital','physical','bundle'], 2),
  ('Digital Products', 'digital-products', 'Downloadable templates, software tools, worksheets and study kits', 'FileText', ARRAY['digital','bundle'], 3),
  ('Video & Audio', 'video-audio', 'Recorded lectures, video tutorials, courses, audiobooks and educational podcasts', 'Video', ARRAY['video','audio','course','bundle'], 4),
  ('Food & Snacks', 'food-snacks', 'Fresh snacks, pastries, cakes, packaged foods and beverages', 'UtensilsCrossed', ARRAY['physical','bundle'], 5),
  ('Beauty & Cosmetics', 'beauty-cosmetics', 'Skincare, haircare, makeup and personal grooming essentials', 'Sparkles', ARRAY['physical','bundle'], 6),
  ('Fashion & Accessories', 'fashion-accessories', 'Clothing, shoes, bags, watches and campus style essentials', 'Shirt', ARRAY['physical','bundle'], 7),
  ('Jewelry', 'jewelry', 'Fine jewelry, bracelets, necklaces, rings and handcrafted accessories', 'Gem', ARRAY['physical','bundle'], 8),
  ('Electronics & Gadgets', 'electronics-gadgets', 'Laptops, accessories, calculators, chargers, lab electronics and gadgets', 'Laptop', ARRAY['physical','bundle'], 9),
  ('Stationery & Lab Supplies', 'stationery-lab-supplies', 'Notebooks, art materials, lab coats, dissection kits and medical instruments', 'PenTool', ARRAY['physical','bundle'], 10),
  ('Professional Services', 'professional-services', 'Tutoring, design, web/software dev, editing, coaching, printing & delivery', 'Briefcase', ARRAY['service','appointment','subscription'], 11),
  ('Health & Lifestyle', 'health-lifestyle', 'Wellness essentials, fitness gear and healthy lifestyle products', 'Heart', ARRAY['physical','service'], 12),
  ('Home & Living', 'home-living', 'Dorm essentials, room organization, decor and household products', 'Home', ARRAY['physical','bundle'], 13)
ON CONFLICT (slug) DO NOTHING;

-- Seed initial subcategories cleanly
DO $$
DECLARE
  v_edu UUID; v_books UUID; v_video UUID; v_food UUID; v_beauty UUID; v_fashion UUID; v_services UUID; v_stationery UUID;
BEGIN
  SELECT id INTO v_edu FROM public.product_categories WHERE slug = 'education-learning';
  SELECT id INTO v_books FROM public.product_categories WHERE slug = 'books-publications';
  SELECT id INTO v_video FROM public.product_categories WHERE slug = 'video-audio';
  SELECT id INTO v_food FROM public.product_categories WHERE slug = 'food-snacks';
  SELECT id INTO v_beauty FROM public.product_categories WHERE slug = 'beauty-cosmetics';
  SELECT id INTO v_fashion FROM public.product_categories WHERE slug = 'fashion-accessories';
  SELECT id INTO v_services FROM public.product_categories WHERE slug = 'professional-services';
  SELECT id INTO v_stationery FROM public.product_categories WHERE slug = 'stationery-lab-supplies';

  IF v_edu IS NOT NULL THEN
    INSERT INTO public.product_subcategories (category_id, name, slug, display_order) VALUES
      (v_edu, 'Medical & Clinical Notes', 'medical-clinical-notes', 1),
      (v_edu, 'Past Questions & Solutions', 'past-questions-solutions', 2),
      (v_edu, 'Exam Prep Bundles', 'exam-prep-bundles', 3),
      (v_edu, 'Research & Academic Templates', 'research-templates', 4)
    ON CONFLICT DO NOTHING;
  END IF;
  IF v_books IS NOT NULL THEN
    INSERT INTO public.product_subcategories (category_id, name, slug, display_order) VALUES
      (v_books, 'Medical Textbooks', 'medical-textbooks', 1),
      (v_books, 'STEM Textbooks', 'stem-textbooks', 2),
      (v_books, 'E-Books & Printables', 'ebooks-printables', 3)
    ON CONFLICT DO NOTHING;
  END IF;
  IF v_video IS NOT NULL THEN
    INSERT INTO public.product_subcategories (category_id, name, slug, display_order) VALUES
      (v_video, 'Recorded Lectures & Courses', 'recorded-lectures', 1),
      (v_video, 'Audiobooks & Podcasts', 'audiobooks-podcasts', 2),
      (v_video, 'Skill Tutorials', 'skill-tutorials', 3)
    ON CONFLICT DO NOTHING;
  END IF;
  IF v_food IS NOT NULL THEN
    INSERT INTO public.product_subcategories (category_id, name, slug, display_order) VALUES
      (v_food, 'Snacks & Pastries', 'snacks-pastries', 1),
      (v_food, 'Cakes & Celebration Treats', 'cakes-treats', 2),
      (v_food, 'Drinks & Meal Packs', 'drinks-meal-packs', 3)
    ON CONFLICT DO NOTHING;
  END IF;
  IF v_beauty IS NOT NULL THEN
    INSERT INTO public.product_subcategories (category_id, name, slug, display_order) VALUES
      (v_beauty, 'Skincare', 'skincare', 1),
      (v_beauty, 'Haircare & Styling', 'haircare', 2),
      (v_beauty, 'Cosmetics & Fragrances', 'cosmetics-fragrances', 3)
    ON CONFLICT DO NOTHING;
  END IF;
  IF v_fashion IS NOT NULL THEN
    INSERT INTO public.product_subcategories (category_id, name, slug, display_order) VALUES
      (v_fashion, 'Clothing', 'clothing', 1),
      (v_fashion, 'Shoes & Bags', 'shoes-bags', 2),
      (v_fashion, 'Watches & Campus Wear', 'watches-wear', 3)
    ON CONFLICT DO NOTHING;
  END IF;
  IF v_stationery IS NOT NULL THEN
    INSERT INTO public.product_subcategories (category_id, name, slug, display_order) VALUES
      (v_stationery, 'Laboratory & Medical Kits', 'lab-medical-kits', 1),
      (v_stationery, 'Notebooks & Art Supplies', 'notebooks-art', 2)
    ON CONFLICT DO NOTHING;
  END IF;
  IF v_services IS NOT NULL THEN
    INSERT INTO public.product_subcategories (category_id, name, slug, display_order) VALUES
      (v_services, 'Tutoring & Coaching', 'tutoring-coaching', 1),
      (v_services, 'Design, Video & Tech', 'design-video-tech', 2),
      (v_services, 'Printing & Delivery', 'printing-delivery', 3)
    ON CONFLICT DO NOTHING;
  END IF;
END $$;

-- 2. SELLER PROFILES & MULTI-STAGE ONBOARDING
CREATE TABLE IF NOT EXISTS public.seller_profiles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL UNIQUE REFERENCES auth.users(id) ON DELETE CASCADE,
  application_status TEXT NOT NULL DEFAULT 'draft' CHECK (
    application_status IN (
      'draft',
      'submitted',
      'under_review',
      'identity_verification_pending',
      'business_verification_pending',
      'action_required',
      'approved',
      'rejected',
      'suspended',
      'deactivated'
    )
  ),
  onboarding_step INTEGER NOT NULL DEFAULT 1,
  seller_type TEXT NOT NULL DEFAULT 'individual' CHECK (
    seller_type IN (
      'individual',
      'registered_business',
      'sole_proprietor',
      'company',
      'educational_creator',
      'service_provider',
      'institution'
    )
  ),
  -- Stage 1 & 2: Personal Information
  first_name TEXT,
  middle_name TEXT,
  last_name TEXT,
  email TEXT,
  phone TEXT,
  email_verified BOOLEAN NOT NULL DEFAULT false,
  phone_verified BOOLEAN NOT NULL DEFAULT false,
  date_of_birth DATE,
  gender TEXT,
  nationality TEXT DEFAULT 'Nigerian',
  residential_address TEXT,
  state TEXT,
  lga TEXT,
  city TEXT,
  postal_code TEXT,
  -- Stage 4: Business Information
  business_name TEXT,
  business_description TEXT,
  business_address TEXT,
  business_state TEXT,
  business_email TEXT,
  business_phone TEXT,
  cac_number TEXT,
  social_links JSONB NOT NULL DEFAULT '{}'::jsonb,
  -- Stage 6: Payout Banking (masked account metadata; no PINs/passwords)
  bank_name TEXT,
  bank_code TEXT,
  account_number TEXT,
  account_holder_name TEXT,
  bank_verified BOOLEAN NOT NULL DEFAULT false,
  bank_verification_reference TEXT,
  -- Stage 7: Agreements & Compliance
  agreements_accepted BOOLEAN NOT NULL DEFAULT false,
  agreements_accepted_at TIMESTAMPTZ,
  agreements_version TEXT DEFAULT '2026.1',
  accepted_policies JSONB NOT NULL DEFAULT '{}'::jsonb,
  ndpa_consent_accepted BOOLEAN NOT NULL DEFAULT false,
  ndpa_consent_at TIMESTAMPTZ,
  -- Stage 8 & Admin Review
  submitted_at TIMESTAMPTZ,
  reviewed_at TIMESTAMPTZ,
  reviewed_by UUID,
  approved_at TIMESTAMPTZ,
  rejection_reason TEXT,
  action_required_notes TEXT,
  admin_internal_notes TEXT,
  status_history JSONB NOT NULL DEFAULT '[]'::jsonb,
  commission_rate_override NUMERIC(5,4),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_seller_profiles_status ON public.seller_profiles(application_status);
CREATE INDEX IF NOT EXISTS idx_seller_profiles_user ON public.seller_profiles(user_id);

-- 3. PUBLIC SELLER STORES
CREATE TABLE IF NOT EXISTS public.seller_stores (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  seller_id UUID NOT NULL UNIQUE REFERENCES public.seller_profiles(id) ON DELETE CASCADE,
  user_id UUID NOT NULL UNIQUE REFERENCES auth.users(id) ON DELETE CASCADE,
  store_name TEXT NOT NULL,
  store_slug TEXT NOT NULL UNIQUE,
  tagline TEXT,
  description TEXT,
  logo_url TEXT,
  banner_url TEXT,
  primary_category_id UUID REFERENCES public.product_categories(id) ON DELETE SET NULL,
  product_categories TEXT[] NOT NULL DEFAULT '{}'::text[],
  support_email TEXT,
  support_phone TEXT,
  location_state TEXT,
  location_city TEXT,
  policies JSONB NOT NULL DEFAULT '{"shipping":"","returns":"","support_hours":""}'::jsonb,
  announcement TEXT,
  is_verified BOOLEAN NOT NULL DEFAULT false,
  is_active BOOLEAN NOT NULL DEFAULT false,
  views_count INTEGER NOT NULL DEFAULT 0,
  rating_average NUMERIC(3,2) NOT NULL DEFAULT 0,
  reviews_count INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_seller_stores_slug ON public.seller_stores(store_slug);
CREATE INDEX IF NOT EXISTS idx_seller_stores_active ON public.seller_stores(is_active, is_verified);

-- 4. IDENTITY VERIFICATION (KYC) - PRIVACY-SAFE & MINIMIZED
-- Never stores raw NIN plaintext. Stores salted SHA-256 hash for duplicate check + last 4 digits.
CREATE TABLE IF NOT EXISTS public.seller_kyc_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  seller_id UUID NOT NULL UNIQUE REFERENCES public.seller_profiles(id) ON DELETE CASCADE,
  user_id UUID NOT NULL UNIQUE REFERENCES auth.users(id) ON DELETE CASCADE,
  id_type TEXT NOT NULL DEFAULT 'NIN' CHECK (id_type IN ('NIN', 'BVN', 'PASSPORT', 'DRIVERS_LICENSE', 'VOTERS_CARD')),
  nin_hash TEXT,
  nin_masked TEXT,
  provider_name TEXT NOT NULL DEFAULT 'manual_review',
  provider_environment TEXT NOT NULL DEFAULT 'unconfigured' CHECK (provider_environment IN ('live', 'sandbox', 'unconfigured')),
  verification_status TEXT NOT NULL DEFAULT 'not_started' CHECK (
    verification_status IN (
      'not_started',
      'pending_provider',
      'pending_manual_review',
      'verified',
      'mismatch',
      'failed',
      'inconclusive',
      'requires_reverification'
    )
  ),
  verification_reference TEXT,
  name_match_score NUMERIC(5,2),
  dob_match BOOLEAN,
  submitted_full_name TEXT,
  submitted_dob DATE,
  ndpa_consent_given BOOLEAN NOT NULL DEFAULT false,
  ndpa_consent_at TIMESTAMPTZ,
  provider_summary JSONB NOT NULL DEFAULT '{}'::jsonb,
  failure_reason TEXT,
  manual_review_notes TEXT,
  manual_reviewed_by UUID,
  manual_reviewed_at TIMESTAMPTZ,
  verified_at TIMESTAMPTZ,
  attempts_count INTEGER NOT NULL DEFAULT 0,
  last_attempt_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_seller_kyc_unique_nin_hash
  ON public.seller_kyc_records(nin_hash) WHERE nin_hash IS NOT NULL AND verification_status = 'verified';

CREATE TABLE IF NOT EXISTS public.seller_kyc_attempts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  kyc_record_id UUID REFERENCES public.seller_kyc_records(id) ON DELETE CASCADE,
  seller_id UUID NOT NULL REFERENCES public.seller_profiles(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  provider_name TEXT NOT NULL,
  provider_environment TEXT NOT NULL,
  outcome_status TEXT NOT NULL,
  verification_reference TEXT,
  name_match_score NUMERIC(5,2),
  dob_match BOOLEAN,
  failure_reason TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.seller_documents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  seller_id UUID NOT NULL REFERENCES public.seller_profiles(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  document_type TEXT NOT NULL CHECK (
    document_type IN ('cac_certificate', 'id_card', 'proof_of_address', 'bank_statement', 'license_or_permit', 'other')
  ),
  file_name TEXT NOT NULL,
  storage_path TEXT NOT NULL,
  mime_type TEXT,
  file_size_bytes BIGINT,
  review_status TEXT NOT NULL DEFAULT 'pending' CHECK (review_status IN ('pending', 'approved', 'rejected')),
  review_notes TEXT,
  reviewed_by UUID,
  reviewed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 5. EXTEND EXISTING `books` TABLE INTO UNIVERSAL MULTI-TYPE PRODUCT CATALOGUE
ALTER TABLE public.books
  ADD COLUMN IF NOT EXISTS seller_id UUID REFERENCES public.seller_profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS store_id UUID REFERENCES public.seller_stores(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS category_id UUID REFERENCES public.product_categories(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS subcategory_id UUID REFERENCES public.product_subcategories(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS moderation_status TEXT NOT NULL DEFAULT 'pending',
  ADD COLUMN IF NOT EXISTS moderation_reason TEXT,
  ADD COLUMN IF NOT EXISTS sku TEXT,
  ADD COLUMN IF NOT EXISTS slug TEXT,
  ADD COLUMN IF NOT EXISTS compare_at_price NUMERIC(12,2),
  ADD COLUMN IF NOT EXISTS has_variants BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS low_stock_threshold INTEGER NOT NULL DEFAULT 5,
  ADD COLUMN IF NOT EXISTS weight_kg NUMERIC(8,2),
  ADD COLUMN IF NOT EXISTS dimensions JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS audio_url TEXT,
  ADD COLUMN IF NOT EXISTS preview_url TEXT,
  ADD COLUMN IF NOT EXISTS file_format TEXT,
  ADD COLUMN IF NOT EXISTS file_size_bytes BIGINT,
  ADD COLUMN IF NOT EXISTS duration_seconds INTEGER,
  ADD COLUMN IF NOT EXISTS delivery_method TEXT,
  ADD COLUMN IF NOT EXISTS turnaround_days INTEGER,
  ADD COLUMN IF NOT EXISTS return_policy TEXT,
  ADD COLUMN IF NOT EXISTS tags TEXT[] NOT NULL DEFAULT '{}'::text[],
  ADD COLUMN IF NOT EXISTS is_featured BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS is_archived BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS rating_average NUMERIC(3,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS reviews_count INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS metadata JSONB NOT NULL DEFAULT '{}'::jsonb;

-- Sync existing `books` moderation_status and category_id cleanly without touching existing approved items
UPDATE public.books
SET moderation_status = CASE WHEN is_approved THEN 'approved' ELSE COALESCE(NULLIF(moderation_status, ''), 'pending') END
WHERE moderation_status = 'pending' AND is_approved = true;

UPDATE public.books b
SET category_id = c.id
FROM public.product_categories c
WHERE b.category_id IS NULL
  AND (
    (lower(b.category) IN ('mathematics','physics','chemistry','biology','general') AND c.slug = 'education-learning')
    OR lower(b.category) = lower(c.name)
  );

-- 6. PRODUCT VARIANTS & SELLER COLLECTIONS
CREATE TABLE IF NOT EXISTS public.product_variants (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id UUID NOT NULL REFERENCES public.books(id) ON DELETE CASCADE,
  seller_user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  sku TEXT,
  attributes JSONB NOT NULL DEFAULT '{}'::jsonb,
  price NUMERIC(12,2) NOT NULL,
  compare_at_price NUMERIC(12,2),
  stock_quantity INTEGER NOT NULL DEFAULT 0,
  image_url TEXT,
  is_active BOOLEAN NOT NULL DEFAULT true,
  display_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.product_collections (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  seller_id UUID NOT NULL REFERENCES public.seller_profiles(id) ON DELETE CASCADE,
  store_id UUID NOT NULL REFERENCES public.seller_stores(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  slug TEXT NOT NULL,
  description TEXT,
  cover_image_url TEXT,
  is_featured BOOLEAN NOT NULL DEFAULT false,
  is_published BOOLEAN NOT NULL DEFAULT true,
  display_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(store_id, slug)
);

CREATE TABLE IF NOT EXISTS public.collection_products (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  collection_id UUID NOT NULL REFERENCES public.product_collections(id) ON DELETE CASCADE,
  product_id UUID NOT NULL REFERENCES public.books(id) ON DELETE CASCADE,
  display_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(collection_id, product_id)
);

-- 7. MULTI-SELLER ORDERS, ITEMS, PROMOTIONS, WALLETS, LEDGER & PAYOUTS
CREATE TABLE IF NOT EXISTS public.marketplace_promotions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  seller_id UUID REFERENCES public.seller_profiles(id) ON DELETE CASCADE,
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
  code TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT,
  discount_type TEXT NOT NULL DEFAULT 'percentage' CHECK (discount_type IN ('percentage', 'fixed')),
  discount_value NUMERIC(12,2) NOT NULL CHECK (discount_value > 0),
  min_order_amount NUMERIC(12,2) NOT NULL DEFAULT 0,
  max_uses INTEGER,
  used_count INTEGER NOT NULL DEFAULT 0,
  starts_at TIMESTAMPTZ,
  expires_at TIMESTAMPTZ,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(code)
);

CREATE TABLE IF NOT EXISTS public.marketplace_orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_number TEXT NOT NULL UNIQUE,
  buyer_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  subtotal NUMERIC(12,2) NOT NULL DEFAULT 0,
  delivery_total NUMERIC(12,2) NOT NULL DEFAULT 0,
  discount_total NUMERIC(12,2) NOT NULL DEFAULT 0,
  total_amount NUMERIC(12,2) NOT NULL DEFAULT 0,
  currency TEXT NOT NULL DEFAULT 'NGN',
  promo_code TEXT,
  payment_provider TEXT NOT NULL DEFAULT 'stripe',
  payment_status TEXT NOT NULL DEFAULT 'pending' CHECK (payment_status IN ('pending', 'paid', 'failed', 'refunded', 'partially_refunded')),
  payment_reference TEXT,
  stripe_session_id TEXT,
  delivery_address TEXT,
  delivery_city TEXT,
  delivery_state TEXT,
  delivery_phone TEXT,
  notes TEXT,
  paid_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_marketplace_orders_buyer ON public.marketplace_orders(buyer_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_marketplace_orders_stripe_session ON public.marketplace_orders(stripe_session_id);

CREATE TABLE IF NOT EXISTS public.marketplace_order_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL REFERENCES public.marketplace_orders(id) ON DELETE CASCADE,
  buyer_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  product_id UUID NOT NULL REFERENCES public.books(id) ON DELETE RESTRICT,
  variant_id UUID REFERENCES public.product_variants(id) ON DELETE SET NULL,
  seller_user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  seller_id UUID REFERENCES public.seller_profiles(id) ON DELETE SET NULL,
  store_id UUID REFERENCES public.seller_stores(id) ON DELETE SET NULL,
  legacy_purchase_id UUID REFERENCES public.book_purchases(id) ON DELETE SET NULL,
  title_snapshot TEXT NOT NULL,
  variant_name TEXT,
  product_type TEXT NOT NULL DEFAULT 'book',
  quantity INTEGER NOT NULL DEFAULT 1 CHECK (quantity > 0),
  unit_price NUMERIC(12,2) NOT NULL,
  delivery_fee NUMERIC(12,2) NOT NULL DEFAULT 0,
  line_total NUMERIC(12,2) NOT NULL,
  commission_rate NUMERIC(5,4) NOT NULL DEFAULT 0.15,
  commission_amount NUMERIC(12,2) NOT NULL DEFAULT 0,
  seller_net_amount NUMERIC(12,2) NOT NULL DEFAULT 0,
  fulfilment_type TEXT NOT NULL DEFAULT 'digital' CHECK (fulfilment_type IN ('physical', 'digital', 'service', 'appointment')),
  fulfilment_status TEXT NOT NULL DEFAULT 'pending' CHECK (
    fulfilment_status IN (
      'pending',
      'processing',
      'dispatched',
      'delivered',
      'access_granted',
      'accepted',
      'in_progress',
      'booking_requested',
      'confirmed',
      'completed',
      'cancelled',
      'refunded'
    )
  ),
  tracking_number TEXT,
  tracking_carrier TEXT,
  tracking_notes TEXT,
  dispatched_at TIMESTAMPTZ,
  delivered_at TIMESTAMPTZ,
  wallet_settled BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_order_items_seller ON public.marketplace_order_items(seller_user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_order_items_buyer ON public.marketplace_order_items(buyer_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.seller_wallets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  seller_id UUID NOT NULL UNIQUE REFERENCES public.seller_profiles(id) ON DELETE CASCADE,
  user_id UUID NOT NULL UNIQUE REFERENCES auth.users(id) ON DELETE CASCADE,
  available_balance NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (available_balance >= 0),
  pending_balance NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (pending_balance >= 0),
  total_gross_sales NUMERIC(12,2) NOT NULL DEFAULT 0,
  total_commission_paid NUMERIC(12,2) NOT NULL DEFAULT 0,
  total_net_earned NUMERIC(12,2) NOT NULL DEFAULT 0,
  total_withdrawn NUMERIC(12,2) NOT NULL DEFAULT 0,
  total_refunded NUMERIC(12,2) NOT NULL DEFAULT 0,
  currency TEXT NOT NULL DEFAULT 'NGN',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.seller_ledger_transactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  seller_id UUID NOT NULL REFERENCES public.seller_profiles(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  order_item_id UUID REFERENCES public.marketplace_order_items(id) ON DELETE SET NULL,
  payout_id UUID,
  transaction_type TEXT NOT NULL CHECK (
    transaction_type IN ('sale_credit', 'commission_fee', 'pending_release', 'payout_request', 'payout_completed', 'payout_reversed', 'refund_debit', 'adjustment')
  ),
  direction TEXT NOT NULL CHECK (direction IN ('credit', 'debit')),
  gross_amount NUMERIC(12,2) NOT NULL DEFAULT 0,
  fee_amount NUMERIC(12,2) NOT NULL DEFAULT 0,
  net_amount NUMERIC(12,2) NOT NULL DEFAULT 0,
  balance_after NUMERIC(12,2),
  reference TEXT NOT NULL UNIQUE,
  description TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.seller_payouts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  seller_id UUID NOT NULL REFERENCES public.seller_profiles(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  amount NUMERIC(12,2) NOT NULL CHECK (amount > 0),
  currency TEXT NOT NULL DEFAULT 'NGN',
  status TEXT NOT NULL DEFAULT 'requested' CHECK (status IN ('requested', 'approved', 'processing', 'paid', 'failed', 'rejected')),
  bank_name TEXT NOT NULL,
  account_number TEXT NOT NULL,
  account_holder_name TEXT NOT NULL,
  payout_reference TEXT NOT NULL UNIQUE,
  transfer_reference TEXT,
  admin_notes TEXT,
  failure_reason TEXT,
  processed_by UUID,
  processed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 8. REVIEWS, CUSTOMER ENQUIRIES, DISPUTES & AUDIT LOGS
CREATE TABLE IF NOT EXISTS public.product_reviews (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id UUID NOT NULL REFERENCES public.books(id) ON DELETE CASCADE,
  buyer_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  order_item_id UUID REFERENCES public.marketplace_order_items(id) ON DELETE SET NULL,
  rating INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
  title TEXT,
  comment TEXT,
  seller_reply TEXT,
  seller_replied_at TIMESTAMPTZ,
  is_verified_purchase BOOLEAN NOT NULL DEFAULT false,
  is_hidden BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(product_id, buyer_id)
);

CREATE TABLE IF NOT EXISTS public.seller_reviews (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  seller_id UUID NOT NULL REFERENCES public.seller_profiles(id) ON DELETE CASCADE,
  store_id UUID NOT NULL REFERENCES public.seller_stores(id) ON DELETE CASCADE,
  buyer_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  rating INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
  comment TEXT,
  is_verified_purchase BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(store_id, buyer_id)
);

CREATE TABLE IF NOT EXISTS public.marketplace_disputes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  case_number TEXT NOT NULL UNIQUE,
  order_id UUID REFERENCES public.marketplace_orders(id) ON DELETE SET NULL,
  order_item_id UUID REFERENCES public.marketplace_order_items(id) ON DELETE SET NULL,
  legacy_purchase_id UUID REFERENCES public.book_purchases(id) ON DELETE SET NULL,
  product_id UUID REFERENCES public.books(id) ON DELETE SET NULL,
  reporter_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  reporter_role TEXT NOT NULL DEFAULT 'buyer' CHECK (reporter_role IN ('buyer', 'seller')),
  seller_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  category TEXT NOT NULL CHECK (
    category IN ('item_not_received', 'damaged_or_defective', 'not_as_described', 'refund_request', 'service_issue', 'prohibited_item', 'seller_conduct', 'fraud_report', 'other')
  ),
  subject TEXT NOT NULL,
  description TEXT NOT NULL,
  evidence_urls TEXT[] NOT NULL DEFAULT '{}'::text[],
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'under_review', 'awaiting_seller', 'awaiting_buyer', 'resolved_refund', 'resolved_closed', 'escalated')),
  resolution_notes TEXT,
  admin_notes TEXT,
  resolved_by UUID,
  resolved_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.marketplace_audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  actor_role TEXT NOT NULL DEFAULT 'system',
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  details JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Extend marketplace_settings with KYC/dispute/commission policies without breaking existing commission_rate row
INSERT INTO public.marketplace_settings (key, value) VALUES
  ('kyc_config', '{"active_provider":"manual_review","allow_sandbox":true,"require_ndpa_consent":true,"require_nin_for_publish":true}'::jsonb),
  ('payout_config', '{"min_withdrawal_ngn":2000,"holding_days_physical":3,"instant_digital_release":true}'::jsonb)
ON CONFLICT (key) DO NOTHING;

-- 9. SECURITY HELPER FUNCTIONS
CREATE OR REPLACE FUNCTION public.is_approved_seller(p_user_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.seller_profiles sp
    WHERE sp.user_id = p_user_id
      AND sp.application_status = 'approved'
  );
$$;

CREATE OR REPLACE FUNCTION public.is_seller_restricted(p_user_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.seller_profiles sp
    WHERE sp.user_id = p_user_id
      AND sp.application_status IN ('rejected', 'suspended', 'deactivated')
  );
$$;

CREATE OR REPLACE FUNCTION public.increment_store_views(p_store_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  UPDATE public.seller_stores
  SET views_count = COALESCE(views_count, 0) + 1
  WHERE id = p_store_id AND is_active = true;
END;
$$;

-- Trigger: Refresh product rating summary when reviews change
CREATE OR REPLACE FUNCTION public.sync_product_review_stats()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_product_id UUID := COALESCE(NEW.product_id, OLD.product_id);
BEGIN
  UPDATE public.books
  SET
    rating_average = COALESCE((SELECT ROUND(AVG(rating)::numeric, 2) FROM public.product_reviews WHERE product_id = v_product_id AND is_hidden = false), 0),
    reviews_count = COALESCE((SELECT COUNT(*)::int FROM public.product_reviews WHERE product_id = v_product_id AND is_hidden = false), 0),
    updated_at = now()
  WHERE id = v_product_id;
  RETURN COALESCE(NEW, OLD);
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_product_review_stats ON public.product_reviews;
CREATE TRIGGER trg_sync_product_review_stats
AFTER INSERT OR UPDATE OR DELETE ON public.product_reviews
FOR EACH ROW EXECUTE FUNCTION public.sync_product_review_stats();

-- Trigger: Ensure wallet exists whenever a seller_profile is created
CREATE OR REPLACE FUNCTION public.ensure_seller_wallet_on_profile()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  INSERT INTO public.seller_wallets (seller_id, user_id)
  VALUES (NEW.id, NEW.user_id)
  ON CONFLICT (user_id) DO NOTHING;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_ensure_seller_wallet ON public.seller_profiles;
CREATE TRIGGER trg_ensure_seller_wallet
AFTER INSERT ON public.seller_profiles
FOR EACH ROW EXECUTE FUNCTION public.ensure_seller_wallet_on_profile();

-- Atomic Server Financial Settlement RPC (called only by verified server/Edge Functions)
CREATE OR REPLACE FUNCTION public.settle_marketplace_order_item(
  p_order_item_id UUID,
  p_payment_reference TEXT
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_item RECORD;
  v_seller RECORD;
  v_wallet_id UUID;
  v_is_instant BOOLEAN;
  v_new_balance NUMERIC(12,2);
  v_ref TEXT;
BEGIN
  SELECT * INTO v_item FROM public.marketplace_order_items WHERE id = p_order_item_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN false;
  END IF;
  IF v_item.wallet_settled THEN
    RETURN true;
  END IF;

  SELECT * INTO v_seller FROM public.seller_profiles WHERE user_id = v_item.seller_user_id;
  IF NOT FOUND THEN
    -- Create minimal seller record for legacy author so earnings are never lost
    INSERT INTO public.seller_profiles (user_id, application_status, seller_type, email)
    SELECT id, 'approved', 'individual', NULL FROM auth.users WHERE id = v_item.seller_user_id
    ON CONFLICT (user_id) DO UPDATE SET updated_at = now()
    RETURNING * INTO v_seller;
  END IF;

  INSERT INTO public.seller_wallets (seller_id, user_id)
  VALUES (v_seller.id, v_item.seller_user_id)
  ON CONFLICT (user_id) DO NOTHING;

  v_is_instant := (v_item.fulfilment_type = 'digital');
  v_ref := 'SALE-' || v_item.id::text;

  -- Idempotency check via unique reference
  IF EXISTS (SELECT 1 FROM public.seller_ledger_transactions WHERE reference = v_ref) THEN
    UPDATE public.marketplace_order_items SET wallet_settled = true WHERE id = v_item.id;
    RETURN true;
  END IF;

  UPDATE public.seller_wallets
  SET
    available_balance = available_balance + CASE WHEN v_is_instant THEN v_item.seller_net_amount ELSE 0 END,
    pending_balance = pending_balance + CASE WHEN v_is_instant THEN 0 ELSE v_item.seller_net_amount END,
    total_gross_sales = total_gross_sales + v_item.line_total,
    total_commission_paid = total_commission_paid + v_item.commission_amount,
    total_net_earned = total_net_earned + v_item.seller_net_amount,
    updated_at = now()
  WHERE user_id = v_item.seller_user_id
  RETURNING id, available_balance INTO v_wallet_id, v_new_balance;

  INSERT INTO public.seller_ledger_transactions (
    seller_id, user_id, order_item_id, transaction_type, direction,
    gross_amount, fee_amount, net_amount, balance_after, reference, description, metadata
  ) VALUES (
    v_seller.id,
    v_item.seller_user_id,
    v_item.id,
    'sale_credit',
    'credit',
    v_item.line_total,
    v_item.commission_amount,
    v_item.seller_net_amount,
    v_new_balance,
    v_ref,
    'Sale of ' || v_item.title_snapshot,
    jsonb_build_object('payment_reference', p_payment_reference, 'instant_release', v_is_instant)
  );

  UPDATE public.marketplace_order_items
  SET
    wallet_settled = true,
    seller_id = COALESCE(seller_id, v_seller.id),
    fulfilment_status = CASE WHEN v_is_instant AND fulfilment_status = 'pending' THEN 'access_granted' ELSE fulfilment_status END,
    updated_at = now()
  WHERE id = v_item.id;

  -- Decrement stock cleanly for physical/limited items
  IF v_item.variant_id IS NOT NULL THEN
    UPDATE public.product_variants
    SET stock_quantity = GREATEST(0, stock_quantity - v_item.quantity), updated_at = now()
    WHERE id = v_item.variant_id;
  ELSE
    UPDATE public.books
    SET stock_quantity = CASE WHEN requires_delivery OR stock_quantity > 0 THEN GREATEST(0, COALESCE(stock_quantity, 0) - v_item.quantity) ELSE stock_quantity END,
        downloads_count = CASE WHEN v_is_instant THEN downloads_count + v_item.quantity ELSE downloads_count END
    WHERE id = v_item.product_id;
  END IF;

  RETURN true;
END;
$$;

-- Release pending balance to available balance once physical/service order is delivered/completed
CREATE OR REPLACE FUNCTION public.release_pending_order_earnings(p_order_item_id UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_item RECORD;
  v_seller RECORD;
  v_ref TEXT;
  v_new_bal NUMERIC(12,2);
BEGIN
  SELECT * INTO v_item FROM public.marketplace_order_items WHERE id = p_order_item_id;
  IF NOT FOUND OR NOT v_item.wallet_settled THEN
    RETURN false;
  END IF;
  IF auth.uid() IS NOT NULL AND auth.uid() <> v_item.buyer_id AND auth.uid() <> v_item.seller_user_id AND NOT public.has_role(auth.uid(), 'admin'::public.app_role) THEN
    RAISE EXCEPTION 'Not authorized to release earnings';
  END IF;

  v_ref := 'REL-' || v_item.id::text;
  IF EXISTS (SELECT 1 FROM public.seller_ledger_transactions WHERE reference = v_ref) THEN
    RETURN true;
  END IF;

  SELECT * INTO v_seller FROM public.seller_profiles WHERE user_id = v_item.seller_user_id;

  UPDATE public.seller_wallets
  SET
    pending_balance = GREATEST(0, pending_balance - v_item.seller_net_amount),
    available_balance = available_balance + LEAST(pending_balance, v_item.seller_net_amount),
    updated_at = now()
  WHERE user_id = v_item.seller_user_id
    AND pending_balance >= v_item.seller_net_amount
  RETURNING available_balance INTO v_new_bal;

  IF NOT FOUND THEN
    RETURN false;
  END IF;

  INSERT INTO public.seller_ledger_transactions (
    seller_id, user_id, order_item_id, transaction_type, direction,
    gross_amount, fee_amount, net_amount, balance_after, reference, description
  ) VALUES (
    v_seller.id, v_item.seller_user_id, v_item.id, 'pending_release', 'credit',
    0, 0, v_item.seller_net_amount, v_new_bal, v_ref,
    'Cleared pending earnings for delivered order: ' || v_item.title_snapshot
  );

  RETURN true;
END;
$$;

-- Seller Payout Request RPC (prevents client balance tampering)
CREATE OR REPLACE FUNCTION public.request_seller_payout(p_amount NUMERIC)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_seller RECORD;
  v_wallet RECORD;
  v_min NUMERIC := 2000;
  v_payout_id UUID;
  v_ref TEXT;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;
  IF p_amount IS NULL OR p_amount <= 0 THEN
    RAISE EXCEPTION 'Invalid payout amount';
  END IF;

  SELECT * INTO v_seller FROM public.seller_profiles WHERE user_id = v_uid;
  IF NOT FOUND OR v_seller.application_status <> 'approved' THEN
    RAISE EXCEPTION 'Only approved sellers can request payouts';
  END IF;
  IF v_seller.account_number IS NULL OR v_seller.bank_name IS NULL OR v_seller.account_holder_name IS NULL THEN
    RAISE EXCEPTION 'Please complete your bank account details before requesting a payout';
  END IF;

  SELECT COALESCE((value->>'min_withdrawal_ngn')::numeric, 2000) INTO v_min
  FROM public.marketplace_settings WHERE key = 'payout_config';

  IF p_amount < v_min THEN
    RAISE EXCEPTION 'Minimum withdrawal amount is ₦%', v_min;
  END IF;

  SELECT * INTO v_wallet FROM public.seller_wallets WHERE user_id = v_uid FOR UPDATE;
  IF NOT FOUND OR v_wallet.available_balance < p_amount THEN
    RAISE EXCEPTION 'Insufficient available balance';
  END IF;

  v_ref := 'PAY-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10));

  UPDATE public.seller_wallets
  SET available_balance = available_balance - p_amount, updated_at = now()
  WHERE id = v_wallet.id;

  INSERT INTO public.seller_payouts (
    seller_id, user_id, amount, bank_name, account_number, account_holder_name, payout_reference, status
  ) VALUES (
    v_seller.id, v_uid, p_amount, v_seller.bank_name, v_seller.account_number, v_seller.account_holder_name, v_ref, 'requested'
  ) RETURNING id INTO v_payout_id;

  INSERT INTO public.seller_ledger_transactions (
    seller_id, user_id, payout_id, transaction_type, direction,
    gross_amount, fee_amount, net_amount, balance_after, reference, description
  ) VALUES (
    v_seller.id, v_uid, v_payout_id, 'payout_request', 'debit',
    p_amount, 0, p_amount, v_wallet.available_balance - p_amount,
    v_ref, 'Payout requested to ' || v_seller.bank_name
  );

  RETURN v_payout_id;
END;
$$;

-- Admin Payout Decision RPC
CREATE OR REPLACE FUNCTION public.admin_process_seller_payout(
  p_payout_id UUID,
  p_status TEXT,
  p_transfer_reference TEXT DEFAULT NULL,
  p_notes TEXT DEFAULT NULL
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_admin UUID := auth.uid();
  v_payout RECORD;
  v_wallet RECORD;
BEGIN
  IF NOT public.has_role(v_admin, 'admin'::public.app_role) THEN
    RAISE EXCEPTION 'Admin privileges required';
  END IF;
  IF p_status NOT IN ('approved', 'processing', 'paid', 'failed', 'rejected') THEN
    RAISE EXCEPTION 'Invalid payout status';
  END IF;

  SELECT * INTO v_payout FROM public.seller_payouts WHERE id = p_payout_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Payout not found';
  END IF;
  IF v_payout.status IN ('paid', 'rejected') THEN
    RAISE EXCEPTION 'Payout already finalized';
  END IF;

  UPDATE public.seller_payouts
  SET
    status = p_status,
    transfer_reference = COALESCE(p_transfer_reference, transfer_reference),
    admin_notes = COALESCE(p_notes, admin_notes),
    processed_by = v_admin,
    processed_at = now(),
    updated_at = now()
  WHERE id = p_payout_id;

  SELECT * INTO v_wallet FROM public.seller_wallets WHERE user_id = v_payout.user_id FOR UPDATE;

  IF p_status = 'paid' THEN
    UPDATE public.seller_wallets
    SET total_withdrawn = total_withdrawn + v_payout.amount, updated_at = now()
    WHERE id = v_wallet.id;

    INSERT INTO public.seller_ledger_transactions (
      seller_id, user_id, payout_id, transaction_type, direction,
      gross_amount, fee_amount, net_amount, balance_after, reference, description
    ) VALUES (
      v_payout.seller_id, v_payout.user_id, v_payout.id, 'payout_completed', 'debit',
      v_payout.amount, 0, v_payout.amount, v_wallet.available_balance,
      'PAID-' || v_payout.payout_reference, 'Payout settled (' || COALESCE(p_transfer_reference, v_payout.payout_reference) || ')'
    ) ON CONFLICT (reference) DO NOTHING;
  ELSIF p_status IN ('rejected', 'failed') THEN
    UPDATE public.seller_wallets
    SET available_balance = available_balance + v_payout.amount, updated_at = now()
    WHERE id = v_wallet.id;

    INSERT INTO public.seller_ledger_transactions (
      seller_id, user_id, payout_id, transaction_type, direction,
      gross_amount, fee_amount, net_amount, balance_after, reference, description
    ) VALUES (
      v_payout.seller_id, v_payout.user_id, v_payout.id, 'payout_reversed', 'credit',
      v_payout.amount, 0, v_payout.amount, v_wallet.available_balance + v_payout.amount,
      'REV-' || v_payout.payout_reference, 'Payout reversed to available balance: ' || COALESCE(p_notes, p_status)
    ) ON CONFLICT (reference) DO NOTHING;
  END IF;

  INSERT INTO public.marketplace_audit_logs (actor_id, actor_role, action, entity_type, entity_id, details)
  VALUES (v_admin, 'admin', 'payout_' || p_status, 'seller_payout', p_payout_id::text, jsonb_build_object('notes', p_notes, 'transfer_reference', p_transfer_reference));
END;
$$;

-- 10. ENABLE ROW LEVEL SECURITY & POLICIES
ALTER TABLE public.product_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.product_subcategories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.seller_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.seller_stores ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.seller_kyc_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.seller_kyc_attempts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.seller_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.product_variants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.product_collections ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.collection_products ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.marketplace_promotions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.marketplace_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.marketplace_order_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.seller_wallets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.seller_ledger_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.seller_payouts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.product_reviews ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.seller_reviews ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.marketplace_disputes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.marketplace_audit_logs ENABLE ROW LEVEL SECURITY;

-- Categories & Subcategories
DROP POLICY IF EXISTS "Public view active categories" ON public.product_categories;
CREATE POLICY "Public view active categories" ON public.product_categories FOR SELECT USING (is_active = true OR public.has_role(auth.uid(), 'admin'::public.app_role));
DROP POLICY IF EXISTS "Admins manage categories" ON public.product_categories;
CREATE POLICY "Admins manage categories" ON public.product_categories FOR ALL TO authenticated USING (public.has_role(auth.uid(), 'admin'::public.app_role)) WITH CHECK (public.has_role(auth.uid(), 'admin'::public.app_role));

DROP POLICY IF EXISTS "Public view active subcategories" ON public.product_subcategories;
CREATE POLICY "Public view active subcategories" ON public.product_subcategories FOR SELECT USING (is_active = true OR public.has_role(auth.uid(), 'admin'::public.app_role));
DROP POLICY IF EXISTS "Admins manage subcategories" ON public.product_subcategories;
CREATE POLICY "Admins manage subcategories" ON public.product_subcategories FOR ALL TO authenticated USING (public.has_role(auth.uid(), 'admin'::public.app_role)) WITH CHECK (public.has_role(auth.uid(), 'admin'::public.app_role));

-- Seller Profiles
DROP POLICY IF EXISTS "Seller view own profile" ON public.seller_profiles;
CREATE POLICY "Seller view own profile" ON public.seller_profiles FOR SELECT TO authenticated USING (auth.uid() = user_id OR public.has_role(auth.uid(), 'admin'::public.app_role));
DROP POLICY IF EXISTS "Seller insert own profile" ON public.seller_profiles;
CREATE POLICY "Seller insert own profile" ON public.seller_profiles FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id AND application_status IN ('draft', 'submitted'));
DROP POLICY IF EXISTS "Seller update own draft profile" ON public.seller_profiles;
CREATE POLICY "Seller update own draft profile" ON public.seller_profiles FOR UPDATE TO authenticated
  USING (auth.uid() = user_id OR public.has_role(auth.uid(), 'admin'::public.app_role))
  WITH CHECK (
    public.has_role(auth.uid(), 'admin'::public.app_role)
    OR (
      auth.uid() = user_id
      AND application_status NOT IN ('approved', 'suspended', 'deactivated')
    )
    OR (
      auth.uid() = user_id
      AND public.is_approved_seller(auth.uid())
      AND application_status = 'approved'
    )
  );

-- Seller Stores
DROP POLICY IF EXISTS "Public view active stores" ON public.seller_stores;
CREATE POLICY "Public view active stores" ON public.seller_stores FOR SELECT USING (is_active = true OR auth.uid() = user_id OR public.has_role(auth.uid(), 'admin'::public.app_role));
DROP POLICY IF EXISTS "Seller insert own store" ON public.seller_stores;
CREATE POLICY "Seller insert own store" ON public.seller_stores FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "Seller update own store" ON public.seller_stores;
CREATE POLICY "Seller update own store" ON public.seller_stores FOR UPDATE TO authenticated
  USING (auth.uid() = user_id OR public.has_role(auth.uid(), 'admin'::public.app_role))
  WITH CHECK (public.has_role(auth.uid(), 'admin'::public.app_role) OR (auth.uid() = user_id AND NOT public.is_seller_restricted(auth.uid())));

-- KYC & Documents (Strict Privacy Isolation)
DROP POLICY IF EXISTS "Owner or admin view kyc" ON public.seller_kyc_records;
CREATE POLICY "Owner or admin view kyc" ON public.seller_kyc_records FOR SELECT TO authenticated USING (auth.uid() = user_id OR public.has_role(auth.uid(), 'admin'::public.app_role));
DROP POLICY IF EXISTS "Owner or admin view kyc attempts" ON public.seller_kyc_attempts;
CREATE POLICY "Owner or admin view kyc attempts" ON public.seller_kyc_attempts FOR SELECT TO authenticated USING (auth.uid() = user_id OR public.has_role(auth.uid(), 'admin'::public.app_role));
DROP POLICY IF EXISTS "Owner or admin view seller docs" ON public.seller_documents;
CREATE POLICY "Owner or admin view seller docs" ON public.seller_documents FOR SELECT TO authenticated USING (auth.uid() = user_id OR public.has_role(auth.uid(), 'admin'::public.app_role));
DROP POLICY IF EXISTS "Owner insert seller docs" ON public.seller_documents;
CREATE POLICY "Owner insert seller docs" ON public.seller_documents FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "Owner or admin delete seller docs" ON public.seller_documents;
CREATE POLICY "Owner or admin delete seller docs" ON public.seller_documents FOR DELETE TO authenticated USING (auth.uid() = user_id OR public.has_role(auth.uid(), 'admin'::public.app_role));
DROP POLICY IF EXISTS "Admin update seller docs" ON public.seller_documents;
CREATE POLICY "Admin update seller docs" ON public.seller_documents FOR UPDATE TO authenticated USING (public.has_role(auth.uid(), 'admin'::public.app_role));

-- Harden `books` policies to block suspended/rejected sellers & unapproved edits from auto-approving
DROP POLICY IF EXISTS "Authors can create their own books" ON public.books;
CREATE POLICY "Authors can create their own books" ON public.books FOR INSERT TO authenticated
  WITH CHECK (
    auth.uid() = author_id
    AND NOT public.is_seller_restricted(auth.uid())
    AND (is_approved = false OR public.has_role(auth.uid(), 'admin'::public.app_role))
  );

DROP POLICY IF EXISTS "Authors can update their own books" ON public.books;
CREATE POLICY "Authors can update their own books" ON public.books FOR UPDATE TO authenticated
  USING (auth.uid() = author_id AND NOT public.is_seller_restricted(auth.uid()))
  WITH CHECK (auth.uid() = author_id AND NOT public.is_seller_restricted(auth.uid()));

-- Product Variants & Collections
DROP POLICY IF EXISTS "Public view variants" ON public.product_variants;
CREATE POLICY "Public view variants" ON public.product_variants FOR SELECT USING (true);
DROP POLICY IF EXISTS "Seller manage own variants" ON public.product_variants;
CREATE POLICY "Seller manage own variants" ON public.product_variants FOR ALL TO authenticated
  USING (auth.uid() = seller_user_id AND NOT public.is_seller_restricted(auth.uid()))
  WITH CHECK (auth.uid() = seller_user_id AND NOT public.is_seller_restricted(auth.uid()));

DROP POLICY IF EXISTS "Public view published collections" ON public.product_collections;
CREATE POLICY "Public view published collections" ON public.product_collections FOR SELECT USING (is_published = true OR auth.uid() = user_id OR public.has_role(auth.uid(), 'admin'::public.app_role));
DROP POLICY IF EXISTS "Seller manage own collections" ON public.product_collections;
CREATE POLICY "Seller manage own collections" ON public.product_collections FOR ALL TO authenticated
  USING (auth.uid() = user_id AND NOT public.is_seller_restricted(auth.uid()))
  WITH CHECK (auth.uid() = user_id AND NOT public.is_seller_restricted(auth.uid()));

DROP POLICY IF EXISTS "Public view collection products" ON public.collection_products;
CREATE POLICY "Public view collection products" ON public.collection_products FOR SELECT USING (true);
DROP POLICY IF EXISTS "Seller manage collection products" ON public.collection_products;
CREATE POLICY "Seller manage collection products" ON public.collection_products FOR ALL TO authenticated
  USING (EXISTS (SELECT 1 FROM public.product_collections pc WHERE pc.id = collection_products.collection_id AND pc.user_id = auth.uid()))
  WITH CHECK (EXISTS (SELECT 1 FROM public.product_collections pc WHERE pc.id = collection_products.collection_id AND pc.user_id = auth.uid()));

-- Promotions
DROP POLICY IF EXISTS "Public view active promos" ON public.marketplace_promotions;
CREATE POLICY "Public view active promos" ON public.marketplace_promotions FOR SELECT USING (is_active = true OR auth.uid() = user_id OR public.has_role(auth.uid(), 'admin'::public.app_role));
DROP POLICY IF EXISTS "Seller or admin manage promos" ON public.marketplace_promotions;
CREATE POLICY "Seller or admin manage promos" ON public.marketplace_promotions FOR ALL TO authenticated
  USING (auth.uid() = user_id OR public.has_role(auth.uid(), 'admin'::public.app_role))
  WITH CHECK (public.has_role(auth.uid(), 'admin'::public.app_role) OR (auth.uid() = user_id AND public.is_approved_seller(auth.uid())));

-- Orders & Order Items (Strict Buyer/Seller/Admin Isolation)
DROP POLICY IF EXISTS "Buyer or admin view orders" ON public.marketplace_orders;
CREATE POLICY "Buyer or admin view orders" ON public.marketplace_orders FOR SELECT TO authenticated
  USING (
    auth.uid() = buyer_id
    OR public.has_role(auth.uid(), 'admin'::public.app_role)
    OR EXISTS (SELECT 1 FROM public.marketplace_order_items oi WHERE oi.order_id = marketplace_orders.id AND oi.seller_user_id = auth.uid())
  );

DROP POLICY IF EXISTS "Buyer seller admin view order items" ON public.marketplace_order_items;
CREATE POLICY "Buyer seller admin view order items" ON public.marketplace_order_items FOR SELECT TO authenticated
  USING (auth.uid() = buyer_id OR auth.uid() = seller_user_id OR public.has_role(auth.uid(), 'admin'::public.app_role));

DROP POLICY IF EXISTS "Seller update order item fulfilment" ON public.marketplace_order_items;
CREATE POLICY "Seller update order item fulfilment" ON public.marketplace_order_items FOR UPDATE TO authenticated
  USING ((auth.uid() = seller_user_id AND NOT public.is_seller_restricted(auth.uid())) OR auth.uid() = buyer_id OR public.has_role(auth.uid(), 'admin'::public.app_role))
  WITH CHECK ((auth.uid() = seller_user_id AND NOT public.is_seller_restricted(auth.uid())) OR auth.uid() = buyer_id OR public.has_role(auth.uid(), 'admin'::public.app_role));

-- Wallets, Ledgers & Payouts (Zero Client Balance Mutation)
DROP POLICY IF EXISTS "Seller or admin view wallet" ON public.seller_wallets;
CREATE POLICY "Seller or admin view wallet" ON public.seller_wallets FOR SELECT TO authenticated USING (auth.uid() = user_id OR public.has_role(auth.uid(), 'admin'::public.app_role));

DROP POLICY IF EXISTS "Seller or admin view ledger" ON public.seller_ledger_transactions;
CREATE POLICY "Seller or admin view ledger" ON public.seller_ledger_transactions FOR SELECT TO authenticated USING (auth.uid() = user_id OR public.has_role(auth.uid(), 'admin'::public.app_role));

DROP POLICY IF EXISTS "Seller or admin view payouts" ON public.seller_payouts;
CREATE POLICY "Seller or admin view payouts" ON public.seller_payouts FOR SELECT TO authenticated USING (auth.uid() = user_id OR public.has_role(auth.uid(), 'admin'::public.app_role));

-- Reviews
DROP POLICY IF EXISTS "Public view product reviews" ON public.product_reviews;
CREATE POLICY "Public view product reviews" ON public.product_reviews FOR SELECT USING (is_hidden = false OR auth.uid() = buyer_id OR public.has_role(auth.uid(), 'admin'::public.app_role));
DROP POLICY IF EXISTS "Buyers insert product reviews" ON public.product_reviews;
CREATE POLICY "Buyers insert product reviews" ON public.product_reviews FOR INSERT TO authenticated WITH CHECK (auth.uid() = buyer_id);
DROP POLICY IF EXISTS "Authors or sellers update reviews" ON public.product_reviews;
CREATE POLICY "Authors or sellers update reviews" ON public.product_reviews FOR UPDATE TO authenticated
  USING (
    auth.uid() = buyer_id
    OR public.has_role(auth.uid(), 'admin'::public.app_role)
    OR EXISTS (SELECT 1 FROM public.books b WHERE b.id = product_reviews.product_id AND b.author_id = auth.uid())
  );

DROP POLICY IF EXISTS "Public view seller reviews" ON public.seller_reviews;
CREATE POLICY "Public view seller reviews" ON public.seller_reviews FOR SELECT USING (true);
DROP POLICY IF EXISTS "Buyers insert seller reviews" ON public.seller_reviews;
CREATE POLICY "Buyers insert seller reviews" ON public.seller_reviews FOR INSERT TO authenticated WITH CHECK (auth.uid() = buyer_id);

-- Disputes & Audit Logs
DROP POLICY IF EXISTS "Parties or admin view disputes" ON public.marketplace_disputes;
CREATE POLICY "Parties or admin view disputes" ON public.marketplace_disputes FOR SELECT TO authenticated
  USING (auth.uid() = reporter_id OR auth.uid() = seller_user_id OR public.has_role(auth.uid(), 'admin'::public.app_role));
DROP POLICY IF EXISTS "Authenticated users create disputes" ON public.marketplace_disputes;
CREATE POLICY "Authenticated users create disputes" ON public.marketplace_disputes FOR INSERT TO authenticated WITH CHECK (auth.uid() = reporter_id);
DROP POLICY IF EXISTS "Admin or parties update disputes" ON public.marketplace_disputes;
CREATE POLICY "Admin or parties update disputes" ON public.marketplace_disputes FOR UPDATE TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::public.app_role) OR auth.uid() = reporter_id OR auth.uid() = seller_user_id);

DROP POLICY IF EXISTS "Admin view marketplace audit logs" ON public.marketplace_audit_logs;
CREATE POLICY "Admin view marketplace audit logs" ON public.marketplace_audit_logs FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'admin'::public.app_role));
DROP POLICY IF EXISTS "Admin insert marketplace audit logs" ON public.marketplace_audit_logs;
CREATE POLICY "Admin insert marketplace audit logs" ON public.marketplace_audit_logs FOR INSERT TO authenticated WITH CHECK (public.has_role(auth.uid(), 'admin'::public.app_role) OR auth.uid() = actor_id);

-- 11. STORAGE BUCKETS & HARDENED POLICIES
INSERT INTO storage.buckets (id, name, public, file_size_limit)
VALUES
  ('marketplace-media', 'marketplace-media', true, 52428800),
  ('seller-kyc-documents', 'seller-kyc-documents', false, 15728640)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "Public view marketplace media" ON storage.objects;
CREATE POLICY "Public view marketplace media" ON storage.objects FOR SELECT TO public USING (bucket_id = 'marketplace-media');

DROP POLICY IF EXISTS "Authenticated upload own marketplace media" ON storage.objects;
CREATE POLICY "Authenticated upload own marketplace media" ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'marketplace-media' AND (storage.foldername(name))[1] = (auth.uid())::text);

DROP POLICY IF EXISTS "Users manage own marketplace media" ON storage.objects;
CREATE POLICY "Users manage own marketplace media" ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'marketplace-media' AND ((storage.foldername(name))[1] = (auth.uid())::text OR public.has_role(auth.uid(), 'admin'::public.app_role)));

-- Private KYC Document Bucket (only uploader folder or admin)
DROP POLICY IF EXISTS "Owner or admin read KYC docs" ON storage.objects;
CREATE POLICY "Owner or admin read KYC docs" ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'seller-kyc-documents' AND ((storage.foldername(name))[1] = (auth.uid())::text OR public.has_role(auth.uid(), 'admin'::public.app_role)));

DROP POLICY IF EXISTS "Owner upload KYC docs" ON storage.objects;
CREATE POLICY "Owner upload KYC docs" ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'seller-kyc-documents' AND (storage.foldername(name))[1] = (auth.uid())::text);

DROP POLICY IF EXISTS "Owner or admin delete KYC docs" ON storage.objects;
CREATE POLICY "Owner or admin delete KYC docs" ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'seller-kyc-documents' AND ((storage.foldername(name))[1] = (auth.uid())::text OR public.has_role(auth.uid(), 'admin'::public.app_role)));

-- Harden existing book-pdfs policy so unpaid pending purchases cannot read private PDFs
DROP POLICY IF EXISTS "Users can view PDFs they purchased or authored" ON storage.objects;
CREATE POLICY "Users can view PDFs they purchased or authored" ON storage.objects FOR SELECT TO public
  USING (
    bucket_id = 'book-pdfs'
    AND (
      ((auth.uid())::text = (storage.foldername(name))[1])
      OR EXISTS (
        SELECT 1 FROM public.book_purchases bp
        JOIN public.books b ON b.id = bp.book_id
        WHERE bp.buyer_id = auth.uid()
          AND bp.payment_status = 'completed'
          AND b.pdf_url = objects.name
      )
    )
  );

NOTIFY pgrst, 'reload schema';
