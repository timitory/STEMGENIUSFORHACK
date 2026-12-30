import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { Header } from "@/components/dashboard/Header";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { toast } from "sonner";
import { AnatomyStructureSpec } from "@/data/clinicalReferenceData";
import { Anatomy3DViewer, type AnatomicalOrientation } from "@/components/clinical/Anatomy3DViewer";
import {
  fetchPublishedTemplates,
  getClinicalErrorMessage,
  recoverClinicalAttempt,
  saveClinicalStationResponse,
  startClinicalExamAttempt,
  submitClinicalExamAttempt,
} from "@/lib/clinicalLabService";
import { computeRemainingSecondsFromDeadline } from "@/lib/challengeArenaUtils";
import { syncServerTimeOffset } from "@/lib/classroomTiming";
import {
  ANATOMICAL_ATLAS_PRESETS,
  FALLBACK_ANATOMY_ASSETS,
  fetchAnatomyAssetCatalog,
  resolveAnatomyPreset,
  type ZAnatomyMeshNode,
} from "@/lib/zAnatomyAssetManager";
import {
  createPersonalImageSteeplechase,
  fetchAccessibleImageAssets,
} from "@/lib/clinicalMediaService";
import { ImageUploadWizard } from "@/components/clinical/ImageUploadWizard";
import { ImageAnnotationEditor, type AnnotatedStationBundle } from "@/components/clinical/ImageAnnotationEditor";
import type {
  ClinicalAnatomyAsset,
  ClinicalAttemptBundle,
  ClinicalImageAsset,
  ClinicalTemplate,
  UserProfileHeader,
} from "@/types/clinicalLab";
import { ClinicalTimerHeader } from "@/components/clinical/ClinicalTimerHeader";
import { StationQuestionInput, StationResponseValue } from "@/components/clinical/StationQuestionInput";
import { ClinicalAttemptResultsView } from "@/components/clinical/ClinicalAttemptResultsView";
import { ClinicalDisclaimerBanner } from "@/components/clinical/ClinicalDisclaimerBanner";
import {
  ArrowLeft,
  Bone,
  Camera,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Compass,
  Eye,
  EyeOff,
  Focus,
  ImagePlus,
  Layers,
  Loader2,
  Microscope,
  Play,
  RotateCcw,
  Scan,
  Search,
  Sparkles,
  Target,
  XCircle,
} from "lucide-react";

export default function Anatomy3DLab() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const attemptIdParam = searchParams.get("attemptId");

  const [profile, setProfile] = useState<UserProfileHeader | null>(null);
  const [loading, setLoading] = useState(true);
  const [templates, setTemplates] = useState<ClinicalTemplate[]>([]);
  const [anatomyAssets, setAnatomyAssets] = useState<ClinicalAnatomyAsset[]>(FALLBACK_ANATOMY_ASSETS);
  const [selectedPresetKey, setSelectedPresetKey] = useState<string>("heart");

  // Controlled Z-Anatomy Viewer state
  const [activeAssetKeys, setActiveAssetKeys] = useState<string[]>(
    ANATOMICAL_ATLAS_PRESETS.heart.defaultActiveLayers
  );
  const [loadedNodes, setLoadedNodes] = useState<ZAnatomyMeshNode[]>([]);
  const [loadedAssetMeta, setLoadedAssetMeta] = useState<ClinicalAnatomyAsset[]>([]);
  const [selectedStructure, setSelectedStructure] = useState<AnatomyStructureSpec | null>(null);
  const [hiddenUids, setHiddenUids] = useState<Set<string>>(new Set());
  const [isolatedUid, setIsolatedUid] = useState<string | null>(null);
  const [xrayMode, setXrayMode] = useState(false);
  const [dissectionDepth, setDissectionDepth] = useState(1);
  const [orientation, setOrientation] = useState<AnatomicalOrientation>("anterior");
  const [orientationTrigger, setOrientationTrigger] = useState(0);
  const [structureSearch, setStructureSearch] = useState("");
  const [mobileLayersOpen, setMobileLayersOpen] = useState(false);

  // Part 2 Real Photographs / Histology / Radiology state
  const [imageAssets, setImageAssets] = useState<ClinicalImageAsset[]>([]);
  const [mediaModeTab, setMediaModeTab] = useState<"all" | "specimen" | "histology" | "radiology">("all");
  const [selectedPhotoAsset, setSelectedPhotoAsset] = useState<ClinicalImageAsset | null>(null);
  const [showPhotoPins, setShowPhotoPins] = useState(false);

  // Upload & Annotation Studio dialog inside Anatomy Lab
  const [uploadDialogOpen, setUploadDialogOpen] = useState(false);
  const [annotateTargetAsset, setAnnotateTargetAsset] = useState<ClinicalImageAsset | null>(null);

  // Quick Z-Anatomy Interactive Spotter Quiz (right inside Explorer / Exam tab)
  const [quickSpotterNode, setQuickSpotterNode] = useState<ZAnatomyMeshNode | null>(null);
  const [quickSpotterAnswer, setQuickSpotterAnswer] = useState("");
  const [quickSpotterResult, setQuickSpotterResult] = useState<"idle" | "correct" | "incorrect">("idle");

  // Published Practical Exam Mode
  const [starting, setStarting] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [bundle, setBundle] = useState<ClinicalAttemptBundle | null>(null);
  const [currentIdx, setCurrentIdx] = useState(0);
  const [draftResponses, setDraftResponses] = useState<Record<string, StationResponseValue>>({});
  const [serverOffsetMs, setServerOffsetMs] = useState(0);
  const [remainingSeconds, setRemainingSeconds] = useState(180);

  const loadImageLibrary = useCallback(async () => {
    try {
      const assets = await fetchAccessibleImageAssets();
      setImageAssets(assets);
    } catch {
      // silent fallback
    }
  }, []);

  useEffect(() => {
    supabase.auth.getSession().then(async ({ data: { session } }) => {
      if (!session?.user) {
        navigate("/auth");
        return;
      }
      try {
        const [offset, profRes, tplData, catalog] = await Promise.all([
          syncServerTimeOffset().catch(() => 0),
          supabase.from("profiles").select("*").eq("id", session.user.id).maybeSingle(),
          fetchPublishedTemplates("anatomy_3d"),
          fetchAnatomyAssetCatalog(),
        ]);
        setServerOffsetMs(offset);
        setProfile(profRes.data);
        setTemplates(tplData);
        setAnatomyAssets(catalog);
        await loadImageLibrary();

        if (attemptIdParam) {
          const recovered = await recoverClinicalAttempt(attemptIdParam);
          setBundle(recovered);
          setCurrentIdx(recovered.attempt.current_station_index || 0);
          setRemainingSeconds(computeRemainingSecondsFromDeadline(recovered.attempt.expires_at, offset));
        }
      } finally {
        setLoading(false);
      }
    });
  }, [attemptIdParam, navigate, loadImageLibrary]);

  useEffect(() => {
    if (!bundle || bundle.attempt.status !== "in_progress") return;
    const t = setInterval(() => {
      setRemainingSeconds(computeRemainingSecondsFromDeadline(bundle.attempt.expires_at, serverOffsetMs));
    }, 1000);
    return () => clearInterval(t);
  }, [bundle, serverOffsetMs]);

  const handlePresetChange = (key: string) => {
    const preset = resolveAnatomyPreset(key);
    setSelectedPresetKey(key);
    setActiveAssetKeys(preset.defaultActiveLayers);
    setOrientation(preset.defaultOrientation);
    setOrientationTrigger((t) => t + 1);
    setHiddenUids(new Set());
    setIsolatedUid(null);
    setSelectedStructure(null);
    setDissectionDepth(1);
    setQuickSpotterNode(null);
  };

  const toggleLayerKey = (assetKey: string) => {
    setActiveAssetKeys((prev) =>
      prev.includes(assetKey) ? prev.filter((k) => k !== assetKey) : [...prev, assetKey]
    );
  };

  const handleCatalogReady = useCallback(
    (nodes: ZAnatomyMeshNode[], loadedAssets: ClinicalAnatomyAsset[]) => {
      setLoadedNodes(nodes);
      setLoadedAssetMeta(loadedAssets);
    },
    []
  );

  const currentPreset = resolveAnatomyPreset(selectedPresetKey);

  // Filter searchable Z-Anatomy hierarchy (prioritize preset focus keywords when no search query)
  const filteredStructures = useMemo(() => {
    const q = structureSearch.trim().toLowerCase();
    if (q) {
      return loadedNodes
        .filter(
          (n) =>
            n.displayName.toLowerCase().includes(q) ||
            n.rawName.toLowerCase().includes(q) ||
            n.regionTag.toLowerCase().includes(q) ||
            n.system.toLowerCase().includes(q)
        )
        .slice(0, 120);
    }
    const keywords = currentPreset.focusKeywords;
    if (keywords.length > 0) {
      const focused = loadedNodes.filter((n) =>
        keywords.some((kw) => n.rawName.toLowerCase().includes(kw))
      );
      if (focused.length > 0) return focused.slice(0, 100);
    }
    return loadedNodes.slice(0, 100);
  }, [loadedNodes, structureSearch, currentPreset.focusKeywords]);

  // Topic-linked real photos (strictly excluding 3D fallbacks)
  const filteredPhotos = useMemo(() => {
    const byTab = imageAssets.filter((img) => {
      if (mediaModeTab === "histology") return img.modality === "histology" || img.modality === "pathology";
      if (mediaModeTab === "radiology") {
        return img.modality.startsWith("radiology_") || img.modality === "ecg";
      }
      if (mediaModeTab === "specimen") {
        return ["cadaveric_dissection", "specimen_photo", "gross_anatomy", "clinical_photo", "diagram"].includes(img.modality);
      }
      return true;
    });

    // Prioritize items linked to the currently active 3D preset
    return [...byTab].sort((a, b) => {
      const aMatch = a.linked_model_key === selectedPresetKey ? 1 : 0;
      const bMatch = b.linked_model_key === selectedPresetKey ? 1 : 0;
      return bMatch - aMatch;
    });
  }, [imageAssets, mediaModeTab, selectedPresetKey]);

  const startRandomZAnatomySpotter = () => {
    if (loadedNodes.length === 0) {
      toast.error("Load at least one Z-Anatomy 3D layer first.");
      return;
    }
    const pool =
      currentPreset.focusKeywords.length > 0
        ? loadedNodes.filter((n) =>
            currentPreset.focusKeywords.some((kw) => n.rawName.toLowerCase().includes(kw))
          )
        : loadedNodes;
    const finalPool = pool.length > 0 ? pool : loadedNodes;
    const pick = finalPool[Math.floor(Math.random() * finalPool.length)];
    setQuickSpotterNode(pick);
    setQuickSpotterAnswer("");
    setQuickSpotterResult("idle");
    setOrientationTrigger((t) => t + 1);
  };

  const checkQuickSpotterAnswer = () => {
    if (!quickSpotterNode) return;
    const norm = (s: string) =>
      s
        .toLowerCase()
        .replace(/\(left\)|\(right\)|\(attachment\)/g, "")
        .replace(/[^a-z0-9\s]/g, " ")
        .replace(/\s+/g, " ")
        .trim();
    const user = norm(quickSpotterAnswer);
    const targetDisplay = norm(quickSpotterNode.displayName);
    const targetRaw = norm(quickSpotterNode.rawName);
    const ok =
      user.length >= 3 &&
      (targetDisplay === user ||
        targetRaw === user ||
        (user.length >= 6 && targetDisplay.includes(user)));
    setQuickSpotterResult(ok ? "correct" : "incorrect");
  };

  const handleStart3DExam = async (tpl?: ClinicalTemplate) => {
    try {
      setStarting(true);
      const b = await startClinicalExamAttempt({
        templateId: tpl?.id || null,
        examType: "anatomy_3d",
        mode: "mock_exam",
        stationCount: 3,
        stationSeconds: 60,
        allowRevisit: true,
      });
      setSearchParams({ attemptId: b.attempt.id });
      setBundle(b);
      setCurrentIdx(0);
      setDraftResponses({});
      setRemainingSeconds(computeRemainingSecondsFromDeadline(b.attempt.expires_at, serverOffsetMs));
    } catch (err: unknown) {
      toast.error(getClinicalErrorMessage(err, "Could not start 3D practical exam"));
    } finally {
      setStarting(false);
    }
  };

  const handleLaunchAnnotatedPractice = async (annotated: AnnotatedStationBundle) => {
    try {
      const b = await createPersonalImageSteeplechase({
        imageAssetId: annotated.asset.id,
        title: `Image Practice: ${annotated.asset.title}`,
        subject: "Anatomy",
        topic: annotated.asset.anatomical_topic || annotated.asset.anatomical_region || "Practical Spotter",
        pins: annotated.pins,
        subQuestions: annotated.subQuestions,
        subAnswers: annotated.subAnswers,
        cropRect: annotated.cropRect,
        durationSeconds: Math.max(45, annotated.subQuestions.length * 35),
      });
      setAnnotateTargetAsset(null);
      navigate(`/clinical-lab/steeplechase?attemptId=${b.attempt.id}`);
    } catch (err) {
      toast.error(getClinicalErrorMessage(err, "Could not launch personal image steeplechase"));
    }
  };

  const handleNextOrSubmit = async (targetIdx: number | null) => {
    if (!bundle) return;
    const st = bundle.stations[currentIdx];
    if (st) {
      await saveClinicalStationResponse({
        attemptId: bundle.attempt.id,
        stationId: st.id,
        stationIndex: currentIdx,
        responsePayload: draftResponses[st.id] || {},
        nextStationIndex: targetIdx,
      }).catch(() => {});
    }
    if (targetIdx !== null) {
      setCurrentIdx(targetIdx);
    } else {
      try {
        setSubmitting(true);
        const completed = await submitClinicalExamAttempt(bundle.attempt.id);
        setBundle(completed);
        toast.success("3D Anatomy practical exam graded!");
      } finally {
        setSubmitting(false);
      }
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    );
  }

  if (bundle && bundle.attempt.status !== "in_progress") {
    return (
      <div className="min-h-screen bg-background">
        <Header profile={profile} />
        <ClinicalAttemptResultsView
          bundle={bundle}
          onRetry={() => {
            setBundle(null);
            setSearchParams({});
          }}
          onBackToLab={() => navigate("/clinical-lab")}
        />
      </div>
    );
  }

  if (bundle && bundle.stations[currentIdx]) {
    const station = bundle.stations[currentIdx];
    const isLast = currentIdx >= bundle.stations.length - 1;

    return (
      <div className="min-h-screen bg-background flex flex-col">
        <ClinicalTimerHeader
          title={bundle.attempt.title}
          mode="3D Spotter Exam"
          currentIndex={currentIdx}
          totalStations={bundle.stations.length}
          stationRemainingSeconds={remainingSeconds}
          examRemainingSeconds={remainingSeconds}
          allowRevisit
          isSubmitting={submitting}
          onExit={() => navigate("/clinical-lab")}
          onFinishExam={() => void handleNextOrSubmit(null)}
        />

        <main className="flex-1 max-w-5xl w-full mx-auto px-4 sm:px-6 py-6 space-y-5">
          <Card className="p-5 space-y-4">
            <div className="flex items-center justify-between">
              <Badge variant="outline">{station.subject}</Badge>
              <Badge variant="destructive" className="text-[10px]">Labels Hidden</Badge>
            </div>
            <h2 className="text-lg font-bold text-foreground">{station.title}</h2>
            <p className="text-sm font-semibold text-primary">{station.question_prompt}</p>

            <StationQuestionInput
              station={station}
              value={draftResponses[station.id] || {}}
              onChange={(payload) =>
                setDraftResponses((prev) => ({ ...prev, [station.id]: payload }))
              }
            />

            <div className="flex justify-between pt-3 border-t border-border/60">
              <Button
                variant="outline"
                disabled={currentIdx === 0}
                onClick={() => void handleNextOrSubmit(currentIdx - 1)}
              >
                Previous Pin
              </Button>
              {!isLast ? (
                <Button onClick={() => void handleNextOrSubmit(currentIdx + 1)}>
                  Save &amp; Next 3D Model
                </Button>
              ) : (
                <Button
                  onClick={() => void handleNextOrSubmit(null)}
                  disabled={submitting}
                  className="bg-emerald-600 hover:bg-emerald-500 text-white"
                >
                  Submit 3D Spotter Exam
                </Button>
              )}
            </div>
          </Card>
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background flex flex-col overflow-x-hidden">
      <Header profile={profile} />
      <main className="flex-1 max-w-[1440px] w-full mx-auto px-3 sm:px-6 py-4 sm:py-6 space-y-4 sm:space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1 min-w-0">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => navigate("/clinical-lab")}
              className="h-7 px-2 text-xs text-muted-foreground"
            >
              <ArrowLeft className="h-3.5 w-3.5 mr-1" /> Back to Clinical Lab
            </Button>
            <h1 className="text-xl sm:text-3xl font-extrabold text-foreground flex items-center gap-2">
              <Bone className="h-6 w-6 sm:h-7 sm:w-7 text-rose-400 shrink-0" />
              <span className="leading-tight">Z-Anatomy 3D Dissection &amp; Real Specimen Lab</span>
            </h1>
            <p className="text-xs sm:text-sm text-muted-foreground">
              Explore real Z-Anatomy GLB human anatomical layers alongside linked cadaveric/gross photos, histology micrographs, and radiology scans.
            </p>
          </div>
          <Button onClick={() => setUploadDialogOpen(true)} size="sm" className="gap-1.5 w-full sm:w-auto">
            <ImagePlus className="h-4 w-4" />
            Upload &amp; Annotate Study Image
          </Button>
        </div>

        <ClinicalDisclaimerBanner compact />

        {/* Regional & Systemic Atlas Selector (dropdown on mobile, quick pills on sm+) */}
        <div className="sm:hidden">
          <select
            aria-label="Select anatomical region or system"
            value={selectedPresetKey}
            onChange={(e) => handlePresetChange(e.target.value)}
            className="w-full h-9 rounded-md border border-input bg-background px-3 text-xs font-medium text-foreground"
          >
            {Object.values(ANATOMICAL_ATLAS_PRESETS).map((p) => (
              <option key={p.key} value={p.key}>
                {p.label}
              </option>
            ))}
          </select>
        </div>
        <div className="hidden sm:flex flex-wrap gap-1.5">
          {Object.values(ANATOMICAL_ATLAS_PRESETS).map((p) => (
            <Button
              key={p.key}
              size="sm"
              variant={selectedPresetKey === p.key ? "default" : "outline"}
              className="text-xs h-8"
              onClick={() => handlePresetChange(p.key)}
            >
              {p.label}
            </Button>
          ))}
        </div>

        <Tabs defaultValue="explore" className="space-y-4">
          <TabsList className="flex flex-wrap h-auto gap-1">
            <TabsTrigger value="explore" className="gap-1.5 text-xs">
              <Compass className="h-3.5 w-3.5" /> 3D Dissection Explorer
            </TabsTrigger>
            <TabsTrigger value="real-media" className="gap-1.5 text-xs">
              <Camera className="h-3.5 w-3.5" /> Real Photos, Histology &amp; Radiology ({imageAssets.length})
            </TabsTrigger>
            <TabsTrigger value="exam" className="gap-1.5 text-xs">
              <Target className="h-3.5 w-3.5" /> 3D Practical Spotter Exam
            </TabsTrigger>
          </TabsList>

          {/* TAB 1: Z-ANATOMY 3D EXPLORER + STRUCTURE HIERARCHY + INFO PANEL */}
          <TabsContent value="explore" className="space-y-4">
            {/* Mobile Collapsible Layers & Structure Controls Toggle */}
            <div className="flex flex-col sm:flex-row gap-2 lg:hidden">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setMobileLayersOpen((v) => !v)}
                className="justify-between text-xs h-9"
              >
                <span className="flex items-center gap-1.5">
                  <Layers className="w-3.5 h-3.5 text-emerald-500" />
                  Layers, Dissection &amp; Structure Hierarchy ({filteredStructures.length})
                </span>
                {mobileLayersOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
              </Button>
              {loadedNodes.length > 0 && (
                <select
                  aria-label="Jump to anatomical structure"
                  value={selectedStructure?.id || ""}
                  onChange={(e) => {
                    const node = loadedNodes.find((n) => n.uid === e.target.value);
                    if (!node) return;
                    setSelectedStructure({
                      id: node.uid,
                      name: node.displayName,
                      layer: "organs",
                      position: node.center,
                      scale: [1, 1, 1],
                      shape: "sphere",
                      color: "#10b981",
                      description: `${node.displayName} (${node.regionTag})`,
                      bloodSupply: "Select Cardiovascular layer for vascular relations.",
                      innervation: "Select Nervous layer for nerve trunks.",
                      attachmentsOrFunction: node.layerName,
                      clinicalCorrelation: `Inspect spatial relationship in ${node.regionTag}.`,
                    });
                  }}
                  className="h-9 rounded-md border border-input bg-background px-2.5 text-xs text-foreground"
                >
                  <option value="">Select Structure ({loadedNodes.length})...</option>
                  {loadedNodes.slice(0, 150).map((n) => (
                    <option key={n.uid} value={n.uid}>
                      {n.displayName} ({n.layerName})
                    </option>
                  ))}
                </select>
              )}
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
              {/* Left Dissection & Searchable Hierarchy Sidebar (collapsible on mobile, always shown on desktop) */}
              <Card
                className={`lg:col-span-3 p-3.5 space-y-4 max-h-[540px] lg:max-h-[620px] flex-col order-2 lg:order-1 ${
                  mobileLayersOpen ? "flex" : "hidden lg:flex"
                }`}
              >
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold uppercase tracking-wide flex items-center gap-1.5">
                      <Layers className="w-3.5 h-3.5 text-emerald-500" />
                      Anatomical Layers
                    </span>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="h-6 px-1.5 text-[11px]"
                      onClick={() => {
                        setHiddenUids(new Set());
                        setIsolatedUid(null);
                        setXrayMode(false);
                        setDissectionDepth(1);
                      }}
                    >
                      <RotateCcw className="w-3 h-3 mr-1" /> Restore
                    </Button>
                  </div>

                  {/* Layer toggle chips with lazy GLB sizes */}
                  <div className="space-y-1 max-h-44 overflow-y-auto pr-1">
                    {anatomyAssets.map((asset) => {
                      const active = activeAssetKeys.includes(asset.asset_key);
                      const sizeMb = asset.file_size_bytes
                        ? `${(asset.file_size_bytes / (1024 * 1024)).toFixed(1)}MB`
                        : "";
                      return (
                        <button
                          key={asset.asset_key}
                          type="button"
                          onClick={() => toggleLayerKey(asset.asset_key)}
                          className={`w-full flex items-center justify-between gap-2 rounded-md border px-2 py-1.5 text-left text-xs transition ${
                            active
                              ? "border-emerald-500/60 bg-emerald-500/10 text-foreground font-medium"
                              : "border-border hover:bg-muted/50 text-muted-foreground"
                          }`}
                        >
                          <span className="truncate">{asset.layer_name}</span>
                          <span className="text-[10px] text-muted-foreground shrink-0">
                            {sizeMb}
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  {/* Progressive Superficial-to-Deep Dissection Slider */}
                  <div className="rounded-md bg-muted/40 p-2 space-y-1">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-medium">Progressive Dissection</span>
                      <span className="text-muted-foreground">Depth {dissectionDepth}/8</span>
                    </div>
                    <input
                      type="range"
                      min={1}
                      max={8}
                      value={dissectionDepth}
                      onChange={(e) => setDissectionDepth(Number(e.target.value))}
                      className="w-full accent-primary cursor-pointer"
                    />
                    <div className="flex justify-between text-[10px] text-muted-foreground">
                      <span>Superficial</span>
                      <span>Vessels/Viscera</span>
                      <span>Deep Bone</span>
                    </div>
                  </div>
                </div>

                {/* Searchable Structure Hierarchy */}
                <div className="flex-1 flex flex-col min-h-0 space-y-2 border-t pt-3">
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-muted-foreground absolute left-2.5 top-2.5" />
                    <Input
                      placeholder="Search anatomical structures..."
                      value={structureSearch}
                      onChange={(e) => setStructureSearch(e.target.value)}
                      className="h-8 pl-8 text-xs"
                    />
                  </div>
                  <div className="text-[11px] text-muted-foreground flex items-center justify-between">
                    <span>Showing {filteredStructures.length} of {loadedNodes.length} loaded</span>
                    {hiddenUids.size > 0 && <span>{hiddenUids.size} hidden</span>}
                  </div>
                  <div className="flex-1 overflow-y-auto space-y-1 pr-1">
                    {filteredStructures.map((node) => {
                      const isHidden = hiddenUids.has(node.uid);
                      const isSelected = selectedStructure?.id === node.uid;
                      return (
                        <div
                          key={node.uid}
                          className={`flex items-center justify-between gap-1 rounded px-2 py-1 text-xs border transition ${
                            isSelected
                              ? "border-primary bg-primary/10 font-medium"
                              : "border-transparent hover:bg-muted/60"
                          }`}
                        >
                          <button
                            type="button"
                            className={`flex-1 text-left truncate ${isHidden ? "line-through opacity-50" : ""}`}
                            onClick={() => {
                              if (isHidden) {
                                setHiddenUids((prev) => {
                                  const next = new Set(prev);
                                  next.delete(node.uid);
                                  return next;
                                });
                              }
                              setSelectedStructure({
                                id: node.uid,
                                name: node.displayName,
                                layer: "organs",
                                position: node.center,
                                scale: [1, 1, 1],
                                shape: "sphere",
                                color: "#10b981",
                                description: `${node.displayName} (${node.regionTag})`,
                                bloodSupply: "Select Cardiovascular layer for vascular relations.",
                                innervation: "Select Nervous layer for nerve trunks.",
                                attachmentsOrFunction: node.layerName,
                                clinicalCorrelation: `Inspect spatial relationship in ${node.regionTag}.`,
                              });
                            }}
                          >
                            {node.displayName}
                          </button>
                          <button
                            type="button"
                            title={isHidden ? "Show structure" : "Hide structure"}
                            onClick={() =>
                              setHiddenUids((prev) => {
                                const next = new Set(prev);
                                if (next.has(node.uid)) next.delete(node.uid);
                                else next.add(node.uid);
                                return next;
                              })
                            }
                            className="p-0.5 text-muted-foreground hover:text-foreground"
                          >
                            {isHidden ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </Card>

              {/* Central Large Interactive 3D Viewport (appears first on mobile screens) */}
              <div className="lg:col-span-6 space-y-3 order-1 lg:order-2">
                <Anatomy3DViewer
                  modelKey={selectedPresetKey}
                  activeAssetKeys={activeAssetKeys}
                  selectedStructureId={selectedStructure?.id || null}
                  onSelectStructure={setSelectedStructure}
                  hiddenUids={hiddenUids}
                  isolatedUid={isolatedUid}
                  xrayMode={xrayMode}
                  dissectionDepth={dissectionDepth}
                  orientation={orientation}
                  orientationTrigger={orientationTrigger}
                  spotterTargetName={quickSpotterNode?.rawName || null}
                  examMode={Boolean(quickSpotterNode && quickSpotterResult === "idle")}
                  onCatalogReady={handleCatalogReady}
                  onHideSelected={(uid) => setHiddenUids((prev) => new Set(prev).add(uid))}
                  onIsolateSelected={(uid) => setIsolatedUid(uid)}
                  onRestoreAll={() => {
                    setHiddenUids(new Set());
                    setIsolatedUid(null);
                    setXrayMode(false);
                    setDissectionDepth(1);
                    setOrientationTrigger((t) => t + 1);
                  }}
                />

                {/* Orientation & Quick Interactive Spotter Bar */}
                <Card className="p-3 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1">
                    {(["anterior", "posterior", "left", "right", "superior"] as AnatomicalOrientation[]).map((dir) => (
                      <Button
                        key={dir}
                        size="sm"
                        variant={orientation === dir ? "default" : "outline"}
                        className="h-7 px-2 text-xs capitalize"
                        onClick={() => {
                          setOrientation(dir);
                          setOrientationTrigger((t) => t + 1);
                        }}
                      >
                        {dir}
                      </Button>
                    ))}
                    <Button
                      size="sm"
                      variant={xrayMode ? "default" : "outline"}
                      className="h-7 px-2 text-xs gap-1"
                      onClick={() => setXrayMode((v) => !v)}
                    >
                      <Scan className="w-3.5 h-3.5" /> X-Ray Ghost
                    </Button>
                  </div>
                  <Button
                    size="sm"
                    variant="secondary"
                    className="h-7 text-xs gap-1"
                    onClick={startRandomZAnatomySpotter}
                  >
                    <Target className="w-3.5 h-3.5" />
                    Random 3D Spotter Pin
                  </Button>
                </Card>

                {/* Active Z-Anatomy Instant Spotter Challenge */}
                {quickSpotterNode && (
                  <Card className="p-4 border-amber-500/40 bg-amber-500/5 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-amber-500 flex items-center gap-1.5">
                        <Target className="w-4 h-4" />
                        Unlabelled 3D Z-Anatomy Spotter Challenge
                      </span>
                      <Button
                        size="sm"
                        variant="ghost"
                        className="h-6 text-[11px]"
                        onClick={() => setQuickSpotterNode(null)}
                      >
                        Exit Spotter
                      </Button>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      Rotate and inspect the pinned structure on the 3D Z-Anatomy model, then identify it:
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <Input
                        value={quickSpotterAnswer}
                        onChange={(e) => setQuickSpotterAnswer(e.target.value)}
                        placeholder="Type anatomical structure name..."
                        className="flex-1 h-8 text-xs"
                      />
                      <Button size="sm" className="h-8 text-xs" onClick={checkQuickSpotterAnswer}>
                        Check Identification
                      </Button>
                    </div>
                    {quickSpotterResult !== "idle" && (
                      <div
                        className={`flex items-center gap-2 text-xs font-medium rounded p-2 ${
                          quickSpotterResult === "correct"
                            ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-300"
                            : "bg-destructive/15 text-destructive"
                        }`}
                      >
                        {quickSpotterResult === "correct" ? (
                          <CheckCircle2 className="w-4 h-4 shrink-0" />
                        ) : (
                          <XCircle className="w-4 h-4 shrink-0" />
                        )}
                        <span>
                          {quickSpotterResult === "correct"
                            ? `Correct! Marked structure: ${quickSpotterNode.displayName}`
                            : `Target structure is: ${quickSpotterNode.displayName} (${quickSpotterNode.regionTag})`}
                        </span>
                      </div>
                    )}
                  </Card>
                )}
              </div>

              {/* Right Structure Information & Attribution Inspector */}
              <Card className="lg:col-span-3 p-4 space-y-4 h-fit order-3">
                <div>
                  <Badge variant="outline" className="text-[10px] mb-1.5">
                    {selectedStructure ? selectedStructure.layer.toUpperCase() : currentPreset.linkedTopic}
                  </Badge>
                  <h2 className="text-base font-bold text-foreground">
                    {selectedStructure ? selectedStructure.name : currentPreset.label}
                  </h2>
                  <p className="text-xs text-muted-foreground mt-1">
                    {selectedStructure ? selectedStructure.description : currentPreset.description}
                  </p>
                </div>

                {selectedStructure ? (
                  <div className="space-y-3 pt-2 border-t border-border/60 text-xs">
                    <div className="flex flex-wrap gap-1.5">
                      <Button
                        size="sm"
                        variant={isolatedUid === selectedStructure.id ? "default" : "outline"}
                        className="h-7 px-2 text-[11px] gap-1"
                        onClick={() =>
                          setIsolatedUid((cur) =>
                            cur === selectedStructure.id ? null : selectedStructure.id
                          )
                        }
                      >
                        <Focus className="w-3 h-3" />
                        {isolatedUid === selectedStructure.id ? "Show All" : "Isolate"}
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-7 px-2 text-[11px] gap-1"
                        onClick={() => {
                          setHiddenUids((prev) => new Set(prev).add(selectedStructure.id));
                          setSelectedStructure(null);
                        }}
                      >
                        <EyeOff className="w-3 h-3" /> Hide
                      </Button>
                    </div>

                    <div>
                      <p className="font-bold text-rose-400 uppercase text-[10px]">Blood Supply</p>
                      <p className="text-foreground/90 mt-0.5">{selectedStructure.bloodSupply}</p>
                    </div>
                    <div>
                      <p className="font-bold text-amber-400 uppercase text-[10px]">Innervation</p>
                      <p className="text-foreground/90 mt-0.5">{selectedStructure.innervation}</p>
                    </div>
                    <div>
                      <p className="font-bold text-sky-400 uppercase text-[10px]">Relations &amp; Layer</p>
                      <p className="text-foreground/90 mt-0.5">{selectedStructure.attachmentsOrFunction}</p>
                    </div>
                    <div className="rounded-lg border border-primary/30 bg-primary/5 p-2.5">
                      <p className="font-bold text-primary uppercase text-[10px]">Clinical Correlation</p>
                      <p className="text-foreground/90 mt-0.5">{selectedStructure.clinicalCorrelation}</p>
                    </div>
                  </div>
                ) : (
                  <p className="text-xs text-muted-foreground pt-2 border-t">
                    Click any anatomical structure directly on the 3D Z-Anatomy mesh or from the hierarchy list to inspect details, isolate, hide, or dissect layers.
                  </p>
                )}

                {/* Linked Open-License Real Media Shortcut */}
                {filteredPhotos.length > 0 && (
                  <div className="pt-2 border-t space-y-1.5">
                    <div className="text-[11px] font-semibold flex items-center gap-1">
                      <Microscope className="w-3.5 h-3.5 text-primary" />
                      Related Real Images ({filteredPhotos.filter((f) => f.linked_model_key === selectedPresetKey).length || filteredPhotos.length})
                    </div>
                    {filteredPhotos.slice(0, 2).map((img) => (
                      <button
                        key={img.id}
                        type="button"
                        onClick={() => setSelectedPhotoAsset(img)}
                        className="w-full flex items-center gap-2 rounded-md border p-1.5 text-left hover:bg-muted/50 transition"
                      >
                        <img
                          src={img.thumbnail_signed_url || img.signed_url || img.external_source_url || ""}
                          alt={img.title}
                          className="h-9 w-9 rounded object-cover shrink-0 bg-black"
                        />
                        <div className="min-w-0">
                          <div className="text-[11px] font-medium truncate">{img.title}</div>
                          <div className="text-[10px] text-muted-foreground capitalize">
                            {img.modality.replace(/_/g, " ")}
                          </div>
                        </div>
                      </button>
                    ))}
                  </div>
                )}

                {/* Licence & Attribution Registry Box */}
                <div className="pt-2 border-t text-[10px] text-muted-foreground space-y-1">
                  <div className="font-semibold text-foreground/80 flex items-center gap-1">
                    <Sparkles className="w-3 h-3 text-emerald-400" />
                    Model Licences &amp; Attribution
                  </div>
                  {(loadedAssetMeta.length > 0 ? loadedAssetMeta : [anatomyAssets[0]]).map((meta) => (
                    <p key={meta.asset_key}>
                      <span className="font-medium">{meta.name}:</span> {meta.attribution_text} ({meta.license_name})
                    </p>
                  ))}
                </div>
              </Card>
            </div>
          </TabsContent>

          {/* TAB 2: REAL ANATOMICAL PHOTOGRAPHS, HISTOLOGY & RADIOLOGY */}
          <TabsContent value="real-media" className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap gap-1.5">
                {(
                  [
                    { id: "all", label: "All Modalities" },
                    { id: "specimen", label: "Specimens & Dissections" },
                    { id: "histology", label: "Histology & Pathology" },
                    { id: "radiology", label: "Radiology & ECG" },
                  ] as const
                ).map((t) => (
                  <Button
                    key={t.id}
                    size="sm"
                    variant={mediaModeTab === t.id ? "default" : "outline"}
                    className="h-8 text-xs"
                    onClick={() => setMediaModeTab(t.id)}
                  >
                    {t.label}
                  </Button>
                ))}
              </div>
              <Button size="sm" onClick={() => setUploadDialogOpen(true)} className="gap-1.5 text-xs">
                <ImagePlus className="w-3.5 h-3.5" /> Add Real Specimen / Scan
              </Button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {filteredPhotos.map((img) => {
                const src = img.thumbnail_signed_url || img.signed_url || img.external_source_url || "";
                return (
                  <Card key={img.id} className="overflow-hidden flex flex-col justify-between">
                    <div>
                      <div className="aspect-video bg-black relative overflow-hidden">
                        <img src={src} alt={img.title} className="w-full h-full object-contain" />
                        <Badge className="absolute top-2 left-2 text-[10px] bg-black/75 text-white border-white/20 capitalize">
                          {img.modality.replace(/_/g, " ")}
                        </Badge>
                        {img.annotations.length > 0 && (
                          <Badge className="absolute top-2 right-2 text-[10px] bg-emerald-600 text-white">
                            {img.annotations.length} Pins
                          </Badge>
                        )}
                      </div>
                      <div className="p-3.5 space-y-1">
                        <h3 className="font-semibold text-sm">{img.title}</h3>
                        <p className="text-xs text-muted-foreground line-clamp-2">{img.description}</p>
                        <p className="text-[10px] text-muted-foreground">
                          Source: {img.attribution_text || img.copyright_owner || img.license_type}
                        </p>
                      </div>
                    </div>
                    <div className="px-3.5 pb-3.5 flex gap-2">
                      <Button
                        size="sm"
                        variant="outline"
                        className="flex-1 text-xs h-8"
                        onClick={() => {
                          setSelectedPhotoAsset(img);
                          setShowPhotoPins(false);
                        }}
                      >
                        Inspect Full View
                      </Button>
                      <Button
                        size="sm"
                        className="flex-1 text-xs h-8"
                        onClick={() => setAnnotateTargetAsset(img)}
                      >
                        Pin &amp; Practise
                      </Button>
                    </div>
                  </Card>
                );
              })}
            </div>
          </TabsContent>

          {/* TAB 3: PUBLISHED 3D SPOTTER EXAMS */}
          <TabsContent value="exam" className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {templates.map((tpl) => (
                <Card key={tpl.id} className="p-5 flex flex-col justify-between gap-4 border-rose-500/30">
                  <div className="space-y-2">
                    <Badge variant="outline" className="text-[10px]">{tpl.subject}</Badge>
                    <h3 className="text-base font-bold text-foreground">{tpl.title}</h3>
                    <p className="text-xs text-muted-foreground">{tpl.description}</p>
                  </div>
                  <Button onClick={() => void handleStart3DExam(tpl)} disabled={starting} className="gap-1.5">
                    {starting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />}
                    Begin Unlabelled 3D Exam
                  </Button>
                </Card>
              ))}
            </div>
          </TabsContent>
        </Tabs>
      </main>

      {/* Lightbox Inspector for Real Photos / Histology / Radiology */}
      <Dialog open={Boolean(selectedPhotoAsset)} onOpenChange={(o) => !o && setSelectedPhotoAsset(null)}>
        <DialogContent className="max-w-4xl">
          <DialogHeader>
            <DialogTitle className="flex items-center justify-between gap-2 pr-6">
              <span>{selectedPhotoAsset?.title}</span>
              <Button
                size="sm"
                variant="outline"
                className="h-7 text-xs"
                onClick={() => setShowPhotoPins((v) => !v)}
              >
                {showPhotoPins ? "Hide Structure Hints" : "Show Pin Hints"}
              </Button>
            </DialogTitle>
          </DialogHeader>
          {selectedPhotoAsset && (
            <div className="space-y-3">
              <div className="relative bg-black rounded-lg overflow-hidden flex justify-center">
                <div className="relative inline-block">
                  <img
                    src={
                      selectedPhotoAsset.signed_url ||
                      selectedPhotoAsset.external_source_url ||
                      ""
                    }
                    alt={selectedPhotoAsset.title}
                    className="max-h-[60vh] w-auto object-contain block"
                  />
                  {selectedPhotoAsset.annotations.map((pin) => (
                    <div
                      key={pin.id}
                      style={{ left: `${pin.x}%`, top: `${pin.y}%` }}
                      className="absolute -translate-x-1/2 -translate-y-1/2 rounded-full bg-amber-500 text-slate-950 border border-white px-2 py-0.5 text-[11px] font-bold shadow"
                    >
                      {pin.label}
                      {showPhotoPins && pin.hint ? ` · ${pin.hint}` : ""}
                    </div>
                  ))}
                </div>
              </div>
              <p className="text-xs text-muted-foreground">{selectedPhotoAsset.description}</p>
              <p className="text-[11px] text-muted-foreground">
                Attribution: {selectedPhotoAsset.attribution_text || selectedPhotoAsset.license_type}
              </p>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Universal Image Upload Dialog */}
      <Dialog open={uploadDialogOpen} onOpenChange={setUploadDialogOpen}>
        <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
          <ImageUploadWizard
            defaultLinkedModelKey={selectedPresetKey}
            onAssetCreated={(asset) => {
              setImageAssets((prev) => [asset, ...prev]);
              setUploadDialogOpen(false);
              setAnnotateTargetAsset(asset);
            }}
            onCancel={() => setUploadDialogOpen(false)}
          />
        </DialogContent>
      </Dialog>

      {/* Pin Annotation & Personal Steeplechase Dialog */}
      <Dialog open={Boolean(annotateTargetAsset)} onOpenChange={(o) => !o && setAnnotateTargetAsset(null)}>
        <DialogContent className="max-w-6xl max-h-[92vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Annotate Specimen &amp; Launch Personal Steeplechase</DialogTitle>
          </DialogHeader>
          {annotateTargetAsset && (
            <ImageAnnotationEditor
              asset={annotateTargetAsset}
              primaryActionLabel="Save Pins & Start Steeplechase Practice"
              onSave={handleLaunchAnnotatedPractice}
              onCancel={() => setAnnotateTargetAsset(null)}
            />
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
