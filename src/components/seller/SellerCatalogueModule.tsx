import { useMemo, useState } from "react";
import * as XLSX from "xlsx";
import {
  Plus, Search, Edit2, Copy, Archive, Trash2, Upload, Download, Package,
  Boxes, FolderKanban, AlertTriangle, CheckCircle2, Clock, XCircle, Loader2, Eye, Share2
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { toast } from "sonner";
import {
  MarketplaceProduct,
  PRODUCT_TYPE_OPTIONS,
  ProductCategory,
  ProductCollection,
  ProductSubcategory,
  ProductType,
  ProductVariant,
  SellerProfile,
  SellerStore,
  slugifyStoreName,
  uploadMarketplaceMedia,
} from "@/lib/marketplaceService";

const db = supabase as any;

interface SellerCatalogueModuleProps {
  mode: "catalogue" | "products" | "collections" | "inventory";
  seller: SellerProfile;
  store: SellerStore | null;
  categories: ProductCategory[];
  subcategories: ProductSubcategory[];
  products: MarketplaceProduct[];
  collections: ProductCollection[];
  collectionProductLinks: { collection_id: string; product_id: string }[];
  variantsByProduct: Record<string, ProductVariant[]>;
  onRefresh: () => Promise<void>;
  onNavigateSection: (sec: "catalogue" | "products" | "collections" | "inventory") => void;
}

interface VariantDraft {
  id?: string;
  name: string;
  sku: string;
  price: string;
  stock_quantity: string;
}

export function SellerCatalogueModule({
  mode,
  seller,
  store,
  categories,
  subcategories,
  products,
  collections,
  collectionProductLinks,
  variantsByProduct,
  onRefresh,
  onNavigateSection,
}: SellerCatalogueModuleProps) {
  // Catalogue filter & bulk state
  const [statusTab, setStatusTab] = useState<"all" | "active" | "draft" | "pending" | "rejected" | "out_of_stock" | "archived">("all");
  const [search, setSearch] = useState("");
  const [catFilter, setCatFilter] = useState("all");
  const [typeFilter, setTypeFilter] = useState("all");
  const [sortBy, setSortBy] = useState("newest");
  const [page, setPage] = useState(1);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [bulkPriceDelta, setBulkPriceDelta] = useState("");

  // Product editor state
  const [editingProductId, setEditingProductId] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [productType, setProductType] = useState<ProductType>("physical");
  const [categoryId, setCategoryId] = useState("");
  const [subcategoryId, setSubcategoryId] = useState("");
  const [price, setPrice] = useState("");
  const [compareAtPrice, setCompareAtPrice] = useState("");
  const [isFree, setIsFree] = useState(false);
  const [sku, setSku] = useState("");
  const [requiresDelivery, setRequiresDelivery] = useState(true);
  const [deliveryFee, setDeliveryFee] = useState("0");
  const [stockQuantity, setStockQuantity] = useState("10");
  const [lowStockThreshold, setLowStockThreshold] = useState("5");
  const [weightKg, setWeightKg] = useState("");
  const [returnPolicy, setReturnPolicy] = useState("");
  const [deliveryMethod, setDeliveryMethod] = useState("");
  const [turnaroundDays, setTurnaroundDays] = useState("");
  const [tagsInput, setTagsInput] = useState("");
  const [saveAsDraft, setSaveAsDraft] = useState(false);
  const [coverUrl, setCoverUrl] = useState("");
  const [galleryUrls, setGalleryUrls] = useState<string[]>([]);
  const [digitalFilePath, setDigitalFilePath] = useState("");
  const [videoUrl, setVideoUrl] = useState("");
  const [audioUrl, setAudioUrl] = useState("");
  const [variants, setVariants] = useState<VariantDraft[]>([]);
  const [submittingProduct, setSubmittingProduct] = useState(false);

  // Bulk CSV/Excel Import Dialog
  const [importOpen, setImportOpen] = useState(false);
  const [importRows, setImportRows] = useState<any[]>([]);
  const [importErrors, setImportErrors] = useState<string[]>([]);
  const [importing, setImporting] = useState(false);

  // Collections state
  const [colModalOpen, setColModalOpen] = useState(false);
  const [colId, setColId] = useState<string | null>(null);
  const [colName, setColName] = useState("");
  const [colDesc, setColDesc] = useState("");
  const [colCover, setColCover] = useState("");
  const [colFeatured, setColFeatured] = useState(false);
  const [colPublished, setColPublished] = useState(true);
  const [colProductIds, setColProductIds] = useState<string[]>([]);
  const [savingCollection, setSavingCollection] = useState(false);

  // Quick stock edit state in Inventory
  const [stockDrafts, setStockDrafts] = useState<Record<string, string>>({});

  const resetForm = () => {
    setEditingProductId(null);
    setTitle("");
    setDescription("");
    setProductType("physical");
    setCategoryId(categories[0]?.id || "");
    setSubcategoryId("");
    setPrice("");
    setCompareAtPrice("");
    setIsFree(false);
    setSku("");
    setRequiresDelivery(true);
    setDeliveryFee("0");
    setStockQuantity("10");
    setLowStockThreshold("5");
    setWeightKg("");
    setReturnPolicy("");
    setDeliveryMethod("");
    setTurnaroundDays("");
    setTagsInput("");
    setSaveAsDraft(false);
    setCoverUrl("");
    setGalleryUrls([]);
    setDigitalFilePath("");
    setVideoUrl("");
    setAudioUrl("");
    setVariants([]);
  };

  const loadProductIntoEditor = (p: MarketplaceProduct) => {
    setEditingProductId(p.id);
    setTitle(p.title || "");
    setDescription(p.description || "");
    setProductType((p.product_type as ProductType) || "physical");
    setCategoryId(p.category_id || "");
    setSubcategoryId(p.subcategory_id || "");
    setPrice(String(p.price ?? 0));
    setCompareAtPrice(p.compare_at_price != null ? String(p.compare_at_price) : "");
    setIsFree(Boolean(p.is_free));
    setSku(p.sku || "");
    setRequiresDelivery(Boolean(p.requires_delivery));
    setDeliveryFee(String(p.delivery_fee ?? 0));
    setStockQuantity(String(p.stock_quantity ?? 0));
    setLowStockThreshold(String(p.low_stock_threshold ?? 5));
    setWeightKg(p.weight_kg != null ? String(p.weight_kg) : "");
    setReturnPolicy(p.return_policy || "");
    setDeliveryMethod(p.delivery_method || "");
    setTurnaroundDays(p.turnaround_days != null ? String(p.turnaround_days) : "");
    setTagsInput((p.tags || []).join(", "));
    setSaveAsDraft(p.moderation_status === "draft");
    setCoverUrl(p.cover_image_url || "");
    setDigitalFilePath(p.pdf_url || "");
    setVideoUrl(p.video_url || "");
    setAudioUrl(p.audio_url || "");
    setGalleryUrls([]);
    const pVars = variantsByProduct[p.id] || [];
    setVariants(
      pVars.map((v) => ({
        id: v.id,
        name: v.name,
        sku: v.sku || "",
        price: String(v.price),
        stock_quantity: String(v.stock_quantity),
      }))
    );
    onNavigateSection("products");
  };

  const filteredProducts = useMemo(() => {
    const arr = products.filter((p) => {
      if (statusTab === "active" && (!p.is_approved || p.is_archived)) return false;
      if (statusTab === "draft" && p.moderation_status !== "draft") return false;
      if (statusTab === "pending" && (p.is_approved || p.moderation_status === "rejected" || p.moderation_status === "draft" || p.is_archived)) return false;
      if (statusTab === "rejected" && p.moderation_status !== "rejected") return false;
      if (statusTab === "out_of_stock" && !(p.requires_delivery && (p.stock_quantity ?? 0) <= 0)) return false;
      if (statusTab === "archived" && !p.is_archived) return false;

      if (catFilter !== "all" && p.category_id !== catFilter && p.category !== catFilter) return false;
      if (typeFilter !== "all" && p.product_type !== typeFilter) return false;
      if (search.trim()) {
        const q = search.toLowerCase();
        if (!p.title.toLowerCase().includes(q) && !(p.sku || "").toLowerCase().includes(q) && !(p.category || "").toLowerCase().includes(q)) {
          return false;
        }
      }
      return true;
    });

    arr.sort((a, b) => {
      if (sortBy === "price_asc") return Number(a.price) - Number(b.price);
      if (sortBy === "price_desc") return Number(b.price) - Number(a.price);
      if (sortBy === "views") return (b.views_count || 0) - (a.views_count || 0);
      return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
    });
    return arr;
  }, [products, statusTab, catFilter, typeFilter, search, sortBy]);

  const pageSize = 10;
  const totalPages = Math.max(1, Math.ceil(filteredProducts.length / pageSize));
  const pagedProducts = filteredProducts.slice((page - 1) * pageSize, page * pageSize);

  const handleUploadAsset = async (kind: "cover" | "gallery" | "pdf" | "video" | "audio", files: FileList | null) => {
    if (!files || files.length === 0) return;
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;
      if (kind === "cover") {
        const url = await uploadMarketplaceMedia(files[0], "products/covers");
        setCoverUrl(url);
        toast.success("Cover image uploaded");
      } else if (kind === "gallery") {
        const uploaded = await Promise.all(Array.from(files).map((f) => uploadMarketplaceMedia(f, "products/gallery")));
        setGalleryUrls((prev) => [...prev, ...uploaded]);
        toast.success(`${uploaded.length} gallery image(s) uploaded`);
      } else if (kind === "pdf") {
        const path = `${user.id}/${Date.now()}_${files[0].name.replace(/[^a-zA-Z0-9._-]/g, "_")}`;
        const { error } = await supabase.storage.from("book-pdfs").upload(path, files[0]);
        if (error) throw error;
        setDigitalFilePath(path);
        toast.success("Digital file uploaded securely");
      } else if (kind === "video") {
        const url = await uploadMarketplaceMedia(files[0], "products/videos");
        setVideoUrl(url);
        toast.success("Video uploaded");
      } else if (kind === "audio") {
        const url = await uploadMarketplaceMedia(files[0], "products/audio");
        setAudioUrl(url);
        toast.success("Audio uploaded");
      }
    } catch (err: any) {
      toast.error(err.message || "File upload failed");
    }
  };

  const handleSaveProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || (!isFree && (!price || Number(price) <= 0))) {
      toast.error("Product title and valid price (or Free toggle) are required.");
      return;
    }
    const catObj = categories.find((c) => c.id === categoryId);
    if (!catObj) {
      toast.error("Please select a category.");
      return;
    }
    setSubmittingProduct(true);
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error("Not authenticated");

      const nextModeration = saveAsDraft ? "draft" : "pending";
      const productPayload: Record<string, any> = {
        author_id: user.id,
        seller_id: seller.id,
        store_id: store?.id || null,
        category_id: catObj.id,
        subcategory_id: subcategoryId || null,
        category: catObj.name,
        title: title.trim(),
        description: description.trim() || null,
        cover_image_url: coverUrl || galleryUrls[0] || null,
        pdf_url: digitalFilePath || null,
        video_url: videoUrl || null,
        audio_url: audioUrl || null,
        price: isFree ? 0 : Number(price),
        compare_at_price: compareAtPrice ? Number(compareAtPrice) : null,
        is_free: isFree,
        product_type: productType,
        book_type: requiresDelivery ? "paperback" : "digital",
        requires_delivery: requiresDelivery,
        delivery_fee: requiresDelivery ? Number(deliveryFee || 0) : 0,
        stock_quantity: requiresDelivery ? parseInt(stockQuantity || "0", 10) : 0,
        low_stock_threshold: parseInt(lowStockThreshold || "5", 10),
        sku: sku.trim() || null,
        slug: slugifyStoreName(title),
        weight_kg: weightKg ? Number(weightKg) : null,
        return_policy: returnPolicy.trim() || null,
        delivery_method: deliveryMethod.trim() || null,
        turnaround_days: turnaroundDays ? parseInt(turnaroundDays, 10) : null,
        tags: tagsInput.split(",").map((t) => t.trim()).filter(Boolean),
        has_variants: variants.length > 0,
        moderation_status: nextModeration,
        is_approved: false, // Re-moderated on submission unless admin approves
      };

      let savedId = editingProductId;
      if (editingProductId) {
        const { error } = await db.from("books").update(productPayload).eq("id", editingProductId).eq("author_id", user.id);
        if (error) throw error;
      } else {
        const { data: inserted, error } = await db.from("books").insert(productPayload).select("id").single();
        if (error) throw error;
        savedId = inserted.id;
      }

      if (savedId && galleryUrls.length > 0) {
        await db.from("product_images").insert(
          galleryUrls.map((url, idx) => ({ book_id: savedId, image_url: url, display_order: idx }))
        );
      }

      if (savedId) {
        await db.from("product_variants").delete().eq("product_id", savedId);
        const validVariants = variants.filter((v) => v.name.trim() && Number(v.price) >= 0);
        if (validVariants.length > 0) {
          await db.from("product_variants").insert(
            validVariants.map((v, idx) => ({
              product_id: savedId,
              seller_user_id: user.id,
              name: v.name.trim(),
              sku: v.sku.trim() || null,
              price: Number(v.price || 0),
              stock_quantity: parseInt(v.stock_quantity || "0", 10),
              display_order: idx,
            }))
          );
        }
      }

      toast.success(saveAsDraft ? "Saved as draft" : "Product submitted for moderation approval!");
      resetForm();
      await onRefresh();
      onNavigateSection("catalogue");
    } catch (err: any) {
      toast.error(err.message || "Failed to save product");
    } finally {
      setSubmittingProduct(false);
    }
  };

  const handleDuplicate = async (p: MarketplaceProduct) => {
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;
      const { error } = await db.from("books").insert({
        author_id: user.id,
        seller_id: seller.id,
        store_id: store?.id || null,
        category_id: p.category_id,
        subcategory_id: p.subcategory_id,
        category: p.category,
        title: `${p.title} (Copy)`,
        description: p.description,
        cover_image_url: p.cover_image_url,
        price: p.price,
        is_free: p.is_free,
        product_type: p.product_type,
        book_type: p.book_type,
        requires_delivery: p.requires_delivery,
        delivery_fee: p.delivery_fee,
        stock_quantity: p.stock_quantity,
        moderation_status: "draft",
        is_approved: false,
      });
      if (error) throw error;
      toast.success("Listing duplicated as draft");
      await onRefresh();
    } catch (err: any) {
      toast.error(err.message || "Could not duplicate product");
    }
  };

  const handleBulkAction = async (action: "archive" | "submit" | "apply_price") => {
    if (selectedIds.length === 0) return;
    try {
      if (action === "archive") {
        await db.from("books").update({ is_archived: true, is_approved: false }).in("id", selectedIds);
        toast.success(`Archived ${selectedIds.length} listing(s)`);
      } else if (action === "submit") {
        await db.from("books").update({ moderation_status: "pending", is_archived: false }).in("id", selectedIds);
        toast.success(`Submitted ${selectedIds.length} listing(s) for moderation`);
      } else if (action === "apply_price") {
        const pct = Number(bulkPriceDelta);
        if (!Number.isFinite(pct) || pct <= -90 || pct > 500) {
          toast.error("Enter a valid percentage adjustment (e.g. -10 or 15).");
          return;
        }
        const targets = products.filter((p) => selectedIds.includes(p.id));
        for (const t of targets) {
          const updated = Math.max(0, Math.round(Number(t.price) * (1 + pct / 100)));
          await db.from("books").update({ price: updated }).eq("id", t.id);
        }
        toast.success(`Updated prices by ${pct}% across ${targets.length} item(s)`);
        setBulkPriceDelta("");
      }
      setSelectedIds([]);
      await onRefresh();
    } catch (err: any) {
      toast.error(err.message || "Bulk update failed");
    }
  };

  const handleDownloadTemplate = () => {
    const template = [
      {
        title: "Sample Clinical Anatomy Atlas",
        category: categories[0]?.name || "Education & Learning",
        product_type: "physical",
        price: 12500,
        stock_quantity: 25,
        delivery_fee: 1500,
        sku: "ANAT-001",
        description: "Full-color illustrated guide",
      },
    ];
    const ws = XLSX.utils.json_to_sheet(template);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Products");
    XLSX.writeFile(wb, "stemgenius_catalogue_template.xlsx");
  };

  const handleImportFile = async (file: File | undefined) => {
    if (!file) return;
    try {
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf, { type: "array" });
      const sheet = wb.Sheets[wb.SheetNames[0]];
      const rows = XLSX.utils.sheet_to_json<Record<string, any>>(sheet);
      const errors: string[] = [];
      const existingSkus = new Set(products.map((p) => (p.sku || "").toLowerCase()).filter(Boolean));
      const existingTitles = new Set(products.map((p) => p.title.toLowerCase()));

      const parsed = rows.map((r, i) => {
        const rowTitle = String(r.title || "").trim();
        const rowPrice = Number(r.price ?? 0);
        const rowSku = String(r.sku || "").trim();
        const rowCat = String(r.category || "Education & Learning").trim();
        const rowType = String(r.product_type || "physical").trim();
        if (!rowTitle) errors.push(`Row ${i + 2}: missing title`);
        if (Number.isNaN(rowPrice) || rowPrice < 0) errors.push(`Row ${i + 2}: invalid price`);
        if (rowSku && existingSkus.has(rowSku.toLowerCase())) errors.push(`Row ${i + 2}: duplicate SKU ${rowSku}`);
        if (rowTitle && existingTitles.has(rowTitle.toLowerCase())) errors.push(`Row ${i + 2}: duplicate title "${rowTitle}"`);
        return {
          title: rowTitle,
          category: rowCat,
          product_type: rowType,
          price: rowPrice,
          stock_quantity: parseInt(r.stock_quantity || "0", 10) || 0,
          delivery_fee: Number(r.delivery_fee || 0) || 0,
          sku: rowSku || null,
          description: String(r.description || "").trim() || null,
        };
      });
      setImportRows(parsed);
      setImportErrors(errors);
    } catch {
      toast.error("Could not parse CSV/Excel file.");
    }
  };

  const confirmBulkImport = async () => {
    if (importErrors.length > 0 || importRows.length === 0) return;
    setImporting(true);
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;
      const payloads = importRows.map((r) => {
        const catMatch = categories.find((c) => c.name.toLowerCase() === r.category.toLowerCase()) || categories[0];
        const isPhys = ["physical", "bundle"].includes(r.product_type);
        return {
          author_id: user.id,
          seller_id: seller.id,
          store_id: store?.id || null,
          category_id: catMatch?.id || null,
          category: catMatch?.name || r.category,
          title: r.title,
          description: r.description,
          price: r.price,
          is_free: r.price <= 0,
          product_type: r.product_type,
          book_type: isPhys ? "paperback" : "digital",
          requires_delivery: isPhys,
          delivery_fee: r.delivery_fee,
          stock_quantity: r.stock_quantity,
          sku: r.sku,
          moderation_status: "draft",
          is_approved: false,
        };
      });
      const { error } = await db.from("books").insert(payloads);
      if (error) throw error;
      toast.success(`Imported ${payloads.length} products as Drafts for review!`);
      setImportOpen(false);
      setImportRows([]);
      await onRefresh();
    } catch (err: any) {
      toast.error(err.message || "Import failed");
    } finally {
      setImporting(false);
    }
  };

  const handleSaveCollection = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!colName.trim() || !store) {
      toast.error("Collection name and an initialized store are required.");
      return;
    }
    setSavingCollection(true);
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;
      const payload = {
        seller_id: seller.id,
        store_id: store.id,
        user_id: user.id,
        name: colName.trim(),
        slug: slugifyStoreName(colName),
        description: colDesc.trim() || null,
        cover_image_url: colCover || null,
        is_featured: colFeatured,
        is_published: colPublished,
      };
      let savedColId = colId;
      if (colId) {
        const { error } = await db.from("product_collections").update(payload).eq("id", colId);
        if (error) throw error;
      } else {
        const { data, error } = await db.from("product_collections").insert(payload).select("id").single();
        if (error) throw error;
        savedColId = data.id;
      }

      if (savedColId) {
        await db.from("collection_products").delete().eq("collection_id", savedColId);
        if (colProductIds.length > 0) {
          await db.from("collection_products").insert(
            colProductIds.map((pid, idx) => ({ collection_id: savedColId, product_id: pid, display_order: idx }))
          );
        }
      }
      toast.success("Collection saved!");
      setColModalOpen(false);
      await onRefresh();
    } catch (err: any) {
      toast.error(err.message || "Failed to save collection");
    } finally {
      setSavingCollection(false);
    }
  };

  // =========================================================================
  // RENDER MODE: PRODUCTS EDITOR
  // =========================================================================
  if (mode === "products") {
    const filteredSubs = subcategories.filter((s) => s.category_id === categoryId);
    const isPhysicalOrBook = ["physical", "book", "bundle"].includes(productType);
    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-2xl font-bold">{editingProductId ? "Edit Listing" : "Create Product or Service"}</h2>
            <p className="text-sm text-muted-foreground">Publish physical products, digital materials, video/audio courses, books, or services under your store.</p>
          </div>
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => { resetForm(); onNavigateSection("catalogue"); }}>
              Back to Catalogue
            </Button>
          </div>
        </div>

        <form onSubmit={handleSaveProduct} className="space-y-6">
          <Card className="p-5 sm:p-6 space-y-4">
            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
              <div>
                <Label>Product Type *</Label>
                <Select
                  value={productType}
                  onValueChange={(val: ProductType) => {
                    setProductType(val);
                    const def = PRODUCT_TYPE_OPTIONS.find((o) => o.value === val);
                    if (def) setRequiresDelivery(def.isDeliveryDefault);
                  }}
                >
                  <SelectTrigger className="mt-1.5"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {PRODUCT_TYPE_OPTIONS.map((opt) => (
                      <SelectItem key={opt.value} value={opt.value}>{opt.label}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label>Category *</Label>
                <Select value={categoryId} onValueChange={(v) => { setCategoryId(v); setSubcategoryId(""); }}>
                  <SelectTrigger className="mt-1.5"><SelectValue placeholder="Select category" /></SelectTrigger>
                  <SelectContent>
                    {categories.map((c) => (
                      <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label>Subcategory (Optional)</Label>
                <Select value={subcategoryId} onValueChange={setSubcategoryId} disabled={filteredSubs.length === 0}>
                  <SelectTrigger className="mt-1.5"><SelectValue placeholder={filteredSubs.length ? "Select subcategory" : "None"} /></SelectTrigger>
                  <SelectContent>
                    {filteredSubs.map((s) => (
                      <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="grid sm:grid-cols-3 gap-4">
              <div className="sm:col-span-2">
                <Label>Product / Service Title *</Label>
                <Input className="mt-1.5" required value={title} onChange={(e) => setTitle(e.target.value)} />
              </div>
              <div>
                <Label>SKU / Reference Code</Label>
                <Input className="mt-1.5" placeholder="e.g. SG-1042" value={sku} onChange={(e) => setSku(e.target.value)} />
              </div>
            </div>

            <div>
              <Label>Detailed Description</Label>
              <Textarea className="mt-1.5" rows={4} value={description} onChange={(e) => setDescription(e.target.value)} />
            </div>

            <div className="grid sm:grid-cols-4 gap-4 items-end">
              <div className="flex items-center gap-2 pb-2">
                <Switch checked={isFree} onCheckedChange={setIsFree} id="prod-free" />
                <Label htmlFor="prod-free">Free Resource</Label>
              </div>
              <div>
                <Label>Price (₦) *</Label>
                <Input type="number" min="0" disabled={isFree} className="mt-1.5" value={isFree ? "0" : price} onChange={(e) => setPrice(e.target.value)} />
              </div>
              <div>
                <Label>Compare-at Price (₦)</Label>
                <Input type="number" min="0" disabled={isFree} className="mt-1.5" placeholder="Original price" value={compareAtPrice} onChange={(e) => setCompareAtPrice(e.target.value)} />
              </div>
              <div>
                <Label>Tags (comma separated)</Label>
                <Input className="mt-1.5" placeholder="anatomy, notes, gift" value={tagsInput} onChange={(e) => setTagsInput(e.target.value)} />
              </div>
            </div>
          </Card>

          {/* Dynamic Type Fields */}
          <Card className="p-5 sm:p-6 space-y-4">
            <h3 className="font-bold text-sm">Fulfilment & Media Assets</h3>
            <div className="flex items-center gap-2">
              <Switch checked={requiresDelivery} onCheckedChange={setRequiresDelivery} id="prod-deliv" />
              <Label htmlFor="prod-deliv">Requires physical delivery / shipping</Label>
            </div>

            {(requiresDelivery || isPhysicalOrBook) && (
              <div className="grid sm:grid-cols-4 gap-4">
                <div>
                  <Label>Available Stock</Label>
                  <Input type="number" min="0" className="mt-1.5" value={stockQuantity} onChange={(e) => setStockQuantity(e.target.value)} />
                </div>
                <div>
                  <Label>Low Stock Alert At</Label>
                  <Input type="number" min="1" className="mt-1.5" value={lowStockThreshold} onChange={(e) => setLowStockThreshold(e.target.value)} />
                </div>
                <div>
                  <Label>Delivery Fee (₦)</Label>
                  <Input type="number" min="0" className="mt-1.5" value={deliveryFee} onChange={(e) => setDeliveryFee(e.target.value)} />
                </div>
                <div>
                  <Label>Weight (kg)</Label>
                  <Input type="number" step="0.1" className="mt-1.5" value={weightKg} onChange={(e) => setWeightKg(e.target.value)} />
                </div>
              </div>
            )}

            {["service", "appointment"].includes(productType) && (
              <div className="grid sm:grid-cols-3 gap-4">
                <div>
                  <Label>Delivery Method</Label>
                  <Input className="mt-1.5" placeholder="Remote / On-campus / In-person" value={deliveryMethod} onChange={(e) => setDeliveryMethod(e.target.value)} />
                </div>
                <div>
                  <Label>Estimated Turnaround (Days)</Label>
                  <Input type="number" min="1" className="mt-1.5" value={turnaroundDays} onChange={(e) => setTurnaroundDays(e.target.value)} />
                </div>
                <div>
                  <Label>Service Terms / Return Policy</Label>
                  <Input className="mt-1.5" value={returnPolicy} onChange={(e) => setReturnPolicy(e.target.value)} />
                </div>
              </div>
            )}

            <div className="grid sm:grid-cols-2 gap-4">
              <div>
                <Label>Main Cover / Product Photo</Label>
                <div className="mt-1.5 flex items-center gap-3">
                  {coverUrl && <img src={coverUrl} alt="Cover" className="w-12 h-12 rounded-lg object-cover border" />}
                  <Input type="file" accept="image/*" onChange={(e) => handleUploadAsset("cover", e.target.files)} />
                </div>
              </div>
              <div>
                <Label>Additional Gallery Photos ({galleryUrls.length})</Label>
                <Input type="file" multiple accept="image/*" className="mt-1.5" onChange={(e) => handleUploadAsset("gallery", e.target.files)} />
              </div>
              {["book", "digital", "course", "academic_material"].includes(productType) && (
                <div>
                  <Label>Digital File (PDF / eBook / Kit)</Label>
                  <Input type="file" accept=".pdf,.zip,.epub,.docx" className="mt-1.5" onChange={(e) => handleUploadAsset("pdf", e.target.files)} />
                  {digitalFilePath && <p className="text-[11px] text-emerald-500 mt-1 truncate">Uploaded: {digitalFilePath}</p>}
                </div>
              )}
              {["video", "course"].includes(productType) && (
                <div>
                  <Label>Video Course / Lecture File</Label>
                  <Input type="file" accept="video/*" className="mt-1.5" onChange={(e) => handleUploadAsset("video", e.target.files)} />
                  {videoUrl && <p className="text-[11px] text-emerald-500 mt-1 truncate">Video attached</p>}
                </div>
              )}
              {productType === "audio" && (
                <div>
                  <Label>Audio File (MP3 / M4A / WAV)</Label>
                  <Input type="file" accept="audio/*" className="mt-1.5" onChange={(e) => handleUploadAsset("audio", e.target.files)} />
                  {audioUrl && <p className="text-[11px] text-emerald-500 mt-1 truncate">Audio attached</p>}
                </div>
              )}
            </div>
          </Card>

          {/* Variants */}
          <Card className="p-5 sm:p-6 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="font-bold text-sm">Product Variants (Size, Colour, Package, Format)</h3>
                <p className="text-xs text-muted-foreground">Optional per-variant price, SKU and inventory count.</p>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setVariants((prev) => [...prev, { name: "", sku: "", price: price || "0", stock_quantity: "10" }])}
              >
                <Plus className="w-3.5 h-3.5 mr-1" /> Add Variant
              </Button>
            </div>
            {variants.map((v, idx) => (
              <div key={idx} className="grid grid-cols-2 sm:grid-cols-5 gap-2 items-center">
                <Input placeholder="e.g. Medium / Vanilla" value={v.name} onChange={(e) => setVariants((prev) => prev.map((x, i) => i === idx ? { ...x, name: e.target.value } : x))} />
                <Input placeholder="SKU" value={v.sku} onChange={(e) => setVariants((prev) => prev.map((x, i) => i === idx ? { ...x, sku: e.target.value } : x))} />
                <Input type="number" placeholder="Price ₦" value={v.price} onChange={(e) => setVariants((prev) => prev.map((x, i) => i === idx ? { ...x, price: e.target.value } : x))} />
                <Input type="number" placeholder="Stock" value={v.stock_quantity} onChange={(e) => setVariants((prev) => prev.map((x, i) => i === idx ? { ...x, stock_quantity: e.target.value } : x))} />
                <Button type="button" variant="ghost" size="sm" className="text-destructive" onClick={() => setVariants((prev) => prev.filter((_, i) => i !== idx))}>
                  <Trash2 className="w-4 h-4" />
                </Button>
              </div>
            ))}
          </Card>

          <div className="flex items-center justify-between gap-4 flex-wrap">
            <label className="flex items-center gap-2 text-sm cursor-pointer">
              <Checkbox checked={saveAsDraft} onCheckedChange={(v) => setSaveAsDraft(Boolean(v))} />
              Save as Draft (do not submit for moderation yet)
            </label>
            <Button type="submit" disabled={submittingProduct}>
              {submittingProduct ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : null}
              {editingProductId ? "Update Listing" : saveAsDraft ? "Save Draft" : "Submit for Approval"}
            </Button>
          </div>
        </form>
      </div>
    );
  }

  // =========================================================================
  // RENDER MODE: COLLECTIONS
  // =========================================================================
  if (mode === "collections") {
    return (
      <div className="space-y-6">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div>
            <h2 className="text-2xl font-bold">Store Collections</h2>
            <p className="text-sm text-muted-foreground">Group your products into curated storefront shelves like &quot;Medical Textbooks&quot;, &quot;Snacks&quot; or &quot;Best Sellers&quot;.</p>
          </div>
          <Button
            onClick={() => {
              setColId(null);
              setColName("");
              setColDesc("");
              setColCover("");
              setColFeatured(false);
              setColPublished(true);
              setColProductIds([]);
              setColModalOpen(true);
            }}
          >
            <Plus className="w-4 h-4 mr-1.5" /> New Collection
          </Button>
        </div>

        {collections.length === 0 ? (
          <Card className="p-10 text-center border-dashed">
            <FolderKanban className="w-10 h-10 mx-auto mb-3 text-muted-foreground/40" />
            <p className="text-sm text-muted-foreground">No collections yet. Create your first collection to organize your storefront.</p>
          </Card>
        ) : (
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {collections.map((col) => {
              const count = collectionProductLinks.filter((l) => l.collection_id === col.id).length;
              return (
                <Card key={col.id} className="overflow-hidden border-border/70 flex flex-col">
                  <div className="h-32 bg-muted relative">
                    {col.cover_image_url ? (
                      <img src={col.cover_image_url} alt={col.name} className="w-full h-full object-cover" />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center"><FolderKanban className="w-8 h-8 text-muted-foreground/30" /></div>
                    )}
                    <div className="absolute top-2 right-2 flex gap-1">
                      {col.is_featured && <Badge className="text-[10px]">Featured</Badge>}
                      <Badge variant={col.is_published ? "default" : "secondary"} className="text-[10px]">
                        {col.is_published ? "Published" : "Hidden"}
                      </Badge>
                    </div>
                  </div>
                  <div className="p-4 flex-1 flex flex-col justify-between space-y-3">
                    <div>
                      <h3 className="font-bold text-sm">{col.name}</h3>
                      <p className="text-xs text-muted-foreground line-clamp-2 mt-1">{col.description || "No description"}</p>
                    </div>
                    <div className="flex items-center justify-between pt-2 border-t border-border/60">
                      <span className="text-xs text-muted-foreground">{count} product(s)</span>
                      <div className="flex gap-1">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            setColId(col.id);
                            setColName(col.name);
                            setColDesc(col.description || "");
                            setColCover(col.cover_image_url || "");
                            setColFeatured(col.is_featured);
                            setColPublished(col.is_published);
                            setColProductIds(collectionProductLinks.filter((l) => l.collection_id === col.id).map((l) => l.product_id));
                            setColModalOpen(true);
                          }}
                        >
                          Edit
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          className="text-destructive"
                          onClick={async () => {
                            await db.from("product_collections").delete().eq("id", col.id);
                            toast.success("Collection deleted");
                            await onRefresh();
                          }}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </Button>
                      </div>
                    </div>
                  </div>
                </Card>
              );
            })}
          </div>
        )}

        <Dialog open={colModalOpen} onOpenChange={setColModalOpen}>
          <DialogContent className="max-w-lg max-h-[85vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle>{colId ? "Edit Collection" : "New Store Collection"}</DialogTitle>
              <DialogDescription>Select products to feature together on your storefront.</DialogDescription>
            </DialogHeader>
            <form onSubmit={handleSaveCollection} className="space-y-4">
              <div>
                <Label>Collection Name *</Label>
                <Input className="mt-1" required value={colName} onChange={(e) => setColName(e.target.value)} />
              </div>
              <div>
                <Label>Description</Label>
                <Textarea className="mt-1" rows={2} value={colDesc} onChange={(e) => setColDesc(e.target.value)} />
              </div>
              <div>
                <Label>Cover Image</Label>
                <Input
                  type="file"
                  accept="image/*"
                  className="mt-1"
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    if (f) setColCover(await uploadMarketplaceMedia(f, "collections"));
                  }}
                />
              </div>
              <div className="flex gap-6">
                <label className="flex items-center gap-2 text-xs">
                  <Checkbox checked={colPublished} onCheckedChange={(v) => setColPublished(Boolean(v))} /> Published
                </label>
                <label className="flex items-center gap-2 text-xs">
                  <Checkbox checked={colFeatured} onCheckedChange={(v) => setColFeatured(Boolean(v))} /> Feature on Storefront
                </label>
              </div>
              <div>
                <Label>Assign Products ({colProductIds.length} selected)</Label>
                <div className="mt-1.5 max-h-44 overflow-y-auto border border-border rounded-lg p-2 space-y-1.5">
                  {products.map((p) => (
                    <label key={p.id} className="flex items-center gap-2 text-xs cursor-pointer hover:bg-muted/40 p-1 rounded">
                      <Checkbox
                        checked={colProductIds.includes(p.id)}
                        onCheckedChange={(chk) =>
                          setColProductIds((prev) => (chk ? [...prev, p.id] : prev.filter((id) => id !== p.id)))
                        }
                      />
                      <span className="truncate flex-1">{p.title}</span>
                      <span className="text-muted-foreground">₦{Number(p.price).toLocaleString()}</span>
                    </label>
                  ))}
                </div>
              </div>
              <DialogFooter>
                <Button type="submit" disabled={savingCollection}>
                  {savingCollection ? <Loader2 className="w-4 h-4 mr-1 animate-spin" /> : null} Save Collection
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      </div>
    );
  }

  // =========================================================================
  // RENDER MODE: INVENTORY
  // =========================================================================
  if (mode === "inventory") {
    const physicalOrVariant = products.filter((p) => p.requires_delivery || (variantsByProduct[p.id]?.length || 0) > 0);
    return (
      <div className="space-y-6">
        <div>
          <h2 className="text-2xl font-bold">Inventory & Stock Alerts</h2>
          <p className="text-sm text-muted-foreground">Monitor SKU availability, low-stock warnings, and update stock counts in place.</p>
        </div>

        {physicalOrVariant.length === 0 ? (
          <Card className="p-10 text-center">
            <Boxes className="w-10 h-10 mx-auto mb-2 text-muted-foreground/40" />
            <p className="text-sm text-muted-foreground">No stock-tracked physical products yet.</p>
          </Card>
        ) : (
          <div className="space-y-3">
            {physicalOrVariant.map((p) => {
              const qty = Number(p.stock_quantity ?? 0);
              const low = qty <= (p.low_stock_threshold ?? 5);
              return (
                <Card key={p.id} className="p-4 flex flex-wrap items-center justify-between gap-4">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <p className="font-semibold text-sm truncate">{p.title}</p>
                      {qty <= 0 ? (
                        <Badge variant="destructive" className="text-[10px]">Out of stock</Badge>
                      ) : low ? (
                        <Badge className="bg-amber-500/15 text-amber-500 border-0 text-[10px]">
                          <AlertTriangle className="w-3 h-3 mr-1" /> Low Stock
                        </Badge>
                      ) : (
                        <Badge variant="outline" className="text-[10px]">In Stock</Badge>
                      )}
                    </div>
                    <p className="text-xs text-muted-foreground mt-0.5">SKU: {p.sku || "—"} · Low alert threshold: {p.low_stock_threshold ?? 5}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Input
                      type="number"
                      min="0"
                      className="w-24 h-8 text-xs"
                      value={stockDrafts[p.id] ?? String(qty)}
                      onChange={(e) => setStockDrafts((prev) => ({ ...prev, [p.id]: e.target.value }))}
                    />
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={async () => {
                        const val = parseInt(stockDrafts[p.id] ?? String(qty), 10);
                        if (Number.isNaN(val) || val < 0) return;
                        await db.from("books").update({ stock_quantity: val }).eq("id", p.id);
                        toast.success(`Updated stock for ${p.title}`);
                        await onRefresh();
                      }}
                    >
                      Save
                    </Button>
                  </div>
                </Card>
              );
            })}
          </div>
        )}
      </div>
    );
  }

  // =========================================================================
  // RENDER MODE: CATALOGUE
  // =========================================================================
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-2xl font-bold">Product & Service Catalogue</h2>
          <p className="text-sm text-muted-foreground">{products.length} total listing(s) in your storefront</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" onClick={handleDownloadTemplate}>
            <Download className="w-3.5 h-3.5 mr-1.5" /> Excel Template
          </Button>
          <Button variant="outline" size="sm" onClick={() => setImportOpen(true)}>
            <Upload className="w-3.5 h-3.5 mr-1.5" /> Bulk Import
          </Button>
          <Button size="sm" onClick={() => { resetForm(); onNavigateSection("products"); }}>
            <Plus className="w-4 h-4 mr-1.5" /> Add Product
          </Button>
        </div>
      </div>

      {/* Status Filter Tabs */}
      <div className="flex gap-1.5 overflow-x-auto pb-1">
        {[
          { k: "all", label: "All" },
          { k: "active", label: "Active" },
          { k: "draft", label: "Draft" },
          { k: "pending", label: "Pending Approval" },
          { k: "rejected", label: "Rejected" },
          { k: "out_of_stock", label: "Out of Stock" },
          { k: "archived", label: "Archived" },
        ].map((t) => (
          <button
            key={t.k}
            type="button"
            onClick={() => { setStatusTab(t.k as any); setPage(1); }}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-colors ${
              statusTab === t.k ? "bg-primary text-primary-foreground" : "bg-secondary text-muted-foreground hover:text-foreground"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* Search & Filter Row */}
      <div className="grid sm:grid-cols-4 gap-2.5">
        <div className="relative">
          <Search className="w-4 h-4 text-muted-foreground absolute left-3 top-2.5" />
          <Input placeholder="Search title or SKU..." className="pl-9 h-9 text-xs" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} />
        </div>
        <Select value={catFilter} onValueChange={(v) => { setCatFilter(v); setPage(1); }}>
          <SelectTrigger className="h-9 text-xs"><SelectValue placeholder="All Categories" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Categories</SelectItem>
            {categories.map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}
          </SelectContent>
        </Select>
        <Select value={typeFilter} onValueChange={(v) => { setTypeFilter(v); setPage(1); }}>
          <SelectTrigger className="h-9 text-xs"><SelectValue placeholder="All Types" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Product Types</SelectItem>
            {PRODUCT_TYPE_OPTIONS.map((t) => <SelectItem key={t.value} value={t.value}>{t.label}</SelectItem>)}
          </SelectContent>
        </Select>
        <Select value={sortBy} onValueChange={setSortBy}>
          <SelectTrigger className="h-9 text-xs"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="newest">Newest First</SelectItem>
            <SelectItem value="price_asc">Price: Low to High</SelectItem>
            <SelectItem value="price_desc">Price: High to Low</SelectItem>
            <SelectItem value="views">Most Viewed</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {/* Bulk Action Bar */}
      {selectedIds.length > 0 && (
        <Card className="p-3 bg-primary/5 border-primary/20 flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-semibold">{selectedIds.length} listing(s) selected</span>
          <div className="flex flex-wrap items-center gap-2">
            <Input
              type="number"
              placeholder="Price % (e.g. -10)"
              className="w-36 h-8 text-xs"
              value={bulkPriceDelta}
              onChange={(e) => setBulkPriceDelta(e.target.value)}
            />
            <Button size="sm" variant="outline" onClick={() => handleBulkAction("apply_price")}>Apply Price %</Button>
            <Button size="sm" variant="outline" onClick={() => handleBulkAction("submit")}>Submit for Review</Button>
            <Button size="sm" variant="destructive" onClick={() => handleBulkAction("archive")}>Archive Selected</Button>
          </div>
        </Card>
      )}

      {pagedProducts.length === 0 ? (
        <Card className="p-10 text-center border-dashed">
          <Package className="w-10 h-10 mx-auto mb-2 text-muted-foreground/40" />
          <p className="text-sm text-muted-foreground mb-3">No listings match this filter.</p>
          <Button size="sm" onClick={() => { resetForm(); onNavigateSection("products"); }}>
            <Plus className="w-3.5 h-3.5 mr-1.5" /> Create Listing
          </Button>
        </Card>
      ) : (
        <div className="space-y-2.5">
          {pagedProducts.map((p) => (
            <Card key={p.id} className="p-3.5 border-border/70 flex flex-wrap sm:flex-nowrap items-center gap-3">
              <Checkbox
                checked={selectedIds.includes(p.id)}
                onCheckedChange={(chk) =>
                  setSelectedIds((prev) => (chk ? [...prev, p.id] : prev.filter((id) => id !== p.id)))
                }
              />
              <div className="w-14 h-14 rounded-lg bg-muted overflow-hidden shrink-0">
                {p.cover_image_url ? (
                  <img src={p.cover_image_url} alt={p.title} className="w-full h-full object-cover" />
                ) : (
                  <div className="w-full h-full flex items-center justify-center"><Package className="w-5 h-5 text-muted-foreground/40" /></div>
                )}
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <p className="font-semibold text-sm truncate">{p.title}</p>
                  {p.is_archived ? (
                    <Badge variant="secondary" className="text-[10px]">Archived</Badge>
                  ) : p.is_approved ? (
                    <Badge className="bg-emerald-500/15 text-emerald-500 border-0 text-[10px]"><CheckCircle2 className="w-3 h-3 mr-1" /> Live</Badge>
                  ) : p.moderation_status === "rejected" ? (
                    <Badge variant="destructive" className="text-[10px]"><XCircle className="w-3 h-3 mr-1" /> Rejected</Badge>
                  ) : p.moderation_status === "draft" ? (
                    <Badge variant="outline" className="text-[10px]">Draft</Badge>
                  ) : (
                    <Badge className="bg-amber-500/15 text-amber-500 border-0 text-[10px]"><Clock className="w-3 h-3 mr-1" /> Pending Review</Badge>
                  )}
                </div>
                <p className="text-xs text-muted-foreground mt-0.5">
                  {p.category} · {p.product_type} · {p.is_free ? "Free" : `₦${Number(p.price).toLocaleString()}`}
                  {p.requires_delivery ? ` · Stock: ${p.stock_quantity ?? 0}` : ""}
                  {` · ${p.views_count || 0} views`}
                </p>
                {p.moderation_reason && p.moderation_status === "rejected" && (
                  <p className="text-[11px] text-destructive mt-1">Moderation Note: {p.moderation_reason}</p>
                )}
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <Button size="icon" variant="ghost" title="Edit" onClick={() => loadProductIntoEditor(p)}><Edit2 className="w-4 h-4" /></Button>
                <Button size="icon" variant="ghost" title="Duplicate" onClick={() => handleDuplicate(p)}><Copy className="w-4 h-4" /></Button>
                <Button
                  size="icon"
                  variant="ghost"
                  title="Copy Shareable Product Link"
                  onClick={async () => {
                    const shareUrl = `${window.location.origin}/marketplace/product/${p.id}`;
                    await navigator.clipboard.writeText(shareUrl);
                    toast.success("Product link copied to clipboard!");
                  }}
                >
                  <Share2 className="w-4 h-4" />
                </Button>
                <Button size="icon" variant="ghost" title="View Product" onClick={() => window.open(`/marketplace/product/${p.id}`, "_blank")}><Eye className="w-4 h-4" /></Button>
                <Button
                  size="icon"
                  variant="ghost"
                  title="Archive"
                  onClick={async () => {
                    await db.from("books").update({ is_archived: !p.is_archived, is_approved: false }).eq("id", p.id);
                    toast.success(p.is_archived ? "Restored to draft/pending" : "Archived listing");
                    await onRefresh();
                  }}
                >
                  <Archive className="w-4 h-4" />
                </Button>
              </div>
            </Card>
          ))}
        </div>
      )}

      {totalPages > 1 && (
        <div className="flex items-center justify-between pt-2 text-xs text-muted-foreground">
          <span>Page {page} of {totalPages}</span>
          <div className="flex gap-2">
            <Button size="sm" variant="outline" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>Prev</Button>
            <Button size="sm" variant="outline" disabled={page >= totalPages} onClick={() => setPage((p) => p + 1)}>Next</Button>
          </div>
        </div>
      )}

      {/* Bulk CSV/Excel Import Dialog */}
      <Dialog open={importOpen} onOpenChange={setImportOpen}>
        <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Bulk Catalogue Import (CSV / Excel)</DialogTitle>
            <DialogDescription>Upload a spreadsheet using our template. Rows are validated and imported as Drafts before publishing.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <Input type="file" accept=".xlsx,.xls,.csv" onChange={(e) => handleImportFile(e.target.files?.[0])} />
            {importErrors.length > 0 && (
              <div className="p-3 rounded-lg bg-destructive/10 text-destructive text-xs space-y-1 max-h-32 overflow-y-auto">
                {importErrors.map((err, i) => <p key={i}>• {err}</p>)}
              </div>
            )}
            {importRows.length > 0 && (
              <div className="border rounded-lg overflow-x-auto max-h-60">
                <table className="w-full text-xs">
                  <thead className="bg-muted">
                    <tr>
                      <th className="p-2 text-left">Title</th>
                      <th className="p-2 text-left">Category</th>
                      <th className="p-2 text-left">Type</th>
                      <th className="p-2 text-right">Price ₦</th>
                      <th className="p-2 text-right">Stock</th>
                    </tr>
                  </thead>
                  <tbody>
                    {importRows.slice(0, 20).map((r, i) => (
                      <tr key={i} className="border-t">
                        <td className="p-2">{r.title}</td>
                        <td className="p-2">{r.category}</td>
                        <td className="p-2">{r.product_type}</td>
                        <td className="p-2 text-right">{r.price}</td>
                        <td className="p-2 text-right">{r.stock_quantity}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
          <DialogFooter>
            <Button disabled={importing || importRows.length === 0 || importErrors.length > 0} onClick={confirmBulkImport}>
              {importing ? <Loader2 className="w-4 h-4 mr-1 animate-spin" /> : null}
              Import {importRows.length} Valid Product(s) as Drafts
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
