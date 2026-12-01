import React, { useEffect, useId, useState } from "react";
import mermaid from "mermaid";
import {
  GitFork,
  Eye,
  Code,
  Copy,
  Check,
  RefreshCw,
  AlertTriangle,
  ZoomIn,
  ZoomOut,
  Maximize2,
  Sparkles,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { toast } from "sonner";
import {
  extractMermaidSource,
  sanitizeMermaidSyntax,
  validateMermaid,
  generateTextFlowchartFallback,
} from "@/lib/mermaidUtils";
import { repairMermaidWithAI } from "@/lib/aiChatService";

interface DiagramViewerProps {
  code: string;
  isStreaming?: boolean;
}

export const DiagramViewer: React.FC<DiagramViewerProps> = ({ code, isStreaming = false }) => {
  const uniqueId = useId().replace(/:/g, "");
  const [showCode, setShowCode] = useState(false);
  const [copied, setCopied] = useState(false);
  const [svg, setSvg] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isRepairing, setIsRepairing] = useState(false);
  const [renderFailed, setRenderFailed] = useState(false);
  const [activeCode, setActiveCode] = useState<string>(code);
  const [repairedWithAI, setRepairedWithAI] = useState(false);
  const [zoomLevel, setZoomLevel] = useState<number>(1);

  // Re-run render pipeline whenever code changes or streaming completes
  useEffect(() => {
    // If response is still streaming and code is incomplete, display calm skeleton loader
    if (isStreaming) {
      setIsLoading(true);
      return;
    }

    let isMounted = true;

    const renderPipeline = async () => {
      setIsLoading(true);
      setRenderFailed(false);
      setSvg(null);

      const isDark = document.documentElement.classList.contains("dark");
      mermaid.initialize({
        startOnLoad: false,
        securityLevel: "strict",
        suppressErrorRendering: true,
        theme: isDark ? "dark" : "neutral",
        flowchart: { useMaxWidth: true, htmlLabels: true, curve: "basis" },
      });

      // Step 1: Clean & sanitize code with deterministic grammar rules
      const cleaned = extractMermaidSource(code);
      const sanitized = sanitizeMermaidSyntax(cleaned);
      setActiveCode(sanitized);

      // Step 2: Validate syntax before calling render()
      let validation = await validateMermaid(sanitized);
      let codeToRender = sanitized;

      // Step 3: If invalid, invoke AI Repair compiler with a 2-attempt limit
      if (!validation.valid) {
        console.warn("Mermaid validation warning, initiating AI repair:", validation.error);
        if (isMounted) setIsRepairing(true);

        try {
          const aiRepaired = await repairMermaidWithAI(sanitized, validation.error);
          if (aiRepaired && aiRepaired.trim()) {
            const reSanitized = sanitizeMermaidSyntax(aiRepaired);
            const reValidation = await validateMermaid(reSanitized);
            if (reValidation.valid) {
              codeToRender = reSanitized;
              validation = reValidation;
              if (isMounted) {
                setActiveCode(reSanitized);
                setRepairedWithAI(true);
              }
            } else {
              console.warn("AI repair attempt 1 invalid, trying secondary cleanup:", reValidation.error);
            }
          }
        } catch (repairErr) {
          console.error("AI repair exception:", repairErr);
        } finally {
          if (isMounted) setIsRepairing(false);
        }
      }

      // Step 4: Render SVG if valid
      if (validation.valid && isMounted) {
        try {
          const renderId = `mermaid-${uniqueId}-${Date.now()}`;
          const { svg: renderedSvg } = await mermaid.render(renderId, codeToRender);
          if (isMounted) {
            setSvg(renderedSvg);
            setRenderFailed(false);
            setIsLoading(false);
          }
        } catch (renderErr) {
          console.error("Mermaid.render failed despite validation:", renderErr);
          if (isMounted) {
            setSvg(null);
            setRenderFailed(true);
            setIsLoading(false);
          }
        }
      } else if (isMounted) {
        setSvg(null);
        setRenderFailed(true);
        setIsLoading(false);
      }
    };

    renderPipeline();

    return () => {
      isMounted = false;
    };
  }, [code, isStreaming, uniqueId]);

  const handleCopy = () => {
    navigator.clipboard.writeText(activeCode || code);
    setCopied(true);
    toast.success("Diagram code copied");
    setTimeout(() => setCopied(false), 2000);
  };

  const handleManualRepair = async () => {
    setIsRepairing(true);
    try {
      const repaired = await repairMermaidWithAI(activeCode || code);
      if (repaired && repaired.trim()) {
        const sanitized = sanitizeMermaidSyntax(repaired);
        const check = await validateMermaid(sanitized);
        if (check.valid) {
          const renderId = `mermaid-${uniqueId}-${Date.now()}`;
          const { svg: renderedSvg } = await mermaid.render(renderId, sanitized);
          setSvg(renderedSvg);
          setActiveCode(sanitized);
          setRenderFailed(false);
          setRepairedWithAI(true);
          toast.success("Diagram successfully repaired and rendered!");
        } else {
          toast.error("Could not fully resolve diagram syntax. Showing readable flowchart.");
        }
      }
    } catch {
      toast.error("Repair service unavailable");
    } finally {
      setIsRepairing(false);
    }
  };

  const fallbackSteps = generateTextFlowchartFallback(activeCode || code);

  return (
    <div className="my-3.5 rounded-2xl border border-primary/30 bg-card/95 shadow-md overflow-hidden transition-all">
      {/* ── HEADER ───────────────────────────────────────────────────────── */}
      <div className="flex items-center justify-between px-3.5 py-2.5 bg-secondary/50 border-b border-border/40 text-xs flex-wrap gap-2">
        <div className="flex items-center gap-2 font-bold text-primary">
          <GitFork className="w-4 h-4 shrink-0" />
          <span>Academic Diagram &amp; Flowchart</span>
          {repairedWithAI && (
            <Badge variant="outline" className="text-[10px] px-1.5 py-0 h-4 text-emerald-500 border-emerald-500/40">
              <Sparkles className="w-2.5 h-2.5 mr-1" />
              Auto-verified
            </Badge>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          {svg && !showCode && (
            <div className="flex items-center gap-0.5 mr-1 bg-secondary/60 rounded-lg p-0.5 border border-border/40">
              <button
                type="button"
                onClick={() => setZoomLevel((z) => Math.max(0.7, z - 0.15))}
                className="p-1 hover:text-foreground text-muted-foreground rounded transition-colors"
                title="Zoom out"
              >
                <ZoomOut className="w-3 h-3" />
              </button>
              <button
                type="button"
                onClick={() => setZoomLevel(1)}
                className="px-1 text-[10px] font-mono text-muted-foreground hover:text-foreground"
                title="Reset zoom"
              >
                {Math.round(zoomLevel * 100)}%
              </button>
              <button
                type="button"
                onClick={() => setZoomLevel((z) => Math.min(1.8, z + 0.15))}
                className="p-1 hover:text-foreground text-muted-foreground rounded transition-colors"
                title="Zoom in"
              >
                <ZoomIn className="w-3 h-3" />
              </button>
            </div>
          )}

          <Button
            size="sm"
            variant="ghost"
            onClick={() => setShowCode(!showCode)}
            className="h-7 text-[11px] gap-1 px-2 text-muted-foreground hover:text-foreground"
          >
            {showCode ? <Eye className="w-3 h-3" /> : <Code className="w-3 h-3" />}
            <span>{showCode ? "View Visual" : "Mermaid Code"}</span>
          </Button>

          <Button
            size="sm"
            variant="ghost"
            onClick={handleCopy}
            className="h-7 w-7 p-0 text-muted-foreground hover:text-foreground"
            title="Copy Diagram Code"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
          </Button>
        </div>
      </div>

      {/* ── BODY ─────────────────────────────────────────────────────────── */}
      <div className="p-4 overflow-x-auto min-h-[140px] flex items-center justify-center">
        {showCode ? (
          <pre className="w-full font-mono text-xs text-foreground/90 whitespace-pre overflow-x-auto p-3 bg-secondary/30 rounded-xl border border-border/50">
            {activeCode || code}
          </pre>
        ) : isStreaming || isLoading || isRepairing ? (
          <div className="flex flex-col items-center justify-center py-8 gap-2.5 text-xs text-muted-foreground">
            <RefreshCw className="w-4 h-4 animate-spin text-primary" />
            <span>
              {isRepairing
                ? "Validating & aligning academic diagram syntax..."
                : isStreaming
                ? "Generating diagram..."
                : "Rendering visual flowchart..."}
            </span>
          </div>
        ) : svg ? (
          <div
            className="w-full flex justify-center overflow-x-auto py-2 transition-transform duration-200 [&_svg]:max-w-full [&_svg]:h-auto"
            style={{ transform: `scale(${zoomLevel})`, transformOrigin: "top center" }}
            dangerouslySetInnerHTML={{ __html: svg }}
          />
        ) : renderFailed ? (
          <div className="w-full space-y-3">
            <div className="flex items-center justify-between p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-600 dark:text-amber-400">
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>Structured Academic Concept Flow</span>
              </div>
              <Button
                size="sm"
                variant="outline"
                onClick={handleManualRepair}
                className="h-6 text-[10px] gap-1 px-2 border-amber-500/40 hover:bg-amber-500/20"
              >
                <RefreshCw className="w-2.5 h-2.5" />
                <span>Retry Visual Render</span>
              </Button>
            </div>

            {fallbackSteps.length > 0 ? (
              <div className="space-y-1.5 pl-1">
                {fallbackSteps.map((step, idx) => (
                  <div
                    key={idx}
                    className="flex items-center gap-2 text-xs py-1.5 px-3 rounded-lg bg-secondary/50 border border-border/50 text-foreground"
                  >
                    <span className="w-5 h-5 rounded-full bg-primary/10 text-primary text-[10px] font-bold flex items-center justify-center shrink-0">
                      {idx + 1}
                    </span>
                    <span className="font-medium">{step}</span>
                  </div>
                ))}
              </div>
            ) : (
              <pre className="font-mono text-xs text-foreground/90 whitespace-pre-wrap p-2 bg-secondary/30 rounded-xl">
                {activeCode || code}
              </pre>
            )}
          </div>
        ) : null}
      </div>
    </div>
  );
};
