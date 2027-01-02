import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import { MathRenderer } from "@/components/MathRenderer";
import {
  AlertTriangle,
  Bot,
  Camera,
  FileCheck2,
  Image as ImageIcon,
  Loader2,
  Mic,
  MicOff,
  Quote,
  Send,
  Sparkles,
  User,
  X,
} from "lucide-react";
import { toast } from "sonner";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { fetchConversationMessages, streamChatMessage } from "@/lib/aiChatService";
import { ensurePdfAIConversationAndIndex, type PdfResourceType } from "@/lib/pdfReadingService";
import type { ChatAttachment } from "@/types/aiChat";

export interface SelectedTextContext {
  text: string;
  pageNumber: number;
}

interface ChatMessageItem {
  id: string;
  role: "user" | "assistant";
  content: string;
  imagePreview?: string;
}

interface PdfAIAssistantPanelProps {
  isOpen: boolean;
  onClose: () => void;
  userId: string;
  resourceType: PdfResourceType;
  resourceId: string;
  docType: string;
  documentTitle: string;
  subject?: string;
  currentPage: number;
  pdfDoc: PDFDocumentProxy | null;
  isLargePdf: boolean;
  pdfSizeMB: number | null;
  pendingSelection: SelectedTextContext | null;
  onClearSelection: () => void;
  onCaptureCurrentPageImage?: (pageNumber: number) => Promise<string | null>;
}

interface PendingImageAttachment {
  name: string;
  type: string;
  size: number;
  dataUrl: string;
}

/**
 * Collapsible side panel positioned beside the PDF reader so the document remains visible.
 * Supports document-grounded Q&A, highlighted text selection explanations, image uploads / current
 * page diagram captures, and voice dictation.
 */
export function PdfAIAssistantPanel({
  isOpen,
  onClose,
  userId,
  resourceType,
  resourceId,
  docType,
  documentTitle,
  subject,
  currentPage,
  pdfDoc,
  isLargePdf,
  pdfSizeMB,
  pendingSelection,
  onClearSelection,
  onCaptureCurrentPageImage,
}: PdfAIAssistantPanelProps) {
  const [initializing, setInitializing] = useState(false);
  const [indexProgress, setIndexProgress] = useState("");
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [indexedDocumentId, setIndexedDocumentId] = useState<string | null>(null);
  const [indexedPages, setIndexedPages] = useState(0);
  const [messages, setMessages] = useState<ChatMessageItem[]>([]);
  const [input, setInput] = useState("");
  const [streaming, setStreaming] = useState(false);
  const [streamingText, setStreamingText] = useState("");
  const [initError, setInitError] = useState<string | null>(null);
  const [pendingImages, setPendingImages] = useState<PendingImageAttachment[]>([]);
  const [isListening, setIsListening] = useState(false);

  const imageInputRef = useRef<HTMLInputElement>(null);
  const recognitionRef = useRef<any>(null);
  const scrollBottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isOpen || !userId || !resourceId) return;
    let active = true;

    const init = async () => {
      setInitializing(true);
      setInitError(null);
      try {
        const res = await ensurePdfAIConversationAndIndex({
          userId,
          resourceType,
          resourceId,
          docType,
          title: documentTitle,
          subject,
          pdfDoc,
          isLargePdf,
          onProgress: (m) => active && setIndexProgress(m),
        });
        if (!active) return;
        setConversationId(res.conversationId);
        setIndexedDocumentId(res.indexedDocumentId);
        setIndexedPages(res.indexedPagesCount);

        const history = await fetchConversationMessages(res.conversationId);
        if (!active) return;
        setMessages(
          history.map((m) => ({
            id: m.id,
            role: m.role,
            content: m.content,
          }))
        );
      } catch (err: unknown) {
        if (active) setInitError(err instanceof Error ? err.message : "Could not prepare AI assistant for this PDF.");
      } finally {
        if (active) {
          setInitializing(false);
          setIndexProgress("");
        }
      }
    };

    void init();
    return () => {
      active = false;
    };
  }, [isOpen, userId, resourceType, resourceId, docType, documentTitle, subject, pdfDoc, isLargePdf]);

  useEffect(() => {
    scrollBottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages.length, streamingText, pendingSelection, pendingImages.length]);

  useEffect(() => {
    return () => {
      try {
        recognitionRef.current?.stop?.();
      } catch {
        // Ignore cleanup errors
      }
    };
  }, []);

  if (!isOpen) return null;

  const handleImageFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      toast.error("Please select an image file (PNG, JPG, WebP).");
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      toast.error("Image must be under 10 MB.");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        setPendingImages((prev) => [
          ...prev,
          { name: file.name, type: file.type, size: file.size, dataUrl: reader.result as string },
        ]);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleCapturePage = async () => {
    if (!onCaptureCurrentPageImage) return;
    const dataUrl = await onCaptureCurrentPageImage(currentPage);
    if (!dataUrl) {
      toast.error(`Page ${currentPage} has not finished rendering yet.`);
      return;
    }
    setPendingImages((prev) => [
      ...prev,
      {
        name: `page-${currentPage}.png`,
        type: "image/png",
        size: Math.round((dataUrl.length * 3) / 4),
        dataUrl,
      },
    ]);
    toast.success(`Captured Page ${currentPage} snapshot for visual AI analysis.`);
  };

  const toggleVoiceInput = () => {
    const SpeechRecognitionAPI =
      (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;

    if (!SpeechRecognitionAPI) {
      toast.error("Voice dictation is not supported in this browser. Try Chrome or Edge.");
      return;
    }

    if (isListening && recognitionRef.current) {
      recognitionRef.current.stop();
      setIsListening(false);
      return;
    }

    try {
      const recognition = new SpeechRecognitionAPI();
      recognition.lang = "en-US";
      recognition.interimResults = true;
      recognition.continuous = true;

      let committed = input ? `${input.trim()} ` : "";
      recognition.onresult = (event: any) => {
        let interim = "";
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const transcript = event.results[i][0].transcript;
          if (event.results[i].isFinal) {
            committed += `${transcript.trim()} `;
          } else {
            interim += transcript;
          }
        }
        setInput(`${committed}${interim}`.trimStart());
      };

      recognition.onerror = () => {
        setIsListening(false);
      };

      recognition.onend = () => {
        setIsListening(false);
      };

      recognitionRef.current = recognition;
      recognition.start();
      setIsListening(true);
      toast.info("Listening... Speak your question.");
    } catch {
      setIsListening(false);
      toast.error("Could not start microphone listening.");
    }
  };

  const handleSend = async (customPrompt?: string) => {
    const userPrompt = (customPrompt ?? input).trim();
    if ((!userPrompt && pendingImages.length === 0) || streaming || !conversationId) return;

    if (isListening && recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // Ignore stop errors
      }
      setIsListening(false);
    }

    const effectiveQuestion =
      userPrompt || "Please explain the diagram, formula, or problem shown in this attached image.";

    const composedPrompt = pendingSelection
      ? `[Document: "${documentTitle}" | Highlighted excerpt from Page ${pendingSelection.pageNumber}]\n"""\n${pendingSelection.text}\n"""\n\nStudent Question: ${effectiveQuestion}`
      : `[Currently viewing "${documentTitle}", Page ${currentPage}]\n${effectiveQuestion}`;

    const displayContent = pendingSelection
      ? `Regarding Page ${pendingSelection.pageNumber} selection ("${pendingSelection.text.slice(0, 90)}${pendingSelection.text.length > 90 ? "..." : ""}"):\n${effectiveQuestion}`
      : effectiveQuestion;

    const attachmentsPayload: ChatAttachment[] = pendingImages.map((img) => ({
      name: img.name,
      type: img.type,
      size: img.size,
      dataUrl: img.dataUrl,
    }));
    const firstImagePreview = pendingImages[0]?.dataUrl;

    setInput("");
    setPendingImages([]);
    onClearSelection();
    setMessages((prev) => [
      ...prev,
      {
        id: `local-u-${Date.now()}`,
        role: "user",
        content: displayContent,
        imagePreview: firstImagePreview,
      },
    ]);
    setStreaming(true);
    setStreamingText("");

    try {
      let accumulated = "";
      const response = await streamChatMessage({
        conversationId,
        message: composedPrompt,
        attachments: attachmentsPayload,
        documentIds: indexedDocumentId ? [indexedDocumentId] : undefined,
        responseMode: "balanced",
        onDelta: (delta) => {
          accumulated += delta;
          setStreamingText(accumulated);
        },
      });

      const finalText = response?.assistantMessage?.content || accumulated;
      setStreamingText("");
      if (finalText) {
        setMessages((prev) => [
          ...prev,
          { id: `local-a-${Date.now()}`, role: "assistant", content: finalText },
        ]);
      }
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "AI assistant failed to respond.");
    } finally {
      setStreaming(false);
      setStreamingText("");
    }
  };

  return (
    <aside className="w-full sm:w-[370px] lg:w-[410px] h-[54vh] sm:h-full border-t sm:border-t-0 sm:border-l border-border/60 bg-card flex flex-col shrink-0 z-20">
      {/* Header */}
      <div className="px-3.5 py-2.5 border-b border-border/60 flex items-center justify-between gap-2 bg-secondary/30 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-7 h-7 rounded-lg bg-primary/15 text-primary flex items-center justify-center shrink-0">
            <Sparkles className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <h3 className="text-xs font-bold text-foreground truncate">AI Study Assistant</h3>
            <p className="text-[10px] text-muted-foreground truncate">
              {isLargePdf
                ? `Large PDF (${pdfSizeMB?.toFixed(1) || ">50"} MB) — Selection & Visual AI Active`
                : indexedPages > 0
                ? `${indexedPages} pages grounded • Page ${currentPage}`
                : `Reading Page ${currentPage}`}
            </p>
          </div>
        </div>
        <Button type="button" size="icon" variant="ghost" onClick={onClose} className="h-7 w-7">
          <X className="w-4 h-4" />
        </Button>
      </div>

      {/* Document Size / Indexing Status Banner */}
      {isLargePdf ? (
        <div className="px-3 py-2 bg-amber-500/10 border-b border-amber-500/25 text-[11px] text-amber-300 flex items-start gap-2 shrink-0">
          <AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0" />
          <span>
            This file exceeds 50 MB, so automatic full-document indexing is skipped for speed.
            <strong> Highlight any text</strong>, attach an image, or snap the page for instant explanations.
          </span>
        </div>
      ) : indexedPages > 0 ? (
        <div className="px-3 py-1.5 bg-emerald-500/10 border-b border-emerald-500/20 text-[10px] text-emerald-400 flex items-center gap-1.5 shrink-0">
          <FileCheck2 className="w-3.5 h-3.5 shrink-0" />
          <span>Document indexed ({indexedPages} pages). Supports text, voice &amp; image questions.</span>
        </div>
      ) : null}

      {/* Messages Area */}
      <div className="flex-1 overflow-y-auto p-3 space-y-3">
        {initializing ? (
          <div className="h-full flex flex-col items-center justify-center text-center gap-2 p-4">
            <Loader2 className="w-6 h-6 animate-spin text-primary" />
            <p className="text-xs font-medium text-foreground">Preparing AI Reading Assistant...</p>
            {indexProgress && <p className="text-[11px] text-muted-foreground">{indexProgress}</p>}
          </div>
        ) : initError ? (
          <div className="p-3 rounded-lg bg-destructive/10 border border-destructive/30 text-xs text-destructive">
            {initError}
          </div>
        ) : messages.length === 0 ? (
          <div className="space-y-3 py-2">
            <div className="p-3 rounded-xl bg-secondary/40 border border-border/50 text-xs text-muted-foreground leading-relaxed">
              <strong className="text-foreground block mb-1">Ask anything about this document</strong>
              Type, use your microphone, upload a diagram/photo, capture the current PDF page, or highlight text and choose{" "}
              <span className="text-primary font-semibold">Ask AI About This Selection</span>.
            </div>
            {!isLargePdf && (
              <div className="grid grid-cols-1 gap-1.5">
                {[
                  `Summarize the key concepts on Page ${currentPage}`,
                  "Explain the most important points in simple terms",
                  "Create 3 quick practice questions from this material",
                ].map((suggestion) => (
                  <button
                    key={suggestion}
                    type="button"
                    onClick={() => void handleSend(suggestion)}
                    className="text-left text-[11px] px-2.5 py-2 rounded-lg bg-secondary/50 hover:bg-secondary border border-border/40 text-foreground transition-colors"
                  >
                    {suggestion}
                  </button>
                ))}
              </div>
            )}
          </div>
        ) : (
          messages.map((msg) => (
            <div
              key={msg.id}
              className={`flex items-start gap-2 ${msg.role === "user" ? "justify-end" : "justify-start"}`}
            >
              {msg.role === "assistant" && (
                <div className="w-6 h-6 rounded-full bg-primary/15 text-primary flex items-center justify-center shrink-0 mt-0.5">
                  <Bot className="w-3.5 h-3.5" />
                </div>
              )}
              <div
                className={`max-w-[85%] rounded-xl px-3 py-2 text-xs leading-relaxed space-y-1.5 ${
                  msg.role === "user"
                    ? "bg-primary text-primary-foreground"
                    : "bg-secondary/60 border border-border/50 text-foreground"
                }`}
              >
                {msg.imagePreview && (
                  <img
                    src={msg.imagePreview}
                    alt="Attached visual context"
                    className="max-h-36 rounded-lg object-contain border border-white/20"
                  />
                )}
                {msg.role === "assistant" ? (
                  <MathRenderer content={msg.content} />
                ) : (
                  <span className="whitespace-pre-wrap block">{msg.content}</span>
                )}
              </div>
              {msg.role === "user" && (
                <div className="w-6 h-6 rounded-full bg-secondary flex items-center justify-center shrink-0 mt-0.5">
                  <User className="w-3.5 h-3.5" />
                </div>
              )}
            </div>
          ))
        )}

        {streaming && streamingText && (
          <div className="flex items-start gap-2">
            <div className="w-6 h-6 rounded-full bg-primary/15 text-primary flex items-center justify-center shrink-0 mt-0.5">
              <Bot className="w-3.5 h-3.5" />
            </div>
            <div className="max-w-[85%] rounded-xl px-3 py-2 text-xs leading-relaxed bg-secondary/60 border border-border/50 text-foreground">
              <MathRenderer content={streamingText} />
            </div>
          </div>
        )}
        <div ref={scrollBottomRef} />
      </div>

      {/* Highlighted Text Context Banner */}
      {pendingSelection && (
        <div className="mx-3 mb-2 p-2.5 rounded-xl bg-primary/10 border border-primary/30 space-y-1 shrink-0">
          <div className="flex items-center justify-between gap-2">
            <Badge className="bg-primary/20 text-primary border-0 text-[10px] gap-1">
              <Quote className="w-3 h-3" />
              Selected Text • Page {pendingSelection.pageNumber}
            </Badge>
            <button
              type="button"
              onClick={onClearSelection}
              className="text-muted-foreground hover:text-foreground"
              aria-label="Clear selected text"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <p className="text-[11px] text-foreground/90 italic line-clamp-3">
            "{pendingSelection.text}"
          </p>
          <div className="flex gap-1.5 pt-1">
            <Button
              type="button"
              size="sm"
              variant="secondary"
              onClick={() => void handleSend("Explain this selection in simpler terms.")}
              className="h-6 px-2 text-[10px]"
            >
              Explain simply
            </Button>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              onClick={() => void handleSend("Summarize the key takeaway from this excerpt.")}
              className="h-6 px-2 text-[10px]"
            >
              Key takeaway
            </Button>
          </div>
        </div>
      )}

      {/* Pending Attached Images */}
      {pendingImages.length > 0 && (
        <div className="px-3 pb-2 flex items-center gap-2 overflow-x-auto shrink-0">
          {pendingImages.map((img, idx) => (
            <div key={idx} className="relative shrink-0">
              <img
                src={img.dataUrl}
                alt={img.name}
                className="w-14 h-14 object-cover rounded-lg border border-primary/40"
              />
              <button
                type="button"
                onClick={() => setPendingImages((prev) => prev.filter((_, i) => i !== idx))}
                className="absolute -top-1.5 -right-1.5 w-4 h-4 rounded-full bg-destructive text-white text-[10px] flex items-center justify-center shadow"
              >
                ×
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Input Composer with Image, Page Capture, Voice & Send */}
      <div className="p-3 border-t border-border/60 bg-background/60 space-y-2 shrink-0">
        <div className="flex items-center justify-between gap-1">
          <div className="flex items-center gap-1">
            <input
              ref={imageInputRef}
              type="file"
              accept="image/*"
              onChange={handleImageFileSelect}
              className="hidden"
            />
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => imageInputRef.current?.click()}
              className="h-7 px-2 text-[11px] gap-1"
              title="Upload image or diagram"
            >
              <ImageIcon className="w-3.5 h-3.5 text-primary" />
              <span className="hidden xs:inline">Image</span>
            </Button>

            {onCaptureCurrentPageImage && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => void handleCapturePage()}
                className="h-7 px-2 text-[11px] gap-1"
                title={`Snap Page ${currentPage} diagram for AI`}
              >
                <Camera className="w-3.5 h-3.5 text-accent" />
                <span className="hidden xs:inline">Snap p.{currentPage}</span>
              </Button>
            )}

            <Button
              type="button"
              size="sm"
              variant={isListening ? "destructive" : "outline"}
              onClick={toggleVoiceInput}
              className="h-7 px-2 text-[11px] gap-1"
              title={isListening ? "Stop voice input" : "Ask using microphone"}
            >
              {isListening ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5 text-emerald-400" />}
              <span>{isListening ? "Stop" : "Voice"}</span>
            </Button>
          </div>
          {isListening && (
            <span className="text-[10px] text-destructive font-semibold animate-pulse">
              Listening...
            </span>
          )}
        </div>

        <div className="flex gap-2 items-end">
          <Textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                void handleSend();
              }
            }}
            placeholder={
              pendingSelection
                ? "Ask a question about this highlighted excerpt..."
                : `Type, speak, or attach an image (Page ${currentPage})...`
            }
            rows={2}
            className="min-h-[46px] max-h-24 text-xs resize-none bg-secondary/40"
          />
          <Button
            type="button"
            size="icon"
            disabled={initializing || streaming || (!input.trim() && pendingImages.length === 0) || !conversationId}
            onClick={() => void handleSend()}
            className="h-10 w-10 shrink-0"
            aria-label="Send message"
          >
            {streaming ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
          </Button>
        </div>
      </div>
    </aside>
  );
}
