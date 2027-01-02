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
  Highlighter,
  PenTool,
  Underline,
  StickyNote,
  Bookmark,
  Eraser,
  MousePointer,
  Volume2,
  Calculator,
  Video,
  ExternalLink,
} from "lucide-react";

function getYouTubeEmbedUrl(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl);
    const host = parsed.hostname.toLowerCase();
    if (host.includes("youtu.be")) {
      const id = parsed.pathname.replace(/^\//, "").split("/")[0];
      return id ? `https://www.youtube.com/embed/${id}` : null;
    }
    if (host.includes("youtube.com")) {
      const v = parsed.searchParams.get("v");
      if (v) return `https://www.youtube.com/embed/${v}`;
      if (parsed.pathname.includes("/embed/")) return rawUrl;
    }
  } catch {
    // ignore
  }
  return null;
}

function getFileExtension(pathOrUrl: string): string {
  const clean = pathOrUrl.split("?")[0].split("#")[0].toLowerCase();
  const ext = clean.split(".").pop() || "";
  return ext;
}
import { PastQuestionCollection } from "@/types/pastQuestions";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { PptxSlideCanvas } from "@/components/pastQuestions/PptxSlideCanvas";
import {
  createSlideDeckDocumentAdapter,
  parsePowerPointDeck,
  type ParsedSlideDeck,
} from "@/lib/pptxSlideEngine";
import {
  ANNOTATION_COLORS,
  PdfAnnotationLayer,
} from "@/components/pdf/PdfAnnotationLayer";
import {
  PdfAIAssistantPanel,
  type SelectedTextContext,
} from "@/components/pdf/PdfAIAssistantPanel";
import { PdfAudioReaderBar } from "@/components/pdf/PdfAudioReaderBar";
import { ScientificCalculator } from "@/components/quiz/ScientificCalculator";
import { VideoRecommendationsPanel } from "@/components/library/VideoRecommendationsPanel";
import {
  createPdfAnnotation,
  deletePdfAnnotation,
  detectPdfByteSize,
  fetchPdfAnnotations,
  getReadingProgress,
  MAX_FULL_AI_PDF_BYTES,
  saveReadingProgress,
  updatePdfAnnotation,
  type AnnotationTool,
  type AnnotationType,
  type PdfAnnotationRecord,
  type PdfResourceType,
} from "@/lib/pdfReadingService";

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
  resourceType?: PdfResourceType;
}

interface PdfPageCanvasProps {
  pdfDoc: PDFDocumentProxy;
  pageNumber: number;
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

/**
 * Renders an individual PDF page onto a high-DPI canvas + PDF.js TextLayer + personal Annotation overlay.
 */
function PdfPageCanvas({
  pdfDoc,
  pageNumber,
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
}: PdfPageCanvasProps) {
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const textLayerRef = useRef<HTMLDivElement | null>(null);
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

        // Render selectable PDF.js TextLayer aligned cleanly with the scaled viewport
        if (!cancelled && textLayerRef.current) {
          const textContainer = textLayerRef.current;
          textContainer.innerHTML = "";
          textContainer.style.setProperty("--total-scale-factor", String(displayScale));
          const textLayer = new pdfjsLib.TextLayer({
            textContentSource: page.streamTextContent(),
            container: textContainer,
            viewport: displayViewport,
          });
          await textLayer.render();
        }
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
        <div ref={textLayerRef} className="textLayer" />
        {dimensions && (
          <PdfAnnotationLayer
            pageNumber={pageNumber}
            width={dimensions.width}
            height={dimensions.height}
            activeTool={activeTool}
            activeColor={activeColor}
            annotations={annotations}
            onCreateAnnotation={onCreateAnnotation}
            onUpdateAnnotation={onUpdateAnnotation}
            onDeleteAnnotation={onDeleteAnnotation}
            onAskAIWithSelection={onAskAIWithSelection}
          />
        )}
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
  resourceType = "collection",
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

  // Study Suite States (AI Assistant, Annotations, Progress, Audio TTS, Calculator, Videos)
  const [userId, setUserId] = useState<string>("");
  const [aiPanelOpen, setAiPanelOpen] = useState(false);
  const [videosPanelOpen, setVideosPanelOpen] = useState(false);
  const [audioOpen, setAudioOpen] = useState(false);
  const [calcOpen, setCalcOpen] = useState(false);
  const [annotBarOpen, setAnnotBarOpen] = useState(false);
  const [activeTool, setActiveTool] = useState<AnnotationTool>("select");
  const [activeColor, setActiveColor] = useState<string>(ANNOTATION_COLORS[0].hex);
  const [annotations, setAnnotations] = useState<PdfAnnotationRecord[]>([]);
  const [selectedTextCtx, setSelectedTextCtx] = useState<SelectedTextContext | null>(null);
  const [pdfSizeMB, setPdfSizeMB] = useState<number | null>(null);
  const [isLargePdf, setIsLargePdf] = useState(false);
  const [mediaKind, setMediaKind] = useState<"pdf" | "presentation" | "youtube">("pdf");
  const [slideDeck, setSlideDeck] = useState<ParsedSlideDeck | null>(null);
  const restoredForDocRef = useRef<string>("");

  // Document text search
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [searching, setSearching] = useState(false);
  const [matchingPages, setMatchingPages] = useState<number[]>([]);

  const readerRootRef = useRef<HTMLDivElement | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const pageElementsRef = useRef<Map<number, HTMLDivElement>>(new Map());
  const pinchStartRef = useRef<{ dist: number; startZoom: number } | null>(null);

  useEffect(() => {
    supabase.auth.getUser().then(({ data }) => {
      if (data.user?.id) setUserId(data.user.id);
    });
  }, []);

  // Recalculate PDF viewport width when side panel toggles
  useEffect(() => {
    if (!isOpen || !scrollContainerRef.current) return;
    const timer = setTimeout(() => {
      if (scrollContainerRef.current) {
        setContainerWidth(scrollContainerRef.current.clientWidth);
      }
    }, 60);
    return () => clearTimeout(timer);
  }, [isOpen, aiPanelOpen, videosPanelOpen, totalPages, mediaKind]);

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

  // Fetch PDF/PPTX bytes or signed URL whenever collection / doc type changes
  useEffect(() => {
    if (!collection || !isOpen) {
      setPdfBytes(null);
      setDirectUrl("");
      setPdfDoc(null);
      setSlideDeck((prev) => {
        prev?.cleanup();
        return null;
      });
      setPdfError(null);
      setIsLoadingPdf(false);
      setCurrentPage(1);
      setTotalPages(0);
      setPageInput("1");
      return;
    }

    let isMounted = true;
    let localDeck: ParsedSlideDeck | null = null;

    async function loadDocument() {
      setIsLoadingPdf(true);
      setPdfError(null);
      setPdfDoc(null);
      setSlideDeck((prev) => {
        prev?.cleanup();
        return null;
      });
      setPdfBytes(null);
      setDirectUrl("");
      setCurrentPage(1);
      setTotalPages(0);
      setPageInput("1");

      try {
        const renderedPdfUrl = (collection as PastQuestionCollection & { rendered_pdf_url?: string | null })
          .rendered_pdf_url;
        let rawPath =
          activeDocType === "question" && renderedPdfUrl
            ? renderedPdfUrl
            : collection!.document_url;
        if (activeDocType === "answers") {
          rawPath = collection!.answers_document_url || "";
        } else if (activeDocType === "marking_scheme") {
          rawPath = collection!.marking_scheme_document_url || "";
        }

        if (!rawPath || !rawPath.trim()) {
          throw new Error(
            activeDocType === "question"
              ? "No document file was attached to this resource yet."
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

        // Detect YouTube video lectures stored in Past Question Library
        const ytEmbed = getYouTubeEmbedUrl(resolvedDownloadUrl);
        if (ytEmbed) {
          if (isMounted) {
            setMediaKind("youtube");
            setPdfDoc(null);
            setTotalPages(0);
          }
          if (userId && collection?.id) {
            void saveReadingProgress({
              userId,
              resourceType,
              resourceId: collection.id,
              docType: activeDocType,
              resourceTitle: collection.title,
              resourceSubtitle: collection.compiler_name,
              subject: collection.subject,
              coverImageUrl: collection.cover_image_url,
              documentUrl: collection.document_url,
              lastPage: 1,
              totalPages: 1,
              scrollOffsetRatio: 0,
            });
          }
          return;
        }

        let bytes: Uint8Array | null = null;
        try {
          const response = await fetch(resolvedDownloadUrl);
          if (!response.ok) {
            throw new Error(`Document request returned status ${response.status}`);
          }
          const buffer = await response.arrayBuffer();
          bytes = new Uint8Array(buffer);
        } catch (fetchErr) {
          console.warn("Direct fetch failed, attempting URL load:", fetchErr);
        }

        if (!isMounted) return;

        if (bytes) {
          setPdfBytes(bytes);
        }

        const ext = getFileExtension(rawPath);
        const isPresentation =
          ext === "pptx" ||
          ext === "ppt" ||
          (!(activeDocType === "question" && renderedPdfUrl) &&
            ext !== "pdf" &&
            collection!.supported_formats?.some((f) => ["PPTX", "PPT"].includes(f.toUpperCase())));

        if (isPresentation) {
          if (!bytes) {
            throw new Error("Could not download PowerPoint file bytes for rendering.");
          }
          localDeck = await parsePowerPointDeck(bytes);
          if (!isMounted) {
            localDeck.cleanup();
            return;
          }
          const adapterDoc = createSlideDeckDocumentAdapter(localDeck);
          const byteCount = bytes.byteLength;
          const sizeMb = byteCount / (1024 * 1024);
          const largeFlag = byteCount > MAX_FULL_AI_PDF_BYTES;

          setMediaKind("presentation");
          setSlideDeck(localDeck);
          setPdfSizeMB(sizeMb);
          setIsLargePdf(largeFlag);
          setPdfDoc(adapterDoc);
          setTotalPages(localDeck.slides.length);
          setCurrentPage(1);
          setPageInput("1");
          return;
        }

        if (isMounted) setMediaKind("pdf");

        const loadingTask = pdfjsLib.getDocument(
          bytes ? { data: bytes.slice() } : { url: resolvedDownloadUrl }
        );
        const loadedDoc = await loadingTask.promise;

        // Measure file size for 50 MB AI indexing threshold
        const byteCount = await detectPdfByteSize(bytes, resolvedDownloadUrl);
        const sizeMb = byteCount ? byteCount / (1024 * 1024) : null;
        const largeFlag = Boolean(byteCount && byteCount > MAX_FULL_AI_PDF_BYTES);

        if (isMounted) {
          setPdfSizeMB(sizeMb);
          setIsLargePdf(largeFlag);
          setPdfDoc(loadedDoc);
          setTotalPages(loadedDoc.numPages);
          setCurrentPage(1);
          setPageInput("1");
        }
      } catch (err) {
        console.error("STEM Genius document reader load error:", err);
        if (isMounted) {
          const msg = err instanceof Error ? err.message : "Failed to load document.";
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
      localDeck?.cleanup();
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

  // Load personal private annotations & restore reading progress when document loads
  useEffect(() => {
    if (!isOpen || !userId || !collection?.id || !pdfDoc || totalPages === 0) return;

    fetchPdfAnnotations({
      userId,
      resourceType,
      resourceId: collection.id,
      docType: activeDocType,
    }).then(setAnnotations);

    const docKey = `${collection.id}:${activeDocType}`;
    if (restoredForDocRef.current === docKey) return;
    restoredForDocRef.current = docKey;

    getReadingProgress({
      userId,
      resourceType,
      resourceId: collection.id,
      docType: activeDocType,
    }).then((prog) => {
      if (prog && prog.last_page > 1 && prog.last_page <= totalPages) {
        setTimeout(() => {
          const el = pageElementsRef.current.get(prog.last_page);
          if (el) {
            el.scrollIntoView({ behavior: "auto", block: "start" });
            setCurrentPage(prog.last_page);
            setPageInput(String(prog.last_page));
            toast.info(`Resumed at Page ${prog.last_page} of ${totalPages}`);
          } else if (prog.scroll_offset_ratio > 0 && scrollContainerRef.current) {
            const sc = scrollContainerRef.current;
            sc.scrollTop = prog.scroll_offset_ratio * Math.max(0, sc.scrollHeight - sc.clientHeight);
          }
        }, 260);
      } else {
        // Record initial open immediately so Recent Reads always reflects opened PDFs
        void saveReadingProgress({
          userId,
          resourceType,
          resourceId: collection.id,
          docType: activeDocType,
          resourceTitle: collection.title,
          resourceSubtitle: collection.compiler_name,
          subject: collection.subject,
          coverImageUrl: collection.cover_image_url,
          documentUrl: collection.document_url,
          lastPage: 1,
          totalPages,
          scrollOffsetRatio: 0,
        });
      }
    });
  }, [isOpen, userId, collection?.id, activeDocType, resourceType, pdfDoc, totalPages]);

  // Auto-save reading progress immediately when closing or switching page
  const flushReadingProgress = useCallback(() => {
    if (!userId || !collection?.id || !pdfDoc || totalPages === 0) return;
    const el = scrollContainerRef.current;
    const maxScroll = el ? Math.max(1, el.scrollHeight - el.clientHeight) : 1;
    const offsetRatio = el ? Math.min(1, Math.max(0, el.scrollTop / maxScroll)) : 0;

    void saveReadingProgress({
      userId,
      resourceType,
      resourceId: collection.id,
      docType: activeDocType,
      resourceTitle: collection.title,
      resourceSubtitle: collection.compiler_name,
      subject: collection.subject,
      coverImageUrl: collection.cover_image_url,
      documentUrl: collection.document_url,
      lastPage: currentPage,
      totalPages,
      scrollOffsetRatio: offsetRatio,
    });
  }, [userId, collection, resourceType, activeDocType, pdfDoc, currentPage, totalPages]);

  useEffect(() => {
    if (!isOpen || !userId || !collection?.id || !pdfDoc || totalPages === 0) return;
    const timer = setTimeout(flushReadingProgress, 350);
    return () => {
      clearTimeout(timer);
    };
  }, [isOpen, userId, collection?.id, pdfDoc, currentPage, totalPages, flushReadingProgress]);

  const handleCloseReader = useCallback(() => {
    flushReadingProgress();
    onClose();
  }, [flushReadingProgress, onClose]);

  const captureCurrentPageImage = useCallback(async (pageNumber: number): Promise<string | null> => {
    const pageWrapper = pageElementsRef.current.get(pageNumber);
    const canvas = pageWrapper?.querySelector("canvas");
    if (canvas && mediaKind === "pdf") {
      try {
        return canvas.toDataURL("image/png");
      } catch {
        return null;
      }
    }
    const slide = slideDeck?.slides[pageNumber - 1];
    if (slide) {
      try {
        const off = document.createElement("canvas");
        off.width = 960;
        off.height = 540;
        const ctx = off.getContext("2d");
        if (!ctx) return null;
        ctx.fillStyle = slide.backgroundHex || "#FFFFFF";
        ctx.fillRect(0, 0, off.width, off.height);
        ctx.fillStyle = "#0F172A";
        ctx.font = "bold 20px sans-serif";
        const lines = (slide.plainText || `Slide ${pageNumber}`).split("\n").slice(0, 14);
        lines.forEach((ln, idx) => {
          ctx.fillText(ln.slice(0, 90), 40, 60 + idx * 32);
          ctx.font = "16px sans-serif";
        });
        return off.toDataURL("image/png");
      } catch {
        return null;
      }
    }
    return null;
  }, [mediaKind, slideDeck]);

  const handleCreateAnnotation = async (params: {
    pageNumber: number;
    annotationType: AnnotationType;
    color: string;
    payload: PdfAnnotationRecord["payload"];
  }) => {
    if (!userId || !collection?.id) {
      toast.error("Please sign in to save personal annotations.");
      return;
    }
    try {
      const saved = await createPdfAnnotation({
        userId,
        resourceType,
        resourceId: collection.id,
        docType: activeDocType,
        ...params,
      });
      setAnnotations((prev) => [...prev, saved]);
    } catch (err: any) {
      toast.error(err?.message || "Could not save annotation.");
    }
  };

  const handleUpdateAnnotation = async (
    id: string,
    updates: { color?: string; payload?: PdfAnnotationRecord["payload"] }
  ) => {
    try {
      await updatePdfAnnotation(id, updates);
      setAnnotations((prev) =>
        prev.map((a) => (a.id === id ? { ...a, ...updates } : a))
      );
      toast.success("Annotation updated.");
    } catch (err: any) {
      toast.error(err?.message || "Could not update annotation.");
    }
  };

  const handleDeleteAnnotation = async (id: string) => {
    try {
      await deletePdfAnnotation(id);
      setAnnotations((prev) => prev.filter((a) => a.id !== id));
      toast.success("Annotation removed.");
    } catch (err: any) {
      toast.error(err?.message || "Could not remove annotation.");
    }
  };

  const handleAskAIWithSelection = (selectedText: string, pageNumber: number) => {
    setSelectedTextCtx({ text: selectedText, pageNumber });
    setVideosPanelOpen(false);
    setAiPanelOpen(true);
  };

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

      const ext =
        mediaKind === "presentation"
          ? slideDeck?.sourceFormat || getFileExtension(collection.document_url || "slides.pptx") || "pptx"
          : "pdf";
      const mime =
        ext === "pptx"
          ? "application/vnd.openxmlformats-officedocument.presentationml.presentation"
          : ext === "ppt"
            ? "application/vnd.ms-powerpoint"
            : "application/pdf";
      const blob = new Blob([bytesToSave], { type: mime });
      const blobUrl = URL.createObjectURL(blob);
      const link = document.createElement("a");
      const safeTitle = (collection.title || "stem-genius-paper")
        .replace(/[^a-zA-Z0-9._-]+/g, "_")
        .slice(0, 60);
      link.href = blobUrl;
      link.download = `${safeTitle}_${activeDocType}.${ext}`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(blobUrl), 2000);
      toast.success(`${ext.toUpperCase()} downloaded to your device!`);
    } catch {
      toast.error("Could not download file.");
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
      className="fixed inset-0 z-[60] w-screen h-[100dvh] flex flex-col bg-background text-foreground overflow-hidden"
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
              size="sm"
              variant={aiPanelOpen ? "default" : "outline"}
              onClick={() => {
                setAiPanelOpen((v) => !v);
                setVideosPanelOpen(false);
              }}
              className="h-8 px-2.5 text-xs gap-1 border-primary/40"
              title="AI Study Assistant"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>AI Assistant</span>
            </Button>

            <Button
              type="button"
              size="icon"
              variant={annotBarOpen ? "secondary" : "ghost"}
              onClick={() => setAnnotBarOpen((v) => !v)}
              className="h-8 w-8"
              title="Personal Highlight & Annotation Tools"
            >
              <Highlighter className="w-4 h-4" />
            </Button>

            <Button
              type="button"
              size="icon"
              variant={audioOpen ? "secondary" : "ghost"}
              onClick={() => setAudioOpen((v) => !v)}
              className="h-8 w-8"
              title="Audio Reading (Text-to-Speech)"
            >
              <Volume2 className="w-4 h-4" />
            </Button>

            <Button
              type="button"
              size="icon"
              variant={calcOpen ? "secondary" : "ghost"}
              onClick={() => setCalcOpen((v) => !v)}
              className="h-8 w-8"
              title="Scientific Calculator"
            >
              <Calculator className="w-4 h-4" />
            </Button>

            <Button
              type="button"
              size="icon"
              variant={videosPanelOpen ? "secondary" : "ghost"}
              onClick={() => {
                setVideosPanelOpen((v) => !v);
                setAiPanelOpen(false);
              }}
              className="h-8 w-8"
              title="Recommended Explanation Videos"
            >
              <Video className="w-4 h-4" />
            </Button>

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
              <DropdownMenuContent align="end" className="w-60 z-[70]">
                <DropdownMenuItem
                  onClick={() => {
                    setAiPanelOpen((v) => !v);
                    setVideosPanelOpen(false);
                  }}
                  className="gap-2 text-xs font-semibold text-primary"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  {aiPanelOpen ? "Hide AI Assistant" : "Open AI Assistant"}
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => setAnnotBarOpen((v) => !v)} className="gap-2 text-xs">
                  <Highlighter className="w-3.5 h-3.5 text-yellow-400" />
                  {annotBarOpen ? "Hide Annotations Bar" : "Highlight & Annotate"}
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => setAudioOpen((v) => !v)} className="gap-2 text-xs">
                  <Volume2 className="w-3.5 h-3.5 text-primary" />
                  Audio Reader (TTS)
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => setCalcOpen((v) => !v)} className="gap-2 text-xs">
                  <Calculator className="w-3.5 h-3.5 text-primary" />
                  Scientific Calculator
                </DropdownMenuItem>
                <DropdownMenuItem
                  onClick={() => {
                    setVideosPanelOpen((v) => !v);
                    setAiPanelOpen(false);
                  }}
                  className="gap-2 text-xs"
                >
                  <Video className="w-3.5 h-3.5 text-primary" />
                  Recommended Videos
                </DropdownMenuItem>
                <DropdownMenuSeparator />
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
            onClick={handleCloseReader}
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

      {/* OPTIONAL ANNOTATION TOOLS BAR */}
      {annotBarOpen && (
        <div className="px-3 sm:px-5 py-1.5 bg-card border-b border-border/60 flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-1 flex-wrap">
            {(
              [
                { id: "select", label: "Select & AI", icon: MousePointer },
                { id: "highlight", label: "Highlighter", icon: Highlighter },
                { id: "underline", label: "Underline", icon: Underline },
                { id: "pen", label: "Pen", icon: PenTool },
                { id: "note", label: "Note", icon: StickyNote },
                { id: "marker", label: "Marker", icon: Bookmark },
                { id: "eraser", label: "Eraser", icon: Eraser },
              ] as const
            ).map((tool) => {
              const Icon = tool.icon;
              const isSelected = activeTool === tool.id;
              return (
                <Button
                  key={tool.id}
                  type="button"
                  size="sm"
                  variant={isSelected ? "default" : "outline"}
                  onClick={() => setActiveTool(tool.id)}
                  className="h-7 px-2 text-[11px] gap-1"
                >
                  <Icon className="w-3 h-3" />
                  <span className="hidden sm:inline">{tool.label}</span>
                </Button>
              );
            })}
          </div>

          <div className="flex items-center gap-1.5">
            <span className="text-[10px] text-muted-foreground hidden sm:inline">Color:</span>
            {ANNOTATION_COLORS.map((c) => (
              <button
                key={c.hex}
                type="button"
                onClick={() => setActiveColor(c.hex)}
                className={`w-5 h-5 rounded-full border-2 transition-transform ${
                  activeColor === c.hex ? "border-foreground scale-110" : "border-transparent"
                }`}
                style={{ backgroundColor: c.hex }}
                title={c.name}
                aria-label={`Select ${c.name} annotation color`}
              />
            ))}
          </div>
        </div>
      )}

      {/* OPTIONAL AUDIO READER TOOLBAR (TTS) */}
      <PdfAudioReaderBar
        isOpen={audioOpen}
        onClose={() => setAudioOpen(false)}
        pdfDoc={pdfDoc}
        currentPage={currentPage}
        totalPages={totalPages}
        isLargePdf={isLargePdf}
        onNavigateToPage={scrollToPage}
      />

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

      {/* MAIN SPLIT VIEWPORT: PDF / SLIDES / VIDEO CANVAS + COLLAPSIBLE AI / VIDEO SIDE PANEL */}
      <div className="flex-1 min-h-0 flex flex-col sm:flex-row overflow-hidden relative">
      <div
        ref={scrollContainerRef}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        className="flex-1 min-h-0 w-full bg-slate-950/90 relative overflow-auto p-2 sm:p-6 flex flex-col gap-5"
      >
        {(collection as PastQuestionCollection & { instruction_note?: string | null }).instruction_note ||
        collection.attribution_info?.includes("Advised to use with textbooks and atlas") ? (
          <div className="max-w-4xl w-full mx-auto rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-200 flex items-center gap-2 shrink-0">
            <BookOpen className="w-4 h-4 text-amber-400 shrink-0" />
            <span>
              <strong>General Instruction:</strong>{" "}
              {(collection as PastQuestionCollection & { instruction_note?: string | null }).instruction_note ||
                "Advised to use with textbooks and atlas."}
            </span>
          </div>
        ) : null}

        {isLoadingPdf ? (
          <div className="flex flex-col items-center gap-3 text-center p-6 m-auto">
            <Loader2 className="w-10 h-10 animate-spin text-primary" />
            <p className="text-sm font-medium text-foreground">
              Loading{" "}
              {activeDocType === "answers"
                ? "Answer Guide"
                : activeDocType === "marking_scheme"
                ? "Marking Scheme"
                : "Library Resource"}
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
                  Return to Resource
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
        ) : mediaKind === "youtube" && directUrl ? (
          <div className="max-w-4xl w-full mx-auto my-auto space-y-3 bg-card/90 p-4 sm:p-6 rounded-2xl border border-border/60">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-bold text-foreground">
                <Video className="w-4 h-4 text-primary" />
                Video Lecture Resource
              </div>
              <Button asChild size="sm" variant="outline" className="h-8 text-xs gap-1.5">
                <a href={directUrl} target="_blank" rel="noopener noreferrer">
                  <ExternalLink className="w-3.5 h-3.5" /> Open on YouTube
                </a>
              </Button>
            </div>
            <div className="aspect-video w-full rounded-xl overflow-hidden bg-black">
              <iframe
                src={getYouTubeEmbedUrl(directUrl) || directUrl}
                className="w-full h-full border-0"
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                allowFullScreen
                title={collection.title}
              />
            </div>
          </div>
        ) : mediaKind === "presentation" && slideDeck && slideDeck.slides.length > 0 ? (
          slideDeck.slides.map((slide) => (
            <PptxSlideCanvas
              key={`${activeDocType}-slide-${slide.slideNumber}`}
              slide={slide}
              totalSlides={slideDeck.slides.length}
              aspectRatio={slideDeck.aspectRatio}
              containerWidth={containerWidth}
              zoomLevel={zoomLevel}
              rotation={rotation}
              isMobile={isMobile}
              registerPageRef={registerPageRef}
              activeTool={activeTool}
              activeColor={activeColor}
              annotations={annotations}
              onCreateAnnotation={handleCreateAnnotation}
              onUpdateAnnotation={handleUpdateAnnotation}
              onDeleteAnnotation={handleDeleteAnnotation}
              onAskAIWithSelection={handleAskAIWithSelection}
            />
          ))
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
              activeTool={activeTool}
              activeColor={activeColor}
              annotations={annotations}
              onCreateAnnotation={handleCreateAnnotation}
              onUpdateAnnotation={handleUpdateAnnotation}
              onDeleteAnnotation={handleDeleteAnnotation}
              onAskAIWithSelection={handleAskAIWithSelection}
            />
          ))
        ) : null}
      </div>

      {/* Side AI Study Assistant Panel (PDF remains visible alongside it) */}
      <PdfAIAssistantPanel
        isOpen={aiPanelOpen}
        onClose={() => setAiPanelOpen(false)}
        userId={userId}
        resourceType={resourceType}
        resourceId={collection.id}
        docType={activeDocType}
        documentTitle={collection.title}
        subject={collection.subject}
        currentPage={currentPage}
        pdfDoc={pdfDoc}
        isLargePdf={isLargePdf}
        pdfSizeMB={pdfSizeMB}
        pendingSelection={selectedTextCtx}
        onClearSelection={() => setSelectedTextCtx(null)}
        onCaptureCurrentPageImage={captureCurrentPageImage}
      />

      {/* Side Video Recommendations Panel */}
      {videosPanelOpen && (
        <aside className="w-full sm:w-[360px] lg:w-[400px] h-[52vh] sm:h-full border-t sm:border-t-0 sm:border-l border-border/60 bg-card overflow-y-auto p-3.5 shrink-0 z-20">
          <VideoRecommendationsPanel
            resourceType={resourceType === "book" ? "book" : "collection"}
            resourceId={collection.id}
            resourceTitle={collection.title}
            compact
            onClose={() => setVideosPanelOpen(false)}
          />
        </aside>
      )}
      </div>

      {/* Floating Scientific Calculator Trigger positioned bottom-left so AI input/send area is never covered */}
      {!calcOpen && (
        <Button
          type="button"
          size="sm"
          onClick={() => setCalcOpen(true)}
          className="fixed bottom-12 left-4 z-[70] shadow-xl gap-1.5 rounded-full px-3.5"
          title="Open Scientific Calculator"
        >
          <Calculator className="w-4 h-4" />
          <span className="hidden sm:inline text-xs font-semibold">Calculator</span>
        </Button>
      )}
      <ScientificCalculator open={calcOpen} onClose={() => setCalcOpen(false)} />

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
