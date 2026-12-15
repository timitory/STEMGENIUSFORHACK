import { useRef, useState } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import {
  AlertTriangle,
  Crop,
  Eye,
  EyeOff,
  Loader2,
  MapPin,
  Move,
  Plus,
  RotateCw,
  Sparkles,
  Trash2,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import {
  analyzeClinicalImageWithAi,
  updateImageAssetAnnotations,
} from "@/lib/clinicalMediaService";
import type {
  AiImageAnalysisDraft,
  ClinicalImageAsset,
  ImageCropRect,
  ImagePinAnnotation,
  StationSubAnswer,
  StationSubQuestion,
} from "@/types/clinicalLab";

export interface AnnotatedStationBundle {
  asset: ClinicalImageAsset;
  pins: ImagePinAnnotation[];
  cropRect: ImageCropRect | null;
  subQuestions: StationSubQuestion[];
  subAnswers: StationSubAnswer[];
}

interface ImageAnnotationEditorProps {
  asset: ClinicalImageAsset;
  initialPins?: ImagePinAnnotation[];
  initialCropRect?: ImageCropRect | null;
  initialSubQuestions?: StationSubQuestion[];
  initialSubAnswers?: StationSubAnswer[];
  primaryActionLabel?: string;
  onSave: (bundle: AnnotatedStationBundle) => Promise<void> | void;
  onCancel?: () => void;
}

const PIN_LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";

export function ImageAnnotationEditor({
  asset,
  initialPins,
  initialCropRect,
  initialSubQuestions,
  initialSubAnswers,
  primaryActionLabel = "Save Annotated Image & Questions",
  onSave,
  onCancel,
}: ImageAnnotationEditorProps) {
  const { toast } = useToast();
  const stageRef = useRef<HTMLDivElement | null>(null);

  const [pins, setPins] = useState<ImagePinAnnotation[]>(
    initialPins ?? asset.annotations ?? []
  );
  const [selectedPinId, setSelectedPinId] = useState<string | null>(
    (initialPins ?? asset.annotations)?.[0]?.id ?? null
  );
  const [toolMode, setToolMode] = useState<"pin" | "pan" | "crop">("pin");
  const [previewExamMode, setPreviewExamMode] = useState(false);

  // Viewport transforms (non-destructive)
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [draggingPan, setDraggingPan] = useState<{ x: number; y: number } | null>(null);
  const [rotation, setRotation] = useState<0 | 90 | 180 | 270>(
    initialCropRect?.rotation ?? 0
  );
  const [cropRect, setCropRect] = useState<ImageCropRect>(
    initialCropRect ?? { x: 0, y: 0, width: 100, height: 100, rotation: 0 }
  );
  const [cropEnabled, setCropEnabled] = useState(Boolean(initialCropRect && (initialCropRect.width < 100 || initialCropRect.height < 100)));

  // Multi-question & answer key pairs
  const [subQuestions, setSubQuestions] = useState<StationSubQuestion[]>(
    initialSubQuestions && initialSubQuestions.length > 0 ? initialSubQuestions : []
  );
  const [subAnswers, setSubAnswers] = useState<StationSubAnswer[]>(
    initialSubAnswers && initialSubAnswers.length > 0 ? initialSubAnswers : []
  );

  // AI Draft state (always requires educator review before publishing)
  const [aiLoading, setAiLoading] = useState(false);
  const [aiDraft, setAiDraft] = useState<AiImageAnalysisDraft | null>(
    asset.ai_analysis_draft ?? null
  );
  const [saving, setSaving] = useState(false);

  const imageSrc = asset.signed_url || asset.external_source_url || "";

  const handleImageClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (toolMode !== "pin" || !stageRef.current) return;
    const rect = stageRef.current.getBoundingClientRect();
    const relX = ((e.clientX - rect.left) / rect.width) * 100;
    const relY = ((e.clientY - rect.top) / rect.height) * 100;
    const x = Math.max(2, Math.min(98, Number(relX.toFixed(2))));
    const y = Math.max(2, Math.min(98, Number(relY.toFixed(2))));

    const nextIdx = pins.length;
    const letter = PIN_LETTERS[nextIdx] || `${nextIdx + 1}`;
    const pinId = `pin_${Date.now()}_${nextIdx}`;
    const newPin: ImagePinAnnotation = {
      id: pinId,
      label: `Pin ${letter}`,
      x,
      y,
      hint: "",
    };
    setPins((prev) => [...prev, newPin]);
    setSelectedPinId(pinId);

    // Automatically scaffold a matching identification question for this pin
    const qId = `sq_${Date.now()}_${nextIdx}`;
    const newQ: StationSubQuestion = {
      id: qId,
      pin_id: pinId,
      pin_label: newPin.label,
      order: subQuestions.length + 1,
      prompt: `Identify the anatomical structure marked ${newPin.label}.`,
      format: "short_answer",
      marks: 2,
    };
    const newA: StationSubAnswer = {
      question_id: qId,
      pin_id: pinId,
      format: "short_answer",
      marks: 2,
      correct_answer: { text: "", aliases: [] },
      explanation: "",
    };
    setSubQuestions((prev) => [...prev, newQ]);
    setSubAnswers((prev) => [...prev, newA]);
  };

  const addFollowUpQuestion = (pinId?: string | null) => {
    const pin = pins.find((p) => p.id === pinId);
    const qId = `sq_${Date.now()}_${subQuestions.length}`;
    const newQ: StationSubQuestion = {
      id: qId,
      pin_id: pin?.id || null,
      pin_label: pin?.label || null,
      order: subQuestions.length + 1,
      prompt: pin
        ? `State the clinical significance, blood supply, or nerve root associated with ${pin.label}.`
        : "Interpret the primary clinical or radiological finding shown.",
      format: "short_answer",
      marks: 2,
    };
    const newA: StationSubAnswer = {
      question_id: qId,
      pin_id: pin?.id || null,
      format: "short_answer",
      marks: 2,
      correct_answer: { text: "", aliases: [] },
      explanation: "",
    };
    setSubQuestions((prev) => [...prev, newQ]);
    setSubAnswers((prev) => [...prev, newA]);
  };

  const removeQuestion = (qId: string) => {
    setSubQuestions((prev) => prev.filter((q) => q.id !== qId));
    setSubAnswers((prev) => prev.filter((a) => a.question_id !== qId));
  };

  const removePin = (pinId: string) => {
    setPins((prev) => prev.filter((p) => p.id !== pinId));
    setSubQuestions((prev) => prev.filter((q) => q.pin_id !== pinId));
    setSubAnswers((prev) => prev.filter((a) => a.pin_id !== pinId));
    if (selectedPinId === pinId) setSelectedPinId(null);
  };

  const updateQuestion = (qId: string, patch: Partial<StationSubQuestion>) => {
    setSubQuestions((prev) => prev.map((q) => (q.id === qId ? { ...q, ...patch } : q)));
    if (patch.format || patch.marks !== undefined) {
      setSubAnswers((prev) =>
        prev.map((a) =>
          a.question_id === qId
            ? {
                ...a,
                format: patch.format ?? a.format,
                marks: patch.marks ?? a.marks,
              }
            : a
        )
      );
    }
  };

  const updateAnswer = (qId: string, text: string, aliasesCsv?: string, explanation?: string, selectedIndex?: number) => {
    setSubAnswers((prev) =>
      prev.map((a) => {
        if (a.question_id !== qId) return a;
        const aliases =
          aliasesCsv !== undefined
            ? aliasesCsv
                .split(",")
                .map((s) => s.trim())
                .filter(Boolean)
            : a.correct_answer.aliases || [];
        return {
          ...a,
          correct_answer: {
            ...a.correct_answer,
            text,
            aliases,
            ...(selectedIndex !== undefined ? { selectedIndex } : {}),
          },
          explanation: explanation !== undefined ? explanation : a.explanation,
        };
      })
    );
  };

  const handleRunAiDraft = async () => {
    setAiLoading(true);
    try {
      const result = await analyzeClinicalImageWithAi({
        imageAssetId: asset.id,
        imageUrl: imageSrc,
        subject: asset.anatomical_region || "Anatomy",
        topic: asset.anatomical_topic || asset.title,
        modality: asset.modality,
      });
      setAiDraft(result);
      toast({
        title: "AI Draft Analysis Ready",
        description: "Review all AI suggestions and uncertainty notes manually before saving.",
      });
    } catch (err) {
      toast({
        title: "AI Image Analysis Unavailable",
        description: err instanceof Error ? err.message : "Could not analyze image.",
        variant: "destructive",
      });
    } finally {
      setAiLoading(false);
    }
  };

  const adoptAiDraftQuestion = (draft: NonNullable<AiImageAnalysisDraft["draft_questions"]>[number]) => {
    const qId = `sq_${Date.now()}_${subQuestions.length}`;
    const targetPin = pins.find((p) => p.id === selectedPinId) || pins[0];
    setSubQuestions((prev) => [
      ...prev,
      {
        id: qId,
        pin_id: targetPin?.id || null,
        pin_label: targetPin?.label || null,
        order: prev.length + 1,
        prompt: draft.prompt,
        format: draft.format,
        options: draft.options,
        marks: draft.suggested_marks || 2,
      },
    ]);
    setSubAnswers((prev) => [
      ...prev,
      {
        question_id: qId,
        pin_id: targetPin?.id || null,
        format: draft.format,
        marks: draft.suggested_marks || 2,
        correct_answer:
          draft.format === "mcq" && draft.options
            ? {
                selectedIndex: Math.max(
                  0,
                  draft.options.findIndex(
                    (o) => o.toLowerCase() === draft.suggested_answer.toLowerCase()
                  )
                ),
                text: draft.suggested_answer,
              }
            : { text: draft.suggested_answer, aliases: [] },
        explanation: draft.explanation,
      },
    ]);
  };

  const handleCommitSave = async () => {
    if (subQuestions.length === 0) {
      toast({
        title: "Add at least one pin or question",
        description: "Click on the image to drop an anatomical pin, or add a clinical question.",
        variant: "destructive",
      });
      return;
    }
    const missingKey = subAnswers.find(
      (a) => a.format !== "mcq" && !(a.correct_answer.text || "").trim()
    );
    if (missingKey) {
      toast({
        title: "Answer key incomplete",
        description: "Every question needs a verified expected answer before saving.",
        variant: "destructive",
      });
      return;
    }

    setSaving(true);
    try {
      await updateImageAssetAnnotations(asset.id, pins, !previewExamMode);
      const finalCrop: ImageCropRect | null = cropEnabled || rotation !== 0
        ? { ...cropRect, rotation }
        : null;
      await onSave({
        asset: { ...asset, annotations: pins },
        pins,
        cropRect: finalCrop,
        subQuestions,
        subAnswers,
      });
    } catch (err) {
      toast({
        title: "Could not save annotation bundle",
        description: err instanceof Error ? err.message : "Save failed",
        variant: "destructive",
      });
    } finally {
      setSaving(false);
    }
  };

  const selectedPin = pins.find((p) => p.id === selectedPinId) || null;

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
      {/* Left: Interactive Zoom/Pan/Rotate/Crop/Pin Canvas */}
      <Card className="xl:col-span-7">
        <CardHeader className="pb-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle className="text-base">{asset.title}</CardTitle>
              <CardDescription className="text-xs">
                Click the image to place normalized examination pins. Coordinates scale identically on desktop & mobile.
              </CardDescription>
            </div>
            <Badge variant={previewExamMode ? "default" : "outline"} className="text-[11px]">
              {previewExamMode ? "Exam Preview (Answers Hidden)" : "Authoring Mode"}
            </Badge>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 pt-2">
            <Button
              size="sm"
              type="button"
              variant={toolMode === "pin" ? "default" : "outline"}
              className="h-7 px-2.5 text-xs gap-1"
              onClick={() => setToolMode("pin")}
            >
              <MapPin className="w-3.5 h-3.5" /> Drop Pin
            </Button>
            <Button
              size="sm"
              type="button"
              variant={toolMode === "pan" ? "default" : "outline"}
              className="h-7 px-2.5 text-xs gap-1"
              onClick={() => setToolMode("pan")}
            >
              <Move className="w-3.5 h-3.5" /> Pan
            </Button>
            <Button
              size="sm"
              type="button"
              variant={toolMode === "crop" ? "default" : "outline"}
              className="h-7 px-2.5 text-xs gap-1"
              onClick={() => {
                setToolMode("crop");
                setCropEnabled(true);
              }}
            >
              <Crop className="w-3.5 h-3.5" /> Crop Frame
            </Button>

            <div className="mx-1 h-4 w-px bg-border" />

            <Button size="sm" type="button" variant="outline" className="h-7 w-7 p-0" onClick={() => setZoom((z) => Math.max(1, Number((z - 0.25).toFixed(2))))}>
              <ZoomOut className="w-3.5 h-3.5" />
            </Button>
            <span className="text-xs font-mono w-10 text-center">{Math.round(zoom * 100)}%</span>
            <Button size="sm" type="button" variant="outline" className="h-7 w-7 p-0" onClick={() => setZoom((z) => Math.min(3.5, Number((z + 0.25).toFixed(2))))}>
              <ZoomIn className="w-3.5 h-3.5" />
            </Button>
            <Button
              size="sm"
              type="button"
              variant="outline"
              className="h-7 px-2 text-xs gap-1"
              onClick={() => setRotation((r) => (((r + 90) % 360) as 0 | 90 | 180 | 270))}
            >
              <RotateCw className="w-3.5 h-3.5" /> {rotation}°
            </Button>
            <Button
              size="sm"
              type="button"
              variant="outline"
              className="h-7 px-2 text-xs gap-1 sm:ml-auto"
              onClick={() => setPreviewExamMode((v) => !v)}
            >
              {previewExamMode ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
              {previewExamMode ? "Show Editor Keys" : "Preview Exam View"}
            </Button>
          </div>
        </CardHeader>

        <CardContent className="space-y-3">
          <div
            className="relative w-full h-[300px] sm:h-[380px] md:h-[460px] rounded-xl border bg-slate-950 overflow-hidden flex items-center justify-center select-none"
            style={{ touchAction: toolMode === "pan" ? "none" : "manipulation" }}
            onMouseDown={(e) => {
              if (toolMode === "pan") setDraggingPan({ x: e.clientX - pan.x, y: e.clientY - pan.y });
            }}
            onMouseMove={(e) => {
              if (draggingPan) setPan({ x: e.clientX - draggingPan.x, y: e.clientY - draggingPan.y });
            }}
            onMouseUp={() => setDraggingPan(null)}
            onMouseLeave={() => setDraggingPan(null)}
            onTouchStart={(e) => {
              if (toolMode === "pan" && e.touches.length === 1) {
                setDraggingPan({ x: e.touches[0].clientX - pan.x, y: e.touches[0].clientY - pan.y });
              }
            }}
            onTouchMove={(e) => {
              if (toolMode === "pan" && draggingPan && e.touches.length === 1) {
                setPan({ x: e.touches[0].clientX - draggingPan.x, y: e.touches[0].clientY - draggingPan.y });
              }
            }}
            onTouchEnd={() => setDraggingPan(null)}
          >
            <div
              ref={stageRef}
              onClick={handleImageClick}
              style={{
                transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom}) rotate(${rotation}deg)`,
              }}
              className={`relative inline-block max-w-full max-h-full transition-transform duration-100 ${
                toolMode === "pin" ? "cursor-crosshair" : toolMode === "pan" ? "cursor-grab" : "cursor-default"
              }`}
            >
              <img
                src={imageSrc}
                alt={asset.title}
                draggable={false}
                className="max-h-[430px] w-auto object-contain block"
                style={
                  cropEnabled
                    ? {
                        clipPath: `inset(${cropRect.y}% ${Math.max(0, 100 - cropRect.x - cropRect.width)}% ${Math.max(0, 100 - cropRect.y - cropRect.height)}% ${cropRect.x}%)`,
                      }
                    : undefined
                }
              />

              {/* Normalized percentage pin overlay */}
              {pins.map((pin) => {
                const isSelected = pin.id === selectedPinId;
                return (
                  <button
                    key={pin.id}
                    type="button"
                    onClick={(ev) => {
                      ev.stopPropagation();
                      setSelectedPinId(pin.id);
                    }}
                    style={{ left: `${pin.x}%`, top: `${pin.y}%` }}
                    className={`absolute -translate-x-1/2 -translate-y-1/2 flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold shadow-lg border transition ${
                      isSelected
                        ? "bg-amber-500 text-slate-950 border-white scale-110 z-20"
                        : "bg-slate-900/90 text-white border-emerald-400 hover:scale-105 z-10"
                    }`}
                  >
                    <span className="h-2 w-2 rounded-full bg-current" />
                    {pin.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Non-destructive crop sliders */}
          {toolMode === "crop" && (
            <div className="rounded-lg border p-3 bg-muted/20 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <div>
                <Label className="text-[11px]">Left Offset ({cropRect.x}%)</Label>
                <input
                  type="range"
                  min={0}
                  max={45}
                  value={cropRect.x}
                  onChange={(e) => setCropRect((c) => ({ ...c, x: Number(e.target.value) }))}
                  className="w-full"
                />
              </div>
              <div>
                <Label className="text-[11px]">Top Offset ({cropRect.y}%)</Label>
                <input
                  type="range"
                  min={0}
                  max={45}
                  value={cropRect.y}
                  onChange={(e) => setCropRect((c) => ({ ...c, y: Number(e.target.value) }))}
                  className="w-full"
                />
              </div>
              <div>
                <Label className="text-[11px]">Width ({cropRect.width}%)</Label>
                <input
                  type="range"
                  min={25}
                  max={100}
                  value={cropRect.width}
                  onChange={(e) => setCropRect((c) => ({ ...c, width: Number(e.target.value) }))}
                  className="w-full"
                />
              </div>
              <div>
                <Label className="text-[11px]">Height ({cropRect.height}%)</Label>
                <input
                  type="range"
                  min={25}
                  max={100}
                  value={cropRect.height}
                  onChange={(e) => setCropRect((c) => ({ ...c, height: Number(e.target.value) }))}
                  className="w-full"
                />
              </div>
            </div>
          )}

          {/* Pin list editor */}
          {selectedPin && !previewExamMode && (
            <div className="rounded-lg border bg-muted/20 p-3 flex flex-wrap items-end gap-2">
              <div className="w-28 space-y-1">
                <Label className="text-[11px]">Pin Label</Label>
                <Input
                  value={selectedPin.label}
                  onChange={(e) =>
                    setPins((prev) =>
                      prev.map((p) => (p.id === selectedPin.id ? { ...p, label: e.target.value } : p))
                    )
                  }
                  className="h-8 text-xs"
                />
              </div>
              <div className="flex-1 min-w-[160px] space-y-1">
                <Label className="text-[11px]">Optional Candidate Hint (shown if hints allowed)</Label>
                <Input
                  value={selectedPin.hint || ""}
                  onChange={(e) =>
                    setPins((prev) =>
                      prev.map((p) => (p.id === selectedPin.id ? { ...p, hint: e.target.value } : p))
                    )
                  }
                  placeholder="e.g. Passes deep to flexor retinaculum"
                  className="h-8 text-xs"
                />
              </div>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-8 text-xs gap-1"
                onClick={() => addFollowUpQuestion(selectedPin.id)}
              >
                <Plus className="w-3.5 h-3.5" /> Add Follow-Up Q
              </Button>
              <Button
                type="button"
                size="sm"
                variant="destructive"
                className="h-8 w-8 p-0"
                onClick={() => removePin(selectedPin.id)}
              >
                <Trash2 className="w-3.5 h-3.5" />
              </Button>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Right: Multi-Question Authoring & AI Draft Review */}
      <Card className="xl:col-span-5 flex flex-col">
        <CardHeader className="pb-2">
          <div className="flex items-center justify-between gap-2">
            <div>
              <CardTitle className="text-base">Linked Examination Questions</CardTitle>
              <CardDescription className="text-xs">
                {subQuestions.length} question{subQuestions.length === 1 ? "" : "s"} attached across {pins.length} pin{pins.length === 1 ? "" : "s"}
              </CardDescription>
            </div>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              className="gap-1.5 text-xs"
              onClick={handleRunAiDraft}
              disabled={aiLoading}
            >
              {aiLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
              AI Suggest Questions
            </Button>
          </div>
        </CardHeader>

        <CardContent className="space-y-4 flex-1 overflow-y-auto max-h-[580px]">
          {/* AI Suggestions Panel with explicit uncertainty disclaimer */}
          {aiDraft && !previewExamMode && (
            <div className="rounded-lg border border-primary/30 bg-primary/5 p-3 space-y-2 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-semibold flex items-center gap-1.5 text-primary">
                  <Sparkles className="w-3.5 h-3.5" />
                  AI Image Draft ({aiDraft.suggested_region || "Region Unspecified"})
                </span>
                <Badge variant="outline" className="text-[10px]">
                  Uncertainty: {aiDraft.uncertainty_level || "moderate"}
                </Badge>
              </div>
              <div className="flex items-start gap-1.5 rounded bg-amber-500/10 border border-amber-500/30 p-2 text-[11px] text-amber-700 dark:text-amber-300">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                <span>
                  {aiDraft.image_quality_note ||
                    "AI-suggested identifications are drafts only and must be verified by an educator before publishing."}
                  {aiDraft.uncertainty_warnings?.length
                    ? ` Caveats: ${aiDraft.uncertainty_warnings.join(" • ")}`
                    : ""}
                </span>
              </div>
              {(aiDraft.draft_questions || []).map((dq, i) => (
                <div key={i} className="rounded border bg-background p-2 space-y-1">
                  <div className="font-medium">{dq.prompt}</div>
                  <div className="text-muted-foreground">Suggested Key: {dq.suggested_answer}</div>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-6 text-[11px]"
                    onClick={() => adoptAiDraftQuestion(dq)}
                  >
                    + Import Draft for Review
                  </Button>
                </div>
              ))}
            </div>
          )}

          {subQuestions.length === 0 ? (
            <div className="rounded-lg border border-dashed p-6 text-center text-xs text-muted-foreground space-y-2">
              <p>Click on anatomical landmarks in the image to drop pins (Pin A, Pin B...), or add a standalone interpretation question.</p>
              <Button type="button" size="sm" variant="outline" onClick={() => addFollowUpQuestion(null)}>
                + Add Standalone Question
              </Button>
            </div>
          ) : (
            subQuestions.map((sq, idx) => {
              const ans = subAnswers.find((a) => a.question_id === sq.id);
              return (
                <div key={sq.id} className="rounded-lg border p-3 space-y-2.5 bg-card">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <Badge variant="secondary" className="text-[11px]">
                        Q{idx + 1}
                      </Badge>
                      {sq.pin_label && (
                        <Badge variant="outline" className="text-[11px]">
                          {sq.pin_label}
                        </Badge>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5">
                      <Select
                        value={sq.format}
                        onValueChange={(v) =>
                          updateQuestion(sq.id, { format: v as StationSubQuestion["format"] })
                        }
                      >
                        <SelectTrigger className="h-7 w-32 text-[11px]">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="short_answer">Short Answer</SelectItem>
                          <SelectItem value="mcq">Multiple Choice</SelectItem>
                          <SelectItem value="clinical_interpretation">Interpretation</SelectItem>
                        </SelectContent>
                      </Select>
                      <Input
                        type="number"
                        min={1}
                        max={20}
                        value={sq.marks}
                        onChange={(e) => updateQuestion(sq.id, { marks: Number(e.target.value) || 1 })}
                        className="h-7 w-14 text-xs"
                        title="Marks"
                      />
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        className="h-7 w-7 p-0 text-destructive"
                        onClick={() => removeQuestion(sq.id)}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </Button>
                    </div>
                  </div>

                  <div className="space-y-1">
                    <Label className="text-[11px]">Question Prompt</Label>
                    <Textarea
                      rows={2}
                      value={sq.prompt}
                      onChange={(e) => updateQuestion(sq.id, { prompt: e.target.value })}
                      className="text-xs"
                    />
                  </div>

                  {!previewExamMode && ans && (
                    <div className="rounded-md bg-muted/40 p-2.5 space-y-2 border">
                      {sq.format === "mcq" ? (
                        <div className="space-y-1.5">
                          <Label className="text-[11px]">Options (comma-separated)</Label>
                          <Input
                            value={(sq.options || []).join(", ")}
                            onChange={(e) =>
                              updateQuestion(sq.id, {
                                options: e.target.value.split(",").map((s) => s.trim()),
                              })
                            }
                            placeholder="Median nerve, Ulnar nerve, Radial nerve, Musculocutaneous nerve"
                            className="h-8 text-xs"
                          />
                          <Label className="text-[11px]">Correct Option Index (0-based)</Label>
                          <Input
                            type="number"
                            min={0}
                            value={ans.correct_answer.selectedIndex ?? 0}
                            onChange={(e) => {
                              const i = Number(e.target.value) || 0;
                              updateAnswer(
                                sq.id,
                                sq.options?.[i] || "",
                                undefined,
                                undefined,
                                i
                              );
                            }}
                            className="h-8 text-xs w-24"
                          />
                        </div>
                      ) : (
                        <>
                          <div className="space-y-1">
                            <Label className="text-[11px] font-semibold">Protected Answer Key *</Label>
                            <Input
                              value={ans.correct_answer.text || ""}
                              onChange={(e) => updateAnswer(sq.id, e.target.value)}
                              placeholder="e.g. Median nerve"
                              className="h-8 text-xs"
                            />
                          </div>
                          <div className="space-y-1">
                            <Label className="text-[11px]">Accepted Synonyms (comma-separated)</Label>
                            <Input
                              value={(ans.correct_answer.aliases || []).join(", ")}
                              onChange={(e) =>
                                updateAnswer(sq.id, ans.correct_answer.text || "", e.target.value)
                              }
                              placeholder="e.g. nervus medianus"
                              className="h-8 text-xs"
                            />
                          </div>
                        </>
                      )}
                      <div className="space-y-1">
                        <Label className="text-[11px]">Post-Exam Explanation</Label>
                        <Input
                          value={ans.explanation || ""}
                          onChange={(e) =>
                            updateAnswer(
                              sq.id,
                              ans.correct_answer.text || "",
                              undefined,
                              e.target.value
                            )
                          }
                          placeholder="Key anatomical relations / pathology clue"
                          className="h-8 text-xs"
                        />
                      </div>
                    </div>
                  )}
                </div>
              );
            })
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t">
            <Button type="button" size="sm" variant="outline" onClick={() => addFollowUpQuestion(selectedPinId)}>
              <Plus className="w-3.5 h-3.5 mr-1" /> Add Question
            </Button>
            <div className="flex gap-2">
              {onCancel && (
                <Button type="button" variant="ghost" size="sm" onClick={onCancel}>
                  Back
                </Button>
              )}
              <Button type="button" size="sm" onClick={handleCommitSave} disabled={saving}>
                {saving && <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" />}
                {primaryActionLabel}
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
