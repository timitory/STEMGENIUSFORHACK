import { useEffect, useRef, useState, useCallback } from "react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import {
  Pencil,
  Eraser,
  Circle,
  Square,
  ArrowUpRight,
  Type,
  Undo2,
  Redo2,
  Trash2,
  Download,
  ChevronLeft,
  ChevronRight,
  Plus,
  X,
  Lock,
  Users,
} from "lucide-react";

export type WhiteboardTool = "pen" | "eraser" | "rect" | "circle" | "arrow" | "text";
export type WhiteboardDrawMode = "host_only" | "all" | "custom";

export interface WhiteboardPoint {
  x: number;
  y: number;
}

export interface WhiteboardElement {
  id: string;
  pageIndex: number;
  authorId: string;
  tool: WhiteboardTool;
  color: string;
  size: number;
  points: WhiteboardPoint[];
  text?: string;
}

export interface WhiteboardConfig {
  enabled: boolean;
  isOpen: boolean;
  drawMode: WhiteboardDrawMode;
  allowedUserIds: string[];
  activePage: number;
  pageCount: number;
}

export type WhiteboardOpMessage =
  | {
      kind: "wb_chunk";
      id: string;
      pageIndex: number;
      authorId: string;
      tool: "pen" | "eraser";
      color: string;
      size: number;
      points: WhiteboardPoint[];
    }
  | { kind: "wb_add"; element: WhiteboardElement }
  | { kind: "wb_remove"; id: string; pageIndex: number }
  | { kind: "wb_clear_page"; pageIndex: number }
  | {
      kind: "wb_snapshot";
      targetUserId?: string;
      config: WhiteboardConfig;
      elements: WhiteboardElement[];
    }
  | { kind: "wb_request_snapshot"; fromUserId: string };

const LOGICAL_WIDTH = 1200;
const LOGICAL_HEIGHT = 680;
const BOARD_BG = "#0b1120";

const COLORS = [
  { label: "White", value: "#f8fafc" },
  { label: "Arterial Red", value: "#f87171" },
  { label: "Venous Blue", value: "#38bdf8" },
  { label: "Nerve Yellow", value: "#facc15" },
  { label: "Emerald", value: "#34d399" },
  { label: "Violet", value: "#c084fc" },
];

const SIZES = [2, 4, 8, 14];

function drawElementOnCtx(ctx: CanvasRenderingContext2D, el: WhiteboardElement) {
  if (!el.points || el.points.length === 0) return;

  ctx.save();
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  if (el.tool === "pen" || el.tool === "eraser") {
    ctx.strokeStyle = el.tool === "eraser" ? BOARD_BG : el.color;
    ctx.lineWidth = el.tool === "eraser" ? el.size * 2.5 : el.size;
    ctx.beginPath();
    ctx.moveTo(el.points[0].x, el.points[0].y);
    if (el.points.length === 1) {
      ctx.lineTo(el.points[0].x + 0.1, el.points[0].y + 0.1);
    } else {
      for (let i = 1; i < el.points.length; i++) {
        ctx.lineTo(el.points[i].x, el.points[i].y);
      }
    }
    ctx.stroke();
  } else if (el.tool === "rect" && el.points.length >= 2) {
    const start = el.points[0];
    const end = el.points[el.points.length - 1];
    ctx.strokeStyle = el.color;
    ctx.lineWidth = el.size;
    ctx.strokeRect(start.x, start.y, end.x - start.x, end.y - start.y);
  } else if (el.tool === "circle" && el.points.length >= 2) {
    const start = el.points[0];
    const end = el.points[el.points.length - 1];
    const cx = (start.x + end.x) / 2;
    const cy = (start.y + end.y) / 2;
    const rx = Math.abs(end.x - start.x) / 2;
    const ry = Math.abs(end.y - start.y) / 2;
    ctx.strokeStyle = el.color;
    ctx.lineWidth = el.size;
    ctx.beginPath();
    ctx.ellipse(cx, cy, Math.max(1, rx), Math.max(1, ry), 0, 0, Math.PI * 2);
    ctx.stroke();
  } else if (el.tool === "arrow" && el.points.length >= 2) {
    const start = el.points[0];
    const end = el.points[el.points.length - 1];
    const headLen = Math.max(12, el.size * 3.5);
    const angle = Math.atan2(end.y - start.y, end.x - start.x);
    ctx.strokeStyle = el.color;
    ctx.fillStyle = el.color;
    ctx.lineWidth = el.size;
    ctx.beginPath();
    ctx.moveTo(start.x, start.y);
    ctx.lineTo(end.x, end.y);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(end.x, end.y);
    ctx.lineTo(end.x - headLen * Math.cos(angle - Math.PI / 6), end.y - headLen * Math.sin(angle - Math.PI / 6));
    ctx.lineTo(end.x - headLen * Math.cos(angle + Math.PI / 6), end.y - headLen * Math.sin(angle + Math.PI / 6));
    ctx.closePath();
    ctx.fill();
  } else if (el.tool === "text" && el.text) {
    const pt = el.points[0];
    const fontSize = Math.max(16, el.size * 3 + 12);
    ctx.fillStyle = el.color;
    ctx.font = `600 ${fontSize}px Inter, system-ui, sans-serif`;
    ctx.textBaseline = "top";
    el.text.split("\n").forEach((line, idx) => {
      ctx.fillText(line, pt.x, pt.y + idx * (fontSize + 4));
    });
  }

  ctx.restore();
}

interface OptionalClassWhiteboardProps {
  userId: string;
  isHost: boolean;
  config: WhiteboardConfig;
  elements: WhiteboardElement[];
  onLocalAddElement: (el: WhiteboardElement) => void;
  onLocalChunk: (msg: Extract<WhiteboardOpMessage, { kind: "wb_chunk" }>) => void;
  onLocalUndo: (elId: string, pageIndex: number) => void;
  onLocalRedo: (el: WhiteboardElement) => void;
  onClearPage: (pageIndex: number) => void;
  onUpdateConfig: (patch: Partial<WhiteboardConfig>) => void;
  onCloseView: () => void;
  onCanvasReady?: (canvas: HTMLCanvasElement | null) => void;
}

export function OptionalClassWhiteboard({
  userId,
  isHost,
  config,
  elements,
  onLocalAddElement,
  onLocalChunk,
  onLocalUndo,
  onLocalRedo,
  onClearPage,
  onUpdateConfig,
  onCloseView,
  onCanvasReady,
}: OptionalClassWhiteboardProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [tool, setTool] = useState<WhiteboardTool>("pen");
  const [color, setColor] = useState<string>(COLORS[0].value);
  const [size, setSize] = useState<number>(4);

  const canDraw =
    isHost ||
    config.drawMode === "all" ||
    (config.drawMode === "custom" && config.allowedUserIds.includes(userId));

  // In-flight stroke/shape refs
  const activeDraftRef = useRef<WhiteboardElement | null>(null);
  const pendingChunkPointsRef = useRef<WhiteboardPoint[]>([]);
  const lastChunkFlushRef = useRef<number>(0);

  // Per-session undo/redo history for elements created by this user (or host)
  const [undoIds, setUndoIds] = useState<string[]>([]);
  const [redoElements, setRedoElements] = useState<WhiteboardElement[]>([]);

  // Text insertion state
  const [pendingTextAnchor, setPendingTextAnchor] = useState<WhiteboardPoint | null>(null);
  const [textDraft, setTextDraft] = useState("");

  const renderBoard = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    ctx.fillStyle = BOARD_BG;
    ctx.fillRect(0, 0, LOGICAL_WIDTH, LOGICAL_HEIGHT);

    // Subtle clinical grid lines for structured anatomy/ECG sketching
    ctx.save();
    ctx.strokeStyle = "rgba(148, 163, 184, 0.08)";
    ctx.lineWidth = 1;
    for (let x = 40; x < LOGICAL_WIDTH; x += 40) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, LOGICAL_HEIGHT);
      ctx.stroke();
    }
    for (let y = 40; y < LOGICAL_HEIGHT; y += 40) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(LOGICAL_WIDTH, y);
      ctx.stroke();
    }
    ctx.restore();

    elements
      .filter((el) => el.pageIndex === config.activePage)
      .forEach((el) => drawElementOnCtx(ctx, el));

    if (activeDraftRef.current && activeDraftRef.current.pageIndex === config.activePage) {
      drawElementOnCtx(ctx, activeDraftRef.current);
    }
  }, [elements, config.activePage]);

  useEffect(() => {
    renderBoard();
  }, [renderBoard]);

  // Expose live canvas element for composite class recording and keep a gentle repaint heartbeat
  // so MediaRecorder continues emitting video frames even between strokes.
  useEffect(() => {
    const el = canvasRef.current;
    onCanvasReady?.(el);
    const heartbeat = window.setInterval(() => {
      renderBoard();
    }, 500);
    return () => {
      window.clearInterval(heartbeat);
      onCanvasReady?.(null);
    };
  }, [onCanvasReady, renderBoard]);

  const toLogicalPoint = (clientX: number, clientY: number): WhiteboardPoint | null => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    return {
      x: Math.max(0, Math.min(LOGICAL_WIDTH, Number((((clientX - rect.left) / rect.width) * LOGICAL_WIDTH).toFixed(1)))),
      y: Math.max(0, Math.min(LOGICAL_HEIGHT, Number((((clientY - rect.top) / rect.height) * LOGICAL_HEIGHT).toFixed(1)))),
    };
  };

  const flushPendingFreehandChunk = () => {
    const draft = activeDraftRef.current;
    if (!draft || (draft.tool !== "pen" && draft.tool !== "eraser")) return;
    if (pendingChunkPointsRef.current.length === 0) return;
    const batch = pendingChunkPointsRef.current.splice(0, pendingChunkPointsRef.current.length);
    onLocalChunk({
      kind: "wb_chunk",
      id: draft.id,
      pageIndex: draft.pageIndex,
      authorId: userId,
      tool: draft.tool,
      color: draft.color,
      size: draft.size,
      points: batch,
    });
    lastChunkFlushRef.current = Date.now();
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!canDraw) return;
    const pt = toLogicalPoint(e.clientX, e.clientY);
    if (!pt) return;

    if (tool === "text") {
      setPendingTextAnchor(pt);
      setTextDraft("");
      return;
    }

    (e.currentTarget as HTMLCanvasElement).setPointerCapture?.(e.pointerId);
    const id = `wb_${userId.slice(0, 6)}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    activeDraftRef.current = {
      id,
      pageIndex: config.activePage,
      authorId: userId,
      tool,
      color,
      size,
      points: [pt],
    };
    if (tool === "pen" || tool === "eraser") {
      pendingChunkPointsRef.current = [pt];
      lastChunkFlushRef.current = Date.now();
    }
    renderBoard();
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const draft = activeDraftRef.current;
    if (!draft || !canDraw) return;
    const pt = toLogicalPoint(e.clientX, e.clientY);
    if (!pt) return;

    if (draft.tool === "pen" || draft.tool === "eraser") {
      draft.points.push(pt);
      pendingChunkPointsRef.current.push(pt);
      if (Date.now() - lastChunkFlushRef.current >= 70) {
        flushPendingFreehandChunk();
      }
    } else {
      draft.points = [draft.points[0], pt];
    }
    renderBoard();
  };

  const finishStroke = () => {
    const draft = activeDraftRef.current;
    if (!draft) return;

    if (draft.tool === "pen" || draft.tool === "eraser") {
      flushPendingFreehandChunk();
    }
    if (draft.points.length >= 1) {
      const committed: WhiteboardElement = { ...draft, points: [...draft.points] };
      onLocalAddElement(committed);
      setUndoIds((prev) => [...prev, committed.id]);
      setRedoElements([]);
    }
    activeDraftRef.current = null;
    pendingChunkPointsRef.current = [];
    renderBoard();
  };

  const handleCommitText = () => {
    if (!pendingTextAnchor || !textDraft.trim()) {
      setPendingTextAnchor(null);
      return;
    }
    const el: WhiteboardElement = {
      id: `wb_txt_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      pageIndex: config.activePage,
      authorId: userId,
      tool: "text",
      color,
      size,
      points: [pendingTextAnchor],
      text: textDraft.trim(),
    };
    onLocalAddElement(el);
    setUndoIds((prev) => [...prev, el.id]);
    setRedoElements([]);
    setPendingTextAnchor(null);
    setTextDraft("");
  };

  const handleUndo = () => {
    // Allow host to undo last element on page even if created earlier; participants undo their own strokes
    const pageEls = elements.filter((e) => e.pageIndex === config.activePage);
    let targetId = undoIds[undoIds.length - 1];
    let targetEl = pageEls.find((e) => e.id === targetId);
    if (!targetEl) {
      const eligible = isHost ? pageEls : pageEls.filter((e) => e.authorId === userId);
      targetEl = eligible[eligible.length - 1];
      targetId = targetEl?.id;
    }
    if (!targetEl || !targetId) return;
    setUndoIds((prev) => prev.filter((id) => id !== targetId));
    setRedoElements((prev) => [...prev, targetEl!]);
    onLocalUndo(targetId, config.activePage);
  };

  const handleRedo = () => {
    const nextEl = redoElements[redoElements.length - 1];
    if (!nextEl) return;
    setRedoElements((prev) => prev.slice(0, -1));
    setUndoIds((prev) => [...prev, nextEl.id]);
    onLocalRedo(nextEl);
  };

  const handleExportPng = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const link = document.createElement("a");
    link.download = `classroom-whiteboard-slide-${config.activePage + 1}.png`;
    link.href = canvas.toDataURL("image/png");
    link.click();
  };

  return (
    <div className="w-full h-full flex flex-col bg-[#0b1120] select-none">
      {/* Top Toolbar */}
      <div className="shrink-0 border-b border-white/10 bg-slate-950/90 px-2.5 sm:px-3 py-1.5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1">
          <Badge variant="outline" className="text-[10px] border-emerald-500/40 text-emerald-300 mr-1">
            Whiteboard • Slide {config.activePage + 1}/{config.pageCount}
          </Badge>

          {canDraw ? (
            <>
              {(
                [
                  { key: "pen", icon: Pencil, title: "Pen" },
                  { key: "eraser", icon: Eraser, title: "Eraser" },
                  { key: "arrow", icon: ArrowUpRight, title: "Arrow / Pathway" },
                  { key: "rect", icon: Square, title: "Rectangle" },
                  { key: "circle", icon: Circle, title: "Circle" },
                  { key: "text", icon: Type, title: "Text label" },
                ] as const
              ).map(({ key, icon: Icon, title }) => (
                <Button
                  key={key}
                  type="button"
                  size="sm"
                  variant={tool === key ? "default" : "ghost"}
                  onClick={() => setTool(key)}
                  title={title}
                  className="h-7 w-7 p-0 text-slate-200"
                >
                  <Icon className="w-3.5 h-3.5" />
                </Button>
              ))}

              <div className="mx-1 h-4 w-px bg-white/15" />

              {COLORS.map((c) => (
                <button
                  key={c.value}
                  type="button"
                  title={c.label}
                  onClick={() => {
                    setColor(c.value);
                    if (tool === "eraser") setTool("pen");
                  }}
                  className={`w-4 h-4 rounded-full border transition-transform ${
                    color === c.value && tool !== "eraser"
                      ? "scale-125 border-white ring-1 ring-primary"
                      : "border-white/30"
                  }`}
                  style={{ backgroundColor: c.value }}
                />
              ))}

              <div className="mx-1 h-4 w-px bg-white/15" />

              <select
                aria-label="Stroke thickness"
                value={size}
                onChange={(e) => setSize(Number(e.target.value))}
                className="h-7 rounded bg-slate-900 border border-white/15 px-1.5 text-[11px] text-slate-200"
              >
                {SIZES.map((s) => (
                  <option key={s} value={s}>
                    {s}px
                  </option>
                ))}
              </select>

              <Button type="button" size="sm" variant="ghost" className="h-7 w-7 p-0 text-slate-200" onClick={handleUndo} title="Undo">
                <Undo2 className="w-3.5 h-3.5" />
              </Button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                disabled={redoElements.length === 0}
                className="h-7 w-7 p-0 text-slate-200"
                onClick={handleRedo}
                title="Redo"
              >
                <Redo2 className="w-3.5 h-3.5" />
              </Button>
            </>
          ) : (
            <Badge variant="outline" className="text-[10px] border-amber-500/40 text-amber-300 gap-1">
              <Lock className="w-3 h-3" />
              View Only (Host controlled)
            </Badge>
          )}
        </div>

        {/* Right Controls: Pages, Host Permissions, Clear, Export, Close */}
        <div className="flex flex-wrap items-center gap-1 ml-auto">
          <div className="flex items-center gap-0.5 bg-slate-900 rounded border border-white/10 px-1">
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={!isHost || config.activePage <= 0}
              onClick={() => onUpdateConfig({ activePage: Math.max(0, config.activePage - 1) })}
              className="h-6 w-6 p-0 text-slate-200"
              title="Previous slide"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
            </Button>
            <span className="text-[10px] text-slate-300 px-1 font-mono">
              {config.activePage + 1}/{config.pageCount}
            </span>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={!isHost || config.activePage >= config.pageCount - 1}
              onClick={() => onUpdateConfig({ activePage: Math.min(config.pageCount - 1, config.activePage + 1) })}
              className="h-6 w-6 p-0 text-slate-200"
              title="Next slide"
            >
              <ChevronRight className="w-3.5 h-3.5" />
            </Button>
            {isHost && (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() =>
                  onUpdateConfig({
                    pageCount: config.pageCount + 1,
                    activePage: config.pageCount,
                  })
                }
                className="h-6 w-6 p-0 text-emerald-400"
                title="Add blank whiteboard slide"
              >
                <Plus className="w-3.5 h-3.5" />
              </Button>
            )}
          </div>

          {isHost && (
            <>
              <select
                aria-label="Participant drawing permission"
                value={config.drawMode}
                onChange={(e) => onUpdateConfig({ drawMode: e.target.value as WhiteboardDrawMode })}
                className="h-7 rounded bg-slate-900 border border-white/15 px-1.5 text-[11px] text-slate-200"
                title="Participant drawing access"
              >
                <option value="host_only">Host Draws Only</option>
                <option value="all">Everyone Can Draw</option>
                <option value="custom">Custom Per-User</option>
              </select>

              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => onClearPage(config.activePage)}
                className="h-7 px-2 text-[11px] text-rose-300 hover:text-rose-200 gap-1"
                title="Clear current slide"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Clear</span>
              </Button>
            </>
          )}

          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={handleExportPng}
            className="h-7 px-2 text-[11px] text-slate-200 gap-1"
            title="Save slide as PNG"
          >
            <Download className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Export</span>
          </Button>

          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={onCloseView}
            className="h-7 px-2 text-[11px] text-slate-300 gap-1"
            title={isHost ? "Close whiteboard for stage" : "Switch back to video stage"}
          >
            <X className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">{isHost ? "Hide Board" : "Video View"}</span>
          </Button>
        </div>
      </div>

      {/* Responsive Logical Canvas */}
      <div className="flex-1 min-h-0 relative flex items-center justify-center p-1 sm:p-2 overflow-hidden">
        <canvas
          ref={canvasRef}
          width={LOGICAL_WIDTH}
          height={LOGICAL_HEIGHT}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={finishStroke}
          onPointerCancel={finishStroke}
          style={{ touchAction: canDraw ? "none" : "auto" }}
          className={`max-w-full max-h-full aspect-[1200/680] rounded-lg border border-white/10 shadow-inner ${
            canDraw ? "cursor-crosshair" : "cursor-default"
          }`}
        />

        {pendingTextAnchor && canDraw && (
          <div className="absolute bottom-4 left-1/2 -translate-x-1/2 z-30 flex items-center gap-2 bg-slate-900 border border-primary/50 p-2 rounded-xl shadow-2xl w-[90%] max-w-sm">
            <Input
              autoFocus
              value={textDraft}
              onChange={(e) => setTextDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") handleCommitText();
                if (e.key === "Escape") setPendingTextAnchor(null);
              }}
              placeholder="Type label / annotation..."
              className="h-8 text-xs"
            />
            <Button type="button" size="sm" className="h-8 text-xs" onClick={handleCommitText}>
              Place
            </Button>
            <Button type="button" size="sm" variant="ghost" className="h-8 px-2 text-xs" onClick={() => setPendingTextAnchor(null)}>
              Cancel
            </Button>
          </div>
        )}

        {isHost && config.drawMode === "custom" && (
          <div className="hidden sm:flex items-center gap-1.5 absolute bottom-3 right-3 rounded-full bg-slate-900/90 border border-white/15 px-2.5 py-1 text-[10px] text-slate-300">
            <Users className="w-3 h-3 text-primary" />
            <span>Use Participants tab to grant per-student draw access</span>
          </div>
        )}
      </div>
    </div>
  );
}
