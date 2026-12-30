import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Loader2, Mic, MicOff, Send, Volume2, VolumeX } from "lucide-react";
import { toast } from "sonner";

interface VoiceConversationBarProps {
  placeholder?: string;
  disabled?: boolean;
  isSending?: boolean;
  autoSpeakReplies?: boolean;
  onToggleAutoSpeak?: (enabled: boolean) => void;
  onSend: (text: string) => Promise<void> | void;
  quickPrompts?: string[];
}

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  isFinal?: boolean;
  length: number;
  [index: number]: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionResultEventLike {
  resultIndex?: number;
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionErrorEventLike {
  error?: string;
}

interface SpeechRecognitionInstance {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  maxAlternatives?: number;
  start: () => void;
  stop: () => void;
  abort?: () => void;
  onresult: ((event: SpeechRecognitionResultEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionInstance;

const getSpeechRecognition = (): SpeechRecognitionCtor | null => {
  if (typeof window !== "undefined") {
    const win = window as unknown as {
      SpeechRecognition?: SpeechRecognitionCtor;
      webkitSpeechRecognition?: SpeechRecognitionCtor;
    };
    return win.SpeechRecognition || win.webkitSpeechRecognition || null;
  }
  return null;
};

export function VoiceConversationBar({
  placeholder = "Type your question or use the microphone...",
  disabled = false,
  isSending = false,
  autoSpeakReplies = false,
  onToggleAutoSpeak,
  onSend,
  quickPrompts = [],
}: VoiceConversationBarProps) {
  const [input, setInput] = useState("");
  const [isListening, setIsListening] = useState(false);

  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const shouldKeepListeningRef = useRef(false);
  const committedTranscriptRef = useRef("");
  const restartTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inputRef = useRef("");
  inputRef.current = input;

  const SpeechRecognition = getSpeechRecognition();

  const stopListeningCleanly = useCallback(() => {
    shouldKeepListeningRef.current = false;
    if (restartTimerRef.current) {
      clearTimeout(restartTimerRef.current);
      restartTimerRef.current = null;
    }
    if (recognitionRef.current) {
      const rec = recognitionRef.current;
      rec.onresult = null;
      rec.onerror = null;
      rec.onend = null;
      try {
        rec.stop();
      } catch {
        // ignore already stopped
      }
      recognitionRef.current = null;
    }
    setIsListening(false);
  }, []);

  useEffect(() => {
    return () => {
      stopListeningCleanly();
    };
  }, [stopListeningCleanly]);

  const startRecognitionSession = useCallback(() => {
    if (!SpeechRecognition || !shouldKeepListeningRef.current) return;

    const recognition = new SpeechRecognition();
    recognition.lang = "en-US";
    recognition.interimResults = true;
    recognition.continuous = true;
    recognition.maxAlternatives = 1;

    // Preserve any text user had already typed or spoken in earlier segments
    const baseText = committedTranscriptRef.current.trim();
    let sessionFinals = "";

    recognition.onresult = (event) => {
      let interim = "";
      let nextFinals = "";
      for (let i = 0; i < event.results.length; i++) {
        const res = event.results[i];
        const seg = res?.[0]?.transcript || "";
        if (res?.isFinal) {
          nextFinals += `${seg} `;
        } else {
          interim += seg;
        }
      }
      sessionFinals = nextFinals.trim();
      const combined = [baseText, sessionFinals, interim.trim()].filter(Boolean).join(" ");
      setInput(combined);
    };

    recognition.onerror = (ev) => {
      const code = ev?.error || "";
      // Transient silence ('no-speech') or intentional stop ('aborted') must NEVER abruptly drop viva dictation
      if (code === "no-speech" || code === "aborted") {
        return;
      }
      if (code === "not-allowed" || code === "service-not-allowed" || code === "audio-capture") {
        stopListeningCleanly();
        toast.error("Microphone permission or device error. You can continue typing seamlessly.");
        return;
      }
      // Network/other hiccup: commit progress and let onend restart if user still wants listening
      if (sessionFinals) {
        committedTranscriptRef.current = [baseText, sessionFinals].filter(Boolean).join(" ");
      }
    };

    recognition.onend = () => {
      // Commit whatever finalized transcript arrived during this segment
      const curInput = inputRef.current.trim();
      if (sessionFinals) {
        committedTranscriptRef.current = [baseText, sessionFinals].filter(Boolean).join(" ");
      } else if (curInput) {
        committedTranscriptRef.current = curInput;
      }

      if (shouldKeepListeningRef.current) {
        // Auto-resume seamlessly after browser ~12s/pause cutoff so continuous viva answers never stop abruptly
        restartTimerRef.current = setTimeout(() => {
          if (shouldKeepListeningRef.current) {
            startRecognitionSession();
          }
        }, 120);
      } else {
        recognitionRef.current = null;
        setIsListening(false);
      }
    };

    recognitionRef.current = recognition;
    try {
      recognition.start();
    } catch {
      // Handle rare InvalidStateError if browser hadn't finished closing previous recognizer
      restartTimerRef.current = setTimeout(() => {
        if (shouldKeepListeningRef.current) {
          try {
            recognition.start();
          } catch {
            stopListeningCleanly();
          }
        }
      }, 200);
    }
  }, [SpeechRecognition, stopListeningCleanly]);

  const handleToggleMic = () => {
    if (!SpeechRecognition) {
      toast.info("Browser speech recognition is unavailable here; text input remains fully active.");
      return;
    }

    if (isListening) {
      stopListeningCleanly();
      return;
    }

    // Cancel any active TTS playback before listening so speaker output doesn't fight the mic
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore
      }
    }

    committedTranscriptRef.current = input.trim();
    shouldKeepListeningRef.current = true;
    setIsListening(true);
    startRecognitionSession();
  };

  const handleSubmit = async () => {
    const trimmed = input.trim();
    if (!trimmed || disabled || isSending) return;
    stopListeningCleanly();
    committedTranscriptRef.current = "";
    setInput("");
    await onSend(trimmed);
  };

  return (
    <div className="space-y-2.5 border-t border-border/60 pt-3">
      {quickPrompts.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {quickPrompts.map((qp) => (
            <button
              key={qp}
              type="button"
              disabled={disabled || isSending}
              onClick={() => {
                const next = input ? `${input} ${qp}` : qp;
                committedTranscriptRef.current = next;
                setInput(next);
              }}
              className="rounded-full border border-border/70 bg-secondary/60 px-2.5 py-1 text-[11px] text-muted-foreground hover:border-primary/50 hover:text-foreground transition-colors"
            >
              + {qp}
            </button>
          ))}
        </div>
      )}

      <div className="flex items-end gap-2">
        <div className="flex-1 relative">
          <Textarea
            value={input}
            onChange={(e) => {
              setInput(e.target.value);
              committedTranscriptRef.current = e.target.value;
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                void handleSubmit();
              }
            }}
            placeholder={placeholder}
            disabled={disabled || isSending}
            rows={2}
            className="min-h-[56px] resize-none pr-20 text-sm bg-background"
          />
          {isListening && (
            <Badge className="absolute right-2 top-2 bg-rose-500/20 text-rose-300 border-rose-500/40 text-[10px] animate-pulse">
              Listening...
            </Badge>
          )}
        </div>

        <div className="flex flex-col sm:flex-row gap-1.5">
          <Button
            type="button"
            variant={isListening ? "destructive" : "outline"}
            size="icon"
            onClick={handleToggleMic}
            disabled={disabled || isSending}
            title={
              isListening
                ? "Stop voice dictation"
                : SpeechRecognition
                  ? "Speak continuously using microphone"
                  : "Voice input fallback"
            }
            className="h-10 w-10 shrink-0"
          >
            {isListening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
          </Button>

          {onToggleAutoSpeak && (
            <Button
              type="button"
              variant={autoSpeakReplies ? "secondary" : "outline"}
              size="icon"
              onClick={() => onToggleAutoSpeak(!autoSpeakReplies)}
              title={autoSpeakReplies ? "Mute spoken voice replies" : "Enable spoken voice replies"}
              className="h-10 w-10 shrink-0"
            >
              {autoSpeakReplies ? <Volume2 className="h-4 w-4 text-primary" /> : <VolumeX className="h-4 w-4" />}
            </Button>
          )}

          <Button
            type="button"
            onClick={() => void handleSubmit()}
            disabled={disabled || isSending || !input.trim()}
            className="h-10 px-4 gap-1.5 shrink-0"
          >
            {isSending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
            <span className="hidden sm:inline">Send</span>
          </Button>
        </div>
      </div>
    </div>
  );
}
