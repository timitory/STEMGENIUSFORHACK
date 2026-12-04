import { useState, useEffect, useCallback } from "react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Calculator, X, Delete, RotateCcw } from "lucide-react";
import { evaluateCalculatorExpression } from "@/lib/challengeArenaUtils";

interface QuizCalculatorProps {
  open: boolean;
  onClose: () => void;
}

const KEYPAD_ROWS: Array<Array<{ label: string; value: string; variant?: "op" | "action" | "equals" }>> = [
  [
    { label: "C", value: "CLEAR", variant: "action" },
    { label: "(", value: "(", variant: "op" },
    { label: ")", value: ")", variant: "op" },
    { label: "÷", value: "/", variant: "op" },
  ],
  [
    { label: "7", value: "7" },
    { label: "8", value: "8" },
    { label: "9", value: "9" },
    { label: "×", value: "*", variant: "op" },
  ],
  [
    { label: "4", value: "4" },
    { label: "5", value: "5" },
    { label: "6", value: "6" },
    { label: "−", value: "-", variant: "op" },
  ],
  [
    { label: "1", value: "1" },
    { label: "2", value: "2" },
    { label: "3", value: "3" },
    { label: "+", value: "+", variant: "op" },
  ],
  [
    { label: "0", value: "0" },
    { label: ".", value: "." },
    { label: "%", value: "%", variant: "op" },
    { label: "=", value: "EQUALS", variant: "equals" },
  ],
];

export function QuizCalculator({ open, onClose }: QuizCalculatorProps) {
  const [expression, setExpression] = useState("");
  const [displayResult, setDisplayResult] = useState<string>("0");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [justEvaluated, setJustEvaluated] = useState(false);

  const handleEvaluate = useCallback(() => {
    if (!expression.trim()) return;
    const res = evaluateCalculatorExpression(expression);
    if (res.ok && res.formatted !== undefined) {
      setDisplayResult(res.formatted);
      setExpression(res.formatted);
      setErrorMsg(null);
      setJustEvaluated(true);
    } else {
      setErrorMsg(res.error || "Invalid expression");
    }
  }, [expression]);

  const handleAppend = useCallback(
    (token: string) => {
      setErrorMsg(null);
      const isOperator = ["+", "-", "*", "/", "%"].includes(token);

      if (justEvaluated && !isOperator && token !== ")") {
        setExpression(token);
        setJustEvaluated(false);
        return;
      }

      setJustEvaluated(false);
      setExpression((prev) => prev + token);
    },
    [justEvaluated]
  );

  const handleBackspace = useCallback(() => {
    setErrorMsg(null);
    setJustEvaluated(false);
    setExpression((prev) => prev.slice(0, -1));
  }, []);

  const handleClear = useCallback(() => {
    setExpression("");
    setDisplayResult("0");
    setErrorMsg(null);
    setJustEvaluated(false);
  }, []);

  const handleKeyAction = useCallback(
    (val: string) => {
      if (val === "CLEAR") {
        handleClear();
      } else if (val === "EQUALS") {
        handleEvaluate();
      } else {
        handleAppend(val);
      }
    },
    [handleAppend, handleClear, handleEvaluate]
  );

  // Support optional keyboard entry while calculator modal/drawer is active
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName)) return;

      if ((e.key >= "0" && e.key <= "9") || ["+", "-", "*", "/", ".", "(", ")", "%"].includes(e.key)) {
        e.preventDefault();
        handleAppend(e.key);
      } else if (e.key === "Enter" || e.key === "=") {
        e.preventDefault();
        handleEvaluate();
      } else if (e.key === "Backspace") {
        e.preventDefault();
        handleBackspace();
      } else if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, handleAppend, handleBackspace, handleEvaluate, onClose]);

  if (!open) return null;

  return (
    <div className="fixed bottom-4 right-4 left-4 sm:left-auto sm:w-80 z-50">
      <Card className="glass-card border-primary/40 shadow-2xl bg-card/95 backdrop-blur-xl p-3 sm:p-4 space-y-3">
        <div className="flex items-center justify-between gap-2 border-b border-border/60 pb-2">
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 rounded-lg bg-primary/15 text-primary flex items-center justify-center">
              <Calculator className="w-4 h-4" />
            </div>
            <div>
              <p className="text-xs font-bold text-foreground leading-tight">STEM Calculator</p>
              <p className="text-[10px] text-muted-foreground leading-tight">Enabled for this assessment</p>
            </div>
          </div>
          <div className="flex items-center gap-1">
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={handleBackspace}
              title="Delete last character"
              className="h-7 w-7 text-muted-foreground hover:text-foreground"
            >
              <Delete className="w-3.5 h-3.5" />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={handleClear}
              title="Reset calculator"
              className="h-7 w-7 text-muted-foreground hover:text-foreground"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={onClose}
              title="Close calculator"
              className="h-7 w-7 text-muted-foreground hover:text-destructive"
            >
              <X className="w-4 h-4" />
            </Button>
          </div>
        </div>

        {/* Display Screen */}
        <div className="rounded-xl bg-secondary/70 border border-border/70 p-3 text-right space-y-1 min-h-[70px]">
          <div className="text-xs font-mono text-muted-foreground truncate min-h-[16px]">
            {expression ? expression.replace(/\*/g, "×").replace(/\//g, "÷") : " "}
          </div>
          <div className="text-2xl font-mono font-bold text-foreground truncate">
            {errorMsg ? <span className="text-xs font-sans text-destructive">{errorMsg}</span> : displayResult}
          </div>
        </div>

        {/* Keypad */}
        <div className="grid grid-cols-4 gap-1.5">
          {KEYPAD_ROWS.flat().map((btn) => (
            <Button
              key={btn.label}
              type="button"
              variant={
                btn.variant === "equals"
                  ? "default"
                  : btn.variant === "action"
                  ? "destructive"
                  : btn.variant === "op"
                  ? "secondary"
                  : "outline"
              }
              onClick={() => handleKeyAction(btn.value)}
              className="h-10 sm:h-11 text-sm font-semibold font-mono active:scale-95 transition-transform"
            >
              {btn.label}
            </Button>
          ))}
        </div>
      </Card>
    </div>
  );
}
