-- ============================================================================
-- STEM GENIUS MARKETPLACE DELIVERY, FULFILMENT & MASKED ORDER CALLING SYSTEM
-- ============================================================================

-- 1. Delivery Addresses (Buyer Address Book)
CREATE TABLE IF NOT EXISTS public.delivery_addresses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  label TEXT NOT NULL DEFAULT 'Home',
  recipient_name TEXT NOT NULL,
  phone TEXT NOT NULL,
  state TEXT NOT NULL,
  lga TEXT,
  city TEXT NOT NULL,
  street_address TEXT NOT NULL,
  estate TEXT,
  landmark TEXT,
  instructions TEXT,
  is_default BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_delivery_addresses_user ON public.delivery_addresses(user_id);

-- 2. Delivery Providers Registry (Modular Adapter Architecture)
CREATE TABLE IF NOT EXISTS public.delivery_providers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  description TEXT,
  is_active BOOLEAN NOT NULL DEFAULT true,
  is_live_configured BOOLEAN NOT NULL DEFAULT false,
  supported_states TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  webhook_endpoint TEXT,
  adapter_type TEXT NOT NULL DEFAULT 'manual' CHECK (adapter_type IN ('api', 'manual')),
  avg_delivery_days NUMERIC(4,1) DEFAULT 3.0,
  success_rate NUMERIC(5,2) DEFAULT 100.0,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO public.delivery_providers (code, name, description, is_active, is_live_configured, adapter_type, supported_states, notes)
VALUES
  ('manual_courier', 'STEM Genius Managed Dispatch', 'Admin-coordinated dispatch & verified manual courier network.', true, true, 'manual', ARRAY['Lagos', 'FCT Abuja', 'Rivers', 'Oyo', 'Kano', 'Enugu', 'Ogun'], 'Active manual dispatch workflow'),
  ('gig_logistics', 'GIG Logistics (GIGL)', 'Nationwide inter-state and intra-city courier integration adapter.', true, false, 'api', ARRAY['Lagos', 'FCT Abuja', 'Rivers', 'Oyo', 'Kano', 'Enugu', 'Ogun', 'Kaduna', 'Edo'], 'Requires GIGL_API_KEY secret in Supabase Edge Functions for live booking'),
  ('kwik_delivery', 'Kwik Delivery', 'Same-day urban on-demand dispatch riders adapter.', true, false, 'api', ARRAY['Lagos', 'FCT Abuja', 'Oyo', 'Ogun'], 'Requires KWIK_API_KEY secret in Supabase Edge Functions for live booking'),
  ('sendbox', 'Sendbox Logistics', 'Multi-carrier shipping aggregator integration adapter.', true, false, 'api', ARRAY['Lagos', 'FCT Abuja', 'Rivers', 'Oyo', 'Kano', 'Enugu'], 'Requires SENDBOX_API_KEY secret in Supabase Edge Functions for live booking')
ON CONFLICT (code) DO NOTHING;

-- 3. Delivery Partners (Dispatch Agencies / Verified Riders)
CREATE TABLE IF NOT EXISTS public.delivery_partners (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  business_name TEXT NOT NULL,
  contact_person TEXT NOT NULL,
  phone TEXT NOT NULL,
  email TEXT,
  business_address TEXT,
  service_states TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  vehicle_type TEXT DEFAULT 'motorcycle',
  registration_number TEXT,
  approval_status TEXT NOT NULL DEFAULT 'pending' CHECK (approval_status IN ('pending', 'approved', 'rejected', 'suspended')),
  admin_notes TEXT,
  total_deliveries INTEGER NOT NULL DEFAULT 0,
  completed_deliveries INTEGER NOT NULL DEFAULT 0,
  failed_deliveries INTEGER NOT NULL DEFAULT 0,
  approved_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  approved_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(user_id)
);

CREATE INDEX IF NOT EXISTS idx_delivery_partners_status ON public.delivery_partners(approval_status);

-- 4. Seller Delivery Settings & Destination Zones
CREATE TABLE IF NOT EXISTS public.seller_delivery_settings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  seller_id UUID NOT NULL REFERENCES public.seller_profiles(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  seller_arranged_enabled BOOLEAN NOT NULL DEFAULT true,
  platform_logistics_enabled BOOLEAN NOT NULL DEFAULT false,
  self_pickup_enabled BOOLEAN NOT NULL DEFAULT false,
  express_enabled BOOLEAN NOT NULL DEFAULT false,
  scheduled_enabled BOOLEAN NOT NULL DEFAULT false,
  base_delivery_fee NUMERIC(12,2) NOT NULL DEFAULT 1500,
  express_surcharge NUMERIC(12,2) NOT NULL DEFAULT 1500,
  free_delivery_threshold NUMERIC(12,2),
  preparation_hours INTEGER NOT NULL DEFAULT 24,
  standard_eta_days TEXT NOT NULL DEFAULT '2-4 business days',
  express_eta_days TEXT NOT NULL DEFAULT 'Same day - 24 hours',
  pickup_location TEXT,
  pickup_instructions TEXT,
  pickup_hours TEXT DEFAULT 'Mon - Sat, 9:00 AM - 5:00 PM',
  operating_days TEXT[] NOT NULL DEFAULT ARRAY['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
  food_cutoff_hour INTEGER DEFAULT 18,
  default_service_areas TEXT[] NOT NULL DEFAULT ARRAY['All Nigeria'],
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(user_id)
);

CREATE TABLE IF NOT EXISTS public.delivery_zones (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  seller_id UUID NOT NULL REFERENCES public.seller_profiles(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  zone_name TEXT NOT NULL,
  state TEXT NOT NULL,
  lga_or_city TEXT,
  base_fee NUMERIC(12,2) NOT NULL DEFAULT 1500,
  per_kg_fee NUMERIC(12,2) NOT NULL DEFAULT 0,
  express_fee NUMERIC(12,2),
  min_days INTEGER NOT NULL DEFAULT 1,
  max_days INTEGER NOT NULL DEFAULT 4,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_delivery_zones_seller_state ON public.delivery_zones(user_id, state);

-- 5. Extend marketplace_orders & marketplace_order_items
ALTER TABLE public.marketplace_orders
  ADD COLUMN IF NOT EXISTS delivery_address_id UUID REFERENCES public.delivery_addresses(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS delivery_recipient_name TEXT,
  ADD COLUMN IF NOT EXISTS delivery_lga TEXT,
  ADD COLUMN IF NOT EXISTS delivery_landmark TEXT,
  ADD COLUMN IF NOT EXISTS delivery_instructions TEXT,
  ADD COLUMN IF NOT EXISTS order_status TEXT NOT NULL DEFAULT 'pending_payment';

ALTER TABLE public.marketplace_orders DROP CONSTRAINT IF EXISTS marketplace_orders_order_status_check;
ALTER TABLE public.marketplace_orders ADD CONSTRAINT marketplace_orders_order_status_check CHECK (
  order_status = ANY (ARRAY[
    'pending_payment', 'paid', 'awaiting_acceptance', 'accepted', 'processing',
    'partially_fulfilled', 'fulfilled', 'completed', 'cancellation_requested',
    'cancelled', 'disputed', 'partially_refunded', 'refunded'
  ]::text[])
);

ALTER TABLE public.marketplace_order_items
  ADD COLUMN IF NOT EXISTS delivery_method TEXT NOT NULL DEFAULT 'seller_arranged',
  ADD COLUMN IF NOT EXISTS delivery_speed TEXT NOT NULL DEFAULT 'standard',
  ADD COLUMN IF NOT EXISTS delivery_zone_name TEXT,
  ADD COLUMN IF NOT EXISTS estimated_delivery_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS accepted_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS rejected_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS rejection_reason TEXT,
  ADD COLUMN IF NOT EXISTS rider_name TEXT,
  ADD COLUMN IF NOT EXISTS rider_phone TEXT,
  ADD COLUMN IF NOT EXISTS tracking_url TEXT,
  ADD COLUMN IF NOT EXISTS dispatch_evidence_url TEXT,
  ADD COLUMN IF NOT EXISTS delivery_proof_url TEXT,
  ADD COLUMN IF NOT EXISTS pickup_location TEXT,
  ADD COLUMN IF NOT EXISTS pickup_ready_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS pickup_verified_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS failure_reason TEXT,
  ADD COLUMN IF NOT EXISTS delivery_attempts INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS tracking_source TEXT NOT NULL DEFAULT 'seller',
  ADD COLUMN IF NOT EXISTS logistics_provider_id UUID REFERENCES public.delivery_providers(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS delivery_partner_id UUID REFERENCES public.delivery_partners(id) ON DELETE SET NULL;

ALTER TABLE public.marketplace_order_items DROP CONSTRAINT IF EXISTS marketplace_order_items_fulfilment_status_check;
ALTER TABLE public.marketplace_order_items ADD CONSTRAINT marketplace_order_items_fulfilment_status_check CHECK (
  fulfilment_status = ANY (ARRAY[
    'pending', 'awaiting_seller_confirmation', 'accepted', 'rejected', 'processing',
    'ready_for_dispatch', 'awaiting_pickup', 'assigned_to_rider', 'picked_up',
    'dispatched', 'shipped', 'in_transit', 'out_for_delivery',
    'delivery_attempted', 'delivery_failed', 'delivered', 'delivery_confirmed',
    'returned_to_seller', 'access_granted', 'booking_requested', 'confirmed',
    'in_progress', 'completed', 'cancelled', 'refunded'
  ]::text[])
);

ALTER TABLE public.marketplace_order_items DROP CONSTRAINT IF EXISTS marketplace_order_items_delivery_method_check;
ALTER TABLE public.marketplace_order_items ADD CONSTRAINT marketplace_order_items_delivery_method_check CHECK (
  delivery_method = ANY (ARRAY['seller_arranged', 'platform_logistics', 'self_pickup', 'digital', 'service']::text[])
);

ALTER TABLE public.marketplace_order_items DROP CONSTRAINT IF EXISTS marketplace_order_items_tracking_source_check;
ALTER TABLE public.marketplace_order_items ADD CONSTRAINT marketplace_order_items_tracking_source_check CHECK (
  tracking_source = ANY (ARRAY['seller', 'provider_api', 'admin_manual', 'pickup', 'partner', 'system']::text[])
);

CREATE INDEX IF NOT EXISTS idx_moi_partner ON public.marketplace_order_items(delivery_partner_id);

-- 6. Shipment Tracking Timeline Events
CREATE TABLE IF NOT EXISTS public.shipment_tracking_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_item_id UUID NOT NULL REFERENCES public.marketplace_order_items(id) ON DELETE CASCADE,
  order_id UUID REFERENCES public.marketplace_orders(id) ON DELETE CASCADE,
  status TEXT NOT NULL,
  tracking_source TEXT NOT NULL DEFAULT 'seller',
  title TEXT NOT NULL,
  notes TEXT,
  location TEXT,
  actor_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  actor_role TEXT NOT NULL DEFAULT 'system',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_shipment_tracking_item ON public.shipment_tracking_events(order_item_id, created_at);

-- 7. Secure Delivery OTP & Self-Pickup Verification Tokens (Hashed Server-Side)
CREATE TABLE IF NOT EXISTS public.delivery_verification_tokens (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_item_id UUID NOT NULL REFERENCES public.marketplace_order_items(id) ON DELETE CASCADE,
  token_type TEXT NOT NULL CHECK (token_type IN ('delivery_otp', 'pickup_code')),
  code_hash TEXT NOT NULL,
  buyer_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  expires_at TIMESTAMPTZ NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL DEFAULT 5,
  used_at TIMESTAMPTZ,
  verified_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_dvt_order_item ON public.delivery_verification_tokens(order_item_id, used_at);

-- 8. Return Requests
CREATE TABLE IF NOT EXISTS public.return_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  request_number TEXT NOT NULL UNIQUE,
  order_item_id UUID NOT NULL REFERENCES public.marketplace_order_items(id) ON DELETE CASCADE,
  order_id UUID REFERENCES public.marketplace_orders(id) ON DELETE CASCADE,
  buyer_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  seller_user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  reason TEXT NOT NULL,
  description TEXT NOT NULL,
  evidence_urls TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  requested_resolution TEXT NOT NULL DEFAULT 'refund' CHECK (requested_resolution IN ('refund', 'replacement', 'redelivery')),
  status TEXT NOT NULL DEFAULT 'requested' CHECK (status IN ('requested', 'seller_approved', 'seller_rejected', 'admin_review', 'refunded', 'completed', 'closed')),
  seller_response TEXT,
  admin_notes TEXT,
  resolved_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  resolved_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_return_requests_buyer ON public.return_requests(buyer_id);
CREATE INDEX IF NOT EXISTS idx_return_requests_seller ON public.return_requests(seller_user_id);

-- 9. Privacy-Masked Order Voice Call Sessions (Zero PII exposed)
CREATE TABLE IF NOT EXISTS public.marketplace_call_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_item_id UUID NOT NULL REFERENCES public.marketplace_order_items(id) ON DELETE CASCADE,
  order_id UUID REFERENCES public.marketplace_orders(id) ON DELETE CASCADE,
  product_id UUID NOT NULL REFERENCES public.books(id) ON DELETE CASCADE,
  product_title TEXT NOT NULL,
  order_number TEXT,
  buyer_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  seller_user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  caller_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  caller_role TEXT NOT NULL CHECK (caller_role IN ('buyer', 'seller')),
  status TEXT NOT NULL DEFAULT 'ringing' CHECK (status IN ('ringing', 'active', 'ended', 'declined', 'missed')),
  started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  answered_at TIMESTAMPTZ,
  ended_at TIMESTAMPTZ,
  duration_seconds INTEGER DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_call_sessions_parties ON public.marketplace_call_sessions(buyer_id, seller_user_id, status);

-- 10. Delivery Audit Logs
CREATE TABLE IF NOT EXISTS public.delivery_audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_item_id UUID REFERENCES public.marketplace_order_items(id) ON DELETE SET NULL,
  actor_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  actor_role TEXT NOT NULL,
  action TEXT NOT NULL,
  details JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ============================================================================
-- RLS POLICIES
-- ============================================================================
ALTER TABLE public.delivery_addresses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.delivery_providers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.delivery_partners ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.seller_delivery_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.delivery_zones ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shipment_tracking_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.delivery_verification_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.return_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.marketplace_call_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.delivery_audit_logs ENABLE ROW LEVEL SECURITY;

-- delivery_addresses
DROP POLICY IF EXISTS "Buyers manage own delivery addresses" ON public.delivery_addresses;
CREATE POLICY "Buyers manage own delivery addresses" ON public.delivery_addresses
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

-- delivery_providers
DROP POLICY IF EXISTS "Anyone views active delivery providers" ON public.delivery_providers;
CREATE POLICY "Anyone views active delivery providers" ON public.delivery_providers
  FOR SELECT USING (is_active = true OR has_role(auth.uid(), 'admin'::app_role));
DROP POLICY IF EXISTS "Admins manage delivery providers" ON public.delivery_providers;
CREATE POLICY "Admins manage delivery providers" ON public.delivery_providers
  FOR ALL USING (has_role(auth.uid(), 'admin'::app_role)) WITH CHECK (has_role(auth.uid(), 'admin'::app_role));

-- delivery_partners
DROP POLICY IF EXISTS "Users manage own delivery partner profile" ON public.delivery_partners;
CREATE POLICY "Users manage own delivery partner profile" ON public.delivery_partners
  FOR SELECT USING (auth.uid() = user_id OR has_role(auth.uid(), 'admin'::app_role));
DROP POLICY IF EXISTS "Users register own delivery partner profile" ON public.delivery_partners;
CREATE POLICY "Users register own delivery partner profile" ON public.delivery_partners
  FOR INSERT WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "Users update own pending partner profile" ON public.delivery_partners;
CREATE POLICY "Users update own pending partner profile" ON public.delivery_partners
  FOR UPDATE USING (auth.uid() = user_id OR has_role(auth.uid(), 'admin'::app_role));
DROP POLICY IF EXISTS "Admins delete delivery partners" ON public.delivery_partners;
CREATE POLICY "Admins delete delivery partners" ON public.delivery_partners
  FOR DELETE USING (has_role(auth.uid(), 'admin'::app_role));

-- seller_delivery_settings & delivery_zones (readable at checkout, writable only by owner)
DROP POLICY IF EXISTS "Public views seller delivery settings" ON public.seller_delivery_settings;
CREATE POLICY "Public views seller delivery settings" ON public.seller_delivery_settings
  FOR SELECT USING (true);
DROP POLICY IF EXISTS "Sellers manage own delivery settings" ON public.seller_delivery_settings;
CREATE POLICY "Sellers manage own delivery settings" ON public.seller_delivery_settings
  FOR ALL USING (auth.uid() = user_id OR has_role(auth.uid(), 'admin'::app_role))
  WITH CHECK (auth.uid() = user_id OR has_role(auth.uid(), 'admin'::app_role));

DROP POLICY IF EXISTS "Public views active delivery zones" ON public.delivery_zones;
CREATE POLICY "Public views active delivery zones" ON public.delivery_zones
  FOR SELECT USING (is_active = true OR auth.uid() = user_id OR has_role(auth.uid(), 'admin'::app_role));
DROP POLICY IF EXISTS "Sellers manage own delivery zones" ON public.delivery_zones;
CREATE POLICY "Sellers manage own delivery zones" ON public.delivery_zones
  FOR ALL USING (auth.uid() = user_id OR has_role(auth.uid(), 'admin'::app_role))
  WITH CHECK (auth.uid() = user_id OR has_role(auth.uid(), 'admin'::app_role));

-- shipment_tracking_events
DROP POLICY IF EXISTS "Order parties view shipment tracking events" ON public.shipment_tracking_events;
CREATE POLICY "Order parties view shipment tracking events" ON public.shipment_tracking_events
  FOR SELECT USING (
    has_role(auth.uid(), 'admin'::app_role) OR
    EXISTS (
      SELECT 1 FROM public.marketplace_order_items moi
      WHERE moi.id = shipment_tracking_events.order_item_id
        AND (
          moi.buyer_id = auth.uid()
          OR moi.seller_user_id = auth.uid()
          OR EXISTS (
            SELECT 1 FROM public.delivery_partners dp
            WHERE dp.id = moi.delivery_partner_id AND dp.user_id = auth.uid() AND dp.approval_status = 'approved'
          )
        )
    )
  );

-- delivery_verification_tokens: NEVER directly readable via client (server-side Edge Functions only!)
-- Only Admin can audit token metadata if necessary
DROP POLICY IF EXISTS "Admins inspect delivery verification token metadata" ON public.delivery_verification_tokens;
CREATE POLICY "Admins inspect delivery verification token metadata" ON public.delivery_verification_tokens
  FOR SELECT USING (has_role(auth.uid(), 'admin'::app_role));

-- return_requests
DROP POLICY IF EXISTS "Order parties view return requests" ON public.return_requests;
CREATE POLICY "Order parties view return requests" ON public.return_requests
  FOR SELECT USING (buyer_id = auth.uid() OR seller_user_id = auth.uid() OR has_role(auth.uid(), 'admin'::app_role));
DROP POLICY IF EXISTS "Buyers create return requests" ON public.return_requests;
CREATE POLICY "Buyers create return requests" ON public.return_requests
  FOR INSERT WITH CHECK (buyer_id = auth.uid());
DROP POLICY IF EXISTS "Sellers and admins update return requests" ON public.return_requests;
CREATE POLICY "Sellers and admins update return requests" ON public.return_requests
  FOR UPDATE USING (seller_user_id = auth.uid() OR buyer_id = auth.uid() OR has_role(auth.uid(), 'admin'::app_role));

-- marketplace_call_sessions
DROP POLICY IF EXISTS "Call participants access own order calls" ON public.marketplace_call_sessions;
CREATE POLICY "Call participants access own order calls" ON public.marketplace_call_sessions
  FOR ALL USING (buyer_id = auth.uid() OR seller_user_id = auth.uid())
  WITH CHECK (
    (buyer_id = auth.uid() OR seller_user_id = auth.uid()) AND
    EXISTS (
      SELECT 1 FROM public.marketplace_order_items moi
      WHERE moi.id = marketplace_call_sessions.order_item_id
        AND moi.buyer_id = marketplace_call_sessions.buyer_id
        AND moi.seller_user_id = marketplace_call_sessions.seller_user_id
    )
  );

-- delivery_audit_logs
DROP POLICY IF EXISTS "Admins read delivery audit logs" ON public.delivery_audit_logs;
CREATE POLICY "Admins read delivery audit logs" ON public.delivery_audit_logs
  FOR SELECT USING (has_role(auth.uid(), 'admin'::app_role));

-- Assigned delivery partners can view their assigned order items (only non-payment logistics data via frontend select/service)
DROP POLICY IF EXISTS "Approved partners view assigned deliveries" ON public.marketplace_order_items;
CREATE POLICY "Approved partners view assigned deliveries" ON public.marketplace_order_items
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM public.delivery_partners dp
      WHERE dp.id = marketplace_order_items.delivery_partner_id
        AND dp.user_id = auth.uid()
        AND dp.approval_status = 'approved'
    )
  );

-- Enable realtime for order call sessions so incoming calls ring live
ALTER PUBLICATION supabase_realtime ADD TABLE public.marketplace_call_sessions;
