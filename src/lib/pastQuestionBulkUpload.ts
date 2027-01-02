import * as XLSX from "xlsx";
import { supabase } from "@/integrations/supabase/client";
import {
  isSecondaryExamCode,
  isSubjectValidForCategory,
  normalizeExamCode,
} from "./academicTaxonomy";

export interface BulkMCQRow {
  id: string;
  rowNumber: number;
  examCategory: string;
  subject: string;
  question: string;
  optionA: string;
  optionB: string;
  optionC: string;
  optionD: string;
  correctAnswer: string;
  explanation: string;
  year: string;
  topic: string;
  errors: string[];
  warnings: string[];
  isDuplicate: boolean;
}

export interface BulkImportSummary {
  totalRows: number;
  importedCount: number;
  rejectedCount: number;
  submissionId?: string;
  rejectedDetails: Array<{ rowNumber: number; reason: string }>;
}

const VALID_EXAM_CATEGORIES = new Set([
  "WAEC",
  "NECO",
  "NABTEB",
  "JAMB",
  "POST_UTME",
  "UNIVERSITY",
]);

const HEADER_ALIASES: Record<string, string[]> = {
  examCategory: [
    "examination category",
    "exam category",
    "exam_category",
    "category",
    "exam body",
    "exam_body",
    "exam",
  ],
  subject: ["subject", "course", "subject name"],
  question: ["question", "question text", "question_text", "stem"],
  optionA: ["option a", "option_a", "a", "choice a"],
  optionB: ["option b", "option_b", "b", "choice b"],
  optionC: ["option c", "option_c", "c", "choice c"],
  optionD: ["option d", "option_d", "d", "choice d"],
  correctAnswer: ["correct answer", "correct_answer", "answer", "correct", "key"],
  explanation: ["explanation", "solution", "notes", "reason"],
  year: ["year", "exam year", "session"],
  topic: ["topic", "subtopic", "module"],
};

const TEMPLATE_COLUMNS = [
  "Examination Category",
  "Subject",
  "Question",
  "Option A",
  "Option B",
  "Option C",
  "Option D",
  "Correct Answer",
  "Explanation",
  "Year",
  "Topic",
];

const TEMPLATE_SAMPLE_ROWS = [
  [
    "WAEC",
    "Mathematics",
    "If 2x + 5 = 17, find the value of x.",
    "4",
    "5",
    "6",
    "7",
    "C",
    "Subtract 5 from both sides to get 2x = 12, then divide by 2 to get x = 6.",
    "2023",
    "Linear Equations",
  ],
  [
    "NECO",
    "Chemistry",
    "Which gas turns lime water milky?",
    "Oxygen",
    "Carbon(IV) oxide",
    "Nitrogen",
    "Hydrogen",
    "B",
    "Carbon(IV) oxide reacts with calcium hydroxide to form insoluble calcium trioxocarbonate(IV).",
    "2022",
    "Acids, Bases and Gases",
  ],
  [
    "NABTEB",
    "Physics",
    "What is the SI unit of electrical resistance?",
    "Volt",
    "Ampere",
    "Ohm",
    "Watt",
    "C",
    "Resistance is measured in Ohms (Ω), defined as volts per ampere.",
    "2023",
    "Current Electricity",
  ],
];

/** Downloads a sample CSV or Excel (.xlsx) bulk MCQ template with required headers. */
export function downloadBulkMCQTemplate(format: "csv" | "xlsx"): void {
  const ws = XLSX.utils.aoa_to_sheet([TEMPLATE_COLUMNS, ...TEMPLATE_SAMPLE_ROWS]);
  ws["!cols"] = [
    { wch: 22 },
    { wch: 20 },
    { wch: 48 },
    { wch: 20 },
    { wch: 20 },
    { wch: 20 },
    { wch: 20 },
    { wch: 16 },
    { wch: 44 },
    { wch: 10 },
    { wch: 24 },
  ];

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "MCQ Questions");

  if (format === "csv") {
    const csv = XLSX.utils.sheet_to_csv(ws);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "stem_genius_bulk_mcq_template.csv";
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  } else {
    XLSX.writeFile(wb, "stem_genius_bulk_mcq_template.xlsx");
  }
}

function resolveColumnValue(rowObj: Record<string, any>, aliases: string[]): string {
  const entries = Object.entries(rowObj);
  for (const [key, val] of entries) {
    const normKey = key.trim().toLowerCase().replace(/\s+/g, " ");
    if (aliases.includes(normKey)) {
      return String(val ?? "").trim();
    }
  }
  return "";
}

/** Normalizes a correct answer value into A/B/C/D when possible. */
export function normalizeCorrectAnswer(
  rawAnswer: string,
  options: { optionA: string; optionB: string; optionC: string; optionD: string }
): string {
  const cleaned = rawAnswer.trim();
  if (!cleaned) return "";

  const upper = cleaned.toUpperCase();
  if (["A", "B", "C", "D"].includes(upper)) return upper;

  const prefixMatch = upper.match(/^(?:OPTION\s*)?([ABCD])(?:[.):\s]|$)/);
  if (prefixMatch && ["A", "B", "C", "D"].includes(prefixMatch[1])) {
    return prefixMatch[1];
  }

  const lower = cleaned.toLowerCase();
  if (options.optionA && options.optionA.trim().toLowerCase() === lower) return "A";
  if (options.optionB && options.optionB.trim().toLowerCase() === lower) return "B";
  if (options.optionC && options.optionC.trim().toLowerCase() === lower) return "C";
  if (options.optionD && options.optionD.trim().toLowerCase() === lower) return "D";

  return cleaned;
}

/** Validates and marks errors/duplicates across all parsed bulk rows. */
export function revalidateBulkRows(
  rows: BulkMCQRow[],
  existingQuestionKeys: Set<string> = new Set(),
  options?: { libraryMode?: "secondary" | "university" | "all" }
): BulkMCQRow[] {
  const seenInFile = new Map<string, number>();

  return rows.map((row) => {
    const errors: string[] = [];
    const warnings: string[] = [];

    const normExam = normalizeExamCode(row.examCategory);
    if (!row.examCategory.trim()) {
      errors.push("Missing examination category");
    } else if (!VALID_EXAM_CATEGORIES.has(normExam)) {
      errors.push(`Unsupported exam category "${row.examCategory}" (use WAEC, NECO, NABTEB, JAMB, POST_UTME, or UNIVERSITY)`);
    } else if (options?.libraryMode === "secondary" && !isSecondaryExamCode(normExam)) {
      errors.push(`University category "${normExam}" is not allowed in the Secondary School upload section.`);
    } else if (options?.libraryMode === "university" && isSecondaryExamCode(normExam)) {
      errors.push(`Secondary exam "${normExam}" belongs in the Secondary/National section, not University Library.`);
    }

    if (!row.subject.trim()) {
      errors.push("Missing subject");
    } else if (normExam && VALID_EXAM_CATEGORIES.has(normExam) && !isSubjectValidForCategory(row.subject, normExam)) {
      errors.push(`Subject "${row.subject}" is not valid for ${normExam}`);
    }

    if (!row.question.trim()) {
      errors.push("Missing question text");
    } else if (row.question.trim().length < 8) {
      errors.push("Question text is too short");
    }

    if (!row.optionA.trim() || !row.optionB.trim() || !row.optionC.trim() || !row.optionD.trim()) {
      errors.push("All 4 options (A, B, C, D) are required");
    }

    const normAns = normalizeCorrectAnswer(row.correctAnswer, row);
    if (!["A", "B", "C", "D"].includes(normAns)) {
      errors.push(`Invalid correct answer "${row.correctAnswer || "blank"}" (must be A, B, C, or D)`);
    }

    if (row.year.trim()) {
      const yNum = Number(row.year.trim());
      if (!Number.isInteger(yNum) || yNum < 1960 || yNum > 2035) {
        errors.push(`Invalid year "${row.year}"`);
      }
    }

    const dedupeKey = `${normExam}::${row.subject.trim().toLowerCase()}::${row.question.trim().toLowerCase().replace(/\s+/g, " ")}`;
    let isDuplicate = false;
    if (row.question.trim()) {
      if (seenInFile.has(dedupeKey)) {
        isDuplicate = true;
        errors.push(`Duplicate of row ${seenInFile.get(dedupeKey)} in this file`);
      } else {
        seenInFile.set(dedupeKey, row.rowNumber);
      }
      if (existingQuestionKeys.has(dedupeKey)) {
        isDuplicate = true;
        warnings.push("Similar question already exists in the question bank");
      }
    }

    return {
      ...row,
      examCategory: normExam || row.examCategory.trim(),
      correctAnswer: ["A", "B", "C", "D"].includes(normAns) ? normAns : row.correctAnswer,
      errors,
      warnings,
      isDuplicate,
    };
  });
}

/** Parses an uploaded CSV or Excel (.xlsx / .xls) file into validated BulkMCQRow records. */
export async function parseBulkMCQFile(
  file: File,
  existingQuestionKeys: Set<string> = new Set(),
  options?: { libraryMode?: "secondary" | "university" | "all" }
): Promise<BulkMCQRow[]> {
  const ext = file.name.split(".").pop()?.toLowerCase() || "";
  if (!["csv", "xlsx", "xls"].includes(ext)) {
    throw new Error("Please upload a valid .csv, .xlsx, or .xls file.");
  }

  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: "array" });
  const firstSheetName = workbook.SheetNames[0];
  if (!firstSheetName) {
    throw new Error("The uploaded file contains no readable sheets.");
  }

  const sheet = workbook.Sheets[firstSheetName];
  const rawObjects = XLSX.utils.sheet_to_json<Record<string, any>>(sheet, { defval: "" });
  if (!rawObjects || rawObjects.length === 0) {
    throw new Error("The uploaded file has no question rows.");
  }

  // Verify minimum column presence on the first row keys
  const firstKeys = Object.keys(rawObjects[0] || {}).map((k) => k.trim().toLowerCase().replace(/\s+/g, " "));
  const hasQuestionCol = HEADER_ALIASES.question.some((a) => firstKeys.includes(a));
  if (!hasQuestionCol) {
    throw new Error(
      'Missing required "Question" column. Please download and follow the CSV/Excel template.'
    );
  }

  const mapped: BulkMCQRow[] = [];
  rawObjects.forEach((obj, idx) => {
    const question = resolveColumnValue(obj, HEADER_ALIASES.question);
    const examCategory = resolveColumnValue(obj, HEADER_ALIASES.examCategory);
    const subject = resolveColumnValue(obj, HEADER_ALIASES.subject);
    const optionA = resolveColumnValue(obj, HEADER_ALIASES.optionA);
    const optionB = resolveColumnValue(obj, HEADER_ALIASES.optionB);
    const optionC = resolveColumnValue(obj, HEADER_ALIASES.optionC);
    const optionD = resolveColumnValue(obj, HEADER_ALIASES.optionD);
    const correctAnswer = resolveColumnValue(obj, HEADER_ALIASES.correctAnswer);
    const explanation = resolveColumnValue(obj, HEADER_ALIASES.explanation);
    const year = resolveColumnValue(obj, HEADER_ALIASES.year);
    const topic = resolveColumnValue(obj, HEADER_ALIASES.topic);

    // Skip completely empty trailing rows
    if (!question && !examCategory && !subject && !optionA && !optionB && !optionC && !optionD) {
      return;
    }

    mapped.push({
      id: `row_${idx + 2}_${Math.random().toString(36).slice(2, 7)}`,
      rowNumber: idx + 2,
      examCategory,
      subject,
      question,
      optionA,
      optionB,
      optionC,
      optionD,
      correctAnswer,
      explanation,
      year,
      topic,
      errors: [],
      warnings: [],
      isDuplicate: false,
    });
  });

  if (mapped.length === 0) {
    throw new Error("No populated question rows were found in the file.");
  }

  return revalidateBulkRows(mapped, existingQuestionKeys, options);
}

/**
 * Imports validated MCQ rows in batches.
 * - Contributors (`mode === "submission"`) create a pending `user_submitted_collections`
 *   record and insert unpublished questions linked via `submission_id` for moderator approval.
 * - Admins (`mode === "admin_publish"`) insert verified & published questions directly.
 */
export async function submitBulkMCQs(params: {
  rows: BulkMCQRow[];
  mode: "submission" | "admin_publish";
  userId: string;
  collectionTitle?: string;
  compilerName?: string;
  institutionName?: string;
  examPeriod?: string;
}): Promise<BulkImportSummary> {
  const validRows = params.rows.filter((r) => r.errors.length === 0);
  const rejectedRows = params.rows.filter((r) => r.errors.length > 0);

  if (validRows.length === 0) {
    return {
      totalRows: params.rows.length,
      importedCount: 0,
      rejectedCount: rejectedRows.length,
      rejectedDetails: rejectedRows.map((r) => ({
        rowNumber: r.rowNumber,
        reason: r.errors.join("; "),
      })),
    };
  }

  // Load exam_types lookup from DB
  const { data: examTypesData, error: etErr } = await supabase
    .from("exam_types")
    .select("id, code, name");
  if (etErr) throw new Error("Failed to resolve examination categories: " + etErr.message);

  const examIdByCode = new Map<string, string>();
  for (const et of examTypesData || []) {
    examIdByCode.set(normalizeExamCode(et.code), et.id);
  }

  let submissionId: string | undefined;
  const primaryCategory = normalizeExamCode(validRows[0].examCategory);
  const isSecondary = isSecondaryExamCode(primaryCategory);

  if (params.mode === "submission") {
    const distinctSubjects = Array.from(new Set(validRows.map((r) => r.subject))).slice(0, 3).join(", ");
    const autoTitle =
      params.collectionTitle?.trim() ||
      `${primaryCategory} Bulk MCQ Pack — ${distinctSubjects} (${validRows.length} Qs)`;

    const { data: subRow, error: subErr } = await (supabase as any)
      .from("user_submitted_collections")
      .insert({
        submitted_by: params.userId,
        institution_name: params.institutionName?.trim() || (isSecondary ? `${primaryCategory} Examination Board` : "University Submission"),
        faculty: isSecondary ? "Secondary / National Exams" : "University Faculty",
        programme: isSecondary ? primaryCategory : "Undergraduate / Professional",
        academic_level: isSecondary ? "SSS 3 / Candidates" : "100L - 500L",
        exam_period: params.examPeriod || `${validRows.length} Bulk MCQs`,
        academic_session: validRows[0].year || String(new Date().getFullYear()),
        course_title: distinctSubjects || validRows[0].subject,
        question_formats: ["MCQ"],
        title: autoTitle,
        compiler_name: params.compilerName?.trim() || "STEM Genius Contributor",
        description: `Bulk CSV/Excel upload containing ${validRows.length} multiple-choice questions (${primaryCategory}).`,
        has_answers: true,
        has_marking_scheme: false,
        document_url: "bulk-mcq-import",
        library_category: isSecondary ? "national" : "university",
        status: "pending",
      })
      .select("id")
      .single();

    if (subErr) throw new Error("Failed to create moderation submission: " + subErr.message);
    submissionId = subRow?.id;
  }

  const isPublished = params.mode === "admin_publish";
  const rejectedDetails: Array<{ rowNumber: number; reason: string }> = rejectedRows.map((r) => ({
    rowNumber: r.rowNumber,
    reason: r.errors.join("; "),
  }));

  let importedCount = 0;
  const BATCH_SIZE = 40;

  for (let i = 0; i < validRows.length; i += BATCH_SIZE) {
    const chunk = validRows.slice(i, i + BATCH_SIZE);
    const questionPayloads: any[] = [];
    const mappedChunkRows: BulkMCQRow[] = [];

    for (const row of chunk) {
      const code = normalizeExamCode(row.examCategory);
      const examTypeId = examIdByCode.get(code) || examIdByCode.values().next().value;
      if (!examTypeId) {
        rejectedDetails.push({
          rowNumber: row.rowNumber,
          reason: `Exam type "${row.examCategory}" could not be mapped in database`,
        });
        continue;
      }

      const yearNum = row.year.trim() ? parseInt(row.year.trim(), 10) : null;
      mappedChunkRows.push(row);
      questionPayloads.push({
        exam_type_id: examTypeId,
        academic_category: isSecondaryExamCode(code) ? "secondary" : "university",
        submission_id: submissionId || null,
        subject: row.subject.trim(),
        topic: row.topic.trim() || null,
        year: Number.isFinite(yearNum) ? yearNum : new Date().getFullYear(),
        paper_type: "Paper 1 (MCQ)",
        question_number: row.rowNumber - 1,
        question_format: "mcq",
        question_text: row.question.trim(),
        explanation: row.explanation.trim() || null,
        difficulty: "medium",
        points: 1,
        source_attribution: params.compilerName?.trim() || "Bulk Upload",
        is_verified: isPublished,
        is_published: isPublished,
        created_by: params.userId,
      });
    }

    if (questionPayloads.length === 0) continue;

    const { data: insertedQuestions, error: qInsertErr } = await (supabase as any)
      .from("past_questions")
      .insert(questionPayloads)
      .select("id");

    if (qInsertErr) {
      throw new Error(`Batch insert failed at row ${chunk[0].rowNumber}: ${qInsertErr.message}`);
    }

    const optionPayloads: any[] = [];
    (insertedQuestions || []).forEach((qRow: { id: string }, idx: number) => {
      const src = mappedChunkRows[idx];
      if (!src || !qRow?.id) return;
      const correctLetter = src.correctAnswer.trim().toUpperCase();
      const letters = [
        { letter: "A", text: src.optionA.trim() },
        { letter: "B", text: src.optionB.trim() },
        { letter: "C", text: src.optionC.trim() },
        { letter: "D", text: src.optionD.trim() },
      ];
      letters.forEach((opt, optIdx) => {
        optionPayloads.push({
          question_id: qRow.id,
          option_letter: opt.letter,
          option_text: opt.text,
          is_correct: opt.letter === correctLetter,
          order_index: optIdx,
        });
      });
    });

    if (optionPayloads.length > 0) {
      const { error: optErr } = await supabase
        .from("past_question_options")
        .insert(optionPayloads);
      if (optErr) {
        throw new Error(`Failed saving options for batch starting at row ${chunk[0].rowNumber}: ${optErr.message}`);
      }
    }

    importedCount += (insertedQuestions || []).length;
  }

  return {
    totalRows: params.rows.length,
    importedCount,
    rejectedCount: rejectedDetails.length,
    submissionId,
    rejectedDetails,
  };
}
