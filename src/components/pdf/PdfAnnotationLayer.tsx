import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Bookmark, Highlighter, Sparkles, StickyNote, Trash2, Underline, X } from "lucide-react";
import type {
  AnnotationTool,
  AnnotationType,
  NormalizedRect,
  PdfAnnotationRecord,
} from "@/lib/pdfReadingService";

interface PdfAnnotationLayerProps {
  pageNumber: number;
  width: number;
  height: number;
  activeTool: AnnotationTool;
  activeColor: string;
  annotations: PdfAnnotationRecord[];
  onCreateAnnotation: (params: {
    pageNumber: number;
    annotationType: AnnotationType;
    color: string;
    payload: PdfAnnotationRecord["payload"];
  }) => Promise<void>;
  onUpdateAnnotation: (
    id: string,
    updates: { color?: string; payload?: PdfAnnotationRecord["payload"] }
  ) => Promise<void>;
  onDeleteAnnotation: (id: string) => Promise<void>;
  onAskAIWithSelection: (selectedText: string, pageNumber: number) => void;
}

interface PendingSelection {
  text: string;
  rects: NormalizedRect[];
  anchorX: number;
  anchorY: number;
}

export const ANNOTATION_COLORS = [
  { name: "Yellow", hex: "#FACC15" },
  { name: "Green", hex: "#4ADE80" },
  { name: "Blue", hex: "#60A5FA" },
  { name: "Pink", hex: "#F472B6" },
  { name: "Orange", hex: "#FB923C" },
];

/**
 * Interactive overlay sitting over each rendered PDF page canvas:
 * - Renders persisted user-private highlights, underlines, freehand pen strokes, markers, and notes.
 * - Captures pointer drawing for Pen tool, click-to-place for Note/Marker tools, and click-to-erase for Eraser.
 * - Converts browser text selections inside `.textLayer` into normalized rects with a floating action bar
 *   ("Ask AI About This Selection", Highlight, Underline, Add Note).
 */
export function PdfAnnotationLayer({
  pageNumber,
  width,
  height,
  activeTool,
  activeColor,
  annotations,
  onCreateAnnotation,
  onUpdateAnnotation,
  onDeleteAnnotation,
  onAskAIWithSelection,
}: PdfAnnotationLayerProps) {
  const layerRef = useRef<HTMLDivElement>(null);
  const [drawingPath, setDrawingPath] = useState<Array<{ x: number; y: number }> | null>(null);
  const [pendingSelection, setPendingSelection] = useState<PendingSelection | null>(null);
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [noteDraft, setNoteDraft] = useState("");
  const [newNotePos, setNewNotePos] = useState<{ x: number; y: number; text: string } | null>(null);

  const pageAnnotations = annotations.filter((a) => a.page_number === pageNumber);

  // Detect text selection ending on this page's textLayer
  useEffect(() => {
    const handleMouseUp = () => {
      if (activeTool === "pen" || activeTool === "eraser") return;
      const sel = window.getSelection();
      if (!sel || sel.isCollapsed) return;
      const text = sel.toString().trim();
      if (!text || text.length < 2) return;

      const host = layerRef.current?.parentElement;
      if (!host) return;
      const range = sel.getRangeAt(0);
      if (!host.contains(range.commonAncestorContainer)) return;

      const hostRect = host.getBoundingClientRect();
      if (hostRect.width <= 0 || hostRect.height <= 0) return;

      const clientRects = Array.from(range.getClientRects()).filter(
        (r) => r.width > 1 && r.height > 1
      );
      if (clientRects.length === 0) return;

      const rects: NormalizedRect[] = clientRects.map((r) => ({
        x: Math.max(0, Math.min(1, (r.left - hostRect.left) / hostRect.width)),
        y: Math.max(0, Math.min(1, (r.top - hostRect.top) / hostRect.height)),
        w: Math.max(0.005, Math.min(1, r.width / hostRect.width)),
        h: Math.max(0.005, Math.min(1, r.height / hostRect.height)),
      }));

      const first = rects[0];
      setPendingSelection({
        text: text.slice(0, 2000),
        rects,
        anchorX: Math.min(82, Math.max(18, (first.x + first.w / 2) * 100)),
        anchorY: Math.max(6, first.y * 100),
      });
    };

    document.addEventListener("mouseup", handleMouseUp);
    document.addEventListener("touchend", handleMouseUp);
    return () => {
      document.removeEventListener("mouseup", handleMouseUp);
      document.removeEventListener("touchend", handleMouseUp);
    };
  }, [activeTool, pageNumber]);

  const toNormalizedCoords = (clientX: number, clientY: number) => {
    const rect = layerRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0 || rect.height === 0) return { x: 0, y: 0 };
    return {
      x: Math.max(0, Math.min(1, (clientX - rect.left) / rect.width)),
      y: Math.max(0, Math.min(1, (clientY - rect.top) / rect.height)),
    };
  };

  const handlePointerDown = (e: React.PointerEvent) => {
    if (activeTool === "pen") {
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      const pt = toNormalizedCoords(e.clientX, e.clientY);
      setDrawingPath([pt]);
      return;
    }

    if (activeTool === "note") {
      const pt = toNormalizedCoords(e.clientX, e.clientY);
      setNewNotePos({ x: pt.x, y: pt.y, text: "" });
      return;
    }

    if (activeTool === "marker") {
      const pt = toNormalizedCoords(e.clientX, e.clientY);
      void onCreateAnnotation({
        pageNumber,
        annotationType: "marker",
        color: activeColor,
        payload: { x: pt.x, y: pt.y, markerLabel: "Key Point" },
      });
    }
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (activeTool === "pen" && drawingPath) {
      const pt = toNormalizedCoords(e.clientX, e.clientY);
      setDrawingPath((prev) => (prev ? [...prev, pt] : [pt]));
    }
  };

  const handlePointerUp = async () => {
    if (activeTool === "pen" && drawingPath && drawingPath.length >= 2) {
      const stroke = drawingPath;
      setDrawingPath(null);
      await onCreateAnnotation({
        pageNumber,
        annotationType: "pen",
        color: activeColor,
        payload: { path: stroke, strokeWidth: 2.5 },
      });
    } else {
      setDrawingPath(null);
    }
  };

  const saveSelectionAnnotation = async (annotationType: "highlight" | "underline", color = activeColor) => {
    if (!pendingSelection) return;
    const selCopy = pendingSelection;
    setPendingSelection(null);
    window.getSelection()?.removeAllRanges();
    await onCreateAnnotation({
      pageNumber,
      annotationType,
      color,
      payload: {
        rects: selCopy.rects,
        selectedText: selCopy.text,
      },
    });
  };

  const isInteractiveOverlay = activeTool === "pen" || activeTool === "note" || activeTool === "marker" || activeTool === "eraser";

  return (
    <div
      ref={layerRef}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      className={`absolute inset-0 z-[3] ${
        activeTool === "pen"
          ? "cursor-crosshair touch-none"
          : activeTool === "note" || activeTool === "marker"
          ? "cursor-cell"
          : activeTool === "eraser"
          ? "cursor-pointer"
          : "pointer-events-none"
      }`}
      style={{ width: `${width}px`, height: `${height}px` }}
    >
      {/* Vector SVG layer for Highlights, Underlines & Freehand Pen */}
      <svg
        viewBox="0 0 100 100"
        preserveAspectRatio="none"
        className="w-full h-full overflow-visible"
      >
        {pageAnnotations.map((ann) => {
          const isErasable = activeTool === "eraser";
          if (ann.annotation_type === "highlight" && ann.payload.rects) {
            return (
              <g
                key={ann.id}
                onClick={isErasable ? () => void onDeleteAnnotation(ann.id) : undefined}
                className={isErasable ? "pointer-events-auto cursor-pointer hover:opacity-50" : undefined}
              >
                {ann.payload.rects.map((r, i) => (
                  <rect
                    key={i}
                    x={r.x * 100}
                    y={r.y * 100}
                    width={r.w * 100}
                    height={r.h * 100}
                    fill={ann.color}
                    fillOpacity={0.34}
                    rx={0.4}
                  />
                ))}
              </g>
            );
          }

          if (ann.annotation_type === "underline" && ann.payload.rects) {
            return (
              <g
                key={ann.id}
                onClick={isErasable ? () => void onDeleteAnnotation(ann.id) : undefined}
                className={isErasable ? "pointer-events-auto cursor-pointer hover:opacity-50" : undefined}
              >
                {ann.payload.rects.map((r, i) => (
                  <line
                    key={i}
                    x1={r.x * 100}
                    y1={(r.y + r.h) * 100}
                    x2={(r.x + r.w) * 100}
                    y2={(r.y + r.h) * 100}
                    stroke={ann.color}
                    strokeWidth={0.45}
                    strokeLinecap="round"
                  />
                ))}
              </g>
            );
          }

          if (ann.annotation_type === "pen" && ann.payload.path && ann.payload.path.length > 1) {
            const d = ann.payload.path
              .map((pt, idx) => `${idx === 0 ? "M" : "L"} ${(pt.x * 100).toFixed(2)} ${(pt.y * 100).toFixed(2)}`)
              .join(" ");
            return (
              <path
                key={ann.id}
                d={d}
                fill="none"
                stroke={ann.color}
                strokeWidth={0.55}
                strokeLinecap="round"
                strokeLinejoin="round"
                onClick={isErasable ? () => void onDeleteAnnotation(ann.id) : undefined}
                className={isErasable ? "pointer-events-auto cursor-pointer hover:opacity-50" : undefined}
              />
            );
          }

          return null;
        })}

        {/* Active in-progress pen stroke preview */}
        {drawingPath && drawingPath.length > 1 && (
          <path
            d={drawingPath
              .map((pt, idx) => `${idx === 0 ? "M" : "L"} ${(pt.x * 100).toFixed(2)} ${(pt.y * 100).toFixed(2)}`)
              .join(" ")}
            fill="none"
            stroke={activeColor}
            strokeWidth={0.55}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        )}
      </svg>

      {/* Personal Sticky Notes & Bookmarks / Markers */}
      {pageAnnotations
        .filter((a) => a.annotation_type === "note" || a.annotation_type === "marker")
        .map((ann) => {
          const leftPct = (ann.payload.x ?? 0.1) * 100;
          const topPct = (ann.payload.y ?? 0.1) * 100;

          if (ann.annotation_type === "marker") {
            return (
              <div
                key={ann.id}
                style={{ left: `${leftPct}%`, top: `${topPct}%` }}
                className="absolute -translate-x-1/2 -translate-y-1/2 pointer-events-auto z-20"
              >
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    if (activeTool === "eraser") {
                      void onDeleteAnnotation(ann.id);
                    }
                  }}
                  title={activeTool === "eraser" ? "Click to remove marker" : "Study Marker"}
                  className="p-1 rounded-full shadow-md border border-white/80 hover:scale-110 transition-transform"
                  style={{ backgroundColor: ann.color, color: "#111827" }}
                >
                  <Bookmark className="w-3.5 h-3.5 fill-current" />
                </button>
              </div>
            );
          }

          return (
            <div
              key={ann.id}
              style={{ left: `${leftPct}%`, top: `${topPct}%` }}
              className="absolute -translate-x-1/2 -translate-y-1/2 pointer-events-auto z-20"
            >
              <Popover
                open={editingNoteId === ann.id}
                onOpenChange={(open) => {
                  if (activeTool === "eraser") return;
                  setEditingNoteId(open ? ann.id : null);
                  if (open) setNoteDraft(ann.payload.noteText || "");
                }}
              >
                <PopoverTrigger asChild>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      if (activeTool === "eraser") {
                        void onDeleteAnnotation(ann.id);
                      }
                    }}
                    className="p-1.5 rounded-lg shadow-lg border border-black/20 hover:scale-105 transition-transform"
                    style={{ backgroundColor: ann.color, color: "#111827" }}
                    title={ann.payload.noteText || "Open note"}
                  >
                    <StickyNote className="w-3.5 h-3.5" />
                  </button>
                </PopoverTrigger>
                <PopoverContent className="w-64 p-3 space-y-2 z-[90]" onClick={(e) => e.stopPropagation()}>
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-foreground">Personal Note (p.{pageNumber})</span>
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      className="h-6 w-6 text-destructive"
                      onClick={() => {
                        setEditingNoteId(null);
                        void onDeleteAnnotation(ann.id);
                      }}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </Button>
                  </div>
                  <textarea
                    value={noteDraft}
                    onChange={(e) => setNoteDraft(e.target.value)}
                    rows={3}
                    className="w-full rounded-md border border-border bg-secondary/40 p-2 text-xs text-foreground resize-none"
                    placeholder="Write study note..."
                  />
                  <div className="flex justify-end gap-1.5">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-7 text-xs"
                      onClick={() => setEditingNoteId(null)}
                    >
                      Close
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      className="h-7 text-xs"
                      onClick={async () => {
                        await onUpdateAnnotation(ann.id, {
                          payload: { ...ann.payload, noteText: noteDraft },
                        });
                        setEditingNoteId(null);
                      }}
                    >
                      Save Note
                    </Button>
                  </div>
                </PopoverContent>
              </Popover>
            </div>
          );
        })}

      {/* Creating a new Note at clicked position */}
      {newNotePos && (
        <div
          style={{ left: `${newNotePos.x * 100}%`, top: `${newNotePos.y * 100}%` }}
          className="absolute -translate-x-1/2 -translate-y-full z-30 pointer-events-auto bg-card border border-border rounded-xl shadow-2xl p-3 w-60 space-y-2"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-foreground">New Personal Note</span>
            <button type="button" onClick={() => setNewNotePos(null)} className="text-muted-foreground">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <Input
            autoFocus
            value={newNotePos.text}
            onChange={(e) => setNewNotePos((prev) => (prev ? { ...prev, text: e.target.value } : null))}
            placeholder="Type private note..."
            className="h-8 text-xs"
          />
          <div className="flex justify-end gap-1.5">
            <Button
              type="button"
              size="sm"
              className="h-7 text-xs"
              disabled={!newNotePos.text.trim()}
              onClick={async () => {
                const copy = newNotePos;
                setNewNotePos(null);
                await onCreateAnnotation({
                  pageNumber,
                  annotationType: "note",
                  color: activeColor,
                  payload: { x: copy.x, y: copy.y, noteText: copy.text.trim() },
                });
              }}
            >
              Save
            </Button>
          </div>
        </div>
      )}

      {/* Floating Text Selection Popover: Ask AI About This Selection + Highlight + Underline */}
      {pendingSelection && !isInteractiveOverlay && (
        <div
          style={{ left: `${pendingSelection.anchorX}%`, top: `${pendingSelection.anchorY}%` }}
          className="absolute -translate-x-1/2 -translate-y-full -mt-2 z-40 pointer-events-auto flex flex-wrap items-center gap-1 px-2 py-1.5 rounded-xl bg-slate-900 text-white shadow-2xl border border-primary/40"
          onMouseDown={(e) => e.stopPropagation()}
        >
          <Button
            type="button"
            size="sm"
            onClick={() => {
              const txt = pendingSelection.text;
              setPendingSelection(null);
              window.getSelection()?.removeAllRanges();
              onAskAIWithSelection(txt, pageNumber);
            }}
            className="h-7 px-2.5 text-[11px] font-semibold bg-primary hover:bg-primary/90 text-primary-foreground gap-1"
          >
            <Sparkles className="w-3 h-3" />
            Ask AI About This Selection
          </Button>

          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={() => void saveSelectionAnnotation("highlight")}
            className="h-7 px-2 text-[11px] text-white hover:bg-white/15 gap-1"
            title="Highlight selection"
          >
            <Highlighter className="w-3 h-3 text-yellow-300" />
            Highlight
          </Button>

          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={() => void saveSelectionAnnotation("underline")}
            className="h-7 px-2 text-[11px] text-white hover:bg-white/15 gap-1"
            title="Underline selection"
          >
            <Underline className="w-3 h-3 text-sky-300" />
            Underline
          </Button>

          <button
            type="button"
            onClick={() => setPendingSelection(null)}
            className="p-1 text-slate-400 hover:text-white"
            aria-label="Dismiss selection menu"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}
