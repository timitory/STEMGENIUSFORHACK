import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  AlertCircle,
  Loader2,
  Pause,
  Play,
  SkipBack,
  SkipForward,
  Square,
  Volume2,
  X,
} from "lucide-react";
import { toast } from "sonner";
import type { PDFDocumentProxy } from "pdfjs-dist";

interface PdfAudioReaderBarProps {
  isOpen: boolean;
  onClose: () => void;
  pdfDoc: PDFDocumentProxy | null;
  currentPage: number;
  totalPages: number;
  isLargePdf: boolean;
  onNavigateToPage: (pageNum: number) => void;
}

/**
 * Optional audio-reading toolbar for supported PDFs (< 50 MB prioritised).
 * Uses Web SpeechSynthesis by default (zero external API cost, instant playback, speed control)
 * while syncing the PDF reader page automatically as chapters/pages advance.
 */
export function PdfAudioReaderBar({
  isOpen,
  onClose,
  pdfDoc,
  currentPage,
  totalPages,
  isLargePdf,
  onNavigateToPage,
}: PdfAudioReaderBarProps) {
  const [status, setStatus] = useState<"idle" | "extracting" | "playing" | "paused">("idle");
  const [activePage, setActivePage] = useState(currentPage);
  const [speed, setSpeed] = useState<string>("1");
  const [autoAdvance, setAutoAdvance] = useState(true);
  const [statusNote, setStatusNote] = useState("");
  const utteranceRef = useRef<SpeechSynthesisUtterance | null>(null);
  const stoppedManuallyRef = useRef(false);

  const speechSupported = typeof window !== "undefined" && "speechSynthesis" in window;

  useEffect(() => {
    setActivePage(currentPage);
  }, [currentPage]);

  useEffect(() => {
    return () => {
      if (speechSupported) {
        window.speechSynthesis.cancel();
      }
    };
  }, [speechSupported]);

  if (!isOpen) return null;

  const stopSpeech = () => {
    stoppedManuallyRef.current = true;
    if (speechSupported) {
      window.speechSynthesis.cancel();
    }
    utteranceRef.current = null;
    setStatus("idle");
    setStatusNote("");
  };

  const speakPage = async (pageNum: number) => {
    if (!pdfDoc || !speechSupported) {
      toast.error("Audio reading is not supported in this browser.");
      return;
    }

    stoppedManuallyRef.current = false;
    window.speechSynthesis.cancel();
    setStatus("extracting");
    setActivePage(pageNum);
    onNavigateToPage(pageNum);

    try {
      const page = await pdfDoc.getPage(pageNum);
      const tc = await page.getTextContent();
      const rawText = tc.items
        .map((item) => ("str" in item ? item.str : ""))
        .join(" ")
        .replace(/\s+/g, " ")
        .trim();

      if (!rawText) {
        setStatus("idle");
        setStatusNote(`Page ${pageNum} has no readable text layer.`);
        toast.info(`No selectable text found on Page ${pageNum}.`);
        return;
      }

      const utterance = new SpeechSynthesisUtterance(rawText);
      utterance.rate = parseFloat(speed) || 1;
      utterance.onstart = () => {
        setStatus("playing");
        setStatusNote(`Reading Page ${pageNum} of ${totalPages}`);
      };
      utterance.onend = () => {
        if (stoppedManuallyRef.current) return;
        if (autoAdvance && pageNum < totalPages) {
          void speakPage(pageNum + 1);
        } else {
          setStatus("idle");
          setStatusNote(`Finished Page ${pageNum}`);
        }
      };
      utterance.onerror = () => {
        if (!stoppedManuallyRef.current) {
          setStatus("idle");
          setStatusNote("Audio playback stopped.");
        }
      };

      utteranceRef.current = utterance;
      window.speechSynthesis.speak(utterance);
    } catch {
      setStatus("idle");
      toast.error(`Could not extract readable text from Page ${pageNum}.`);
    }
  };

  const handleTogglePlayPause = () => {
    if (!speechSupported) return;
    if (status === "playing") {
      window.speechSynthesis.pause();
      setStatus("paused");
    } else if (status === "paused") {
      window.speechSynthesis.resume();
      setStatus("playing");
    } else {
      void speakPage(activePage || currentPage || 1);
    }
  };

  const handleSpeedChange = (nextSpeed: string) => {
    setSpeed(nextSpeed);
    if (status === "playing" || status === "paused") {
      void speakPage(activePage);
    }
  };

  return (
    <div className="px-3 sm:px-5 py-2 bg-primary/10 border-b border-primary/25 flex flex-wrap items-center justify-between gap-2 shrink-0">
      <div className="flex items-center gap-2">
        <Volume2 className="w-4 h-4 text-primary shrink-0" />
        <span className="text-xs font-semibold text-foreground">Audio Reader</span>
        {isLargePdf && (
          <span className="inline-flex items-center gap-1 text-[10px] text-amber-400">
            <AlertCircle className="w-3 h-3" />
            &gt;50 MB PDF (page-by-page streaming)
          </span>
        )}
        {statusNote && (
          <span className="text-[11px] text-muted-foreground hidden sm:inline">
            • {statusNote}
          </span>
        )}
      </div>

      <div className="flex items-center gap-1.5 flex-wrap">
        <Button
          type="button"
          size="icon"
          variant="outline"
          className="h-7 w-7"
          disabled={activePage <= 1}
          onClick={() => void speakPage(Math.max(1, activePage - 1))}
          title="Previous Page Audio"
        >
          <SkipBack className="w-3.5 h-3.5" />
        </Button>

        <Button
          type="button"
          size="sm"
          onClick={handleTogglePlayPause}
          disabled={!pdfDoc || status === "extracting"}
          className="h-7 px-2.5 text-xs gap-1"
        >
          {status === "extracting" ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : status === "playing" ? (
            <Pause className="w-3.5 h-3.5" />
          ) : (
            <Play className="w-3.5 h-3.5" />
          )}
          {status === "playing" ? "Pause" : status === "paused" ? "Resume" : `Read p.${activePage}`}
        </Button>

        <Button
          type="button"
          size="icon"
          variant="outline"
          className="h-7 w-7"
          disabled={activePage >= totalPages}
          onClick={() => void speakPage(Math.min(totalPages, activePage + 1))}
          title="Next Page Audio"
        >
          <SkipForward className="w-3.5 h-3.5" />
        </Button>

        <Button
          type="button"
          size="icon"
          variant="outline"
          className="h-7 w-7"
          disabled={status === "idle"}
          onClick={stopSpeech}
          title="Stop Audio"
        >
          <Square className="w-3.5 h-3.5" />
        </Button>

        <Select value={speed} onValueChange={handleSpeedChange}>
          <SelectTrigger className="h-7 w-[72px] text-[11px] bg-background">
            <SelectValue />
          </SelectTrigger>
          <SelectContent className="z-[90]">
            <SelectItem value="0.75">0.75x</SelectItem>
            <SelectItem value="1">1.0x</SelectItem>
            <SelectItem value="1.25">1.25x</SelectItem>
            <SelectItem value="1.5">1.5x</SelectItem>
            <SelectItem value="2">2.0x</SelectItem>
          </SelectContent>
        </Select>

        <button
          type="button"
          onClick={() => setAutoAdvance((v) => !v)}
          className={`px-2 py-1 rounded text-[10px] border transition-colors ${
            autoAdvance
              ? "bg-primary/20 border-primary/40 text-primary font-semibold"
              : "bg-background border-border text-muted-foreground"
          }`}
          title="Automatically advance to next page"
        >
          Auto-next
        </button>

        <Button
          type="button"
          size="icon"
          variant="ghost"
          className="h-7 w-7"
          onClick={() => {
            stopSpeech();
            onClose();
          }}
          aria-label="Close audio reader"
        >
          <X className="w-3.5 h-3.5" />
        </Button>
      </div>
    </div>
  );
}
