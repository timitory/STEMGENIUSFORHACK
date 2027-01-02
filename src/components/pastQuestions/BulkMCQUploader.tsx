import { useState, useMemo } from "react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  AlertCircle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Loader2,
  Trash2,
  Upload,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import {
  downloadBulkMCQTemplate,
  parseBulkMCQFile,
  revalidateBulkRows,
  submitBulkMCQs,
  type BulkImportSummary,
  type BulkMCQRow,
} from "@/lib/pastQuestionBulkUpload";
import { getSubjectsForExamCode, normalizeExamCode } from "@/lib/academicTaxonomy";

interface BulkMCQUploaderProps {
  userId: string;
  mode: "submission" | "admin_publish";
  libraryMode?: "secondary" | "university" | "all";
  defaultCompilerName?: string;
  onSuccess?: (summary: BulkImportSummary) => void;
}

/**
 * Reusable CSV / Excel (.xlsx) bulk MCQ uploader with template downloads,
 * category-subject validation, inline error correction, preview, and summary reporting.
 */
export function BulkMCQUploader({
  userId,
  mode,
  libraryMode = "all",
  defaultCompilerName = "",
  onSuccess,
}: BulkMCQUploaderProps) {
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [rows, setRows] = useState<BulkMCQRow[]>([]);
  const [existingKeys, setExistingKeys] = useState<Set<string>>(new Set());
  const [parsing, setParsing] = useState(false);
  const [importing, setImporting] = useState(false);
  const [summary, setSummary] = useState<BulkImportSummary | null>(null);
  const [collectionTitle, setCollectionTitle] = useState("");
  const [compilerName, setCompilerName] = useState(defaultCompilerName);

  const validCount = useMemo(() => rows.filter((r) => r.errors.length === 0).length, [rows]);
  const invalidCount = useMemo(() => rows.filter((r) => r.errors.length > 0).length, [rows]);

  const loadExistingQuestionKeys = async (): Promise<Set<string>> => {
    try {
      const { data } = await supabase
        .from("past_questions")
        .select("subject, question_text, exam_types(code)")
        .limit(1500);
      const keys = new Set<string>();
      for (const item of (data || []) as any[]) {
        const code = normalizeExamCode(item?.exam_types?.code);
        const subj = String(item?.subject || "").trim().toLowerCase();
        const qText = String(item?.question_text || "").trim().toLowerCase().replace(/\s+/g, " ");
        if (qText) keys.add(`${code}::${subj}::${qText}`);
      }
      setExistingKeys(keys);
      return keys;
    } catch {
      return new Set();
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setSelectedFile(file);
    setSummary(null);
    setParsing(true);
    try {
      const dbKeys = await loadExistingQuestionKeys();
      const parsed = await parseBulkMCQFile(file, dbKeys, { libraryMode });
      setRows(parsed);
      const errCount = parsed.filter((r) => r.errors.length > 0).length;
      if (errCount > 0) {
        toast.warning(`Loaded ${parsed.length} rows (${errCount} need attention before submission).`);
      } else {
        toast.success(`Validated ${parsed.length} MCQ questions with zero errors!`);
      }
    } catch (err: any) {
      toast.error(err?.message || "Failed to parse spreadsheet");
      setRows([]);
    } finally {
      setParsing(false);
    }
  };

  const updateRowField = (rowId: string, field: keyof BulkMCQRow, value: string) => {
    setRows((prev) => {
      const next = prev.map((r) => (r.id === rowId ? { ...r, [field]: value } : r));
      return revalidateBulkRows(next, existingKeys, { libraryMode });
    });
  };

  const removeRow = (rowId: string) => {
    setRows((prev) => revalidateBulkRows(prev.filter((r) => r.id !== rowId), existingKeys, { libraryMode }));
  };

  const handleSubmitValidRows = async () => {
    if (validCount === 0) {
      toast.error("Please resolve validation errors or upload valid rows first.");
      return;
    }
    setImporting(true);
    try {
      const result = await submitBulkMCQs({
        rows,
        mode,
        userId,
        collectionTitle,
        compilerName,
      });
      setSummary(result);
      if (result.importedCount > 0) {
        toast.success(
          mode === "submission"
            ? `Submitted ${result.importedCount} MCQ questions for moderation approval!`
            : `Published ${result.importedCount} MCQ questions to the question bank!`
        );
      }
      onSuccess?.(result);
    } catch (err: any) {
      toast.error(err?.message || "Failed to import questions");
    } finally {
      setImporting(false);
    }
  };

  const allowedExamChoices =
    libraryMode === "secondary"
      ? ["WAEC", "NECO", "NABTEB", "JAMB", "POST_UTME"]
      : libraryMode === "university"
      ? ["UNIVERSITY"]
      : ["WAEC", "NECO", "NABTEB", "JAMB", "POST_UTME", "UNIVERSITY"];

  return (
    <div className="space-y-5">
      {/* Templates & Instructions */}
      <Card className="p-5 glass-card border-border/60 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-foreground flex items-center gap-2">
              <FileSpreadsheet className="w-4 h-4 text-primary" />
              Bulk MCQ Upload via CSV or Excel (.xlsx)
            </h3>
            <p className="text-xs text-muted-foreground mt-1">
              Required columns: Examination Category, Subject, Question, Option A–D, Correct Answer (A/B/C/D).
              Optional: Explanation, Year, Topic.
            </p>
          </div>
          <div className="flex flex-wrap gap-2 shrink-0">
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => downloadBulkMCQTemplate("csv")}
              className="text-xs gap-1.5"
            >
              <Download className="w-3.5 h-3.5" />
              CSV Template
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => downloadBulkMCQTemplate("xlsx")}
              className="text-xs gap-1.5"
            >
              <Download className="w-3.5 h-3.5" />
              Excel (.xlsx) Template
            </Button>
          </div>
        </div>

        {/* Metadata & File Picker */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="text-xs font-medium text-muted-foreground block mb-1">
              Batch Title (Optional)
            </label>
            <Input
              value={collectionTitle}
              onChange={(e) => setCollectionTitle(e.target.value)}
              placeholder="e.g. WAEC & NECO Biology 2020–2024 Pack"
              className="text-xs bg-secondary/40"
            />
          </div>
          <div>
            <label className="text-xs font-medium text-muted-foreground block mb-1">
              Contributor / Source Name
            </label>
            <Input
              value={compilerName}
              onChange={(e) => setCompilerName(e.target.value)}
              placeholder="e.g. Academic Study Group or Educator Name"
              className="text-xs bg-secondary/40"
            />
          </div>
        </div>

        <label className="flex flex-col items-center justify-center p-5 rounded-xl border-2 border-dashed border-border/60 hover:border-primary/50 bg-secondary/20 cursor-pointer transition-colors text-center">
          {parsing ? (
            <Loader2 className="w-6 h-6 animate-spin text-primary mb-1.5" />
          ) : (
            <Upload className="w-6 h-6 text-primary/80 mb-1.5" />
          )}
          <span className="text-xs font-semibold text-foreground">
            {selectedFile ? selectedFile.name : "Click to upload .csv or .xlsx question sheet"}
          </span>
          <span className="text-[11px] text-muted-foreground mt-0.5">
            Automatic validation checks fields, duplicates, and exam category-subject matching before saving
          </span>
          <input
            type="file"
            accept=".csv,.xlsx,.xls"
            onChange={handleFileChange}
            className="hidden"
          />
        </label>
      </Card>

      {/* Summary Banner after import */}
      {summary && (
        <Card className="p-4 border-emerald-500/40 bg-emerald-500/10 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-500" />
              <span className="text-sm font-bold text-foreground">Bulk Import Summary</span>
            </div>
            <div className="flex items-center gap-2 text-xs">
              <Badge className="bg-emerald-600 text-white border-0">{summary.importedCount} Imported</Badge>
              <Badge variant={summary.rejectedCount > 0 ? "destructive" : "outline"}>
                {summary.rejectedCount} Rejected
              </Badge>
            </div>
          </div>
          <p className="text-xs text-muted-foreground">
            {mode === "submission"
              ? "Accepted questions were queued in the administrator approval workflow and will go live once approved."
              : "Accepted questions are now live in the Past Questions Library."}
          </p>
          {summary.rejectedDetails.length > 0 && (
            <div className="text-xs text-red-400 space-y-0.5 max-h-28 overflow-y-auto pt-1">
              {summary.rejectedDetails.map((rej, idx) => (
                <p key={idx}>• Row {rej.rowNumber}: {rej.reason}</p>
              ))}
            </div>
          )}
        </Card>
      )}

      {/* Preview & Inline Error Correction Table */}
      {rows.length > 0 && (
        <Card className="p-4 sm:p-5 glass-card border-border/60 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <h4 className="text-sm font-bold text-foreground">Preview &amp; Inline Correction</h4>
              <Badge className="bg-emerald-500/15 text-emerald-400 border-emerald-500/30 text-xs">
                {validCount} Ready
              </Badge>
              {invalidCount > 0 && (
                <Badge className="bg-red-500/15 text-red-400 border-red-500/30 text-xs">
                  {invalidCount} With Errors
                </Badge>
              )}
            </div>

            <Button
              type="button"
              onClick={handleSubmitValidRows}
              disabled={importing || validCount === 0}
              className="bg-primary hover:bg-primary/90 text-primary-foreground text-xs gap-1.5"
            >
              {importing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
              {mode === "submission"
                ? `Submit ${validCount} Valid Question${validCount === 1 ? "" : "s"} for Review`
                : `Publish ${validCount} Valid Question${validCount === 1 ? "" : "s"}`}
            </Button>
          </div>

          <div className="space-y-3 max-h-[520px] overflow-y-auto pr-1">
            {rows.map((row) => {
              const hasErrors = row.errors.length > 0;
              const categorySubjects = getSubjectsForExamCode(row.examCategory);
              return (
                <div
                  key={row.id}
                  className={`p-3.5 rounded-xl border space-y-2.5 ${
                    hasErrors
                      ? "border-red-500/50 bg-red-500/5"
                      : row.warnings.length > 0
                      ? "border-amber-500/40 bg-amber-500/5"
                      : "border-emerald-500/30 bg-secondary/20"
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Badge variant="outline" className="text-[11px]">Row {row.rowNumber}</Badge>
                      {hasErrors ? (
                        <span className="inline-flex items-center gap-1 text-xs font-semibold text-red-400">
                          <XCircle className="w-3.5 h-3.5" /> Needs Fix
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-400">
                          <CheckCircle2 className="w-3.5 h-3.5" /> Valid MCQ
                        </span>
                      )}
                    </div>
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      className="h-7 w-7 text-muted-foreground hover:text-destructive"
                      onClick={() => removeRow(row.id)}
                      title="Remove row"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </Button>
                  </div>

                  {hasErrors && (
                    <div className="text-xs text-red-400 bg-red-500/10 rounded-lg px-2.5 py-1.5 flex items-start gap-1.5">
                      <AlertCircle className="w-3.5 h-3.5 mt-0.5 shrink-0" />
                      <span>{row.errors.join(" • ")}</span>
                    </div>
                  )}
                  {!hasErrors && row.warnings.length > 0 && (
                    <div className="text-xs text-amber-400 bg-amber-500/10 rounded-lg px-2.5 py-1.5">
                      {row.warnings.join(" • ")}
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                    <Select
                      value={allowedExamChoices.includes(row.examCategory) ? row.examCategory : ""}
                      onValueChange={(val) => updateRowField(row.id, "examCategory", val)}
                    >
                      <SelectTrigger className="h-8 text-xs">
                        <SelectValue placeholder={row.examCategory || "Exam Category"} />
                      </SelectTrigger>
                      <SelectContent>
                        {allowedExamChoices.map((c) => (
                          <SelectItem key={c} value={c}>{c}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>

                    <Select
                      value={categorySubjects.includes(row.subject) ? row.subject : ""}
                      onValueChange={(val) => updateRowField(row.id, "subject", val)}
                    >
                      <SelectTrigger className="h-8 text-xs">
                        <SelectValue placeholder={row.subject || "Subject"} />
                      </SelectTrigger>
                      <SelectContent className="max-h-60">
                        {categorySubjects.map((s) => (
                          <SelectItem key={s} value={s}>{s}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>

                    <Input
                      value={row.year}
                      onChange={(e) => updateRowField(row.id, "year", e.target.value)}
                      placeholder="Year (e.g. 2023)"
                      className="h-8 text-xs"
                    />

                    <Input
                      value={row.topic}
                      onChange={(e) => updateRowField(row.id, "topic", e.target.value)}
                      placeholder="Topic (optional)"
                      className="h-8 text-xs"
                    />
                  </div>

                  <Input
                    value={row.question}
                    onChange={(e) => updateRowField(row.id, "question", e.target.value)}
                    placeholder="Question text..."
                    className="h-8 text-xs font-medium"
                  />

                  <div className="grid grid-cols-1 sm:grid-cols-5 gap-2">
                    <Input
                      value={row.optionA}
                      onChange={(e) => updateRowField(row.id, "optionA", e.target.value)}
                      placeholder="Option A"
                      className="h-8 text-xs"
                    />
                    <Input
                      value={row.optionB}
                      onChange={(e) => updateRowField(row.id, "optionB", e.target.value)}
                      placeholder="Option B"
                      className="h-8 text-xs"
                    />
                    <Input
                      value={row.optionC}
                      onChange={(e) => updateRowField(row.id, "optionC", e.target.value)}
                      placeholder="Option C"
                      className="h-8 text-xs"
                    />
                    <Input
                      value={row.optionD}
                      onChange={(e) => updateRowField(row.id, "optionD", e.target.value)}
                      placeholder="Option D"
                      className="h-8 text-xs"
                    />
                    <Select
                      value={["A", "B", "C", "D"].includes(row.correctAnswer) ? row.correctAnswer : ""}
                      onValueChange={(val) => updateRowField(row.id, "correctAnswer", val)}
                    >
                      <SelectTrigger className="h-8 text-xs">
                        <SelectValue placeholder={`Ans: ${row.correctAnswer || "?"}`} />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="A">Correct: A</SelectItem>
                        <SelectItem value="B">Correct: B</SelectItem>
                        <SelectItem value="C">Correct: C</SelectItem>
                        <SelectItem value="D">Correct: D</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>

                  <Input
                    value={row.explanation}
                    onChange={(e) => updateRowField(row.id, "explanation", e.target.value)}
                    placeholder="Explanation (optional)"
                    className="h-8 text-xs"
                  />
                </div>
              );
            })}
          </div>
        </Card>
      )}
    </div>
  );
}
