import { useState } from "react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Calculator, Delete, X } from "lucide-react";
import { evaluateCalculatorExpression } from "@/lib/challengeArenaUtils";

interface ScientificCalculatorProps {
  open: boolean;
  onClose: () => void;
  title?: string;
}

/**
 * Full-featured scientific calculator overlay usable across PDF reader and quiz views.
 * Supports trigonometry (DEG/RAD), inverse trig, log/ln, powers, roots, factorials,
 * parentheses, constants (π, e), ANS recall, and mobile/desktop keyboard input.
 */
export function ScientificCalculator({
  open,
  onClose,
  title = "Scientific Calculator",
}: ScientificCalculatorProps) {
  const [expression, setExpression] = useState("");
  const [displayResult, setDisplayResult] = useState<string>("0");
  const [lastAnswer, setLastAnswer] = useState<string>("0");
  const [angleMode, setAngleMode] = useState<"deg" | "rad">("deg");
  const [inverseMode, setInverseMode] = useState(false);
  const [errorText, setErrorText] = useState<string | null>(null);
  const [history, setHistory] = useState<Array<{ expr: string; result: string }>>([]);

  if (!open) return null;

  const appendToken = (tok: string) => {
    setErrorText(null);
    setExpression((prev) => `${prev}${tok}`);
  };

  const handleClearAll = () => {
    setExpression("");
    setDisplayResult("0");
    setErrorText(null);
  };

  const handleBackspace = () => {
    setErrorText(null);
    setExpression((prev) => prev.slice(0, -1));
  };

  const handleEvaluate = () => {
    const raw = expression.trim();
    if (!raw) return;
    const res = evaluateCalculatorExpression(raw, { angleMode });
    if (res.ok && res.formatted !== undefined) {
      setDisplayResult(res.formatted);
      setLastAnswer(res.formatted);
      setErrorText(null);
      setHistory((prev) => [{ expr: raw, result: res.formatted! }, ...prev].slice(0, 6));
    } else {
      setErrorText(res.error || "Invalid expression");
    }
  };

  const sciButtons: Array<{ label: string; insert: string }> = inverseMode
    ? [
        { label: "sin⁻¹", insert: "asin(" },
        { label: "cos⁻¹", insert: "acos(" },
        { label: "tan⁻¹", insert: "atan(" },
        { label: "10ˣ", insert: "10^(" },
        { label: "eˣ", insert: "exp(" },
        { label: "x²", insert: "^2" },
        { label: "∛", insert: "cbrt(" },
        { label: "|x|", insert: "abs(" },
        { label: "n!", insert: "!" },
        { label: "ANS", insert: lastAnswer },
      ]
    : [
        { label: "sin", insert: "sin(" },
        { label: "cos", insert: "cos(" },
        { label: "tan", insert: "tan(" },
        { label: "log", insert: "log(" },
        { label: "ln", insert: "ln(" },
        { label: "xʸ", insert: "^" },
        { label: "√", insert: "sqrt(" },
        { label: "π", insert: "π" },
        { label: "e", insert: "e" },
        { label: "n!", insert: "!" },
      ];

  const mainGrid: Array<{ label: string; insert?: string; action?: () => void; style?: string }> = [
    { label: "(", insert: "(" },
    { label: ")", insert: ")" },
    { label: "%", insert: "%" },
    { label: "÷", insert: "÷", style: "text-primary font-bold" },
    { label: "7", insert: "7" },
    { label: "8", insert: "8" },
    { label: "9", insert: "9" },
    { label: "×", insert: "×", style: "text-primary font-bold" },
    { label: "4", insert: "4" },
    { label: "5", insert: "5" },
    { label: "6", insert: "6" },
    { label: "−", insert: "-", style: "text-primary font-bold" },
    { label: "1", insert: "1" },
    { label: "2", insert: "2" },
    { label: "3", insert: "3" },
    { label: "+", insert: "+", style: "text-primary font-bold" },
    { label: "0", insert: "0" },
    { label: ".", insert: "." },
    { label: "EXP", insert: "^" },
    { label: "=", action: handleEvaluate, style: "bg-primary text-primary-foreground hover:bg-primary/90 font-bold" },
  ];

  return (
    <Card className="fixed bottom-12 left-4 z-[80] w-[calc(100vw-2rem)] sm:w-[340px] max-w-[360px] shadow-2xl border border-primary/30 bg-card/98 backdrop-blur-lg p-3.5 space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs font-bold text-foreground">
          <Calculator className="w-4 h-4 text-primary" />
          <span>{title}</span>
        </div>
        <div className="flex items-center gap-1">
          <Button
            type="button"
            size="sm"
            variant={angleMode === "deg" ? "default" : "outline"}
            onClick={() => setAngleMode("deg")}
            className="h-6 px-2 text-[10px] font-bold"
          >
            DEG
          </Button>
          <Button
            type="button"
            size="sm"
            variant={angleMode === "rad" ? "default" : "outline"}
            onClick={() => setAngleMode("rad")}
            className="h-6 px-2 text-[10px] font-bold"
          >
            RAD
          </Button>
          <Button
            type="button"
            size="icon"
            variant="ghost"
            onClick={onClose}
            className="h-6 w-6 ml-1"
            aria-label="Close calculator"
          >
            <X className="w-3.5 h-3.5" />
          </Button>
        </div>
      </div>

      {/* Expression & Result Display */}
      <div className="p-2.5 rounded-xl bg-secondary/70 border border-border/60 space-y-1">
        <input
          type="text"
          value={expression}
          onChange={(e) => {
            setErrorText(null);
            setExpression(e.target.value);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              handleEvaluate();
            }
          }}
          placeholder="Type e.g. sin(30) + log(100)"
          className="w-full bg-transparent text-xs font-mono text-muted-foreground outline-none text-right"
          aria-label="Calculator expression input"
        />
        <div className="text-right font-mono font-bold text-xl text-foreground truncate">
          {errorText ? <span className="text-xs text-destructive">{errorText}</span> : displayResult}
        </div>
      </div>

      {/* Mode controls */}
      <div className="grid grid-cols-4 gap-1.5">
        <Button
          type="button"
          size="sm"
          variant={inverseMode ? "default" : "outline"}
          onClick={() => setInverseMode((v) => !v)}
          className="h-7 text-[11px] font-semibold"
        >
          INV
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => appendToken(lastAnswer)}
          className="h-7 text-[11px]"
        >
          ANS
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={handleBackspace}
          className="h-7 text-[11px]"
          title="Backspace"
        >
          <Delete className="w-3.5 h-3.5" />
        </Button>
        <Button
          type="button"
          size="sm"
          variant="destructive"
          onClick={handleClearAll}
          className="h-7 text-[11px] font-semibold"
        >
          AC
        </Button>
      </div>

      {/* Scientific Functions Row */}
      <div className="grid grid-cols-5 gap-1">
        {sciButtons.map((btn) => (
          <Button
            key={btn.label}
            type="button"
            size="sm"
            variant="secondary"
            onClick={() => appendToken(btn.insert)}
            className="h-7 px-1 text-[11px] font-mono bg-secondary/70 hover:bg-secondary"
          >
            {btn.label}
          </Button>
        ))}
      </div>

      {/* Standard Keypad */}
      <div className="grid grid-cols-4 gap-1.5">
        {mainGrid.map((btn) => (
          <Button
            key={btn.label}
            type="button"
            size="sm"
            variant={btn.action ? "default" : "outline"}
            onClick={btn.action ? btn.action : () => appendToken(btn.insert || "")}
            className={`h-9 text-sm font-mono ${btn.style || "bg-background/60 hover:bg-secondary"}`}
          >
            {btn.label}
          </Button>
        ))}
      </div>

      {/* Recent Calculations */}
      {history.length > 0 && (
        <div className="max-h-20 overflow-y-auto border-t border-border/50 pt-1.5 space-y-0.5 text-[10px] font-mono">
          {history.map((item, idx) => (
            <button
              key={idx}
              type="button"
              onClick={() => setExpression(item.expr)}
              className="w-full flex items-center justify-between text-muted-foreground hover:text-foreground px-1 rounded hover:bg-secondary/50"
            >
              <span className="truncate">{item.expr}</span>
              <span className="text-primary font-semibold ml-2 shrink-0">= {item.result}</span>
            </button>
          ))}
        </div>
      )}
    </Card>
  );
}
