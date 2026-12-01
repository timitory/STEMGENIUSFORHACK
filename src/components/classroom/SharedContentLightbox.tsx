import { useState, useEffect, useRef, useCallback } from "react";
import { Button } from "@/components/ui/button";
import {
  ZoomIn,
  ZoomOut,
  RotateCcw,
  Maximize2,
  Minimize2,
  X,
  Move,
} from "lucide-react";

export type SharedLightboxContent =
  | {
      type: "stream";
      stream: MediaStream;
      title: string;
      subtitle?: string;
    }
  | {
      type: "image";
      src: string;
      title: string;
      subtitle?: string;
    };

interface SharedContentLightboxProps {
  open: boolean;
  content: SharedLightboxContent | null;
  onClose: () => void;
}

const MIN_ZOOM = 1;
const MAX_ZOOM = 4;
const ZOOM_STEP = 0.35;

/**
 * Reusable Shared Content Zoom / Enlargement Overlay for both
 * Tutor Marketplace and Live Virtual Class classrooms.
 *
 * - Attaches live MediaStreams directly without creating new peer connections
 * - Renders original high-resolution images
 * - Supports zoom in/out (buttons + mouse wheel + pinch), click/touch pan,
 *   fullscreen toggle, Escape to close, and backdrop dismissal
 * - Keeps underlying classroom audio/video/timers running uninterrupted
 */
export function SharedContentLightbox({
  open,
  content,
  onClose,
}: SharedContentLightboxProps) {
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);

  const containerRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const dragStartRef = useRef<{ x: number; y: number; origX: number; origY: number } | null>(null);
  const pinchStartRef = useRef<{ dist: number; startZoom: number } | null>(null);
  const movedDuringDragRef = useRef(false);

  const resetTransform = useCallback(() => {
    setZoom(1);
    setOffset({ x: 0, y: 0 });
  }, []);

  // Reset zoom/pan when content changes or opens
  useEffect(() => {
    if (open) {
      resetTransform();
    }
  }, [open, content, resetTransform]);

  // Attach MediaStream to the overlay video element without duplicating tracks
  useEffect(() => {
    if (!open || content?.type !== "stream" || !videoRef.current) return;
    if (videoRef.current.srcObject !== content.stream) {
      videoRef.current.srcObject = content.stream;
    }
    videoRef.current.play().catch(() => {});
  }, [open, content]);

  // Keyboard shortcuts: Escape to close, +/- to zoom, 0 to reset
  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (document.fullscreenElement) {
          document.exitFullscreen().catch(() => {});
        } else {
          onClose();
        }
      } else if (e.key === "+" || e.key === "=") {
        setZoom((z) => Math.min(MAX_ZOOM, Number((z + ZOOM_STEP).toFixed(2))));
      } else if (e.key === "-") {
        setZoom((z) => {
          const next = Math.max(MIN_ZOOM, Number((z - ZOOM_STEP).toFixed(2)));
          if (next === 1) setOffset({ x: 0, y: 0 });
          return next;
        });
      } else if (e.key === "0") {
        resetTransform();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open, onClose, resetTransform]);

  // Sync fullscreen state
  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener("fullscreenchange", onFsChange);
    return () => document.removeEventListener("fullscreenchange", onFsChange);
  }, []);

  if (!open || !content) return null;

  const handleZoomIn = () => {
    setZoom((z) => Math.min(MAX_ZOOM, Number((z + ZOOM_STEP).toFixed(2))));
  };

  const handleZoomOut = () => {
    setZoom((z) => {
      const next = Math.max(MIN_ZOOM, Number((z - ZOOM_STEP).toFixed(2)));
      if (next === 1) setOffset({ x: 0, y: 0 });
      return next;
    });
  };

  const handleWheel = (e: React.WheelEvent) => {
    e.preventDefault();
    const delta = e.deltaY < 0 ? ZOOM_STEP * 0.75 : -ZOOM_STEP * 0.75;
    setZoom((z) => {
      const next = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Number((z + delta).toFixed(2))));
      if (next === 1) setOffset({ x: 0, y: 0 });
      return next;
    });
  };

  const handlePointerDown = (e: React.PointerEvent) => {
    if (zoom <= 1) return;
    e.preventDefault();
    movedDuringDragRef.current = false;
    setIsDragging(true);
    dragStartRef.current = {
      x: e.clientX,
      y: e.clientY,
      origX: offset.x,
      origY: offset.y,
    };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!isDragging || !dragStartRef.current) return;
    const dx = e.clientX - dragStartRef.current.x;
    const dy = e.clientY - dragStartRef.current.y;
    if (Math.abs(dx) > 3 || Math.abs(dy) > 3) {
      movedDuringDragRef.current = true;
    }
    setOffset({
      x: dragStartRef.current.origX + dx,
      y: dragStartRef.current.origY + dy,
    });
  };

  const handlePointerUp = () => {
    setIsDragging(false);
    dragStartRef.current = null;
  };

  const handleTouchStart = (e: React.TouchEvent) => {
    if (e.touches.length === 2) {
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      pinchStartRef.current = {
        dist: Math.hypot(dx, dy),
        startZoom: zoom,
      };
    }
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (e.touches.length === 2 && pinchStartRef.current) {
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      const dist = Math.hypot(dx, dy);
      const scaleFactor = dist / Math.max(1, pinchStartRef.current.dist);
      const next = Math.min(
        MAX_ZOOM,
        Math.max(MIN_ZOOM, Number((pinchStartRef.current.startZoom * scaleFactor).toFixed(2)))
      );
      setZoom(next);
      if (next === 1) setOffset({ x: 0, y: 0 });
    }
  };

  const handleTouchEnd = () => {
    pinchStartRef.current = null;
  };

  const toggleFullscreen = async () => {
    if (!containerRef.current) return;
    try {
      if (!document.fullscreenElement) {
        await containerRef.current.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch (err) {
      console.debug("Fullscreen toggle notice:", err);
    }
  };

  const handleBackdropClick = (e: React.MouseEvent) => {
    if (e.target === e.currentTarget && !movedDuringDragRef.current) {
      onClose();
    }
  };

  return (
    <div
      ref={containerRef}
      role="dialog"
      aria-modal="true"
      aria-label={content.title}
      className="fixed inset-0 z-[70] bg-black/92 backdrop-blur-md flex flex-col select-none"
    >
      {/* Top Toolbar */}
      <div className="h-14 px-3 sm:px-5 bg-slate-950/90 border-b border-white/10 flex items-center justify-between gap-3 shrink-0 z-10">
        <div className="min-w-0">
          <h2 className="text-xs sm:text-sm font-bold text-white truncate">{content.title}</h2>
          {content.subtitle && (
            <p className="text-[10px] sm:text-xs text-slate-400 truncate">{content.subtitle}</p>
          )}
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <div className="flex items-center bg-white/10 rounded-lg p-0.5 border border-white/10">
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={handleZoomOut}
              disabled={zoom <= MIN_ZOOM}
              className="h-8 w-8 p-0 text-white hover:bg-white/15 disabled:opacity-40"
              title="Zoom out (-)"
            >
              <ZoomOut className="w-4 h-4" />
            </Button>
            <span className="px-2 text-[11px] font-mono text-white/90 min-w-[46px] text-center">
              {Math.round(zoom * 100)}%
            </span>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={handleZoomIn}
              disabled={zoom >= MAX_ZOOM}
              className="h-8 w-8 p-0 text-white hover:bg-white/15 disabled:opacity-40"
              title="Zoom in (+)"
            >
              <ZoomIn className="w-4 h-4" />
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={resetTransform}
              disabled={zoom === 1 && offset.x === 0 && offset.y === 0}
              className="h-8 w-8 p-0 text-white hover:bg-white/15 disabled:opacity-40"
              title="Reset view (0)"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </Button>
          </div>

          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={toggleFullscreen}
            className="h-8 w-8 p-0 text-white hover:bg-white/15 border border-white/10 rounded-lg"
            title={isFullscreen ? "Exit fullscreen" : "Fullscreen"}
          >
            {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
          </Button>

          <Button
            type="button"
            size="sm"
            variant="destructive"
            onClick={() => {
              if (document.fullscreenElement) {
                document.exitFullscreen().catch(() => {});
              }
              onClose();
            }}
            className="h-8 px-2.5 sm:px-3 text-xs gap-1 font-semibold"
            title="Close (Esc)"
          >
            <X className="w-4 h-4" />
            <span className="hidden sm:inline">Close</span>
          </Button>
        </div>
      </div>

      {/* Centered Zoom/Pan Viewport */}
      <div
        onClick={handleBackdropClick}
        onWheel={handleWheel}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        className={`flex-1 relative overflow-hidden flex items-center justify-center p-2 sm:p-6 ${
          zoom > 1 ? (isDragging ? "cursor-grabbing" : "cursor-grab") : "cursor-default"
        }`}
        style={{ touchAction: zoom > 1 ? "none" : "pan-y" }}
      >
        <div
          style={{
            transform: `translate3d(${offset.x}px, ${offset.y}px, 0) scale(${zoom})`,
            transition: isDragging ? "none" : "transform 120ms ease-out",
          }}
          className="max-w-full max-h-full flex items-center justify-center"
        >
          {content.type === "stream" ? (
            <video
              ref={videoRef}
              autoPlay
              playsInline
              muted
              className="max-w-[94vw] max-h-[82vh] w-auto h-auto object-contain rounded-lg shadow-2xl pointer-events-none"
            />
          ) : (
            <img
              src={content.src}
              alt={content.title}
              draggable={false}
              className="max-w-[94vw] max-h-[82vh] w-auto h-auto object-contain rounded-lg shadow-2xl pointer-events-none"
            />
          )}
        </div>

        {/* Helpful hint footer pill */}
        <div className="pointer-events-none absolute bottom-3 left-1/2 -translate-x-1/2 px-3 py-1 rounded-full bg-black/70 border border-white/10 text-[10px] sm:text-[11px] text-slate-300 flex items-center gap-2 backdrop-blur-sm">
          {zoom > 1 ? (
            <>
              <Move className="w-3 h-3 text-primary" />
              <span>Drag to pan • Scroll or +/- to zoom • Esc to close</span>
            </>
          ) : (
            <span>Scroll, pinch, or click + to zoom • Esc to close</span>
          )}
        </div>
      </div>
    </div>
  );
}
