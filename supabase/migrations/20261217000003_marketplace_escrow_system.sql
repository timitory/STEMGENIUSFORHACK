-- ============================================================================
-- STEM GENIUS MARKETPLACE ESCROW PROTECTION ENGINE
-- Protects both Buyers & Sellers with held funds, automatic dispute freeze,
-- delivery confirmation release, inspection-window auto-release & Stripe refunds.
-- ============================================================================

INSERT INTO public.marketplace_settings (key, value) VALUES
  (
    'escrow_config',
    '{"enabled":true,"inspection_window_days":3,"apply_to_digital":false,"auto_release_on_buyer_confirm":true,"escrow_label":"STEM Genius Buyer & Seller Escrow"}'::jsonb
  )
ON CONFLICT (key) DO NOTHING;

ALTER TABLE public.marketplace_order_items
  ADD COLUMN IF NOT EXISTS escrow_status TEXT NOT NULL DEFAULT 'none' CHECK (
    escrow_status IN ('none', 'held', 'release_scheduled', 'released', 'frozen_dispute', 'refunded')
  ),
  ADD COLUMN IF NOT EXISTS escrow_held_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS escrow_release_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS escrow_released_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS escrow_refunded_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS stripe_refund_id TEXT;

CREATE INDEX IF NOT EXISTS idx_order_items_escrow
  ON public.marketplace_order_items(escrow_status, escrow_release_at);

CREATE TABLE IF NOT EXISTS public.marketplace_escrow_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_item_id UUID NOT NULL REFERENCES public.marketplace_order_items(id) ON DELETE CASCADE,
  order_id UUID NOT NULL REFERENCES public.marketplace_orders(id) ON DELETE CASCADE,
  actor_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  actor_role TEXT NOT NULL DEFAULT 'system',
  event_type TEXT NOT NULL CHECK (
    event_type IN ('funded', 'held', 'delivery_submitted', 'release_scheduled', 'released', 'frozen_dispute', 'unfrozen', 'refunded')
  ),
  amount NUMERIC(12,2) NOT NULL DEFAULT 0,
  notes TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_escrow_events_item ON public.marketplace_escrow_events(order_item_id, created_at ASC);

ALTER TABLE public.marketplace_escrow_events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Parties or admin view escrow events" ON public.marketplace_escrow_events;
CREATE POLICY "Parties or admin view escrow events"
  ON public.marketplace_escrow_events FOR SELECT TO authenticated
  USING (
    public.has_role(auth.uid(), 'admin'::public.app_role)
    OR EXISTS (
      SELECT 1 FROM public.marketplace_order_items oi
      WHERE oi.id = marketplace_escrow_events.order_item_id
        AND (oi.buyer_id = auth.uid() OR oi.seller_user_id = auth.uid())
    )
  );

-- Upgrade settlement RPC to track formal Escrow Hold vs Instant Digital Release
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
  v_apply_digital BOOLEAN := false;
BEGIN
  SELECT * INTO v_item FROM public.marketplace_order_items WHERE id = p_order_item_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN false;
  END IF;
  IF v_item.wallet_settled THEN
    RETURN true;
  END IF;

  SELECT COALESCE((value->>'apply_to_digital')::boolean, false) INTO v_apply_digital
  FROM public.marketplace_settings WHERE key = 'escrow_config';

  SELECT * INTO v_seller FROM public.seller_profiles WHERE user_id = v_item.seller_user_id;
  IF NOT FOUND THEN
    INSERT INTO public.seller_profiles (user_id, application_status, seller_type, email)
    SELECT id, 'approved', 'individual', NULL FROM auth.users WHERE id = v_item.seller_user_id
    ON CONFLICT (user_id) DO UPDATE SET updated_at = now()
    RETURNING * INTO v_seller;
  END IF;

  INSERT INTO public.seller_wallets (seller_id, user_id)
  VALUES (v_seller.id, v_item.seller_user_id)
  ON CONFLICT (user_id) DO NOTHING;

  v_is_instant := (v_item.fulfilment_type = 'digital') AND NOT v_apply_digital;
  v_ref := 'SALE-' || v_item.id::text;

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
    CASE WHEN v_is_instant THEN 'Instant digital sale: ' ELSE 'Escrow-protected sale (held until delivery): ' END || v_item.title_snapshot,
    jsonb_build_object('payment_reference', p_payment_reference, 'instant_release', v_is_instant, 'escrow_held', NOT v_is_instant)
  );

  UPDATE public.marketplace_order_items
  SET
    wallet_settled = true,
    seller_id = COALESCE(seller_id, v_seller.id),
    fulfilment_status = CASE WHEN v_item.fulfilment_type = 'digital' AND fulfilment_status = 'pending' THEN 'access_granted' ELSE fulfilment_status END,
    escrow_status = CASE WHEN v_is_instant THEN 'released' ELSE 'held' END,
    escrow_held_at = CASE WHEN v_is_instant THEN NULL ELSE now() END,
    escrow_released_at = CASE WHEN v_is_instant THEN now() ELSE NULL END,
    updated_at = now()
  WHERE id = v_item.id;

  INSERT INTO public.marketplace_escrow_events (
    order_item_id, order_id, actor_role, event_type, amount, notes, metadata
  ) VALUES (
    v_item.id,
    v_item.order_id,
    'system',
    CASE WHEN v_is_instant THEN 'released' ELSE 'held' END,
    v_item.seller_net_amount,
    CASE WHEN v_is_instant THEN 'Digital asset delivered; funds released to seller wallet.' ELSE 'Buyer payment verified via Stripe; funds secured in STEM Genius Escrow pending delivery.' END,
    jsonb_build_object('payment_reference', p_payment_reference)
  );

  IF v_item.variant_id IS NOT NULL THEN
    UPDATE public.product_variants
    SET stock_quantity = GREATEST(0, stock_quantity - v_item.quantity), updated_at = now()
    WHERE id = v_item.variant_id;
  ELSE
    UPDATE public.books
    SET stock_quantity = CASE WHEN requires_delivery OR stock_quantity > 0 THEN GREATEST(0, COALESCE(stock_quantity, 0) - v_item.quantity) ELSE stock_quantity END,
        downloads_count = CASE WHEN v_item.fulfilment_type = 'digital' THEN downloads_count + v_item.quantity ELSE downloads_count END
    WHERE id = v_item.product_id;
  END IF;

  RETURN true;
END;
$$;

-- Guarded Escrow Release RPC (never releases frozen disputes or refunded items)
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
  v_uid UUID := auth.uid();
  v_is_admin BOOLEAN := CASE WHEN v_uid IS NOT NULL THEN public.has_role(v_uid, 'admin'::public.app_role) ELSE true END;
BEGIN
  SELECT * INTO v_item FROM public.marketplace_order_items WHERE id = p_order_item_id FOR UPDATE;
  IF NOT FOUND OR NOT v_item.wallet_settled THEN
    RETURN false;
  END IF;

  IF v_uid IS NOT NULL AND v_uid <> v_item.buyer_id AND NOT v_is_admin THEN
    -- Sellers cannot self-release frozen or disputed escrow; they use inspection countdown or buyer confirmation
    IF v_uid <> v_item.seller_user_id THEN
      RAISE EXCEPTION 'Not authorized to release escrow';
    END IF;
    IF v_item.escrow_status IN ('held', 'frozen_dispute') THEN
      RAISE EXCEPTION 'Escrow funds require buyer confirmation or inspection window expiry before release';
    END IF;
    IF v_item.escrow_status = 'release_scheduled' AND v_item.escrow_release_at IS NOT NULL AND v_item.escrow_release_at > now() THEN
      RAISE EXCEPTION 'Escrow inspection window ends at %', v_item.escrow_release_at;
    END IF;
  END IF;

  IF v_item.escrow_status = 'frozen_dispute' AND NOT v_is_admin THEN
    RAISE EXCEPTION 'Escrow is frozen due to an open dispute and can only be released by an administrator';
  END IF;
  IF v_item.escrow_status = 'refunded' THEN
    RETURN false;
  END IF;

  v_ref := 'REL-' || v_item.id::text;
  IF EXISTS (SELECT 1 FROM public.seller_ledger_transactions WHERE reference = v_ref) THEN
    UPDATE public.marketplace_order_items
    SET escrow_status = 'released', escrow_released_at = COALESCE(escrow_released_at, now())
    WHERE id = v_item.id;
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
    'Escrow released to available balance: ' || v_item.title_snapshot
  );

  UPDATE public.marketplace_order_items
  SET
    escrow_status = 'released',
    escrow_released_at = now(),
    updated_at = now()
  WHERE id = v_item.id;

  INSERT INTO public.marketplace_escrow_events (
    order_item_id, order_id, actor_id, actor_role, event_type, amount, notes
  ) VALUES (
    v_item.id, v_item.order_id, v_uid,
    CASE WHEN v_is_admin THEN 'admin' WHEN v_uid = v_item.buyer_id THEN 'buyer' ELSE 'system' END,
    'released',
    v_item.seller_net_amount,
    'Escrow funds released cleanly to seller available balance.'
  );

  RETURN true;
END;
$$;

-- Schedule escrow countdown when seller dispatches/completes fulfilment
CREATE OR REPLACE FUNCTION public.schedule_order_escrow_release(p_order_item_id UUID)
RETURNS TIMESTAMPTZ
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_item RECORD;
  v_days INTEGER := 3;
  v_release_at TIMESTAMPTZ;
  v_uid UUID := auth.uid();
BEGIN
  SELECT * INTO v_item FROM public.marketplace_order_items WHERE id = p_order_item_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;
  IF v_uid IS NOT NULL AND v_uid <> v_item.seller_user_id AND NOT public.has_role(v_uid, 'admin'::public.app_role) THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;
  IF v_item.escrow_status <> 'held' THEN
    RETURN v_item.escrow_release_at;
  END IF;

  SELECT COALESCE((value->>'inspection_window_days')::integer, 3) INTO v_days
  FROM public.marketplace_settings WHERE key = 'escrow_config';

  v_release_at := now() + make_interval(days => GREATEST(1, v_days));

  UPDATE public.marketplace_order_items
  SET
    escrow_status = 'release_scheduled',
    escrow_release_at = v_release_at,
    updated_at = now()
  WHERE id = v_item.id;

  INSERT INTO public.marketplace_escrow_events (
    order_item_id, order_id, actor_id, actor_role, event_type, amount, notes
  ) VALUES (
    v_item.id, v_item.order_id, v_uid, 'seller', 'release_scheduled', v_item.seller_net_amount,
    'Seller marked order fulfilled; auto-release scheduled after ' || v_days || '-day buyer inspection window.'
  );

  RETURN v_release_at;
END;
$$;

-- Buyer confirms delivery/service -> releases Escrow immediately
CREATE OR REPLACE FUNCTION public.buyer_confirm_order_escrow(p_order_item_id UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_item RECORD;
  v_uid UUID := auth.uid();
  v_released BOOLEAN;
BEGIN
  SELECT * INTO v_item FROM public.marketplace_order_items WHERE id = p_order_item_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order item not found';
  END IF;
  IF v_uid IS NULL OR (v_uid <> v_item.buyer_id AND NOT public.has_role(v_uid, 'admin'::public.app_role)) THEN
    RAISE EXCEPTION 'Only the buyer can confirm receipt';
  END IF;

  UPDATE public.marketplace_order_items
  SET
    fulfilment_status = CASE WHEN fulfilment_type = 'physical' THEN 'delivered' ELSE 'completed' END,
    delivered_at = COALESCE(delivered_at, now()),
    updated_at = now()
  WHERE id = v_item.id;

  IF v_item.legacy_purchase_id IS NOT NULL THEN
    UPDATE public.book_purchases
    SET delivery_status = 'delivered'
    WHERE id = v_item.legacy_purchase_id;
  END IF;

  v_released := public.release_pending_order_earnings(v_item.id);
  RETURN v_released;
END;
$$;

-- Admin Refund Escrow Settlement RPC (called after real Stripe Refund)
CREATE OR REPLACE FUNCTION public.admin_refund_escrow_item(
  p_order_item_id UUID,
  p_stripe_refund_id TEXT DEFAULT NULL,
  p_notes TEXT DEFAULT NULL
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_item RECORD;
  v_seller RECORD;
  v_wallet RECORD;
  v_uid UUID := auth.uid();
  v_ref TEXT;
BEGIN
  IF v_uid IS NOT NULL AND NOT public.has_role(v_uid, 'admin'::public.app_role) THEN
    RAISE EXCEPTION 'Admin privileges required';
  END IF;

  SELECT * INTO v_item FROM public.marketplace_order_items WHERE id = p_order_item_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order item not found';
  END IF;
  IF v_item.escrow_status = 'refunded' THEN
    RETURN true;
  END IF;

  SELECT * INTO v_seller FROM public.seller_profiles WHERE user_id = v_item.seller_user_id;
  SELECT * INTO v_wallet FROM public.seller_wallets WHERE user_id = v_item.seller_user_id FOR UPDATE;

  IF FOUND AND v_item.wallet_settled THEN
    IF v_wallet.pending_balance >= v_item.seller_net_amount THEN
      UPDATE public.seller_wallets
      SET
        pending_balance = pending_balance - v_item.seller_net_amount,
        total_refunded = total_refunded + v_item.line_total,
        updated_at = now()
      WHERE id = v_wallet.id;
    ELSE
      UPDATE public.seller_wallets
      SET
        pending_balance = GREATEST(0, pending_balance - v_item.seller_net_amount),
        available_balance = GREATEST(0, available_balance - GREATEST(0, v_item.seller_net_amount - pending_balance)),
        total_refunded = total_refunded + v_item.line_total,
        updated_at = now()
      WHERE id = v_wallet.id;
    END IF;

    v_ref := 'RFND-' || v_item.id::text;
    INSERT INTO public.seller_ledger_transactions (
      seller_id, user_id, order_item_id, transaction_type, direction,
      gross_amount, fee_amount, net_amount, balance_after, reference, description, metadata
    ) VALUES (
      v_seller.id, v_item.seller_user_id, v_item.id, 'refund_debit', 'debit',
      v_item.line_total, 0, v_item.seller_net_amount,
      (SELECT available_balance FROM public.seller_wallets WHERE id = v_wallet.id),
      v_ref,
      'Buyer escrow refund: ' || COALESCE(p_notes, v_item.title_snapshot),
      jsonb_build_object('stripe_refund_id', p_stripe_refund_id)
    ) ON CONFLICT (reference) DO NOTHING;
  END IF;

  UPDATE public.marketplace_order_items
  SET
    escrow_status = 'refunded',
    fulfilment_status = 'refunded',
    escrow_refunded_at = now(),
    stripe_refund_id = COALESCE(p_stripe_refund_id, stripe_refund_id),
    updated_at = now()
  WHERE id = v_item.id;

  UPDATE public.marketplace_orders
  SET
    payment_status = CASE
      WHEN EXISTS (
        SELECT 1 FROM public.marketplace_order_items oi
        WHERE oi.order_id = v_item.order_id AND oi.escrow_status <> 'refunded'
      ) THEN 'partially_refunded'
      ELSE 'refunded'
    END,
    updated_at = now()
  WHERE id = v_item.order_id;

  INSERT INTO public.marketplace_escrow_events (
    order_item_id, order_id, actor_id, actor_role, event_type, amount, notes, metadata
  ) VALUES (
    v_item.id, v_item.order_id, v_uid, 'admin', 'refunded', v_item.line_total,
    COALESCE(p_notes, 'Escrow refunded to buyer.'),
    jsonb_build_object('stripe_refund_id', p_stripe_refund_id)
  );

  RETURN true;
END;
$$;

-- Sweep & auto-release any order items whose inspection window elapsed without dispute
CREATE OR REPLACE FUNCTION public.process_due_escrow_releases()
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_count INTEGER := 0;
  r RECORD;
BEGIN
  FOR r IN (
    SELECT oi.id
    FROM public.marketplace_order_items oi
    WHERE oi.escrow_status = 'release_scheduled'
      AND oi.escrow_release_at IS NOT NULL
      AND oi.escrow_release_at <= now()
      AND NOT EXISTS (
        SELECT 1 FROM public.marketplace_disputes d
        WHERE (d.order_item_id = oi.id OR d.order_id = oi.order_id)
          AND d.status IN ('open', 'under_review', 'awaiting_seller', 'awaiting_buyer', 'escalated')
      )
  ) LOOP
    IF public.release_pending_order_earnings(r.id) THEN
      v_count := v_count + 1;
    END IF;
  END LOOP;
  RETURN v_count;
END;
$$;

-- Automatically freeze escrow whenever a dispute is opened on an order
CREATE OR REPLACE FUNCTION public.auto_freeze_escrow_on_dispute()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN (
    SELECT * FROM public.marketplace_order_items oi
    WHERE (
      (NEW.order_item_id IS NOT NULL AND oi.id = NEW.order_item_id)
      OR (NEW.order_id IS NOT NULL AND oi.order_id = NEW.order_id)
    )
    AND oi.escrow_status IN ('held', 'release_scheduled')
  ) LOOP
    UPDATE public.marketplace_order_items
    SET escrow_status = 'frozen_dispute', updated_at = now()
    WHERE id = r.id;

    INSERT INTO public.marketplace_escrow_events (
      order_item_id, order_id, actor_id, actor_role, event_type, amount, notes
    ) VALUES (
      r.id, r.order_id, NEW.reporter_id, NEW.reporter_role, 'frozen_dispute', r.seller_net_amount,
      'Escrow automatically frozen pending dispute case ' || NEW.case_number
    );
  END LOOP;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_auto_freeze_escrow_on_dispute ON public.marketplace_disputes;
CREATE TRIGGER trg_auto_freeze_escrow_on_dispute
AFTER INSERT ON public.marketplace_disputes
FOR EACH ROW EXECUTE FUNCTION public.auto_freeze_escrow_on_dispute();

-- Backfill existing pending order items cleanly into escrow 'held'
UPDATE public.marketplace_order_items
SET
  escrow_status = CASE
    WHEN wallet_settled AND fulfilment_type <> 'digital' AND fulfilment_status NOT IN ('delivered', 'completed', 'refunded') THEN 'held'
    WHEN wallet_settled AND (fulfilment_type = 'digital' OR fulfilment_status IN ('delivered', 'completed')) THEN 'released'
    ELSE escrow_status
  END,
  escrow_held_at = CASE WHEN wallet_settled AND fulfilment_type <> 'digital' AND escrow_held_at IS NULL THEN created_at ELSE escrow_held_at END
WHERE escrow_status = 'none' AND wallet_settled = true;

NOTIFY pgrst, 'reload schema';
