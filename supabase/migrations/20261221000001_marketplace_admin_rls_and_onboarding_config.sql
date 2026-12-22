-- Fix admin visibility of pending/unapproved marketplace products, admin write access to marketplace_settings,
-- admin KYC/payout permissions, seed admin-configurable seller onboarding requirements, and harden handle_new_user().

DROP POLICY IF EXISTS "Admins can view all books" ON public.books;
CREATE POLICY "Admins can view all books"
ON public.books
FOR SELECT
USING (public.has_role(auth.uid(), 'admin'::public.app_role));

DROP POLICY IF EXISTS "Admins manage marketplace settings" ON public.marketplace_settings;
CREATE POLICY "Admins manage marketplace settings"
ON public.marketplace_settings
FOR ALL
USING (public.has_role(auth.uid(), 'admin'::public.app_role))
WITH CHECK (public.has_role(auth.uid(), 'admin'::public.app_role));

DROP POLICY IF EXISTS "Admins update seller payouts" ON public.seller_payouts;
CREATE POLICY "Admins update seller payouts"
ON public.seller_payouts
FOR UPDATE
USING (public.has_role(auth.uid(), 'admin'::public.app_role))
WITH CHECK (public.has_role(auth.uid(), 'admin'::public.app_role));

DROP POLICY IF EXISTS "Admins update seller kyc records" ON public.seller_kyc_records;
CREATE POLICY "Admins update seller kyc records"
ON public.seller_kyc_records
FOR UPDATE
USING (public.has_role(auth.uid(), 'admin'::public.app_role))
WITH CHECK (public.has_role(auth.uid(), 'admin'::public.app_role));

INSERT INTO public.marketplace_settings (key, value)
VALUES (
  'seller_onboarding_requirements',
  '{
    "collect_personal_info": true,
    "require_date_of_birth": true,
    "require_gender": false,
    "require_residential_address": true,
    "collect_kyc_nin": true,
    "require_nin": true,
    "collect_business_info": true,
    "require_cac_for_business": true,
    "require_cac_for_individual": false,
    "collect_storefront_info": true,
    "collect_banking_payout": true,
    "require_banking_details": true,
    "require_id_card_doc": true,
    "require_address_proof_doc": false,
    "require_cac_doc_for_business": true,
    "require_agreements": true,
    "send_whatsapp_order_alerts": true
  }'::jsonb
)
ON CONFLICT (key) DO NOTHING;

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  INSERT INTO public.profiles (id, name, phone, gender, address)
  VALUES (
    NEW.id,
    COALESCE(NULLIF(TRIM(NEW.raw_user_meta_data->>'name'), ''), NULLIF(TRIM(NEW.raw_user_meta_data->>'full_name'), ''), 'User'),
    NULLIF(TRIM(NEW.raw_user_meta_data->>'phone'), ''),
    NULLIF(TRIM(NEW.raw_user_meta_data->>'gender'), ''),
    NULLIF(TRIM(NEW.raw_user_meta_data->>'address'), '')
  )
  ON CONFLICT (id) DO UPDATE SET
    name = COALESCE(NULLIF(EXCLUDED.name, 'User'), public.profiles.name),
    phone = COALESCE(EXCLUDED.phone, public.profiles.phone),
    gender = COALESCE(EXCLUDED.gender, public.profiles.gender),
    address = COALESCE(EXCLUDED.address, public.profiles.address),
    updated_at = now();

  INSERT INTO public.user_roles (user_id, role)
  SELECT NEW.id, 'user'::public.app_role
  WHERE NOT EXISTS (
    SELECT 1 FROM public.user_roles ur
    WHERE ur.user_id = NEW.id AND ur.role = 'user'::public.app_role
  );

  RETURN NEW;
END;
$function$;
