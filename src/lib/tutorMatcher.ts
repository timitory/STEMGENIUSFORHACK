import { fetchTutors } from "@/lib/tutorService";
import { TutorProfile } from "@/types/tutorMarketplace";

export interface TutorMatchQuery {
  subject?: string | null;
  topics?: Array<string | null | undefined>;
  examBody?: string | null;
  category?: string | null;
  courseCode?: string | null;
  title?: string | null;
  description?: string | null;
  limit?: number;
}

export interface MatchedTutorResult {
  tutor: TutorProfile;
  score: number;
  matchedTerms: string[];
  matchKind: "exact" | "topic" | "related";
}

let cachedTutors: TutorProfile[] | null = null;
let cachedAt = 0;
const CACHE_TTL_MS = 60_000;

export async function getVerifiedTutorsCached(forceRefresh = false): Promise<TutorProfile[]> {
  const now = Date.now();
  if (!forceRefresh && cachedTutors && now - cachedAt < CACHE_TTL_MS) {
    return cachedTutors;
  }
  const list = await fetchTutors();
  cachedTutors = list;
  cachedAt = now;
  return list;
}

const RELATED_DOMAIN_MAP: Record<string, string[]> = {
  anatomy: ["biology", "biochemistry", "medicine", "physiology", "physiotherapy", "health", "clinical", "nursing"],
  physiology: ["anatomy", "biology", "biochemistry", "medicine", "physiotherapy", "health"],
  biochemistry: ["chemistry", "biology", "anatomy", "physiology", "medicine"],
  pathology: ["biology", "anatomy", "medicine", "microbiology", "clinical"],
  pharmacology: ["chemistry", "biochemistry", "medicine", "pharmacy", "biology"],
  microbiology: ["biology", "chemistry", "biochemistry", "pathology"],
  calculus: ["mathematics", "physics", "engineering", "further mathematics"],
  algebra: ["mathematics", "further mathematics", "computer science"],
  mechanics: ["physics", "mathematics", "mechanical engineering", "engineering"],
  "organic chemistry": ["chemistry", "biochemistry"],
  "computer science": ["programming", "python", "algorithms", "information technology", "mathematics"],
};

const TEXTBOOK_CATEGORY_KEYWORDS = [
  "textbook",
  "book",
  "past question",
  "study guide",
  "academic",
  "educational",
  "stem",
  "course material",
  "notes",
  "manual",
  "ebook",
];

/**
 * Checks whether a marketplace product looks like an academic book / study resource
 * eligible for automatic tutor recommendations.
 */
export function isAcademicResourceListing(book: {
  category?: string | null;
  product_type?: string | null;
  title?: string | null;
  description?: string | null;
}): boolean {
  const combined = `${book.category || ""} ${book.product_type || ""} ${book.title || ""}`.toLowerCase();
  if (["ebook", "book", "document", "course", "pdf"].includes((book.product_type || "").toLowerCase())) {
    return true;
  }
  if (TEXTBOOK_CATEGORY_KEYWORDS.some((kw) => combined.includes(kw))) {
    return true;
  }
  return false;
}

function normalizeTokens(input: Array<string | null | undefined>): string[] {
  const stopWords = new Set(["and", "the", "for", "with", "past", "questions", "exam", "paper", "level", "year", "course", "study", "guide", "introduction", "basic", "advanced", "part", "book", "edition"]);
  const out = new Set<string>();
  input.forEach((raw) => {
    if (!raw) return;
    const cleaned = raw.trim().toLowerCase();
    if (!cleaned || cleaned === "all") return;
    out.add(cleaned);
    cleaned
      .split(/[\s,;/()\-:|]+/)
      .map((w) => w.trim())
      .filter((w) => w.length >= 3 && !stopWords.has(w))
      .forEach((w) => out.add(w));
  });
  return Array.from(out);
}

/**
 * Matches verified tutors against a past question, course, or textbook context.
 */
export async function matchTutorsToContent(query: TutorMatchQuery): Promise<MatchedTutorResult[]> {
  const tutors = await getVerifiedTutorsCached();
  if (tutors.length === 0) return [];

  const primaryTerms = normalizeTokens([query.subject, ...(query.topics || []), query.courseCode]);
  const secondaryTerms = normalizeTokens([query.category, query.title, query.description]);
  const allTerms = Array.from(new Set([...primaryTerms, ...secondaryTerms]));
  const examTerm = (query.examBody || "").trim().toLowerCase();

  // Expand related terms from domain dictionary
  const relatedTerms = new Set<string>();
  allTerms.forEach((term) => {
    const mapped = RELATED_DOMAIN_MAP[term];
    if (mapped) mapped.forEach((m) => relatedTerms.add(m));
  });

  const scored: MatchedTutorResult[] = tutors.map((tutor) => {
    let score = 0;
    const matchedTerms = new Set<string>();
    let matchKind: "exact" | "topic" | "related" = "related";

    const tutorSubjects = (tutor.subjects || []).map((s) => s.toLowerCase());
    const tutorTopics = (tutor.topics || []).map((t) => t.toLowerCase());
    const tutorExams = (tutor.exam_types || []).map((e) => e.toLowerCase());
    const tutorProfileText = `${tutor.headline || ""} ${tutor.bio || ""}`.toLowerCase();

    for (const term of primaryTerms) {
      if (tutorSubjects.some((s) => s === term || s.includes(term) || term.includes(s))) {
        score += 40;
        matchedTerms.add(term);
        matchKind = "exact";
      }
      if (tutorTopics.some((t) => t === term || t.includes(term) || term.includes(t))) {
        score += 30;
        matchedTerms.add(term);
        if (matchKind !== "exact") matchKind = "topic";
      }
      if (tutorProfileText.includes(term)) {
        score += 12;
        matchedTerms.add(term);
      }
    }

    for (const term of secondaryTerms) {
      if (tutorSubjects.some((s) => s === term || s.includes(term))) {
        score += 24;
        matchedTerms.add(term);
        if (matchKind === "related") matchKind = "topic";
      }
      if (tutorTopics.some((t) => t === term || t.includes(term))) {
        score += 18;
        matchedTerms.add(term);
        if (matchKind === "related") matchKind = "topic";
      }
      if (tutorProfileText.includes(term)) {
        score += 8;
        matchedTerms.add(term);
      }
    }

    if (examTerm && examTerm !== "all") {
      if (tutorExams.some((e) => examTerm.includes(e) || e.includes(examTerm))) {
        score += 15;
        matchedTerms.add(query.examBody!.trim());
      }
    }

    for (const rel of relatedTerms) {
      if (tutorSubjects.some((s) => s.includes(rel)) || tutorProfileText.includes(rel)) {
        score += 6;
      }
    }

    // Small tie-breaker by rating & experience
    score += Math.min(5, Number(tutor.rating_average || 0));

    return {
      tutor,
      score,
      matchedTerms: Array.from(matchedTerms).slice(0, 3),
      matchKind,
    };
  });

  // Prioritize strong direct matches first; if none exist, return top related/verified tutors cleanly
  const strongMatches = scored
    .filter((m) => m.matchedTerms.length > 0 || m.score >= 12)
    .sort((a, b) => b.score - a.score);

  const limit = query.limit ?? 3;
  if (strongMatches.length > 0) {
    return strongMatches.slice(0, limit);
  }

  return scored
    .sort((a, b) => b.score - a.score)
    .slice(0, Math.min(limit, 2));
}
