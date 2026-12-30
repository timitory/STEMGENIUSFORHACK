import { useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { ClinicalStationMedia } from "@/types/clinicalLab";
import { resolveStationMediaUrl } from "@/lib/clinicalMediaService";
import {
  Contrast,
  Maximize2,
  Minimize2,
  RotateCw,
  RotateCcw,
  ZoomIn,
  ZoomOut,
  MapPin,
  Activity,
} from "lucide-react";

interface SpecimenMediaViewerProps {
  media?: ClinicalStationMedia[];
  clinicalData?: Record<string, unknown>;
  pins?: Array<{ id: string; label: string; x: number; y: number; hint?: string }>;
  selectedPinId?: string | null;
  onSelectPin?: (pinId: string) => void;
  showLabels?: boolean;
}

interface LabPanelItem {
  test: string;
  value: string;
  ref: string;
  flag?: string;
}

interface LabPanelGroup {
  name: string;
  items?: LabPanelItem[];
}

function CalibratedECGTrace({ pattern, heartRate, rhythm }: { pattern: string; heartRate?: number; rhythm?: string }) {
  const isAFib = pattern === "atrial_fibrillation";
  const isInferior = pattern === "inferior_stemi";

  // Build crisp ECG lead path data
  const buildBeat = (xOffset: number, elevatedST: boolean, noP: boolean) => {
    const pWave = noP
      ? `L ${xOffset + 10} 60 Q ${xOffset + 15} 57 ${xOffset + 20} 60 Q ${xOffset + 25} 62 ${xOffset + 30} 60`
      : `L ${xOffset + 12} 60 Q ${xOffset + 18} 51 ${xOffset + 24} 60`;
    const qrs = `L ${xOffset + 34} 60 L ${xOffset + 37} 65 L ${xOffset + 42} 18 L ${xOffset + 47} 70 L ${xOffset + 50} ${elevatedST ? 44 : 60}`;
    const stT = elevatedST
      ? `L ${xOffset + 62} 43 Q ${xOffset + 76} 34 ${xOffset + 88} 60`
      : `L ${xOffset + 60} 60 Q ${xOffset + 72} 45 ${xOffset + 84} 60`;
    return `${pWave} ${qrs} ${stT}`;
  };

  const leadRows = isInferior
    ? [
        { lead: "Lead II", elevated: true, note: "ST Elevation (+3 mm)" },
        { lead: "Lead III", elevated: true, note: "ST Elevation (+4 mm)" },
        { lead: "Lead aVF", elevated: true, note: "ST Elevation (+3 mm)" },
        { lead: "Lead aVL", elevated: false, reciprocal: true, note: "Reciprocal ST Depression (-2 mm)" },
      ]
    : [
        { lead: "Lead II (Rhythm)", elevated: false, note: isAFib ? "Irregularly irregular R-R, absent P waves" : "Normal sinus" },
        { lead: "Lead V1", elevated: false, note: isAFib ? "Fibrillatory baseline" : "rS morphology" },
      ];

  return (
    <div className="w-full rounded-xl border border-rose-500/30 bg-[#1a0b0e] p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-2 text-rose-300 font-semibold">
          <Activity className="h-4 w-4 text-rose-400" />
          <span>Calibrated 12-Lead / Rhythm ECG Strip (25 mm/s, 10 mm/mV)</span>
        </div>
        <div className="flex items-center gap-2">
          {heartRate && <Badge variant="outline" className="border-rose-400/40 text-rose-200">{heartRate} bpm</Badge>}
          {rhythm && <Badge variant="outline" className="border-rose-400/40 text-rose-200">{rhythm}</Badge>}
        </div>
      </div>

      <div className="space-y-2.5">
        {leadRows.map((row) => {
          const offsets = isAFib ? [0, 88, 198, 280, 405] : [0, 115, 230, 345];
          const path = offsets
            .map((off, idx) => {
              if (row.reciprocal) {
                return `${idx === 0 ? "M 0 60" : ""} L ${off + 12} 60 Q ${off + 18} 52 ${off + 24} 60 L ${off + 34} 60 L ${off + 38} 24 L ${off + 44} 70 L ${off + 58} 71 Q ${off + 74} 74 ${off + 86} 60`;
              }
              return `${idx === 0 ? "M 0 60" : ""} ${buildBeat(off, row.elevated, isAFib)}`;
            })
            .join(" ");

          return (
            <div key={row.lead} className="rounded-lg border border-rose-900/60 bg-[#240d12] p-2">
              <div className="flex items-center justify-between text-[11px] mb-1">
                <span className="font-mono font-bold text-rose-200">{row.lead}</span>
                <span className="text-rose-300/80">{row.note}</span>
              </div>
              <svg viewBox="0 0 500 95" className="w-full h-20 overflow-visible">
                <defs>
                  <pattern id={`ecg-grid-${row.lead.replace(/\s+/g, "")}`} width="20" height="20" patternUnits="userSpaceOnUse">
                    <path d="M 20 0 L 0 0 0 20" fill="none" stroke="rgba(244,63,94,0.18)" strokeWidth="0.7" />
                    <path d="M 4 0 L 4 20 M 8 0 L 8 20 M 12 0 L 12 20 M 16 0 L 16 20 M 0 4 L 20 4 M 0 8 L 20 8 M 0 12 L 20 12 M 0 16 L 20 16" fill="none" stroke="rgba(244,63,94,0.08)" strokeWidth="0.4" />
                  </pattern>
                </defs>
                <rect width="500" height="95" fill={`url(#ecg-grid-${row.lead.replace(/\s+/g, "")})`} />
                <path d={`${path} L 500 60`} fill="none" stroke="#34d399" strokeWidth="2" strokeLinejoin="round" />
              </svg>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function FemoralTriangleDiagram({
  pins,
  selectedPinId,
  onSelectPin,
}: {
  pins?: Array<{ id: string; label: string; x: number; y: number; hint?: string }>;
  selectedPinId?: string | null;
  onSelectPin?: (pinId: string) => void;
}) {
  return (
    <div className="relative w-full max-w-lg mx-auto rounded-xl border border-border bg-slate-950 p-4">
      <p className="text-[11px] text-muted-foreground mb-2 text-center">
        Right Anterior Thigh Specimen Schematic — Inspect marked pin(s)
      </p>
      <div className="relative">
        <svg viewBox="0 0 400 300" className="w-full h-auto rounded-lg bg-slate-900/90">
          {/* Thigh contour */}
          <path d="M 65 25 L 335 25 L 300 285 L 115 285 Z" fill="#1e293b" stroke="#475569" strokeWidth="2" />
          {/* Inguinal ligament (superior border) */}
          <line x1="70" y1="55" x2="325" y2="85" stroke="#e2e8f0" strokeWidth="8" strokeLinecap="round" />
          <text x="175" y="47" fill="#94a3b8" fontSize="11" fontWeight="bold">Inguinal Ligament (Superior)</text>
          {/* Sartorius (lateral border) */}
          <path d="M 75 55 Q 115 160 225 275" fill="none" stroke="#f87171" strokeWidth="14" strokeLinecap="round" opacity="0.85" />
          {/* Adductor longus (medial border) */}
          <path d="M 305 85 Q 260 175 215 270" fill="none" stroke="#fb923c" strokeWidth="12" strokeLinecap="round" opacity="0.8" />
          {/* Femoral Nerve, Artery, Vein */}
          <line x1="150" y1="66" x2="178" y2="215" stroke="#facc15" strokeWidth="4" />
          <line x1="180" y1="70" x2="195" y2="220" stroke="#ef4444" strokeWidth="6" />
          <line x1="208" y1="74" x2="212" y2="220" stroke="#3b82f6" strokeWidth="7" />
          {/* Pin A */}
          <circle cx="105" cy="135" r="12" fill="#a855f7" stroke="#ffffff" strokeWidth="2" />
          <text x="105" y="139" fill="#ffffff" fontSize="11" fontWeight="bold" textAnchor="middle">A</text>
        </svg>

        {pins?.map((pin) => (
          <button
            key={pin.id}
            type="button"
            onClick={() => onSelectPin?.(pin.id)}
            style={{ left: `${pin.x}%`, top: `${pin.y}%` }}
            className={`absolute -translate-x-1/2 -translate-y-1/2 flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold shadow-lg transition-transform hover:scale-110 ${
              selectedPinId === pin.id
                ? "bg-primary text-primary-foreground ring-2 ring-white"
                : "bg-amber-500 text-slate-950"
            }`}
          >
            <MapPin className="h-3 w-3" />
            {pin.label}
          </button>
        ))}
      </div>
    </div>
  );
}

function ClinicalSVGScene({ scene }: { scene: string }) {
  if (scene === "cxr_rll_consolidation") {
    return (
      <div className="rounded-xl border border-slate-700 bg-black p-4">
        <p className="text-[11px] text-slate-400 mb-2 text-center">PA Erect Chest Radiograph (Simulated Study)</p>
        <svg viewBox="0 0 380 280" className="w-full max-w-md mx-auto h-auto">
          <rect width="380" height="280" fill="#090d16" rx="10" />
          {/* Ribcage */}
          <ellipse cx="190" cy="145" rx="135" ry="115" fill="#0f172a" stroke="#334155" strokeWidth="2" />
          {/* Left lung (right side of viewer) - clear */}
          <path d="M 205 45 Q 290 55 295 215 Q 250 225 205 205 Z" fill="#020617" stroke="#475569" strokeWidth="1.5" />
          {/* Right lung (left side of viewer) with RLL consolidation */}
          <path d="M 175 45 Q 90 55 85 215 Q 130 225 175 205 Z" fill="#020617" stroke="#475569" strokeWidth="1.5" />
          <path d="M 90 140 Q 135 130 175 150 L 175 205 Q 128 223 86 212 Z" fill="#cbd5e1" opacity="0.72" />
          {/* Air bronchograms */}
          <path d="M 155 155 L 125 182 M 142 167 L 138 195" stroke="#0f172a" strokeWidth="2.5" strokeLinecap="round" />
          {/* Trachea central */}
          <rect x="184" y="18" width="12" height="75" fill="#1e293b" stroke="#64748b" />
          {/* Cardiac silhouette */}
          <path d="M 175 110 Q 158 165 170 212 L 245 212 Q 252 165 208 115 Z" fill="#94a3b8" opacity="0.55" />
          <text x="20" y="25" fill="#94a3b8" fontSize="12" fontWeight="bold">R</text>
          <text x="350" y="25" fill="#94a3b8" fontSize="12" fontWeight="bold">L</text>
        </svg>
      </div>
    );
  }

  if (scene === "hepatic_lobule") {
    return (
      <div className="rounded-xl border border-pink-500/30 bg-[#1f1024] p-4">
        <p className="text-[11px] text-pink-200/80 mb-2 text-center">Histology Slide: Classic Hepatic Lobule (H&amp;E x200)</p>
        <svg viewBox="0 0 360 260" className="w-full max-w-md mx-auto h-auto">
          <polygon points="180,25 290,78 290,182 180,235 70,182 70,78" fill="#581c87" fillOpacity="0.35" stroke="#e879f9" strokeWidth="2" />
          {/* Central vein */}
          <circle cx="180" cy="130" r="18" fill="#fdf2f8" stroke="#db2777" strokeWidth="3" />
          {/* Radiating hepatocyte cords */}
          {[0, 30, 60, 90, 120, 150, 180, 210, 240, 270, 300, 330].map((deg) => {
            const rad = (deg * Math.PI) / 180;
            return (
              <line
                key={deg}
                x1={180 + Math.cos(rad) * 24}
                y1={130 + Math.sin(rad) * 24}
                x2={180 + Math.cos(rad) * 90}
                y2={130 + Math.sin(rad) * 90}
                stroke="#f472b6"
                strokeWidth="5"
                strokeDasharray="6 3"
              />
            );
          })}
          {/* Portal triads at vertices */}
          {[
            [180, 25], [290, 78], [290, 182], [180, 235], [70, 182], [70, 78],
          ].map(([cx, cy], idx) => (
            <g key={idx}>
              <circle cx={cx} cy={cy} r="10" fill="#fce7f3" opacity="0.85" />
              <circle cx={cx - 3} cy={cy - 2} r="2.5" fill="#dc2626" />
              <circle cx={cx + 3} cy={cy - 1} r="3.5" fill="#2563eb" />
              <circle cx={cx} cy={cy + 4} r="2.5" fill="#16a34a" />
            </g>
          ))}
        </svg>
      </div>
    );
  }

  return null;
}

export function SpecimenMediaViewer({
  media = [],
  clinicalData = {},
  pins = [],
  selectedPinId,
  onSelectPin,
  showLabels = false,
}: SpecimenMediaViewerProps) {
  const [activeAngleIdx, setActiveAngleIdx] = useState(0);
  const [zoom, setZoom] = useState(1);
  const [rotation, setRotation] = useState(0);
  const [highContrast, setHighContrast] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [resolvedUrl, setResolvedUrl] = useState<string | null>(null);
  const [panOffset, setPanOffset] = useState({ x: 0, y: 0 });
  const pinchDistRef = useRef<number | null>(null);
  const pinchStartZoomRef = useRef<number>(1);
  const touchPanStartRef = useRef<{ x: number; y: number; origX: number; origY: number } | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  const resetView = () => {
    setZoom(1);
    setRotation(typeof activeMedia?.crop_rect?.rotation === "number" ? activeMedia.crop_rect.rotation : 0);
    setPanOffset({ x: 0, y: 0 });
  };

  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length === 2) {
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      pinchDistRef.current = Math.hypot(dx, dy);
      pinchStartZoomRef.current = zoom;
      touchPanStartRef.current = null;
    } else if (e.touches.length === 1 && zoom > 1) {
      touchPanStartRef.current = {
        x: e.touches[0].clientX,
        y: e.touches[0].clientY,
        origX: panOffset.x,
        origY: panOffset.y,
      };
    }
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length === 2 && pinchDistRef.current) {
      e.preventDefault();
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      const dist = Math.hypot(dx, dy);
      const nextZoom = Math.min(3.5, Math.max(0.75, Number((pinchStartZoomRef.current * (dist / pinchDistRef.current)).toFixed(2))));
      setZoom(nextZoom);
    } else if (e.touches.length === 1 && touchPanStartRef.current && zoom > 1) {
      e.preventDefault();
      setPanOffset({
        x: touchPanStartRef.current.origX + (e.touches[0].clientX - touchPanStartRef.current.x),
        y: touchPanStartRef.current.origY + (e.touches[0].clientY - touchPanStartRef.current.y),
      });
    }
  };

  const handleTouchEnd = () => {
    pinchDistRef.current = null;
    touchPanStartRef.current = null;
  };

  const activeMedia = Array.isArray(media) ? media[activeAngleIdx] : undefined;

  useEffect(() => {
    let active = true;
    if (!activeMedia) {
      setResolvedUrl(null);
      return;
    }
    resolveStationMediaUrl(activeMedia)
      .then((u) => {
        if (active) setResolvedUrl(u);
      })
      .catch(() => {
        if (active) setResolvedUrl(activeMedia.public_url || null);
      });
    return () => {
      active = false;
    };
  }, [activeMedia]);

  // Apply stored rotation if image was rotated in ImageAnnotationEditor
  useEffect(() => {
    const rot = activeMedia?.crop_rect?.rotation;
    setRotation(typeof rot === "number" ? rot : 0);
  }, [activeMedia?.id, activeMedia?.crop_rect?.rotation]);

  const effectivePins = useMemo(() => {
    const safePins = Array.isArray(pins) ? pins : [];
    const safeMediaAnns = Array.isArray(activeMedia?.annotations) ? activeMedia.annotations : [];
    const combined = [...safePins, ...safeMediaAnns];
    const seen = new Set<string>();
    return combined.filter((p) => {
      if (!p?.id || seen.has(p.id)) return false;
      seen.add(p.id);
      return true;
    });
  }, [pins, activeMedia?.annotations]);

  const toggleFullscreen = () => {
    if (!containerRef.current) return;
    if (!document.fullscreenElement) {
      containerRef.current.requestFullscreen?.().catch(() => {});
      setIsFullscreen(true);
    } else {
      document.exitFullscreen?.().catch(() => {});
      setIsFullscreen(false);
    }
  };

  const hasInteractiveClinical =
    clinicalData?.modality === "ecg" ||
    clinicalData?.modality === "lab_panel" ||
    clinicalData?.diagramType === "femoral_triangle" ||
    Boolean(clinicalData?.svgScene);

  if (media.length === 0 && !hasInteractiveClinical) {
    return null;
  }

  return (
    <div ref={containerRef} className="rounded-xl border border-border/70 bg-card/60 p-3 sm:p-4 space-y-3">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {media.map((m, idx) => (
            <Button
              key={m.id || idx}
              type="button"
              size="sm"
              variant={idx === activeAngleIdx ? "default" : "outline"}
              onClick={() => setActiveAngleIdx(idx)}
              className="h-7 text-[11px] px-2.5"
            >
              {m.angle_label || m.title || `View ${idx + 1}`}
            </Button>
          ))}
          {clinicalData?.modality && (
            <Badge variant="outline" className="text-[11px] uppercase">
              {String(clinicalData.modality).replace("_", " ")}
            </Badge>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1 justify-end">
          <Button type="button" variant="outline" size="icon" className="h-7 w-7" onClick={() => setZoom((z) => Math.max(0.75, z - 0.25))} title="Zoom out">
            <ZoomOut className="h-3.5 w-3.5" />
          </Button>
          <span className="text-[11px] font-mono w-10 text-center">{Math.round(zoom * 100)}%</span>
          <Button type="button" variant="outline" size="icon" className="h-7 w-7" onClick={() => setZoom((z) => Math.min(3, z + 0.25))} title="Zoom in">
            <ZoomIn className="h-3.5 w-3.5" />
          </Button>
          <Button type="button" variant="outline" size="icon" className="h-7 w-7" onClick={() => setRotation((r) => (r - 90) % 360)} title="Rotate left">
            <RotateCcw className="h-3.5 w-3.5" />
          </Button>
          <Button type="button" variant="outline" size="icon" className="h-7 w-7" onClick={() => setRotation((r) => (r + 90) % 360)} title="Rotate right">
            <RotateCw className="h-3.5 w-3.5" />
          </Button>
          <Button
            type="button"
            variant={highContrast ? "default" : "outline"}
            size="icon"
            className="h-7 w-7"
            onClick={() => setHighContrast((c) => !c)}
            title="Toggle radiological contrast"
          >
            <Contrast className="h-3.5 w-3.5" />
          </Button>
          {(zoom !== 1 || panOffset.x !== 0 || panOffset.y !== 0) && (
            <Button type="button" variant="ghost" size="sm" className="h-7 px-2 text-[11px]" onClick={resetView} title="Reset zoom & pan">
              Reset
            </Button>
          )}
          <Button type="button" variant="outline" size="icon" className="h-7 w-7" onClick={toggleFullscreen} title="Toggle fullscreen">
            {isFullscreen ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
          </Button>
        </div>
      </div>

      {/* Viewport (supports touch pinch-to-zoom & drag panning) */}
      <div
        className="overflow-auto rounded-lg bg-background/60 p-1.5 sm:p-2 max-h-[380px] sm:max-h-[460px]"
        style={{ touchAction: zoom > 1 ? "none" : "pan-y" }}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
      >
        <div
          className="transition-transform duration-150 origin-center"
          style={{
            transform: `translate(${panOffset.x}px, ${panOffset.y}px) scale(${zoom}) rotate(${rotation}deg)`,
            filter: highContrast ? "contrast(1.35) brightness(1.08)" : undefined,
          }}
        >
          {resolvedUrl && (
            <div className="flex justify-center">
              <div className="relative inline-block max-w-full">
                {activeMedia?.media_type === "video" ? (
                  <video src={resolvedUrl} controls className="w-full rounded-lg max-h-96" />
                ) : (
                  <img
                    src={resolvedUrl}
                    alt={activeMedia?.title || "Clinical specimen"}
                    className="block max-h-[380px] w-auto max-w-full object-contain rounded-lg"
                    style={
                      activeMedia?.crop_rect &&
                      (activeMedia.crop_rect.width < 100 || activeMedia.crop_rect.height < 100)
                        ? {
                            clipPath: `inset(${activeMedia.crop_rect.y}% ${Math.max(
                              0,
                              100 - activeMedia.crop_rect.x - activeMedia.crop_rect.width
                            )}% ${Math.max(
                              0,
                              100 - activeMedia.crop_rect.y - activeMedia.crop_rect.height
                            )}% ${activeMedia.crop_rect.x}%)`,
                          }
                        : undefined
                    }
                  />
                )}
                {effectivePins.map((pin) => {
                  const isTargetPin =
                    selectedPinId === pin.id ||
                    (typeof clinicalData?.active_pin_id === "string" && clinicalData.active_pin_id === pin.id);
                  return (
                    <button
                      key={pin.id}
                      type="button"
                      onClick={() => onSelectPin?.(pin.id)}
                      style={{ left: `${pin.x}%`, top: `${pin.y}%` }}
                      className={`absolute -translate-x-1/2 -translate-y-1/2 flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold shadow-lg border transition ${
                        isTargetPin
                          ? "bg-primary text-white border-white ring-4 ring-amber-400/80 scale-115 z-20"
                          : "bg-amber-400 text-slate-950 border-slate-900/50 z-10 hover:scale-105"
                      }`}
                    >
                      {isTargetPin && (
                        <span className="absolute inset-0 rounded-full bg-amber-400/60 animate-ping pointer-events-none" />
                      )}
                      <MapPin className="h-3 w-3 relative z-10" />
                      <span className="relative z-10">
                        {pin.label}
                        {showLabels && pin.hint ? ` (${pin.hint})` : ""}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {clinicalData?.diagramType === "femoral_triangle" && (
            <FemoralTriangleDiagram pins={pins} selectedPinId={selectedPinId} onSelectPin={onSelectPin} />
          )}

          {clinicalData?.modality === "ecg" && (
            <CalibratedECGTrace
              pattern={String(clinicalData.pattern || "inferior_stemi")}
              heartRate={typeof clinicalData.heartRate === "number" ? clinicalData.heartRate : undefined}
              rhythm={typeof clinicalData.rhythm === "string" ? clinicalData.rhythm : undefined}
            />
          )}

          {typeof clinicalData?.svgScene === "string" && <ClinicalSVGScene scene={clinicalData.svgScene} />}

          {clinicalData?.modality === "lab_panel" && Array.isArray(clinicalData.panels) && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 p-1">
              {(clinicalData.panels as LabPanelGroup[]).map((panel) => (
                <div key={panel.name} className="rounded-lg border border-border bg-card p-3 space-y-2">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-primary">{panel.name}</h4>
                  <div className="divide-y divide-border/50 text-xs">
                    {panel.items?.map((item) => (
                      <div key={item.test} className="py-1.5 flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
                        <span className="font-medium text-foreground">{item.test}</span>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-mono font-bold text-foreground">{item.value}</span>
                          <span className="text-[10px] text-muted-foreground">({item.ref})</span>
                          {item.flag && item.flag !== "NORMAL" && (
                            <Badge
                              variant={item.flag === "CRIT" ? "destructive" : "outline"}
                              className="text-[9px] px-1.5 py-0"
                            >
                              {item.flag}
                            </Badge>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {activeMedia?.caption && (
        <p className="text-xs text-muted-foreground italic">{activeMedia.caption}</p>
      )}
    </div>
  );
}
