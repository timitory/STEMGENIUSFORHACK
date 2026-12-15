import { useEffect, useMemo, useRef, useState, useCallback } from "react";
import { Canvas, useThree, type ThreeEvent } from "@react-three/fiber";
import { OrbitControls, Html } from "@react-three/drei";
import * as THREE from "three";
import type { OrbitControls as OrbitControlsImpl } from "three-stdlib";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Eye,
  EyeOff,
  Focus,
  Layers,
  Loader2,
  Maximize2,
  RotateCcw,
  Sparkles,
  AlertTriangle,
  Scan,
} from "lucide-react";
import type { AnatomyModelSpec, AnatomyStructureSpec } from "@/data/clinicalReferenceData";
import type { ClinicalAnatomyAsset } from "@/types/clinicalLab";
import {
  cleanZAnatomyStructureName,
  FALLBACK_ANATOMY_ASSETS,
  fetchAnatomyAssetCatalog,
  inferAnatomicalRegionTag,
  loadZAnatomyGlb,
  resolveAnatomyPreset,
  resolveStructureClinicalDetails,
  type ZAnatomyMeshNode,
} from "@/lib/zAnatomyAssetManager";

export type AnatomicalOrientation = "anterior" | "posterior" | "left" | "right" | "superior";

interface Anatomy3DViewerProps {
  modelKey: AnatomyModelSpec["key"] | string;
  examMode?: boolean;
  selectedStructureId?: string | null;
  onSelectStructure?: (structure: AnatomyStructureSpec) => void;
  activeAssetKeys?: string[];
  hiddenUids?: Set<string>;
  isolatedUid?: string | null;
  xrayMode?: boolean;
  dissectionDepth?: number; // 1 = superficial (all shown), 8 = deepest bone only
  orientation?: AnatomicalOrientation;
  orientationTrigger?: number;
  spotterTargetName?: string | null;
  onCatalogReady?: (nodes: ZAnatomyMeshNode[], loadedAssets: ClinicalAnatomyAsset[]) => void;
  onToggleLayer?: (assetKey: string) => void;
  onHideSelected?: (uid: string) => void;
  onIsolateSelected?: (uid: string | null) => void;
  onRestoreAll?: () => void;
  compact?: boolean;
}

interface LoadedLayerScene {
  asset: ClinicalAnatomyAsset;
  group: THREE.Group;
  nodes: ZAnatomyMeshNode[];
  meshMap: Map<string, THREE.Mesh>;
}

function buildStructureSpecFromNode(node: ZAnatomyMeshNode): AnatomyStructureSpec {
  const details = resolveStructureClinicalDetails(
    node.rawName,
    node.system,
    node.regionTag,
    node.layerName
  );
  const layerMap: Record<string, AnatomyStructureSpec["layer"]> = {
    regions: "skin",
    muscular: "muscles",
    insertions: "muscles",
    skeletal: "bones",
    joints: "bones",
    nervous: "nerves",
    cardiovascular: "vessels",
    lymphoid: "vessels",
    visceral: "organs",
  };
  return {
    id: node.uid,
    name: node.displayName,
    layer: layerMap[node.system] ?? "organs",
    position: node.center,
    scale: [1, 1, 1],
    shape: "sphere",
    color: "#10b981",
    description: details.clinicalNote,
    bloodSupply: details.bloodSupply || "Refer to systemic vascular arcade in Stemgenius-Anatomy Cardiovascular layer.",
    innervation: details.innervation || "Refer to Stemgenius-Anatomy Nervous & Spinal Plexus layer.",
    attachmentsOrFunction: details.attachmentsOrRelations || `${node.displayName} (${node.regionTag})`,
    clinicalCorrelation: details.clinicalNote,
  };
}

interface CameraRigProps {
  focusBox: THREE.Box3 | null;
  orientation: AnatomicalOrientation;
  orientationTrigger: number;
}

function CameraController({ focusBox, orientation, orientationTrigger }: CameraRigProps) {
  const controlsRef = useRef<OrbitControlsImpl | null>(null);
  const { camera } = useThree();

  useEffect(() => {
    if (!focusBox || focusBox.isEmpty() || !controlsRef.current) return;
    const center = new THREE.Vector3();
    const size = new THREE.Vector3();
    focusBox.getCenter(center);
    focusBox.getSize(size);
    const radius = Math.max(0.25, size.length() * 0.52);

    const offset = new THREE.Vector3(0, radius * 0.15, radius * 2.1);
    if (orientation === "posterior") offset.set(0, radius * 0.15, -radius * 2.1);
    else if (orientation === "left") offset.set(radius * 2.1, radius * 0.12, 0);
    else if (orientation === "right") offset.set(-radius * 2.1, radius * 0.12, 0);
    else if (orientation === "superior") offset.set(0, radius * 2.25, 0.08);

    camera.position.copy(center).add(offset);
    controlsRef.current.target.copy(center);
    controlsRef.current.update();
  }, [focusBox, orientation, orientationTrigger, camera]);

  return (
    <OrbitControls
      ref={controlsRef}
      enableDamping
      dampingFactor={0.08}
      rotateSpeed={0.8}
      zoomSpeed={0.9}
      panSpeed={0.8}
      minDistance={0.12}
      maxDistance={8}
      touches={{
        ONE: THREE.TOUCH.ROTATE,
        TWO: THREE.TOUCH.DOLLY_PAN,
      }}
    />
  );
}

interface SceneContentProps {
  layers: LoadedLayerScene[];
  selectedUid: string | null;
  hoveredUid: string | null;
  hiddenUids: Set<string>;
  isolatedUid: string | null;
  xrayMode: boolean;
  dissectionDepth: number;
  examMode: boolean;
  focusBox: THREE.Box3 | null;
  orientation: AnatomicalOrientation;
  orientationTrigger: number;
  spotterPinCenter: [number, number, number] | null;
  onSelectMesh: (node: ZAnatomyMeshNode) => void;
  onHoverMesh: (uid: string | null) => void;
}

function ZAnatomySceneContent({
  layers,
  selectedUid,
  hoveredUid,
  hiddenUids,
  isolatedUid,
  xrayMode,
  dissectionDepth,
  examMode,
  focusBox,
  orientation,
  orientationTrigger,
  spotterPinCenter,
  onSelectMesh,
  onHoverMesh,
}: SceneContentProps) {
  const uidLookup = useMemo(() => {
    const map = new Map<string, ZAnatomyMeshNode>();
    layers.forEach((layer) => {
      layer.nodes.forEach((n) => map.set(n.uid, n));
    });
    return map;
  }, [layers]);

  // Apply visibility, highlighting, dissection depth & X-Ray material states dynamically
  useEffect(() => {
    layers.forEach((layer) => {
      const layerHiddenByDissection = layer.asset.layer_order < dissectionDepth;
      layer.nodes.forEach((node) => {
        const mesh = layer.meshMap.get(node.uid);
        if (!mesh) return;
        const mat = mesh.material as THREE.MeshStandardMaterial | undefined;
        const isSelected = selectedUid === node.uid || selectedUid === node.rawName;
        const isHovered = hoveredUid === node.uid;
        const isExplicitHidden = hiddenUids.has(node.uid);

        const isolatedHidden = Boolean(isolatedUid && isolatedUid !== node.uid);
        mesh.visible = !layerHiddenByDissection && !isExplicitHidden && !isolatedHidden;

        if (mat && "emissive" in mat) {
          if (!mat.userData.baseColorHex) {
            mat.userData.baseColorHex = mat.color ? mat.color.getHex() : 0xd8c8b8;
            mat.userData.baseOpacity = mat.opacity ?? 1;
            mat.userData.baseTransparent = mat.transparent ?? false;
          }

          if (isSelected) {
            mat.emissive.setHex(examMode ? 0xf59e0b : 0x10b981);
            mat.emissiveIntensity = 0.65;
            mat.transparent = false;
            mat.opacity = 1;
            mat.depthWrite = true;
          } else if (isHovered) {
            mat.emissive.setHex(0x38bdf8);
            mat.emissiveIntensity = 0.35;
            mat.transparent = false;
            mat.opacity = 1;
            mat.depthWrite = true;
          } else {
            mat.emissive.setHex(0x000000);
            mat.emissiveIntensity = 0;
            const ghosted = (xrayMode || Boolean(selectedUid && isolatedUid === null && xrayMode));
            if (ghosted && selectedUid && !isSelected) {
              mat.transparent = true;
              mat.opacity = 0.16;
              mat.depthWrite = false;
            } else if (xrayMode && !selectedUid) {
              mat.transparent = true;
              mat.opacity = 0.42;
              mat.depthWrite = false;
            } else {
              mat.transparent = Boolean(mat.userData.baseTransparent);
              mat.opacity = Number(mat.userData.baseOpacity ?? 1);
              mat.depthWrite = !mat.transparent;
            }
          }
          mat.needsUpdate = true;
        }
      });
    });
  }, [layers, selectedUid, hoveredUid, hiddenUids, isolatedUid, xrayMode, dissectionDepth, examMode]);

  const handleClick = (e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation();
    const uid = e.object?.userData?.zUid as string | undefined;
    if (!uid) return;
    const node = uidLookup.get(uid);
    if (node) onSelectMesh(node);
  };

  const handlePointerOver = (e: ThreeEvent<PointerEvent>) => {
    e.stopPropagation();
    const uid = e.object?.userData?.zUid as string | undefined;
    if (uid) {
      document.body.style.cursor = "pointer";
      onHoverMesh(uid);
    }
  };

  const handlePointerOut = () => {
    document.body.style.cursor = "auto";
    onHoverMesh(null);
  };

  const hoveredNode = hoveredUid ? uidLookup.get(hoveredUid) : null;
  const selectedNode = selectedUid
    ? uidLookup.get(selectedUid) ||
      Array.from(uidLookup.values()).find((n) => n.rawName.toLowerCase() === selectedUid.toLowerCase())
    : null;

  const pinPos = spotterPinCenter || selectedNode?.center || null;

  return (
    <>
      <ambientLight intensity={0.65} />
      <hemisphereLight args={["#f8fafc", "#1e293b", 0.55]} />
      <directionalLight position={[3, 5, 4]} intensity={1.1} castShadow />
      <directionalLight position={[-4, 3, -3]} intensity={0.55} />
      <directionalLight position={[0, -3, 2]} intensity={0.25} />

      <group onClick={handleClick} onPointerOver={handlePointerOver} onPointerOut={handlePointerOut}>
        {layers.map((layer) => (
          <primitive key={layer.asset.asset_key} object={layer.group} />
        ))}
      </group>

      {pinPos && (
        <group position={pinPos}>
          <mesh>
            <sphereGeometry args={[0.012, 16, 16]} />
            <meshBasicMaterial color={examMode ? "#f59e0b" : "#10b981"} />
          </mesh>
          <Html distanceFactor={1.4} position={[0, 0.03, 0]} center>
            <div className="pointer-events-none select-none rounded-md bg-slate-950/90 border border-emerald-400/60 px-2 py-0.5 text-[11px] font-medium text-white shadow-lg whitespace-nowrap">
              {examMode ? "Pin: Identify Structure" : selectedNode?.displayName || "Selected Structure"}
            </div>
          </Html>
        </group>
      )}

      {!examMode && hoveredNode && hoveredNode.uid !== selectedNode?.uid && (
        <Html position={hoveredNode.center} distanceFactor={1.6} center>
          <div className="pointer-events-none select-none rounded bg-slate-900/90 border border-sky-400/50 px-2 py-0.5 text-[11px] text-sky-100 shadow whitespace-nowrap">
            {hoveredNode.displayName}
          </div>
        </Html>
      )}

      <CameraController
        focusBox={focusBox}
        orientation={orientation}
        orientationTrigger={orientationTrigger}
      />
    </>
  );
}

export function Anatomy3DViewer({
  modelKey,
  examMode = false,
  selectedStructureId,
  onSelectStructure,
  activeAssetKeys: externalActiveAssetKeys,
  hiddenUids: externalHiddenUids,
  isolatedUid: externalIsolatedUid,
  xrayMode: externalXrayMode,
  dissectionDepth: externalDissectionDepth,
  orientation: externalOrientation,
  orientationTrigger: externalOrientationTrigger,
  spotterTargetName,
  onCatalogReady,
  onHideSelected,
  onIsolateSelected,
  onRestoreAll,
  compact = false,
}: Anatomy3DViewerProps) {
  const preset = useMemo(() => resolveAnatomyPreset(modelKey), [modelKey]);

  const [catalog, setCatalog] = useState<ClinicalAnatomyAsset[]>(FALLBACK_ANATOMY_ASSETS);
  const [internalActiveKeys, setInternalActiveKeys] = useState<string[]>(preset.defaultActiveLayers);
  const [loadedLayers, setLoadedLayers] = useState<LoadedLayerScene[]>([]);
  const [loadingMap, setLoadingMap] = useState<Record<string, number>>({});
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [internalSelectedUid, setInternalSelectedUid] = useState<string | null>(null);
  const [hoveredUid, setHoveredUid] = useState<string | null>(null);
  const [internalHiddenUids, setInternalHiddenUids] = useState<Set<string>>(new Set());
  const [internalIsolatedUid, setInternalIsolatedUid] = useState<string | null>(null);
  const [internalXrayMode, setInternalXrayMode] = useState(false);
  const [internalDissectionDepth, setInternalDissectionDepth] = useState(1);
  const [internalOrientation, setInternalOrientation] = useState<AnatomicalOrientation>(
    preset.defaultOrientation
  );
  const [internalOrientationTrigger, setInternalOrientationTrigger] = useState(0);

  const activeKeys = externalActiveAssetKeys ?? internalActiveKeys;
  const hiddenUids = externalHiddenUids ?? internalHiddenUids;
  const isolatedUid = externalIsolatedUid !== undefined ? externalIsolatedUid : internalIsolatedUid;
  const xrayMode = externalXrayMode !== undefined ? externalXrayMode : internalXrayMode;
  const dissectionDepth = externalDissectionDepth ?? internalDissectionDepth;
  const orientation = externalOrientation ?? internalOrientation;
  const orientationTrigger = externalOrientationTrigger ?? internalOrientationTrigger;
  const selectedUid = selectedStructureId ?? internalSelectedUid;

  // Reset internal defaults when preset switches (unless parent controls asset keys)
  useEffect(() => {
    if (!externalActiveAssetKeys) {
      setInternalActiveKeys(preset.defaultActiveLayers);
      setInternalOrientation(preset.defaultOrientation);
      setInternalOrientationTrigger((t) => t + 1);
    }
    setInternalHiddenUids(new Set());
    setInternalIsolatedUid(null);
    setInternalSelectedUid(null);
  }, [preset, externalActiveAssetKeys]);

  // Fetch DB anatomy catalog once
  useEffect(() => {
    let active = true;
    fetchAnatomyAssetCatalog().then((assets) => {
      if (active && assets.length > 0) setCatalog(assets);
    });
    return () => {
      active = false;
    };
  }, []);

  // Load requested Z-Anatomy GLB layers lazily
  useEffect(() => {
    let cancelled = false;
    const assetsToLoad = activeKeys
      .map((key) => catalog.find((a) => a.asset_key === key))
      .filter((a): a is ClinicalAnatomyAsset => Boolean(a));

    if (assetsToLoad.length === 0) {
      setLoadedLayers([]);
      return;
    }

    setErrorMsg(null);

    const loadAll = async () => {
      const nextLayers: LoadedLayerScene[] = [];
      for (const asset of assetsToLoad) {
        try {
          setLoadingMap((prev) => ({ ...prev, [asset.asset_key]: 0.05 }));
          const gltf = await loadZAnatomyGlb(asset, (frac) => {
            if (!cancelled) {
              setLoadingMap((prev) => ({ ...prev, [asset.asset_key]: frac }));
            }
          });
          if (cancelled) return;

          // Clone scene & materials per mesh so highlight/transparency/hide stays isolated
          const clonedGroup = gltf.scene.clone(true);
          clonedGroup.updateMatrixWorld(true);

          const nodes: ZAnatomyMeshNode[] = [];
          const meshMap = new Map<string, THREE.Mesh>();
          let meshIndex = 0;

          clonedGroup.traverse((obj) => {
            if (obj instanceof THREE.Mesh) {
              const rawName = obj.name || obj.parent?.name || `Structure_${meshIndex + 1}`;
              const uid = `${asset.asset_key}::${rawName}::${meshIndex}`;
              meshIndex += 1;

              if (Array.isArray(obj.material)) {
                obj.material = obj.material.map((m) => m.clone());
              } else if (obj.material) {
                obj.material = obj.material.clone();
              }

              obj.userData.zUid = uid;
              obj.geometry.computeBoundingBox();
              const meshBox = new THREE.Box3().setFromObject(obj);
              const centerVec = new THREE.Vector3();
              meshBox.getCenter(centerVec);

              const { displayName, side } = cleanZAnatomyStructureName(rawName);
              const regionTag = inferAnatomicalRegionTag(rawName);

              nodes.push({
                uid,
                assetKey: asset.asset_key,
                system: asset.anatomical_system,
                layerOrder: asset.layer_order,
                layerName: asset.layer_name,
                rawName,
                displayName,
                side,
                regionTag,
                visible: true,
                opacity: 1,
                center: [centerVec.x, centerVec.y, centerVec.z],
              });
              meshMap.set(uid, obj);
            }
          });

          nextLayers.push({ asset, group: clonedGroup, nodes, meshMap });
          setLoadingMap((prev) => {
            const copy = { ...prev };
            delete copy[asset.asset_key];
            return copy;
          });
        } catch (err) {
          if (!cancelled) {
            setLoadingMap((prev) => {
              const copy = { ...prev };
              delete copy[asset.asset_key];
              return copy;
            });
            setErrorMsg(
              err instanceof Error
                ? `Failed to load ${asset.name}: ${err.message}`
                : `Failed to load ${asset.name}`
            );
          }
        }
      }

      if (!cancelled) {
        setLoadedLayers(nextLayers);
        const allNodes = nextLayers.flatMap((l) => l.nodes);
        onCatalogReady?.(allNodes, nextLayers.map((l) => l.asset));
      }
    };

    loadAll();

    return () => {
      cancelled = true;
    };
  }, [activeKeys, catalog, onCatalogReady]);

  // Compute smart camera focus box: either around spotterTargetName, focused keyword structures, or full model
  const focusBox = useMemo(() => {
    if (loadedLayers.length === 0) return null;
    const targetBox = new THREE.Box3();
    let matchedCount = 0;

    if (spotterTargetName) {
      const q = spotterTargetName.toLowerCase();
      loadedLayers.forEach((layer) => {
        layer.nodes.forEach((n) => {
          if (n.rawName.toLowerCase().includes(q) || n.displayName.toLowerCase().includes(q)) {
            const m = layer.meshMap.get(n.uid);
            if (m) {
              targetBox.expandByObject(m);
              matchedCount += 1;
            }
          }
        });
      });
    }

    if (matchedCount === 0 && preset.focusKeywords.length > 0) {
      loadedLayers.forEach((layer) => {
        layer.nodes.forEach((n) => {
          const hay = n.rawName.toLowerCase();
          if (preset.focusKeywords.some((kw) => hay.includes(kw))) {
            const m = layer.meshMap.get(n.uid);
            if (m) {
              targetBox.expandByObject(m);
              matchedCount += 1;
            }
          }
        });
      });
    }

    if (matchedCount === 0 || targetBox.isEmpty()) {
      loadedLayers.forEach((layer) => targetBox.expandByObject(layer.group));
    }

    return targetBox.isEmpty() ? null : targetBox;
  }, [loadedLayers, preset.focusKeywords, spotterTargetName]);

  // Resolve spotter pin center & structure if examMode passes target
  const spotterMatch = useMemo(() => {
    if (!spotterTargetName) return null;
    const q = spotterTargetName.toLowerCase();
    for (const layer of loadedLayers) {
      const node = layer.nodes.find(
        (n) => n.rawName.toLowerCase().includes(q) || n.displayName.toLowerCase().includes(q)
      );
      if (node) return node;
    }
    return null;
  }, [loadedLayers, spotterTargetName]);

  const activeLoadingEntries = Object.entries(loadingMap);
  const allLoadedNodes = useMemo(() => loadedLayers.flatMap((l) => l.nodes), [loadedLayers]);
  const selectedNode = useMemo(() => {
    if (!selectedUid) return null;
    return (
      allLoadedNodes.find((n) => n.uid === selectedUid) ||
      allLoadedNodes.find((n) => n.rawName.toLowerCase() === selectedUid.toLowerCase()) ||
      null
    );
  }, [allLoadedNodes, selectedUid]);

  const handleSelectMesh = useCallback(
    (node: ZAnatomyMeshNode) => {
      setInternalSelectedUid(node.uid);
      onSelectStructure?.(buildStructureSpecFromNode(node));
    },
    [onSelectStructure]
  );

  const handleHideSelected = () => {
    if (!selectedNode) return;
    if (onHideSelected) {
      onHideSelected(selectedNode.uid);
      return;
    }
    setInternalHiddenUids((prev) => new Set(prev).add(selectedNode.uid));
    setInternalSelectedUid(null);
  };

  const handleIsolateSelected = () => {
    if (!selectedNode) return;
    const next = isolatedUid === selectedNode.uid ? null : selectedNode.uid;
    if (onIsolateSelected) {
      onIsolateSelected(next);
      return;
    }
    setInternalIsolatedUid(next);
  };

  const handleRestoreAll = () => {
    if (onRestoreAll) {
      onRestoreAll();
      return;
    }
    setInternalHiddenUids(new Set());
    setInternalIsolatedUid(null);
    setInternalXrayMode(false);
    setInternalDissectionDepth(1);
    setInternalOrientationTrigger((t) => t + 1);
  };

  const containerBoxRef = useRef<HTMLDivElement>(null);
  const [isMobileFullscreen, setIsMobileFullscreen] = useState(false);

  const toggleViewerFullscreen = () => {
    const el = containerBoxRef.current;
    if (!document.fullscreenElement && el?.requestFullscreen) {
      el.requestFullscreen().catch(() => setIsMobileFullscreen((v) => !v));
    } else if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => setIsMobileFullscreen(false));
    } else {
      setIsMobileFullscreen((v) => !v);
    }
  };

  useEffect(() => {
    const onFsChange = () => {
      if (!document.fullscreenElement) setIsMobileFullscreen(false);
    };
    document.addEventListener("fullscreenchange", onFsChange);
    return () => document.removeEventListener("fullscreenchange", onFsChange);
  }, []);

  return (
    <div
      ref={containerBoxRef}
      className={`relative w-full overflow-hidden border border-border bg-gradient-to-b from-slate-950 via-slate-900 to-slate-950 ${
        isMobileFullscreen
          ? "fixed inset-0 z-50 h-dvh w-screen rounded-none"
          : compact
          ? "h-[340px] sm:h-[360px] rounded-xl"
          : "h-[380px] sm:h-[460px] md:h-[580px] rounded-xl"
      }`}
    >
      {/* Top Bar: Non-overlapping responsive controls on 320px+ screens */}
      <div className="pointer-events-auto absolute inset-x-2 sm:inset-x-3 top-2 sm:top-3 z-10 flex flex-wrap items-start justify-between gap-1.5">
        <div className="flex flex-wrap items-center gap-1 max-w-full sm:max-w-[68%]">
          <Badge className="bg-emerald-500/20 text-emerald-200 border-emerald-500/40 text-[10px] sm:text-[11px] gap-1 shrink-0">
            <Sparkles className="w-3 h-3" />
            <span className="hidden xs:inline">Stemgenius-Anatomy</span> WebGL
          </Badge>
          {!compact && (
            <div className="flex flex-wrap gap-0.5 sm:gap-1 rounded-lg bg-slate-950/80 p-0.5 sm:p-1 backdrop-blur border border-white/10">
              {(["anterior", "posterior", "left", "right", "superior"] as AnatomicalOrientation[]).map((dir) => (
                <button
                  key={dir}
                  type="button"
                  onClick={() => {
                    setInternalOrientation(dir);
                    setInternalOrientationTrigger((t) => t + 1);
                  }}
                  className={`px-1.5 sm:px-2 py-0.5 text-[10px] sm:text-[11px] rounded capitalize transition ${
                    orientation === dir
                      ? "bg-primary text-primary-foreground font-medium"
                      : "text-slate-300 hover:bg-white/10"
                  }`}
                >
                  {dir}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Top Right Quick Toolbar */}
        <div className="flex flex-wrap items-center justify-end gap-1 ml-auto">
          <Button
            size="sm"
            variant={xrayMode ? "default" : "secondary"}
            className="h-7 px-2 text-xs gap-1"
            onClick={() => setInternalXrayMode((v) => !v)}
            title="Toggle X-Ray Ghost Transparency"
          >
            <Scan className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">X-Ray</span>
          </Button>

          {!examMode && selectedNode && (
            <>
              <Button
                size="sm"
                variant={isolatedUid === selectedNode.uid ? "default" : "secondary"}
                className="h-7 px-2 text-xs gap-1"
                onClick={handleIsolateSelected}
                title={isolatedUid === selectedNode.uid ? "Unisolate structure" : "Isolate structure"}
              >
                <Focus className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">
                  {isolatedUid === selectedNode.uid ? "Unisolate" : "Isolate"}
                </span>
              </Button>
              <Button
                size="sm"
                variant="secondary"
                className="h-7 px-2 text-xs gap-1"
                onClick={handleHideSelected}
                title="Hide selected structure"
              >
                <EyeOff className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Hide</span>
              </Button>
            </>
          )}

          <Button
            size="sm"
            variant="secondary"
            className="h-7 px-2 text-xs gap-1"
            onClick={handleRestoreAll}
            title="Restore layers, hidden structures and camera"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Reset</span>
          </Button>

          <Button
            size="sm"
            variant="secondary"
            className="h-7 px-2 text-xs gap-1"
            onClick={toggleViewerFullscreen}
            title={isMobileFullscreen ? "Exit fullscreen" : "Fullscreen 3D exploration"}
          >
            <Maximize2 className="w-3.5 h-3.5" />
          </Button>
        </div>
      </div>

      {/* Download / Mesh Hydration Progress Overlay */}
      {activeLoadingEntries.length > 0 && (
        <div className="pointer-events-none absolute inset-x-0 top-14 z-20 flex justify-center px-4">
          <div className="flex items-center gap-2.5 rounded-lg border border-emerald-500/40 bg-slate-950/90 px-3.5 py-2 text-xs text-slate-100 shadow-xl backdrop-blur">
            <Loader2 className="h-4 w-4 animate-spin text-emerald-400 shrink-0" />
            <div className="space-y-0.5">
              <div className="font-medium">
                Loading Stemgenius-Anatomy 3D mesh ({Math.round((activeLoadingEntries[0][1] || 0) * 100)}%)
              </div>
              <div className="h-1.5 w-44 overflow-hidden rounded-full bg-slate-800">
                <div
                  className="h-full bg-emerald-400 transition-all duration-200"
                  style={{ width: `${Math.max(8, Math.round((activeLoadingEntries[0][1] || 0) * 100))}%` }}
                />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Offline / GLB Error State */}
      {errorMsg && (
        <div className="absolute inset-x-4 bottom-12 z-20 flex items-center justify-between gap-2 rounded-lg border border-amber-500/50 bg-amber-950/90 px-3 py-2 text-xs text-amber-100">
          <span className="flex items-center gap-1.5">
            <AlertTriangle className="h-4 w-4 text-amber-300 shrink-0" />
            {errorMsg}
          </span>
          <Button
            size="sm"
            variant="secondary"
            className="h-6 px-2 text-[11px]"
            onClick={() => setInternalActiveKeys((prev) => [...prev])}
          >
            Retry
          </Button>
        </div>
      )}

      {/* Compact Built-In Dissection Depth Bar when standalone in Steeplechase/Question View */}
      {!externalDissectionDepth && !compact && (
        <div className="pointer-events-auto absolute bottom-3 left-3 z-10 hidden sm:flex items-center gap-2 rounded-lg bg-slate-950/80 border border-white/10 px-3 py-1.5 text-xs text-slate-200 backdrop-blur">
          <Layers className="w-3.5 h-3.5 text-emerald-400" />
          <span>Dissection Depth:</span>
          <input
            type="range"
            min={1}
            max={8}
            value={dissectionDepth}
            onChange={(e) => setInternalDissectionDepth(Number(e.target.value))}
            className="w-24 accent-emerald-400 cursor-pointer"
          />
          <span className="text-[11px] text-slate-400 w-12">L{dissectionDepth}/8</span>
          {hiddenUids.size > 0 && (
            <Badge variant="outline" className="text-[10px] border-white/20 text-slate-300 gap-1">
              <Eye className="w-2.5 h-2.5" /> {hiddenUids.size} hidden
            </Badge>
          )}
        </div>
      )}

      {/* Licence & Attribution Pill */}
      <div className="pointer-events-none absolute bottom-3 right-3 z-10 rounded-md bg-slate-950/75 px-2 py-1 text-[10px] text-slate-400 border border-white/10">
        {allLoadedNodes.length > 0 ? `${allLoadedNodes.length} meshes · ` : ""}
        Stemgenius-Anatomy (CC BY-SA 4.0) / BodyParts3D
      </div>

      {/* Live Three.js WebGL Canvas — lower DPR ceiling on low-memory mobile + explicit touchAction */}
      <Canvas
        camera={{ position: [0, 1.1, 1.4], fov: 42, near: 0.02, far: 50 }}
        dpr={[1, 1.75]}
        style={{ touchAction: "none" }}
      >
        <ZAnatomySceneContent
          layers={loadedLayers}
          selectedUid={spotterMatch?.uid || selectedUid}
          hoveredUid={hoveredUid}
          hiddenUids={hiddenUids}
          isolatedUid={isolatedUid}
          xrayMode={xrayMode}
          dissectionDepth={dissectionDepth}
          examMode={examMode}
          focusBox={focusBox}
          orientation={orientation}
          orientationTrigger={orientationTrigger}
          spotterPinCenter={spotterMatch?.center || null}
          onSelectMesh={handleSelectMesh}
          onHoverMesh={setHoveredUid}
        />
      </Canvas>
    </div>
  );
}
