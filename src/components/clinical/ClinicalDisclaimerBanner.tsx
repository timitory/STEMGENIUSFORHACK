import { AlertTriangle, ShieldAlert } from "lucide-react";

interface ClinicalDisclaimerBannerProps {
  compact?: boolean;
  className?: string;
}

export function ClinicalDisclaimerBanner({ compact = false, className = "" }: ClinicalDisclaimerBannerProps) {
  if (compact) {
    return (
      <div className={`flex items-center gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-1.5 text-[11px] text-amber-200 ${className}`}>
        <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-400" />
        <span>
          Educational simulation only — not clinical certification. Real-world patient care requires supervised hands-on training.
        </span>
      </div>
    );
  }

  return (
    <div className={`flex items-start gap-3 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3.5 text-xs text-amber-100/90 ${className}`}>
      <ShieldAlert className="h-4 w-4 shrink-0 text-amber-400 mt-0.5" />
      <div className="space-y-0.5">
        <p className="font-semibold text-amber-300">Medical Education Simulation Notice</p>
        <p className="text-muted-foreground leading-relaxed">
          STEM Genius Clinical &amp; Practical Lab is an academic training and exam-preparation simulator. Scores and AI feedback do not constitute formal clinical certification; safe clinical practice requires supervised hands-on training and institutional assessment.
        </p>
      </div>
    </div>
  );
}
