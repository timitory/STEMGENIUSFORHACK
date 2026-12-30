import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import {
  ArrowLeft, ShieldCheck, MapPin, Star, Search, ShoppingCart, Package,
  Store, Loader2, Eye, Tag
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { toast } from "sonner";
import {
  MarketplaceProduct,
  ProductCollection,
  SellerStore,
  addToCart,
  getCartItems,
  subscribeCart,
} from "@/lib/marketplaceService";

const db = supabase as any;

export default function StorefrontPage() {
  const { slug } = useParams();
  const navigate = useNavigate();

  const [loading, setLoading] = useState(true);
  const [store, setStore] = useState<SellerStore | null>(null);
  const [products, setProducts] = useState<MarketplaceProduct[]>([]);
  const [collections, setCollections] = useState<ProductCollection[]>([]);
  const [collectionLinks, setCollectionLinks] = useState<{ collection_id: string; product_id: string }[]>([]);
  const [reviews, setReviews] = useState<any[]>([]);
  const [search, setSearch] = useState("");
  const [activeCollection, setActiveCollection] = useState("all");
  const [cartCount, setCartCount] = useState(() => getCartItems().reduce((s, i) => s + i.quantity, 0));

  useEffect(() => subscribeCart((items) => setCartCount(items.reduce((s, i) => s + i.quantity, 0))), []);

  useEffect(() => {
    const loadStorefront = async () => {
      setLoading(true);
      try {
        const { data: st, error } = await db
          .from("seller_stores")
          .select("*")
          .eq("store_slug", slug)
          .maybeSingle();

        if (error) throw error;
        if (!st) {
          setStore(null);
          return;
        }
        setStore(st);
        db.rpc("increment_store_views", { p_store_id: st.id }).then(() => {}, () => {});

        const [prodsRes, colsRes, revRes] = await Promise.all([
          db
            .from("books")
            .select("*")
            .eq("author_id", st.user_id)
            .eq("is_approved", true)
            .eq("is_archived", false)
            .order("created_at", { ascending: false }),
          db
            .from("product_collections")
            .select("*")
            .eq("store_id", st.id)
            .eq("is_published", true)
            .order("display_order", { ascending: true }),
          db.from("seller_reviews").select("*").eq("store_id", st.id).order("created_at", { ascending: false }),
        ]);

        setProducts(prodsRes.data || []);
        const cols = colsRes.data || [];
        setCollections(cols);
        setReviews(revRes.data || []);

        if (cols.length > 0) {
          const { data: links } = await db
            .from("collection_products")
            .select("collection_id, product_id")
            .in("collection_id", cols.map((c: any) => c.id));
          setCollectionLinks(links || []);
        }
      } catch (err: any) {
        toast.error(err.message || "Failed to load storefront");
      } finally {
        setLoading(false);
      }
    };
    if (slug) loadStorefront();
  }, [slug]);

  if (loading) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <Loader2 className="w-8 h-8 animate-spin text-primary" />
      </div>
    );
  }

  if (!store || !store.is_active) {
    return (
      <div className="min-h-screen bg-background flex flex-col items-center justify-center p-6 text-center space-y-4">
        <Store className="w-14 h-14 text-muted-foreground/40" />
        <h1 className="text-2xl font-bold">Storefront Unavailable</h1>
        <p className="text-sm text-muted-foreground max-w-md">
          This store is either pending approval, temporarily unavailable, or the URL has changed.
        </p>
        <Button onClick={() => navigate("/marketplace")}>Back to Marketplace</Button>
      </div>
    );
  }

  const colProductSet =
    activeCollection === "all"
      ? null
      : new Set(collectionLinks.filter((l) => l.collection_id === activeCollection).map((l) => l.product_id));

  const visibleProducts = products.filter((p) => {
    if (colProductSet && !colProductSet.has(p.id)) return false;
    if (search.trim()) {
      const q = search.toLowerCase();
      return p.title.toLowerCase().includes(q) || (p.description || "").toLowerCase().includes(q) || p.category.toLowerCase().includes(q);
    }
    return true;
  });

  return (
    <div className="min-h-screen bg-background pb-14">
      <header className="sticky top-0 z-30 border-b border-border bg-card/90 backdrop-blur-md">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-3">
          <Button variant="ghost" size="sm" onClick={() => navigate("/marketplace")}>
            <ArrowLeft className="w-4 h-4 mr-1.5" /> Marketplace
          </Button>
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" className="relative" onClick={() => navigate("/cart")}>
              <ShoppingCart className="w-4 h-4 mr-1.5" /> Cart
              {cartCount > 0 && <Badge className="ml-1.5 h-5 px-1.5 text-[10px]">{cartCount}</Badge>}
            </Button>
          </div>
        </div>
      </header>

      {/* Banner & Identity */}
      <div className="relative bg-muted border-b border-border">
        <div className="h-44 sm:h-60 w-full overflow-hidden bg-gradient-to-r from-primary/20 via-primary/10 to-accent/15">
          {store.banner_url && <img src={store.banner_url} alt={store.store_name} className="w-full h-full object-cover" />}
        </div>
        <div className="max-w-7xl mx-auto px-4 sm:px-6 pb-6">
          <div className="flex flex-col sm:flex-row sm:items-end gap-4 -mt-10 sm:-mt-12 relative z-10">
            <div className="w-20 h-20 sm:w-24 sm:h-24 rounded-2xl bg-card border-4 border-background shadow-md overflow-hidden shrink-0 flex items-center justify-center">
              {store.logo_url ? (
                <img src={store.logo_url} alt={store.store_name} className="w-full h-full object-cover" />
              ) : (
                <Store className="w-9 h-9 text-primary" />
              )}
            </div>
            <div className="flex-1 min-w-0 pt-2">
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-2xl sm:text-3xl font-extrabold truncate">{store.store_name}</h1>
                {store.is_verified && (
                  <Badge className="bg-emerald-500/15 text-emerald-500 border-0 gap-1">
                    <ShieldCheck className="w-3.5 h-3.5" /> Verified Seller
                  </Badge>
                )}
              </div>
              {store.tagline && <p className="text-sm text-muted-foreground mt-0.5">{store.tagline}</p>}
              <div className="flex flex-wrap items-center gap-4 text-xs text-muted-foreground mt-2">
                {(store.location_city || store.location_state) && (
                  <span className="flex items-center gap-1"><MapPin className="w-3.5 h-3.5" /> {[store.location_city, store.location_state].filter(Boolean).join(", ")}</span>
                )}
                <span className="flex items-center gap-1"><Package className="w-3.5 h-3.5" /> {products.length} listings</span>
                <span className="flex items-center gap-1"><Eye className="w-3.5 h-3.5" /> {store.views_count || 0} store views</span>
                <span className="flex items-center gap-1"><Star className="w-3.5 h-3.5 text-amber-500" /> {store.rating_average || 0} ({store.reviews_count || 0})</span>
              </div>
            </div>
          </div>
          {store.announcement && (
            <div className="mt-4 p-3 rounded-xl bg-primary/10 border border-primary/20 text-xs font-medium text-primary flex items-center gap-2">
              <Tag className="w-4 h-4 shrink-0" /> {store.announcement}
            </div>
          )}
        </div>
      </div>

      <main className="max-w-7xl mx-auto px-4 sm:px-6 pt-6 space-y-6">
        <Tabs defaultValue="catalogue">
          <TabsList>
            <TabsTrigger value="catalogue">Catalogue ({products.length})</TabsTrigger>
            <TabsTrigger value="collections">Collections ({collections.length})</TabsTrigger>
            <TabsTrigger value="about">About & Policies</TabsTrigger>
            <TabsTrigger value="reviews">Store Reviews ({reviews.length})</TabsTrigger>
          </TabsList>

          <TabsContent value="catalogue" className="space-y-4 mt-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex gap-1.5 overflow-x-auto pb-1">
                <button
                  type="button"
                  onClick={() => setActiveCollection("all")}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap ${
                    activeCollection === "all" ? "bg-primary text-primary-foreground" : "bg-secondary text-muted-foreground"
                  }`}
                >
                  All Products
                </button>
                {collections.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setActiveCollection(c.id)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap ${
                      activeCollection === c.id ? "bg-primary text-primary-foreground" : "bg-secondary text-muted-foreground"
                    }`}
                  >
                    {c.name}
                  </button>
                ))}
              </div>
              <div className="relative w-full sm:w-64">
                <Search className="w-4 h-4 text-muted-foreground absolute left-3 top-2.5" />
                <Input placeholder="Search this store..." className="pl-9 h-9 text-xs" value={search} onChange={(e) => setSearch(e.target.value)} />
              </div>
            </div>

            {visibleProducts.length === 0 ? (
              <Card className="p-10 text-center text-sm text-muted-foreground">No matching items in this store yet.</Card>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                {visibleProducts.map((p) => (
                  <Card key={p.id} className="overflow-hidden border-border/70 flex flex-col hover:border-primary/40 transition-colors">
                    <div className="aspect-[4/3] bg-muted cursor-pointer overflow-hidden" onClick={() => navigate(`/marketplace/book/${p.id}`)}>
                      {p.cover_image_url ? (
                        <img src={p.cover_image_url} alt={p.title} className="w-full h-full object-cover" />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center"><Package className="w-8 h-8 text-muted-foreground/30" /></div>
                      )}
                    </div>
                    <div className="p-4 flex-1 flex flex-col justify-between space-y-3">
                      <div>
                        <div className="flex gap-1.5 flex-wrap mb-1.5">
                          <Badge variant="outline" className="text-[10px]">{p.category}</Badge>
                          <Badge variant="secondary" className="text-[10px] capitalize">{p.product_type}</Badge>
                        </div>
                        <h3 className="font-bold text-sm line-clamp-2 cursor-pointer hover:text-primary" onClick={() => navigate(`/marketplace/book/${p.id}`)}>{p.title}</h3>
                      </div>
                      <div className="flex items-center justify-between pt-2 border-t border-border/50">
                        <span className="font-extrabold text-primary">{p.is_free ? "Free" : `₦${Number(p.price).toLocaleString()}`}</span>
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-8 text-xs"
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
                              storeName: store.store_name,
                            });
                            toast.success(`Added "${p.title}" to cart`);
                          }}
                        >
                          <ShoppingCart className="w-3.5 h-3.5 mr-1" /> Add
                        </Button>
                      </div>
                    </div>
                  </Card>
                ))}
              </div>
            )}
          </TabsContent>

          <TabsContent value="collections" className="mt-4">
            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {collections.map((c) => (
                <Card key={c.id} className="overflow-hidden cursor-pointer hover:border-primary/40" onClick={() => setActiveCollection(c.id)}>
                  <div className="h-36 bg-muted">
                    {c.cover_image_url ? <img src={c.cover_image_url} alt={c.name} className="w-full h-full object-cover" /> : null}
                  </div>
                  <div className="p-4">
                    <h3 className="font-bold text-sm">{c.name}</h3>
                    <p className="text-xs text-muted-foreground mt-1">{c.description}</p>
                  </div>
                </Card>
              ))}
            </div>
          </TabsContent>

          <TabsContent value="about" className="mt-4">
            <Card className="p-6 space-y-4 text-sm">
              <div>
                <h3 className="font-bold mb-1">Store Description</h3>
                <p className="text-muted-foreground">{store.description || "No store description provided."}</p>
              </div>
              <div className="grid sm:grid-cols-2 gap-4">
                <div>
                  <h4 className="font-semibold text-xs uppercase text-muted-foreground">Shipping & Fulfilment Policy</h4>
                  <p className="text-xs mt-1">{store.policies?.shipping || "Contact store via order chat for custom arrangements."}</p>
                </div>
                <div>
                  <h4 className="font-semibold text-xs uppercase text-muted-foreground">Returns & Refunds</h4>
                  <p className="text-xs mt-1">{store.policies?.returns || "Covered by STEM Genius Customer Protection Policy."}</p>
                </div>
              </div>
            </Card>
          </TabsContent>

          <TabsContent value="reviews" className="mt-4 space-y-3">
            {reviews.length === 0 ? (
              <Card className="p-8 text-center text-xs text-muted-foreground">No store reviews yet.</Card>
            ) : (
              reviews.map((r) => (
                <Card key={r.id} className="p-4 text-xs space-y-1">
                  <p className="font-semibold">{"⭐".repeat(r.rating)}</p>
                  <p className="text-muted-foreground">{r.comment}</p>
                </Card>
              ))
            )}
          </TabsContent>
        </Tabs>
      </main>
    </div>
  );
}
