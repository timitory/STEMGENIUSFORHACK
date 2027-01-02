/**
 * Canonical academic category, subject taxonomy, library separation,
 * and medical practical / steeplechase gating configuration.
 *
 * Ensures complete separation between Secondary / National examination
 * environments (WAEC, NECO, NABTEB, JAMB, Post-UTME) and University /
 * Medical libraries across filtering, uploads, bulk imports, search,
 * and practical simulators.
 */

export type SecondaryExamCode = "WAEC" | "NECO" | "NABTEB" | "JAMB" | "POST_UTME" | "GCE";
export type AcademicCategory = SecondaryExamCode | "UNIVERSITY" | "UNIVERSITY_MEDICAL";

export const SECONDARY_EXAM_CODES: ReadonlySet<string> = new Set([
  "WAEC",
  "NECO",
  "NABTEB",
  "JAMB",
  "POST_UTME",
  "GCE",
]);

export const WAEC_SUBJECTS: readonly string[] = [
  "English Language",
  "Mathematics",
  "Further Mathematics",
  "Physics",
  "Chemistry",
  "Biology",
  "Agricultural Science",
  "Economics",
  "Government",
  "Civic Education",
  "Literature in English",
  "Geography",
  "History",
  "Commerce",
  "Financial Accounting",
  "Computer Studies",
  "Data Processing",
  "Technical Drawing",
  "Health Education",
  "Christian Religious Studies",
  "Islamic Religious Studies",
];

export const NECO_SUBJECTS: readonly string[] = [
  "English Language",
  "Mathematics",
  "Further Mathematics",
  "Physics",
  "Chemistry",
  "Biology",
  "Agricultural Science",
  "Economics",
  "Government",
  "Civic Education",
  "Literature in English",
  "Geography",
  "History",
  "Commerce",
  "Financial Accounting",
  "Computer Studies",
  "Data Processing",
  "Technical Drawing",
  "Health Education",
  "Christian Religious Studies",
  "Islamic Religious Studies",
];

export const NABTEB_SUBJECTS: readonly string[] = [
  "English Language",
  "Mathematics",
  "Physics",
  "Chemistry",
  "Biology",
  "Agricultural Science",
  "Economics",
  "Civic Education",
  "Commerce",
  "Financial Accounting",
  "Computer Studies",
  "Data Processing",
  "Technical Drawing",
  "Building Technology",
  "Electrical Installation & Maintenance",
  "Mechanical Craft Practice",
  "Entrepreneurship",
];

export const JAMB_SUBJECTS: readonly string[] = [
  "Use of English",
  "English Language",
  "Mathematics",
  "Physics",
  "Chemistry",
  "Biology",
  "Agricultural Science",
  "Economics",
  "Government",
  "Literature in English",
  "Geography",
  "History",
  "Commerce",
  "Principles of Accounts",
  "Computer Studies",
  "Christian Religious Studies",
  "Islamic Religious Studies",
];

export const POST_UTME_SUBJECTS: readonly string[] = [
  "English Language",
  "Mathematics",
  "Physics",
  "Chemistry",
  "Biology",
  "Economics",
  "Government",
  "Literature in English",
  "General Paper / Aptitude",
];

/** University-level Medical & Allied Health subjects (ordered with Anatomy first). */
export const UNIVERSITY_MEDICAL_SUBJECTS: readonly string[] = [
  "Human Anatomy",
  "Gross Anatomy",
  "Histology",
  "Embryology",
  "Neuroanatomy",
  "Human Physiology",
  "Medical Biochemistry",
  "Pathology",
  "General Pathology",
  "Systemic Pathology",
  "Chemical Pathology",
  "Haematology",
  "Medical Microbiology",
  "Bacteriology",
  "Virology",
  "Mycology",
  "Parasitology",
  "Immunology",
  "Pharmacology",
  "Clinical Pharmacology",
  "Therapeutics",
  "Community Medicine / Community Health",
  "Public Health",
  "Epidemiology",
  "Medical Statistics / Biostatistics",
  "Forensic Medicine and Toxicology",
  "Medical Ethics",
  "General Medicine",
  "Cardiology",
  "Respiratory Medicine / Pulmonology",
  "Gastroenterology",
  "Nephrology",
  "Neurology",
  "Endocrinology",
  "General Surgery",
  "Orthopaedic Surgery and Trauma",
  "Obstetrics",
  "Gynaecology",
  "General Paediatrics",
  "Psychiatry",
  "Radiology / Medical Imaging",
  "Medicine and Surgery",
  "Nursing",
  "Pharmacy",
  "Physiotherapy",
  "Medical Laboratory Science",
  "Dentistry",
  "Radiography",
  "Cell Biology",
  "Medical Genetics",
  "Clinical Skills and Simulation Labs",
];

/** Non-medical University / Tertiary subjects. */
export const UNIVERSITY_NON_MEDICAL_SUBJECTS: readonly string[] = [
  "Computer Science",
  "Software Engineering",
  "Information Technology",
  "Cybersecurity",
  "Data Science",
  "Artificial Intelligence",
  "Machine Learning",
  "Database Management Systems",
  "Operating Systems",
  "Computer Networks",
  "Electrical/Electronic Engineering",
  "Computer Engineering",
  "Mechatronics Engineering",
  "Mechanical Engineering",
  "Civil Engineering",
  "Chemical Engineering",
  "Petroleum Engineering",
  "Architecture",
  "Microbiology",
  "Biotechnology",
  "Statistics",
  "Geology",
  "Law",
  "Accounting",
  "Business Administration",
  "Banking and Finance",
  "Political Science",
  "Sociology",
  "Psychology",
  "International Relations",
  "Mass Communication",
  "Agricultural Economics",
  "Crop Science",
  "Animal Science",
];

export const ALL_UNIVERSITY_SUBJECTS: readonly string[] = [
  ...UNIVERSITY_MEDICAL_SUBJECTS,
  ...UNIVERSITY_NON_MEDICAL_SUBJECTS,
];

/** Subjects explicitly supported in Anatomy Steeplechase / Spotter simulations (Anatomy prioritised). */
export const STEEPLECHASE_ELIGIBLE_SUBJECTS: readonly string[] = [
  "Anatomy",
  "Human Anatomy",
  "Human Anatomy 1",
  "Human Anatomy 2",
  "Gross Anatomy",
  "Histology",
  "Embryology",
  "Neuroanatomy",
  "Pathology",
  "General Pathology",
  "Systemic Pathology",
  "Medical Microbiology",
  "Parasitology",
  "Haematology",
  "Human Physiology",
  "Physiology",
  "Clinical Skills and Simulation Labs",
  "Radiology / Medical Imaging",
  "Medicine and Surgery",
  "Dentistry",
];

/** Subjects explicitly supported in Clinical Lab Practical / OSCE features. */
export const CLINICAL_PRACTICAL_ELIGIBLE_SUBJECTS: readonly string[] = [
  ...STEEPLECHASE_ELIGIBLE_SUBJECTS,
  "Medical Biochemistry",
  "Pharmacology",
  "Clinical Pharmacology",
  "Chemical Pathology",
  "General Medicine",
  "General Surgery",
  "Obstetrics",
  "Gynaecology",
  "General Paediatrics",
  "Nursing",
  "Physiotherapy",
  "Medical Laboratory Science",
  "Pharmacy",
];

const EXAM_CODE_ALIASES: Record<string, string> = {
  "WAEC": "WAEC",
  "WAEC (WASSCE)": "WAEC",
  "WASSCE": "WAEC",
  "NECO": "NECO",
  "NECO (SSCE)": "NECO",
  "NABTEB": "NABTEB",
  "NABTEB (NBC / NTC)": "NABTEB",
  "JAMB": "JAMB",
  "JAMB (UTME)": "JAMB",
  "UTME": "JAMB",
  "POST_UTME": "POST_UTME",
  "POST-UTME": "POST_UTME",
  "POST-UTME SCREENING": "POST_UTME",
  "GCE": "WAEC",
  "GCE / PRIVATE": "WAEC",
  "UNIVERSITY": "UNIVERSITY",
  "UNIVERSITY_MEDICAL": "UNIVERSITY_MEDICAL",
};

const MEDICAL_KEYWORDS = [
  "anatomy",
  "histology",
  "embryology",
  "neuroanatomy",
  "physiology",
  "biochemistry",
  "pathology",
  "haematology",
  "hematology",
  "pharmacology",
  "microbiology",
  "bacteriology",
  "virology",
  "mycology",
  "parasitology",
  "immunology",
  "medicine",
  "mbbs",
  "bds",
  "surgery",
  "obstetrics",
  "gynaecology",
  "gynecology",
  "paediatrics",
  "pediatrics",
  "psychiatry",
  "radiology",
  "nursing",
  "pharmacy",
  "physiotherapy",
  "dentistry",
  "medical laboratory",
  "radiography",
  "clinical",
  "steeplechase",
  "osce",
  "anaesthesia",
  "ophthalmology",
  "cardiology",
  "nephrology",
  "neurology",
  "endocrinology",
  "epidemiology",
  "public health",
  "forensic medicine",
  "community health",
];

const STEEPLECHASE_KEYWORDS = [
  "anatomy",
  "histology",
  "embryology",
  "neuroanatomy",
  "pathology",
  "parasitology",
  "haematology",
  "hematology",
  "radiology",
  "osce",
  "clinical skills",
  "cadaver",
  "dissection",
  "osteology",
  "specimen",
  "gross ",
  "upper limb",
  "lower limb",
  "thorax",
  "abdomen",
  "pelvis",
  "head and neck",
  "brachial plexus",
];

/** Normalizes any exam type string/code to a canonical key. */
export function normalizeExamCode(codeOrLabel?: string | null): string {
  if (!codeOrLabel) return "";
  const upper = codeOrLabel.trim().toUpperCase();
  if (EXAM_CODE_ALIASES[upper]) return EXAM_CODE_ALIASES[upper];
  if (upper.includes("WAEC") || upper.includes("WASSCE")) return "WAEC";
  if (upper.includes("NECO")) return "NECO";
  if (upper.includes("NABTEB")) return "NABTEB";
  if (upper.includes("POST") && upper.includes("UTME")) return "POST_UTME";
  if (upper.includes("JAMB") || upper.includes("UTME")) return "JAMB";
  if (upper.includes("GCE")) return "WAEC";
  if (upper.includes("MEDICAL")) return "UNIVERSITY_MEDICAL";
  if (upper.includes("UNIV")) return "UNIVERSITY";
  return upper;
}

/** Returns true when the given category represents secondary / national school exams. */
export function isSecondaryExamCode(codeOrLabel?: string | null): boolean {
  const norm = normalizeExamCode(codeOrLabel);
  return SECONDARY_EXAM_CODES.has(norm);
}

/** Returns true if a subject name belongs to university medical/allied health disciplines. */
export function isMedicalSubject(subject?: string | null): boolean {
  if (!subject) return false;
  const lower = subject.trim().toLowerCase();
  // Pure secondary Biology / Health Education / Chemistry / Physics are NOT medical university subjects
  if (
    lower === "biology" ||
    lower === "health education" ||
    lower === "chemistry" ||
    lower === "physics" ||
    lower === "agricultural science"
  ) {
    return false;
  }
  return MEDICAL_KEYWORDS.some((kw) => lower.includes(kw));
}

/** Returns true if a subject is explicitly eligible for Steeplechase specimen practicals (Anatomy prioritised). */
export function isSteeplechaseEligibleSubject(
  subjectOrTitle?: string | null,
  academicCategoryOrCode?: string | null
): boolean {
  if (academicCategoryOrCode && isSecondaryExamCode(academicCategoryOrCode)) {
    return false;
  }
  if (!subjectOrTitle) return false;
  const lower = subjectOrTitle.trim().toLowerCase();
  // Never show steeplechase on pure secondary school subjects
  if (
    lower === "biology" ||
    lower === "physics" ||
    lower === "chemistry" ||
    lower === "mathematics" ||
    lower === "english language" ||
    lower === "further mathematics" ||
    lower === "agricultural science" ||
    lower === "health education" ||
    lower === "civic education" ||
    lower === "economics" ||
    lower === "government"
  ) {
    return false;
  }
  if (STEEPLECHASE_ELIGIBLE_SUBJECTS.some((s) => s.toLowerCase() === lower)) {
    return true;
  }
  return STEEPLECHASE_KEYWORDS.some((kw) => lower.includes(kw));
}

/** Returns true if a subject is eligible for clinical practical simulations. */
export function isClinicalPracticalEligibleSubject(
  subjectOrTitle?: string | null,
  academicCategoryOrCode?: string | null
): boolean {
  if (academicCategoryOrCode && isSecondaryExamCode(academicCategoryOrCode)) {
    return false;
  }
  if (!subjectOrTitle) return false;
  if (isSteeplechaseEligibleSubject(subjectOrTitle, academicCategoryOrCode)) return true;
  const lower = subjectOrTitle.trim().toLowerCase();
  return CLINICAL_PRACTICAL_ELIGIBLE_SUBJECTS.some((s) => s.toLowerCase() === lower);
}

/** Maps a collection's subject/title to the closest matching Steeplechase subject slug (prioritising Anatomy). */
export function resolveSteeplechaseSubjectParam(subjectOrTitle?: string | null): string {
  const lower = (subjectOrTitle || "").toLowerCase();
  if (lower.includes("neuroanatomy")) return "Neuroanatomy";
  if (lower.includes("histology")) return "Histology";
  if (lower.includes("embryology")) return "Embryology";
  if (lower.includes("anatomy")) return "Anatomy";
  if (lower.includes("pathology")) return "Pathology";
  if (lower.includes("physiology")) return "Physiology";
  if (lower.includes("microbiology") || lower.includes("parasitology")) return "Medical Microbiology";
  if (lower.includes("haematology") || lower.includes("hematology")) return "Haematology";
  return "Anatomy";
}

/**
 * Returns the strictly scoped list of subjects for a given exam category or library environment.
 */
export function getSubjectsForExamCode(
  examCodeOrCategory?: string | null,
  options?: { medicalOnly?: boolean }
): string[] {
  const norm = normalizeExamCode(examCodeOrCategory);

  switch (norm) {
    case "WAEC":
      return [...WAEC_SUBJECTS];
    case "NECO":
      return [...NECO_SUBJECTS];
    case "NABTEB":
      return [...NABTEB_SUBJECTS];
    case "JAMB":
      return [...JAMB_SUBJECTS];
    case "POST_UTME":
      return [...POST_UTME_SUBJECTS];
    case "UNIVERSITY_MEDICAL":
      return [...UNIVERSITY_MEDICAL_SUBJECTS];
    case "UNIVERSITY":
      return options?.medicalOnly ? [...UNIVERSITY_MEDICAL_SUBJECTS] : [...ALL_UNIVERSITY_SUBJECTS];
    default:
      return options?.medicalOnly ? [...UNIVERSITY_MEDICAL_SUBJECTS] : [...WAEC_SUBJECTS];
  }
}

/**
 * Checks if a subject is valid within a given exam category/library tier.
 * Used across search, filtering, upload forms, and bulk MCQ import validation.
 */
export function isSubjectValidForCategory(subject: string, examCodeOrCategory?: string | null): boolean {
  const cleanSubj = subject.trim().toLowerCase();
  if (!cleanSubj) return false;
  if (!examCodeOrCategory) return true;

  const norm = normalizeExamCode(examCodeOrCategory);
  if (isSecondaryExamCode(norm)) {
    // Strictly block any medical/university subject inside secondary exam categories
    if (isMedicalSubject(cleanSubj)) return false;
    const allowed = getSubjectsForExamCode(norm);
    return allowed.some((s) => s.toLowerCase() === cleanSubj);
  }

  if (norm === "UNIVERSITY_MEDICAL") {
    return isMedicalSubject(cleanSubj);
  }

  if (norm === "UNIVERSITY") {
    // University tier excludes secondary-only subjects
    const secondaryOnly = new Set([
      "civic education",
      "health education",
      "commerce",
      "principles of accounts",
      "use of english",
      "basic science",
      "basic technology",
    ]);
    return !secondaryOnly.has(cleanSubj);
  }

  return true;
}

/** Determines whether a library collection belongs in the Secondary/National hub vs University Library. */
export function isCollectionInSecondaryLibrary(col: {
  library_category?: string | null;
  exam_type?: { code?: string | null } | null;
  subject?: string | null;
  course_code?: string | null;
  institution?: unknown;
}): boolean {
  const cat = (col.library_category || "").toLowerCase();
  const examCode = normalizeExamCode(col.exam_type?.code);
  if (cat === "national" || cat === "secondary") return true;
  if (cat === "university" || cat === "medical") return false;
  if (isSecondaryExamCode(examCode)) return true;
  if (examCode === "UNIVERSITY") return false;
  if (col.course_code || col.institution) return false;
  if (isMedicalSubject(col.subject)) return false;
  return false;
}

/** Determines whether a library collection belongs in the University / Medical Library. */
export function isCollectionInUniversityLibrary(col: {
  library_category?: string | null;
  exam_type?: { code?: string | null } | null;
  subject?: string | null;
  course_code?: string | null;
  institution?: unknown;
}): boolean {
  const cat = (col.library_category || "").toLowerCase();
  const examCode = normalizeExamCode(col.exam_type?.code);
  if (cat === "national" || cat === "secondary") return false;
  if (isSecondaryExamCode(examCode)) return false;
  if (cat === "university" || cat === "medical") return true;
  if (examCode === "UNIVERSITY") return true;
  if (col.course_code || col.institution) return true;
  return isMedicalSubject(col.subject);
}

/** Syllabus topics for Secondary & Technical subjects (used alongside Subjects.tsx and DB topics). */
export const SUBJECT_SYLLABUS_TOPICS: Record<string, readonly string[]> = {
  "Mathematics": [
    "Number Bases", "Fractions, Decimals & Percentages", "Indices & Logarithms", "Sets & Venn Diagrams",
    "Surds", "Linear & Quadratic Equations", "Simultaneous Equations", "Inequalities",
    "Variation", "Sequences & Series (AP & GP)", "Plane Geometry & Circle Theorems", "Trigonometry",
    "Mensuration (Areas & Volumes)", "Coordinate Geometry", "Differentiation & Integration",
    "Probability & Statistics", "Vectors & Matrices",
  ],
  "English Language": [
    "Lexis & Structure", "Comprehension", "Summary Writing", "Essay & Letter Writing",
    "Oral English (Vowels, Consonants & Stress)", "Synonyms & Antonyms", "Idioms & Figurative Usage",
    "Concord & Sentence Structure", "Registers",
  ],
  "Use of English": [
    "Comprehension & Passage Analysis", "Lexis & Structure", "Antonyms & Synonyms",
    "Sentence Interpretation", "Oral Forms & Stress Patterns", "Cloze Passages",
  ],
  "Physics": [
    "Measurements & Units", "Vectors & Scalars", "Kinematics & Projectile Motion", "Newton's Laws & Momentum",
    "Work, Energy & Power", "Equilibrium of Forces", "Simple Harmonic Motion", "Heat & Thermodynamics",
    "Waves & Sound", "Light & Optics", "Electrostatics", "Current Electricity & Circuits",
    "Magnetism & Electromagnetic Induction", "Atomic & Nuclear Physics", "Electronics",
  ],
  "Chemistry": [
    "Particulate Nature of Matter", "Atomic Structure & Periodicity", "Chemical Bonding",
    "Stoichiometry & Mole Concept", "States of Matter & Gas Laws", "Acids, Bases & Salts",
    "Redox Reactions & Electrolysis", "Chemical Energetics", "Rates of Reaction & Equilibrium",
    "Metals & Non-Metals", "Organic Chemistry & Hydrocarbons", "Alkanols, Alkanoic Acids & Esters",
  ],
  "Biology": [
    "Cell Structure & Organisation", "Classification of Living Things", "Nutrition & Enzymes",
    "Cellular Respiration", "Transport Systems", "Excretion & Homeostasis",
    "Nervous & Hormonal Coordination", "Reproduction & Growth", "Genetics & Heredity",
    "Ecology & Conservation", "Adaptation & Evolution",
  ],
  "Further Mathematics": [
    "Polynomials & Partial Fractions", "Binomial Theorem", "Permutations & Combinations",
    "Trigonometric Identities & Equations", "Differential Calculus & Applications",
    "Integral Calculus", "Vectors in 2D & 3D", "Mechanics (Statics & Dynamics)",
    "Probability Distributions",
  ],
  "Agricultural Science": [
    "Soil Science & Fertility", "Crop Production & Management", "Plant Pests & Diseases",
    "Animal Husbandry & Nutrition", "Agricultural Ecology", "Agricultural Economics & Extension",
    "Farm Mechanization", "Genetics in Agriculture",
  ],
  "Economics": [
    "Basic Economic Concepts", "Demand & Supply Analysis", "Elasticity", "Theory of Consumer Behaviour",
    "Production & Cost Curves", "Market Structures", "National Income Accounting",
    "Money & Banking", "Public Finance & Taxation", "International Trade",
  ],
  "Government": [
    "Basic Concepts of Government", "Forms & Systems of Government", "Constitutionalism",
    "Separation of Powers & Rule of Law", "Pre-Colonial Nigerian Administration",
    "Colonial Rule & Nationalism", "Nigerian Constitutional Development",
    "Political Parties & Elections", "Public Administration & Foreign Policy",
  ],
  "Civic Education": [
    "Our Values & Citizenship", "Human Rights & Rule of Law", "Democracy & Electoral Processes",
    "Constituted Authority", "Youth Empowerment & Skills", "Traffic Regulations & Safety",
    "Nationalism & National Integration", "Public Service & Accountability",
  ],
  "Literature in English": [
    "Literary Appreciation & Figures of Speech", "Prose & Narrative Techniques",
    "African & Non-African Poetry", "Drama & Stagecraft", "Shakespearean Drama",
  ],
  "Geography": [
    "Map Reading & Interpretation", "Earthquakes, Volcanoes & Landforms", "Weather & Climate",
    "Vegetation & Soils", "Population & Settlement", "Agriculture, Industry & Transport",
    "Regional Geography of Nigeria & West Africa",
  ],
  "History": [
    "Sources of African History", "Early Civilisations & Kingdoms", "Trans-Saharan Trade",
    "European Penetration & Colonial Rule", "Nationalism & Independence Movements",
    "Post-Independence Nation Building",
  ],
  "Commerce": [
    "Introduction to Commerce & Production", "Occupation & Specialisation", "Home Trade & Retail",
    "Foreign Trade & Customs", "Banking & Insurance", "Transport & Warehousing",
    "Business Ownership & Capital", "Consumer Protection",
  ],
  "Financial Accounting": [
    "Double Entry Bookkeeping", "Ledger & Trial Balance", "Cash Book & Bank Reconciliation",
    "Control Accounts & Suspense Accounts", "Trading, Profit & Loss Accounts",
    "Balance Sheet Adjustments & Depreciation", "Partnership & Company Accounts",
    "Non-Profit & Incomplete Records",
  ],
  "Principles of Accounts": [
    "Double Entry Bookkeeping", "Trial Balance & Correction of Errors", "Bank Reconciliation Statements",
    "Control Accounts", "Final Accounts of a Sole Trader", "Depreciation & Accruals",
    "Partnership Accounts", "Manufacturing & Departmental Accounts",
  ],
  "Computer Studies": [
    "Hardware & Software Concepts", "Number Systems & Logic Gates", "Data Representation",
    "Operating Systems", "Networking & the Internet", "Databases & SQL Basics",
    "Algorithms, Flowcharts & Programming", "Cybersecurity & Computer Ethics",
  ],
  "Data Processing": [
    "Information & Data Concepts", "Relational Database Management", "Spreadsheets & Formulas",
    "Word Processing & Presentation", "Computer Networking", "Data Security & Maintenance",
    "Web Design Basics",
  ],
  "Technical Drawing": [
    "Geometrical Construction", "Tangency & Curves", "Orthographic Projection",
    "Isometric & Oblique Drawing", "Sectional Views", "Development of Surfaces",
    "Building & Machine Drawing Conventions",
  ],
  "Building Technology": [
    "Site Preparation & Setting Out", "Foundations & Substructures", "Walling & Masonry",
    "Concrete Technology & Mixes", "Roofing & Timber Construction", "Doors, Windows & Finishes",
    "Building Services & Safety",
  ],
  "Electrical Installation & Maintenance": [
    "Electrical Safety & Regulations", "Domestic & Industrial Wiring Systems",
    "Protective Devices (Fuses & Breakers)", "Alternating Current Circuits",
    "Transformers & Motors", "Earthing & Testing", "Fault Diagnosis & Repair",
  ],
  "Mechanical Craft Practice": [
    "Workshop Safety & Measuring Tools", "Bench Fitting & Hand Tools",
    "Lathe Turning & Milling Operations", "Heat Treatment of Metals",
    "Joining Processes (Welding, Brazing, Riveting)", "Bearings, Gears & Drives",
  ],
  "Entrepreneurship": [
    "Entrepreneurial Mindset & Innovation", "Business Opportunity Identification",
    "Feasibility Study & Business Plan", "Small Business Finance & Bookkeeping",
    "Marketing & Customer Relations", "Business Ethics & Legal Forms",
  ],
  "Health Education": [
    "Personal & Community Hygiene", "Human Systems & First Aid",
    "Nutrition & Deficiency Diseases", "Communicable & Non-Communicable Diseases",
    "Drug Abuse Prevention", "Environmental Sanitation",
  ],
  "Christian Religious Studies": [
    "Creation & Covenant", "Leadership in Israel (Moses, Joshua, David)",
    "The Synoptic Gospels & Parables", "Ministry, Death & Resurrection of Jesus",
    "Early Church & Missionary Journeys of Paul", "Christian Living & Social Responsibility",
  ],
  "Islamic Religious Studies": [
    "The Qur'an: Revelation & Preservation", "Selected Surahs & Tafsir",
    "Hadith Literature & Six Authentic Collections", "Articles of Faith (Iman)",
    "Pillars of Islam (Ibadah)", "Life of Prophet Muhammad (SAW) & Rightly Guided Caliphs",
    "Islamic Moral & Social Teachings",
  ],
  "General Paper / Aptitude": [
    "Quantitative Reasoning", "Verbal Reasoning & Logic", "Current Affairs & Nigerian Constitution",
    "Data Interpretation", "Critical Thinking",
  ],
};

const SUBJECT_TOPIC_ALIAS: Record<string, string> = {
  "human anatomy": "Human Anatomy 1",
  "human physiology": "Human Physiology",
  "medical biochemistry": "Medical Biochemistry",
  "accounting": "Financial Accounting",
};

/**
 * Resolves topics for any subject across WAEC, NECO, NABTEB, JAMB, Post-UTME, and University courses,
 * merging static taxonomy (`SUBJECT_SYLLABUS_TOPICS` + `Subjects.tsx`) with live database topics.
 */
export function getTopicsForSubject(
  subjectName: string,
  subjectedCatalog: ReadonlyArray<{ value: string; topics?: readonly string[] }> = [],
  dbTopics: readonly string[] = []
): string[] {
  const clean = subjectName.trim();
  if (!clean || clean.toLowerCase() === "all") return [];

  const lower = clean.toLowerCase();
  const collected = new Set<string>();

  // 1. Direct match in secondary/core syllabus topics
  for (const [key, list] of Object.entries(SUBJECT_SYLLABUS_TOPICS)) {
    if (key.toLowerCase() === lower) {
      list.forEach((t) => collected.add(t));
    }
  }

  // 2. Match in full Subjects.tsx catalog (direct or normalized alias)
  const aliased = SUBJECT_TOPIC_ALIAS[lower]?.toLowerCase();
  for (const item of subjectedCatalog) {
    const valLower = item.value.trim().toLowerCase();
    if (valLower === lower || (aliased && valLower === aliased) || valLower.startsWith(`${lower} `)) {
      (item.topics || []).forEach((t) => collected.add(t));
    }
  }

  // 3. Merge live DB topics for this subject
  dbTopics.forEach((t) => {
    if (t && t.trim()) collected.add(t.trim());
  });

  // 4. Guarantee non-empty general fallback so the Topic filter always stays usable
  if (collected.size === 0) {
    collected.add("Core Principles & Fundamentals");
    collected.add("Applied Concepts & Calculations");
    collected.add("Past Examination Focus Areas");
  }

  return Array.from(collected);
}
