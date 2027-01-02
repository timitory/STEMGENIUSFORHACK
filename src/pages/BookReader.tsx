import { useState, useEffect } from "react";
import { useParams, useNavigate, useSearchParams } from "react-router-dom";
import {
  ArrowLeft, Download, ShoppingCart, Truck, Lock, Eye, Star, Package,
  ShieldCheck, Store, Plus, Minus, ChevronRight, CheckCircle2, RotateCcw, Clock, Share2, LogIn, UserPlus, Sparkles
} from "lucide-react";
import { PDFDocumentReader } from "@/components/pastQuestions/PDFDocumentReader";
import { VideoRecommendationsPanel } from "@/components/library/VideoRecommendationsPanel";
import { saveReadingProgress } from "@/lib/pdfReadingService";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { ImageGallery } from "@/components/marketplace/ImageGallery";
import { OrderChat } from "@/components/marketplace/OrderChat";
import { PurchaseSuccessModal } from "@/components/marketplace/PurchaseSuccessModal";
import { addToCart, getCartItems, subscribeCart } from "@/lib/marketplaceService";
import { MatchingTutorsPanel } from "@/components/tutors/MatchingTutorsPanel";
import { isAcademicResourceListing } from "@/lib/tutorMatcher";

const db = supabase as any;

export default function BookReader() {
  const { bookId } = useParams();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const [book, setBook] = useState<any>(null);
  const [hasPurchased, setHasPurchased] = useState(false);
  const [purchaseRecord, setPurchaseRecord] = useState<any>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isPurchasing, setIsPurchasing] = useState(false);
  const [isVerifying, setIsVerifying] = useState(false);
  const [pdfUrl, setPdfUrl] = useState<string | null>(null);
  const [showDeliveryDialog, setShowDeliveryDialog] = useState(false);
  const [showSuccessModal, setShowSuccessModal] = useState(false);
  const [productImages, setProductImages] = useState<string[]>([]);
  const [relatedProducts, setRelatedProducts] = useState<any[]>([]);
  const [sellerName, setSellerName] = useState("Seller");
  const [sellerStore, setSellerStore] = useState<any>(null);
  const [variants, setVariants] = useState<any[]>([]);
  const [selectedVariantId, setSelectedVariantId] = useState<string | null>(null);
  const [quantity, setQuantity] = useState(1);
  const [reviews, setReviews] = useState<any[]>([]);
  const [reviewRating, setReviewRating] = useState(5);
  const [reviewComment, setReviewComment] = useState("");
  const [submittingReview, setSubmittingReview] = useState(false);
  const [interactivePdfOpen, setInteractivePdfOpen] = useState(false);
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const [authPromptOpen, setAuthPromptOpen] = useState(false);
  const [cartCount, setCartCount] = useState(() => getCartItems().reduce((s, i) => s + i.quantity, 0));
  const [deliveryInfo, setDeliveryInfo] = useState({ address: "", city: "", state: "", phone: "" });

  useEffect(() => subscribeCart((items) => setCartCount(items.reduce((s, i) => s + i.quantity, 0))), []);

  useEffect(() => {
    if (!bookId) return;
    const paymentStatus = searchParams.get("payment");
    const sessionId = searchParams.get("session_id");
    if (paymentStatus === "success" && sessionId) {
      verifyAndLoad(sessionId);
    } else if (paymentStatus === "cancelled") {
      toast.error("Payment was cancelled.");
      setSearchParams({});
      loadBook();
    } else {
      loadBook();
    }
  }, [bookId]);

  const verifyAndLoad = async (sessionId: string) => {
    setIsVerifying(true);
    try {
      const { data, error } = await supabase.functions.invoke("verify-payment", { body: { sessionId } });
      if (error) throw error;
      if (data?.success) setShowSuccessModal(true);
      else toast.error("Payment not confirmed yet. Please try refreshing.");
    } catch {
      toast.error("Could not verify payment. Please refresh the page.");
    } finally {
      setSearchParams({});
      setIsVerifying(false);
      await loadBook();
    }
  };

  const loadContentUrl = async (bookData: any) => {
    if (bookData.product_type === "video") {
      const { data: { publicUrl } } = supabase.storage.from("book-videos").getPublicUrl(bookData.pdf_url);
      setPdfUrl(publicUrl);
    } else {
      const { data: signedData } = await supabase.storage.from("book-pdfs").createSignedUrl(bookData.pdf_url, 3600);
      if (signedData?.signedUrl) setPdfUrl(signedData.signedUrl);
    }
  };

  const loadBook = async () => {
    setIsLoading(true);
    try {
      const { data: { user } } = await supabase.auth.getUser();
      setCurrentUserId(user?.id || null);

      const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(bookId || "");
      const { data: bookData, error: bookError } = isUuid
        ? await supabase.from("books").select("*").eq("id", bookId!).maybeSingle()
        : await db.from("books").select("*").eq("slug", bookId!).maybeSingle();

      if (bookError) throw bookError;
      if (!bookData) {
        setBook(null);
        return;
      }
      setBook(bookData);

      const resolvedBookId = bookData.id;

      const [
        { data: sellerProfile },
        { data: storeData },
        { data: varData },
        { data: revData },
        { data: images },
        { data: relData },
      ] = await Promise.all([
        supabase.from("profiles").select("name").eq("id", bookData.author_id).maybeSingle(),
        db.from("seller_stores").select("id, store_name, store_slug, is_verified, is_active, policies, location_state").eq("user_id", bookData.author_id).maybeSingle(),
        db.from("product_variants").select("*").eq("product_id", resolvedBookId).eq("is_active", true).order("display_order"),
        db.from("product_reviews").select("*").eq("product_id", resolvedBookId).eq("is_hidden", false).order("created_at", { ascending: false }),
        supabase.from("product_images").select("image_url").eq("book_id", resolvedBookId).order("display_order"),
        db.from("books").select("id, title, price, is_free, cover_image_url, category, product_type").eq("is_approved", true).eq("is_archived", false).eq("category", bookData.category).neq("id", resolvedBookId).limit(4),
      ]);

      if (sellerProfile) setSellerName(sellerProfile.name);
      if (storeData?.is_active) setSellerStore(storeData);
      if (images) setProductImages(images.map((i: any) => i.image_url));
      if (relData) setRelatedProducts(relData);
      if (varData && varData.length > 0) {
        setVariants(varData);
        setSelectedVariantId((prev) => prev || varData[0].id);
      } else {
        setVariants([]);
        setSelectedVariantId(null);
      }
      if (revData) setReviews(revData);

      let hasAccess = false;
      if (user) {
        if (bookData.author_id === user.id || bookData.is_free) {
          hasAccess = true;
        } else {
          const { data: purchases } = await supabase
            .from("book_purchases")
            .select("*")
            .eq("book_id", resolvedBookId)
            .eq("buyer_id", user.id)
            .eq("payment_status", "completed")
            .order("purchased_at", { ascending: false })
            .limit(1);
          const purchase = purchases?.[0] || null;
          if (purchase) {
            hasAccess = true;
            setPurchaseRecord(purchase);
          }
        }
      } else if (bookData.is_free) {
        hasAccess = true;
      }

      setHasPurchased(hasAccess);
      if (bookData.pdf_url && (hasAccess || (!bookData.is_free && !bookData.requires_delivery))) {
        await loadContentUrl(bookData);
      }

      if (user?.id && bookData?.pdf_url) {
        void saveReadingProgress({
          userId: user.id,
          resourceType: "book",
          resourceId: resolvedBookId,
          docType: "question",
          resourceTitle: bookData.title,
          resourceSubtitle: sellerProfile?.name || "Marketplace Author",
          subject: bookData.category || "Textbook",
          coverImageUrl: bookData.cover_image_url || null,
          documentUrl: null,
          lastPage: 1,
          totalPages: 1,
          scrollOffsetRatio: 0,
        });
      }
    } catch {
      toast.error("Failed to load listing details");
    } finally {
      setIsLoading(false);
    }
  };

  const getProductShareUrl = () => {
    const idOrSlug = book?.id || bookId;
    return `${window.location.origin}/marketplace/product/${idOrSlug}`;
  };

  const handleShareProduct = async () => {
    const shareUrl = getProductShareUrl();
    try {
      if (navigator.share) {
        await navigator.share({
          title: book?.title || "STEM Genius Marketplace Product",
          text: `Check out "${book?.title}" on STEM Genius Marketplace`,
          url: shareUrl,
        });
        return;
      }
    } catch {
      // Fallback to clipboard copy if user cancels native share or unsupported
    }
    try {
      await navigator.clipboard.writeText(shareUrl);
      toast.success("Product link copied! Anyone can open this URL to view & purchase.");
    } catch {
      toast.error("Could not copy link");
    }
  };

  const initiateBuyNow = () => {
    if (!currentUserId) {
      setAuthPromptOpen(true);
      return;
    }
    if (book?.requires_delivery) {
      setShowDeliveryDialog(true);
    } else {
      handlePurchase();
    }
  };

  const handlePurchase = async (deliveryData?: typeof deliveryInfo) => {
    setIsPurchasing(true);
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) {
        setShowDeliveryDialog(false);
        setAuthPromptOpen(true);
        return;
      }
      const resolvedId = book?.id || bookId;
      const { data: sessionData, error } = await supabase.functions.invoke("create-checkout", {
        body: { bookId: resolvedId, variantId: selectedVariantId, quantity, deliveryInfo: deliveryData },
      });
      if (error) throw error;
      if (sessionData?.freeOrder) {
        toast.success("Free resource unlocked!");
        await loadBook();
        return;
      }
      if (sessionData?.url) window.open(sessionData.url, "_blank");
    } catch (error: any) {
      toast.error(error.message || "Failed to create checkout");
    } finally {
      setIsPurchasing(false);
      setShowDeliveryDialog(false);
    }
  };

  const handleDownload = async () => {
    if (!book || !pdfUrl) return;
    try {
      await supabase.rpc("increment_book_downloads", { book_id: bookId });
      const link = document.createElement("a");
      link.href = pdfUrl;
      link.download = `${book.title}.${book.product_type === "video" ? "mp4" : "pdf"}`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      toast.success("Download started!");
    } catch {
      toast.error("Failed to download");
    }
  };

  if (isLoading || isVerifying) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <div className="text-center space-y-3">
          <div className="w-12 h-12 rounded-full border-4 border-primary border-t-transparent animate-spin mx-auto" />
          <p className="text-sm text-muted-foreground">{isVerifying ? "Confirming payment & securing Escrow..." : "Loading product..."}</p>
        </div>
      </div>
    );
  }

  if (!book) {
    return (
      <div className="min-h-screen bg-background flex flex-col items-center justify-center p-6 text-center space-y-4">
        <Package className="w-12 h-12 text-muted-foreground/40" />
        <p className="text-lg font-semibold">Listing not found</p>
        <Button onClick={() => navigate("/marketplace")}>Back to Marketplace</Button>
      </div>
    );
  }

  const isPhysicalProduct = Boolean(book.requires_delivery);
  const activeVariant = variants.find((v) => v.id === selectedVariantId);
  const activePrice = book.is_free ? 0 : activeVariant ? Number(activeVariant.price) : Number(book.price || 0);
  const compareAt = activeVariant?.compare_at_price || book.compare_at_price;
  const activeStock = activeVariant ? Number(activeVariant.stock_quantity ?? 0) : Number(book.stock_quantity ?? 0);
  const outOfStock = (isPhysicalProduct || Boolean(activeVariant)) && activeStock <= 0;
  const discountPct = compareAt && Number(compareAt) > activePrice ? Math.round(((Number(compareAt) - activePrice) / Number(compareAt)) * 100) : 0;

  return (
    <div className="min-h-screen bg-background pb-14">
      <header className="sticky top-0 z-30 border-b border-border bg-card/95 backdrop-blur-md">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0 text-xs text-muted-foreground">
            <Button variant="ghost" size="sm" onClick={() => navigate("/marketplace")}>
              <ArrowLeft className="mr-1.5 h-4 w-4" /> Marketplace
            </Button>
            <ChevronRight className="w-3.5 h-3.5 shrink-0 hidden sm:block" />
            <span className="truncate hidden sm:block">{book.category}</span>
            <ChevronRight className="w-3.5 h-3.5 shrink-0 hidden md:block" />
            <span className="truncate font-medium text-foreground hidden md:block max-w-xs">{book.title}</span>
          </div>
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" onClick={handleShareProduct} title="Copy shareable product link">
              <Share2 className="w-4 h-4 sm:mr-1.5" /> <span className="hidden sm:inline">Share</span>
            </Button>
            <Button variant="outline" size="sm" onClick={() => navigate("/cart")} className="relative">
              <ShoppingCart className="w-4 h-4 sm:mr-1.5" /> <span className="hidden sm:inline">Cart</span>
              {cartCount > 0 && <Badge className="ml-1 h-5 px-1.5 text-[10px]">{cartCount}</Badge>}
            </Button>
            {currentUserId ? (
              <Button variant="outline" size="sm" onClick={() => navigate("/my-orders")}>
                <Package className="w-4 h-4 sm:mr-1.5" /> <span className="hidden sm:inline">My Orders</span>
              </Button>
            ) : (
              <Button size="sm" onClick={() => navigate(`/auth?returnUrl=${encodeURIComponent(`/marketplace/product/${book.id}`)}`)}>
                <LogIn className="w-4 h-4 sm:mr-1.5" /> <span>Sign In</span>
              </Button>
            )}
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 sm:px-6 pt-6 space-y-8">
        {/* Product Top Split Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          {/* Left 5 cols: Media Gallery */}
          <div className="lg:col-span-5 lg:sticky lg:top-20">
            {productImages.length > 0 || isPhysicalProduct ? (
              <ImageGallery images={productImages} coverImage={book.cover_image_url} title={book.title} />
            ) : (
              <Card className="overflow-hidden rounded-2xl border border-border/70 shadow-sm">
                <div className="aspect-[4/3] relative bg-muted">
                  {book.cover_image_url ? (
                    <img src={book.cover_image_url} alt={book.title} className="w-full h-full object-cover" />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-primary/10 to-accent/10">
                      <Package className="w-16 h-16 text-muted-foreground/30" />
                    </div>
                  )}
                  {book.is_free && <Badge className="absolute top-3 left-3 font-bold">FREE</Badge>}
                  {discountPct > 0 && !book.is_free && (
                    <Badge className="absolute top-3 left-3 bg-emerald-500 text-white border-0">Save {discountPct}%</Badge>
                  )}
                </div>
              </Card>
            )}
          </div>

          {/* Right 7 cols: Purchase & Trust Panel */}
          <div className="lg:col-span-7 space-y-5">
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="outline" className="text-xs">{book.category}</Badge>
                <Badge variant="secondary" className="text-xs capitalize">{book.product_type?.replace(/_/g, " ")}</Badge>
                {book.sku && <span className="text-[11px] font-mono text-muted-foreground">SKU: {book.sku}</span>}
                {!book.is_free && (
                  <Badge className="bg-emerald-500/15 text-emerald-600 border-0 text-[11px] gap-1">
                    <ShieldCheck className="w-3 h-3" /> Escrow Protected
                  </Badge>
                )}
              </div>

              <h1 className="text-2xl sm:text-3xl font-extrabold text-foreground leading-tight">{book.title}</h1>

              <div className="flex flex-wrap items-center gap-4 text-xs text-muted-foreground">
                {sellerStore ? (
                  <button
                    type="button"
                    onClick={() => navigate(`/marketplace/store/${sellerStore.store_slug}`)}
                    className="inline-flex items-center gap-1.5 text-primary font-semibold hover:underline"
                  >
                    <Store className="w-3.5 h-3.5" />
                    {sellerStore.store_name}
                    {sellerStore.is_verified && <ShieldCheck className="w-3.5 h-3.5 text-emerald-500" />}
                  </button>
                ) : (
                  <span className="font-medium text-foreground">Sold by {sellerName}</span>
                )}
                <span className="flex items-center gap-1">
                  <Star className="w-3.5 h-3.5 text-amber-500 fill-amber-500" />
                  <strong>{book.rating_average || 0}</strong> ({reviews.length} reviews)
                </span>
                <span className="flex items-center gap-1"><Eye className="w-3.5 h-3.5" /> {book.views_count || 0} views</span>
              </div>
            </div>

            {/* Price & Purchase Card */}
            <Card className="p-5 sm:p-6 border-border/80 space-y-5 shadow-sm">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <div className="flex items-baseline gap-2.5">
                  <span className="text-3xl font-extrabold text-primary">
                    {book.is_free ? "Free" : `₦${activePrice.toLocaleString()}`}
                  </span>
                  {compareAt && Number(compareAt) > activePrice && !book.is_free && (
                    <span className="text-base text-muted-foreground line-through">₦{Number(compareAt).toLocaleString()}</span>
                  )}
                </div>
                {(isPhysicalProduct || activeVariant) && (
                  <Badge variant={outOfStock ? "destructive" : "outline"} className="text-xs">
                    {outOfStock ? "Out of stock" : `${activeStock} units available`}
                  </Badge>
                )}
              </div>

              {variants.length > 0 && (
                <div className="space-y-2">
                  <Label className="text-xs uppercase text-muted-foreground">Choose Option / Variant</Label>
                  <div className="flex flex-wrap gap-2">
                    {variants.map((v) => (
                      <button
                        key={v.id}
                        type="button"
                        onClick={() => setSelectedVariantId(v.id)}
                        className={`px-3 py-2 rounded-lg border text-xs font-medium transition-colors ${
                          selectedVariantId === v.id
                            ? "border-primary bg-primary/10 text-primary"
                            : "border-border hover:border-primary/40"
                        }`}
                      >
                        {v.name} — ₦{Number(v.price).toLocaleString()}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {!book.is_free && (
                <div className="flex items-center gap-4">
                  <Label className="text-xs text-muted-foreground">Quantity:</Label>
                  <div className="flex items-center gap-2">
                    <Button type="button" variant="outline" size="icon" className="h-8 w-8" onClick={() => setQuantity((q) => Math.max(1, q - 1))}>
                      <Minus className="w-3.5 h-3.5" />
                    </Button>
                    <span className="w-8 text-center text-sm font-bold">{quantity}</span>
                    <Button type="button" variant="outline" size="icon" className="h-8 w-8" onClick={() => setQuantity((q) => Math.min(20, q + 1))}>
                      <Plus className="w-3.5 h-3.5" />
                    </Button>
                  </div>
                </div>
              )}

              <Separator />

              {hasPurchased && (
                <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-3.5 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="flex items-center gap-2 text-xs sm:text-sm text-emerald-600 font-semibold">
                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                      {isPhysicalProduct
                        ? "You ordered this item previously. You can track past orders or reorder a new one below."
                        : "You already have access to this digital resource."}
                    </span>
                    <Button size="sm" variant="outline" onClick={() => navigate("/my-orders")} className="h-8 text-xs gap-1.5">
                      <Package className="w-3.5 h-3.5" /> Track Previous Orders
                    </Button>
                  </div>
                  {!isPhysicalProduct && pdfUrl && (
                    <Button onClick={handleDownload} size="sm" className="w-full sm:w-auto">
                      <Download className="mr-2 h-4 w-4" />
                      Download {book.product_type === "video" ? "Video" : "File"}
                    </Button>
                  )}
                </div>
              )}

              {book.is_free && !hasPurchased && pdfUrl && (
                <Button onClick={handleDownload} size="lg" className="w-full">
                  <Download className="mr-2 h-4 w-4" />
                  Download Free {book.product_type === "video" ? "Video" : "File"}
                </Button>
              )}

              {!book.is_free && (
                <div className="grid sm:grid-cols-2 gap-3">
                  <Button
                    onClick={initiateBuyNow}
                    disabled={isPurchasing || outOfStock}
                    size="lg"
                    className="w-full"
                  >
                    <ShoppingCart className="mr-2 h-4 w-4" />
                    {isPurchasing
                      ? "Opening Stripe Checkout..."
                      : hasPurchased
                        ? `Order Again — ₦${(activePrice * quantity).toLocaleString()}`
                        : `Buy Now — ₦${(activePrice * quantity).toLocaleString()}`}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="lg"
                    disabled={outOfStock}
                    className="w-full"
                    onClick={() => {
                      addToCart({
                        bookId: book.id,
                        variantId: activeVariant?.id || null,
                        variantName: activeVariant?.name || null,
                        title: book.title,
                        price: activePrice,
                        quantity,
                        coverImage: book.cover_image_url,
                        productType: book.product_type,
                        requiresDelivery: isPhysicalProduct,
                        deliveryFee: Number(book.delivery_fee || 0),
                        sellerUserId: book.author_id,
                        storeName: sellerStore?.store_name || sellerName,
                      });
                      toast.success(hasPurchased ? "Added new order to cart" : "Added to cart");
                    }}
                  >
                    <Plus className="mr-1.5 h-4 w-4" /> {hasPurchased ? "Add Again to Cart" : "Add to Cart"}
                  </Button>
                </div>
              )}

              {/* Unique Shareable Product Link */}
              <div className="flex items-center justify-between gap-2 p-2.5 rounded-lg bg-muted/40 border border-border/60 text-xs">
                <span className="truncate text-muted-foreground font-mono">{getProductShareUrl()}</span>
                <Button type="button" size="sm" variant="ghost" className="h-7 px-2 shrink-0 gap-1 text-primary" onClick={handleShareProduct}>
                  <Share2 className="w-3.5 h-3.5" /> Copy / Share Link
                </Button>
              </div>

              {/* Quick Trust & Delivery Specs */}
              <div className="grid sm:grid-cols-3 gap-2.5 pt-2 text-xs">
                <div className="p-2.5 rounded-lg bg-muted/40 flex items-center gap-2">
                  <Lock className="w-4 h-4 text-emerald-500 shrink-0" />
                  <span>Escrow Protected Payment</span>
                </div>
                <div className="p-2.5 rounded-lg bg-muted/40 flex items-center gap-2">
                  {isPhysicalProduct ? <Truck className="w-4 h-4 text-primary shrink-0" /> : <Clock className="w-4 h-4 text-primary shrink-0" />}
                  <span>{isPhysicalProduct ? `Shipping: ₦${Number(book.delivery_fee || 0).toLocaleString()}` : "Instant / Tracked Delivery"}</span>
                </div>
                <div className="p-2.5 rounded-lg bg-muted/40 flex items-center gap-2">
                  <RotateCcw className="w-4 h-4 text-primary shrink-0" />
                  <span>Dispute &amp; Stripe Refund Support</span>
                </div>
              </div>
            </Card>

            {/* Escrow Guarantee Box */}
            {!book.is_free && (
              <Card className="p-4 border-emerald-500/30 bg-emerald-500/5 text-xs space-y-1.5">
                <p className="font-bold text-emerald-600 flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4" /> How STEM Genius Escrow Protects Both Buyer &amp; Seller
                </p>
                <p className="text-muted-foreground leading-relaxed">
                  For physical items and services, your payment is safely processed by Stripe and held in Escrow until you confirm delivery (or the 3-day inspection window completes). If an issue occurs, opening a dispute freezes Escrow immediately for admin resolution or Stripe refund.
                </p>
              </Card>
            )}
          </div>
        </div>

        {/* Modern Tabbed Details Below Fold */}
        <Tabs defaultValue="overview" className="space-y-4">
          <TabsList className="w-full justify-start overflow-x-auto">
            <TabsTrigger value="overview">Description &amp; Specs</TabsTrigger>
            {(pdfUrl || book.video_url || book.audio_url) && <TabsTrigger value="preview">Media &amp; Content Preview</TabsTrigger>}
            <TabsTrigger value="reviews">Customer Reviews ({reviews.length})</TabsTrigger>
            <TabsTrigger value="policies">Escrow &amp; Store Policies</TabsTrigger>
          </TabsList>

          <TabsContent value="overview">
            <Card className="p-6 space-y-4">
              <h2 className="text-lg font-bold">Product Overview</h2>
              <p className="text-sm text-muted-foreground whitespace-pre-wrap leading-relaxed">
                {book.description || "No detailed description provided by seller."}
              </p>
              {(book.tags?.length > 0 || book.weight_kg || book.delivery_method || book.turnaround_days) && (
                <div className="grid sm:grid-cols-3 gap-3 pt-4 border-t border-border text-xs">
                  {book.delivery_method && <div><span className="text-muted-foreground block">Delivery Method</span><strong>{book.delivery_method}</strong></div>}
                  {book.turnaround_days && <div><span className="text-muted-foreground block">Estimated Turnaround</span><strong>{book.turnaround_days} day(s)</strong></div>}
                  {book.weight_kg && <div><span className="text-muted-foreground block">Weight</span><strong>{book.weight_kg} kg</strong></div>}
                </div>
              )}
            </Card>
          </TabsContent>

          {(pdfUrl || book.video_url || book.audio_url) && (
            <TabsContent value="preview" className="space-y-4">
              {book.audio_url && (hasPurchased || book.is_free) && (
                <Card className="p-5 space-y-2">
                  <h3 className="font-bold text-sm">Audio Player</h3>
                  <audio controls className="w-full" src={book.audio_url} />
                </Card>
              )}
              {book.video_url && (
                <Card className="p-5 space-y-2">
                  <h3 className="font-bold text-sm">Video Preview</h3>
                  <div className="aspect-video bg-muted rounded-lg overflow-hidden">
                    <video controls className="w-full h-full"><source src={book.video_url} type="video/mp4" /></video>
                  </div>
                </Card>
              )}
              {pdfUrl && (
                <Card className="p-5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="font-bold text-sm">{hasPurchased || book.is_free ? "Full Content Viewer" : "Preview"}</h3>
                    <div className="flex items-center gap-2">
                      {(hasPurchased || book.is_free) && (
                        <Button
                          type="button"
                          size="sm"
                          onClick={() => setInteractivePdfOpen(true)}
                          className="h-8 text-xs gap-1.5"
                        >
                          <Sparkles className="w-3.5 h-3.5" />
                          Open Interactive AI &amp; Annotation Reader
                        </Button>
                      )}
                      {!hasPurchased && !book.is_free && <Badge variant="outline" className="text-xs"><Lock className="w-3 h-3 mr-1" /> Preview Mode</Badge>}
                    </div>
                  </div>
                  <div className="aspect-[16/10] bg-muted rounded-lg overflow-hidden relative">
                    <iframe src={hasPurchased || book.is_free ? pdfUrl : `${pdfUrl}#page=1`} className="w-full h-full" title="Content" />
                  </div>
                </Card>
              )}
              <VideoRecommendationsPanel
                resourceType="book"
                resourceId={book.id}
                resourceTitle={book.title}
              />
            </TabsContent>
          )}
          {!pdfUrl && !book.video_url && !book.audio_url && (
            <TabsContent value="preview" className="space-y-4">
              <VideoRecommendationsPanel
                resourceType="book"
                resourceId={book.id}
                resourceTitle={book.title}
              />
            </TabsContent>
          )}

          <TabsContent value="reviews">
            <Card className="p-6 space-y-4">
              {currentUserId && hasPurchased && currentUserId !== book.author_id && (
                <div className="p-4 rounded-xl bg-muted/40 space-y-2.5">
                  <div className="flex items-center gap-2 text-xs">
                    <span>Your Rating:</span>
                    {[1, 2, 3, 4, 5].map((n) => (
                      <button key={n} type="button" onClick={() => setReviewRating(n)}>
                        <Star className={`w-4 h-4 ${n <= reviewRating ? "text-amber-500 fill-amber-500" : "text-muted-foreground"}`} />
                      </button>
                    ))}
                  </div>
                  <Textarea rows={2} placeholder="Write your review..." value={reviewComment} onChange={(e) => setReviewComment(e.target.value)} />
                  <Button
                    size="sm"
                    disabled={submittingReview}
                    onClick={async () => {
                      setSubmittingReview(true);
                      try {
                        const { error } = await db.from("product_reviews").upsert({
                          product_id: book.id,
                          buyer_id: currentUserId,
                          rating: reviewRating,
                          comment: reviewComment.trim() || null,
                          is_verified_purchase: true,
                        }, { onConflict: "product_id,buyer_id" });
                        if (error) throw error;
                        toast.success("Review submitted!");
                        setReviewComment("");
                        await loadBook();
                      } catch (err: any) {
                        toast.error(err.message || "Could not submit review");
                      } finally {
                        setSubmittingReview(false);
                      }
                    }}
                  >
                    Submit Review
                  </Button>
                </div>
              )}
              {reviews.length === 0 ? (
                <p className="text-sm text-muted-foreground">No reviews yet.</p>
              ) : (
                <div className="space-y-3">
                  {reviews.map((r) => (
                    <div key={r.id} className="p-3.5 rounded-lg border border-border/60 text-xs space-y-1">
                      <div className="flex justify-between">
                        <span className="font-semibold">{"⭐".repeat(r.rating)} {r.is_verified_purchase ? "· Verified Buyer" : ""}</span>
                        <span className="text-muted-foreground">{new Date(r.created_at).toLocaleDateString()}</span>
                      </div>
                      {r.comment && <p className="text-muted-foreground">{r.comment}</p>}
                      {r.seller_reply && <p className="bg-primary/5 p-2 rounded"><strong>Seller:</strong> {r.seller_reply}</p>}
                    </div>
                  ))}
                </div>
              )}
            </Card>
          </TabsContent>

          <TabsContent value="policies">
            <Card className="p-6 space-y-3 text-xs">
              <p><strong>Return Policy:</strong> {book.return_policy || sellerStore?.policies?.returns || "Covered by STEM Genius Buyer & Seller Escrow Guarantee."}</p>
              <p><strong>Shipping &amp; Fulfilment:</strong> {sellerStore?.policies?.shipping || "Tracked dispatch from seller; buyer confirms receipt before Escrow payout release."}</p>
            </Card>
          </TabsContent>
        </Tabs>

        {relatedProducts.length > 0 && (
          <section className="space-y-3 pt-4">
            <h2 className="text-lg font-bold">More in {book.category}</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {relatedProducts.map((rp) => (
                <Card key={rp.id} className="overflow-hidden cursor-pointer hover:border-primary/40" onClick={() => navigate(`/marketplace/product/${rp.id}`)}>
                  <div className="aspect-[16/10] bg-muted">
                    {rp.cover_image_url && <img src={rp.cover_image_url} alt={rp.title} className="w-full h-full object-cover" />}
                  </div>
                  <div className="p-3">
                    <h3 className="font-bold text-xs line-clamp-1">{rp.title}</h3>
                    <p className="text-xs font-extrabold text-primary mt-1">{rp.is_free ? "Free" : `₦${Number(rp.price).toLocaleString()}`}</p>
                  </div>
                </Card>
              ))}
            </div>
          </section>
        )}

        {isAcademicResourceListing(book) && (
          <section className="pt-2">
            <MatchingTutorsPanel
              subject={book.category}
              topics={Array.isArray(book.tags) ? book.tags : []}
              category={book.category}
              title={book.title}
              description={book.description}
              heading={`Verified Tutors for "${book.title}"`}
              subtitle="Study this textbook or resource faster with verified tutors teaching this subject and topic."
            />
          </section>
        )}
      </main>

      <PurchaseSuccessModal open={showSuccessModal} onOpenChange={setShowSuccessModal} book={book} onDownload={handleDownload} />

      <Dialog open={showDeliveryDialog} onOpenChange={setShowDeliveryDialog}>
        <DialogContent className="rounded-2xl">
          <DialogHeader>
            <DialogTitle>Escrow-Protected Delivery Checkout</DialogTitle>
            <DialogDescription>Payment is held securely in Escrow until delivery is confirmed.</DialogDescription>
          </DialogHeader>
          <form onSubmit={(e) => { e.preventDefault(); handlePurchase(deliveryInfo); }} className="space-y-4">
            <div>
              <Label>Street Address *</Label>
              <Input value={deliveryInfo.address} onChange={(e) => setDeliveryInfo({ ...deliveryInfo, address: e.target.value })} required />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label>City *</Label>
                <Input value={deliveryInfo.city} onChange={(e) => setDeliveryInfo({ ...deliveryInfo, city: e.target.value })} required />
              </div>
              <div>
                <Label>State *</Label>
                <Input value={deliveryInfo.state} onChange={(e) => setDeliveryInfo({ ...deliveryInfo, state: e.target.value })} required />
              </div>
            </div>
            <div>
              <Label>Phone Number *</Label>
              <Input type="tel" value={deliveryInfo.phone} onChange={(e) => setDeliveryInfo({ ...deliveryInfo, phone: e.target.value })} required />
            </div>
            <Button type="submit" className="w-full" size="lg" disabled={isPurchasing}>
              {isPurchasing ? "Redirecting to Stripe..." : `Pay ₦${(activePrice * quantity + Number(book.delivery_fee || 0) * quantity).toLocaleString()} with Escrow`}
            </Button>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={authPromptOpen} onOpenChange={setAuthPromptOpen}>
        <DialogContent className="sm:max-w-md rounded-2xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Lock className="w-4 h-4 text-primary" /> Sign In to Complete Your Purchase
            </DialogTitle>
            <DialogDescription>
              Visitors can browse and inspect any product freely, but you need a STEM Genius account to initiate checkout, track your order, and protect your payment under Escrow.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 pt-2">
            <Button
              className="w-full gap-2"
              onClick={() => {
                setAuthPromptOpen(false);
                navigate(`/auth?returnUrl=${encodeURIComponent(`/marketplace/product/${book.id}`)}`);
              }}
            >
              <LogIn className="w-4 h-4" /> Sign In &amp; Continue Purchase
            </Button>
            <Button
              variant="outline"
              className="w-full gap-2"
              onClick={() => {
                setAuthPromptOpen(false);
                navigate(`/auth?mode=signup&returnUrl=${encodeURIComponent(`/marketplace/product/${book.id}`)}`);
              }}
            >
              <UserPlus className="w-4 h-4" /> Create Free Account
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {hasPurchased && purchaseRecord && currentUserId && currentUserId !== book.author_id && (
        <OrderChat purchaseId={purchaseRecord.id} currentUserId={currentUserId} otherUserName={sellerName} />
      )}

      {pdfUrl && (
        <PDFDocumentReader
          isOpen={interactivePdfOpen}
          onClose={() => setInteractivePdfOpen(false)}
          resourceType="book"
          isPremium={hasPurchased || book.is_free}
          collection={{
            id: book.id,
            institution_id: null,
            programme_id: null,
            exam_structure_id: null,
            course_id: null,
            title: book.title,
            compiler_name: sellerName || "Marketplace Author",
            description: book.description || null,
            academic_level: null,
            subject: book.category || "Textbook",
            course_code: null,
            start_year: new Date().getFullYear(),
            end_year: null,
            supported_formats: ["PDF"],
            total_questions: 0,
            document_url: pdfUrl,
            document_path: null,
            answers_document_url: null,
            marking_scheme_document_url: null,
            cover_image_url: book.cover_image_url || null,
            cover_image_path: null,
            has_answers: false,
            has_marking_scheme: false,
            attribution_info: null,
            is_verified: true,
            is_published: true,
            views_count: 0,
            created_at: book.created_at || new Date().toISOString(),
          }}
        />
      )}
    </div>
  );
}
