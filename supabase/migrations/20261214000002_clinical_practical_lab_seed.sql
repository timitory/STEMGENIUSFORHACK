-- ============================================================================
-- STEM GENIUS CLINICAL & PRACTICAL LAB - MEDICALLY VALIDATED SEED DATA
-- Migration: 20261214000002_clinical_practical_lab_seed.sql
-- ============================================================================

-- Helper variables via DO block for clean idempotent seeding
DO $$
DECLARE
  v_tpl_steeple_lower uuid := '11111111-1111-4111-8111-111111110001';
  v_tpl_steeple_upper uuid := '11111111-1111-4111-8111-111111110002';
  v_tpl_steeple_preclin uuid := '11111111-1111-4111-8111-111111110003';
  v_tpl_osce_chest uuid := '11111111-1111-4111-8111-111111110004';
  v_tpl_osce_resp uuid := '11111111-1111-4111-8111-111111110005';
  v_tpl_osce_dka uuid := '11111111-1111-4111-8111-111111110006';
  v_tpl_cases uuid := '11111111-1111-4111-8111-111111110007';
  v_tpl_viva uuid := '11111111-1111-4111-8111-111111110008';
  v_tpl_3d uuid := '11111111-1111-4111-8111-111111110009';
  v_tpl_interp uuid := '11111111-1111-4111-8111-111111110010';
  v_tpl_proc uuid := '11111111-1111-4111-8111-111111110011';
  v_tpl_mock uuid := '11111111-1111-4111-8111-111111110012';

  -- Station IDs
  s_ft_1 uuid := '22222222-2222-4222-8222-222222220001';
  s_ft_2 uuid := '22222222-2222-4222-8222-222222220002';
  s_ft_3 uuid := '22222222-2222-4222-8222-222222220003';
  s_ft_4 uuid := '22222222-2222-4222-8222-222222220004';
  s_bp_1 uuid := '22222222-2222-4222-8222-222222220005';
  s_bp_2 uuid := '22222222-2222-4222-8222-222222220006';
  s_bp_3 uuid := '22222222-2222-4222-8222-222222220007';
  s_pre_1 uuid := '22222222-2222-4222-8222-222222220008';
  s_pre_2 uuid := '22222222-2222-4222-8222-222222220009';
  s_pre_3 uuid := '22222222-2222-4222-8222-222222220010';
  s_pre_4 uuid := '22222222-2222-4222-8222-222222220011';

  s_osce_chest uuid := '22222222-2222-4222-8222-222222220020';
  s_osce_resp uuid := '22222222-2222-4222-8222-222222220021';
  s_osce_dka uuid := '22222222-2222-4222-8222-222222220022';

  s_case_cap uuid := '22222222-2222-4222-8222-222222220030';
  s_case_stemi uuid := '22222222-2222-4222-8222-222222220031';
  s_case_app uuid := '22222222-2222-4222-8222-222222220032';

  s_viva_anat uuid := '22222222-2222-4222-8222-222222220040';
  s_viva_pharm uuid := '22222222-2222-4222-8222-222222220041';

  s_3d_heart uuid := '22222222-2222-4222-8222-222222220050';
  s_3d_brain uuid := '22222222-2222-4222-8222-222222220051';
  s_3d_plexus uuid := '22222222-2222-4222-8222-222222220052';

  s_int_ecg uuid := '22222222-2222-4222-8222-222222220060';
  s_int_cxr uuid := '22222222-2222-4222-8222-222222220061';
  s_int_lab uuid := '22222222-2222-4222-8222-222222220062';
  s_int_histo uuid := '22222222-2222-4222-8222-222222220063';

  s_proc_iv uuid := '22222222-2222-4222-8222-222222220070';
  s_proc_bls uuid := '22222222-2222-4222-8222-222222220071';

  s_mock_1 uuid := '22222222-2222-4222-8222-222222220080';
  s_mock_2 uuid := '22222222-2222-4222-8222-222222220081';
  s_mock_3 uuid := '22222222-2222-4222-8222-222222220082';
  s_mock_4 uuid := '22222222-2222-4222-8222-222222220083';
BEGIN
  -- 1. TEMPLATES
  INSERT INTO public.clinical_exam_templates (
    id, title, slug, description, exam_type, mode_default, faculty, subject, course_discipline,
    topic, difficulty, total_stations, default_station_seconds, total_duration_seconds,
    pass_mark_percent, allow_revisit, allow_skip, allow_early_submit, reveal_answers_after,
    is_published, approval_status
  ) VALUES
  (v_tpl_steeple_lower, 'Lower Limb & Femoral Triangle Steeplechase', 'lower-limb-femoral-triangle-steeplechase',
   'Timed anatomy spotter circuit covering the boundaries, contents, femoral sheath compartments, and neurovascular relationships of the femoral triangle and lower limb.',
   'steeplechase', 'practice', 'Basic Medical Sciences', 'Gross Anatomy', 'Anatomy',
   'Thigh and Femoral Triangle', 'medium', 4, 45, 180, 50, false, true, true, true, true, 'approved'),
  (v_tpl_steeple_upper, 'Upper Limb & Brachial Plexus Practical Spotter', 'upper-limb-brachial-plexus-spotter',
   'Spotter assessment on brachial plexus cords, branches, carpal tunnel structures, and peripheral nerve injuries.',
   'steeplechase', 'practice', 'Basic Medical Sciences', 'Gross Anatomy', 'Anatomy',
   'Axilla and Brachial Plexus', 'medium', 3, 45, 135, 50, false, true, true, true, true, 'approved'),
  (v_tpl_steeple_preclin, 'Pre-Clinical Integrated Sciences Steeplechase', 'preclinical-integrated-steeplechase',
   'Multi-discipline steeplechase spanning Physiology, Pharmacology, Pathology, and Microbiology with numerical, matching, and short-answer stations.',
   'steeplechase', 'mock_exam', 'Basic Medical Sciences', 'Human Physiology', 'Integrated Pre-Clinical',
   'Cardiorespiratory & Renal', 'hard', 4, 60, 240, 50, false, true, true, true, true, 'approved'),
  (v_tpl_osce_chest, 'OSCE: Acute Chest Pain History Taking', 'osce-chest-pain-history',
   '7-minute focused cardiovascular history-taking encounter with an AI-simulated 55-year-old male patient presenting with central chest pain.',
   'osce', 'mock_exam', 'Clinical Sciences', 'General Medicine', 'Cardiology',
   'Chest Pain Assessment', 'medium', 1, 420, 420, 60, false, false, true, true, true, 'approved'),
  (v_tpl_osce_resp, 'OSCE: Adult Asthma & Breathlessness Encounter', 'osce-respiratory-asthma',
   '7-minute respiratory history & trigger exploration encounter with a reluctant young adult presenting with recurrent nocturnal wheeze.',
   'osce', 'practice', 'Clinical Sciences', 'Respiratory Medicine / Pulmonology', 'Medicine',
   'Obstructive Airway Disease', 'medium', 1, 420, 420, 60, false, false, true, true, true, 'approved'),
  (v_tpl_osce_dka, 'OSCE: Newly Diagnosed Type 1 Diabetes Counselling', 'osce-dka-counselling',
   'Communication and safety-netting station counselling an anxious parent regarding DKA recognition, insulin adherence, and sick-day rules.',
   'osce', 'practice', 'Clinical Sciences', 'General Paediatrics', 'Paediatrics',
   'Paediatric Endocrinology', 'hard', 1, 420, 420, 60, false, false, true, true, true, 'approved'),
  (v_tpl_cases, 'Acute Clinical Reasoning & Emergency Case Circuits', 'acute-clinical-cases',
   'Progressive clinical decision-making cases requiring targeted investigation ordering, result interpretation, differential diagnosis, and acute management.',
   'clinical_case', 'practice', 'Clinical Sciences', 'General Medicine', 'Emergency & Internal Medicine',
   'Acute Presentations', 'medium', 3, 300, 900, 60, true, true, true, true, true, 'approved'),
  (v_tpl_viva, 'MBBS Viva Voce Oral Examination Bank', 'mbbs-viva-voce-bank',
   'Structured AI oral examiner sessions testing anatomical boundaries, clinical correlations, and emergency pharmacology.',
   'viva_voce', 'practice', 'Clinical Sciences', 'Gross Anatomy', 'Applied Anatomy & Pharmacology',
   'Femoral Triangle & Autonomic Drugs', 'medium', 2, 300, 600, 50, true, true, true, true, true, 'approved'),
  (v_tpl_3d, 'Interactive 3D Anatomy Spotter Circuit', 'interactive-3d-anatomy-spotter',
   'Label-free 3D practical examination across Heart & Great Vessels, Brain & Cranial Vault, and Brachial Plexus.',
   'anatomy_3d', 'practice', 'Basic Medical Sciences', 'Gross Anatomy', '3D Anatomy',
   'Thorax, Neuroanatomy & Upper Limb', 'medium', 3, 60, 180, 50, true, true, true, true, true, 'approved'),
  (v_tpl_interp, 'Clinical Interpretation Lab: ECG, CXR, Labs & Histology', 'clinical-interpretation-circuit',
   'Multimodal diagnostic interpretation covering 12-lead ECG, Chest Radiograph, Arterial Blood Gas & Renal Panel, and Liver Histology.',
   'interpretation', 'practice', 'Clinical Sciences', 'Cardiology', 'Diagnostics & Pathology',
   'ECG, Radiology, ABG & Histology', 'medium', 4, 90, 360, 50, true, true, true, true, true, 'approved'),
  (v_tpl_proc, 'Core Clinical Procedural Skills Assessment', 'core-procedural-skills',
   'Competency checklists and practical verification for Peripheral IV Cannulation and Basic Life Support (Adult CPR).',
   'procedural', 'practice', 'Clinical Sciences', 'Introduction to Clinical Medicine', 'Clinical Skills',
   'Acute Procedures & BLS', 'medium', 2, 300, 600, 70, true, true, true, true, true, 'approved'),
  (v_tpl_mock, 'Professional MBBS Combined Practical Mock Circuit', 'mbbs-combined-practical-mock',
   'Formal multi-station timed practical mock combining Anatomy Steeplechase, 12-lead ECG Interpretation, 3D Heart Pinning, and Acute STEMI Case Reasoning.',
   'mock_exam', 'mock_exam', 'Clinical Sciences', 'General Medicine', 'Integrated Clinical & Pre-Clinical',
   'Cardiovascular Integrated Mock', 'hard', 4, 90, 360, 60, false, false, true, true, true, 'approved')
  ON CONFLICT (id) DO NOTHING;

  -- 2. STATIONS
  INSERT INTO public.clinical_exam_stations (
    id, template_id, station_order, station_type, title, subject, topic, subtopic,
    difficulty, duration_seconds, candidate_instructions, question_prompt, question_format,
    options, pins_or_hotspots, anatomy_model_key, clinical_data, max_marks,
    is_published, approval_status
  ) VALUES
  -- Steeplechase Lower Limb / Femoral Triangle
  (s_ft_1, v_tpl_steeple_lower, 1, 'steeplechase', 'Femoral Triangle Lateral Boundary', 'Gross Anatomy', 'Thigh and Femoral Triangle', 'Boundaries',
   'easy', 45, 'Inspect the anterior thigh diagram and identify the marked lateral boundary.',
   'Pin A indicates the lateral boundary of the femoral triangle. Identify this muscle.',
   'short_answer', '[]'::jsonb,
   '[{"id":"pin_a","label":"Pin A","x":28,"y":44,"hint":"Forms lateral border running obliquely from ASIS to pes anserinus"}]'::jsonb,
   NULL, '{"diagramType":"femoral_triangle"}'::jsonb, 10, true, 'approved'),

  (s_ft_2, v_tpl_steeple_lower, 2, 'steeplechase', 'Femoral Sheath Contents (Lateral to Medial)', 'Gross Anatomy', 'Thigh and Femoral Triangle', 'Femoral Sheath',
   'medium', 45, 'Review the compartments of the femoral sheath.',
   'Which structure lies OUTSIDE the femoral sheath within the femoral triangle?',
   'mcq',
   '["Femoral artery","Femoral vein","Femoral nerve","Deep inguinal lymph node (Cloquet node)"]'::jsonb,
   '[]'::jsonb, NULL, '{}'::jsonb, 10, true, 'approved'),

  (s_ft_3, v_tpl_steeple_lower, 3, 'steeplechase', 'Femoral Triangle Contents Order', 'Gross Anatomy', 'Thigh and Femoral Triangle', 'Neurovascular Relations',
   'medium', 45, 'Select ALL structures contained within the femoral canal or femoral sheath.',
   'Which of the following are true regarding the femoral canal and sheath? (Select all that apply)',
   'multiple_response',
   '["The femoral canal is the most medial compartment of the femoral sheath","The femoral nerve lies within the lateral compartment of the femoral sheath","Cloquet lymph node sits inside the femoral canal","The femoral canal allows the femoral vein to expand during increased venous return"]'::jsonb,
   '[]'::jsonb, NULL, '{}'::jsonb, 10, true, 'approved'),

  (s_ft_4, v_tpl_steeple_lower, 4, 'steeplechase', 'Great Saphenous Vein Termination', 'Gross Anatomy', 'Thigh and Femoral Triangle', 'Venous Drainage',
   'medium', 45, 'Identify the fascial opening traversed by the great saphenous vein.',
   'Through which anatomical opening in the fascia lata does the great saphenous vein pass to drain into the femoral vein?',
   'single_answer', '[]'::jsonb, '[]'::jsonb, NULL, '{}'::jsonb, 10, true, 'approved'),

  -- Steeplechase Upper Limb / Brachial Plexus
  (s_bp_1, v_tpl_steeple_upper, 1, 'steeplechase', 'Posterior Cord Terminal Branches', 'Gross Anatomy', 'Axilla and Brachial Plexus', 'Brachial Plexus',
   'medium', 45, 'Examine the brachial plexus cords and their terminal branches.',
   'Which two terminal nerves arise from the posterior cord of the brachial plexus?',
   'multiple_response',
   '["Axillary nerve","Radial nerve","Musculocutaneous nerve","Ulnar nerve"]'::jsonb,
   '[]'::jsonb, NULL, '{}'::jsonb, 10, true, 'approved'),

  (s_bp_2, v_tpl_steeple_upper, 2, 'steeplechase', 'Erb-Duchenne Palsy Root Value', 'Gross Anatomy', 'Axilla and Brachial Plexus', 'Clinical Correlations',
   'easy', 45, 'A neonate presents after shoulder dystocia with the arm adducted, medially rotated, and forearm pronated (waiter''s tip).',
   'Which spinal nerve roots are primarily injured in Erb-Duchenne palsy?',
   'mcq',
   '["C5 and C6","C8 and T1","C7 only","C3, C4 and C5"]'::jsonb,
   '[]'::jsonb, NULL, '{}'::jsonb, 10, true, 'approved'),

  (s_bp_3, v_tpl_steeple_upper, 3, 'steeplechase', 'Carpal Tunnel Compression', 'Gross Anatomy', 'Hand and Carpal Tunnel', 'Nerve Entrapment',
   'medium', 45, 'Identify the nerve compressed beneath the flexor retinaculum.',
   'Name the single nerve that passes deep to the flexor retinaculum inside the carpal tunnel.',
   'short_answer', '[]'::jsonb, '[]'::jsonb, NULL, '{}'::jsonb, 10, true, 'approved'),

  -- Pre-Clinical Integrated Steeplechase
  (s_pre_1, v_tpl_steeple_preclin, 1, 'steeplechase', 'Mean Arterial Pressure Calculation', 'Human Physiology', 'Cardiovascular Physiology', 'Haemodynamics',
   'easy', 60, 'Calculate MAP using standard physiological approximation: MAP = DBP + 1/3(SBP - DBP).',
   'A patient has a blood pressure of 135/75 mmHg. Calculate the Mean Arterial Pressure (MAP) in mmHg.',
   'numerical', '[]'::jsonb, '[]'::jsonb, NULL, '{"unit":"mmHg"}'::jsonb, 10, true, 'approved'),

  (s_pre_2, v_tpl_steeple_preclin, 2, 'steeplechase', 'Autonomic Receptor Matching', 'Pharmacology', 'Autonomic Pharmacology', 'Receptor Agonists',
   'medium', 60, 'Match each clinical drug to its primary receptor target.',
   'Match the drugs on the left with their principal adrenergic/cholinergic receptor mechanism.',
   'matching',
   '{"left":["Salbutamol","Prazosin","Atropine"],"right":["Beta-2 agonist","Alpha-1 antagonist","Muscarinic antagonist"]}'::jsonb,
   '[]'::jsonb, NULL, '{}'::jsonb, 10, true, 'approved'),

  (s_pre_3, v_tpl_steeple_preclin, 3, 'steeplechase', 'Reed-Sternberg Cell Identification', 'Pathology', 'Haematolymphoid Pathology', 'Lymphoma',
   'medium', 60, 'Recall classic histopathological hallmarks of lymphomas.',
   'Binucleate giant cells with prominent eosinophilic "owl-eye" nucleoli (CD15+, CD30+) are pathognomonic for which malignancy?',
   'short_answer', '[]'::jsonb, '[]'::jsonb, NULL, '{}'::jsonb, 10, true, 'approved'),

  (s_pre_4, v_tpl_steeple_preclin, 4, 'steeplechase', 'Gram-Positive Cocci in Clusters', 'Medical Microbiology', 'Bacteriology', 'Staphylococci',
   'easy', 60, 'Interpret the laboratory culture result.',
   'A wound swab yields Gram-positive cocci in grape-like clusters that are both catalase-positive and coagulase-positive. Identify the organism.',
   'mcq',
   '["Staphylococcus aureus","Staphylococcus epidermidis","Streptococcus pyogenes","Enterococcus faecalis"]'::jsonb,
   '[]'::jsonb, NULL, '{}'::jsonb, 10, true, 'approved'),

  -- OSCE Stations
  (s_osce_chest, v_tpl_osce_chest, 1, 'osce', 'Chest Pain Focused History Taking', 'General Medicine', 'Chest Pain Assessment', 'History Taking',
   'medium', 420,
   'You are the junior doctor in the Emergency Assessment Unit. Mr. Adewale Ogunleye, a 55-year-old man, has presented with chest pain. Take a focused clinical history within 7 minutes. Introduce yourself, confirm identity, explore the presenting complaint systematically (SOCRATES), check red flags, past medical/drug/allergy/family/social history, and close appropriately.',
   'Conduct a 7-minute focused clinical history with Mr. Adewale Ogunleye and submit your brief clinical impression.',
   'osce_encounter', '[]'::jsonb, '[]'::jsonb, NULL,
   '{"setting":"Emergency Assessment Unit","durationMinutes":7}'::jsonb, 100, true, 'approved'),

  (s_osce_resp, v_tpl_osce_resp, 1, 'osce', 'Breathlessness & Nocturnal Wheeze OSCE', 'Respiratory Medicine / Pulmonology', 'Obstructive Airway Disease', 'History Taking',
   'medium', 420,
   'Ms. Chidinma Eze, a 28-year-old software designer, presents to the medical clinic with worsening shortness of breath and nocturnal cough over 6 weeks. Take a focused respiratory history within 7 minutes, exploring triggers, atopy, occupational/home exposures, and red flags.',
   'Conduct a 7-minute focused respiratory history with Ms. Chidinma Eze.',
   'osce_encounter', '[]'::jsonb, '[]'::jsonb, NULL,
   '{"setting":"Outpatient Respiratory Clinic","durationMinutes":7}'::jsonb, 100, true, 'approved'),

  (s_osce_dka, v_tpl_osce_dka, 1, 'osce', 'DKA Recovery & Insulin Safety Counselling', 'General Paediatrics', 'Paediatric Endocrinology', 'Communication & Counselling',
   'hard', 420,
   'Mrs. Balogun is the mother of 11-year-old Tunde, who is recovering on the ward after his first episode of Diabetic Ketoacidosis (DKA). Counsel her clearly and empathetically on what DKA is, why daily insulin must never be stopped even when ill, sick-day rules, and red-flag symptoms requiring urgent hospital return.',
   'Counsel Mrs. Balogun using clear, jargon-free, empathetic language.',
   'osce_encounter', '[]'::jsonb, '[]'::jsonb, NULL,
   '{"setting":"Paediatric Ward Counselling Room","durationMinutes":7}'::jsonb, 100, true, 'approved'),

  -- Clinical Case Stations
  (s_case_cap, v_tpl_cases, 1, 'clinical_case', 'Case 1: Fever, Productive Cough & Dyspnoea', 'General Medicine', 'Respiratory Infections', 'Community-Acquired Pneumonia',
   'medium', 300,
   'A 67-year-old retired teacher presents with 4 days of high fever, rigors, rusty sputum, and right-sided pleuritic chest pain. Request targeted investigations, formulate differentials, select the primary diagnosis, and outline initial management.',
   'Evaluate the patient, order relevant investigations, and determine the diagnosis and immediate management.',
   'case_simulation', '[]'::jsonb, '[]'::jsonb, NULL, '{}'::jsonb, 20, true, 'approved'),

  (s_case_stemi, v_tpl_cases, 2, 'clinical_case', 'Case 2: Acute Crushing Epigastric/Retrosternal Pain', 'Cardiology', 'Acute Coronary Syndromes', 'Inferior STEMI',
   'hard', 300,
   'A 58-year-old diabetic man presents 90 minutes after sudden onset crushing retrosternal pain radiating to the jaw, accompanied by nausea and cold sweats.',
   'Stabilise and investigate this acute presentation, identify red flags, and choose definitive management.',
   'case_simulation', '[]'::jsonb, '[]'::jsonb, NULL, '{}'::jsonb, 20, true, 'approved'),

  (s_case_app, v_tpl_cases, 3, 'clinical_case', 'Case 3: Migratory Abdominal Pain in a Young Adult', 'General Surgery', 'Acute Abdomen', 'Acute Appendicitis',
   'easy', 300,
   'A 21-year-old university student presents with 18 hours of periumbilical pain that has now localized to the right iliac fossa, with anorexia and low-grade fever.',
   'Select appropriate bedside/lab tests, exclude ectopic pregnancy or urinary causes, and decide definitive surgical management.',
   'case_simulation', '[]'::jsonb, '[]'::jsonb, NULL, '{}'::jsonb, 20, true, 'approved'),

  -- Viva Voce Stations
  (s_viva_anat, v_tpl_viva, 1, 'viva_voce', 'Viva Station 1: Femoral Triangle & Hernia Anatomy', 'Gross Anatomy', 'Thigh and Femoral Triangle', 'Oral Examination',
   'medium', 300,
   'You will be examined orally by a senior anatomy examiner. Answer concisely and systematically (boundaries, roof, floor, contents, and surgical correlations).',
   'Begin your oral examination on the Femoral Triangle and Femoral Hernia.',
   'viva_oral', '[]'::jsonb, '[]'::jsonb, NULL,
   '{"seedQuestions":["State the superior, lateral, and medial boundaries of the femoral triangle.","What forms the floor and roof of the femoral triangle?","List the contents of the femoral triangle from lateral to medial.","Why are femoral hernias more prone to strangulation than inguinal hernias?"]}'::jsonb,
   25, true, 'approved'),

  (s_viva_pharm, v_tpl_viva, 2, 'viva_voce', 'Viva Station 2: Emergency Pharmacology of Anaphylaxis & Asthma', 'Clinical Pharmacology', 'Emergency Therapeutics', 'Oral Examination',
   'hard', 300,
   'Answer the pharmacology examiner''s progressive questions on mechanism of action, route, dose, and adverse effects.',
   'Begin your oral examination on Emergency Bronchodilators and Adrenaline in Anaphylaxis.',
   'viva_oral', '[]'::jsonb, '[]'::jsonb, NULL,
   '{"seedQuestions":["What is the first-line drug, dose, and route for adult anaphylaxis?","Explain why intramuscular adrenaline into the anterolateral thigh is preferred over subcutaneous or IV bolus in most ward settings.","Compare the mechanism of action of salbutamol and ipratropium bromide in acute severe asthma."]}'::jsonb,
   25, true, 'approved'),

  -- 3D Anatomy Practical Stations
  (s_3d_heart, v_tpl_3d, 1, 'anatomy_3d', '3D Heart & Great Vessels Practical Spotter', 'Gross Anatomy', 'Heart and Pericardium', '3D Identification',
   'medium', 60,
   'Rotate and inspect the 3D cardiac model with labels hidden. Toggle anatomical layers if needed, then click the Left Anterior Descending (LAD) coronary artery or Ascending Aorta as requested.',
   'Select the Left Anterior Descending (LAD) / Anterior Interventricular Artery on the 3D Heart model.',
   'anatomy_3d_pin', '[]'::jsonb, '[]'::jsonb, 'heart',
   '{"targetStructureId":"lad_artery","targetLabel":"Left Anterior Descending (LAD) Artery"}'::jsonb, 10, true, 'approved'),

  (s_3d_brain, v_tpl_3d, 2, 'anatomy_3d', '3D Brain & Meningeal Regions Spotter', 'Neuroanatomy', 'Cerebral Cortex & Brainstem', '3D Identification',
   'medium', 60,
   'Inspect the 3D cerebral hemisphere and brainstem model without labels.',
   'Select the Cerebellum on the 3D Brain model.',
   'anatomy_3d_pin', '[]'::jsonb, '[]'::jsonb, 'brain',
   '{"targetStructureId":"cerebellum","targetLabel":"Cerebellum"}'::jsonb, 10, true, 'approved'),

  (s_3d_plexus, v_tpl_3d, 3, 'anatomy_3d', '3D Upper Limb & Brachial Plexus Spotter', 'Gross Anatomy', 'Axilla and Brachial Plexus', '3D Identification',
   'hard', 60,
   'Inspect the 3D upper limb osteology, musculature, and brachial plexus cords.',
   'Select the Posterior Cord of the Brachial Plexus on the 3D Upper Limb model.',
   'anatomy_3d_pin', '[]'::jsonb, '[]'::jsonb, 'upper_limb_plexus',
   '{"targetStructureId":"posterior_cord","targetLabel":"Posterior Cord"}'::jsonb, 10, true, 'approved'),

  -- Clinical Interpretation Stations
  (s_int_ecg, v_tpl_interp, 1, 'interpretation', 'ECG Interpretation: Acute Inferior ST-Elevation', 'Cardiology', 'ECG Interpretation', 'Acute Coronary Syndrome',
   'medium', 90,
   'Inspect the 12-lead ECG trace carefully: evaluate rhythm, rate, axis, PR/QRS intervals, and ST-segment morphology across contiguous leads.',
   'What is the most accurate ECG interpretation for this tracing?',
   'clinical_interpretation',
   '["Acute Inferior STEMI (ST elevation in II, III, aVF with reciprocal depression in I, aVL)","Acute Anterior STEMI (V1-V4 ST elevation)","Pericarditis with diffuse saddle-shaped ST elevation","Complete Heart Block (3rd degree AV block)"]'::jsonb,
   '[]'::jsonb, NULL,
   '{"modality":"ecg","heartRate":68,"rhythm":"Sinus rhythm","axis":"Normal axis","intervals":"PR 168 ms, QRS 92 ms, QTc 430 ms","pattern":"inferior_stemi","leads":{"II":"ST elevation 3mm","III":"ST elevation 4mm","aVF":"ST elevation 3mm","I":"Reciprocal ST depression 1.5mm","aVL":"Reciprocal ST depression 2mm","V1-V6":"Normal R-wave progression"}}'::jsonb,
   10, true, 'approved'),

  (s_int_cxr, v_tpl_interp, 2, 'interpretation', 'Chest Radiograph: Lobar Consolidation vs Pneumothorax', 'Respiratory Medicine / Pulmonology', 'Radiology Interpretation', 'Chest X-Ray',
   'medium', 90,
   'Examine the PA Chest Radiograph schematic/viewer. Note lung markings, costophrenic angles, tracheal position, and lobar opacity.',
   'A febrile patient with bronchial breath sounds has a dense homogeneous opacity in the right lower zone with visible air bronchograms and no mediastinal shift. What is the diagnosis?',
   'clinical_interpretation',
   '["Right lower lobe pneumonia (consolidation)","Right-sided tension pneumothorax","Massive right pleural effusion with contralateral tracheal shift","Left apical pulmonary tuberculosis"]'::jsonb,
   '[]'::jsonb, NULL,
   '{"modality":"radiology","studyType":"Chest X-Ray (PA Erect)","svgScene":"cxr_rll_consolidation","findingsHint":"Air bronchograms visible within right lower zone homogeneous opacity; trachea central."}'::jsonb,
   10, true, 'approved'),

  (s_int_lab, v_tpl_interp, 3, 'interpretation', 'ABG & Renal Panel Interpretation', 'Chemical Pathology', 'Laboratory Interpretation', 'Acid-Base Balance',
   'hard', 90,
   'Interpret the arterial blood gas and serum electrolyte panel provided below.',
   'pH 7.18 (7.35-7.45), PaCO2 24 mmHg (35-45), HCO3- 9 mmol/L (22-26), Na+ 134, K+ 5.6, Cl- 98, Glucose 28.4 mmol/L, Ketones +++. Identify the primary acid-base disturbance.',
   'clinical_interpretation',
   '["High anion gap metabolic acidosis with partial respiratory compensation (consistent with DKA)","Uncompensated respiratory acidosis","Metabolic alkalosis with hypokalaemia","Normal anion gap hyperchloraemic metabolic acidosis"]'::jsonb,
   '[]'::jsonb, NULL,
   '{"modality":"lab_panel","panels":[{"name":"Arterial Blood Gas","items":[{"test":"pH","value":"7.18","ref":"7.35 - 7.45","flag":"LOW"},{"test":"PaCO2","value":"24 mmHg","ref":"35 - 45 mmHg","flag":"LOW"},{"test":"HCO3-","value":"9 mmol/L","ref":"22 - 26 mmol/L","flag":"LOW"}]},{"name":"Biochemistry","items":[{"test":"Na+","value":"134 mmol/L","ref":"135 - 145","flag":"LOW"},{"test":"K+","value":"5.6 mmol/L","ref":"3.5 - 5.1","flag":"HIGH"},{"test":"Cl-","value":"98 mmol/L","ref":"98 - 107","flag":"NORMAL"},{"test":"Glucose","value":"28.4 mmol/L","ref":"3.9 - 7.1","flag":"CRIT"},{"test":"Anion Gap","value":"27 mmol/L","ref":"8 - 16","flag":"HIGH"}]}]}'::jsonb,
   10, true, 'approved'),

  (s_int_histo, v_tpl_interp, 4, 'interpretation', 'Histology Spotter: Hepatic Lobule Architecture', 'Histology', 'Liver Histology', 'Microscopic Anatomy',
   'easy', 90,
   'Inspect the hepatic lobule microscopy diagram.',
   'Which triad of structures occupies the portal canal (portal triad) at the corners of a classical hexagonal hepatic lobule?',
   'clinical_interpretation',
   '["Branch of hepatic artery, branch of portal vein, and bile ductule","Central vein, sinusoid, and Kupffer cell","Bile canaliculus, space of Disse, and hepatic venule","Inferior vena cava, cystic duct, and pancreatic duct"]'::jsonb,
   '[]'::jsonb, NULL,
   '{"modality":"histology","svgScene":"hepatic_lobule","stain":"H&E Stain (x200)"}'::jsonb,
   10, true, 'approved'),

  -- Procedural Skills Stations
  (s_proc_iv, v_tpl_proc, 1, 'procedural', 'Peripheral Intravenous Cannulation', 'Introduction to Clinical Medicine', 'Vascular Access', 'Procedural Assessment',
   'medium', 300,
   'Review the aseptic technique, equipment checklist, steps, and safety precautions for peripheral IV cannulation. Complete the step checklist or upload a practice demonstration video.',
   'Demonstrate safe, aseptic peripheral intravenous cannulation following ANTT principles.',
   'procedural_checklist', '[]'::jsonb, '[]'::jsonb, NULL,
   '{"procedureKey":"iv_cannulation"}'::jsonb, 20, true, 'approved'),

  (s_proc_bls, v_tpl_proc, 2, 'procedural', 'Adult Basic Life Support (BLS & CPR)', 'Anaesthesia and Critical Care', 'Resuscitation', 'Procedural Assessment',
   'medium', 300,
   'Follow DRSABCDE sequence, 30:2 compression-to-ventilation ratio, compression depth 5-6 cm at 100-120/min, and early AED application.',
   'Demonstrate systematic Adult Basic Life Support and high-quality CPR.',
   'procedural_checklist', '[]'::jsonb, '[]'::jsonb, NULL,
   '{"procedureKey":"bls_cpr"}'::jsonb, 20, true, 'approved'),

  -- Combined Mock Exam Stations (self-contained copies for combined circuit)
  (s_mock_1, v_tpl_mock, 1, 'steeplechase', 'Mock Station 1: Anterior Interventricular Artery Origin', 'Cardiology', 'Coronary Anatomy', 'Gross Anatomy',
   'medium', 60, 'Identify the parent trunk of the Left Anterior Descending (LAD) artery.',
   'From which major coronary artery does the anterior interventricular (LAD) artery arise?',
   'short_answer', '[]'::jsonb, '[]'::jsonb, NULL, '{}'::jsonb, 10, true, 'approved'),

  (s_mock_2, v_tpl_mock, 2, 'interpretation', 'Mock Station 2: Atrial Fibrillation 12-Lead ECG', 'Cardiology', 'ECG Interpretation', 'Arrhythmias',
   'medium', 90, 'Inspect the rhythm strip showing irregularly irregular R-R intervals and absent P waves.',
   'An irregularly irregular narrow-complex tachycardia with absent discrete P waves and fibrillatory baseline represents:',
   'clinical_interpretation',
   '["Atrial fibrillation","Atrial flutter with 2:1 block","Ventricular tachycardia","Sinus arrhythmia"]'::jsonb,
   '[]'::jsonb, NULL,
   '{"modality":"ecg","heartRate":118,"rhythm":"Irregularly irregular","axis":"Normal","intervals":"Absent P waves, QRS 88 ms","pattern":"atrial_fibrillation"}'::jsonb,
   10, true, 'approved'),

  (s_mock_3, v_tpl_mock, 3, 'anatomy_3d', 'Mock Station 3: 3D Ascending Aorta Identification', 'Gross Anatomy', 'Great Vessels', '3D Anatomy',
   'easy', 60, 'Rotate the 3D Heart model and select the Ascending Aorta.',
   'Click on the Ascending Aorta on the 3D cardiac model.',
   'anatomy_3d_pin', '[]'::jsonb, '[]'::jsonb, 'heart',
   '{"targetStructureId":"aorta","targetLabel":"Ascending Aorta & Aortic Arch"}'::jsonb, 10, true, 'approved'),

  (s_mock_4, v_tpl_mock, 4, 'steeplechase', 'Mock Station 4: Troponin Kinetics in Acute MI', 'Chemical Pathology', 'Cardiac Biomarkers', 'Biochemistry',
   'hard', 90, 'Answer the clinical biochemistry question regarding myocardial injury markers.',
   'Which cardiac biomarker rises within 3-4 hours of myocardial necrosis, peaks at 24 hours, and remains elevated for 7-10 days, making it the gold standard for diagnosing acute MI?',
   'mcq',
   '["Cardiac Troponin I / T","Creatine Kinase-MB (CK-MB)","Lactate Dehydrogenase (LDH)","Aspartate Aminotransferase (AST)"]'::jsonb,
   '[]'::jsonb, NULL, '{}'::jsonb, 10, true, 'approved')
  ON CONFLICT (id) DO NOTHING;

  -- 3. ANSWER KEYS (Protected table!)
  INSERT INTO public.clinical_station_answer_keys (
    station_id, correct_answer, explanation, model_answer, examiner_instructions
  ) VALUES
  (s_ft_1, '{"text":"sartorius","aliases":["sartorius muscle","m. sartorius"]}'::jsonb,
   'The femoral triangle is bounded superiorly by the inguinal ligament, medially by the medial border of adductor longus, and laterally by the medial border of the sartorius muscle.',
   'Sartorius muscle', 'Accept sartorius or sartorius muscle.'),
  (s_ft_2, '{"selectedIndex":2}'::jsonb,
   'The femoral sheath encloses the femoral artery (lateral compartment), femoral vein (intermediate compartment), and femoral canal with Cloquet node (medial compartment). The femoral nerve lies LATERAL to and outside the femoral sheath.',
   'Femoral nerve', NULL),
  (s_ft_3, '{"selectedIndices":["0","2","3"]}'::jsonb,
   'The femoral canal is the medial compartment of the femoral sheath containing lymphatics, fat, and Cloquet node, and allows venous expansion. The femoral nerve lies outside the sheath.',
   'Options A, C, and D are correct.', NULL),
  (s_ft_4, '{"text":"saphenous opening","aliases":["fossa ovalis","hiatus saphenus","saphenous hiatus"]}'::jsonb,
   'The great saphenous vein pierces the cribriform fascia covering the saphenous opening (fossa ovalis) in the fascia lata ~3-4 cm inferolateral to the pubic tubercle.',
   'Saphenous opening (fossa ovalis)', NULL),
  (s_bp_1, '{"selectedIndices":["0","1"]}'::jsonb,
   'The posterior cord (C5-T1) divides into the axillary nerve (C5-C6, passes through quadrangular space) and radial nerve (C5-T1).',
   'Axillary nerve and Radial nerve', NULL),
  (s_bp_2, '{"selectedIndex":0}'::jsonb,
   'Upper trunk brachial plexus injury (C5-C6) causes Erb-Duchenne palsy ("waiter''s tip" posture) due to paralysis of deltoid, supraspinatus, infraspinatus, biceps, and brachioradialis.',
   'C5 and C6', NULL),
  (s_bp_3, '{"text":"median nerve","aliases":["median","n. medianus"]}'::jsonb,
   'The median nerve traverses the carpal tunnel alongside 9 flexor tendons (4 FDS, 4 FDP, 1 FPL) deep to the flexor retinaculum.',
   'Median nerve', NULL),
  (s_pre_1, '{"numericValue":95,"tolerance":1}'::jsonb,
   'MAP = DBP + 1/3(SBP - DBP) = 75 + 1/3(135 - 75) = 75 + 20 = 95 mmHg.',
   '95 mmHg', NULL),
  (s_pre_2, '{"pairs":{"Salbutamol":"Beta-2 agonist","Prazosin":"Alpha-1 antagonist","Atropine":"Muscarinic antagonist"}}'::jsonb,
   'Salbutamol selectively stimulates beta-2 adrenoceptors causing bronchodilation; prazosin blocks alpha-1 vascular receptors; atropine competitively blocks muscarinic acetylcholine receptors.',
   'Salbutamol -> Beta-2 agonist; Prazosin -> Alpha-1 antagonist; Atropine -> Muscarinic antagonist', NULL),
  (s_pre_3, '{"text":"hodgkin lymphoma","aliases":["hodgkin''s lymphoma","hodgkins lymphoma","hodgkin disease","classical hodgkin lymphoma"]}'::jsonb,
   'Reed-Sternberg cells are characteristic neoplastic B-cells of classical Hodgkin lymphoma.',
   'Hodgkin lymphoma', NULL),
  (s_pre_4, '{"selectedIndex":0}'::jsonb,
   'Staphylococcus aureus is catalase-positive AND coagulase-positive, differentiating it from coagulase-negative staphylococci (S. epidermidis) and catalase-negative streptococci.',
   'Staphylococcus aureus', NULL),
  (s_osce_chest, '{"diagnosis":"Acute Coronary Syndrome (suspected NSTEMI/STEMI)"}'::jsonb,
   'Systematic chest pain history (SOCRATES), cardiovascular risk factor screening, red-flag exploration, and empathetic closure.',
   'Introduce, confirm ID/consent, explore central crushing chest pain radiating to jaw/left arm with diaphoresis, check PMH (HTN, hyperlipidaemia), medications, allergies, smoking, family history of premature IHD.',
   'Award critical safety marks if student checks red flags (syncope, dyspnoea, radiation) and allergies before suggesting analgesia/aspirin.'),
  (s_osce_resp, '{"diagnosis":"Adult-onset / poorly controlled bronchial asthma"}'::jsonb,
   'Explore diurnal variation, nocturnal cough, triggers (dust, cold air, NSAIDs/beta-blockers), atopic history, and red flags.',
   'Focused respiratory history establishing episodic wheeze, diurnal variation, atopic background, and trigger exposure.',
   'Patient is initially reluctant about inhaler non-adherence; reward non-judgmental exploration.'),
  (s_osce_dka, '{"diagnosis":"Type 1 Diabetes Mellitus - DKA prevention & sick-day counselling"}'::jsonb,
   'Clear explanation of insulin deficiency, ketone build-up, never omitting basal insulin during illness, hydration, blood ketone monitoring, and emergency red flags.',
   'Empathetic parent-centred counselling verifying understanding (teach-back).',
   'Critical safety requirement: explicitly warn parent NEVER to stop insulin during vomiting/illness.'),
  (s_case_cap, '{"diagnosis":"Community-Acquired Pneumonia (Right Lower Lobe)"}'::jsonb,
   'Fever, rigors, pleuritic chest pain, CURB-65 assessment, CXR consolidation, and empirical beta-lactam + macrolide therapy.',
   'Right Lower Lobe Community-Acquired Pneumonia', NULL),
  (s_case_stemi, '{"diagnosis":"Acute Inferior ST-Elevation Myocardial Infarction (STEMI)"}'::jsonb,
   'Immediate MONA-B / dual antiplatelet + primary PCI activation; avoid nitrates if right ventricular involvement/hypotension.',
   'Acute Inferior STEMI', NULL),
  (s_case_app, '{"diagnosis":"Acute Appendicitis"}'::jsonb,
   'Classic migratory pain (periumbilical to RIF), Alvarado features, exclude urinary/gynaecological causes, NPO + IV fluids + surgical appendicectomy.',
   'Acute Appendicitis', NULL),
  (s_viva_anat, '{"model":"Boundaries: Inguinal ligament, Sartorius, Adductor longus. Contents (lateral->medial): NAVEL (Nerve, Artery, Vein, Empty space/Lymphatics)."}'::jsonb,
   'Femoral hernia passes through the femoral ring/canal below and lateral to the pubic tubercle; narrow rigid boundaries (lacunar ligament medially, pectineal ligament posteriorly) increase strangulation risk.',
   'Boundaries, floor (iliopsoas, pectineus, adductor longus), roof (fascia lata, cribriform fascia), NAVEL contents, and femoral canal strangulation mechanism.', NULL),
  (s_viva_pharm, '{"model":"IM Adrenaline 0.5 mg (0.5 mL of 1:1000) into anterolateral thigh; repeat at 5 mins if needed."}'::jsonb,
   'IM route provides rapid, reliable absorption without IV arrhythmia/hypertensive crisis risk. Salbutamol activates Gs-coupled beta-2 receptors (increases cAMP); ipratropium blocks M3 muscarinic receptors.',
   '0.5 mg IM 1:1000 adrenaline + bronchodilator synergy.', NULL),
  (s_3d_heart, '{"structureId":"lad_artery","aliases":["lad","left anterior descending artery","anterior interventricular artery"]}'::jsonb,
   'The LAD runs in the anterior interventricular sulcus supplying the anterior 2/3 of the interventricular septum and anterior LV wall.',
   'Left Anterior Descending (LAD) Artery', NULL),
  (s_3d_brain, '{"structureId":"cerebellum","aliases":["cerebellum"]}'::jsonb,
   'The cerebellum lies in the posterior cranial fossa beneath the tentorium cerebelli and coordinates balance, posture, and fine motor execution.',
   'Cerebellum', NULL),
  (s_3d_plexus, '{"structureId":"posterior_cord","aliases":["posterior cord","posterior cord of brachial plexus"]}'::jsonb,
   'Formed by the union of the three posterior divisions (C5-T1), giving rise to upper/lower subscapular, thoracodorsal, axillary, and radial nerves.',
   'Posterior Cord', NULL),
  (s_int_ecg, '{"selectedIndex":0}'::jsonb,
   'ST-segment elevation in contiguous inferior leads (II, III, aVF) with reciprocal ST depression in I and aVL indicates an acute inferior STEMI (typically RCA occlusion).',
   'Acute Inferior STEMI', NULL),
  (s_int_cxr, '{"selectedIndex":0}'::jsonb,
   'Homogeneous airspace opacity with air bronchograms and preserved mediastinal position is classic for lobar consolidation (pneumonia).',
   'Right lower lobe pneumonia', NULL),
  (s_int_lab, '{"selectedIndex":0}'::jsonb,
   'Low pH + low HCO3- = metabolic acidosis. Expected PaCO2 via Winter''s formula = 1.5(9)+8 +/- 2 = 21.5 +/- 2 mmHg. Anion gap = 134 - (98 + 9) = 27 mmol/L (elevated), with severe hyperglycaemia & ketonaemia confirming DKA.',
   'High anion gap metabolic acidosis (DKA)', NULL),
  (s_int_histo, '{"selectedIndex":0}'::jsonb,
   'Each portal triad at the corner of the classical hepatic lobule contains a branch of the hepatic artery, a branch of the portal vein, and a bile ductule.',
   'Hepatic arteriole, portal venule, and bile ductule', NULL),
  (s_proc_iv, '{"checklist":"All ANTT steps, tourniquet release before advancing/flushing, sharps safety, securement."}'::jsonb,
   'Key safety principles: hand hygiene, PPE, ANTT, single-use sharps disposal immediately without recapping, flush patency check.',
   'Competent aseptic peripheral IV cannulation', NULL),
  (s_proc_bls, '{"checklist":"Danger, Response, Shout, Airway, Breathing, Call 999/112, 30 compressions (5-6cm, 100-120/min) : 2 breaths, AED."}'::jsonb,
   'High-quality uninterrupted chest compressions and early defibrillation are the strongest determinants of survival in cardiac arrest.',
   'Adult BLS 30:2 with early AED', NULL),
  (s_mock_1, '{"text":"left coronary artery","aliases":["lca","left main coronary artery","left main stem"]}'::jsonb,
   'The left coronary artery bifurcates into the LAD (anterior interventricular) and left circumflex (LCx) arteries.',
   'Left coronary artery (LCA)', NULL),
  (s_mock_2, '{"selectedIndex":0}'::jsonb,
   'Irregularly irregular rhythm + absent P waves = Atrial Fibrillation.',
   'Atrial fibrillation', NULL),
  (s_mock_3, '{"structureId":"aorta","aliases":["ascending aorta","aorta","aortic arch"]}'::jsonb,
   'The ascending aorta arises from the left ventricular outflow tract and gives off the right and left coronary arteries from the aortic sinuses.',
   'Ascending Aorta', NULL),
  (s_mock_4, '{"selectedIndex":0}'::jsonb,
   'Cardiac Troponin I and T are the most sensitive and specific biomarkers for myocardial necrosis.',
   'Cardiac Troponin I / T', NULL)
  ON CONFLICT (station_id) DO NOTHING;

  -- 4. PATIENT PROFILES FOR OSCE
  INSERT INTO public.clinical_patient_profiles (
    station_id, patient_name, age, gender, occupation, presenting_complaint, personality, voice_id,
    demographics, symptom_history, past_medical_history, medication_history, allergies,
    family_history, social_history, risk_factors, examination_findings, hidden_information, opening_statement
  ) VALUES
  (s_osce_chest, 'Mr. Adewale Ogunleye', 55, 'Male', 'Commercial Accountant',
   'Central chest pain for 2 hours', 'anxious', 'adam',
   '{"maritalStatus":"Married","residence":"Ikeja, Lagos"}'::jsonb,
   '{"site":"Central retrosternal","onset":"Sudden onset 2 hours ago while climbing stairs at work","character":"Heavy, tight, squeezing pressure (like a tight band)","radiation":"Radiates to the left jaw and inner aspect of the left arm","associated":"Sweating (diaphoresis), mild nausea, slight breathlessness; no vomiting, no haemoptysis, no pleuritic sharp pain","timing":"Continuous for 2 hours, worsening slightly","exacerbating":"Minimal movement / anxiety","relieving":"Rest did NOT relieve it; has not taken GTN","severity":"8 out of 10"}'::jsonb,
   '{"conditions":["Hypertension diagnosed 6 years ago","Borderline high cholesterol told last year"],"previousMI":"None","diabetes":"No known diabetes"}'::jsonb,
   '["Amlodipine 5 mg once daily (frequently misses doses when busy)","Occasional ibuprofen for knee ache"]'::jsonb,
   '["No known drug allergies (NKDA)"]'::jsonb,
   '{"father":"Died of a heart attack at age 58","mother":"Alive, 79, hypertensive"}'::jsonb,
   '{"smoking":"Smokes 15 cigarettes/day for 25 years","alcohol":"2 bottles of beer on weekends","diet":"High salt/fast food during tax season","exercise":"Sedentary"}'::jsonb,
   '["Male age 55","Hypertension","Smoking 18.75 pack-years","Family history of premature IHD","Dyslipidaemia"]'::jsonb,
   '{"bp":"154/94 mmHg","hr":"102 bpm","rr":"20/min","spo2":"96% on room air","appearance":"Pale, clammy, anxious"}'::jsonb,
   '["Only admits to frequently skipping Amlodipine if specifically asked about medication adherence","Only mentions father''s fatal heart attack at 58 if asked about family history","Worried he might be dying like his father if student shows empathy"]'::jsonb,
   'Doctor, please help me... my chest feels so tight and heavy, and I am sweating a lot. It started about two hours ago at the office.'),

  (s_osce_resp, 'Ms. Chidinma Eze', 28, 'Female', 'Software Designer',
   'Shortness of breath and persistent cough for 6 weeks', 'reluctant', 'zainab',
   '{"maritalStatus":"Single","residence":"Abuja"}'::jsonb,
   '{"onset":"Gradual worsening over 6 weeks","pattern":"Worse at night (wakes around 3 AM coughing) and early morning; triggers include cold AC, dust, and laughing","character":"Dry cough with occasional clear mucoid sputum and audible chest wheeze","severity":"Moderate; needed to stop climbing stairs yesterday","redFlags":"No haemoptysis, no night sweats/weight loss, no pleuritic chest pain, no fever"}'::jsonb,
   '{"childhood":"Had childhood eczema and mild asthma; stopped using inhalers at age 18 thinking she outgrew it","rhinitis":"Frequent morning sneezing"}'::jsonb,
   '["Bought an over-the-counter cough syrup","Occasionally uses an old salbutamol inhaler belonging to her flatmate"]'::jsonb,
   '["Aspirin/Ibuprofen caused chest tightness once two years ago (NSAID sensitivity)"]'::jsonb,
   '{"mother":"Asthma","sister":"Allergic rhinitis"}'::jsonb,
   '{"smoking":"Non-smoker","pets":"Adopted a cat 2 months ago","occupation":"Works remotely in dusty renovated apartment"}'::jsonb,
   '["Childhood asthma","Atopy/eczema","New cat exposure","NSAID-induced bronchospasm"]'::jsonb,
   '{"rr":"20/min","spo2":"97% RA","pefr":"310 L/min (predicted 440 L/min)"}'::jsonb,
   '["Reluctant to admit using her flatmate''s salbutamol inhaler unless asked nicely without judgment","Only mentions adopting a cat 2 months ago if asked about home environment or pets","Only mentions the ibuprofen wheeze episode if asked specifically about allergies or drug reactions"]'::jsonb,
   'Hi doctor. It''s just a stubborn cough that won''t go away, mostly at night. I didn''t really think I needed to come in, honestly.'),

  (s_osce_dka, 'Mrs. Funke Balogun (Mother of Tunde, 11)', 39, 'Female', 'Primary School Teacher',
   'Counselling before discharge after son''s DKA admission', 'confused', 'mary',
   '{"relationship":"Mother of 11-year-old Tunde Balogun"}'::jsonb,
   '{"context":"Tunde presented 3 days ago with vomiting, abdominal pain, polyuria, and rapid breathing and was treated for Diabetic Ketoacidosis (newly diagnosed Type 1 Diabetes)."}'::jsonb,
   '{"child":"Newly diagnosed Type 1 Diabetes Mellitus"}'::jsonb,
   '["Basal-bolus insulin regimen (Glargine + Aspart)"]'::jsonb,
   '["None"]'::jsonb,
   '{"uncle":"Has Type 2 diabetes on tablets"}'::jsonb,
   '{"school":"Tunde plays football at school; mother worries about needles and school stigma"}'::jsonb,
   '["Misconception that insulin should be stopped if child is vomiting or not eating","Thinks herbal bitters or tablets from Tunde''s uncle might cure it"]'::jsonb,
   '{}'::jsonb,
   '["Holds misconception that if Tunde isn''t eating during a tummy bug, she should skip his insulin","Needs reassurance that Type 1 diabetes is not caused by eating sweets and cannot be treated with tablets alone"]'::jsonb,
   'Doctor, I''m just overwhelmed. The nurses say Tunde has diabetes like his uncle, and he needs injections every day. If he gets a stomach upset and stops eating, shouldn''t I stop giving him the injection so his sugar doesn''t drop too low?')
  ON CONFLICT (station_id) DO NOTHING;

  -- 5. ASSESSMENT RUBRICS (100 marks for Chest Pain OSCE, matching prompt's exact breakdown!)
  INSERT INTO public.clinical_assessment_rubrics (station_id, category, criterion_text, max_marks, is_critical_safety, check_type, expected_concepts, display_order) VALUES
  (s_osce_chest, 'Introduction and consent', 'Introduces self, confirms patient name/age, and obtains verbal consent to proceed', 5, false, 'ai_semantic', '["introduce","name","consent","hello","confirm"]'::jsonb, 1),
  (s_osce_chest, 'Presenting complaint', 'Establishes presenting complaint clearly using open initial questioning', 5, false, 'ai_semantic', '["what brought you","tell me about","chest pain"]'::jsonb, 2),
  (s_osce_chest, 'History of presenting complaint', 'Explores onset, site, character, radiation, timing, exacerbating/relieving factors, and severity (SOCRATES)', 25, true, 'ai_semantic', '["when did it start","where is the pain","feel like","radiate","spread","worse","better","severity","1 to 10"]'::jsonb, 3),
  (s_osce_chest, 'Associated symptoms', 'Screens for sweating, nausea, shortness of breath, palpitations, and syncope/collapse red flags', 15, true, 'ai_semantic', '["sweat","nausea","breath","palpitation","dizzy","faint"]'::jsonb, 4),
  (s_osce_chest, 'Past medical history', 'Checks hypertension, diabetes, high cholesterol, and previous cardiac events', 10, false, 'ai_semantic', '["medical history","blood pressure","diabetes","cholesterol","heart"]'::jsonb, 5),
  (s_osce_chest, 'Drug and allergy history', 'Asks current medications, adherence, and drug allergies (critical before aspirin/GTN)', 10, true, 'ai_semantic', '["medication","taking","allergy","allergies","regular"]'::jsonb, 6),
  (s_osce_chest, 'Family and social history', 'Explores smoking, alcohol, diet/lifestyle, and family history of premature ischaemic heart disease', 10, false, 'ai_semantic', '["smoke","smoking","alcohol","family","father","parents"]'::jsonb, 7),
  (s_osce_chest, 'Communication', 'Demonstrates empathy, active listening, plain language, and respectful closure', 10, false, 'ai_semantic', '["sorry","understand","scary","questions","thank you","next step"]'::jsonb, 8),
  (s_osce_chest, 'Clinical reasoning', 'Recognises acute coronary syndrome emergency and outlines urgent ECG/troponin/escalation', 10, true, 'ai_semantic', '["ecg","heart","urgent","troponin","emergency","aspirin"]'::jsonb, 9),

  -- Respiratory OSCE Rubrics
  (s_osce_resp, 'Introduction and consent', 'Warm introduction, identity verification, and consent', 10, false, 'ai_semantic', '["hello","name","consent"]'::jsonb, 1),
  (s_osce_resp, 'Symptom characterization', 'Explores duration, diurnal variation, nocturnal waking, wheeze, and sputum', 25, false, 'ai_semantic', '["night","morning","wheeze","cough","sputum","weeks"]'::jsonb, 2),
  (s_osce_resp, 'Triggers & exposures', 'Explores home/pets, dust, cold air, occupational triggers, and smoking', 20, false, 'ai_semantic', '["pet","cat","dust","trigger","smoke","work","home"]'::jsonb, 3),
  (s_osce_resp, 'Atopy & NSAID safety', 'Asks childhood asthma/eczema, current/shared inhalers, and NSAID/aspirin allergy', 20, true, 'ai_semantic', '["childhood","eczema","inhaler","allergy","ibuprofen","aspirin"]'::jsonb, 4),
  (s_osce_resp, 'Red flags & closure', 'Excludes haemoptysis, weight loss, night sweats; non-judgmental communication and closure', 25, false, 'ai_semantic', '["blood","weight","fever","summary","plan"]'::jsonb, 5),

  -- DKA Counselling OSCE Rubrics
  (s_osce_dka, 'Empathy & jargon-free explanation', 'Acknowledges anxiety and explains Type 1 diabetes & DKA in plain language', 25, false, 'ai_semantic', '["understand","overwhelming","insulin","ketones","acid"]'::jsonb, 1),
  (s_osce_dka, 'Critical safety: Sick-day insulin rule', 'Explicitly advises NEVER to stop basal insulin when ill/vomiting', 30, true, 'ai_semantic', '["never stop","keep taking","sick","vomit","basal"]'::jsonb, 2),
  (s_osce_dka, 'Monitoring & hydration', 'Explains frequent blood glucose and ketone checking plus oral fluids', 20, false, 'ai_semantic', '["monitor","check","ketone","fluids","water"]'::jsonb, 3),
  (s_osce_dka, 'Emergency red flags & teach-back', 'Outlines hospital return signs and checks mother''s understanding', 25, true, 'ai_semantic', '["emergency","hospital","breathing","drowsy","repeat","understand"]'::jsonb, 4)
  ON CONFLICT DO NOTHING;

  -- 6. CLINICAL CASE SCENARIOS
  INSERT INTO public.clinical_case_scenarios (
    station_id, patient_summary, vitals, stages, available_investigations,
    differential_options, correct_diagnosis, management_plan, complications, emergency_red_flags,
    clinical_references, is_reviewed
  ) VALUES
  (s_case_cap,
   '67-year-old retired male teacher presenting with 4 days of high fever, rigors, productive rusty-coloured sputum, right-sided pleuritic chest pain, and new mild confusion (AMT 7/10).',
   '{"bp":"96/62 mmHg","hr":"114 bpm","rr":"32/min","temp":"39.1 C","spo2":"89% on room air","amt":"7/10 (new confusion)"}'::jsonb,
   '[{"stage":1,"title":"Initial Assessment & Triage","prompt":"Review vital signs (note RR 32, BP 96/62, SpO2 89%, new confusion) and order initial bedside/laboratory/radiology investigations."},{"stage":2,"title":"Result Interpretation & CURB-65","prompt":"Interpret ordered results, calculate severity, and select the most likely diagnosis."},{"stage":3,"title":"Immediate Management","prompt":"Select appropriate oxygen, fluid resuscitation, and empiric antibiotic regimen."}]'::jsonb,
   '[
     {"id":"cxr","name":"Chest X-Ray (PA/AP)","category":"Radiology","cost_label":"Imaging","result":"Dense homogeneous consolidation in the right lower zone with air bronchograms; blunted right costophrenic angle absent."},
     {"id":"fbc","name":"Full Blood Count (FBC)","category":"Haematology","cost_label":"Lab","result":"WBC 19.4 x 10^9/L (Neutrophilia 16.8), Hb 13.2 g/dL, Platelets 240 x 10^9/L."},
     {"id":"ue","name":"Urea & Electrolytes (U&E)","category":"Biochemistry","cost_label":"Lab","result":"Na+ 133 mmol/L, K+ 4.1 mmol/L, Urea 9.8 mmol/L (elevated >7), Creatinine 128 umol/L."},
     {"id":"abg","name":"Arterial Blood Gas (ABG)","category":"Blood Gas","cost_label":"Stat","result":"pH 7.46, PaO2 7.4 kPa (55 mmHg - Type 1 respiratory failure), PaCO2 4.1 kPa, Lactate 2.8 mmol/L."},
     {"id":"blood_culture","name":"Blood & Sputum Cultures","category":"Microbiology","cost_label":"Lab","result":"Pending (Gram stain shows lancet-shaped Gram-positive diplococci)."},
     {"id":"ecg","name":"12-Lead ECG","category":"Cardiology","cost_label":"Bedside","result":"Sinus tachycardia 114 bpm; no acute ischaemic ST changes."}
   ]'::jsonb,
   '["Community-Acquired Pneumonia (Right Lower Lobe)","Pulmonary Embolism","Acute Heart Failure / Pulmonary Oedema","Acute Exacerbation of COPD"]'::jsonb,
   'Community-Acquired Pneumonia (Right Lower Lobe)',
   '{"immediate":["High-flow supplemental oxygen targeting SpO2 94-98%","IV fluid resuscitation (crystalloid bolus) for hypotension/sepsis","Blood cultures prior to immediate IV antibiotics"],"antibiotics":"Severe CAP (CURB-65 = 4: Confusion, Urea >7, RR >=30, BP <90/60 or DBP <=60, Age >=65 -> score 4-5): IV Co-amoxiclav + Clarithromycin (or Ceftriaxone + Macrolide per local guideline).","disposition":"Urgent hospital admission with HDU/ICU escalation review."}'::jsonb,
   '["Septic shock","Parapneumonic effusion / empyema","Type 1 respiratory failure / ARDS","Acute kidney injury"]'::jsonb,
   '["SpO2 < 92% (hypoxaemia)","Respiratory rate >= 30/min","Confusion (CURB-65)","Systolic BP < 100 / DBP <= 60 mmHg"]'::jsonb,
   'NICE NG138 / BTS Community-Acquired Pneumonia Guidelines; CURB-65 Severity Score.', true),

  (s_case_stemi,
   '58-year-old man with Type 2 diabetes presents 90 minutes after sudden severe crushing retrosternal chest pain radiating to the jaw, accompanied by nausea and profuse sweating.',
   '{"bp":"92/58 mmHg","hr":"54 bpm","rr":"22/min","temp":"36.6 C","spo2":"95% on air","jvp":"Elevated (+5 cm)"}'::jsonb,
   '[{"stage":1,"title":"Immediate Diagnostic Priority","prompt":"Order stat bedside tests to confirm diagnosis within 10 minutes of arrival."},{"stage":2,"title":"Diagnosis & Localization","prompt":"Identify the vascular territory and recognise right ventricular infarction risk (hypotension + bradycardia + clear lung fields + raised JVP)."},{"stage":3,"title":"Reperfusion & Contraindications","prompt":"Choose definitive management and avoid harmful interventions."}]'::jsonb,
   '[
     {"id":"ecg","name":"12-Lead ECG (Stat)","category":"Cardiology","cost_label":"Stat","result":"Sinus bradycardia 54 bpm; 4 mm ST-segment elevation in leads II, III, and aVF with reciprocal ST depression in I and aVL. Right-sided V4R shows 1.5 mm ST elevation."},
     {"id":"troponin","name":"High-Sensitivity Troponin I","category":"Biochemistry","cost_label":"Lab","result":"840 ng/L (Reference <14 ng/L - markedly elevated)."},
     {"id":"cxr","name":"Portable Chest X-Ray","category":"Radiology","cost_label":"Imaging","result":"Normal mediastinal width (excludes aortic dissection), clear lung fields."},
     {"id":"fbc_ue","name":"FBC, U&E & Coagulation","category":"Lab","cost_label":"Lab","result":"Hb 14.1 g/dL, Platelets 260, Creatinine 96 umol/L, K+ 4.3 mmol/L."}
   ]'::jsonb,
   '["Acute Inferior ST-Elevation Myocardial Infarction (STEMI)","Acute Thoracic Aortic Dissection","Acute Pericarditis","Oesophageal Spasm / Perforation"]'::jsonb,
   'Acute Inferior ST-Elevation Myocardial Infarction (STEMI)',
   '{"immediate":["Aspirin 300 mg chewed immediately + P2Y12 inhibitor (Ticagrelor 180 mg or Prasugrel/Clopidogrel)","Activate Primary Percutaneous Coronary Intervention (PCI) cath lab immediately (door-to-balloon < 90 mins)","Gentle IV normal saline fluid challenge for RV infarction hypotension; AVOID GTN/nitrates and morphine overuse due to severe preload sensitivity"],"monitoring":"Continuous telemetry for AV block (RCA supplies AV node in 90%)."}'::jsonb,
   '["Complete (3rd-degree) AV block","Right ventricular cardiogenic shock","Papillary muscle rupture / acute mitral regurgitation","Ventricular fibrillation"]'::jsonb,
   '["ST elevation in contiguous leads","Bradycardia + hypotension + raised JVP (RV involvement -> nitrates contraindicated)","Urgent reperfusion window"]'::jsonb,
   'ESC STEMI Guidelines 2023; AHA/ACC Acute Coronary Syndrome Guidelines.', true),

  (s_case_app,
   '21-year-old female university student presents with 18 hours of anorexia, nausea, and abdominal pain that began around the umbilicus and shifted to the right iliac fossa 6 hours ago.',
   '{"bp":"116/74 mmHg","hr":"98 bpm","rr":"18/min","temp":"37.9 C","spo2":"99% on air"}'::jsonb,
   '[{"stage":1,"title":"Targeted Workup","prompt":"Order essential bedside and laboratory tests, including mandatory exclusion of pregnancy in a female of childbearing age."},{"stage":2,"title":"Diagnosis & Surgical Decision","prompt":"Confirm the diagnosis and outline definitive management."}]'::jsonb,
   '[
     {"id":"upt","name":"Urine Pregnancy Test (Beta-hCG)","category":"Bedside","cost_label":"Stat","result":"Negative (excludes ectopic pregnancy)."},
     {"id":"urinalysis","name":"Urinalysis","category":"Bedside","cost_label":"Stat","result":"Trace leukocytes, negative nitrites, negative blood."},
     {"id":"fbc","name":"Full Blood Count & CRP","category":"Haematology","cost_label":"Lab","result":"WBC 14.8 x 10^9/L with neutrophilia; CRP 62 mg/L."},
     {"id":"uss","name":"Abdominal/Pelvic Ultrasound","category":"Radiology","cost_label":"Imaging","result":"Non-compressible blind-ending tubular structure in RIF measuring 9 mm diameter with periappendiceal fat stranding; normal ovaries."}
   ]'::jsonb,
   '["Acute Appendicitis","Ruptured Ectopic Pregnancy","Right Ovarian Cyst Torsion","Right Ureteric Colic / UTI"]'::jsonb,
   'Acute Appendicitis',
   '{"immediate":["Keep Nil By Mouth (NPO)","IV crystalloid maintenance fluids + IV analgesia","Pre-operative prophylactic broad-spectrum antibiotics (e.g. Cefuroxime + Metronidazole)"],"definitive":"Urgent laparoscopic (or open) appendicectomy."}'::jsonb,
   '["Appendiceal perforation","Generalised peritonitis","Appendiceal abscess / mass"]'::jsonb,
   '["Mandatory Beta-hCG test before surgery/imaging in women of reproductive age","Rebound tenderness / guarding indicating peritonism"]'::jsonb,
   'WSES Jerusalem Guidelines for Diagnosis and Treatment of Acute Appendicitis.', true)
  ON CONFLICT (station_id) DO NOTHING;
END $$;
