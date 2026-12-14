-- ============================================================================
-- STEM GENIUS CLINICAL & PRACTICAL LAB: ANATOMY & IMAGE ENHANCEMENT UPGRADE
-- Stage 1-6 Schema, RLS Governance, OSCE Image Reveals, Multi-Pin Stations
-- ============================================================================

-- 1. Z-Anatomy 3D Model Asset Registry
CREATE TABLE IF NOT EXISTS public.clinical_anatomy_assets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  asset_key text NOT NULL UNIQUE,
  name text NOT NULL,
  anatomical_system text NOT NULL,
  anatomical_region text NOT NULL DEFAULT 'whole_body',
  description text,
  glb_url text NOT NULL,
  fallback_glb_urls jsonb NOT NULL DEFAULT '[]'::jsonb,
  file_size_bytes bigint,
  mesh_count integer,
  layer_order integer NOT NULL DEFAULT 5,
  layer_name text NOT NULL DEFAULT 'Anatomical System',
  camera_target jsonb NOT NULL DEFAULT '[0, 0.9, 0]'::jsonb,
  camera_position jsonb NOT NULL DEFAULT '[0, 1.0, 2.2]'::jsonb,
  structure_keywords jsonb NOT NULL DEFAULT '[]'::jsonb,
  supported_features jsonb NOT NULL DEFAULT '{"rotate":true,"zoom":true,"pan":true,"select":true,"hide":true,"isolate":true,"transparency":true,"dissection":true,"xray":true}'::jsonb,
  source_name text NOT NULL,
  source_url text NOT NULL,
  license_name text NOT NULL,
  license_url text NOT NULL,
  attribution_text text NOT NULL,
  availability_status text NOT NULL DEFAULT 'available'
    CHECK (availability_status IN ('available', 'cached', 'maintenance', 'unavailable')),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.clinical_anatomy_assets ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "clinical_anatomy_assets_read" ON public.clinical_anatomy_assets;
CREATE POLICY "clinical_anatomy_assets_read"
  ON public.clinical_anatomy_assets FOR SELECT
  TO authenticated
  USING (is_active = true OR public.is_clinical_educator(auth.uid()));

DROP POLICY IF EXISTS "clinical_anatomy_assets_educator_write" ON public.clinical_anatomy_assets;
CREATE POLICY "clinical_anatomy_assets_educator_write"
  ON public.clinical_anatomy_assets FOR ALL
  TO authenticated
  USING (public.is_clinical_educator(auth.uid()))
  WITH CHECK (public.is_clinical_educator(auth.uid()));

-- 2. Universal Clinical & Anatomical Image Assets with Copyright & Privacy Governance
CREATE TABLE IF NOT EXISTS public.clinical_image_assets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL,
  description text,
  modality text NOT NULL CHECK (modality IN (
    'cadaveric_dissection', 'specimen_photo', 'gross_anatomy', 'histology', 'pathology',
    'radiology_cxr', 'radiology_ct', 'radiology_mri', 'radiology_ultrasound', 'radiology_axr',
    'ecg', 'clinical_photo', 'dermatology', 'ophthalmology', 'lab_result', 'diagram', 'other'
  )),
  anatomical_region text DEFAULT 'Other',
  anatomical_topic text,
  linked_model_key text,
  source_type text NOT NULL CHECK (source_type IN (
    'file_upload', 'camera_capture', 'university_library', 'institutional_collection', 'external_url'
  )),
  external_source_url text,
  storage_bucket text NOT NULL DEFAULT 'clinical-lab-media',
  storage_path text,
  thumbnail_path text,
  original_filename text,
  mime_type text,
  width integer,
  height integer,
  file_size_bytes bigint,
  is_labelled boolean NOT NULL DEFAULT false,
  -- Non-secret pin coordinates (x, y normalized 0..100, label A/B/C, public caption for labelled study view)
  annotations jsonb NOT NULL DEFAULT '[]'::jsonb,
  -- Copyright, Licence & Patient Privacy Governance
  copyright_owner text,
  license_type text NOT NULL DEFAULT 'private_study' CHECK (license_type IN (
    'private_study', 'cc_by_4', 'cc_by_sa_4', 'cc0_public_domain',
    'institutional_licensed', 'educational_fair_use_pending', 'copyrighted_permission_granted'
  )),
  attribution_text text,
  permission_status text NOT NULL DEFAULT 'private_only' CHECK (permission_status IN (
    'private_only', 'permission_declared', 'verified_institutional', 'open_license', 'rejected'
  )),
  intended_use text NOT NULL DEFAULT 'personal_study' CHECK (intended_use IN (
    'personal_study', 'personal_steeplechase', 'shared_collection', 'institutional_exam', 'community_publication'
  )),
  redistribution_permitted boolean NOT NULL DEFAULT false,
  privacy_confirmed boolean NOT NULL DEFAULT false,
  metadata_stripped boolean NOT NULL DEFAULT false,
  visibility text NOT NULL DEFAULT 'private' CHECK (visibility IN (
    'private', 'personal_practice', 'shared_review', 'institutional', 'community_approved'
  )),
  approval_status text NOT NULL DEFAULT 'private' CHECK (approval_status IN (
    'private', 'pending_review', 'approved', 'rejected'
  )),
  reviewed_by uuid,
  reviewed_at timestamptz,
  review_notes text,
  ai_analysis_draft jsonb,
  uploaded_by uuid NOT NULL DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_clinical_image_assets_owner ON public.clinical_image_assets(uploaded_by);
CREATE INDEX IF NOT EXISTS idx_clinical_image_assets_visibility ON public.clinical_image_assets(visibility, approval_status);
CREATE INDEX IF NOT EXISTS idx_clinical_image_assets_topic ON public.clinical_image_assets(anatomical_region, anatomical_topic, modality);

ALTER TABLE public.clinical_image_assets ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "clinical_image_assets_select" ON public.clinical_image_assets;
CREATE POLICY "clinical_image_assets_select"
  ON public.clinical_image_assets FOR SELECT
  TO authenticated
  USING (
    uploaded_by = auth.uid()
    OR (visibility IN ('community_approved', 'institutional') AND approval_status = 'approved')
    OR public.is_clinical_educator(auth.uid())
  );

DROP POLICY IF EXISTS "clinical_image_assets_insert" ON public.clinical_image_assets;
CREATE POLICY "clinical_image_assets_insert"
  ON public.clinical_image_assets FOR INSERT
  TO authenticated
  WITH CHECK (
    uploaded_by = auth.uid()
    AND (
      public.is_clinical_educator(auth.uid())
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
  USING (
    uploaded_by = auth.uid() OR public.is_clinical_educator(auth.uid())
  )
  WITH CHECK (
    public.is_clinical_educator(auth.uid())
    OR (
      uploaded_by = auth.uid()
      AND visibility IN ('private', 'personal_practice', 'shared_review')
      AND approval_status IN ('private', 'pending_review')
    )
  );

DROP POLICY IF EXISTS "clinical_image_assets_delete" ON public.clinical_image_assets;
CREATE POLICY "clinical_image_assets_delete"
  ON public.clinical_image_assets FOR DELETE
  TO authenticated
  USING (uploaded_by = auth.uid() OR public.is_clinical_educator(auth.uid()));

-- 3. Extend clinical_station_media with image asset link, OSCE reveal workflows & crop/rotate metadata
ALTER TABLE public.clinical_station_media
  ADD COLUMN IF NOT EXISTS image_asset_id uuid REFERENCES public.clinical_image_assets(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS media_category text NOT NULL DEFAULT 'general',
  ADD COLUMN IF NOT EXISTS reveal_timing text NOT NULL DEFAULT 'immediate'
    CHECK (reveal_timing IN ('immediate', 'on_request', 'examiner_controlled')),
  ADD COLUMN IF NOT EXISTS reveal_trigger_keywords jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS reveal_label text,
  ADD COLUMN IF NOT EXISTS crop_rect jsonb,
  ADD COLUMN IF NOT EXISTS display_metadata jsonb NOT NULL DEFAULT '{}'::jsonb;

-- Tighten clinical_station_media direct SELECT RLS so unrevealed OSCE investigation media are protected!
DROP POLICY IF EXISTS "clinical_station_media_read" ON public.clinical_station_media;
CREATE POLICY "clinical_station_media_read"
  ON public.clinical_station_media FOR SELECT
  TO authenticated
  USING (
    public.is_clinical_educator(auth.uid())
    OR (
      EXISTS (
        SELECT 1 FROM public.clinical_exam_stations s
        WHERE s.id = station_id
          AND (
            (s.is_published = true AND s.approval_status = 'approved')
            OR s.created_by = auth.uid()
          )
      )
      AND (
        reveal_timing = 'immediate'
        OR EXISTS (
          SELECT 1 FROM public.clinical_station_responses r
          WHERE r.station_id = clinical_station_media.station_id
            AND r.user_id = auth.uid()
            AND (
              r.revealed_media_ids ? clinical_station_media.id::text
              OR EXISTS (
                SELECT 1 FROM public.clinical_exam_attempts a
                WHERE a.id = r.attempt_id AND a.status IN ('completed', 'expired')
              )
            )
        )
      )
    )
  );

-- 4. Multi-question & Pin support on stations / answer keys / responses
ALTER TABLE public.clinical_exam_stations
  ADD COLUMN IF NOT EXISTS sub_questions jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS linked_image_asset_id uuid REFERENCES public.clinical_image_assets(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS anatomy_asset_key text;

ALTER TABLE public.clinical_station_answer_keys
  ADD COLUMN IF NOT EXISTS sub_answers jsonb NOT NULL DEFAULT '[]'::jsonb;

ALTER TABLE public.clinical_station_responses
  ADD COLUMN IF NOT EXISTS revealed_media_ids jsonb NOT NULL DEFAULT '[]'::jsonb;

-- 5. Seed Z-Anatomy 3D Model Catalog (authentic GLB assets under CC BY-SA 4.0)
INSERT INTO public.clinical_anatomy_assets (
  asset_key, name, anatomical_system, anatomical_region, description,
  glb_url, file_size_bytes, mesh_count, layer_order, layer_name,
  camera_target, camera_position, structure_keywords,
  source_name, source_url, license_name, license_url, attribution_text
) VALUES
(
  'z_anatomy_cardiovascular',
  'Z-Anatomy: Cardiovascular System',
  'cardiovascular',
  'whole_body',
  'Complete human heart, coronary arteries, aortic arch, great vessels, systemic arterial trees, and venous tributaries exported from Z-Anatomy.',
  'https://huggingface.co/datasets/suhailmalik/kitabux-anatomy-3d/resolve/main/cardiovascular.glb',
  5826368, 443, 4, 'Cardiovascular Vessels & Heart',
  '[0, 1.15, 0]'::jsonb, '[0, 1.25, 0.95]'::jsonb,
  '["heart","coronary","aorta","vena cava","carotid","subclavian","femoral artery","brachial artery"]'::jsonb,
  'Z-Anatomy (derived from BodyParts3D © DBCLS)',
  'https://github.com/Z-Anatomy/Models-of-human-anatomy',
  'CC BY-SA 4.0',
  'https://creativecommons.org/licenses/by-sa/4.0/',
  'Z-Anatomy — The libre 3D atlas of anatomy (CC BY-SA 4.0), based on BodyParts3D © DBCLS (CC BY-SA 2.1 JP / CC BY 4.0).'
),
(
  'z_anatomy_organs',
  'Z-Anatomy: Visceral Organs & Peritoneum',
  'visceral',
  'abdomen',
  'Thoracic, abdominal, and pelvic viscera including lungs, GI tract, hepatobiliary tree, kidneys, spleen, omenta, and mesentery.',
  'https://huggingface.co/datasets/suhailmalik/kitabux-anatomy-3d/resolve/main/organs.glb',
  841008, 104, 5, 'Internal Viscera',
  '[0, 1.08, 0]'::jsonb, '[0, 1.15, 0.85]'::jsonb,
  '["stomach","liver","colon","omentum","kidney","lung","trachea","spleen","pancreas","duodenum"]'::jsonb,
  'Z-Anatomy (derived from BodyParts3D © DBCLS)',
  'https://github.com/Z-Anatomy/Models-of-human-anatomy',
  'CC BY-SA 4.0',
  'https://creativecommons.org/licenses/by-sa/4.0/',
  'Z-Anatomy — The libre 3D atlas of anatomy (CC BY-SA 4.0), based on BodyParts3D © DBCLS.'
),
(
  'z_anatomy_skeleton',
  'Z-Anatomy: Human Skeleton',
  'skeletal',
  'whole_body',
  'Detailed cranium, auditory ossicles, vertebral column, thoracic cage, shoulder and pelvic girdles, upper and lower limb bones.',
  'https://huggingface.co/datasets/suhailmalik/kitabux-anatomy-3d/resolve/main/skeleton.glb',
  7751484, 160, 8, 'Deepest Layer: Bones',
  '[0, 0.95, 0]'::jsonb, '[0, 1.05, 1.85]'::jsonb,
  '["cranium","clavicle","scapula","humerus","radius","ulna","femur","tibia","vertebra","rib","pelvis"]'::jsonb,
  'Z-Anatomy (derived from BodyParts3D © DBCLS)',
  'https://github.com/Z-Anatomy/Models-of-human-anatomy',
  'CC BY-SA 4.0',
  'https://creativecommons.org/licenses/by-sa/4.0/',
  'Z-Anatomy — The libre 3D atlas of anatomy (CC BY-SA 4.0), based on BodyParts3D © DBCLS.'
),
(
  'z_anatomy_nervous',
  'Z-Anatomy: Nervous System & Brain',
  'nervous',
  'head_neck',
  'Cerebral cortex, brainstem nuclei, ventricular system, spinal cord, brachial and lumbosacral plexuses, cranial and peripheral nerves.',
  'https://huggingface.co/datasets/suhailmalik/kitabux-anatomy-3d/resolve/main/nervous.glb',
  3159880, 319, 6, 'Central & Peripheral Nerves',
  '[0, 1.25, 0]'::jsonb, '[0, 1.35, 1.15]'::jsonb,
  '["brain","medulla","ventricle","spinal cord","brachial plexus","median nerve","ulnar nerve","sciatic nerve","vagus"]'::jsonb,
  'Z-Anatomy (Brain for Blender CC BY-SA 3.0; Cranial Nerves Univ. Dundee CC BY 4.0)',
  'https://github.com/Z-Anatomy/Models-of-human-anatomy',
  'CC BY-SA 4.0',
  'https://creativecommons.org/licenses/by-sa/4.0/',
  'Z-Anatomy (CC BY-SA 4.0) incorporating Brain for Blender (Anderson M. Winkler, CC BY-SA 3.0) & Cranial Nerves (Univ. of Dundee, CC BY 4.0).'
),
(
  'z_anatomy_joints',
  'Z-Anatomy: Joints & Ligaments',
  'joints',
  'whole_body',
  'Articular capsules, cruciate and collateral ligaments, interosseous membranes, vertebral discs, and symphyses.',
  'https://huggingface.co/datasets/suhailmalik/kitabux-anatomy-3d/resolve/main/joints.glb',
  2954820, 234, 7, 'Articulations & Ligaments',
  '[0, 0.9, 0]'::jsonb, '[0, 1.0, 1.5]'::jsonb,
  '["ligament","capsule","meniscus","interosseous membrane","symphysis","joint"]'::jsonb,
  'Z-Anatomy (derived from BodyParts3D © DBCLS)',
  'https://github.com/Z-Anatomy/Models-of-human-anatomy',
  'CC BY-SA 4.0',
  'https://creativecommons.org/licenses/by-sa/4.0/',
  'Z-Anatomy — The libre 3D atlas of anatomy (CC BY-SA 4.0), based on BodyParts3D © DBCLS.'
),
(
  'z_anatomy_lymphoid',
  'Z-Anatomy: Lymphatic System',
  'lymphoid',
  'whole_body',
  'Thymus, thoracic duct, axillary/inguinal/aortic lymph node chains, and lymphatic trunks.',
  'https://huggingface.co/datasets/suhailmalik/kitabux-anatomy-3d/resolve/main/lymphoid.glb',
  2323136, 106, 4, 'Lymphatics & Nodes',
  '[0, 1.15, 0]'::jsonb, '[0, 1.2, 1.1]'::jsonb,
  '["thymus","lymph node","thoracic duct","aortic nodes","cisterna chyli"]'::jsonb,
  'Z-Anatomy (derived from BodyParts3D © DBCLS)',
  'https://github.com/Z-Anatomy/Models-of-human-anatomy',
  'CC BY-SA 4.0',
  'https://creativecommons.org/licenses/by-sa/4.0/',
  'Z-Anatomy — The libre 3D atlas of anatomy (CC BY-SA 4.0), based on BodyParts3D © DBCLS.'
),
(
  'z_anatomy_insertions',
  'Z-Anatomy: Muscle Origins & Insertions',
  'insertions',
  'whole_body',
  'Colour-coded bony origin (.o) and insertion (.e) attachment footprints mapped across the human skeleton.',
  'https://huggingface.co/datasets/suhailmalik/kitabux-anatomy-3d/resolve/main/muscular_insertions.glb',
  1498956, 364, 3, 'Muscle Attachments',
  '[0, 0.95, 0]'::jsonb, '[0, 1.05, 1.7]'::jsonb,
  '["origin","insertion","deltoid","biceps","pectoralis","gastrocnemius","rotator cuff"]'::jsonb,
  'Z-Anatomy (derived from BodyParts3D © DBCLS)',
  'https://github.com/Z-Anatomy/Models-of-human-anatomy',
  'CC BY-SA 4.0',
  'https://creativecommons.org/licenses/by-sa/4.0/',
  'Z-Anatomy — The libre 3D atlas of anatomy (CC BY-SA 4.0), based on BodyParts3D © DBCLS.'
),
(
  'z_anatomy_regions',
  'Z-Anatomy: Surface Regions & Integument',
  'regions',
  'whole_body',
  'Anatomical surface regions, triangles, fascial planes, and external landmarks for progressive superficial-to-deep dissection.',
  'https://huggingface.co/datasets/suhailmalik/kitabux-anatomy-3d/resolve/main/regions.glb',
  404392, 129, 1, 'Superficial Layer: Surface & Regions',
  '[0, 0.95, 0]'::jsonb, '[0, 1.05, 1.8]'::jsonb,
  '["epigastric","femoral triangle","cubital fossa","popliteal","deltoid region"]'::jsonb,
  'Z-Anatomy (derived from BodyParts3D © DBCLS)',
  'https://github.com/Z-Anatomy/Models-of-human-anatomy',
  'CC BY-SA 4.0',
  'https://creativecommons.org/licenses/by-sa/4.0/',
  'Z-Anatomy — The libre 3D atlas of anatomy (CC BY-SA 4.0), based on BodyParts3D © DBCLS.'
),
(
  'z_anatomy_muscles',
  'Z-Anatomy: Full Muscular System (High Detail)',
  'muscular',
  'whole_body',
  'Full superficial and deep skeletal musculature (22.4 MB high-detail GLB, loaded on demand).',
  'https://huggingface.co/datasets/suhailmalik/kitabux-anatomy-3d/resolve/main/full_muscles.glb',
  22388736, NULL, 2, 'Superficial & Deep Muscles',
  '[0, 0.95, 0]'::jsonb, '[0, 1.05, 1.8]'::jsonb,
  '["biceps brachii","triceps","deltoid","pectoralis","rectus abdominis","quadriceps","hamstring"]'::jsonb,
  'Z-Anatomy (derived from BodyParts3D © DBCLS)',
  'https://github.com/Z-Anatomy/Models-of-human-anatomy',
  'CC BY-SA 4.0',
  'https://creativecommons.org/licenses/by-sa/4.0/',
  'Z-Anatomy — The libre 3D atlas of anatomy (CC BY-SA 4.0), based on BodyParts3D © DBCLS.'
)
ON CONFLICT (asset_key) DO UPDATE SET
  name = EXCLUDED.name,
  glb_url = EXCLUDED.glb_url,
  file_size_bytes = EXCLUDED.file_size_bytes,
  mesh_count = COALESCE(EXCLUDED.mesh_count, clinical_anatomy_assets.mesh_count),
  layer_order = EXCLUDED.layer_order,
  layer_name = EXCLUDED.layer_name,
  attribution_text = EXCLUDED.attribution_text;

-- 6. RPCs: Sanitized stations with OSCE reveal gating + multi-pin sub_questions + sub_answers grading
DROP FUNCTION IF EXISTS public.get_sanitized_clinical_stations(uuid[]);

CREATE OR REPLACE FUNCTION public.get_sanitized_clinical_stations(
  p_station_ids uuid[],
  p_attempt_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', s.id,
        'template_id', s.template_id,
        'station_order', s.station_order,
        'station_type', s.station_type,
        'title', s.title,
        'subject', s.subject,
        'topic', s.topic,
        'subtopic', s.subtopic,
        'difficulty', s.difficulty,
        'duration_seconds', s.duration_seconds,
        'candidate_instructions', s.candidate_instructions,
        'question_prompt', s.question_prompt,
        'question_format', s.question_format,
        'options', s.options,
        'pins_or_hotspots', s.pins_or_hotspots,
        'sub_questions', COALESCE(s.sub_questions, '[]'::jsonb),
        'linked_image_asset_id', s.linked_image_asset_id,
        'anatomy_model_key', s.anatomy_model_key,
        'anatomy_asset_key', s.anatomy_asset_key,
        'clinical_data', s.clinical_data,
        'max_marks', s.max_marks,
        -- Visible media (filtered by OSCE reveal timing unless already revealed or post-attempt or educator)
        'media', COALESCE((
          SELECT jsonb_agg(
            jsonb_build_object(
              'id', m.id,
              'image_asset_id', m.image_asset_id,
              'media_type', m.media_type,
              'media_category', m.media_category,
              'title', m.title,
              'caption', m.caption,
              'public_url', m.public_url,
              'storage_path', m.storage_path,
              'angle_label', m.angle_label,
              'annotations', m.annotations,
              'reveal_timing', m.reveal_timing,
              'reveal_label', m.reveal_label,
              'crop_rect', m.crop_rect,
              'display_metadata', m.display_metadata
            ) ORDER BY m.display_order
          )
          FROM public.clinical_station_media m
          WHERE m.station_id = s.id
            AND (
              m.reveal_timing = 'immediate'
              OR public.is_clinical_educator(auth.uid())
              OR (
                p_attempt_id IS NOT NULL
                AND EXISTS (
                  SELECT 1 FROM public.clinical_exam_attempts a
                  WHERE a.id = p_attempt_id
                    AND a.user_id = auth.uid()
                    AND (
                      a.status IN ('completed', 'expired')
                      OR EXISTS (
                        SELECT 1 FROM public.clinical_station_responses r
                        WHERE r.attempt_id = p_attempt_id
                          AND r.station_id = s.id
                          AND r.revealed_media_ids ? m.id::text
                      )
                    )
                )
              )
            )
        ), '[]'::jsonb),
        -- Redacted triggers for unrevealed Workflow B/C OSCE images (never leaks URL/storage_path)
        'pending_media_triggers', COALESCE((
          SELECT jsonb_agg(
            jsonb_build_object(
              'id', m.id,
              'media_category', m.media_category,
              'reveal_timing', m.reveal_timing,
              'reveal_label', COALESCE(NULLIF(m.reveal_label, ''), m.title)
            ) ORDER BY m.display_order
          )
          FROM public.clinical_station_media m
          WHERE m.station_id = s.id
            AND m.reveal_timing <> 'immediate'
            AND NOT public.is_clinical_educator(auth.uid())
            AND NOT (
              p_attempt_id IS NOT NULL
              AND EXISTS (
                SELECT 1 FROM public.clinical_exam_attempts a
                WHERE a.id = p_attempt_id
                  AND a.user_id = auth.uid()
                  AND (
                    a.status IN ('completed', 'expired')
                    OR EXISTS (
                      SELECT 1 FROM public.clinical_station_responses r
                      WHERE r.attempt_id = p_attempt_id
                        AND r.station_id = s.id
                        AND r.revealed_media_ids ? m.id::text
                    )
                  )
              )
            )
        ), '[]'::jsonb),
        'patient_header', (
          SELECT jsonb_build_object(
            'patient_name', p.patient_name,
            'age', p.age,
            'gender', p.gender,
            'occupation', p.occupation,
            'presenting_complaint', p.presenting_complaint,
            'personality', p.personality,
            'voice_id', p.voice_id,
            'opening_statement', p.opening_statement
          )
          FROM public.clinical_patient_profiles p
          WHERE p.station_id = s.id
        ),
        'case_header', (
          SELECT jsonb_build_object(
            'patient_summary', c.patient_summary,
            'vitals', c.vitals,
            'available_investigations', COALESCE((
              SELECT jsonb_agg(
                jsonb_build_object(
                  'id', inv->>'id',
                  'name', inv->>'name',
                  'category', inv->>'category',
                  'cost_label', inv->>'cost_label'
                )
              )
              FROM jsonb_array_elements(c.available_investigations) inv
            ), '[]'::jsonb),
            'differential_options', c.differential_options
          )
          FROM public.clinical_case_scenarios c
          WHERE c.station_id = s.id
        ),
        'rubric_summary', COALESCE((
          SELECT jsonb_agg(
            jsonb_build_object(
              'id', r.id,
              'category', r.category,
              'criterion_text', r.criterion_text,
              'max_marks', r.max_marks,
              'is_critical_safety', r.is_critical_safety
            ) ORDER BY r.display_order
          )
          FROM public.clinical_assessment_rubrics r
          WHERE r.station_id = s.id
        ), '[]'::jsonb)
      )
      ORDER BY array_position(p_station_ids, s.id)
    ),
    '[]'::jsonb
  )
  FROM public.clinical_exam_stations s
  WHERE s.id = ANY(p_station_ids);
$$;

-- RPC to unlock/reveal Workflow B (on_request) or Workflow C (examiner_controlled) OSCE station media
CREATE OR REPLACE FUNCTION public.reveal_osce_station_media(
  p_attempt_id uuid,
  p_station_id uuid,
  p_media_id uuid DEFAULT NULL,
  p_request_text text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_attempt public.clinical_exam_attempts%ROWTYPE;
  v_media record;
  v_revealed jsonb := '[]'::jsonb;
  v_req text := lower(COALESCE(p_request_text, ''));
  v_kw text;
  v_match boolean;
  v_elapsed integer;
  v_auto_secs integer;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT * INTO v_attempt FROM public.clinical_exam_attempts WHERE id = p_attempt_id;
  IF NOT FOUND OR (v_attempt.user_id <> v_user_id AND NOT public.is_clinical_educator(v_user_id)) THEN
    RAISE EXCEPTION 'Attempt not found or unauthorized';
  END IF;

  INSERT INTO public.clinical_station_responses (
    attempt_id, station_id, user_id, station_index, response_payload
  ) VALUES (
    p_attempt_id, p_station_id, v_attempt.user_id, v_attempt.current_station_index, '{}'::jsonb
  )
  ON CONFLICT (attempt_id, station_id) DO NOTHING;

  SELECT COALESCE(revealed_media_ids, '[]'::jsonb)
  INTO v_revealed
  FROM public.clinical_station_responses
  WHERE attempt_id = p_attempt_id AND station_id = p_station_id;

  v_elapsed := GREATEST(0, EXTRACT(EPOCH FROM (now() - COALESCE(v_attempt.station_started_at, v_attempt.started_at)))::integer);

  FOR v_media IN
    SELECT * FROM public.clinical_station_media
    WHERE station_id = p_station_id AND reveal_timing <> 'immediate'
  LOOP
    v_match := false;
    IF p_media_id IS NOT NULL AND v_media.id = p_media_id THEN
      -- Examiner-controlled reveals by explicit ID only if examiner OR auto_reveal timer elapsed OR on_request
      IF v_media.reveal_timing = 'on_request' OR public.is_clinical_educator(v_user_id) THEN
        v_match := true;
      ELSIF v_media.reveal_timing = 'examiner_controlled' THEN
        v_auto_secs := COALESCE((v_media.display_metadata->>'auto_reveal_after_seconds')::integer, 60);
        IF v_elapsed >= v_auto_secs THEN
          v_match := true;
        END IF;
      END IF;
    ELSIF v_req <> '' AND v_media.reveal_timing = 'on_request' THEN
      IF v_req LIKE '%' || lower(COALESCE(v_media.reveal_label, v_media.title, '')) || '%' THEN
        v_match := true;
      ELSE
        FOR v_kw IN SELECT jsonb_array_elements_text(COALESCE(v_media.reveal_trigger_keywords, '[]'::jsonb)) LOOP
          IF length(trim(v_kw)) > 1 AND v_req LIKE '%' || lower(trim(v_kw)) || '%' THEN
            v_match := true;
            EXIT;
          END IF;
        END LOOP;
      END IF;
    ELSIF p_media_id IS NULL AND p_request_text IS NULL AND v_media.reveal_timing = 'examiner_controlled' THEN
      v_auto_secs := COALESCE((v_media.display_metadata->>'auto_reveal_after_seconds')::integer, 60);
      IF v_elapsed >= v_auto_secs THEN
        v_match := true;
      END IF;
    END IF;

    IF v_match AND NOT (v_revealed ? v_media.id::text) THEN
      v_revealed := v_revealed || jsonb_build_array(v_media.id::text);
    END IF;
  END LOOP;

  UPDATE public.clinical_station_responses
  SET revealed_media_ids = v_revealed, updated_at = now()
  WHERE attempt_id = p_attempt_id AND station_id = p_station_id;

  RETURN (
    SELECT COALESCE(jsonb_agg(
      jsonb_build_object(
        'id', m.id,
        'image_asset_id', m.image_asset_id,
        'media_type', m.media_type,
        'media_category', m.media_category,
        'title', m.title,
        'caption', m.caption,
        'public_url', m.public_url,
        'storage_path', m.storage_path,
        'angle_label', m.angle_label,
        'annotations', m.annotations,
        'reveal_timing', m.reveal_timing,
        'reveal_label', m.reveal_label,
        'crop_rect', m.crop_rect,
        'display_metadata', m.display_metadata
      ) ORDER BY m.display_order
    ), '[]'::jsonb)
    FROM public.clinical_station_media m
    WHERE m.station_id = p_station_id
      AND (m.reveal_timing = 'immediate' OR v_revealed ? m.id::text)
  );
END;
$$;

-- Update get_clinical_attempt_state to pass p_attempt_id into get_sanitized_clinical_stations & return sub_answers in review
CREATE OR REPLACE FUNCTION public.get_clinical_attempt_state(p_attempt_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_attempt public.clinical_exam_attempts%ROWTYPE;
  v_stations jsonb;
  v_responses jsonb;
  v_answer_keys jsonb := '{}'::jsonb;
  v_remaining_seconds integer;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT * INTO v_attempt
  FROM public.clinical_exam_attempts
  WHERE id = p_attempt_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Attempt not found';
  END IF;

  IF v_attempt.user_id <> v_user_id AND NOT public.is_clinical_educator(v_user_id) THEN
    RAISE EXCEPTION 'Access denied';
  END IF;

  v_remaining_seconds := GREATEST(0, EXTRACT(EPOCH FROM (v_attempt.expires_at - now()))::integer);
  v_stations := public.get_sanitized_clinical_stations(v_attempt.station_ids, p_attempt_id);

  SELECT COALESCE(
    jsonb_object_agg(
      r.station_id::text,
      jsonb_build_object(
        'id', r.id,
        'station_id', r.station_id,
        'station_index', r.station_index,
        'response_payload', r.response_payload,
        'conversation_history', r.conversation_history,
        'revealed_investigations', r.revealed_investigations,
        'revealed_media_ids', r.revealed_media_ids,
        'time_spent_seconds', r.time_spent_seconds,
        'is_correct', r.is_correct,
        'score_awarded', r.score_awarded,
        'max_marks', r.max_marks,
        'grading_status', r.grading_status,
        'rubric_breakdown', r.rubric_breakdown,
        'ai_feedback', r.ai_feedback,
        'educator_override_score', r.educator_override_score,
        'educator_override_notes', r.educator_override_notes
      )
    ),
    '{}'::jsonb
  ) INTO v_responses
  FROM public.clinical_station_responses r
  WHERE r.attempt_id = p_attempt_id;

  IF (v_attempt.status IN ('completed', 'expired') AND v_attempt.reveal_answers_after = true)
     OR public.is_clinical_educator(v_user_id) THEN
    SELECT COALESCE(
      jsonb_object_agg(
        ak.station_id::text,
        jsonb_build_object(
          'correct_answer', ak.correct_answer,
          'sub_answers', COALESCE(ak.sub_answers, '[]'::jsonb),
          'explanation', ak.explanation,
          'model_answer', ak.model_answer
        )
      ),
      '{}'::jsonb
    ) INTO v_answer_keys
    FROM public.clinical_station_answer_keys ak
    WHERE ak.station_id = ANY(v_attempt.station_ids);
  END IF;

  RETURN jsonb_build_object(
    'attempt', to_jsonb(v_attempt),
    'server_now', now(),
    'remaining_seconds', v_remaining_seconds,
    'stations', v_stations,
    'responses', v_responses,
    'answer_keys', v_answer_keys
  );
END;
$$;

-- Update submit_clinical_exam_attempt to deterministically score multi-question (sub_questions/sub_answers) stations too
CREATE OR REPLACE FUNCTION public.submit_clinical_exam_attempt(p_attempt_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_attempt public.clinical_exam_attempts%ROWTYPE;
  v_sid uuid;
  v_station public.clinical_exam_stations%ROWTYPE;
  v_ak public.clinical_station_answer_keys%ROWTYPE;
  v_resp public.clinical_station_responses%ROWTYPE;
  v_has_resp boolean;
  v_is_correct boolean;
  v_score numeric(6,2);
  v_total_score numeric(8,2) := 0;
  v_max_score numeric(8,2) := 0;
  v_correct_count integer := 0;
  v_incorrect_count integer := 0;
  v_unanswered_count integer := 0;
  v_topic_map jsonb := '{}'::jsonb;
  v_topic_key text;
  v_topic_entry jsonb;
  v_idx integer := 0;
  v_user_text text;
  v_expected_text text;
  v_aliases jsonb;
  v_alias text;
  v_num_val numeric;
  v_target_num numeric;
  v_tol numeric;
  v_user_arr jsonb;
  v_exp_arr jsonb;
  v_time_taken integer;
  v_pct numeric(5,2);
  -- multi-question per image variables
  v_sub_ans jsonb;
  v_sub_id text;
  v_sub_resp jsonb;
  v_sub_fmt text;
  v_sub_marks numeric;
  v_sub_correct boolean;
  v_sub_score numeric(6,2);
  v_sub_breakdown jsonb;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT * INTO v_attempt FROM public.clinical_exam_attempts WHERE id = p_attempt_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Attempt not found';
  END IF;
  IF v_attempt.user_id <> v_user_id AND NOT public.is_clinical_educator(v_user_id) THEN
    RAISE EXCEPTION 'Access denied';
  END IF;

  IF v_attempt.status IN ('completed', 'expired') THEN
    RETURN public.get_clinical_attempt_state(p_attempt_id);
  END IF;

  FOREACH v_sid IN ARRAY v_attempt.station_ids LOOP
    SELECT * INTO v_station FROM public.clinical_exam_stations WHERE id = v_sid;
    SELECT * INTO v_ak FROM public.clinical_station_answer_keys WHERE station_id = v_sid;
    SELECT * INTO v_resp FROM public.clinical_station_responses
      WHERE attempt_id = p_attempt_id AND station_id = v_sid;
    v_has_resp := FOUND;

    v_max_score := v_max_score + COALESCE(v_station.max_marks, 10);
    v_topic_key := COALESCE(NULLIF(v_station.topic, ''), v_station.subject, 'General');

    IF NOT v_has_resp OR v_resp.response_payload = '{}'::jsonb THEN
      IF v_has_resp AND v_resp.grading_status IN ('ai_graded', 'educator_overridden', 'flagged_for_review') THEN
        v_score := COALESCE(v_resp.educator_override_score, v_resp.score_awarded, 0);
        v_is_correct := v_score >= (COALESCE(v_station.max_marks, 10) * 0.5);
        IF v_is_correct THEN v_correct_count := v_correct_count + 1; ELSE v_incorrect_count := v_incorrect_count + 1; END IF;
      ELSE
        v_unanswered_count := v_unanswered_count + 1;
        v_score := 0;
        v_is_correct := false;
        INSERT INTO public.clinical_station_responses (
          attempt_id, station_id, user_id, station_index, response_payload,
          is_correct, score_awarded, max_marks, grading_status, submitted_at
        ) VALUES (
          p_attempt_id, v_sid, v_attempt.user_id, v_idx, '{}'::jsonb,
          false, 0, COALESCE(v_station.max_marks, 10), 'auto_graded', now()
        )
        ON CONFLICT (attempt_id, station_id) DO UPDATE
        SET is_correct = false, score_awarded = 0, grading_status = 'auto_graded', updated_at = now();
      END IF;
    ELSIF v_resp.grading_status IN ('ai_graded', 'educator_overridden', 'flagged_for_review') THEN
      v_score := COALESCE(v_resp.educator_override_score, v_resp.score_awarded, 0);
      v_is_correct := v_score >= (COALESCE(v_station.max_marks, 10) * 0.5);
      IF v_is_correct THEN v_correct_count := v_correct_count + 1; ELSE v_incorrect_count := v_incorrect_count + 1; END IF;
    ELSIF jsonb_array_length(COALESCE(v_ak.sub_answers, '[]'::jsonb)) > 0
          AND (v_resp.response_payload ? 'sub_responses') THEN
      v_score := 0;
      v_sub_breakdown := '[]'::jsonb;
      FOR v_sub_ans IN SELECT * FROM jsonb_array_elements(v_ak.sub_answers) LOOP
        v_sub_id := v_sub_ans->>'question_id';
        v_sub_fmt := COALESCE(v_sub_ans->>'format', 'short_answer');
        v_sub_marks := COALESCE((v_sub_ans->>'marks')::numeric, 2);
        v_sub_resp := COALESCE(v_resp.response_payload->'sub_responses'->v_sub_id, '{}'::jsonb);
        v_sub_correct := false;

        IF v_sub_fmt IN ('mcq', 'image_id', 'clinical_interpretation') AND (v_sub_resp ? 'selectedIndex') THEN
          v_sub_correct := (v_sub_resp->>'selectedIndex')::integer = (v_sub_ans->'correct_answer'->>'selectedIndex')::integer;
        ELSE
          v_user_text := lower(regexp_replace(trim(COALESCE(v_sub_resp->>'text', '')), '\s+', ' ', 'g'));
          v_expected_text := lower(regexp_replace(trim(COALESCE(v_sub_ans->'correct_answer'->>'text', '')), '\s+', ' ', 'g'));
          v_aliases := COALESCE(v_sub_ans->'correct_answer'->'aliases', '[]'::jsonb);
          v_sub_correct := (v_user_text <> '' AND v_user_text = v_expected_text);
          IF NOT v_sub_correct AND v_user_text <> '' THEN
            FOR v_alias IN SELECT jsonb_array_elements_text(v_aliases) LOOP
              IF lower(regexp_replace(trim(v_alias), '\s+', ' ', 'g')) = v_user_text THEN
                v_sub_correct := true;
                EXIT;
              END IF;
            END LOOP;
          END IF;
        END IF;

        v_sub_score := CASE WHEN v_sub_correct THEN v_sub_marks ELSE 0 END;
        v_score := v_score + v_sub_score;
        v_sub_breakdown := v_sub_breakdown || jsonb_build_array(jsonb_build_object(
          'question_id', v_sub_id,
          'pin_id', v_sub_ans->>'pin_id',
          'is_correct', v_sub_correct,
          'score_awarded', v_sub_score,
          'max_marks', v_sub_marks
        ));
      END LOOP;

      v_score := LEAST(v_score, COALESCE(v_station.max_marks, 10));
      v_is_correct := v_score >= (COALESCE(v_station.max_marks, 10) * 0.5);
      IF v_is_correct THEN v_correct_count := v_correct_count + 1; ELSE v_incorrect_count := v_incorrect_count + 1; END IF;

      UPDATE public.clinical_station_responses
      SET
        is_correct = v_is_correct,
        score_awarded = v_score,
        max_marks = COALESCE(v_station.max_marks, 10),
        rubric_breakdown = jsonb_build_object('sub_breakdown', v_sub_breakdown),
        grading_status = 'auto_graded',
        submitted_at = COALESCE(submitted_at, now()),
        updated_at = now()
      WHERE attempt_id = p_attempt_id AND station_id = v_sid;
    ELSE
      v_is_correct := false;
      v_score := 0;

      IF v_station.question_format IN ('mcq', 'image_id', 'clinical_interpretation') AND (v_resp.response_payload ? 'selectedIndex') THEN
        v_is_correct := (v_resp.response_payload->>'selectedIndex')::integer = (v_ak.correct_answer->>'selectedIndex')::integer;
        v_score := CASE WHEN v_is_correct THEN COALESCE(v_station.max_marks, 10) ELSE 0 END;

      ELSIF v_station.question_format = 'multiple_response' THEN
        SELECT COALESCE(jsonb_agg(val ORDER BY val), '[]'::jsonb) INTO v_user_arr
        FROM jsonb_array_elements_text(COALESCE(v_resp.response_payload->'selectedIndices', '[]'::jsonb)) val;
        SELECT COALESCE(jsonb_agg(val ORDER BY val), '[]'::jsonb) INTO v_exp_arr
        FROM jsonb_array_elements_text(COALESCE(v_ak.correct_answer->'selectedIndices', '[]'::jsonb)) val;
        v_is_correct := (v_user_arr = v_exp_arr AND jsonb_array_length(v_exp_arr) > 0);
        v_score := CASE WHEN v_is_correct THEN COALESCE(v_station.max_marks, 10) ELSE 0 END;

      ELSIF v_station.question_format = 'numerical' THEN
        BEGIN
          v_num_val := (v_resp.response_payload->>'numericValue')::numeric;
          v_target_num := (v_ak.correct_answer->>'numericValue')::numeric;
          v_tol := COALESCE((v_ak.correct_answer->>'tolerance')::numeric, 0.01);
          v_is_correct := abs(v_num_val - v_target_num) <= v_tol;
        EXCEPTION WHEN OTHERS THEN
          v_is_correct := false;
        END;
        v_score := CASE WHEN v_is_correct THEN COALESCE(v_station.max_marks, 10) ELSE 0 END;

      ELSIF v_station.question_format = 'matching' THEN
        IF v_ak.correct_answer ? 'pairs' AND v_resp.response_payload ? 'pairs' THEN
          v_is_correct := (v_resp.response_payload->'pairs') = (v_ak.correct_answer->'pairs');
          v_score := CASE WHEN v_is_correct THEN COALESCE(v_station.max_marks, 10) ELSE 0 END;
        END IF;

      ELSIF v_station.question_format = 'anatomy_3d_pin' THEN
        v_user_text := lower(trim(COALESCE(v_resp.response_payload->>'selectedStructureId', v_resp.response_payload->>'text', '')));
        v_expected_text := lower(trim(COALESCE(v_ak.correct_answer->>'structureId', v_ak.correct_answer->>'text', '')));
        v_aliases := COALESCE(v_ak.correct_answer->'aliases', '[]'::jsonb);
        v_is_correct := (v_user_text <> '' AND v_user_text = v_expected_text);
        IF NOT v_is_correct AND v_user_text <> '' THEN
          FOR v_alias IN SELECT jsonb_array_elements_text(v_aliases) LOOP
            IF lower(trim(v_alias)) = v_user_text THEN v_is_correct := true; EXIT; END IF;
          END LOOP;
        END IF;
        v_score := CASE WHEN v_is_correct THEN COALESCE(v_station.max_marks, 10) ELSE 0 END;

      ELSIF v_station.question_format IN ('single_answer', 'short_answer', 'diagram_label', 'structured') THEN
        v_user_text := lower(regexp_replace(trim(COALESCE(v_resp.response_payload->>'text', '')), '\s+', ' ', 'g'));
        v_expected_text := lower(regexp_replace(trim(COALESCE(v_ak.correct_answer->>'text', '')), '\s+', ' ', 'g'));
        v_aliases := COALESCE(v_ak.correct_answer->'aliases', '[]'::jsonb);
        v_is_correct := (v_user_text <> '' AND v_user_text = v_expected_text);
        IF NOT v_is_correct AND v_user_text <> '' THEN
          FOR v_alias IN SELECT jsonb_array_elements_text(v_aliases) LOOP
            IF lower(regexp_replace(trim(v_alias), '\s+', ' ', 'g')) = v_user_text THEN
              v_is_correct := true;
              EXIT;
            END IF;
          END LOOP;
        END IF;
        v_score := CASE WHEN v_is_correct THEN COALESCE(v_station.max_marks, 10) ELSE 0 END;

      ELSIF v_station.question_format = 'case_simulation' THEN
        v_user_text := lower(trim(COALESCE(v_resp.response_payload->>'selectedDiagnosis', '')));
        v_expected_text := lower(trim(COALESCE(v_ak.correct_answer->>'diagnosis', '')));
        v_is_correct := (v_user_text <> '' AND v_user_text = v_expected_text);
        v_score := CASE WHEN v_is_correct THEN COALESCE(v_station.max_marks, 10) ELSE 0 END;
      END IF;

      IF v_is_correct THEN v_correct_count := v_correct_count + 1; ELSE v_incorrect_count := v_incorrect_count + 1; END IF;

      UPDATE public.clinical_station_responses
      SET
        is_correct = v_is_correct,
        score_awarded = v_score,
        max_marks = COALESCE(v_station.max_marks, 10),
        grading_status = 'auto_graded',
        submitted_at = COALESCE(submitted_at, now()),
        updated_at = now()
      WHERE attempt_id = p_attempt_id AND station_id = v_sid;
    END IF;

    v_total_score := v_total_score + COALESCE(v_score, 0);

    v_topic_entry := COALESCE(v_topic_map->v_topic_key, jsonb_build_object('earned', 0, 'max', 0, 'correct', 0, 'total', 0));
    v_topic_map := jsonb_set(
      v_topic_map,
      ARRAY[v_topic_key],
      jsonb_build_object(
        'earned', (v_topic_entry->>'earned')::numeric + COALESCE(v_score, 0),
        'max', (v_topic_entry->>'max')::numeric + COALESCE(v_station.max_marks, 10),
        'correct', (v_topic_entry->>'correct')::integer + CASE WHEN v_is_correct THEN 1 ELSE 0 END,
        'total', (v_topic_entry->>'total')::integer + 1
      )
    );

    v_idx := v_idx + 1;
  END LOOP;

  v_pct := CASE WHEN v_max_score > 0 THEN round((v_total_score / v_max_score) * 100, 2) ELSE 0 END;
  v_time_taken := GREATEST(0, EXTRACT(EPOCH FROM (now() - v_attempt.started_at))::integer);

  UPDATE public.clinical_exam_attempts
  SET
    status = CASE WHEN now() > expires_at THEN 'expired' ELSE 'completed' END,
    submitted_at = now(),
    total_score = v_total_score,
    max_score = v_max_score,
    percentage = v_pct,
    correct_count = v_correct_count,
    incorrect_count = v_incorrect_count,
    unanswered_count = v_unanswered_count,
    time_taken_seconds = v_time_taken,
    topic_breakdown = v_topic_map,
    updated_at = now()
  WHERE id = p_attempt_id;

  IF v_attempt.room_id IS NOT NULL THEN
    UPDATE public.clinical_exam_participants
    SET
      score = v_total_score,
      percentage = v_pct,
      completed_at = now()
    WHERE room_id = v_attempt.room_id AND user_id = v_attempt.user_id;
  END IF;

  RETURN public.get_clinical_attempt_state(p_attempt_id);
END;
$$;

-- Personal student image-based Steeplechase launcher (strictly isolated to owner or published stations)
CREATE OR REPLACE FUNCTION public.start_personal_image_steeplechase(
  p_station_ids uuid[],
  p_station_seconds integer DEFAULT 60,
  p_title text DEFAULT 'Personal Image Steeplechase Practice'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_valid_ids uuid[];
  v_durations jsonb := '{}'::jsonb;
  v_total_seconds integer := 0;
  v_max_score numeric(8,2) := 0;
  v_attempt_id uuid;
  v_s record;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT array_agg(id ORDER BY array_position(p_station_ids, id))
  INTO v_valid_ids
  FROM public.clinical_exam_stations
  WHERE id = ANY(p_station_ids)
    AND (
      created_by = v_user_id
      OR (is_published = true AND approval_status = 'approved')
      OR public.is_clinical_educator(v_user_id)
    );

  IF v_valid_ids IS NULL OR array_length(v_valid_ids, 1) IS NULL THEN
    RAISE EXCEPTION 'No accessible stations provided';
  END IF;

  FOR v_s IN
    SELECT id, duration_seconds, max_marks
    FROM public.clinical_exam_stations
    WHERE id = ANY(v_valid_ids)
  LOOP
    v_durations := v_durations || jsonb_build_object(
      v_s.id::text,
      COALESCE(NULLIF(p_station_seconds, 0), v_s.duration_seconds, 60)
    );
    v_total_seconds := v_total_seconds + COALESCE(NULLIF(p_station_seconds, 0), v_s.duration_seconds, 60);
    v_max_score := v_max_score + COALESCE(v_s.max_marks, 10);
  END LOOP;

  INSERT INTO public.clinical_exam_attempts (
    user_id, exam_type, mode, title, subject, topic, difficulty,
    station_ids, current_station_index, station_durations, station_started_at,
    started_at, expires_at, status, allow_revisit, allow_skip, allow_early_submit,
    reveal_answers_after, max_score
  ) VALUES (
    v_user_id, 'steeplechase', 'practice', COALESCE(NULLIF(p_title, ''), 'Personal Image Steeplechase'),
    'Anatomy & Clinical Imaging', 'Custom Image Spotter', 'medium',
    v_valid_ids, 0, v_durations, now(),
    now(), now() + make_interval(secs => GREATEST(v_total_seconds, 60)), 'in_progress',
    true, true, true, true, v_max_score
  )
  RETURNING id INTO v_attempt_id;

  RETURN public.get_clinical_attempt_state(v_attempt_id);
END;
$$;

DROP POLICY IF EXISTS "Published clinical media readable" ON public.clinical_station_media;

DROP POLICY IF EXISTS "Authenticated users read clinical lab media" ON storage.objects;
CREATE POLICY "Authenticated users read clinical lab media"
  ON storage.objects FOR SELECT
  TO authenticated
  USING (
    bucket_id = 'clinical-lab-media'
    AND (
      public.is_clinical_educator(auth.uid())
      OR ((storage.foldername(name))[1] IS DISTINCT FROM 'user-images' AND (storage.foldername(name))[1] IS DISTINCT FROM 'procedure-submissions')
      OR (storage.foldername(name))[2] = auth.uid()::text
      OR EXISTS (
        SELECT 1 FROM public.clinical_image_assets a
        WHERE (a.storage_path = name OR a.thumbnail_path = name)
          AND a.visibility IN ('community_approved', 'institutional')
          AND a.approval_status = 'approved'
      )
    )
  );

DROP POLICY IF EXISTS "Users upload procedure videos and educators upload station medi" ON storage.objects;
CREATE POLICY "Users upload procedure videos and educators upload station medi"
  ON storage.objects FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'clinical-lab-media'
    AND (
      public.is_clinical_educator(auth.uid())
      OR ((storage.foldername(name))[1] = 'procedure-submissions' AND (storage.foldername(name))[2] = auth.uid()::text)
      OR ((storage.foldername(name))[1] = 'user-images' AND (storage.foldername(name))[2] = auth.uid()::text)
    )
  );

CREATE OR REPLACE FUNCTION public.create_personal_image_steeplechase_station(
  p_image_asset_id uuid,
  p_title text,
  p_subject text,
  p_topic text,
  p_sub_questions jsonb,
  p_sub_answers jsonb,
  p_crop_rect jsonb DEFAULT NULL,
  p_pins jsonb DEFAULT '[]'::jsonb,
  p_duration_seconds integer DEFAULT 60
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_asset public.clinical_image_assets%ROWTYPE;
  v_station_id uuid;
  v_total_marks numeric := 0;
  v_sq jsonb;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT * INTO v_asset FROM public.clinical_image_assets WHERE id = p_image_asset_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Image asset not found';
  END IF;

  IF v_asset.uploaded_by <> v_user_id
     AND NOT (v_asset.visibility IN ('community_approved', 'institutional') AND v_asset.approval_status = 'approved')
     AND NOT public.is_clinical_educator(v_user_id) THEN
    RAISE EXCEPTION 'Unauthorized access to image asset';
  END IF;

  FOR v_sq IN SELECT * FROM jsonb_array_elements(COALESCE(p_sub_questions, '[]'::jsonb)) LOOP
    v_total_marks := v_total_marks + COALESCE((v_sq->>'marks')::numeric, 2);
  END LOOP;
  IF v_total_marks <= 0 THEN v_total_marks := 10; END IF;

  INSERT INTO public.clinical_exam_stations (
    station_order, station_type, title, subject, topic, difficulty,
    duration_seconds, candidate_instructions, question_prompt, question_format,
    pins_or_hotspots, sub_questions, linked_image_asset_id, max_marks,
    is_published, is_ai_generated, approval_status, created_by
  ) VALUES (
    1, 'steeplechase', COALESCE(NULLIF(p_title, ''), v_asset.title),
    COALESCE(NULLIF(p_subject, ''), 'Anatomy'),
    COALESCE(NULLIF(p_topic, ''), COALESCE(v_asset.anatomical_topic, v_asset.anatomical_region, 'Image Spotter')),
    'medium',
    GREATEST(20, LEAST(COALESCE(p_duration_seconds, 60), 600)),
    'Inspect the pinned image structures and answer all identification questions.',
    'Answer each question linked to the numbered pins on this image.',
    'image_id',
    COALESCE(p_pins, '[]'::jsonb),
    COALESCE(p_sub_questions, '[]'::jsonb),
    p_image_asset_id,
    v_total_marks,
    false, false, 'draft', v_user_id
  )
  RETURNING id INTO v_station_id;

  INSERT INTO public.clinical_station_media (
    station_id, image_asset_id, media_type, media_category, title,
    storage_bucket, storage_path, public_url, annotations, reveal_timing, crop_rect, created_by
  ) VALUES (
    v_station_id, v_asset.id, 'image', COALESCE(v_asset.modality, 'gross_anatomy'),
    v_asset.title, v_asset.storage_bucket, v_asset.storage_path, v_asset.external_source_url,
    COALESCE(p_pins, '[]'::jsonb), 'immediate', p_crop_rect, v_user_id
  );

  INSERT INTO public.clinical_station_answer_keys (
    station_id, correct_answer, sub_answers, explanation
  ) VALUES (
    v_station_id,
    jsonb_build_object('text', COALESCE((p_sub_answers->0->'correct_answer'->>'text'), '')),
    COALESCE(p_sub_answers, '[]'::jsonb),
    'Personal practice image station answer key.'
  );

  RETURN v_station_id;
END;
$$;

-- Curated Open-License Anatomical, Histology & Radiology Photographic Assets (CC0 / Public Domain / CC BY-SA)
INSERT INTO public.clinical_image_assets (
  id, title, description, modality, anatomical_region, anatomical_topic, linked_model_key,
  source_type, external_source_url, width, height, is_labelled, annotations,
  copyright_owner, license_type, attribution_text, permission_status,
  intended_use, redistribution_permitted, privacy_confirmed, metadata_stripped,
  visibility, approval_status, uploaded_by
)
SELECT
  v.id, v.title, v.description, v.modality, v.anatomical_region, v.anatomical_topic, v.linked_model_key,
  'external_url', v.url, v.width, v.height, v.is_labelled, v.annotations,
  v.owner, v.license_type, v.attribution, 'open_license',
  'community_publication', true, true, true,
  'community_approved', 'approved',
  COALESCE((SELECT user_id FROM public.user_roles WHERE role = 'admin' LIMIT 1), (SELECT id FROM auth.users LIMIT 1))
FROM (VALUES
  (
    'c1a00001-0000-4000-8000-000000000001'::uuid,
    'Normal PA Chest Radiograph (Adult Thorax)',
    'Posteroanterior chest X-ray showing cardiac silhouette, cardiothoracic ratio, aortic knob, bilateral hila, costophrenic angles, and lung fields.',
    'radiology_cxr', 'Thorax', 'Thoracic Radiographic Anatomy', 'thorax_lungs',
    'https://upload.wikimedia.org/wikipedia/commons/c/c8/Chest_Xray_PA_3-8-2010.png',
    2412, 1956, false,
    '[{"id":"pin_cxr_1","label":"Pin A","x":54.5,"y":58.2,"hint":"Left ventricular border forming apex"},{"id":"pin_cxr_2","label":"Pin B","x":49.2,"y":28.5,"hint":"Superior mediastinum / aortic arch"},{"id":"pin_cxr_3","label":"Pin C","x":24.8,"y":76.5,"hint":"Right costophrenic angle"}]'::jsonb,
    'Stillwaterising (Wikimedia Commons)', 'cc0_public_domain',
    'Stillwaterising, CC0 1.0 Universal Public Domain Dedication via Wikimedia Commons.'
  ),
  (
    'c1a00001-0000-4000-8000-000000000002'::uuid,
    'Cardiac Muscle Histology — Intercalated Discs & Striations',
    'High-power photomicrograph demonstrating branching cardiomyocytes, central nuclei, sarcomeric striations, and intercalated discs.',
    'histology', 'Cardiovascular', 'Cardiac Myocardium Histology', 'heart',
    'https://upload.wikimedia.org/wikipedia/commons/f/fe/Muscle_Tissue_Intercalated_Discs_in_Cardiac_Muscle_%2827061943807%29.jpg',
    3264, 1840, false,
    '[{"id":"pin_hist_1","label":"Pin A","x":48.0,"y":52.0,"hint":"Step-like dark transverse junctional complexes"},{"id":"pin_hist_2","label":"Pin B","x":36.5,"y":44.0,"hint":"Centrally positioned oval cardiomyocyte nucleus"}]'::jsonb,
    'Berkshire Community College Bioscience Image Library', 'cc0_public_domain',
    'Berkshire Community College Bioscience Image Library, CC0 1.0 Public Domain via Wikimedia Commons.'
  ),
  (
    'c1a00001-0000-4000-8000-000000000003'::uuid,
    'Mid-Sagittal Brain MRI Scan',
    'Midline sagittal T1 MRI demonstrating corpus callosum, thalamus, brainstem (midbrain, pons, medulla), cerebellum, and pituitary fossa.',
    'radiology_mri', 'Neuroanatomy', 'Sagittal Brain MRI & Brainstem', 'brain',
    'https://upload.wikimedia.org/wikipedia/commons/c/c5/MRI_brain_sagittal_section.jpg',
    645, 702, false,
    '[{"id":"pin_mri_1","label":"Pin A","x":48.0,"y":40.0,"hint":"Major commissural white matter tract"},{"id":"pin_mri_2","label":"Pin B","x":44.5,"y":58.5,"hint":"Bulging anterior brainstem segment"},{"id":"pin_mri_3","label":"Pin C","x":30.5,"y":61.5,"hint":"Posterior cranial fossa arbor vitae"}]'::jsonb,
    'Wikimedia Commons contributor everyone''s idle', 'cc_by_sa_4',
    'MRI brain sagittal section by everyone''s idle, CC BY-SA 2.0 via Wikimedia Commons.'
  ),
  (
    'c1a00001-0000-4000-8000-000000000004'::uuid,
    'Heart, Pericardial Reflections & Great Vessels (Gray''s Anatomy Plate)',
    'Classical anatomical plate illustrating right/left lungs, superior vena cava, aortic arch, pulmonary trunk, and pericardial sternocostal relations.',
    'gross_anatomy', 'Thorax', 'Heart & Mediastinal Relations', 'heart',
    'https://upload.wikimedia.org/wikipedia/commons/b/b2/Gray490.png',
    600, 585, true, '[]'::jsonb,
    'Henry Vandyke Carter (Gray''s Anatomy, 1918)', 'cc0_public_domain',
    'Gray''s Anatomy of the Human Body (1918), Henry Vandyke Carter, Public Domain via Wikimedia Commons.'
  ),
  (
    'c1a00001-0000-4000-8000-000000000005'::uuid,
    'Normal Sinus Rhythm ECG Waveform',
    'Labelled 12-lead / rhythm strip diagram showing P wave, PR interval, QRS complex, ST segment, T wave, and QT interval.',
    'ecg', 'Cardiovascular', 'Electrocardiogram Intervals', 'heart',
    'https://upload.wikimedia.org/wikipedia/commons/4/4c/Normal_ECG_2.svg',
    660, 391, true, '[]'::jsonb,
    'Madhero88', 'cc_by_sa_4',
    'Normal ECG 2 by Madhero88, CC BY-SA 3.0 via Wikimedia Commons.'
  )
) AS v(id, title, description, modality, anatomical_region, anatomical_topic, linked_model_key, url, width, height, is_labelled, annotations, owner, license_type, attribution)
ON CONFLICT (id) DO NOTHING;
