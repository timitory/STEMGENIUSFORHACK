import { supabase } from "@/integrations/supabase/client";
import type {
  AiImageAnalysisDraft,
  ClinicalImageAsset,
  ClinicalImageLicenseType,
  ClinicalImageModality,
  ClinicalImageSourceType,
  ClinicalImageVisibility,
  ClinicalStationMedia,
  ImageCropRect,
  ImagePinAnnotation,
  StationSubAnswer,
  StationSubQuestion,
} from "@/types/clinicalLab";

export interface ProcessedImageResult {
  fullBlob: Blob;
  thumbBlob: Blob;
  width: number;
  height: number;
  mimeType: string;
  previewDataUrl: string;
}

export interface UniversityLibraryImageCandidate {
  id: string;
  sourceTable: "past_questions" | "past_question_collections" | "books";
  title: string;
  subject: string;
  topic?: string | null;
  imageUrl: string;
  attribution?: string | null;
}

const signedUrlCache = new Map<string, { url: string; expiresAt: number }>();

/**
 * Re-encodes any uploaded or captured image via an offscreen canvas so all
 * EXIF / GPS / camera device metadata is deterministically stripped client-side,
 * while generating a lightweight thumbnail without degrading the primary canvas export.
 */
export async function stripImageMetadataAndCreateThumbnail(
  file: File | Blob,
  preferredMime: "image/jpeg" | "image/png" | "image/webp" = "image/jpeg"
): Promise<ProcessedImageResult> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Could not decode selected image file."));
      el.src = objectUrl;
    });

    const width = img.naturalWidth || img.width || 800;
    const height = img.naturalHeight || img.height || 600;

    // Preserve up to 2400px longest side for histology/specimen sharpness while stripping all EXIF chunks
    const maxEdge = 2400;
    const scale = Math.min(1, maxEdge / Math.max(width, height));
    const targetW = Math.max(1, Math.round(width * scale));
    const targetH = Math.max(1, Math.round(height * scale));

    const canvas = document.createElement("canvas");
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas 2D context unavailable.");
    ctx.drawImage(img, 0, 0, targetW, targetH);

    const outMime = preferredMime === "image/png" ? "image/png" : "image/jpeg";
    const fullBlob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error("Failed to encode image."))),
        outMime,
        0.92
      );
    });

    const thumbScale = Math.min(1, 480 / Math.max(targetW, targetH));
    const thumbCanvas = document.createElement("canvas");
    thumbCanvas.width = Math.max(1, Math.round(targetW * thumbScale));
    thumbCanvas.height = Math.max(1, Math.round(targetH * thumbScale));
    const tCtx = thumbCanvas.getContext("2d");
    if (tCtx) {
      tCtx.drawImage(img, 0, 0, thumbCanvas.width, thumbCanvas.height);
    }
    const thumbBlob = await new Promise<Blob>((resolve) => {
      thumbCanvas.toBlob((b) => resolve(b || fullBlob), "image/jpeg", 0.78);
    });

    return {
      fullBlob,
      thumbBlob,
      width: targetW,
      height: targetH,
      mimeType: outMime,
      previewDataUrl: canvas.toDataURL(outMime, 0.85),
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export async function resolveStorageSignedUrl(
  bucket: string,
  path?: string | null,
  fallbackPublicUrl?: string | null
): Promise<string | null> {
  if (!path) return fallbackPublicUrl || null;
  const cacheKey = `${bucket}:${path}`;
  const cached = signedUrlCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now() + 60_000) {
    return cached.url;
  }

  const { data, error } = await supabase.storage.from(bucket).createSignedUrl(path, 3600);
  if (!error && data?.signedUrl) {
    signedUrlCache.set(cacheKey, {
      url: data.signedUrl,
      expiresAt: Date.now() + 3500_000,
    });
    return data.signedUrl;
  }
  return fallbackPublicUrl || null;
}

export async function resolveStationMediaUrl(media: ClinicalStationMedia): Promise<string | null> {
  if (media.storage_path) {
    const signed = await resolveStorageSignedUrl("clinical-lab-media", media.storage_path, media.public_url);
    if (signed) return signed;
  }
  return media.public_url || null;
}

export interface CreateClinicalImageAssetInput {
  file?: File | Blob;
  processed?: ProcessedImageResult;
  externalUrl?: string | null;
  sourceType: ClinicalImageSourceType;
  title: string;
  description?: string;
  modality: ClinicalImageModality;
  anatomicalRegion: string;
  anatomicalTopic?: string;
  linkedModelKey?: string;
  copyrightOwner?: string;
  licenseType: ClinicalImageLicenseType;
  attributionText?: string;
  intendedUse: ClinicalImageAsset["intended_use"];
  redistributionPermitted: boolean;
  privacyConfirmed: boolean;
  visibility: ClinicalImageVisibility;
  annotations?: ImagePinAnnotation[];
  isLabelled?: boolean;
}

export async function uploadClinicalImageAsset(
  input: CreateClinicalImageAssetInput
): Promise<ClinicalImageAsset> {
  const {
    data: { user },
    error: authErr,
  } = await supabase.auth.getUser();
  if (authErr || !user) {
    throw new Error("Please sign in before uploading anatomical or clinical images.");
  }

  let storagePath: string | null = null;
  let thumbnailPath: string | null = null;
  let width: number | null = null;
  let height: number | null = null;
  let mimeType: string | null = null;
  let fileSize: number | null = null;
  let metadataStripped = false;

  if (input.file || input.processed) {
    const processed =
      input.processed ||
      (await stripImageMetadataAndCreateThumbnail(input.file as File | Blob));
    const ext = processed.mimeType === "image/png" ? "png" : "jpg";
    const assetUuid = crypto.randomUUID();
    storagePath = `user-images/${user.id}/${assetUuid}.${ext}`;
    thumbnailPath = `user-images/${user.id}/${assetUuid}_thumb.jpg`;

    const { error: upErr } = await supabase.storage
      .from("clinical-lab-media")
      .upload(storagePath, processed.fullBlob, {
        contentType: processed.mimeType,
        upsert: false,
      });
    if (upErr) throw upErr;

    await supabase.storage
      .from("clinical-lab-media")
      .upload(thumbnailPath, processed.thumbBlob, {
        contentType: "image/jpeg",
        upsert: false,
      });

    width = processed.width;
    height = processed.height;
    mimeType = processed.mimeType;
    fileSize = processed.fullBlob.size;
    metadataStripped = true;
  }

  const isSharedSubmission =
    input.visibility === "shared_review" ||
    input.intendedUse === "shared_collection" ||
    input.intendedUse === "community_publication";

  const permissionStatus: ClinicalImageAsset["permission_status"] =
    input.licenseType === "private_study"
      ? "private_only"
      : ["cc_by_4", "cc_by_sa_4", "cc0_public_domain"].includes(input.licenseType)
        ? "open_license"
        : "permission_declared";

  const insertPayload = {
    title: input.title.trim(),
    description: input.description?.trim() || null,
    modality: input.modality,
    anatomical_region: input.anatomicalRegion || "Other",
    anatomical_topic: input.anatomicalTopic?.trim() || null,
    linked_model_key: input.linkedModelKey || null,
    source_type: input.sourceType,
    external_source_url: input.externalUrl || null,
    storage_bucket: "clinical-lab-media",
    storage_path: storagePath,
    thumbnail_path: thumbnailPath,
    mime_type: mimeType,
    width,
    height,
    file_size_bytes: fileSize,
    is_labelled: Boolean(input.isLabelled),
    annotations: input.annotations || [],
    copyright_owner: input.copyrightOwner?.trim() || null,
    license_type: input.licenseType,
    attribution_text: input.attributionText?.trim() || null,
    permission_status: permissionStatus,
    intended_use: input.intendedUse,
    redistribution_permitted: input.redistributionPermitted,
    privacy_confirmed: input.privacyConfirmed,
    metadata_stripped: metadataStripped,
    visibility: isSharedSubmission ? "shared_review" : input.visibility,
    approval_status: isSharedSubmission ? "pending_review" : "private",
    uploaded_by: user.id,
  };

  const { data, error } = await supabase
    .from("clinical_image_assets")
    .insert(insertPayload)
    .select("*")
    .single();
  if (error) throw error;

  const asset = data as unknown as ClinicalImageAsset;
  const signedUrl = await resolveStorageSignedUrl(
    asset.storage_bucket,
    asset.storage_path,
    asset.external_source_url
  );
  return {
    ...asset,
    signed_url: signedUrl,
    thumbnail_signed_url: await resolveStorageSignedUrl(
      asset.storage_bucket,
      asset.thumbnail_path,
      signedUrl
    ),
  };
}

export async function importExternalImageViaEdge(params: {
  url: string;
  title: string;
  modality: ClinicalImageModality;
  anatomicalRegion: string;
  anatomicalTopic?: string;
  linkedModelKey?: string;
  copyrightOwner?: string;
  licenseType: ClinicalImageLicenseType;
  attributionText?: string;
  intendedUse: ClinicalImageAsset["intended_use"];
  redistributionPermitted: boolean;
  privacyConfirmed: boolean;
  visibility: ClinicalImageVisibility;
}): Promise<ClinicalImageAsset> {
  const { data, error } = await supabase.functions.invoke("clinical-ai-examiner", {
    body: {
      action: "import_external_image",
      ...params,
    },
  });
  if (error) throw error;
  if (data?.error) throw new Error(String(data.error));
  const asset = data.asset as ClinicalImageAsset;
  return {
    ...asset,
    signed_url: await resolveStorageSignedUrl(
      asset.storage_bucket,
      asset.storage_path,
      asset.external_source_url
    ),
  };
}

export async function fetchAccessibleImageAssets(filters?: {
  linkedModelKey?: string;
  modality?: string;
  anatomicalRegion?: string;
  onlyMine?: boolean;
  pendingModerationOnly?: boolean;
}): Promise<ClinicalImageAsset[]> {
  let query = supabase
    .from("clinical_image_assets")
    .select("*")
    .order("created_at", { ascending: false })
    .limit(60);

  if (filters?.linkedModelKey) {
    query = query.eq("linked_model_key", filters.linkedModelKey);
  }
  if (filters?.modality && filters.modality !== "all") {
    query = query.eq("modality", filters.modality);
  }
  if (filters?.anatomicalRegion && filters.anatomicalRegion !== "all") {
    query = query.eq("anatomical_region", filters.anatomicalRegion);
  }
  if (filters?.pendingModerationOnly) {
    query = query.eq("approval_status", "pending_review");
  }
  if (filters?.onlyMine) {
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (user) query = query.eq("uploaded_by", user.id);
  }

  const { data, error } = await query;
  if (error) throw error;

  const rawAssets = (data || []) as unknown as ClinicalImageAsset[];
  return Promise.all(
    rawAssets.map(async (asset) => {
      const signedUrl = await resolveStorageSignedUrl(
        asset.storage_bucket || "clinical-lab-media",
        asset.storage_path,
        asset.external_source_url
      );
      const thumbUrl = await resolveStorageSignedUrl(
        asset.storage_bucket || "clinical-lab-media",
        asset.thumbnail_path,
        signedUrl
      );
      return {
        ...asset,
        signed_url: signedUrl,
        thumbnail_signed_url: thumbUrl,
      };
    })
  );
}

export async function updateImageAssetAnnotations(
  assetId: string,
  annotations: ImagePinAnnotation[],
  isLabelled: boolean
): Promise<void> {
  const { error } = await supabase
    .from("clinical_image_assets")
    .update({
      annotations,
      is_labelled: isLabelled,
      updated_at: new Date().toISOString(),
    })
    .eq("id", assetId);
  if (error) throw error;
}

export async function moderateClinicalImageAsset(
  assetId: string,
  decision: "approved" | "rejected",
  targetVisibility: "community_approved" | "institutional" | "private",
  notes?: string
): Promise<void> {
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const { error } = await supabase
    .from("clinical_image_assets")
    .update({
      approval_status: decision,
      visibility: decision === "approved" ? targetVisibility : "private",
      review_notes: notes || null,
      reviewed_by: user?.id || null,
      reviewed_at: new Date().toISOString(),
    })
    .eq("id", assetId);
  if (error) throw error;
}

export async function fetchUniversityLibraryImageCandidates(
  search?: string
): Promise<UniversityLibraryImageCandidate[]> {
  const results: UniversityLibraryImageCandidate[] = [];

  const q1 = supabase
    .from("past_questions")
    .select("id, subject, topic, question_text, diagram_url, source_attribution")
    .eq("is_published", true)
    .not("diagram_url", "is", null)
    .limit(20);
  const { data: pqRows } = await q1;
  (pqRows || []).forEach((r) => {
    if (r.diagram_url) {
      results.push({
        id: r.id,
        sourceTable: "past_questions",
        title: (r.topic || r.subject || "University Diagram").slice(0, 80),
        subject: r.subject || "Medical Sciences",
        topic: r.topic,
        imageUrl: r.diagram_url,
        attribution: r.source_attribution,
      });
    }
  });

  const q2 = supabase
    .from("past_question_collections")
    .select("id, title, subject, cover_image_url, attribution_info")
    .eq("is_published", true)
    .not("cover_image_url", "is", null)
    .limit(15);
  const { data: colRows } = await q2;
  (colRows || []).forEach((c) => {
    if (c.cover_image_url) {
      results.push({
        id: c.id,
        sourceTable: "past_question_collections",
        title: c.title,
        subject: c.subject || "University Collection",
        imageUrl: c.cover_image_url,
        attribution: c.attribution_info,
      });
    }
  });

  if (search && search.trim()) {
    const s = search.trim().toLowerCase();
    return results.filter(
      (item) =>
        item.title.toLowerCase().includes(s) ||
        item.subject.toLowerCase().includes(s) ||
        (item.topic || "").toLowerCase().includes(s)
    );
  }
  return results;
}

export async function analyzeClinicalImageWithAi(params: {
  imageAssetId?: string;
  imageUrl?: string | null;
  imageBase64?: string | null;
  mimeType?: string | null;
  subject?: string;
  topic?: string;
  modality?: ClinicalImageModality;
}): Promise<AiImageAnalysisDraft> {
  const { data, error } = await supabase.functions.invoke("clinical-ai-examiner", {
    body: {
      action: "analyze_clinical_image",
      ...params,
    },
  });
  if (error) throw error;
  if (data?.error) throw new Error(String(data.error));
  return data.analysis as AiImageAnalysisDraft;
}

export async function createPersonalImageSteeplechase(params: {
  imageAssetId: string;
  title: string;
  subject: string;
  topic: string;
  pins: ImagePinAnnotation[];
  subQuestions: StationSubQuestion[];
  subAnswers: StationSubAnswer[];
  cropRect?: ImageCropRect | null;
  durationSeconds?: number;
}) {
  const { data: stationId, error: sErr } = await supabase.rpc(
    "create_personal_image_steeplechase_station",
    {
      p_image_asset_id: params.imageAssetId,
      p_title: params.title,
      p_subject: params.subject,
      p_topic: params.topic,
      p_sub_questions: params.subQuestions,
      p_sub_answers: params.subAnswers,
      p_crop_rect: params.cropRect ?? null,
      p_pins: params.pins,
      p_duration_seconds: params.durationSeconds ?? 90,
    }
  );
  if (sErr) throw sErr;

  const { data: bundle, error: aErr } = await supabase.rpc(
    "start_personal_image_steeplechase",
    {
      p_station_ids: [stationId],
      p_station_seconds: params.durationSeconds ?? 90,
      p_title: params.title,
    }
  );
  if (aErr) throw aErr;
  return bundle;
}
