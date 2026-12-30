import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { ClinicalMatchingOptions, ClinicalStation } from "@/types/clinicalLab";
import { Anatomy3DViewer } from "./Anatomy3DViewer";
import { ANATOMY_3D_MODELS } from "@/data/clinicalReferenceData";

export type StationSubResponseValue = {
  text?: string;
  selectedIndex?: number;
};

export type StationResponseValue = {
  selectedIndex?: number;
  selectedIndices?: string[];
  numericValue?: string | number;
  pairs?: Record<string, string>;
  selectedStructureId?: string;
  selectedLabel?: string;
  text?: string;
  pinId?: string;
  sub_responses?: Record<string, StationSubResponseValue>;
};

interface StationQuestionInputProps {
  station: ClinicalStation;
  value: StationResponseValue;
  onChange: (payload: StationResponseValue) => void;
  onFocusPin?: (pinId: string | null) => void;
  disabled?: boolean;
}

export function StationQuestionInput({
  station,
  value,
  onChange,
  onFocusPin,
  disabled = false,
}: StationQuestionInputProps) {
  const fmt = station.question_format;
  const subQuestions = Array.isArray(station.sub_questions) ? station.sub_questions : [];

  if (subQuestions.length > 0) {
    const subResponses = value?.sub_responses || {};
    const updateSub = (qId: string, patch: StationSubResponseValue) => {
      onChange({
        ...value,
        sub_responses: {
          ...subResponses,
          [qId]: { ...(subResponses[qId] || {}), ...patch },
        },
      });
    };

    return (
      <div className="space-y-3.5">
        {subQuestions.map((sq, idx) => {
          const cur = subResponses[sq.id] || {};
          return (
            <div
              key={sq.id}
              onFocus={() => onFocusPin?.(sq.pin_id || null)}
              className="rounded-xl border border-border/80 bg-card/70 p-3.5 space-y-2.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <Badge variant="secondary" className="text-[11px]">
                    Part {idx + 1}
                  </Badge>
                  {sq.pin_label && (
                    <Badge
                      variant="outline"
                      className="text-[11px] border-amber-500/40 text-amber-500 cursor-pointer"
                      onClick={() => onFocusPin?.(sq.pin_id || null)}
                    >
                      {sq.pin_label}
                    </Badge>
                  )}
                </div>
                <span className="text-[11px] text-muted-foreground">{sq.marks} marks</span>
              </div>
              <p className="text-sm font-medium text-foreground">{sq.prompt}</p>

              {sq.format === "mcq" && Array.isArray(sq.options) && sq.options.length > 0 ? (
                <div className="space-y-1.5">
                  {sq.options.map((opt, optIdx) => {
                    const active = cur.selectedIndex === optIdx;
                    return (
                      <button
                        key={optIdx}
                        type="button"
                        disabled={disabled}
                        onClick={() => updateSub(sq.id, { selectedIndex: optIdx, text: opt })}
                        className={`w-full text-left flex items-center gap-2.5 rounded-lg border px-3 py-2 text-xs transition ${
                          active
                            ? "border-primary bg-primary/15 font-medium"
                            : "border-border hover:border-primary/40"
                        }`}
                      >
                        <span className="font-bold">{String.fromCharCode(65 + optIdx)}.</span>
                        <span>{opt}</span>
                      </button>
                    );
                  })}
                </div>
              ) : (
                <Input
                  disabled={disabled}
                  value={cur.text ?? ""}
                  onChange={(e) => updateSub(sq.id, { text: e.target.value })}
                  placeholder={
                    sq.pin_label
                      ? `Answer for ${sq.pin_label}...`
                      : "Enter anatomical or clinical response..."
                  }
                  className="text-sm"
                />
              )}
            </div>
          );
        })}
      </div>
    );
  }

  if (fmt === "mcq" || fmt === "image_id" || fmt === "clinical_interpretation") {
    const options: string[] = Array.isArray(station.options) ? station.options : [];
    const selectedIndex = typeof value?.selectedIndex === "number" ? value.selectedIndex : null;

    return (
      <div className="space-y-2.5">
        {options.map((opt, idx) => {
          const active = selectedIndex === idx;
          return (
            <button
              key={idx}
              type="button"
              disabled={disabled}
              onClick={() => onChange({ ...value, selectedIndex: idx })}
              className={`w-full text-left flex items-start gap-3 rounded-xl border p-3.5 transition-all ${
                active
                  ? "border-primary bg-primary/15 text-foreground shadow-sm"
                  : "border-border/70 bg-card/70 text-foreground hover:border-primary/40 hover:bg-card"
              }`}
            >
              <span
                className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold ${
                  active ? "bg-primary text-primary-foreground" : "bg-secondary text-muted-foreground"
                }`}
              >
                {String.fromCharCode(65 + idx)}
              </span>
              <span className="text-sm leading-relaxed">{opt}</span>
            </button>
          );
        })}
      </div>
    );
  }

  if (fmt === "multiple_response") {
    const options: string[] = Array.isArray(station.options) ? station.options : [];
    const selectedIndices: string[] = Array.isArray(value?.selectedIndices)
      ? value.selectedIndices.map(String)
      : [];

    const toggle = (idxStr: string) => {
      const next = selectedIndices.includes(idxStr)
        ? selectedIndices.filter((x) => x !== idxStr)
        : [...selectedIndices, idxStr];
      onChange({ ...value, selectedIndices: next });
    };

    return (
      <div className="space-y-2.5">
        <p className="text-xs text-muted-foreground">Select all correct responses:</p>
        {options.map((opt, idx) => {
          const idxStr = String(idx);
          const checked = selectedIndices.includes(idxStr);
          return (
            <label
              key={idx}
              className={`flex items-start gap-3 rounded-xl border p-3.5 cursor-pointer transition-all ${
                checked ? "border-primary bg-primary/15" : "border-border/70 bg-card/70 hover:border-primary/40"
              }`}
            >
              <Checkbox
                checked={checked}
                disabled={disabled}
                onCheckedChange={() => toggle(idxStr)}
                className="mt-0.5"
              />
              <span className="text-sm leading-relaxed">{opt}</span>
            </label>
          );
        })}
      </div>
    );
  }

  if (fmt === "numerical") {
    const unit = typeof station.clinical_data?.unit === "string" ? station.clinical_data.unit : "";
    return (
      <div className="space-y-2 max-w-sm">
        <Label className="text-xs font-semibold">Numerical Answer {unit ? `(${unit})` : ""}</Label>
        <div className="flex items-center gap-2">
          <Input
            type="number"
            step="any"
            disabled={disabled}
            value={value?.numericValue ?? ""}
            onChange={(e) => onChange({ ...value, numericValue: e.target.value })}
            placeholder="Enter exact value..."
            className="text-base font-mono"
          />
          {unit && <Badge variant="outline" className="px-3 py-2">{unit}</Badge>}
        </div>
      </div>
    );
  }

  if (fmt === "matching") {
    const matchingOpts = (!Array.isArray(station.options) ? station.options : {}) as ClinicalMatchingOptions;
    const leftItems: string[] = Array.isArray(matchingOpts.left) ? matchingOpts.left : [];
    const rightItems: string[] = Array.isArray(matchingOpts.right) ? matchingOpts.right : [];
    const pairs: Record<string, string> = value?.pairs || {};

    return (
      <div className="space-y-3">
        <p className="text-xs text-muted-foreground">Match each item on the left to its corresponding option:</p>
        {leftItems.map((left) => (
          <div
            key={left}
            className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-xl border border-border/70 bg-card/70 p-3"
          >
            <span className="text-sm font-semibold text-foreground">{left}</span>
            <Select
              disabled={disabled}
              value={pairs[left] || ""}
              onValueChange={(val) =>
                onChange({ ...value, pairs: { ...pairs, [left]: val } })
              }
            >
              <SelectTrigger className="w-full sm:w-64">
                <SelectValue placeholder="Select match..." />
              </SelectTrigger>
              <SelectContent>
                {rightItems.map((r) => (
                  <SelectItem key={r} value={r}>
                    {r}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        ))}
      </div>
    );
  }

  if (fmt === "anatomy_3d_pin") {
    const modelKey = (station.anatomy_model_key || "heart") as keyof typeof ANATOMY_3D_MODELS;
    const selectedId = value?.selectedStructureId || null;

    return (
      <div className="space-y-3">
        <Anatomy3DViewer
          modelKey={modelKey}
          activeAssetKeys={station.anatomy_asset_key ? [station.anatomy_asset_key] : undefined}
          examMode
          compact
          selectedStructureId={selectedId}
          onSelectStructure={(structure) =>
            onChange({
              ...value,
              selectedStructureId: structure.id,
              text: structure.id,
              selectedLabel: structure.name,
            })
          }
        />
        <div className="rounded-lg border border-border bg-secondary/40 px-3 py-2 text-xs flex items-center justify-between">
          <span className="text-muted-foreground">Selected 3D Structure:</span>
          <Badge variant={selectedId ? "default" : "outline"}>
            {value?.selectedLabel
              ? `Pinned: ${value.selectedLabel}`
              : selectedId
                ? `Pinned (${selectedId.replace(/_/g, " ")})`
                : "Click a 3D structure above"}
          </Badge>
        </div>
      </div>
    );
  }

  if (fmt === "structured") {
    return (
      <div className="space-y-2">
        <Label className="text-xs font-semibold">Structured Written Response</Label>
        <Textarea
          rows={4}
          disabled={disabled}
          value={value?.text ?? ""}
          onChange={(e) => onChange({ ...value, text: e.target.value })}
          placeholder="Type your concise anatomical/clinical identification..."
          className="text-sm"
        />
      </div>
    );
  }

  // single_answer, short_answer, diagram_label
  return (
    <div className="space-y-2">
      <Label className="text-xs font-semibold">Your Identification / Short Answer</Label>
      <Input
        disabled={disabled}
        value={value?.text ?? ""}
        onChange={(e) => onChange({ ...value, text: e.target.value })}
        placeholder="Type precise anatomical or clinical term..."
        className="text-sm"
      />
    </div>
  );
}
