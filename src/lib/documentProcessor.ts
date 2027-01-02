import * as pdfjsLib from "pdfjs-dist";
import pdfWorkerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import mammoth from "mammoth";
import JSZip from "jszip";
import * as XLSX from "xlsx";
import { supabase } from "@/integrations/supabase/client";
import { AIDocument, DocumentProcessingStatus } from "@/types/aiChat";

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export const MAX_DOCUMENT_SIZE_BYTES = 50 * 1024 * 1024; // 50MB

export const SUPPORTED_EXTENSIONS = [
  "pdf",
  "docx",
  "txt",
  "md",
  "rtf",
  "pptx",
  "xlsx",
  "xls",
  "csv",
  "png",
  "jpg",
  "jpeg",
  "webp",
  "gif",
];

export interface ExtractedPagePayload {
  pageNumber: number;
  sectionHeading?: string;
  text: string;
  imageBase64?: string;
}

export function getFileExtension(fileName: string): string {
  const parts = fileName.toLowerCase().split(".");
  return parts.length > 1 ? parts.pop() || "" : "";
}

export function validateChatFile(file: File): { valid: boolean; error?: string } {
  if (file.size > MAX_DOCUMENT_SIZE_BYTES) {
    return {
      valid: false,
      error: `"${file.name}" is ${(file.size / (1024 * 1024)).toFixed(1)}MB, which exceeds the 50MB limit.`,
    };
  }

  const ext = getFileExtension(file.name);
  if (ext === "doc") {
    return {
      valid: false,
      error: `Legacy .doc format ("${file.name}") is not directly supported. Please save or export it as .docx or .pdf and upload again.`,
    };
  }
  if (ext === "ppt") {
    return {
      valid: false,
      error: `Legacy .ppt format ("${file.name}") is not directly supported. Please save or export it as .pptx or .pdf and upload again.`,
    };
  }

  const isSupportedMime =
    file.type.startsWith("image/") ||
    file.type === "application/pdf" ||
    file.type.includes("wordprocessingml") ||
    file.type.includes("presentationml") ||
    file.type.includes("spreadsheetml") ||
    file.type === "application/vnd.ms-excel" ||
    file.type.startsWith("text/");

  if (!SUPPORTED_EXTENSIONS.includes(ext) && !isSupportedMime) {
    return {
      valid: false,
      error: `Unsupported format ".${ext || "unknown"}". Supported formats: PDF, DOCX, PPTX, XLSX, XLS, CSV, TXT, MD, RTF, and images (PNG, JPG, WEBP, GIF).`,
    };
  }

  return { valid: true };
}

async function computeFileHash(buffer: ArrayBuffer): Promise<string | null> {
  try {
    const hashBuffer = await crypto.subtle.digest("SHA-256", buffer);
    return Array.from(new Uint8Array(hashBuffer))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
  } catch {
    return null;
  }
}

function stripRtfToText(rtf: string): string {
  return rtf
    .replace(/\{\*?\\[^{}]+}|[{}]|\\\n/g, "")
    .replace(/\\par[d]?/g, "\n")
    .replace(/\\tab/g, "\t")
    .replace(/\\'[0-9a-fA-F]{2}/g, " ")
    .replace(/\\[a-z]+-?\d* ?/g, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function htmlToStructuredMarkdown(html: string): string {
  const doc = new DOMParser().parseFromString(html, "text/html");
  const lines: string[] = [];

  const walk = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      const txt = node.textContent?.replace(/\s+/g, " ") || "";
      if (txt.trim()) lines.push(txt.trim());
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const el = node as HTMLElement;
    const tag = el.tagName.toLowerCase();

    if (/^h[1-6]$/.test(tag)) {
      const level = Number(tag[1]);
      lines.push(`\n${"#".repeat(level)} ${el.textContent?.trim() || ""}\n`);
    } else if (tag === "table") {
      const rows = Array.from(el.querySelectorAll("tr"));
      rows.forEach((tr, rIdx) => {
        const cells = Array.from(tr.querySelectorAll("th, td")).map((c) =>
          (c.textContent || "").replace(/\s+/g, " ").replace(/\|/g, "\\|").trim()
        );
        if (cells.length > 0) {
          lines.push(`| ${cells.join(" | ")} |`);
          if (rIdx === 0) {
            lines.push(`| ${cells.map(() => "---").join(" | ")} |`);
          }
        }
      });
      lines.push("");
    } else if (tag === "li") {
      lines.push(`- ${el.textContent?.replace(/\s+/g, " ").trim() || ""}`);
    } else if (tag === "p") {
      const text = el.textContent?.replace(/\s+/g, " ").trim();
      if (text) lines.push(`${text}\n`);
    } else {
      Array.from(el.childNodes).forEach(walk);
    }
  };

  Array.from(doc.body.childNodes).forEach(walk);
  return lines.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

async function extractPdfPages(buffer: ArrayBuffer): Promise<{
  pages: ExtractedPagePayload[];
  isScanned: boolean;
}> {
  const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(buffer) });
  const pdf = await loadingTask.promise;
  const totalPages = pdf.numPages;

  const pages: ExtractedPagePayload[] = [];
  let lowTextPageCount = 0;
  const maxOcrPages = 15; // Cap OCR image renders per upload to keep Edge Function fast
  let ocrImagesAttached = 0;

  for (let p = 1; p <= totalPages; p++) {
    const page = await pdf.getPage(p);
    const textContent = await page.getTextContent();
    let pageText = "";
    let lastY: number | null = null;

    for (const item of textContent.items as any[]) {
      if (!item || typeof item.str !== "string") continue;
      const y = item.transform?.[5];
      if (lastY !== null && typeof y === "number" && Math.abs(y - lastY) > 4) {
        pageText += "\n";
      } else if (pageText && !pageText.endsWith(" ") && !pageText.endsWith("\n")) {
        pageText += " ";
      }
      pageText += item.str;
      if (typeof y === "number") lastY = y;
    }

    const cleaned = pageText.replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim();
    const needsOcr = cleaned.length < 35;
    if (needsOcr) lowTextPageCount++;

    let imageBase64: string | undefined;
    if (needsOcr && ocrImagesAttached < maxOcrPages) {
      try {
        const viewport = page.getViewport({ scale: 1.5 });
        const canvas = document.createElement("canvas");
        canvas.width = Math.min(viewport.width, 1600);
        canvas.height = Math.min(viewport.height, 2200);
        const ctx = canvas.getContext("2d");
        if (ctx) {
          const scaleFactor = canvas.width / viewport.width;
          const scaledViewport = page.getViewport({ scale: 1.5 * scaleFactor });
          await page.render({ canvasContext: ctx, viewport: scaledViewport }).promise;
          imageBase64 = canvas.toDataURL("image/jpeg", 0.82);
          ocrImagesAttached++;
        }
      } catch (renderErr) {
        console.warn(`Could not render PDF page ${p} for OCR:`, renderErr);
      }
    }

    pages.push({
      pageNumber: p,
      text: cleaned,
      imageBase64,
    });
  }

  const isScanned = totalPages > 0 && lowTextPageCount / totalPages >= 0.5;
  return { pages, isScanned };
}

async function extractDocxPages(buffer: ArrayBuffer): Promise<ExtractedPagePayload[]> {
  const result = await mammoth.convertToHtml({ arrayBuffer: buffer });
  const markdown = htmlToStructuredMarkdown(result.value || "");
  if (!markdown) {
    const raw = await mammoth.extractRawText({ arrayBuffer: buffer });
    return [{ pageNumber: 1, sectionHeading: "Document", text: (raw.value || "").trim() }];
  }

  // Split into logical sections (~3500 chars each) so citations have clear section labels
  const sections = markdown.split(/(?=^#{1,3}\s+)/m).filter((s) => s.trim());
  if (sections.length === 0) {
    return [{ pageNumber: 1, sectionHeading: "Document", text: markdown }];
  }

  return sections.map((sec, idx) => {
    const firstHeading = sec.match(/^#{1,3}\s+(.+)$/m)?.[1]?.trim();
    return {
      pageNumber: idx + 1,
      sectionHeading: firstHeading || `Section ${idx + 1}`,
      text: sec.trim(),
    };
  });
}

async function extractPptxSlides(buffer: ArrayBuffer): Promise<ExtractedPagePayload[]> {
  const zip = await JSZip.loadAsync(buffer);
  const slideFiles = Object.keys(zip.files)
    .filter((name) => /^ppt\/slides\/slide\d+\.xml$/i.test(name))
    .sort((a, b) => {
      const numA = parseInt(a.match(/slide(\d+)\.xml/i)?.[1] || "0", 10);
      const numB = parseInt(b.match(/slide(\d+)\.xml/i)?.[1] || "0", 10);
      return numA - numB;
    });

  const pages: ExtractedPagePayload[] = [];
  const parser = new DOMParser();

  for (let i = 0; i < slideFiles.length; i++) {
    const xmlStr = await zip.files[slideFiles[i]].async("string");
    const xmlDoc = parser.parseFromString(xmlStr, "application/xml");
    const paragraphs = Array.from(xmlDoc.getElementsByTagName("a:p"));
    const lines: string[] = [];

    for (const p of paragraphs) {
      const texts = Array.from(p.getElementsByTagName("a:t")).map((t) => t.textContent || "");
      const line = texts.join("").trim();
      if (line) lines.push(line);
    }

    const slideNum = i + 1;
    const title = lines[0] || `Slide ${slideNum}`;
    const body = lines.join("\n");
    if (body.trim()) {
      pages.push({
        pageNumber: slideNum,
        sectionHeading: title.slice(0, 100),
        text: `## Slide ${slideNum}: ${title}\n\n${body}`,
      });
    }
  }

  return pages;
}

async function extractSpreadsheetPages(buffer: ArrayBuffer): Promise<ExtractedPagePayload[]> {
  const workbook = XLSX.read(buffer, { type: "array" });
  const pages: ExtractedPagePayload[] = [];

  workbook.SheetNames.forEach((sheetName, idx) => {
    const sheet = workbook.Sheets[sheetName];
    const rows: any[][] = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: "" });
    if (!rows || rows.length === 0) return;

    const maxRows = 250;
    const truncated = rows.length > maxRows;
    const sliced = rows.slice(0, maxRows);

    const header = (sliced[0] || []).map((c) => String(c ?? "").replace(/\|/g, "\\|").trim());
    const mdLines: string[] = [`### Sheet: ${sheetName} (${rows.length} rows)`];

    if (header.length > 0) {
      mdLines.push(`| ${header.join(" | ")} |`);
      mdLines.push(`| ${header.map(() => "---").join(" | ")} |`);
      for (let r = 1; r < sliced.length; r++) {
        const rowCells = header.map((_, cIdx) =>
          String(sliced[r]?.[cIdx] ?? "").replace(/\s+/g, " ").replace(/\|/g, "\\|").trim()
        );
        if (rowCells.some(Boolean)) {
          mdLines.push(`| ${rowCells.join(" | ")} |`);
        }
      }
    }

    if (truncated) {
      mdLines.push(`\n*Note: Showing first ${maxRows} of ${rows.length} rows in "${sheetName}".*`);
    }

    pages.push({
      pageNumber: idx + 1,
      sectionHeading: `Sheet: ${sheetName}`,
      text: mdLines.join("\n"),
    });
  });

  return pages;
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error(`Failed to read "${file.name}"`));
    reader.readAsDataURL(file);
  });
}

export async function processAndIndexChatFile(params: {
  file: File;
  conversationId: string;
  userId: string;
  onStatus?: (status: DocumentProcessingStatus, detail?: string) => void;
}): Promise<{ document: AIDocument; imageDataUrl?: string }> {
  const { file, conversationId, userId, onStatus } = params;
  const validation = validateChatFile(file);
  if (!validation.valid) {
    throw new Error(validation.error);
  }

  onStatus?.("uploading", "Uploading to secure storage...");

  const ext = getFileExtension(file.name);
  const buffer = await file.arrayBuffer();
  const fileHash = await computeFileHash(buffer);

  // Upload original file to private ai-chat-documents bucket
  const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
  const storagePath = `${userId}/${conversationId}/${Date.now()}-${safeName}`;
  const { error: uploadErr } = await supabase.storage
    .from("ai-chat-documents")
    .upload(storagePath, file, {
      contentType: file.type || "application/octet-stream",
      upsert: false,
    });

  if (uploadErr) {
    console.warn("Storage upload warning:", uploadErr);
  }

  onStatus?.("extracting", "Extracting content...");

  let isScanned = false;
  let extractionMethod = "client";
  let pages: ExtractedPagePayload[] = [];
  let imageDataUrl: string | undefined;

  if (file.type.startsWith("image/") || ["png", "jpg", "jpeg", "webp", "gif"].includes(ext)) {
    extractionMethod = "vision";
    imageDataUrl = await readFileAsDataUrl(file);
  } else if (ext === "pdf" || file.type === "application/pdf") {
    extractionMethod = "pdfjs";
    const pdfRes = await extractPdfPages(buffer);
    pages = pdfRes.pages;
    isScanned = pdfRes.isScanned;
  } else if (ext === "docx" || file.type.includes("wordprocessingml")) {
    extractionMethod = "mammoth_docx";
    pages = await extractDocxPages(buffer);
  } else if (ext === "pptx" || file.type.includes("presentationml")) {
    extractionMethod = "jszip_pptx";
    pages = await extractPptxSlides(buffer);
  } else if (["xlsx", "xls", "csv"].includes(ext) || file.type.includes("spreadsheetml")) {
    extractionMethod = "xlsx";
    pages = await extractSpreadsheetPages(buffer);
  } else {
    extractionMethod = "text";
    const rawText = new TextDecoder("utf-8", { fatal: false }).decode(buffer);
    const cleaned = ext === "rtf" ? stripRtfToText(rawText) : rawText.trim();
    pages = [{ pageNumber: 1, sectionHeading: file.name, text: cleaned }];
  }

  onStatus?.("chunking", isScanned ? "Running OCR & indexing..." : "Indexing for retrieval...");

  const { data, error } = await supabase.functions.invoke("process-document", {
    body: {
      conversationId,
      fileName: file.name,
      mimeType: file.type || `application/${ext || "octet-stream"}`,
      fileSize: file.size,
      storagePath: uploadErr ? null : storagePath,
      fileHash,
      isScanned,
      extractionMethod,
      pages,
      imageBase64: imageDataUrl || null,
    },
  });

  if (error || !data?.document) {
    throw new Error(data?.error || error?.message || `Failed to process "${file.name}"`);
  }

  onStatus?.("ready", "Ready");
  return {
    document: data.document as AIDocument,
    imageDataUrl,
  };
}

/**
 * Extracts readable, page-labeled text from an uploaded PDF/DOCX/PPTX/XLSX/TXT file
 * on the client for grounded AI quiz generation (including OCR fallback for scanned PDFs).
 */
export async function extractDocumentTextForAI(file: File): Promise<{
  text: string;
  pageCount: number;
  isScanned: boolean;
}> {
  const validation = validateChatFile(file);
  if (!validation.valid) {
    throw new Error(validation.error || "Unsupported file");
  }

  const ext = getFileExtension(file.name);
  const buffer = await file.arrayBuffer();
  let pages: ExtractedPagePayload[] = [];
  let isScanned = false;

  if (ext === "pdf" || file.type === "application/pdf") {
    try {
      const pdfRes = await extractPdfPages(buffer);
      pages = pdfRes.pages;
      isScanned = pdfRes.isScanned;
    } catch (err: any) {
      throw new Error(
        `Could not read PDF "${file.name}". It may be password-protected or corrupted (${err?.message || "invalid PDF"}).`
      );
    }

    // If scanned PDF with almost no selectable text, transcribe rendered page images via ai-helper OCR
    const rawCombinedLen = pages.reduce((acc, p) => acc + (p.text?.length || 0), 0);
    if (rawCombinedLen < 120) {
      const pagesWithImages = pages.filter((p) => p.imageBase64).slice(0, 6);
      if (pagesWithImages.length > 0) {
        const ocrTexts = await Promise.all(
          pagesWithImages.map(async (p) => {
            try {
              const { data, error } = await supabase.functions.invoke("ai-helper", {
                body: {
                  type: "homework",
                  imageBase64: p.imageBase64,
                  prompt: `Transcribe all text, headings, equations, and key diagrams visible on Page ${p.pageNumber} verbatim. Only report what is visibly present.`,
                },
              });
              if (!error && data?.response) {
                return { pageNumber: p.pageNumber, text: String(data.response) };
              }
            } catch {
              // ignore individual OCR failure
            }
            return { pageNumber: p.pageNumber, text: p.text };
          })
        );
        for (const ocr of ocrTexts) {
          const target = pages.find((p) => p.pageNumber === ocr.pageNumber);
          if (target && ocr.text.trim()) {
            target.text = ocr.text.trim();
          }
        }
      }
    }
  } else if (ext === "docx" || file.type.includes("wordprocessingml")) {
    pages = await extractDocxPages(buffer);
  } else if (ext === "pptx" || file.type.includes("presentationml")) {
    pages = await extractPptxSlides(buffer);
  } else if (["xlsx", "xls", "csv"].includes(ext) || file.type.includes("spreadsheetml")) {
    pages = await extractSpreadsheetPages(buffer);
  } else {
    const rawText = new TextDecoder("utf-8", { fatal: false }).decode(buffer);
    const cleaned = ext === "rtf" ? stripRtfToText(rawText) : rawText.trim();
    pages = [{ pageNumber: 1, sectionHeading: file.name, text: cleaned }];
  }

  const labeledText = pages
    .filter((p) => p.text && p.text.trim().length > 0)
    .map((p) => `--- Page ${p.pageNumber}${p.sectionHeading ? ` (${p.sectionHeading})` : ""} ---\n${p.text.trim()}`)
    .join("\n\n");

  if (labeledText.trim().length < 30) {
    throw new Error(
      `No readable text could be extracted from "${file.name}". If this is a scanned or password-protected PDF, please unlock it or use a clearer document.`
    );
  }

  return {
    text: labeledText,
    pageCount: pages.length,
    isScanned,
  };
}

