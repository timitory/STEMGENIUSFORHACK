import * as XLSX from "xlsx";

// ─────────────────────────────────────────────────────────────────────────────
// HH:MM:SS Countdown & Deadline Persistence
// ─────────────────────────────────────────────────────────────────────────────

export function formatHMS(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(Number.isFinite(totalSeconds) ? totalSeconds : 0));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  return [hrs, mins, secs].map((n) => n.toString().padStart(2, "0")).join(":");
}

export function computeRemainingSecondsFromDeadline(
  expiresAtIso: string | null | undefined,
  serverOffsetMs = 0
): number {
  if (!expiresAtIso) return 0;
  const endMs = new Date(expiresAtIso).getTime();
  if (!Number.isFinite(endMs)) return 0;
  const syncedNowMs = Date.now() + serverOffsetMs;
  return Math.max(0, Math.ceil((endMs - syncedNowMs) / 1000));
}

// ─────────────────────────────────────────────────────────────────────────────
// Safe Mathematical Expression Evaluator (NO eval(), NO Function())
// Supports: +, -, *, /, decimals, %, unary +/-, parentheses ( )
// ─────────────────────────────────────────────────────────────────────────────

export type CalcToken =
  | { type: "number"; value: number }
  | { type: "op"; value: "+" | "-" | "*" | "/" | "^" }
  | { type: "percent" }
  | { type: "factorial" }
  | { type: "func"; value: string }
  | { type: "lparen" }
  | { type: "rparen" };

export interface CalculatorEvalResult {
  ok: boolean;
  value?: number;
  formatted?: string;
  error?: string;
}

const CALC_FUNCTIONS = new Set([
  "sin",
  "cos",
  "tan",
  "asin",
  "acos",
  "atan",
  "log",
  "ln",
  "sqrt",
  "cbrt",
  "abs",
  "exp",
]);

function shouldInsertImplicitMultiply(prev: CalcToken | undefined, next: CalcToken): boolean {
  if (!prev) return false;
  const prevEndsValue =
    prev.type === "number" ||
    prev.type === "rparen" ||
    prev.type === "percent" ||
    prev.type === "factorial";
  const nextStartsValue =
    next.type === "number" || next.type === "lparen" || next.type === "func";
  return prevEndsValue && nextStartsValue;
}

function pushTokenWithImplicitMultiply(tokens: CalcToken[], next: CalcToken) {
  const prev = tokens[tokens.length - 1];
  if (shouldInsertImplicitMultiply(prev, next)) {
    tokens.push({ type: "op", value: "*" });
  }
  tokens.push(next);
}

export function tokenizeCalculatorExpression(raw: string): CalcToken[] {
  const expr = raw
    .replace(/×/g, "*")
    .replace(/÷/g, "/")
    .replace(/−/g, "-")
    .replace(/√/g, "sqrt")
    .replace(/π/g, "pi")
    .replace(/\s+/g, "");
  if (!expr) throw new Error("Empty expression");

  const tokens: CalcToken[] = [];
  let i = 0;

  while (i < expr.length) {
    const ch = expr[i];

    if ((ch >= "0" && ch <= "9") || ch === ".") {
      let numStr = "";
      let dotCount = 0;
      while (i < expr.length && ((expr[i] >= "0" && expr[i] <= "9") || expr[i] === ".")) {
        if (expr[i] === ".") dotCount++;
        if (dotCount > 1) throw new Error("Invalid decimal number");
        numStr += expr[i];
        i++;
      }
      if (numStr === ".") throw new Error("Invalid decimal number");
      const val = Number(numStr);
      if (!Number.isFinite(val)) throw new Error("Number out of range");
      pushTokenWithImplicitMultiply(tokens, { type: "number", value: val });
      continue;
    }

    if ((ch >= "a" && ch <= "z") || (ch >= "A" && ch <= "Z")) {
      let ident = "";
      while (i < expr.length && ((expr[i] >= "a" && expr[i] <= "z") || (expr[i] >= "A" && expr[i] <= "Z"))) {
        ident += expr[i].toLowerCase();
        i++;
      }
      if (ident === "pi") {
        pushTokenWithImplicitMultiply(tokens, { type: "number", value: Math.PI });
        continue;
      }
      if (ident === "e") {
        pushTokenWithImplicitMultiply(tokens, { type: "number", value: Math.E });
        continue;
      }
      if (CALC_FUNCTIONS.has(ident)) {
        pushTokenWithImplicitMultiply(tokens, { type: "func", value: ident });
        continue;
      }
      throw new Error(`Unsupported function "${ident}"`);
    }

    if (ch === "+" || ch === "-" || ch === "*" || ch === "/" || ch === "^") {
      tokens.push({ type: "op", value: ch });
      i++;
      continue;
    }

    if (ch === "%") {
      tokens.push({ type: "percent" });
      i++;
      continue;
    }

    if (ch === "!") {
      tokens.push({ type: "factorial" });
      i++;
      continue;
    }

    if (ch === "(") {
      pushTokenWithImplicitMultiply(tokens, { type: "lparen" });
      i++;
      continue;
    }

    if (ch === ")") {
      tokens.push({ type: "rparen" });
      i++;
      continue;
    }

    throw new Error(`Unsupported character "${ch}"`);
  }

  return tokens;
}

function computeFactorial(n: number): number {
  if (!Number.isInteger(n) || n < 0) {
    throw new Error("Factorial requires a non-negative integer");
  }
  if (n > 170) throw new Error("Factorial overflow");
  let res = 1;
  for (let k = 2; k <= n; k++) res *= k;
  return res;
}

export function evaluateCalculatorExpression(
  raw: string,
  options?: { angleMode?: "deg" | "rad" }
): CalculatorEvalResult {
  try {
    const angleMode = options?.angleMode ?? "deg";
    const toRad = (v: number) => (angleMode === "deg" ? (v * Math.PI) / 180 : v);
    const fromRad = (v: number) => (angleMode === "deg" ? (v * 180) / Math.PI : v);

    const tokens = tokenizeCalculatorExpression(raw);
    let pos = 0;

    const peek = () => tokens[pos];
    const consume = () => tokens[pos++];

    const parseExpression = (): number => {
      let left = parseTerm();
      while (pos < tokens.length) {
        const tok = peek();
        if (tok?.type === "op" && (tok.value === "+" || tok.value === "-")) {
          consume();
          const right = parseTerm();
          left = tok.value === "+" ? left + right : left - right;
        } else {
          break;
        }
      }
      return left;
    };

    const parseTerm = (): number => {
      let left = parseUnary();
      while (pos < tokens.length) {
        const tok = peek();
        if (tok?.type === "op" && (tok.value === "*" || tok.value === "/")) {
          consume();
          const right = parseUnary();
          if (tok.value === "/") {
            if (right === 0) throw new Error("Cannot divide by zero");
            left = left / right;
          } else {
            left = left * right;
          }
        } else {
          break;
        }
      }
      return left;
    };

    const parseUnary = (): number => {
      const tok = peek();
      if (tok?.type === "op" && (tok.value === "+" || tok.value === "-")) {
        consume();
        const inner = parseUnary();
        return tok.value === "-" ? -inner : inner;
      }
      return parsePower();
    };

    const parsePower = (): number => {
      const base = parsePostfix();
      const tok = peek();
      if (tok?.type === "op" && tok.value === "^") {
        consume();
        const exponent = parseUnary();
        const out = Math.pow(base, exponent);
        if (!Number.isFinite(out)) throw new Error("Result undefined or out of range");
        return out;
      }
      return base;
    };

    const parsePostfix = (): number => {
      let val = parsePrimary();
      while (peek()?.type === "percent" || peek()?.type === "factorial") {
        const tok = consume();
        if (tok.type === "percent") {
          val = val / 100;
        } else {
          val = computeFactorial(val);
        }
      }
      return val;
    };

    const applyFunc = (fn: string, arg: number): number => {
      switch (fn) {
        case "sin":
          return Math.sin(toRad(arg));
        case "cos":
          return Math.cos(toRad(arg));
        case "tan": {
          const rad = toRad(arg);
          if (Math.abs(Math.cos(rad)) < 1e-12) throw new Error("tan undefined at 90°/270°");
          return Math.tan(rad);
        }
        case "asin":
          if (arg < -1 || arg > 1) throw new Error("asin domain is [-1, 1]");
          return fromRad(Math.asin(arg));
        case "acos":
          if (arg < -1 || arg > 1) throw new Error("acos domain is [-1, 1]");
          return fromRad(Math.acos(arg));
        case "atan":
          return fromRad(Math.atan(arg));
        case "log":
          if (arg <= 0) throw new Error("log domain requires positive value");
          return Math.log10(arg);
        case "ln":
          if (arg <= 0) throw new Error("ln domain requires positive value");
          return Math.log(arg);
        case "sqrt":
          if (arg < 0) throw new Error("Square root of negative number is not real");
          return Math.sqrt(arg);
        case "cbrt":
          return Math.cbrt(arg);
        case "abs":
          return Math.abs(arg);
        case "exp":
          return Math.exp(arg);
        default:
          throw new Error(`Unsupported function "${fn}"`);
      }
    };

    const parsePrimary = (): number => {
      const tok = peek();
      if (!tok) throw new Error("Unexpected end of expression");
      if (tok.type === "number") {
        consume();
        return tok.value;
      }
      if (tok.type === "func") {
        consume();
        if (peek()?.type === "lparen") {
          consume();
          const arg = parseExpression();
          if (peek()?.type !== "rparen") {
            throw new Error(`Missing closing parenthesis after ${tok.value}(`);
          }
          consume();
          return applyFunc(tok.value, arg);
        }
        const arg = parseUnary();
        return applyFunc(tok.value, arg);
      }
      if (tok.type === "lparen") {
        consume();
        const inner = parseExpression();
        if (peek()?.type !== "rparen") {
          throw new Error("Missing closing parenthesis");
        }
        consume();
        return inner;
      }
      throw new Error("Invalid expression syntax");
    };

    const rawResult = parseExpression();
    if (pos < tokens.length) {
      throw new Error("Unexpected trailing tokens");
    }
    const result = Math.abs(rawResult) < 1e-13 ? 0 : rawResult;
    if (!Number.isFinite(result)) {
      throw new Error("Result is undefined or infinite");
    }

    const rounded = Number(result.toPrecision(12));
    return {
      ok: true,
      value: rounded,
      formatted: Number.isInteger(rounded) ? String(rounded) : String(rounded),
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Invalid expression",
    };
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Bulk Question Templates (CSV & Excel .xlsx) and Robust Row Validation
// ─────────────────────────────────────────────────────────────────────────────

export const BULK_TEMPLATE_HEADERS = [
  "question_number",
  "question_type",
  "question_text",
  "option_a",
  "option_b",
  "option_c",
  "option_d",
  "option_e",
  "correct_answer",
  "explanation",
  "marks",
  "topic",
] as const;

export const BULK_TEMPLATE_SAMPLE_ROWS = [
  {
    question_number: 1,
    question_type: "multiple_choice",
    question_text: "What is the SI unit of electric current?",
    option_a: "Volt",
    option_b: "Ampere",
    option_c: "Ohm",
    option_d: "Watt",
    option_e: "",
    correct_answer: "B",
    explanation: "Electric current is measured in Amperes (A) in the SI system.",
    marks: 10,
    topic: "Electricity & Magnetism",
  },
  {
    question_number: 2,
    question_type: "multiple_choice",
    question_text: "If f(x) = 3x^2 - 4x + 5, what is f'(2)?",
    option_a: "6",
    option_b: "8",
    option_c: "10",
    option_d: "12",
    option_e: "",
    correct_answer: "B",
    explanation: "f'(x) = 6x - 4, so f'(2) = 12 - 4 = 8.",
    marks: 10,
    topic: "Calculus",
  },
];

function escapeCsvCell(value: unknown): string {
  const str = String(value ?? "");
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function buildBulkTemplateCsv(): string {
  const headerLine = BULK_TEMPLATE_HEADERS.join(",");
  const rows = BULK_TEMPLATE_SAMPLE_ROWS.map((row) =>
    BULK_TEMPLATE_HEADERS.map((col) => escapeCsvCell((row as Record<string, unknown>)[col])).join(",")
  );
  return [headerLine, ...rows].join("\r\n");
}

export function buildBulkTemplateWorkbook(): XLSX.WorkBook {
  const wb = XLSX.utils.book_new();

  // Sheet 1: Questions
  const questionsSheet = XLSX.utils.json_to_sheet(BULK_TEMPLATE_SAMPLE_ROWS, {
    header: [...BULK_TEMPLATE_HEADERS],
  });
  questionsSheet["!cols"] = [
    { wch: 16 }, // question_number
    { wch: 18 }, // question_type
    { wch: 48 }, // question_text
    { wch: 22 }, // option_a
    { wch: 22 }, // option_b
    { wch: 22 }, // option_c
    { wch: 22 }, // option_d
    { wch: 18 }, // option_e
    { wch: 16 }, // correct_answer
    { wch: 44 }, // explanation
    { wch: 10 }, // marks
    { wch: 24 }, // topic
  ];
  XLSX.utils.book_append_sheet(wb, questionsSheet, "Questions");

  // Sheet 2: Instructions
  const instructionsRows = [
    ["STEM Genius Challenge Arena — Bulk Question Upload Guide", "", ""],
    ["Column Name", "Required?", "Accepted Format & Notes"],
    ["question_number", "Optional", "Sequential positive integer (1, 2, 3...)"],
    ["question_type", "Optional", "Use 'multiple_choice' (default)."],
    ["question_text", "Required", "Full question prompt text (must not be empty)."],
    ["option_a", "Required", "Answer choice A (at least 2 non-empty options required)."],
    ["option_b", "Required", "Answer choice B (at least 2 non-empty options required)."],
    ["option_c", "Optional", "Answer choice C (recommended for 4-option MCQs)."],
    ["option_d", "Optional", "Answer choice D."],
    ["option_e", "Optional", "Answer choice E (optional 5th choice)."],
    ["correct_answer", "Required", "Option letter (A, B, C, D, or E), 1-based number (1-5), or exact option text."],
    ["explanation", "Optional", "Solution explanation shown to participants after quiz submission."],
    ["marks", "Optional", "Positive integer points per question (defaults to 10 if blank)."],
    ["topic", "Optional", "Topic or sub-category tag for instructor organization."],
    ["", "", ""],
    ["Notes", "", "Keep header names on row 1 of the 'Questions' sheet. Remove sample rows before uploading if desired."],
  ];
  const instructionsSheet = XLSX.utils.aoa_to_sheet(instructionsRows);
  instructionsSheet["!cols"] = [{ wch: 22 }, { wch: 14 }, { wch: 70 }];
  XLSX.utils.book_append_sheet(wb, instructionsSheet, "Instructions");

  return wb;
}

export function triggerCsvTemplateDownload(filename = "stem-genius-quiz-template.csv"): void {
  const csv = buildBulkTemplateCsv();
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function triggerXlsxTemplateDownload(filename = "stem-genius-quiz-template.xlsx"): void {
  const wb = buildBulkTemplateWorkbook();
  XLSX.writeFile(wb, filename);
}

export interface ParsedQuizQuestionRow {
  rowNumber: number;
  question: string;
  options: string[];
  correctAnswer: number;
  points: number;
  explanation?: string;
  topic?: string;
}

export interface BulkRowValidationError {
  rowNumber: number;
  questionPreview: string;
  errors: string[];
}

export interface BulkQuestionParseResult {
  validQuestions: ParsedQuizQuestionRow[];
  invalidRows: BulkRowValidationError[];
  fileErrors: string[];
  totalRowsRead: number;
}

function normalizeHeader(key: string): string {
  return key.toLowerCase().trim().replace(/[\s-]+/g, "_");
}

function getNormalizedValue(record: Record<string, unknown>, aliases: string[]): string {
  for (const [rawKey, rawVal] of Object.entries(record)) {
    const norm = normalizeHeader(rawKey);
    if (aliases.includes(norm)) {
      return String(rawVal ?? "").trim();
    }
  }
  return "";
}

function resolveCorrectAnswerIndex(rawAnswer: string, options: string[]): number | null {
  const trimmed = rawAnswer.trim();
  if (!trimmed) return null;

  const upper = trimmed.toUpperCase();
  const letterMap: Record<string, number> = { A: 0, B: 1, C: 2, D: 3, E: 4 };
  if (upper in letterMap) {
    const idx = letterMap[upper];
    return idx < options.length ? idx : null;
  }

  const optMatch = upper.match(/^OPTION[_\s-]*([A-E1-5])$/);
  if (optMatch) {
    const token = optMatch[1];
    const idx = token in letterMap ? letterMap[token] : parseInt(token, 10) - 1;
    return idx >= 0 && idx < options.length ? idx : null;
  }

  if (/^\d+$/.test(trimmed)) {
    const oneBased = parseInt(trimmed, 10) - 1;
    if (oneBased >= 0 && oneBased < options.length) return oneBased;
    return null;
  }

  const textIdx = options.findIndex(
    (opt) => opt.toLowerCase().trim() === trimmed.toLowerCase()
  );
  return textIdx >= 0 ? textIdx : null;
}

export function validateBulkQuestionRecords(
  rawRecords: Record<string, unknown>[]
): BulkQuestionParseResult {
  const validQuestions: ParsedQuizQuestionRow[] = [];
  const invalidRows: BulkRowValidationError[] = [];
  const fileErrors: string[] = [];

  if (!rawRecords || rawRecords.length === 0) {
    return {
      validQuestions: [],
      invalidRows: [],
      fileErrors: ["The uploaded file contains no question rows."],
      totalRowsRead: 0,
    };
  }

  // Verify required columns exist on the header row
  const headerKeys = new Set(
    Object.keys(rawRecords[0] || {}).map((k) => normalizeHeader(k))
  );
  const hasQuestionCol = ["question_text", "question", "prompt", "q"].some((k) =>
    headerKeys.has(k)
  );
  const hasAnswerCol = ["correct_answer", "answer", "correct_option", "correct"].some((k) =>
    headerKeys.has(k)
  );
  const hasOptionCol = ["option_a", "option1", "option_1", "a"].some((k) =>
    headerKeys.has(k)
  );

  if (!hasQuestionCol || !hasAnswerCol || !hasOptionCol) {
    const missing: string[] = [];
    if (!hasQuestionCol) missing.push("question_text / question");
    if (!hasOptionCol) missing.push("option_a / option1");
    if (!hasAnswerCol) missing.push("correct_answer");
    fileErrors.push(
      `Missing required column(s): ${missing.join(", ")}. Download the CSV or Excel template for the expected column headers.`
    );
    return {
      validQuestions: [],
      invalidRows: [],
      fileErrors,
      totalRowsRead: rawRecords.length,
    };
  }

  const seenQuestions = new Map<string, number>();

  rawRecords.forEach((record, index) => {
    const rowNumber = index + 2; // 1-based sheet row including header
    const rowErrors: string[] = [];

    const qText = getNormalizedValue(record, ["question_text", "question", "prompt", "q"]);
    const qType = (
      getNormalizedValue(record, ["question_type", "type"]) || "multiple_choice"
    ).toLowerCase();
    const rawCorrect = getNormalizedValue(record, [
      "correct_answer",
      "answer",
      "correct_option",
      "correct",
    ]);
    const explanation = getNormalizedValue(record, ["explanation", "rationale", "note"]);
    const topic = getNormalizedValue(record, ["topic", "subject_topic", "category"]);
    const rawMarks = getNormalizedValue(record, ["marks", "points", "score"]);

    // Preserve empty slots vs populated slots accurately
    const rawOptionSlots = [
      getNormalizedValue(record, ["option_a", "option1", "option_1", "a"]),
      getNormalizedValue(record, ["option_b", "option2", "option_2", "b"]),
      getNormalizedValue(record, ["option_c", "option3", "option_3", "c"]),
      getNormalizedValue(record, ["option_d", "option4", "option_4", "d"]),
      getNormalizedValue(record, ["option_e", "option5", "option_5", "e"]),
    ];

    // Trim trailing empty options only while preserving slot letters A..E
    let lastNonEmpty = -1;
    for (let i = rawOptionSlots.length - 1; i >= 0; i--) {
      if (rawOptionSlots[i]) {
        lastNonEmpty = i;
        break;
      }
    }
    const candidateOptions = lastNonEmpty >= 0 ? rawOptionSlots.slice(0, lastNonEmpty + 1) : [];
    const populatedOptions = candidateOptions.filter(Boolean);

    if (!qText && populatedOptions.length === 0 && !rawCorrect) {
      return; // Skip completely blank separator rows
    }

    if (!qText) {
      rowErrors.push("Question text is empty.");
    } else {
      const normalizedQ = qText.toLowerCase().replace(/\s+/g, " ").trim();
      const firstSeenRow = seenQuestions.get(normalizedQ);
      if (firstSeenRow !== undefined) {
        rowErrors.push(`Duplicate question (already appears on row ${firstSeenRow}).`);
      } else {
        seenQuestions.set(normalizedQ, rowNumber);
      }
    }

    if (!["multiple_choice", "mcq", "single_choice"].includes(qType)) {
      rowErrors.push(`Unsupported question_type "${qType}". Only multiple_choice is supported.`);
    }

    if (populatedOptions.length < 2) {
      rowErrors.push("At least 2 non-empty options (e.g., option_a and option_b) are required.");
    }

    if (candidateOptions.some((opt, idx) => idx < lastNonEmpty && !opt)) {
      rowErrors.push("Blank option gap detected between populated options.");
    }

    const loweredOpts = populatedOptions.map((o) => o.toLowerCase());
    if (new Set(loweredOpts).size !== loweredOpts.length) {
      rowErrors.push("Duplicate answer options found in this question.");
    }

    const resolvedIdx = resolveCorrectAnswerIndex(rawCorrect, populatedOptions);
    if (resolvedIdx === null) {
      rowErrors.push(
        `Invalid correct_answer "${rawCorrect || "(blank)"}". Expected A-${String.fromCharCode(
          64 + Math.max(2, populatedOptions.length)
        )}, 1-${Math.max(2, populatedOptions.length)}, or exact option text.`
      );
    }

    let marks = 10;
    if (rawMarks) {
      const parsedMarks = Number(rawMarks);
      if (!Number.isInteger(parsedMarks) || parsedMarks <= 0) {
        rowErrors.push(`Invalid marks "${rawMarks}". Must be a positive whole number.`);
      } else {
        marks = parsedMarks;
      }
    }

    if (rowErrors.length > 0) {
      invalidRows.push({
        rowNumber,
        questionPreview: qText || `(Row ${rowNumber})`,
        errors: rowErrors,
      });
    } else {
      validQuestions.push({
        rowNumber,
        question: qText,
        options: populatedOptions,
        correctAnswer: resolvedIdx!,
        points: marks,
        explanation: explanation || undefined,
        topic: topic || undefined,
      });
    }
  });

  return {
    validQuestions,
    invalidRows,
    fileErrors,
    totalRowsRead: rawRecords.length,
  };
}

export async function parseAndValidateBulkQuestionsFile(
  file: File
): Promise<BulkQuestionParseResult> {
  const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
  if (!["csv", "xlsx", "xls"].includes(ext)) {
    return {
      validQuestions: [],
      invalidRows: [],
      fileErrors: ["Unsupported file format. Please upload a .csv, .xlsx, or .xls file."],
      totalRowsRead: 0,
    };
  }

  try {
    const buffer = await file.arrayBuffer();
    const workbook = XLSX.read(buffer, { type: "array" });
    const preferredSheetName =
      workbook.SheetNames.find((name) => name.toLowerCase() === "questions") ??
      workbook.SheetNames[0];

    if (!preferredSheetName) {
      return {
        validQuestions: [],
        invalidRows: [],
        fileErrors: ["No worksheets found in the uploaded file."],
        totalRowsRead: 0,
      };
    }

    const sheet = workbook.Sheets[preferredSheetName];
    const records = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, {
      defval: "",
      raw: false,
    });

    return validateBulkQuestionRecords(records);
  } catch (err) {
    return {
      validQuestions: [],
      invalidRows: [],
      fileErrors: [
        `Could not read "${file.name}": ${
          err instanceof Error ? err.message : "Corrupted or invalid spreadsheet file"
        }`,
      ],
      totalRowsRead: 0,
    };
  }
}
