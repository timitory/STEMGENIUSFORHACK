import { useState, useEffect, useRef, useCallback } from "react";
import { createPortal } from "react-dom";
import * as pdfjsLib from "pdfjs-dist";
import pdfWorkerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  FileText,
  ZoomIn,
  ZoomOut,
  Sparkles,
  CheckCircle2,
  BookOpen,
  ShieldCheck,
  X,
  Loader2,
  AlertCircle,
  RefreshCw,
  Maximize2,
  Minimize2,
  ChevronUp,
  ChevronDown,
  RotateCw,
  Download,
  Lock,
  Crown,
  Search,
  MoreVertical,
} from "lucide-react";
import { PastQuestionCollection } from "@/types/pastQuestions";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

type PDFDocumentProxy = Awaited<ReturnType<typeof pdfjsLib.getDocument>["promise"]>;
type PDFRenderTask = { cancel: () => void; promise: Promise<void> };

interface PDFDocumentReaderProps {
  collection: PastQuestionCollection | null;
  isOpen: boolean;
  onClose: () => void;
  onStartInteractivePractice?: (collection: PastQuestionCollection) => void;
  initialDocType?: "question" | "answers" | "marking_scheme";
  isPremium?: boolean;
}

interface PdfPageCanvasProps {
  pdfDoc: PDFDocumentProxy;
  pageNumber: number;
  containerWidth: number;
  zoomLevel: number;
  rotation: number;
  isMobile: boolean;
  registerPageRef: (pageNum: number, el: HTMLDivElement | null) => void;
}

/**
 * Renders an individual PDF page onto a high-DPI canvas lazily when near the viewport.
 */
function PdfPageCanvas({
  pdfDoc,
  pageNumber,
  containerWidth,
  zoomLevel,
  rotation,
  isMobile,
  registerPageRef,
}: PdfPageCanvasProps) {
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const renderTaskRef = useRef<PDFRenderTask | null>(null);
  const [shouldRender, setShouldRender] = useState(pageNumber <= 2);
  const [rendering, setRendering] = useState(false);
  const [dimensions, setDimensions] = useState<{ width: number; height: number } | null>(null);

  const setRefs = useCallback(
    (el: HTMLDivElement | null) => {
      wrapperRef.current = el;
      registerPageRef(pageNumber, el);
    },
    [pageNumber, registerPageRef]
  );

  useEffect(() => {
    const el = wrapperRef.current;
    if (!el) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setShouldRender(true);
        }
      },
      { rootMargin: "700px 0px" }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!shouldRender || !canvasRef.current) return;
    let cancelled = false;

    const drawPage = async () => {
      if (renderTaskRef.current) {
        try {
          renderTaskRef.current.cancel();
        } catch {
          // Ignore cancellation errors
        }
        renderTaskRef.current = null;
      }

      setRendering(true);
      try {
        const page = await pdfDoc.getPage(pageNumber);
        if (cancelled || !canvasRef.current) return;

        const baseViewport = page.getViewport({ scale: 1, rotation });
        const availableWidth = Math.max(containerWidth - (isMobile ? 16 : 48), 260);
        const fitWidthScale = availableWidth / baseViewport.width;
        const baseScale = isMobile ? fitWidthScale : Math.min(1.35, fitWidthScale);
        const displayScale = baseScale * (zoomLevel / 100);
        const pixelRatio = Math.min(window.devicePixelRatio || 1, 2.5);

        const displayViewport = page.getViewport({ scale: displayScale, rotation });
        const renderViewport = page.getViewport({
          scale: displayScale * pixelRatio,
          rotation,
        });

        const canvas = canvasRef.current;
        const ctx = canvas.getContext("2d");
        if (!ctx) return;

        canvas.width = Math.ceil(renderViewport.width);
        canvas.height = Math.ceil(renderViewport.height);
        canvas.style.width = `${Math.round(displayViewport.width)}px`;
        canvas.style.height = `${Math.round(displayViewport.height)}px`;

        setDimensions({
          width: Math.round(displayViewport.width),
          height: Math.round(displayViewport.height),
        });

        const task = page.render({
          canvasContext: ctx,
          viewport: renderViewport,
          canvas,
        }) as unknown as PDFRenderTask;
        renderTaskRef.current = task;
        await task.promise;
        renderTaskRef.current = null;
      } catch (err) {
        const errName = (err as { name?: string } | null)?.name;
        if (errName !== "RenderingCancelledException") {
          console.error(`Page ${pageNumber} render error:`, err);
        }
      } finally {
        if (!cancelled) {
          setRendering(false);
        }
      }
    };

    void drawPage();

    return () => {
      cancelled = true;
      if (renderTaskRef.current) {
        try {
          renderTaskRef.current.cancel();
        } catch {
          // Ignore cancellation errors
        }
      }
    };
  }, [pdfDoc, pageNumber, containerWidth, zoomLevel, rotation, isMobile, shouldRender]);

  return (
    <div
      ref={setRefs}
      data-page-number={pageNumber}
      className="relative flex flex-col items-center justify-center shrink-0 mx-auto"
      style={{
        minHeight: dimensions ? `${dimensions.height}px` : isMobile ? "420px" : "680px",
        width: dimensions ? `${dimensions.width}px` : "100%",
      }}
    >
      <div className="relative rounded-lg overflow-hidden shadow-2xl border border-border/50 bg-white">
        {rendering && (
          <div className="absolute inset-0 flex items-center justify-center bg-black/15 z-10 pointer-events-none">
            <Loader2 className="w-6 h-6 animate-spin text-primary" />
          </div>
        )}
        <canvas ref={canvasRef} className="block bg-white" />
      </div>
      <span className="mt-1.5 text-[10px] font-mono text-muted-foreground/80">
        Page {pageNumber}
      </span>
    </div>
  );
}

const MIN_ZOOM = 50;
const MAX_ZOOM = 300;
const ZOOM_STEP = 25;

export function PDFDocumentReader({
  collection,
  isOpen,
  onClose,
  onStartInteractivePractice,
  initialDocType = "question",
  isPremium = false,
}: PDFDocumentReaderProps) {
  const [zoomLevel, setZoomLevel] = useState(100);
  const [rotation, setRotation] = useState(0);
  const [activeDocType, setActiveDocType] = useState<"question" | "answers" | "marking_scheme">(initialDocType);
  const [pdfBytes, setPdfBytes] = useState<Uint8Array | null>(null);
  const [directUrl, setDirectUrl] = useState<string>("");
  const [pdfDoc, setPdfDoc] = useState<PDFDocumentProxy | null>(null);
  const [isLoadingPdf, setIsLoadingPdf] = useState(false);
  const [pdfError, setPdfError] = useState<string | null>(null);

  const [currentPage, setCurrentPage] = useState(1);
  const [totalPages, setTotalPages] = useState(0);
  const [pageInput, setPageInput] = useState("1");
  const [containerWidth, setContainerWidth] = useState(
    typeof window !== "undefined" ? window.innerWidth : 800
  );
  const [isMobile, setIsMobile] = useState(
    typeof window !== "undefined" ? window.innerWidth < 640 : false
  );
  const [isFullscreen, setIsFullscreen] = useState(false);

  // Document text search
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [searching, setSearching] = useState(false);
  const [matchingPages, setMatchingPages] = useState<number[]>([]);

  const readerRootRef = useRef<HTMLDivElement | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const pageElementsRef = useRef<Map<number, HTMLDivElement>>(new Map());
  const pinchStartRef = useRef<{ dist: number; startZoom: number } | null>(null);

  // Sync mobile & viewport width + lock body scroll while open
  useEffect(() => {
    if (!isOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const updateDimensions = () => {
      setIsMobile(window.innerWidth < 640);
      if (scrollContainerRef.current) {
        setContainerWidth(scrollContainerRef.current.clientWidth);
      } else {
        setContainerWidth(window.innerWidth);
      }
    };

    updateDimensions();
    window.addEventListener("resize", updateDimensions);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("resize", updateDimensions);
    };
  }, [isOpen]);

  // Reset state when opening or switching document type
  useEffect(() => {
    if (isOpen) {
      setActiveDocType(initialDocType || "question");
      setZoomLevel(100);
      setRotation(0);
      setSearchOpen(false);
      setSearchQuery("");
      setMatchingPages([]);
    }
  }, [initialDocType, isOpen]);

  // Listen to browser Fullscreen API & keyboard shortcuts (Escape, Ctrl+S block, +/- zoom)
  useEffect(() => {
    if (!isOpen) return;
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === "s" || e.key.toLowerCase() === "p")) {
        if (!isPremium) {
          e.preventDefault();
          toast.info("Saving or printing library PDFs requires a STEM Genius PRO subscription.");
          return;
        }
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "f") {
        e.preventDefault();
        setSearchOpen(true);
        return;
      }
      if (e.key === "Escape") {
        if (searchOpen) {
          setSearchOpen(false);
        } else if (document.fullscreenElement) {
          document.exitFullscreen().catch(() => {});
        } else {
          onClose();
        }
      }
    };

    document.addEventListener("fullscreenchange", onFsChange);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("fullscreenchange", onFsChange);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [isOpen, isPremium, searchOpen, onClose]);

  // Ctrl + Wheel zoom inside viewport (matching Chrome PDF reader behavior)
  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!isOpen || !el) return;
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        setZoomLevel((prev) => {
          const delta = e.deltaY < 0 ? 15 : -15;
          return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, prev + delta));
        });
      }
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [isOpen, pdfDoc]);

  // Fetch PDF bytes or signed URL whenever collection / doc type changes
  useEffect(() => {
    if (!collection || !isOpen) {
      setPdfBytes(null);
      setDirectUrl("");
      setPdfDoc(null);
      setPdfError(null);
      setIsLoadingPdf(false);
      setCurrentPage(1);
      setTotalPages(0);
      setPageInput("1");
      return;
    }

    let isMounted = true;

    async function loadDocument() {
      setIsLoadingPdf(true);
      setPdfError(null);
      setPdfDoc(null);
      setPdfBytes(null);
      setDirectUrl("");
      setCurrentPage(1);
      setTotalPages(0);
      setPageInput("1");

      try {
        let rawPath = collection!.document_url;
        if (activeDocType === "answers") {
          rawPath = collection!.answers_document_url || "";
        } else if (activeDocType === "marking_scheme") {
          rawPath = collection!.marking_scheme_document_url || "";
        }

        if (!rawPath || !rawPath.trim()) {
          throw new Error(
            activeDocType === "question"
              ? "No PDF question file was attached to this collection yet."
              : `No separate ${activeDocType.replace("_", " ")} document was attached by the compiler.`
          );
        }

        rawPath = rawPath.trim();
        const bucketMarkerMatch = rawPath.match(
          /\/storage\/v1\/object\/(?:public|sign|authenticated)\/past-question-pdfs\/([^?]+)/i
        );
        if (bucketMarkerMatch?.[1]) {
          rawPath = decodeURIComponent(bucketMarkerMatch[1]);
        } else if (!rawPath.startsWith("http://") && !rawPath.startsWith("https://")) {
          rawPath = rawPath.replace(/^\/+/, "").replace(/^past-question-pdfs\//, "");
        }

        let resolvedDownloadUrl = rawPath;
        if (!rawPath.startsWith("http://") && !rawPath.startsWith("https://")) {
          const { data, error } = await supabase.storage
            .from("past-question-pdfs")
            .createSignedUrl(rawPath, 3600);

          if (error || !data?.signedUrl) {
            throw new Error(error?.message || "Could not retrieve document from secure storage.");
          }
          resolvedDownloadUrl = data.signedUrl;
        }

        if (isMounted) setDirectUrl(resolvedDownloadUrl);

        let bytes: Uint8Array | null = null;
        try {
          const response = await fetch(resolvedDownloadUrl);
          if (!response.ok) {
            throw new Error(`Document request returned status ${response.status}`);
          }
          const buffer = await response.arrayBuffer();
          bytes = new Uint8Array(buffer);
        } catch (fetchErr) {
          console.warn("Direct fetch failed, attempting PDF.js URL load:", fetchErr);
        }

        if (!isMounted) return;

        if (bytes) {
          setPdfBytes(bytes);
        }

        const loadingTask = pdfjsLib.getDocument(
          bytes ? { data: bytes.slice() } : { url: resolvedDownloadUrl }
        );
        const loadedDoc = await loadingTask.promise;

        if (isMounted) {
          setPdfDoc(loadedDoc);
          setTotalPages(loadedDoc.numPages);
          setCurrentPage(1);
          setPageInput("1");
        }
      } catch (err) {
        console.error("STEM Genius PDF reader load error:", err);
        if (isMounted) {
          const msg = err instanceof Error ? err.message : "Failed to load PDF document.";
          setPdfError(msg);
        }
      } finally {
        if (isMounted) {
          setIsLoadingPdf(false);
        }
      }
    }

    void loadDocument();

    return () => {
      isMounted = false;
    };
  }, [collection, isOpen, activeDocType]);

  // Track the currently visible page while scrolling
  useEffect(() => {
    const root = scrollContainerRef.current;
    if (!root || !pdfDoc || totalPages === 0) return;

    const handleScroll = () => {
      const rootRect = root.getBoundingClientRect();
      const centerY = rootRect.top + rootRect.height * 0.4;
      let closestPage = currentPage;
      let minDistance = Infinity;

      pageElementsRef.current.forEach((el, pageNum) => {
        const rect = el.getBoundingClientRect();
        const mid = (rect.top + rect.bottom) / 2;
        const dist = Math.abs(mid - centerY);
        if (dist < minDistance) {
          minDistance = dist;
          closestPage = pageNum;
        }
      });

      if (closestPage !== currentPage) {
        setCurrentPage(closestPage);
        setPageInput(String(closestPage));
      }
    };

    root.addEventListener("scroll", handleScroll, { passive: true });
    return () => root.removeEventListener("scroll", handleScroll);
  }, [pdfDoc, totalPages, currentPage]);

  const registerPageRef = useCallback((pageNum: number, el: HTMLDivElement | null) => {
    if (el) {
      pageElementsRef.current.set(pageNum, el);
    } else {
      pageElementsRef.current.delete(pageNum);
    }
  }, []);

  const scrollToPage = (targetPage: number) => {
    const safePage = Math.max(1, Math.min(totalPages || 1, targetPage));
    setCurrentPage(safePage);
    setPageInput(String(safePage));
    const el = pageElementsRef.current.get(safePage);
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  };

  const handlePageJumpSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = parseInt(pageInput, 10);
    if (!Number.isNaN(parsed)) {
      scrollToPage(parsed);
    } else {
      setPageInput(String(currentPage));
    }
  };

  const handleZoomIn = () => setZoomLevel((prev) => Math.min(MAX_ZOOM, prev + ZOOM_STEP));
  const handleZoomOut = () => setZoomLevel((prev) => Math.max(MIN_ZOOM, prev - ZOOM_STEP));
  const handleFitWidth = () => setZoomLevel(100);
  const handleRotate = () => setRotation((prev) => (prev + 90) % 360);

  const handleTouchStart = (e: React.TouchEvent) => {
    if (e.touches.length === 2) {
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      pinchStartRef.current = { dist: Math.hypot(dx, dy), startZoom: zoomLevel };
    }
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (e.touches.length === 2 && pinchStartRef.current) {
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      const dist = Math.hypot(dx, dy);
      const ratio = dist / Math.max(1, pinchStartRef.current.dist);
      const next = Math.min(
        MAX_ZOOM,
        Math.max(MIN_ZOOM, Math.round((pinchStartRef.current.startZoom * ratio) / 5) * 5)
      );
      setZoomLevel(next);
    }
  };

  const handleTouchEnd = () => {
    pinchStartRef.current = null;
  };

  const handleToggleFullscreen = async () => {
    if (!readerRootRef.current) return;
    try {
      if (!document.fullscreenElement) {
        await readerRootRef.current.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      // Some mobile browsers (iOS Safari) do not support Element.requestFullscreen when already 100dvh
    }
  };

  const handleDownloadPdf = async () => {
    if (!isPremium) {
      toast.info("PDF downloads are exclusive to STEM Genius PRO members.", {
        description: "Upgrade to PRO from your dashboard to save past papers offline.",
      });
      return;
    }
    if (!collection) return;

    try {
      let bytesToSave = pdfBytes;
      if (!bytesToSave && directUrl) {
        const res = await fetch(directUrl);
        if (!res.ok) throw new Error("Download failed");
        bytesToSave = new Uint8Array(await res.arrayBuffer());
      }
      if (!bytesToSave) {
        toast.error("Document data is still loading.");
        return;
      }

      const blob = new Blob([bytesToSave], { type: "application/pdf" });
      const blobUrl = URL.createObjectURL(blob);
      const link = document.createElement("a");
      const safeTitle = (collection.title || "stem-genius-paper")
        .replace(/[^a-zA-Z0-9._-]+/g, "_")
        .slice(0, 60);
      link.href = blobUrl;
      link.download = `${safeTitle}_${activeDocType}.pdf`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(blobUrl), 2000);
      toast.success("PDF downloaded to your device!");
    } catch {
      toast.error("Could not download PDF file.");
    }
  };

  const handleRunSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    const term = searchQuery.trim().toLowerCase();
    if (!term || !pdfDoc) {
      setMatchingPages([]);
      return;
    }
    setSearching(true);
    try {
      const hits: number[] = [];
      for (let i = 1; i <= pdfDoc.numPages; i++) {
        const page = await pdfDoc.getPage(i);
        const content = await page.getTextContent();
        const combined = content.items
          .map((item) => ("str" in item ? item.str : ""))
          .join(" ")
          .toLowerCase();
        if (combined.includes(term)) {
          hits.push(i);
        }
      }
      setMatchingPages(hits);
      if (hits.length > 0) {
        scrollToPage(hits[0]);
      } else {
        toast.info(`No matches found for "${searchQuery.trim()}"`);
      }
    } catch (err) {
      console.warn("PDF search notice:", err);
    } finally {
      setSearching(false);
    }
  };

  if (!isOpen || !collection) return null;

  const readerNode = (
    <div
      ref={readerRootRef}
      role="dialog"
      aria-modal="true"
      aria-label={collection.title}
      onContextMenu={(e) => {
        if (!isPremium) e.preventDefault();
      }}
      className="fixed inset-0 z-[60] w-screen h-[100dvh] flex flex-col bg-background text-foreground overflow-hidden select-none"
    >
      {/* STEM GENIUS PDF READER HEADER */}
      <header className="min-h-13 sm:h-15 px-2.5 sm:px-5 py-1.5 border-b border-border/60 bg-card/95 backdrop-blur-md flex items-center justify-between gap-2 shrink-0">
        {/* Left: STEM Genius Badge + Document Title */}
        <div className="flex items-center gap-2 sm:gap-3 min-w-0 flex-1">
          <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-lg bg-primary/15 border border-primary/30 flex items-center justify-center text-primary shrink-0">
            <FileText className="w-4 h-4 sm:w-5 sm:h-5" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <h2 className="text-xs sm:text-sm font-bold text-foreground truncate max-w-[140px] sm:max-w-xs md:max-w-md">
                {collection.title}
              </h2>
              <Badge
                variant="outline"
                className="text-[9px] sm:text-[10px] text-accent border-accent/40 hidden md:inline-flex shrink-0"
              >
                {collection.course_code || collection.subject}
              </Badge>
            </div>
            <p className="text-[10px] sm:text-[11px] text-muted-foreground truncate hidden sm:block">
              Compiled by <strong className="text-foreground">{collection.compiler_name}</strong>
              {collection.academic_level ? ` • ${collection.academic_level}` : ""}
            </p>
          </div>
        </div>

        {/* Center/Right: STEM Genius Native PDF Controls */}
        <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
          {/* Quick Page Indicator & Navigation (visible when doc loaded) */}
          {pdfDoc && totalPages > 0 && (
            <div className="flex items-center gap-0.5 sm:gap-1 bg-secondary/60 rounded-lg px-1 py-0.5 border border-border/60">
              <Button
                type="button"
                size="icon"
                variant="ghost"
                onClick={() => scrollToPage(currentPage - 1)}
                disabled={currentPage <= 1}
                className="h-7 w-6 sm:w-7"
                title="Previous Page"
              >
                <ChevronUp className="w-3.5 h-3.5" />
              </Button>
              <form onSubmit={handlePageJumpSubmit} className="flex items-center gap-1">
                <Input
                  type="text"
                  inputMode="numeric"
                  value={pageInput}
                  onChange={(e) => setPageInput(e.target.value)}
                  onBlur={() => setPageInput(String(currentPage))}
                  className="h-6 w-9 sm:w-11 px-1 text-[11px] font-mono text-center bg-background/80 border-border/50"
                  aria-label="Current page"
                />
                <span className="text-[10px] sm:text-[11px] font-mono text-muted-foreground pr-1">
                  / {totalPages}
                </span>
              </form>
              <Button
                type="button"
                size="icon"
                variant="ghost"
                onClick={() => scrollToPage(currentPage + 1)}
                disabled={currentPage >= totalPages}
                className="h-7 w-6 sm:w-7"
                title="Next Page"
              >
                <ChevronDown className="w-3.5 h-3.5" />
              </Button>
            </div>
          )}

          {/* Zoom Controls (compact on mobile, full on sm+) */}
          <div className="flex items-center gap-0.5 bg-secondary/60 rounded-lg px-0.5 py-0.5 border border-border/60">
            <Button
              type="button"
              size="icon"
              variant="ghost"
              onClick={handleZoomOut}
              disabled={zoomLevel <= MIN_ZOOM}
              className="h-7 w-7"
              title="Zoom Out"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </Button>
            <button
              type="button"
              onClick={handleFitWidth}
              className="text-[10px] sm:text-[11px] font-mono px-1 sm:px-1.5 text-foreground hover:text-primary transition-colors min-w-[38px] sm:min-w-[44px] text-center"
              title="Reset to Fit Width (100%)"
            >
              {zoomLevel}%
            </button>
            <Button
              type="button"
              size="icon"
              variant="ghost"
              onClick={handleZoomIn}
              disabled={zoomLevel >= MAX_ZOOM}
              className="h-7 w-7"
              title="Zoom In"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </Button>
          </div>

          {/* Desktop Extra Toolbar Controls */}
          <div className="hidden md:flex items-center gap-1">
            <Button
              type="button"
              size="icon"
              variant={searchOpen ? "secondary" : "ghost"}
              onClick={() => setSearchOpen((v) => !v)}
              className="h-8 w-8"
              title="Find in document (Ctrl+F)"
            >
              <Search className="w-4 h-4" />
            </Button>

            <Button
              type="button"
              size="icon"
              variant="ghost"
              onClick={handleRotate}
              className="h-8 w-8"
              title="Rotate 90° clockwise"
            >
              <RotateCw className="w-4 h-4" />
            </Button>

            <Button
              type="button"
              size="icon"
              variant="ghost"
              onClick={handleFitWidth}
              className="h-8 w-8"
              title="Fit to width"
            >
              <Minimize2 className="w-4 h-4" />
            </Button>

            <Button
              type="button"
              size="icon"
              variant="ghost"
              onClick={handleToggleFullscreen}
              className="h-8 w-8"
              title={isFullscreen ? "Exit Fullscreen" : "Fullscreen"}
            >
              {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
            </Button>

            {/* Download Button — Strictly active ONLY for Premium users */}
            <Button
              type="button"
              size="sm"
              variant={isPremium ? "outline" : "secondary"}
              disabled={!isPremium || !pdfDoc}
              onClick={handleDownloadPdf}
              title={
                isPremium
                  ? "Download PDF copy"
                  : "PRO Feature: Upgrade to STEM Genius PRO to download PDFs"
              }
              className={`h-8 px-2.5 text-xs gap-1.5 ${
                isPremium
                  ? "border-primary/40 text-primary hover:bg-primary/10"
                  : "opacity-60 cursor-not-allowed text-muted-foreground"
              }`}
            >
              {isPremium ? (
                <>
                  <Download className="w-3.5 h-3.5" />
                  <span>Download</span>
                </>
              ) : (
                <>
                  <Lock className="w-3 h-3" />
                  <span>Download</span>
                  <Badge className="bg-accent/20 text-accent border-accent/30 text-[9px] px-1 py-0 ml-0.5">
                    <Crown className="w-2.5 h-2.5 mr-0.5" />
                    PRO
                  </Badge>
                </>
              )}
            </Button>
          </div>

          {/* Interactive CBT Mode Trigger */}
          {onStartInteractivePractice && (
            <Button
              type="button"
              size="sm"
              onClick={() => {
                onClose();
                onStartInteractivePractice(collection);
              }}
              className="h-8 px-2 sm:px-3 text-xs font-semibold bg-primary hover:bg-primary/90 text-primary-foreground gap-1.5 hidden sm:inline-flex"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>Practise CBT</span>
            </Button>
          )}

          {/* Mobile Overflow Tools Dropdown */}
          <div className="md:hidden">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  className="h-8 w-8"
                  aria-label="More PDF reader options"
                >
                  <MoreVertical className="w-4 h-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56 z-[70]">
                <DropdownMenuItem onClick={() => setSearchOpen((v) => !v)} className="gap-2 text-xs">
                  <Search className="w-3.5 h-3.5 text-primary" />
                  Find in Document
                </DropdownMenuItem>
                <DropdownMenuItem onClick={handleRotate} className="gap-2 text-xs">
                  <RotateCw className="w-3.5 h-3.5" />
                  Rotate 90°
                </DropdownMenuItem>
                <DropdownMenuItem onClick={handleFitWidth} className="gap-2 text-xs">
                  <Minimize2 className="w-3.5 h-3.5" />
                  Fit to Screen Width
                </DropdownMenuItem>
                {onStartInteractivePractice && (
                  <DropdownMenuItem
                    onClick={() => {
                      onClose();
                      onStartInteractivePractice(collection);
                    }}
                    className="gap-2 text-xs font-semibold text-primary"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    Practise CBT Mode
                  </DropdownMenuItem>
                )}
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  disabled={!isPremium || !pdfDoc}
                  onClick={handleDownloadPdf}
                  className="gap-2 text-xs justify-between"
                >
                  <span className="flex items-center gap-2">
                    {isPremium ? <Download className="w-3.5 h-3.5 text-primary" /> : <Lock className="w-3.5 h-3.5" />}
                    Download PDF
                  </span>
                  {!isPremium && (
                    <Badge className="bg-accent/20 text-accent text-[9px] px-1 py-0">
                      PRO Only
                    </Badge>
                  )}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>

          <Button
            type="button"
            size="icon"
            variant="ghost"
            onClick={onClose}
            className="h-8 w-8 text-muted-foreground hover:text-foreground shrink-0"
            aria-label="Close document reader"
          >
            <X className="w-4 h-4" />
          </Button>
        </div>
      </header>

      {/* DOCUMENT TYPE SELECTOR & COMPILER BAR */}
      <div className="flex items-center justify-between gap-2 px-3 sm:px-5 py-1.5 bg-secondary/30 border-b border-border/40 shrink-0 overflow-x-auto no-scrollbar">
        <div className="flex items-center gap-1.5 sm:gap-2">
          <Button
            type="button"
            size="sm"
            variant={activeDocType === "question" ? "default" : "outline"}
            onClick={() => setActiveDocType("question")}
            className="h-7 text-[11px] sm:text-xs gap-1.5 border-border/60 shrink-0"
          >
            <FileText className="w-3.5 h-3.5" />
            Question Paper
          </Button>

          {(collection.answers_document_url || collection.has_answers) && (
            <Button
              type="button"
              size="sm"
              variant={activeDocType === "answers" ? "default" : "outline"}
              onClick={() => setActiveDocType("answers")}
              className={`h-7 text-[11px] sm:text-xs gap-1.5 border-emerald-500/40 shrink-0 ${
                activeDocType === "answers" ? "bg-emerald-600 text-white" : "text-emerald-400 hover:bg-emerald-500/10"
              }`}
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              Answers &amp; Solutions
            </Button>
          )}

          {(collection.marking_scheme_document_url || collection.has_marking_scheme) && (
            <Button
              type="button"
              size="sm"
              variant={activeDocType === "marking_scheme" ? "default" : "outline"}
              onClick={() => setActiveDocType("marking_scheme")}
              className={`h-7 text-[11px] sm:text-xs gap-1.5 border-blue-500/40 shrink-0 ${
                activeDocType === "marking_scheme" ? "bg-blue-600 text-white" : "text-blue-400 hover:bg-blue-500/10"
              }`}
            >
              <BookOpen className="w-3.5 h-3.5" />
              Marking Scheme
            </Button>
          )}
        </div>

        {!isPremium && (
          <div className="hidden lg:flex items-center gap-1.5 text-[11px] text-muted-foreground shrink-0">
            <Lock className="w-3 h-3 text-accent" />
            <span>Read-only Library View • PRO required to download</span>
          </div>
        )}
      </div>

      {/* OPTIONAL COLLAPSIBLE SEARCH BAR */}
      {searchOpen && (
        <div className="px-3 sm:px-5 py-2 bg-card/90 border-b border-border/50 flex flex-wrap items-center gap-2 shrink-0">
          <form onSubmit={handleRunSearch} className="flex items-center gap-1.5 flex-1 max-w-md">
            <Input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Find text in document..."
              className="h-8 text-xs bg-background"
              autoFocus
            />
            <Button type="submit" size="sm" disabled={searching || !pdfDoc} className="h-8 text-xs px-3">
              {searching ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : "Find"}
            </Button>
          </form>
          {matchingPages.length > 0 && (
            <div className="flex items-center gap-1 overflow-x-auto text-[11px]">
              <span className="text-muted-foreground mr-1">Matches:</span>
              {matchingPages.map((pg) => (
                <button
                  key={pg}
                  type="button"
                  onClick={() => scrollToPage(pg)}
                  className={`px-2 py-0.5 rounded border text-[11px] font-mono ${
                    currentPage === pg
                      ? "bg-primary text-primary-foreground border-primary"
                      : "bg-secondary/70 border-border/60 hover:bg-secondary"
                  }`}
                >
                  p.{pg}
                </button>
              ))}
            </div>
          )}
          <Button
            type="button"
            size="icon"
            variant="ghost"
            onClick={() => setSearchOpen(false)}
            className="h-7 w-7 ml-auto"
          >
            <X className="w-3.5 h-3.5" />
          </Button>
        </div>
      )}

      {/* MAIN DOCUMENT SCROLLING VIEWPORT */}
      <div
        ref={scrollContainerRef}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        className="flex-1 min-h-0 w-full bg-slate-950/90 relative overflow-auto p-2 sm:p-6 flex flex-col gap-5"
      >
        {isLoadingPdf ? (
          <div className="flex flex-col items-center gap-3 text-center p-6 m-auto">
            <Loader2 className="w-10 h-10 animate-spin text-primary" />
            <p className="text-sm font-medium text-foreground">
              Loading{" "}
              {activeDocType === "answers"
                ? "Answer Guide"
                : activeDocType === "marking_scheme"
                ? "Marking Scheme"
                : "Examination Paper"}
              ...
            </p>
            <p className="text-xs text-muted-foreground">Preparing STEM Genius secured reader...</p>
          </div>
        ) : pdfError ? (
          <div className="max-w-md p-6 text-center space-y-4 m-auto bg-card/80 rounded-2xl border border-border/60">
            <AlertCircle className="w-12 h-12 text-destructive mx-auto" />
            <h3 className="text-base font-bold text-foreground">Document Unavailable</h3>
            <p className="text-xs text-muted-foreground leading-relaxed">{pdfError}</p>
            <div className="flex flex-wrap items-center justify-center gap-2">
              {activeDocType !== "question" && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setActiveDocType("question")}
                  className="text-xs border-border/60 gap-1.5"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Return to Question Paper
                </Button>
              )}
              {onStartInteractivePractice && (
                <Button
                  type="button"
                  size="sm"
                  onClick={() => {
                    onClose();
                    onStartInteractivePractice(collection);
                  }}
                  className="text-xs gap-1.5"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  Practise CBT Instead
                </Button>
              )}
            </div>
          </div>
        ) : pdfDoc && totalPages > 0 ? (
          Array.from({ length: totalPages }, (_, idx) => idx + 1).map((pageNum) => (
            <PdfPageCanvas
              key={`${activeDocType}-${pageNum}`}
              pdfDoc={pdfDoc}
              pageNumber={pageNum}
              containerWidth={containerWidth}
              zoomLevel={zoomLevel}
              rotation={rotation}
              isMobile={isMobile}
              registerPageRef={registerPageRef}
            />
          ))
        ) : null}
      </div>

      {/* STEM GENIUS FOOTER */}
      <footer className="h-9 sm:h-10 px-3 sm:px-5 bg-card/95 border-t border-border/60 flex items-center justify-between text-[10px] sm:text-[11px] text-muted-foreground shrink-0">
        <div className="flex items-center gap-1.5 truncate">
          <ShieldCheck className="w-3.5 h-3.5 text-primary shrink-0" />
          <span className="truncate">STEM Genius University Library</span>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <span className="capitalize font-medium text-foreground">
            {activeDocType.replace("_", " ")}
          </span>
          <span className="hidden sm:inline">•</span>
          <span className="hidden sm:inline">
            {isPremium ? "PRO Download Enabled" : "Protected View"}
          </span>
        </div>
      </footer>
    </div>
  );

  return createPortal(readerNode, document.body);
}
