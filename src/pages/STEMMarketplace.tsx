import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  ArrowLeft, Search, Store, ShoppingCart, ShieldCheck, Package,
  Star, AlertCircle, Sparkles, Loader2, Tag, MapPin, SlidersHorizontal,
  ChevronDown, ChevronRight, Lock, X, PanelLeftClose, PanelLeftOpen, Share2
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Separator } from "@/components/ui/separator";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { useFeatureAuth } from "@/hooks/useFeatureAuth";
import {
  MarketplaceProduct,
  NIGERIAN_STATES,
  PRODUCT_TYPE_OPTIONS,
  ProductCategory,
  ProductSubcategory,
  SellerStore,
  addToCart,
  fetchMarketplaceCategories,
  getCartItems,
  subscribeCart,
} from "@/lib/marketplaceService";

const db = supabase as any;

export default function STEMMarketplace() {
  const navigate = useNavigate();
  const { user, isPreviewAvailable } = useFeatureAuth("marketplace");

  const [products, setProducts] = useState<MarketplaceProduct[]>([]);
  const [categories, setCategories] = useState<ProductCategory[]>([]);
  const [subcategories, setSubcategories] = useState<ProductSubcategory[]>([]);
  const [stores, setStores] = useState<SellerStore[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [mobileFilterOpen, setMobileFilterOpen] = useState(false);
  const [openCatGroups, setOpenCatGroups] = useState<Record<string, boolean>>({});

  const [searchQuery, setSearchQuery] = useState("");
  const [selectedCategory, setSelectedCategory] = useState("all");
  const [selectedSubcategory, setSelectedSubcategory] = useState("all");
  const [selectedProductType, setSelectedProductType] = useState("all");
  const [selectedState, setSelectedState] = useState("all");
  const [priceFilter, setPriceFilter] = useState("all");
  const [minPrice, setMinPrice] = useState("");
  const [maxPrice, setMaxPrice] = useState("");
  const [verifiedOnly, setVerifiedOnly] = useState(false);
  const [sortBy, setSortBy] = useState("newest");
  const [cartCount, setCartCount] = useState(() => getCartItems().reduce((s, i) => s + i.quantity, 0));

  useEffect(() => subscribeCart((items) => setCartCount(items.reduce((s, i) => s + i.quantity, 0))), []);

  useEffect(() => {
    const loadMarketplace = async () => {
      setIsLoading(true);
      try {
        const [catData, prodsRes, storesRes] = await Promise.all([
          fetchMarketplaceCategories(false).catch(() => ({ categories: [], subcategories: [] })),
          db
            .from("books")
            .select("*")
            .eq("is_approved", true)
            .eq("is_archived", false)
            .order("created_at", { ascending: false }),
          db
            .from("seller_stores")
            .select("*")
            .eq("is_active", true)
            .order("views_count", { ascending: false })
            .limit(12),
        ]);

        if (prodsRes.error) throw prodsRes.error;
        setCategories(catData.categories);
        setSubcategories(catData.subcategories);
        setProducts(prodsRes.data || []);
        setStores(storesRes.data || []);
      } catch (error: any) {
        console.error("Error loading marketplace:", error);
        toast.error("Failed to load marketplace");
      } finally {
        setIsLoading(false);
      }
    };
    loadMarketplace();
  }, []);

  const storeByUserId = useMemo(() => {
    const map = new Map<string, SellerStore>();
    for (const s of stores) map.set(s.user_id, s);
    return map;
  }, [stores]);

  const filteredProducts = useMemo(() => {
    const arr = products.filter((p) => {
      const catMatch =
        selectedCategory === "all" ||
        p.category_id === selectedCategory ||
        p.category.toLowerCase() === (categories.find((c) => c.id === selectedCategory)?.name || "").toLowerCase();
      if (!catMatch) return false;
      if (selectedSubcategory !== "all" && p.subcategory_id !== selectedSubcategory) return false;
      if (selectedProductType !== "all" && p.product_type !== selectedProductType) return false;

      const priceNum = Number(p.price || 0);
      if (priceFilter === "free" && !p.is_free) return false;
      if (priceFilter === "under_5000" && priceNum > 5000) return false;
      if (priceFilter === "5000_20000" && (priceNum < 5000 || priceNum > 20000)) return false;
      if (priceFilter === "above_20000" && priceNum < 20000) return false;
      if (minPrice !== "" && priceNum < Number(minPrice)) return false;
      if (maxPrice !== "" && priceNum > Number(maxPrice)) return false;

      const st = storeByUserId.get(p.author_id);
      if (verifiedOnly && !st?.is_verified) return false;
      if (selectedState !== "all" && (!st || st.location_state !== selectedState)) return false;

      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matchText =
          p.title.toLowerCase().includes(q) ||
          (p.description || "").toLowerCase().includes(q) ||
          (p.category || "").toLowerCase().includes(q) ||
          (st?.store_name || "").toLowerCase().includes(q) ||
          (p.tags || []).some((t) => t.toLowerCase().includes(q));
        if (!matchText) return false;
      }
      return true;
    });

    arr.sort((a, b) => {
      if (sortBy === "featured") return Number(b.is_featured) - Number(a.is_featured);
      if (sortBy === "popular") return (b.views_count || 0) - (a.views_count || 0);
      if (sortBy === "price_asc") return Number(a.price) - Number(b.price);
      if (sortBy === "price_desc") return Number(b.price) - Number(a.price);
      if (sortBy === "rating") return Number(b.rating_average || 0) - Number(a.rating_average || 0);
      return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
    });

    return arr;
  }, [
    products, categories, selectedCategory, selectedSubcategory, selectedProductType,
    priceFilter, minPrice, maxPrice, verifiedOnly, selectedState, searchQuery, sortBy, storeByUserId,
  ]);

  const activeFilterCount = [
    selectedCategory !== "all",
    selectedSubcategory !== "all",
    selectedProductType !== "all",
    priceFilter !== "all" || minPrice !== "" || maxPrice !== "",
    selectedState !== "all",
    verifiedOnly,
    searchQuery.trim() !== "",
  ].filter(Boolean).length;

  const resetAllFilters = () => {
    setSelectedCategory("all");
    setSelectedSubcategory("all");
    setSelectedProductType("all");
    setPriceFilter("all");
    setMinPrice("");
    setMaxPrice("");
    setSelectedState("all");
    setVerifiedOnly(false);
    setSearchQuery("");
  };

  const handleOpenProduct = (productId: string) => {
    if (user) {
      supabase.rpc("increment_book_views", { book_id: productId }).then(() => {}, () => {});
    }
    navigate(`/marketplace/product/${productId}`);
  };

  const handleShareProduct = async (e: React.MouseEvent, product: MarketplaceProduct) => {
    e.stopPropagation();
    const url = `${window.location.origin}/marketplace/product/${product.id}`;
    try {
      if (navigator.share) {
        await navigator.share({ title: product.title, url });
        return;
      }
    } catch {}
    await navigator.clipboard.writeText(url);
    toast.success(`Link copied for "${product.title}"`);
  };

  const SidebarFilterBody = () => (
    <div className="space-y-5">
      <div className="flex items-center justify-between">
        <h3 className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
          <SlidersHorizontal className="w-3.5 h-3.5" /> Refine Listings
        </h3>
        {activeFilterCount > 0 && (
          <button type="button" onClick={resetAllFilters} className="text-xs text-primary hover:underline font-medium">
            Reset ({activeFilterCount})
          </button>
        )}
      </div>

      {/* Category & Subcategory Dropdown Tree */}
      <Collapsible defaultOpen className="space-y-2">
        <CollapsibleTrigger className="flex w-full items-center justify-between text-sm font-semibold py-1">
          <span>Categories</span>
          <ChevronDown className="w-4 h-4 text-muted-foreground" />
        </CollapsibleTrigger>
        <CollapsibleContent className="space-y-1 max-h-80 overflow-y-auto pr-1">
          <button
            type="button"
            onClick={() => { setSelectedCategory("all"); setSelectedSubcategory("all"); }}
            className={`w-full text-left px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors ${
              selectedCategory === "all" ? "bg-primary text-primary-foreground" : "hover:bg-muted text-foreground"
            }`}
          >
            All Categories ({products.length})
          </button>
          {categories.map((cat) => {
            const subs = subcategories.filter((s) => s.category_id === cat.id);
            const isCatSelected = selectedCategory === cat.id;
            const isExpanded = openCatGroups[cat.id] || isCatSelected;
            return (
              <div key={cat.id} className="space-y-0.5">
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedCategory(cat.id);
                      setSelectedSubcategory("all");
                      setOpenCatGroups((prev) => ({ ...prev, [cat.id]: true }));
                    }}
                    className={`flex-1 text-left px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors truncate ${
                      isCatSelected ? "bg-primary/15 text-primary font-semibold" : "hover:bg-muted text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    {cat.name}
                  </button>
                  {subs.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setOpenCatGroups((prev) => ({ ...prev, [cat.id]: !prev[cat.id] }))}
                      className="p-1 rounded hover:bg-muted text-muted-foreground"
                      aria-label={`Toggle ${cat.name} subcategories`}
                    >
                      {isExpanded ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
                    </button>
                  )}
                </div>
                {subs.length > 0 && isExpanded && (
                  <div className="pl-3 space-y-0.5 border-l border-border ml-2.5">
                    {subs.map((sub) => (
                      <button
                        key={sub.id}
                        type="button"
                        onClick={() => {
                          setSelectedCategory(cat.id);
                          setSelectedSubcategory(sub.id);
                        }}
                        className={`w-full text-left px-2 py-1 rounded text-[11px] transition-colors truncate ${
                          selectedSubcategory === sub.id ? "text-primary font-semibold bg-primary/10" : "text-muted-foreground hover:text-foreground"
                        }`}
                      >
                        {sub.name}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </CollapsibleContent>
      </Collapsible>

      <Separator />

      {/* Product Type Dropdown */}
      <div className="space-y-2">
        <label className="text-sm font-semibold block">Listing Format</label>
        <Select value={selectedProductType} onValueChange={setSelectedProductType}>
          <SelectTrigger className="h-9 text-xs"><SelectValue placeholder="All Types" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Formats & Types</SelectItem>
            {PRODUCT_TYPE_OPTIONS.map((t) => (
              <SelectItem key={t.value} value={t.value}>{t.label}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {/* Price Range Dropdown & Custom Bounds */}
      <Collapsible defaultOpen className="space-y-2">
        <CollapsibleTrigger className="flex w-full items-center justify-between text-sm font-semibold py-1">
          <span>Price Range (₦)</span>
          <ChevronDown className="w-4 h-4 text-muted-foreground" />
        </CollapsibleTrigger>
        <CollapsibleContent className="space-y-2">
          <Select value={priceFilter} onValueChange={setPriceFilter}>
            <SelectTrigger className="h-9 text-xs"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Any Price</SelectItem>
              <SelectItem value="free">Free Resources</SelectItem>
              <SelectItem value="under_5000">Under ₦5,000</SelectItem>
              <SelectItem value="5000_20000">₦5,000 – ₦20,000</SelectItem>
              <SelectItem value="above_20000">₦20,000+</SelectItem>
            </SelectContent>
          </Select>
          <div className="grid grid-cols-2 gap-2">
            <Input type="number" min="0" placeholder="Min ₦" className="h-8 text-xs" value={minPrice} onChange={(e) => setMinPrice(e.target.value)} />
            <Input type="number" min="0" placeholder="Max ₦" className="h-8 text-xs" value={maxPrice} onChange={(e) => setMaxPrice(e.target.value)} />
          </div>
        </CollapsibleContent>
      </Collapsible>

      <Separator />

      {/* Location & Trust */}
      <div className="space-y-3">
        <div>
          <label className="text-sm font-semibold block mb-1.5">Seller Location</label>
          <Select value={selectedState} onValueChange={setSelectedState}>
            <SelectTrigger className="h-9 text-xs"><SelectValue placeholder="All Nigeria" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All States</SelectItem>
              {NIGERIAN_STATES.map((st) => <SelectItem key={st} value={st}>{st}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>

        <label className="flex items-center gap-2 text-xs cursor-pointer pt-1">
          <Checkbox checked={verifiedOnly} onCheckedChange={(v) => setVerifiedOnly(Boolean(v))} />
          <span>KYC-Verified Stores Only</span>
        </label>
      </div>

      {/* Escrow Protection Callout */}
      <Card className="p-3 bg-primary/5 border-primary/20 space-y-1">
        <p className="text-xs font-bold flex items-center gap-1.5 text-primary">
          <Lock className="w-3.5 h-3.5" /> STEM Genius Escrow
        </p>
        <p className="text-[11px] text-muted-foreground leading-relaxed">
          Physical goods &amp; service payments are held securely via Stripe until delivery is confirmed.
        </p>
      </Card>
    </div>
  );

  const selectedCatName = categories.find((c) => c.id === selectedCategory)?.name;
  const featuredProducts = useMemo(() => products.filter((p) => p.is_featured).slice(0, 4), [products]);

  return (
    <div className="min-h-screen bg-background pb-12">
      {/* Sticky Modern Marketplace Header */}
      <header className="sticky top-0 z-30 border-b border-border bg-card/95 backdrop-blur-md">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 py-2.5 flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-2">
            <Button variant="ghost" size="sm" onClick={() => navigate("/dashboard")}>
              <ArrowLeft className="mr-1 h-4 w-4" /> Dashboard
            </Button>
            <span className="hidden md:inline-flex items-center gap-1.5 text-sm font-bold pl-2 border-l border-border">
              <Store className="w-4 h-4 text-primary" /> Marketplace
            </span>
          </div>

          {/* Unified Header Search + Quick Category Dropdown */}
          <div className="flex-1 max-w-xl min-w-[220px] flex items-center gap-1.5 order-last lg:order-none w-full lg:w-auto">
            <div className="w-36 hidden sm:block">
              <Select value={selectedCategory} onValueChange={(v) => { setSelectedCategory(v); setSelectedSubcategory("all"); }}>
                <SelectTrigger className="h-9 text-xs bg-muted/40"><SelectValue placeholder="Category" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Categories</SelectItem>
                  {categories.map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-muted-foreground absolute left-3 top-2.5" />
              <Input
                placeholder="Search textbooks, snacks, skincare, courses, services or stores..."
                className="pl-9 h-9 text-xs"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
            </div>
          </div>

          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" onClick={() => navigate("/my-orders")}>
              <Package className="w-4 h-4 sm:mr-1.5" /> <span className="hidden sm:inline">My Orders</span>
            </Button>
            <Button variant="outline" size="sm" className="relative" onClick={() => navigate("/cart")}>
              <ShoppingCart className="w-4 h-4 sm:mr-1.5" /> <span className="hidden sm:inline">Cart</span>
              {cartCount > 0 && <Badge className="ml-1 h-5 px-1.5 text-[10px]">{cartCount}</Badge>}
            </Button>
            <Button size="sm" onClick={() => navigate(user ? "/seller/dashboard" : "/seller/register")}>
              <Store className="w-4 h-4 sm:mr-1.5" /> <span className="hidden sm:inline">{user ? "Seller Centre" : "Become a Seller"}</span>
            </Button>
          </div>
        </div>
      </header>

      <div className="max-w-[1440px] mx-auto px-4 sm:px-6 pt-5 space-y-5">
        {!user && isPreviewAvailable && (
          <Alert className="border-primary/30 bg-primary/5">
            <AlertCircle className="h-4 w-4 text-primary" />
            <AlertDescription className="text-xs sm:text-sm">
              Browsing in preview mode. Sign in to add items to your cart, complete Escrow-protected checkout, or open your verified store.
            </AlertDescription>
          </Alert>
        )}

        {/* Main 2-Column Marketplace Layout */}
        <div className="flex gap-6 items-start">
          {/* Collapsible Desktop Filter Sidebar */}
          {sidebarOpen && (
            <aside className="hidden lg:block w-64 xl:w-72 shrink-0 sticky top-20 rounded-xl border border-border bg-card p-4 shadow-sm">
              <SidebarFilterBody />
            </aside>
          )}

          {/* Right Main Catalogue Content */}
          <div className="flex-1 min-w-0 space-y-6">
            {/* Compact Hero / Escrow Trust Strip */}
            <div className="rounded-2xl border border-border bg-gradient-to-r from-primary/10 via-card to-accent/10 p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <Badge variant="outline" className="text-[10px] border-primary/30 text-primary bg-background/60">Multi-Vendor Commerce</Badge>
                  <Badge className="text-[10px] bg-emerald-500/15 text-emerald-500 border-0 gap-1">
                    <ShieldCheck className="w-3 h-3" /> Escrow Protected
                  </Badge>
                </div>
                <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight">STEM Genius Marketplace</h1>
                <p className="text-xs sm:text-sm text-muted-foreground max-w-2xl">
                  Books, video &amp; audio courses, past questions, snacks, beauty, fashion, gadgets &amp; verified services.
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <Button variant="outline" size="sm" className="hidden lg:inline-flex" onClick={() => setSidebarOpen((v) => !v)}>
                  {sidebarOpen ? <PanelLeftClose className="w-4 h-4 mr-1.5" /> : <PanelLeftOpen className="w-4 h-4 mr-1.5" />}
                  {sidebarOpen ? "Hide Filters" : "Show Filters"}
                </Button>
                <Sheet open={mobileFilterOpen} onOpenChange={setMobileFilterOpen}>
                  <SheetTrigger asChild>
                    <Button variant="outline" size="sm" className="lg:hidden">
                      <SlidersHorizontal className="w-4 h-4 mr-1.5" />
                      Filters {activeFilterCount > 0 ? `(${activeFilterCount})` : ""}
                    </Button>
                  </SheetTrigger>
                  <SheetContent side="left" className="w-80 overflow-y-auto">
                    <SheetHeader className="mb-4">
                      <SheetTitle>Filter Marketplace</SheetTitle>
                    </SheetHeader>
                    <SidebarFilterBody />
                  </SheetContent>
                </Sheet>
              </div>
            </div>

            {/* Verified Storefronts Shelf */}
            {stores.length > 0 && (
              <section className="space-y-2.5">
                <h2 className="text-sm font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                  <Store className="w-4 h-4 text-primary" /> Verified &amp; Featured Stores
                </h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
                  {stores.slice(0, 4).map((st) => (
                    <Card
                      key={st.id}
                      onClick={() => navigate(`/marketplace/store/${st.store_slug}`)}
                      className="p-3.5 border-border/70 hover:border-primary/40 cursor-pointer transition-all flex items-center gap-3"
                    >
                      <div className="w-11 h-11 rounded-xl bg-muted overflow-hidden shrink-0 flex items-center justify-center">
                        {st.logo_url ? <img src={st.logo_url} alt={st.store_name} className="w-full h-full object-cover" /> : <Store className="w-5 h-5 text-primary" />}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1">
                          <p className="font-bold text-sm truncate">{st.store_name}</p>
                          {st.is_verified && <ShieldCheck className="w-3.5 h-3.5 text-emerald-500 shrink-0" />}
                        </div>
                        <p className="text-[11px] text-muted-foreground truncate">{st.tagline || st.description || "Verified Seller"}</p>
                        {st.location_state && (
                          <p className="text-[10px] text-muted-foreground flex items-center gap-1 mt-0.5"><MapPin className="w-2.5 h-2.5" /> {st.location_state}</p>
                        )}
                      </div>
                    </Card>
                  ))}
                </div>
              </section>
            )}

            {/* Featured Picks */}
            {featuredProducts.length > 0 && selectedCategory === "all" && !searchQuery && (
              <section className="space-y-2.5">
                <h2 className="text-sm font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                  <Sparkles className="w-4 h-4 text-amber-500" /> Highlighted Picks
                </h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5">
                  {featuredProducts.map((p) => (
                    <Card key={p.id} className="overflow-hidden border-primary/25 bg-primary/5 flex flex-col">
                      <div className="aspect-[16/10] bg-muted cursor-pointer overflow-hidden" onClick={() => handleOpenProduct(p.id)}>
                        {p.cover_image_url ? <img src={p.cover_image_url} alt={p.title} className="w-full h-full object-cover" /> : null}
                      </div>
                      <div className="p-3.5 flex-1 flex flex-col justify-between gap-2">
                        <div>
                          <Badge className="mb-1 text-[10px] bg-amber-500/15 text-amber-500 border-0"><Tag className="w-3 h-3 mr-1" /> Featured</Badge>
                          <h3 className="font-bold text-sm line-clamp-1 cursor-pointer hover:text-primary" onClick={() => handleOpenProduct(p.id)}>{p.title}</h3>
                        </div>
                        <p className="font-extrabold text-primary text-sm">{p.is_free ? "Free" : `₦${Number(p.price).toLocaleString()}`}</p>
                      </div>
                    </Card>
                  ))}
                </div>
              </section>
            )}

            {/* Listings Toolbar & Active Filter Chips */}
            <div className="flex flex-wrap items-center justify-between gap-3 pb-2 border-b border-border/70">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base font-bold">
                  {selectedCatName ? selectedCatName : "All Listings"} <span className="text-muted-foreground font-normal text-sm">({filteredProducts.length})</span>
                </h2>
                {selectedCatName && (
                  <Badge variant="secondary" className="gap-1 text-xs">
                    {selectedCatName}
                    <button type="button" onClick={() => { setSelectedCategory("all"); setSelectedSubcategory("all"); }}><X className="w-3 h-3" /></button>
                  </Badge>
                )}
                {selectedProductType !== "all" && (
                  <Badge variant="secondary" className="gap-1 text-xs capitalize">
                    {selectedProductType.replace(/_/g, " ")}
                    <button type="button" onClick={() => setSelectedProductType("all")}><X className="w-3 h-3" /></button>
                  </Badge>
                )}
                {verifiedOnly && (
                  <Badge variant="secondary" className="gap-1 text-xs">
                    Verified Only
                    <button type="button" onClick={() => setVerifiedOnly(false)}><X className="w-3 h-3" /></button>
                  </Badge>
                )}
              </div>

              <div className="w-48">
                <Select value={sortBy} onValueChange={setSortBy}>
                  <SelectTrigger className="h-9 text-xs"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="newest">Sort: Newest Arrivals</SelectItem>
                    <SelectItem value="featured">Sort: Featured First</SelectItem>
                    <SelectItem value="popular">Sort: Most Popular</SelectItem>
                    <SelectItem value="rating">Sort: Highest Rated</SelectItem>
                    <SelectItem value="price_asc">Price: Low to High</SelectItem>
                    <SelectItem value="price_desc">Price: High to Low</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            {/* Product Grid */}
            {isLoading ? (
              <div className="py-16 flex justify-center"><Loader2 className="w-8 h-8 animate-spin text-primary" /></div>
            ) : filteredProducts.length === 0 ? (
              <Card className="p-12 text-center border-dashed">
                <Package className="w-12 h-12 mx-auto mb-3 text-muted-foreground/30" />
                <p className="font-semibold">No listings match your filters</p>
                <p className="text-xs text-muted-foreground mt-1 mb-4">Adjust the sidebar filters or search keyword to see more items.</p>
                <Button variant="outline" size="sm" onClick={resetAllFilters}>Reset All Filters</Button>
              </Card>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
                {filteredProducts.map((p) => {
                  const st = storeByUserId.get(p.author_id);
                  const outOfStock = p.requires_delivery && (p.stock_quantity ?? 0) <= 0;
                  const discountPct =
                    p.compare_at_price && Number(p.compare_at_price) > Number(p.price)
                      ? Math.round(((Number(p.compare_at_price) - Number(p.price)) / Number(p.compare_at_price)) * 100)
                      : 0;

                  return (
                    <Card key={p.id} className="overflow-hidden border-border/70 flex flex-col hover:border-primary/40 hover:shadow-md transition-all group">
                      <div className="aspect-[4/3] bg-muted relative overflow-hidden cursor-pointer" onClick={() => handleOpenProduct(p.id)}>
                        {p.cover_image_url ? (
                          <img src={p.cover_image_url} alt={p.title} className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300" />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-primary/10 to-accent/10">
                            <Package className="w-10 h-10 text-muted-foreground/30" />
                          </div>
                        )}
                        {p.is_free && <Badge className="absolute top-2 left-2 text-[10px]">FREE</Badge>}
                        {discountPct > 0 && !p.is_free && (
                          <Badge className="absolute top-2 left-2 text-[10px] bg-emerald-500 text-white border-0">-{discountPct}%</Badge>
                        )}
                        {outOfStock && <Badge variant="destructive" className="absolute top-2 right-2 text-[10px]">Out of Stock</Badge>}
                      </div>

                      <div className="p-4 flex-1 flex flex-col justify-between space-y-3">
                        <div>
                          <div className="flex flex-wrap gap-1 mb-1.5">
                            <Badge variant="outline" className="text-[10px]">{p.category}</Badge>
                            <Badge variant="secondary" className="text-[10px] capitalize">{p.product_type.replace(/_/g, " ")}</Badge>
                          </div>
                          <h3 className="font-bold text-sm line-clamp-2 cursor-pointer hover:text-primary" onClick={() => handleOpenProduct(p.id)}>
                            {p.title}
                          </h3>
                          {st && (
                            <button
                              type="button"
                              onClick={() => navigate(`/marketplace/store/${st.store_slug}`)}
                              className="text-[11px] text-muted-foreground hover:text-primary flex items-center gap-1 mt-1"
                            >
                              <span className="truncate">{st.store_name}</span>
                              {st.is_verified && <ShieldCheck className="w-3 h-3 text-emerald-500 shrink-0" />}
                            </button>
                          )}
                          <div className="flex items-center justify-between mt-1.5 text-[11px] text-muted-foreground">
                            {p.reviews_count > 0 ? (
                              <span className="flex items-center gap-1"><Star className="w-3 h-3 text-amber-500 fill-amber-500" /> {p.rating_average} ({p.reviews_count})</span>
                            ) : (
                              <span>New Listing</span>
                            )}
                            {!p.is_free && (
                              <span className="flex items-center gap-0.5 text-[10px] text-emerald-600">
                                <Lock className="w-2.5 h-2.5" /> Escrow
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center justify-between pt-2 border-t border-border/60 gap-2">
                          <div>
                            <span className="font-extrabold text-primary text-base">
                              {p.is_free ? "Free" : `₦${Number(p.price).toLocaleString()}`}
                            </span>
                            {p.compare_at_price && Number(p.compare_at_price) > Number(p.price) && (
                              <span className="text-[11px] text-muted-foreground line-through ml-1.5">
                                ₦{Number(p.compare_at_price).toLocaleString()}
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <Button
                              size="icon"
                              variant="ghost"
                              className="h-8 w-8"
                              title="Share product link"
                              onClick={(e) => handleShareProduct(e, p)}
                            >
                              <Share2 className="w-3.5 h-3.5" />
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={outOfStock}
                              className="h-8 text-xs shrink-0"
                              onClick={() => {
                                addToCart({
                                  bookId: p.id,
                                  title: p.title,
                                  price: p.is_free ? 0 : Number(p.price),
                                  quantity: 1,
                                  coverImage: p.cover_image_url,
                                  productType: p.product_type,
                                  requiresDelivery: Boolean(p.requires_delivery),
                                  deliveryFee: Number(p.delivery_fee || 0),
                                  sellerUserId: p.author_id,
                                  storeName: st?.store_name || null,
                                });
                                toast.success(`Added "${p.title}" to cart`);
                              }}
                            >
                              <ShoppingCart className="w-3.5 h-3.5 mr-1" /> Add
                            </Button>
                          </div>
                        </div>
                      </div>
                    </Card>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
