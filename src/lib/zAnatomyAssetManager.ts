import * as THREE from "three";
import { GLTFLoader, type GLTF } from "three/examples/jsm/loaders/GLTFLoader.js";
import { DRACOLoader } from "three/examples/jsm/loaders/DRACOLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { supabase } from "@/integrations/supabase/client";
import type { ClinicalAnatomyAsset } from "@/types/clinicalLab";

export interface ZAnatomyMeshNode {
  uid: string;
  assetKey: string;
  system: string;
  layerOrder: number;
  layerName: string;
  rawName: string;
  displayName: string;
  side: "left" | "right" | "midline";
  regionTag: string;
  visible: boolean;
  opacity: number;
  center: [number, number, number];
}

export interface AnatomicalPresetSpec {
  key: string;
  label: string;
  description: string;
  recommendedAssetKeys: string[];
  defaultActiveLayers: string[];
  focusKeywords: string[];
  defaultOrientation: "anterior" | "posterior" | "left" | "right" | "superior";
  linkedTopic: string;
}

export const ANATOMICAL_ATLAS_PRESETS: Record<string, AnatomicalPresetSpec> = {
  heart: {
    key: "heart",
    label: "Heart & Great Vessels (Z-Anatomy)",
    description: "Real Z-Anatomy coronary arteries, cardiac chambers, aortic arch, pulmonary trunk & venae cavae.",
    recommendedAssetKeys: ["z_anatomy_cardiovascular", "z_anatomy_organs", "z_anatomy_skeleton"],
    defaultActiveLayers: ["z_anatomy_cardiovascular"],
    focusKeywords: ["coronary", "interventricular", "circumflex", "heart", "atrium", "ventricle", "aorta", "vena cava", "pulmonary"],
    defaultOrientation: "anterior",
    linkedTopic: "Cardiovascular Thorax",
  },
  thorax_lungs: {
    key: "thorax_lungs",
    label: "Thorax, Lungs & Thoracic Cage (Z-Anatomy)",
    description: "Bronchial tree, pulmonary lobes, mediastinal vessels, diaphragm, ribs & sternum.",
    recommendedAssetKeys: ["z_anatomy_organs", "z_anatomy_cardiovascular", "z_anatomy_skeleton"],
    defaultActiveLayers: ["z_anatomy_organs", "z_anatomy_skeleton"],
    focusKeywords: ["lung", "lobe", "bronch", "trachea", "pleura", "diaphragm", "rib", "sternum"],
    defaultOrientation: "anterior",
    linkedTopic: "Respiratory Thorax",
  },
  brain: {
    key: "brain",
    label: "Brain, Cranium & Nervous System (Z-Anatomy)",
    description: "Cerebral cortex, brainstem, ventricles, cranial nerves & cranial vault.",
    recommendedAssetKeys: ["z_anatomy_nervous", "z_anatomy_skeleton", "z_anatomy_cardiovascular"],
    defaultActiveLayers: ["z_anatomy_nervous"],
    focusKeywords: ["medulla", "ventricle", "cerebral", "cerebell", "cochlear", "oliv", "pyramid", "thalam", "pons", "corpus callosum"],
    defaultOrientation: "left",
    linkedTopic: "Neuroanatomy",
  },
  upper_limb_plexus: {
    key: "upper_limb_plexus",
    label: "Upper Limb & Brachial Plexus (Z-Anatomy)",
    description: "Brachial plexus, median/ulnar/radial nerves, axillary/brachial vessels, musculature & osteology.",
    recommendedAssetKeys: ["z_anatomy_skeleton", "z_anatomy_nervous", "z_anatomy_cardiovascular", "z_anatomy_insertions", "z_anatomy_regions"],
    defaultActiveLayers: ["z_anatomy_skeleton", "z_anatomy_nervous", "z_anatomy_cardiovascular"],
    focusKeywords: ["humerus", "radius", "ulna", "clavicle", "scapula", "brachial", "median", "ulnar", "radial", "axillary", "biceps"],
    defaultOrientation: "anterior",
    linkedTopic: "Upper Limb",
  },
  kidney_nephron: {
    key: "kidney_nephron",
    label: "Abdominal Viscera & Renal System (Z-Anatomy)",
    description: "Kidneys, ureters, abdominal aorta, GI tract, liver, spleen, omenta & mesentery.",
    recommendedAssetKeys: ["z_anatomy_organs", "z_anatomy_cardiovascular", "z_anatomy_skeleton"],
    defaultActiveLayers: ["z_anatomy_organs", "z_anatomy_cardiovascular"],
    focusKeywords: ["kidney", "renal", "ureter", "stomach", "liver", "colon", "omentum", "spleen", "pancreas"],
    defaultOrientation: "anterior",
    linkedTopic: "Abdomen & Renal",
  },
  lower_limb: {
    key: "lower_limb",
    label: "Lower Limb, Joints & Vessels (Z-Anatomy)",
    description: "Pelvic/femoral osteology, knee/ankle ligaments, femoral/popliteal vessels & surface compartments.",
    recommendedAssetKeys: ["z_anatomy_skeleton", "z_anatomy_joints", "z_anatomy_cardiovascular", "z_anatomy_regions"],
    defaultActiveLayers: ["z_anatomy_skeleton", "z_anatomy_joints", "z_anatomy_cardiovascular"],
    focusKeywords: ["femur", "tibia", "fibula", "patella", "tibiofibular", "cruciate", "femoral", "popliteal", "gluteal", "metatarsal"],
    defaultOrientation: "anterior",
    linkedTopic: "Lower Limb",
  },
  skeletal_full: {
    key: "skeletal_full",
    label: "Full Skeleton & Articulations (Z-Anatomy)",
    description: "Complete human skeletal architecture, auditory ossicles, vertebral column, thoracic cage & ligaments.",
    recommendedAssetKeys: ["z_anatomy_skeleton", "z_anatomy_joints", "z_anatomy_insertions"],
    defaultActiveLayers: ["z_anatomy_skeleton"],
    focusKeywords: ["cranium", "vertebra", "rib", "sternum", "femur", "humerus", "malleus", "incus"],
    defaultOrientation: "anterior",
    linkedTopic: "Skeletal System",
  },
  multi_layer_atlas: {
    key: "multi_layer_atlas",
    label: "Progressive Dissection Atlas (Z-Anatomy)",
    description: "Full multi-layer human dissection from superficial regions & muscles down to vessels, viscera, nerves & bone.",
    recommendedAssetKeys: [
      "z_anatomy_regions",
      "z_anatomy_insertions",
      "z_anatomy_cardiovascular",
      "z_anatomy_organs",
      "z_anatomy_nervous",
      "z_anatomy_joints",
      "z_anatomy_skeleton",
      "z_anatomy_muscles",
    ],
    defaultActiveLayers: ["z_anatomy_skeleton", "z_anatomy_organs", "z_anatomy_cardiovascular"],
    focusKeywords: [],
    defaultOrientation: "anterior",
    linkedTopic: "Full Body Dissection",
  },
};

export function resolveAnatomyPreset(modelKey?: string | null): AnatomicalPresetSpec {
  if (!modelKey) return ANATOMICAL_ATLAS_PRESETS.heart;
  if (ANATOMICAL_ATLAS_PRESETS[modelKey]) return ANATOMICAL_ATLAS_PRESETS[modelKey];
  const k = modelKey.toLowerCase();
  if (k.includes("brain") || k.includes("neuro")) return ANATOMICAL_ATLAS_PRESETS.brain;
  if (k.includes("lung") || k.includes("respir")) return ANATOMICAL_ATLAS_PRESETS.thorax_lungs;
  if (k.includes("upper") || k.includes("plexus") || k.includes("arm")) return ANATOMICAL_ATLAS_PRESETS.upper_limb_plexus;
  if (k.includes("lower") || k.includes("leg") || k.includes("femoral")) return ANATOMICAL_ATLAS_PRESETS.lower_limb;
  if (k.includes("kidney") || k.includes("abdom") || k.includes("viscer")) return ANATOMICAL_ATLAS_PRESETS.kidney_nephron;
  if (k.includes("skelet") || k.includes("bone")) return ANATOMICAL_ATLAS_PRESETS.skeletal_full;
  if (k.includes("dissect") || k.includes("full") || k.includes("atlas")) return ANATOMICAL_ATLAS_PRESETS.multi_layer_atlas;
  return ANATOMICAL_ATLAS_PRESETS.heart;
}

export const FALLBACK_ANATOMY_ASSETS: ClinicalAnatomyAsset[] = [
  {
    id: "local-z-cardio",
    asset_key: "z_anatomy_cardiovascular",
    name: "Z-Anatomy: Cardiovascular System",
    anatomical_system: "cardiovascular",
    anatomical_region: "whole_body",
    description: "Heart, coronary arteries, aortic arch, great vessels, systemic arterial trees and venous tributaries.",
    glb_url: "https://huggingface.co/datasets/suhailmalik/kitabux-anatomy-3d/resolve/main/cardiovascular.glb",
    fallback_glb_urls: [],
    file_size_bytes: 5826368,
    mesh_count: 443,
    layer_order: 4,
    layer_name: "Cardiovascular Vessels & Heart",
    camera_target: [0, 1.15, 0],
    camera_position: [0, 1.25, 0.95],
    structure_keywords: ["heart", "coronary", "aorta", "vena cava", "carotid"],
    supported_features: { rotate: true, zoom: true, pan: true, select: true, hide: true, isolate: true, transparency: true, dissection: true, xray: true },
    source_name: "Z-Anatomy (derived from BodyParts3D © DBCLS)",
    source_url: "https://github.com/Z-Anatomy/Models-of-human-anatomy",
    license_name: "CC BY-SA 4.0",
    license_url: "https://creativecommons.org/licenses/by-sa/4.0/",
    attribution_text: "Z-Anatomy — The libre 3D atlas of anatomy (CC BY-SA 4.0), based on BodyParts3D © DBCLS.",
    availability_status: "available",
    is_active: true,
  },
  {
    id: "local-z-organs",
    asset_key: "z_anatomy_organs",
    name: "Z-Anatomy: Visceral Organs & Peritoneum",
    anatomical_system: "visceral",
    anatomical_region: "abdomen",
    description: "Thoracic, abdominal and pelvic viscera, omenta, mesentery, GI tract, kidneys and lungs.",
    glb_url: "https://huggingface.co/datasets/suhailmalik/kitabux-anatomy-3d/resolve/main/organs.glb",
    fallback_glb_urls: [],
    file_size_bytes: 841008,
    mesh_count: 104,
    layer_order: 5,
    layer_name: "Internal Viscera",
    camera_target: [0, 1.08, 0],
    camera_position: [0, 1.15, 0.85],
    structure_keywords: ["stomach", "liver", "colon", "omentum", "kidney", "lung"],
    supported_features: { rotate: true, zoom: true, pan: true, select: true, hide: true, isolate: true, transparency: true, dissection: true, xray: true },
    source_name: "Z-Anatomy (derived from BodyParts3D © DBCLS)",
    source_url: "https://github.com/Z-Anatomy/Models-of-human-anatomy",
    license_name: "CC BY-SA 4.0",
    license_url: "https://creativecommons.org/licenses/by-sa/4.0/",
    attribution_text: "Z-Anatomy — The libre 3D atlas of anatomy (CC BY-SA 4.0), based on BodyParts3D © DBCLS.",
    availability_status: "available",
    is_active: true,
  },
  {
    id: "local-z-skeleton",
    asset_key: "z_anatomy_skeleton",
    name: "Z-Anatomy: Human Skeleton",
    anatomical_system: "skeletal",
    anatomical_region: "whole_body",
    description: "Cranium, auditory ossicles, vertebral column, thoracic cage, girdles, upper and lower limb bones.",
    glb_url: "https://huggingface.co/datasets/suhailmalik/kitabux-anatomy-3d/resolve/main/skeleton.glb",
    fallback_glb_urls: [],
    file_size_bytes: 7751484,
    mesh_count: 160,
    layer_order: 8,
    layer_name: "Deepest Layer: Bones",
    camera_target: [0, 0.95, 0],
    camera_position: [0, 1.05, 1.85],
    structure_keywords: ["cranium", "clavicle", "humerus", "femur", "vertebra"],
    supported_features: { rotate: true, zoom: true, pan: true, select: true, hide: true, isolate: true, transparency: true, dissection: true, xray: true },
    source_name: "Z-Anatomy (derived from BodyParts3D © DBCLS)",
    source_url: "https://github.com/Z-Anatomy/Models-of-human-anatomy",
    license_name: "CC BY-SA 4.0",
    license_url: "https://creativecommons.org/licenses/by-sa/4.0/",
    attribution_text: "Z-Anatomy — The libre 3D atlas of anatomy (CC BY-SA 4.0), based on BodyParts3D © DBCLS.",
    availability_status: "available",
    is_active: true,
  },
  {
    id: "local-z-nervous",
    asset_key: "z_anatomy_nervous",
    name: "Z-Anatomy: Nervous System & Brain",
    anatomical_system: "nervous",
    anatomical_region: "head_neck",
    description: "Brain, brainstem nuclei, ventricles, spinal cord, plexuses, cranial and peripheral nerves.",
    glb_url: "https://huggingface.co/datasets/suhailmalik/kitabux-anatomy-3d/resolve/main/nervous.glb",
    fallback_glb_urls: [],
    file_size_bytes: 3159880,
    mesh_count: 319,
    layer_order: 6,
    layer_name: "Central & Peripheral Nerves",
    camera_target: [0, 1.25, 0],
    camera_position: [0, 1.35, 1.15],
    structure_keywords: ["brain", "medulla", "ventricle", "brachial plexus", "median nerve"],
    supported_features: { rotate: true, zoom: true, pan: true, select: true, hide: true, isolate: true, transparency: true, dissection: true, xray: true },
    source_name: "Z-Anatomy (Brain for Blender CC BY-SA 3.0; Univ. Dundee CC BY 4.0)",
    source_url: "https://github.com/Z-Anatomy/Models-of-human-anatomy",
    license_name: "CC BY-SA 4.0",
    license_url: "https://creativecommons.org/licenses/by-sa/4.0/",
    attribution_text: "Z-Anatomy (CC BY-SA 4.0) incorporating Brain for Blender (Anderson M. Winkler, CC BY-SA 3.0) & Cranial Nerves (Univ. of Dundee, CC BY 4.0).",
    availability_status: "available",
    is_active: true,
  },
  {
    id: "local-z-joints",
    asset_key: "z_anatomy_joints",
    name: "Z-Anatomy: Joints & Ligaments",
    anatomical_system: "joints",
    anatomical_region: "whole_body",
    description: "Articular capsules, cruciate and collateral ligaments, interosseous membranes and symphyses.",
    glb_url: "https://huggingface.co/datasets/suhailmalik/kitabux-anatomy-3d/resolve/main/joints.glb",
    fallback_glb_urls: [],
    file_size_bytes: 2954820,
    mesh_count: 234,
    layer_order: 7,
    layer_name: "Articulations & Ligaments",
    camera_target: [0, 0.9, 0],
    camera_position: [0, 1.0, 1.5],
    structure_keywords: ["ligament", "capsule", "meniscus", "interosseous membrane"],
    supported_features: { rotate: true, zoom: true, pan: true, select: true, hide: true, isolate: true, transparency: true, dissection: true, xray: true },
    source_name: "Z-Anatomy (derived from BodyParts3D © DBCLS)",
    source_url: "https://github.com/Z-Anatomy/Models-of-human-anatomy",
    license_name: "CC BY-SA 4.0",
    license_url: "https://creativecommons.org/licenses/by-sa/4.0/",
    attribution_text: "Z-Anatomy — The libre 3D atlas of anatomy (CC BY-SA 4.0), based on BodyParts3D © DBCLS.",
    availability_status: "available",
    is_active: true,
  },
  {
    id: "local-z-lymphoid",
    asset_key: "z_anatomy_lymphoid",
    name: "Z-Anatomy: Lymphatic System",
    anatomical_system: "lymphoid",
    anatomical_region: "whole_body",
    description: "Thymus, thoracic duct, aortic, axillary and inguinal lymph node chains.",
    glb_url: "https://huggingface.co/datasets/suhailmalik/kitabux-anatomy-3d/resolve/main/lymphoid.glb",
    fallback_glb_urls: [],
    file_size_bytes: 2323136,
    mesh_count: 106,
    layer_order: 4,
    layer_name: "Lymphatics & Nodes",
    camera_target: [0, 1.15, 0],
    camera_position: [0, 1.2, 1.1],
    structure_keywords: ["thymus", "lymph node", "thoracic duct"],
    supported_features: { rotate: true, zoom: true, pan: true, select: true, hide: true, isolate: true, transparency: true, dissection: true, xray: true },
    source_name: "Z-Anatomy (derived from BodyParts3D © DBCLS)",
    source_url: "https://github.com/Z-Anatomy/Models-of-human-anatomy",
    license_name: "CC BY-SA 4.0",
    license_url: "https://creativecommons.org/licenses/by-sa/4.0/",
    attribution_text: "Z-Anatomy — The libre 3D atlas of anatomy (CC BY-SA 4.0), based on BodyParts3D © DBCLS.",
    availability_status: "available",
    is_active: true,
  },
  {
    id: "local-z-insertions",
    asset_key: "z_anatomy_insertions",
    name: "Z-Anatomy: Muscle Origins & Insertions",
    anatomical_system: "insertions",
    anatomical_region: "whole_body",
    description: "Bony origin (.o) and insertion (.e) attachment footprints across skeletal anatomy.",
    glb_url: "https://huggingface.co/datasets/suhailmalik/kitabux-anatomy-3d/resolve/main/muscular_insertions.glb",
    fallback_glb_urls: [],
    file_size_bytes: 1498956,
    mesh_count: 364,
    layer_order: 3,
    layer_name: "Muscle Attachments",
    camera_target: [0, 0.95, 0],
    camera_position: [0, 1.05, 1.7],
    structure_keywords: ["origin", "insertion", "biceps", "deltoid"],
    supported_features: { rotate: true, zoom: true, pan: true, select: true, hide: true, isolate: true, transparency: true, dissection: true, xray: true },
    source_name: "Z-Anatomy (derived from BodyParts3D © DBCLS)",
    source_url: "https://github.com/Z-Anatomy/Models-of-human-anatomy",
    license_name: "CC BY-SA 4.0",
    license_url: "https://creativecommons.org/licenses/by-sa/4.0/",
    attribution_text: "Z-Anatomy — The libre 3D atlas of anatomy (CC BY-SA 4.0), based on BodyParts3D © DBCLS.",
    availability_status: "available",
    is_active: true,
  },
  {
    id: "local-z-regions",
    asset_key: "z_anatomy_regions",
    name: "Z-Anatomy: Surface Regions & Integument",
    anatomical_system: "regions",
    anatomical_region: "whole_body",
    description: "Surface anatomical compartments, landmarks and regions for progressive superficial dissection.",
    glb_url: "https://huggingface.co/datasets/suhailmalik/kitabux-anatomy-3d/resolve/main/regions.glb",
    fallback_glb_urls: [],
    file_size_bytes: 404392,
    mesh_count: 129,
    layer_order: 1,
    layer_name: "Superficial Layer: Surface & Regions",
    camera_target: [0, 0.95, 0],
    camera_position: [0, 1.05, 1.8],
    structure_keywords: ["epigastric", "femoral triangle", "cubital"],
    supported_features: { rotate: true, zoom: true, pan: true, select: true, hide: true, isolate: true, transparency: true, dissection: true, xray: true },
    source_name: "Z-Anatomy (derived from BodyParts3D © DBCLS)",
    source_url: "https://github.com/Z-Anatomy/Models-of-human-anatomy",
    license_name: "CC BY-SA 4.0",
    license_url: "https://creativecommons.org/licenses/by-sa/4.0/",
    attribution_text: "Z-Anatomy — The libre 3D atlas of anatomy (CC BY-SA 4.0), based on BodyParts3D © DBCLS.",
    availability_status: "available",
    is_active: true,
  },
  {
    id: "local-z-muscles",
    asset_key: "z_anatomy_muscles",
    name: "Z-Anatomy: Full Muscular System (High Detail)",
    anatomical_system: "muscular",
    anatomical_region: "whole_body",
    description: "Full superficial and deep skeletal musculature (22.4 MB high-detail GLB, loaded on demand).",
    glb_url: "https://huggingface.co/datasets/suhailmalik/kitabux-anatomy-3d/resolve/main/full_muscles.glb",
    fallback_glb_urls: [],
    file_size_bytes: 22388736,
    mesh_count: null,
    layer_order: 2,
    layer_name: "Superficial & Deep Muscles",
    camera_target: [0, 0.95, 0],
    camera_position: [0, 1.05, 1.8],
    structure_keywords: ["biceps", "triceps", "deltoid", "pectoralis", "quadriceps"],
    supported_features: { rotate: true, zoom: true, pan: true, select: true, hide: true, isolate: true, transparency: true, dissection: true, xray: true },
    source_name: "Z-Anatomy (derived from BodyParts3D © DBCLS)",
    source_url: "https://github.com/Z-Anatomy/Models-of-human-anatomy",
    license_name: "CC BY-SA 4.0",
    license_url: "https://creativecommons.org/licenses/by-sa/4.0/",
    attribution_text: "Z-Anatomy — The libre 3D atlas of anatomy (CC BY-SA 4.0), based on BodyParts3D © DBCLS.",
    availability_status: "available",
    is_active: true,
  },
];

// Shared singleton loader + in-memory cache so navigating across Anatomy Lab & Steeplechase avoids re-downloading GLBs
const glbCache = new Map<string, GLTF>();
const inFlightLoads = new Map<string, Promise<GLTF>>();

let sharedLoader: GLTFLoader | null = null;
function getGltfLoader(): GLTFLoader {
  if (!sharedLoader) {
    const loader = new GLTFLoader();
    const dracoLoader = new DRACOLoader();
    dracoLoader.setDecoderPath("/draco/gltf/");
    loader.setDRACOLoader(dracoLoader);
    if (MeshoptDecoder) {
      loader.setMeshoptDecoder(MeshoptDecoder);
    }
    sharedLoader = loader;
  }
  return sharedLoader;
}

export async function fetchAnatomyAssetCatalog(): Promise<ClinicalAnatomyAsset[]> {
  try {
    const { data, error } = await supabase
      .from("clinical_anatomy_assets")
      .select("*")
      .eq("is_active", true)
      .order("layer_order", { ascending: true });
    if (error || !data || data.length === 0) {
      return FALLBACK_ANATOMY_ASSETS;
    }
    return data as unknown as ClinicalAnatomyAsset[];
  } catch {
    return FALLBACK_ANATOMY_ASSETS;
  }
}

export function loadZAnatomyGlb(
  asset: ClinicalAnatomyAsset,
  onProgress?: (fraction: number) => void
): Promise<GLTF> {
  const existing = glbCache.get(asset.asset_key);
  if (existing) {
    onProgress?.(1);
    return Promise.resolve(existing);
  }
  const pending = inFlightLoads.get(asset.asset_key);
  if (pending) {
    return pending;
  }

  const loader = getGltfLoader();
  const promise = new Promise<GLTF>((resolve, reject) => {
    loader.load(
      asset.glb_url,
      (gltf) => {
        glbCache.set(asset.asset_key, gltf);
        inFlightLoads.delete(asset.asset_key);
        onProgress?.(1);
        resolve(gltf);
      },
      (evt) => {
        const total = evt.total || asset.file_size_bytes || 0;
        if (total > 0) {
          onProgress?.(Math.min(0.99, evt.loaded / total));
        }
      },
      (err) => {
        inFlightLoads.delete(asset.asset_key);
        reject(err instanceof Error ? err : new Error(String(err)));
      }
    );
  });

  inFlightLoads.set(asset.asset_key, promise);
  return promise;
}

export function isZAnatomyAssetCached(assetKey: string): boolean {
  return glbCache.has(assetKey);
}

export function cleanZAnatomyStructureName(rawName: string): {
  displayName: string;
  side: "left" | "right" | "midline";
} {
  let clean = rawName
    .replace(/^\((.+)\)\.(o|e|el|er|ol|or|o\d+l?|e\d+l?)$/i, "$1 (Attachment)")
    .replace(/\.(el|ol|o\d*l)$/i, " (Left Attachment)")
    .replace(/\.(er|or|o\d*r)$/i, " (Right Attachment)")
    .replace(/_+0\d+$/, "")
    .replace(/\.00\d+$/, "")
    .trim();

  let side: "left" | "right" | "midline" = "midline";
  if (/\.l$/i.test(clean) || /_l$/i.test(clean) || /\bleft\b/i.test(clean)) {
    side = "left";
    clean = clean.replace(/\.(l)$/i, "").replace(/_(l)$/i, "");
  } else if (/\.r$/i.test(clean) || /_r$/i.test(clean) || /\bright\b/i.test(clean)) {
    side = "right";
    clean = clean.replace(/\.(r)$/i, "").replace(/_(r)$/i, "");
  }
  clean = clean.replace(/\.t$/i, "").replace(/_/g, " ").replace(/\s+/g, " ").trim();
  if (side === "left" && !/\bleft\b/i.test(clean)) clean = `${clean} (Left)`;
  if (side === "right" && !/\bright\b/i.test(clean)) clean = `${clean} (Right)`;

  return { displayName: clean || rawName, side };
}

export function inferAnatomicalRegionTag(name: string): string {
  const n = name.toLowerCase();
  if (/(coronary|heart|atrium|ventricle|pericard|aorta|thoracic|rib|sternum|lung|bronch|pleura|mediastin|trachea)/.test(n)) {
    return "Thorax";
  }
  if (/(stomach|liver|hepatic|colon|cecum|appendix|ileum|jejunum|duoden|spleen|pancreas|kidney|renal|omentum|mesocolon|epigastric)/.test(n)) {
    return "Abdomen & Pelvis";
  }
  if (/(cranium|skull|mandible|maxilla|zygomat|tempor|occipital|parietal|frontal|brain|medulla|pons|cerebel|cochlear|malleus|incus|stapes|trigeminal|facial nerve|carotid)/.test(n)) {
    return "Head & Neuroanatomy";
  }
  if (/(humerus|radius|ulna|clavicle|scapula|brachial|biceps|triceps|deltoid|subscapular|cubital|carpal|metacarpal|median nerve|ulnar nerve)/.test(n)) {
    return "Upper Limb";
  }
  if (/(femur|tibia|fibula|patella|calcane|talus|tarsal|metatarsal|gluteal|popliteal|femoral|sciatic|tibiofibular|fibularis|hallucis)/.test(n)) {
    return "Lower Limb";
  }
  if (/(vertebra|atlas|axis|sacrum|coccyx|spinal cord)/.test(n)) {
    return "Vertebral & Axial";
  }
  return "Systemic Anatomy";
}

// Anatomical clinical reference cards enriched for high-yield medical structures
export interface ClinicalStructureDetail {
  clinicalNote: string;
  bloodSupply?: string;
  innervation?: string;
  attachmentsOrRelations?: string;
}

const HIGH_YIELD_DETAILS: Array<{ pattern: RegExp; detail: ClinicalStructureDetail }> = [
  {
    pattern: /anterior interventricular|left anterior descending/i,
    detail: {
      clinicalNote: "Supplies anterior wall of both ventricles and anterior 2/3 of the interventricular septum. Most frequent site of coronary occlusion ('widowmaker').",
      bloodSupply: "Arises from Left Coronary Artery (LCA)",
      innervation: "Cardiac autonomic plexus (T1–T4 sympathetic, CN X parasympathetic)",
      attachmentsOrRelations: "Runs in the anterior interventricular sulcus alongside the great cardiac vein.",
    },
  },
  {
    pattern: /circumflex artery/i,
    detail: {
      clinicalNote: "Winds around the left border of the heart to supply the posterolateral left ventricle.",
      bloodSupply: "Terminal branch of Left Coronary Artery (LCA)",
      attachmentsOrRelations: "Travels in the left atrioventricular (coronary) sulcus.",
    },
  },
  {
    pattern: /right coronary artery/i,
    detail: {
      clinicalNote: "Supplies the right atrium, right ventricle, SA node (~60%), and AV node (~80% right-dominant hearts).",
      bloodSupply: "Arises from the right (anterior) aortic sinus",
      attachmentsOrRelations: "Courses through the right coronary sulcus toward the posterior interventricular groove.",
    },
  },
  {
    pattern: /coronary sinus/i,
    detail: {
      clinicalNote: "Primary venous drainage channel of the myocardium emptying directly into the smooth-walled posterior right atrium.",
      attachmentsOrRelations: "Located in the posterior atrioventricular groove between left atrium and ventricle.",
    },
  },
  {
    pattern: /aorta|aortic arch/i,
    detail: {
      clinicalNote: "Main systemic arterial trunk giving off brachiocephalic trunk, left common carotid, and left subclavian arteries.",
      attachmentsOrRelations: "Arch passes superior to the left main bronchus and pulmonary bifurcation; ligamentum arteriosum attaches inferiorly.",
    },
  },
  {
    pattern: /superior vena cava/i,
    detail: {
      clinicalNote: "Formed by union of right and left brachiocephalic veins behind the right 1st costal cartilage; drains head, neck and upper limbs.",
      attachmentsOrRelations: "Receives azygos vein posteriorly before entering the superior right atrium.",
    },
  },
  {
    pattern: /greater omentum/i,
    detail: {
      clinicalNote: "Four-layered peritoneal apron hanging from greater curvature of stomach; known as the 'policeman of the abdomen' for sealing perforations.",
      bloodSupply: "Right and left gastro-omental (gastroepiploic) arcades",
    },
  },
  {
    pattern: /ascending colon|descending colon|sigmoid colon/i,
    detail: {
      clinicalNote: "Large intestinal segment featuring taeniae coli, haustra, and epiploic appendages.",
      bloodSupply: "SMA (ascending/proximal 2/3 transverse) vs IMA (distal 1/3 transverse/descending/sigmoid)",
      innervation: "Vagus nerve (foregut/midgut) vs Pelvic splanchnic S2–S4 (hindgut)",
    },
  },
  {
    pattern: /medulla oblongata/i,
    detail: {
      clinicalNote: "Caudal brainstem hosting corticospinal pyramids, olives, respiratory/vasomotor centres, and nuclei of CN IX–XII.",
      bloodSupply: "Vertebral, anterior spinal, and posterior inferior cerebellar (PICA) arteries",
    },
  },
  {
    pattern: /biceps brachii/i,
    detail: {
      clinicalNote: "Powerful forearm supinator (especially when elbow is flexed) and elbow flexor; tested via C5–C6 biceps reflex.",
      bloodSupply: "Brachial artery muscular branches",
      innervation: "Musculocutaneous nerve (C5, C6)",
      attachmentsOrRelations: "Short head: coracoid process; Long head: supraglenoid tubercle -> radial tuberosity & bicipital aponeurosis.",
    },
  },
  {
    pattern: /brachial plexus|median nerve|ulnar nerve|radial nerve/i,
    detail: {
      clinicalNote: "Major upper limb nerve pathway arising from C5–T1 ventral rami; essential for sensory/motor lesion localisation.",
      bloodSupply: "Subclavian / axillary / brachial vasa nervorum",
    },
  },
  {
    pattern: /tibiofibular|interosseous membrane/i,
    detail: {
      clinicalNote: "Syndesmotic fibrous stabiliser transmitting weight-bearing forces and separating anterior/posterior crural compartments.",
      bloodSupply: "Anterior tibial & fibular (peroneal) arterial perforators",
    },
  },
];

export function resolveStructureClinicalDetails(
  rawName: string,
  system: string,
  regionTag: string,
  layerName: string
): ClinicalStructureDetail {
  const found = HIGH_YIELD_DETAILS.find((entry) => entry.pattern.test(rawName));
  if (found) {
    return found.detail;
  }
  const clean = cleanZAnatomyStructureName(rawName).displayName;
  const isAttachment = /\((Left|Right)?\s*Attachment\)|\.el|\.er|\.ol|\.or/i.test(rawName);
  if (isAttachment) {
    return {
      clinicalNote: `Anatomical muscle attachment footprint (${clean}) mapped from Z-Anatomy skeletal origin/insertion surfaces within ${regionTag}.`,
      attachmentsOrRelations: `Surface patch representing bony attachment zone (${layerName}).`,
    };
  }
  return {
    clinicalNote: `Verified Z-Anatomy structure "${clean}" belonging to the ${system} system (${layerName}) in the ${regionTag} region.`,
    attachmentsOrRelations: `Inspect surrounding structures by toggling transparency or progressive dissection layers in the viewer controls.`,
  };
}
