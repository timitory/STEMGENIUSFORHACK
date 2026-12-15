-- ============================================================================
-- Migration 004: Clinical Contributor Access (Tutors + Pro + Admin-Granted),
-- Strict Admin Verification Before Going Live, & Extra Clinical Library Examples
-- ============================================================================

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS clinical_contributor_enabled boolean NOT NULL DEFAULT false;

CREATE OR REPLACE FUNCTION public.is_clinical_admin(_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    _user_id IS NOT NULL AND (
      public.has_role(_user_id, 'admin'::app_role)
      OR public.has_role(_user_id, 'moderator'::app_role)
    );
$$;

CREATE OR REPLACE FUNCTION public.is_clinical_educator(_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    _user_id IS NOT NULL AND (
      public.is_clinical_admin(_user_id)
      OR public.has_role(_user_id, 'tutor'::app_role)
      OR EXISTS (
        SELECT 1 FROM public.tutor_profiles tp
        WHERE tp.user_id = _user_id AND tp.verification_status = 'verified'
      )
      OR EXISTS (
        SELECT 1 FROM public.profiles p
        WHERE p.id = _user_id AND (p.is_premium = true OR p.clinical_contributor_enabled = true)
      )
    );
$$;

CREATE OR REPLACE FUNCTION public.enforce_clinical_admin_verification()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
BEGIN
  IF v_uid IS NULL THEN
    RETURN NEW;
  END IF;

  IF NOT public.is_clinical_admin(v_uid) THEN
    IF NEW.is_published = true OR NEW.approval_status = 'approved' THEN
      RAISE EXCEPTION 'Only an Admin or Moderator can verify and publish Clinical Lab content live.';
    END IF;
    IF NEW.approval_status NOT IN ('draft', 'pending_review') THEN
      NEW.approval_status := 'pending_review';
    END IF;
    NEW.is_published := false;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_clinical_templates_admin_verify ON public.clinical_exam_templates;
CREATE TRIGGER trg_clinical_templates_admin_verify
  BEFORE INSERT OR UPDATE ON public.clinical_exam_templates
  FOR EACH ROW EXECUTE FUNCTION public.enforce_clinical_admin_verification();

DROP TRIGGER IF EXISTS trg_clinical_stations_admin_verify ON public.clinical_exam_stations;
CREATE TRIGGER trg_clinical_stations_admin_verify
  BEFORE INSERT OR UPDATE ON public.clinical_exam_stations
  FOR EACH ROW EXECUTE FUNCTION public.enforce_clinical_admin_verification();

DROP POLICY IF EXISTS "Only educators access clinical answer keys" ON public.clinical_station_answer_keys;
CREATE POLICY "Only educators access clinical answer keys"
  ON public.clinical_station_answer_keys FOR ALL
  TO authenticated
  USING (
    public.is_clinical_admin(auth.uid())
    OR EXISTS (
      SELECT 1 FROM public.clinical_exam_stations s
      WHERE s.id = station_id
        AND s.created_by = auth.uid()
        AND s.is_published = false
    )
  )
  WITH CHECK (
    public.is_clinical_admin(auth.uid())
    OR EXISTS (
      SELECT 1 FROM public.clinical_exam_stations s
      WHERE s.id = station_id
        AND s.created_by = auth.uid()
        AND s.is_published = false
    )
  );

CREATE OR REPLACE FUNCTION public.educator_override_station_grade(
  p_response_id uuid,
  p_new_score numeric,
  p_notes text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_resp public.clinical_station_responses%ROWTYPE;
BEGIN
  IF NOT public.is_clinical_admin(v_user_id) THEN
    RAISE EXCEPTION 'Admin or moderator privileges required to override examination scores';
  END IF;

  UPDATE public.clinical_station_responses
  SET
    educator_override_score = p_new_score,
    educator_override_notes = p_notes,
    score_awarded = p_new_score,
    grading_status = 'educator_overridden',
    updated_at = now()
  WHERE id = p_response_id
  RETURNING * INTO v_resp;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Response not found';
  END IF;

  INSERT INTO public.clinical_audit_logs (actor_id, action, entity_type, entity_id, details)
  VALUES (v_user_id, 'override_station_grade', 'clinical_station_responses', p_response_id,
          jsonb_build_object('new_score', p_new_score, 'notes', p_notes));

  RETURN to_jsonb(v_resp);
END;
$$;

DROP POLICY IF EXISTS "clinical_image_assets_select" ON public.clinical_image_assets;
CREATE POLICY "clinical_image_assets_select"
  ON public.clinical_image_assets FOR SELECT
  TO authenticated
  USING (
    uploaded_by = auth.uid()
    OR (visibility IN ('community_approved', 'institutional') AND approval_status = 'approved')
    OR public.is_clinical_admin(auth.uid())
  );

DROP POLICY IF EXISTS "clinical_image_assets_insert" ON public.clinical_image_assets;
CREATE POLICY "clinical_image_assets_insert"
  ON public.clinical_image_assets FOR INSERT
  TO authenticated
  WITH CHECK (
    uploaded_by = auth.uid()
    AND (
      public.is_clinical_admin(auth.uid())
      OR (
        visibility IN ('private', 'personal_practice', 'shared_review')
        AND approval_status IN ('private', 'pending_review')
      )
    )
  );

DROP POLICY IF EXISTS "clinical_image_assets_update" ON public.clinical_image_assets;
CREATE POLICY "clinical_image_assets_update"
  ON public.clinical_image_assets FOR UPDATE
  TO authenticated
  USING (uploaded_by = auth.uid() OR public.is_clinical_admin(auth.uid()))
  WITH CHECK (
    public.is_clinical_admin(auth.uid())
    OR (
      uploaded_by = auth.uid()
      AND visibility IN ('private', 'personal_practice', 'shared_review')
      AND approval_status IN ('private', 'pending_review')
    )
  );

DROP POLICY IF EXISTS "Published clinical templates readable" ON public.clinical_exam_templates;
CREATE POLICY "Published clinical templates readable"
  ON public.clinical_exam_templates FOR SELECT
  TO authenticated
  USING (
    (is_published = true AND approval_status = 'approved')
    OR created_by = auth.uid()
    OR public.is_clinical_admin(auth.uid())
  );

DROP POLICY IF EXISTS "Educators manage clinical templates" ON public.clinical_exam_templates;
CREATE POLICY "Educators manage clinical templates"
  ON public.clinical_exam_templates FOR ALL
  TO authenticated
  USING (
    public.is_clinical_admin(auth.uid())
    OR (public.is_clinical_educator(auth.uid()) AND created_by = auth.uid())
  )
  WITH CHECK (
    public.is_clinical_admin(auth.uid())
    OR (public.is_clinical_educator(auth.uid()) AND created_by = auth.uid())
  );

DROP POLICY IF EXISTS "Published clinical stations readable" ON public.clinical_exam_stations;
CREATE POLICY "Published clinical stations readable"
  ON public.clinical_exam_stations FOR SELECT
  TO authenticated
  USING (
    (is_published = true AND approval_status = 'approved')
    OR created_by = auth.uid()
    OR public.is_clinical_admin(auth.uid())
  );

DROP POLICY IF EXISTS "Educators manage clinical stations" ON public.clinical_exam_stations;
CREATE POLICY "Educators manage clinical stations"
  ON public.clinical_exam_stations FOR ALL
  TO authenticated
  USING (
    public.is_clinical_admin(auth.uid())
    OR (public.is_clinical_educator(auth.uid()) AND created_by = auth.uid())
  )
  WITH CHECK (
    public.is_clinical_admin(auth.uid())
    OR (public.is_clinical_educator(auth.uid()) AND created_by = auth.uid())
  );
