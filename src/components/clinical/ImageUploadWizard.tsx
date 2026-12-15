import { useEffect, useRef, useState } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Checkbox } from "@/components/ui/checkbox";
import { useToast } from "@/hooks/use-toast";
import {
  BookOpen,
  Camera,
  CheckCircle2,
  FolderOpen,
  Globe,
  ImagePlus,
  Loader2,
  ShieldCheck,
  Upload,
} from "lucide-react";
import {
  fetchUniversityLibraryImageCandidates,
  importExternalImageViaEdge,
  stripImageMetadataAndCreateThumbnail,
  uploadClinicalImageAsset,
  type ProcessedImageResult,
  type UniversityLibraryImageCandidate,
} from "@/lib/clinicalMediaService";
import type {
  ClinicalImageAsset,
  ClinicalImageLicenseType,
  ClinicalImageModality,
  ClinicalImageVisibility,
} from "@/types/clinicalLab";

const CLINICAL_IMAGE_MODALITIES: Array<{ value: ClinicalImageModality; label: string }> = [
  { value: "cadaveric_dissection", label: "Cadaveric Dissection Photograph" },
  { value: "specimen_photo", label: "Anatomical Specimen Photograph" },
  { value: "gross_anatomy", label: "Gross Anatomy Photograph" },
  { value: "histology", label: "Histology Photomicrograph" },
  { value: "pathology", label: "Pathology Specimen / Slide" },
  { value: "radiology_cxr", label: "Chest X-Ray (CXR)" },
  { value: "radiology_axr", label: "Abdominal X-Ray (AXR)" },
  { value: "radiology_ct", label: "CT Scan" },
  { value: "radiology_mri", label: "MRI Scan" },
  { value: "radiology_ultrasound", label: "Ultrasound" },
  { value: "ecg", label: "12-Lead ECG" },
  { value: "dermatology", label: "Dermatological Image" },
  { value: "ophthalmology", label: "Ophthalmological / Fundus Image" },
  { value: "clinical_photo", label: "Clinical Photograph" },
  { value: "lab_result", label: "Laboratory Report / Graph" },
  { value: "diagram", label: "Labelled / Unlabelled Diagram" },
];

const ANATOMICAL_REGIONS = [
  "Upper Limb",
  "Lower Limb",
  "Thorax",
  "Abdomen",
  "Pelvis & Perineum",
  "Head & Neck",
  "Neuroanatomy",
  "Cardiovascular",
  "Histology",
  "Pathology",
  "Systemic",
];

interface ImageUploadWizardProps {
  defaultLinkedModelKey?: string;
  defaultModality?: ClinicalImageModality;
  allowCommunitySubmission?: boolean;
  onAssetCreated: (asset: ClinicalImageAsset) => void;
  onCancel?: () => void;
}

export function ImageUploadWizard({
  defaultLinkedModelKey = "",
  defaultModality = "cadaveric_dissection",
  allowCommunitySubmission = true,
  onAssetCreated,
  onCancel,
}: ImageUploadWizardProps) {
  const { toast } = useToast();
  const [sourceTab, setSourceTab] = useState<"upload" | "camera" | "library" | "url">("upload");

  // Local file / camera captured processed state
  const [processedImage, setProcessedImage] = useState<ProcessedImageResult | null>(null);
  const [sourceType, setSourceType] = useState<ClinicalImageAsset["source_type"]>("file_upload");
  const [libraryItems, setLibraryItems] = useState<UniversityLibraryImageCandidate[]>([]);
  const [librarySearch, setLibrarySearch] = useState("");
  const [selectedLibraryItem, setSelectedLibraryItem] =
    useState<UniversityLibraryImageCandidate | null>(null);
  const [externalUrl, setExternalUrl] = useState("");

  // Camera live capture refs
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);

  // Governance & metadata fields
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [modality, setModality] = useState<ClinicalImageModality>(defaultModality);
  const [anatomicalRegion, setAnatomicalRegion] = useState("Thorax");
  const [anatomicalTopic, setAnatomicalTopic] = useState("");
  const [linkedModelKey, setLinkedModelKey] = useState(defaultLinkedModelKey);
  const [intendedUse, setIntendedUse] =
    useState<ClinicalImageAsset["intended_use"]>("personal_steeplechase");
  const [visibility, setVisibility] = useState<ClinicalImageVisibility>("private");
  const [licenseType, setLicenseType] = useState<ClinicalImageLicenseType>("private_study");
  const [copyrightOwner, setCopyrightOwner] = useState("");
  const [attributionText, setAttributionText] = useState("");
  const [redistributionPermitted, setRedistributionPermitted] = useState(false);
  const [privacyConfirmed, setPrivacyConfirmed] = useState(false);
  const [permissionConfirmed, setPermissionConfirmed] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraActive(false);
  };

  useEffect(() => {
    return () => stopCamera();
  }, []);

  useEffect(() => {
    if (sourceTab !== "library") return;
    let active = true;
    fetchUniversityLibraryImageCandidates(librarySearch)
      .then((rows) => {
        if (active) setLibraryItems(rows);
      })
      .catch(() => {
        if (active) setLibraryItems([]);
      });
    return () => {
      active = false;
    };
  }, [sourceTab, librarySearch]);

  const handleFileChange = async (file: File | undefined, isCameraFile = false) => {
    if (!file) return;
    if (!["image/jpeg", "image/png", "image/webp", "image/jpg"].includes(file.type)) {
      toast({
        title: "Unsupported format",
        description: "Please choose a JPG, PNG, or WebP image.",
        variant: "destructive",
      });
      return;
    }
    try {
      const processed = await stripImageMetadataAndCreateThumbnail(
        file,
        file.type === "image/png" ? "image/png" : "image/jpeg"
      );
      setProcessedImage(processed);
      setSourceType(isCameraFile ? "camera_capture" : "file_upload");
      if (!title.trim()) {
        setTitle(file.name.replace(/\.[^/.]+$/, "").replace(/[_-]+/g, " "));
      }
      toast({
        title: "Image prepared safely",
        description: `Stripped EXIF/device metadata (${processed.width}x${processed.height}px).`,
      });
    } catch (err) {
      toast({
        title: "Could not read image",
        description: err instanceof Error ? err.message : "Invalid image file",
        variant: "destructive",
      });
    }
  };

  const startLiveCamera = async () => {
    setCameraError(null);
    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraError("Live browser camera unavailable; use the mobile camera button below.");
        return;
      }
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "environment" },
        audio: false,
      });
      streamRef.current = stream;
      setCameraActive(true);
      setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.play().catch(() => {});
        }
      }, 60);
    } catch (err) {
      setCameraError(
        err instanceof Error
          ? `${err.message}. You can still use native camera/gallery selection.`
          : "Camera permission denied."
      );
    }
  };

  const captureFromVideo = async () => {
    const v = videoRef.current;
    if (!v) return;
    const canvas = document.createElement("canvas");
    canvas.width = v.videoWidth || 1280;
    canvas.height = v.videoHeight || 720;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.drawImage(v, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => resolve(b), "image/jpeg", 0.92)
    );
    stopCamera();
    if (!blob) return;
    const processed = await stripImageMetadataAndCreateThumbnail(blob, "image/jpeg");
    setProcessedImage(processed);
    setSourceType("camera_capture");
    if (!title.trim()) {
      setTitle(`Captured Specimen ${new Date().toLocaleTimeString()}`);
    }
  };

  const handleSave = async () => {
    if (!title.trim()) {
      toast({ title: "Enter an image title", variant: "destructive" });
      return;
    }
    if (!privacyConfirmed) {
      toast({
        title: "Confirm Patient Privacy Safeguard",
        description: "Confirm this image does not contain identifiable patient data (PHI).",
        variant: "destructive",
      });
      return;
    }
    if (visibility !== "private" && visibility !== "personal_practice" && !permissionConfirmed) {
      toast({
        title: "Permission & Copyright Declaration Required",
        description: "Confirm copyright/permission before submitting an image beyond private use.",
        variant: "destructive",
      });
      return;
    }

    setSubmitting(true);
    try {
      let asset: ClinicalImageAsset;
      if (sourceTab === "url") {
        if (!externalUrl.trim()) {
          throw new Error("Enter a valid https:// image URL.");
        }
        asset = await importExternalImageViaEdge({
          url: externalUrl.trim(),
          title: title.trim(),
          modality,
          anatomicalRegion,
          anatomicalTopic,
          linkedModelKey: linkedModelKey || undefined,
          copyrightOwner,
          licenseType,
          attributionText,
          intendedUse,
          redistributionPermitted,
          privacyConfirmed,
          visibility,
        });
      } else if (sourceTab === "library" && selectedLibraryItem) {
        asset = await uploadClinicalImageAsset({
          sourceType: "university_library",
          externalUrl: selectedLibraryItem.imageUrl,
          title: title.trim(),
          description,
          modality,
          anatomicalRegion,
          anatomicalTopic: anatomicalTopic || selectedLibraryItem.topic || undefined,
          linkedModelKey: linkedModelKey || undefined,
          copyrightOwner: copyrightOwner || "STEM Genius University Library",
          licenseType: licenseType === "private_study" ? "institutional_licensed" : licenseType,
          attributionText: attributionText || selectedLibraryItem.attribution || selectedLibraryItem.title,
          intendedUse,
          redistributionPermitted,
          privacyConfirmed,
          visibility,
        });
      } else {
        if (!processedImage) {
          throw new Error("Select, capture, or import an image first.");
        }
        asset = await uploadClinicalImageAsset({
          processed: processedImage,
          sourceType,
          title: title.trim(),
          description,
          modality,
          anatomicalRegion,
          anatomicalTopic,
          linkedModelKey: linkedModelKey || undefined,
          copyrightOwner,
          licenseType,
          attributionText,
          intendedUse,
          redistributionPermitted,
          privacyConfirmed,
          visibility,
        });
      }

      toast({
        title:
          asset.approval_status === "pending_review"
            ? "Submitted for Educator Moderation"
            : "Saved to Private Practice Vault",
        description: `"${asset.title}" is ready for pin annotation and practical examination setup.`,
      });
      onAssetCreated(asset);
    } catch (err) {
      toast({
        title: "Image Upload Failed",
        description: err instanceof Error ? err.message : "Could not save image asset.",
        variant: "destructive",
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Card className="border-primary/20">
      <CardHeader className="pb-3">
        <CardTitle className="flex items-center gap-2 text-lg">
          <ImagePlus className="w-5 h-5 text-primary" />
          Upload or Import Anatomical & Clinical Image
        </CardTitle>
        <CardDescription>
          Private by default. EXIF/GPS camera metadata is stripped automatically before encrypted storage.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        <Tabs
          value={sourceTab}
          onValueChange={(v) => {
            if (v !== "camera") stopCamera();
            setSourceTab(v as typeof sourceTab);
          }}
        >
          <TabsList className="grid grid-cols-2 sm:grid-cols-4 w-full">
            <TabsTrigger value="upload" className="gap-1.5 text-xs">
              <FolderOpen className="w-3.5 h-3.5" /> File / Gallery
            </TabsTrigger>
            <TabsTrigger value="camera" className="gap-1.5 text-xs">
              <Camera className="w-3.5 h-3.5" /> Camera
            </TabsTrigger>
            <TabsTrigger value="library" className="gap-1.5 text-xs">
              <BookOpen className="w-3.5 h-3.5" /> Library
            </TabsTrigger>
            <TabsTrigger value="url" className="gap-1.5 text-xs">
              <Globe className="w-3.5 h-3.5" /> External URL
            </TabsTrigger>
          </TabsList>

          <TabsContent value="upload" className="pt-3">
            <label className="flex flex-col items-center justify-center rounded-xl border-2 border-dashed border-muted-foreground/30 p-6 cursor-pointer hover:border-primary/60 hover:bg-muted/30 transition">
              <Upload className="w-8 h-8 text-muted-foreground mb-2" />
              <span className="text-sm font-medium">
                Select JPG, PNG, or WebP from Computer or Phone Gallery
              </span>
              <span className="text-xs text-muted-foreground mt-1">
                High resolution preserved (up to 2400px) with automatic metadata removal
              </span>
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="hidden"
                onChange={(e) => handleFileChange(e.target.files?.[0], false)}
              />
            </label>
          </TabsContent>

          <TabsContent value="camera" className="pt-3 space-y-3">
            {cameraActive ? (
              <div className="space-y-2">
                <video
                  ref={videoRef}
                  playsInline
                  muted
                  className="w-full max-h-64 rounded-lg bg-black object-contain"
                />
                <div className="flex gap-2">
                  <Button type="button" onClick={captureFromVideo} className="gap-1.5">
                    <Camera className="w-4 h-4" /> Capture Frame
                  </Button>
                  <Button type="button" variant="outline" onClick={stopCamera}>
                    Cancel Camera
                  </Button>
                </div>
              </div>
            ) : (
              <div className="flex flex-wrap gap-2">
                <Button type="button" variant="secondary" onClick={startLiveCamera} className="gap-1.5">
                  <Camera className="w-4 h-4" /> Open Live Camera
                </Button>
                <label className="inline-flex items-center gap-1.5 rounded-md border px-3 py-2 text-sm cursor-pointer hover:bg-muted">
                  <Camera className="w-4 h-4" /> Mobile Camera Roll / Capture
                  <input
                    type="file"
                    accept="image/*"
                    capture="environment"
                    className="hidden"
                    onChange={(e) => handleFileChange(e.target.files?.[0], true)}
                  />
                </label>
              </div>
            )}
            {cameraError && <p className="text-xs text-amber-500">{cameraError}</p>}
          </TabsContent>

          <TabsContent value="library" className="pt-3 space-y-3">
            <Input
              placeholder="Search STEM Genius University Library diagrams & covers..."
              value={librarySearch}
              onChange={(e) => setLibrarySearch(e.target.value)}
            />
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-56 overflow-y-auto pr-1">
              {libraryItems.length === 0 ? (
                <p className="text-xs text-muted-foreground col-span-2 py-4 text-center">
                  No published diagrams found matching your filter.
                </p>
              ) : (
                libraryItems.map((item) => {
                  const selected = selectedLibraryItem?.id === item.id;
                  return (
                    <button
                      key={`${item.sourceTable}-${item.id}`}
                      type="button"
                      onClick={() => {
                        setSelectedLibraryItem(item);
                        if (!title.trim()) setTitle(item.title);
                        if (!anatomicalTopic.trim()) setAnatomicalTopic(item.topic || item.subject);
                      }}
                      className={`flex items-center gap-2.5 rounded-lg border p-2 text-left transition ${
                        selected ? "border-primary bg-primary/10" : "hover:bg-muted/40"
                      }`}
                    >
                      <img
                        src={item.imageUrl}
                        alt={item.title}
                        className="h-12 w-12 rounded object-cover bg-muted shrink-0"
                      />
                      <div className="min-w-0">
                        <div className="text-xs font-medium truncate">{item.title}</div>
                        <div className="text-[11px] text-muted-foreground truncate">{item.subject}</div>
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </TabsContent>

          <TabsContent value="url" className="pt-3 space-y-2">
            <Label htmlFor="ext-img-url">External Image URL (fetched & verified securely server-side)</Label>
            <Input
              id="ext-img-url"
              placeholder="https://upload.wikimedia.org/..."
              value={externalUrl}
              onChange={(e) => setExternalUrl(e.target.value)}
            />
            <p className="text-[11px] text-muted-foreground">
              Only import images whose licence permits educational study or where you hold explicit permission.
            </p>
          </TabsContent>
        </Tabs>

        {/* Image Preview */}
        {(processedImage || (sourceTab === "library" && selectedLibraryItem)) && (
          <div className="rounded-lg border bg-muted/20 p-3 flex flex-col sm:flex-row items-center gap-3">
            <img
              src={
                sourceTab === "library" && selectedLibraryItem
                  ? selectedLibraryItem.imageUrl
                  : processedImage?.previewDataUrl
              }
              alt="Preview"
              className="h-28 w-40 rounded object-contain bg-black"
            />
            <div className="space-y-1 text-xs">
              <div className="flex items-center gap-1.5 font-medium text-emerald-600 dark:text-emerald-400">
                <CheckCircle2 className="w-4 h-4" />
                {processedImage
                  ? `Ready (${processedImage.width} × ${processedImage.height}px, EXIF stripped)`
                  : "Linked from University Library"}
              </div>
              <p className="text-muted-foreground">
                Next step: open this image in the Annotation Editor to crop, rotate, place numbered pins, and attach examination questions.
              </p>
            </div>
          </div>
        )}

        {/* Classification & Governance */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <Label>Image Title *</Label>
            <Input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Anterior Cubital Fossa Dissection"
            />
          </div>
          <div className="space-y-1.5">
            <Label>Clinical / Anatomical Modality</Label>
            <Select value={modality} onValueChange={(v) => setModality(v as ClinicalImageModality)}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {CLINICAL_IMAGE_MODALITIES.map((m) => (
                  <SelectItem key={m.value} value={m.value}>
                    {m.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5">
            <Label>Anatomical Region</Label>
            <Select value={anatomicalRegion} onValueChange={setAnatomicalRegion}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {ANATOMICAL_REGIONS.map((r) => (
                  <SelectItem key={r} value={r}>
                    {r}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label>Specific Topic (connects to 3D Lab)</Label>
            <Input
              value={anatomicalTopic}
              onChange={(e) => setAnatomicalTopic(e.target.value)}
              placeholder="e.g. Brachial Plexus, Coronary Arteries, Intercalated Discs"
            />
          </div>

          <div className="space-y-1.5">
            <Label>Link to 3D Anatomy Topic (Optional)</Label>
            <Select value={linkedModelKey || "none"} onValueChange={(v) => setLinkedModelKey(v === "none" ? "" : v)}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="none">Not linked to a 3D preset</SelectItem>
                <SelectItem value="heart">Heart & Coronary Vessels</SelectItem>
                <SelectItem value="thorax_lungs">Thorax & Lungs</SelectItem>
                <SelectItem value="brain">Brain & Neuroanatomy</SelectItem>
                <SelectItem value="upper_limb_plexus">Upper Limb & Brachial Plexus</SelectItem>
                <SelectItem value="kidney_nephron">Abdomen & Renal System</SelectItem>
                <SelectItem value="lower_limb">Lower Limb & Joints</SelectItem>
                <SelectItem value="skeletal_full">Full Skeleton</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5">
            <Label>Privacy & Intended Collection Scope</Label>
            <Select
              value={visibility}
              onValueChange={(v) => {
                const vis = v as ClinicalImageVisibility;
                setVisibility(vis);
                if (vis === "private") setIntendedUse("personal_study");
                else if (vis === "personal_practice") setIntendedUse("personal_steeplechase");
                else if (vis === "shared_review") setIntendedUse("community_publication");
                else setIntendedUse("institutional_exam");
              }}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="private">Private Study Only (default)</SelectItem>
                <SelectItem value="personal_practice">Personal Steeplechase Practice Session</SelectItem>
                {allowCommunitySubmission && (
                  <SelectItem value="shared_review">Submit for Community Moderation</SelectItem>
                )}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5">
            <Label>Copyright / Licence Status</Label>
            <Select value={licenseType} onValueChange={(v) => setLicenseType(v as ClinicalImageLicenseType)}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="private_study">Personal / Private Study Only</SelectItem>
                <SelectItem value="cc_by_4">CC BY 4.0 (Attribution)</SelectItem>
                <SelectItem value="cc_by_sa_4">CC BY-SA 4.0 (ShareAlike)</SelectItem>
                <SelectItem value="cc0_public_domain">CC0 / Public Domain</SelectItem>
                <SelectItem value="institutional_licensed">Institutional / Textbook Permission</SelectItem>
                <SelectItem value="copyrighted_permission_granted">Copyrighted (Written Permission)</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5">
            <Label>Copyright Owner / Attribution</Label>
            <Input
              value={copyrightOwner}
              onChange={(e) => setCopyrightOwner(e.target.value)}
              placeholder="e.g. Wikimedia Commons / Dept of Anatomy"
            />
          </div>
        </div>

        <div className="space-y-1.5">
          <Label>Notes / Attribution Citation</Label>
          <Textarea
            rows={2}
            value={attributionText}
            onChange={(e) => setAttributionText(e.target.value)}
            placeholder="Source citation, staining details (e.g. H&E x400), or clinical context..."
          />
        </div>

        {/* Mandatory Safeguards */}
        <div className="rounded-lg border border-amber-500/30 bg-amber-500/5 p-3 space-y-2.5 text-xs">
          <div className="flex items-center gap-1.5 font-semibold text-amber-600 dark:text-amber-400">
            <ShieldCheck className="w-4 h-4" /> Clinical Privacy & Copyright Compliance
          </div>
          <label className="flex items-start gap-2 cursor-pointer">
            <Checkbox
              checked={privacyConfirmed}
              onCheckedChange={(v) => setPrivacyConfirmed(Boolean(v))}
            />
            <span>
              I confirm this image contains NO identifiable patient information (names, faces, hospital IDs, dates of birth, or unredacted labels).
            </span>
          </label>
          {visibility !== "private" && visibility !== "personal_practice" && (
            <>
              <label className="flex items-start gap-2 cursor-pointer">
                <Checkbox
                  checked={permissionConfirmed}
                  onCheckedChange={(v) => setPermissionConfirmed(Boolean(v))}
                />
                <span>
                  I declare I own the rights or hold an explicit open/institutional licence permitting STEM Genius educational sharing (moderation required before public visibility).
                </span>
              </label>
              <label className="flex items-start gap-2 cursor-pointer">
                <Checkbox
                  checked={redistributionPermitted}
                  onCheckedChange={(v) => setRedistributionPermitted(Boolean(v))}
                />
                <span>Allow approved redistribution within community examinations with attribution</span>
              </label>
            </>
          )}
        </div>

        <div className="flex items-center justify-between pt-1">
          <Badge variant="outline" className="text-[11px]">
            Visibility: {visibility === "shared_review" ? "Pending Educator Approval" : "Private to Your Account"}
          </Badge>
          <div className="flex gap-2">
            {onCancel && (
              <Button type="button" variant="ghost" onClick={onCancel}>
                Cancel
              </Button>
            )}
            <Button type="button" onClick={handleSave} disabled={submitting} className="gap-1.5">
              {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
              Save Image Asset
            </Button>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
