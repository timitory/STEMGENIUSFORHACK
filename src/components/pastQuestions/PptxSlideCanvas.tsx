import { useCallback, useEffect, useRef, useState } from "react";
import { Sparkles } from "lucide-react";
import { PdfAnnotationLayer } from "@/components/pdf/PdfAnnotationLayer";
import type {
  AnnotationTool,
  AnnotationType,
  PdfAnnotationRecord,
} from "@/lib/pdfReadingService";
import type { ParsedSlide } from "@/lib/pptxSlideEngine";

interface PptxSlideCanvasProps {
  slide: ParsedSlide;
  totalSlides: number;
  aspectRatio: number;
  containerWidth: number;
  zoomLevel: number;
  rotation: number;
  isMobile: boolean;
  registerPageRef: (pageNum: number, el: HTMLDivElement | null) => void;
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

const LOGICAL_STAGE_WIDTH = 960;

/**
 * Renders an individual PowerPoint slide on a fixed 960px coordinate stage scaled identically
 * to PdfPageCanvas so mobile and desktop viewports display the complete, centered, crisp slide
 * with full STEM Genius zoom, rotation, annotations, and text-selection AI features.
 */
export function PptxSlideCanvas({
  slide,
  totalSlides,
  aspectRatio,
  containerWidth,
  zoomLevel,
  rotation,
  isMobile,
  registerPageRef,
  activeTool,
  activeColor,
  annotations,
  onCreateAnnotation,
  onUpdateAnnotation,
  onDeleteAnnotation,
  onAskAIWithSelection,
}: PptxSlideCanvasProps) {
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const [selectionPopup, setSelectionPopup] = useState<{
    text: string;
    x: number;
    y: number;
  } | null>(null);

  const safeRatio = Math.max(1.1, Math.min(2.2, aspectRatio || 16 / 9));
  const logicalHeight = Math.round(LOGICAL_STAGE_WIDTH / safeRatio);

  // Match PdfPageCanvas responsive sizing exactly so mobile fits 100% viewport width cleanly
  const fallbackWidth =
    typeof window !== "undefined" ? window.innerWidth : LOGICAL_STAGE_WIDTH;
  const effectiveContainer = containerWidth > 0 ? containerWidth : fallbackWidth;
  const availableWidth = Math.max(
    effectiveContainer - (isMobile ? 16 : 48),
    260
  );
  const baseWidth = isMobile ? availableWidth : Math.min(LOGICAL_STAGE_WIDTH, availableWidth);
  const displayWidth = Math.round(baseWidth * (zoomLevel / 100));
  const displayHeight = Math.round(displayWidth / safeRatio);
  const stageScale = displayWidth / LOGICAL_STAGE_WIDTH;

  const isQuarterTurn = rotation % 180 !== 0;
  const outerWidth = isQuarterTurn ? displayHeight : displayWidth;
  const outerHeight = isQuarterTurn ? displayWidth : displayHeight;

  const setRef = useCallback(
    (el: HTMLDivElement | null) => {
      wrapperRef.current = el;
      registerPageRef(slide.slideNumber, el);
    },
    [slide.slideNumber, registerPageRef]
  );

  const handleTextSelectionCheck = useCallback(() => {
    if (activeTool !== "select") {
      setSelectionPopup(null);
      return;
    }
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || !wrapperRef.current) {
      setSelectionPopup(null);
      return;
    }
    const text = sel.toString().trim();
    if (text.length < 3) {
      setSelectionPopup(null);
      return;
    }
    const anchorNode = sel.anchorNode;
    if (!anchorNode || !wrapperRef.current.contains(anchorNode)) {
      setSelectionPopup(null);
      return;
    }
    try {
      const range = sel.getRangeAt(0);
      const rect = range.getBoundingClientRect();
      const wrapRect = wrapperRef.current.getBoundingClientRect();
      const relX = Math.max(
        60,
        Math.min(wrapRect.width - 120, rect.left - wrapRect.left + rect.width / 2)
      );
      const relY = Math.max(12, rect.top - wrapRect.top - 42);
      setSelectionPopup({ text, x: relX, y: relY });
    } catch {
      setSelectionPopup(null);
    }
  }, [activeTool]);

  useEffect(() => {
    if (activeTool !== "select") {
      setSelectionPopup(null);
    }
  }, [activeTool]);

  const pageAnnotations = annotations.filter(
    (a) => a.page_number === slide.slideNumber
  );

  return (
    <div
      ref={setRef}
      data-page-number={slide.slideNumber}
      onMouseUp={handleTextSelectionCheck}
      onTouchEnd={handleTextSelectionCheck}
      style={{
        width: `${outerWidth}px`,
        height: `${outerHeight}px`,
      }}
      className="relative mx-auto rounded-lg shadow-2xl border border-border/60 bg-white overflow-hidden select-text shrink-0"
    >
      {/* Centered Rotated/Scaled Viewport matching PDF page canvas behavior */}
      <div
        style={{
          width: `${displayWidth}px`,
          height: `${displayHeight}px`,
          position: "absolute",
          left: "50%",
          top: "50%",
          transform: `translate(-50%, -50%) rotate(${rotation}deg)`,
          transformOrigin: "center center",
        }}
      >
        {/* Fixed 960px Logical Slide Stage scaled uniformly so text/shapes never wrap or scatter differently across screen sizes */}
        <div
          style={{
            width: `${LOGICAL_STAGE_WIDTH}px`,
            height: `${logicalHeight}px`,
            backgroundColor: slide.backgroundHex || "#FFFFFF",
            transform: `scale(${stageScale})`,
            transformOrigin: "top left",
          }}
          className="relative overflow-hidden text-slate-900"
        >
          {slide.backgroundImageSrc && (
            <img
              src={slide.backgroundImageSrc}
              alt=""
              className="absolute inset-0 w-full h-full object-cover pointer-events-none select-none"
            />
          )}

          {slide.elements.length === 0 ? (
            <div className="w-full h-full flex flex-col items-center justify-center p-8 text-center text-slate-400">
              <p className="text-lg font-semibold">Slide {slide.slideNumber}</p>
              <p className="text-sm mt-1">Visual vector content</p>
            </div>
          ) : (
            slide.elements.map((el) => {
              if (el.kind === "image") {
                return (
                  <img
                    key={el.id}
                    src={el.src}
                    alt={`Slide ${slide.slideNumber} visual`}
                    style={{
                      left: `${el.xPct}%`,
                      top: `${el.yPct}%`,
                      width: `${el.wPct}%`,
                      height: `${el.hPct}%`,
                    }}
                    className="absolute object-contain pointer-events-none select-none"
                  />
                );
              }

              if (el.kind === "table") {
                return (
                  <div
                    key={el.id}
                    style={{
                      left: `${el.xPct}%`,
                      top: `${el.yPct}%`,
                      width: `${el.wPct}%`,
                      minHeight: `${el.hPct}%`,
                    }}
                    className="absolute overflow-auto bg-white/95 border border-slate-300 rounded text-[13px]"
                  >
                    <table className="w-full border-collapse text-left text-slate-900">
                      <tbody>
                        {el.rows.map((row, rIdx) => (
                          <tr
                            key={rIdx}
                            className={
                              rIdx === 0
                                ? "bg-slate-800 text-white font-semibold"
                                : rIdx % 2 === 1
                                  ? "bg-slate-50"
                                  : "bg-white"
                            }
                          >
                            {row.map((cell, cIdx) => (
                              <td
                                key={cIdx}
                                style={
                                  el.colWidthsPct?.[cIdx]
                                    ? { width: `${el.colWidthsPct[cIdx]}%` }
                                    : undefined
                                }
                                className="border border-slate-300 px-2.5 py-1.5 align-top"
                              >
                                {cell}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                );
              }

              const flexJustify =
                el.valign === "middle"
                  ? "justify-center"
                  : el.valign === "bottom"
                    ? "justify-end"
                    : "justify-start";

              return (
                <div
                  key={el.id}
                  style={{
                    left: `${el.xPct}%`,
                    top: `${el.yPct}%`,
                    width: `${el.wPct}%`,
                    minHeight: `${el.hPct}%`,
                    backgroundColor: el.fillHex || undefined,
                    borderColor: el.borderHex || undefined,
                    borderWidth: el.borderHex ? "1px" : undefined,
                    borderStyle: el.borderHex ? "solid" : undefined,
                  }}
                  className={`absolute flex flex-col ${flexJustify} px-2.5 py-1.5 overflow-visible leading-snug`}
                >
                  {el.imageSrc && (
                    <img
                      src={el.imageSrc}
                      alt=""
                      className="absolute inset-0 w-full h-full object-contain pointer-events-none select-none"
                    />
                  )}
                  <div className="relative z-10">
                    {el.paragraphs.map((p, pIdx) => (
                      <p
                        key={pIdx}
                        style={{ textAlign: p.align }}
                        className="mb-1.5 last:mb-0 break-words"
                      >
                        {p.bullet && (
                          <span
                            style={{
                              fontSize: `${Math.max(12, Math.round((p.runs[0]?.fontSizePt || 16) * 1.15))}px`,
                            }}
                            className="mr-1.5 font-bold opacity-80"
                          >
                            {p.bullet}
                          </span>
                        )}
                        {p.runs.map((r, rIdx) => {
                          const basePt = r.fontSizePt || (el.isTitleHint ? 28 : 16);
                          const pxSize = Math.max(11, Math.round(basePt * 1.25));
                          return (
                            <span
                              key={rIdx}
                              style={{
                                fontSize: `${pxSize}px`,
                                fontWeight: r.bold || el.isTitleHint ? 700 : 400,
                                fontStyle: r.italic ? "italic" : "normal",
                                color: r.colorHex || "#0F172A",
                                whiteSpace: "pre-wrap",
                              }}
                            >
                              {r.text}
                            </span>
                          );
                        })}
                      </p>
                    ))}
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Interactive Private Annotation Layer matching PdfPageCanvas */}
        <PdfAnnotationLayer
          pageNumber={slide.slideNumber}
          width={displayWidth}
          height={displayHeight}
          activeTool={activeTool}
          activeColor={activeColor}
          annotations={pageAnnotations}
          onCreateAnnotation={onCreateAnnotation}
          onUpdateAnnotation={onUpdateAnnotation}
          onDeleteAnnotation={onDeleteAnnotation}
        />
      </div>

      {/* Slide indicator badge matching PDF reader corner */}
      <span className="pointer-events-none absolute bottom-1.5 right-2 rounded bg-slate-900/75 px-1.5 py-0.5 text-[10px] font-mono text-white">
        {slide.slideNumber} / {totalSlides}
      </span>

      {/* Floating "Ask AI About This Selection" pill */}
      {selectionPopup && (
        <button
          type="button"
          style={{ left: `${selectionPopup.x}px`, top: `${selectionPopup.y}px` }}
          onClick={() => {
            onAskAIWithSelection(selectionPopup.text, slide.slideNumber);
            setSelectionPopup(null);
            window.getSelection()?.removeAllRanges();
          }}
          className="absolute -translate-x-1/2 z-40 px-3 py-1.5 rounded-full bg-primary text-primary-foreground shadow-lg text-xs font-semibold flex items-center gap-1.5 hover:bg-primary/90 animate-in fade-in zoom-in-95"
        >
          <Sparkles className="w-3.5 h-3.5" />
          Ask AI About This Selection
        </button>
      )}
    </div>
  );
}
