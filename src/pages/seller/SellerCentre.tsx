import { useCallback, useEffect, useState } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { Loader2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import {
  MarketplaceProduct,
  ProductCategory,
  ProductCollection,
  ProductSubcategory,
  ProductVariant,
  SellerDocument,
  SellerKycRecord,
  SellerProfile,
  SellerStore,
  SellerWallet,
  fetchMarketplaceCategories,
  fetchMySellerWorkspace,
} from "@/lib/marketplaceService";
import { SellerSection, SellerSidebar } from "@/components/seller/SellerSidebar";
import { SellerCatalogueModule } from "@/components/seller/SellerCatalogueModule";
import { SellerOperationsModule } from "@/components/seller/SellerOperationsModule";

const db = supabase as any;

export default function SellerCentre() {
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const initialTab = (searchParams.get("tab") as SellerSection) || (location.pathname === "/seller/catalogue" ? "catalogue" : "overview");

  const [section, setSection] = useState<SellerSection>(initialTab);
  const [loading, setLoading] = useState(true);

  const [seller, setSeller] = useState<SellerProfile | null>(null);
  const [store, setStore] = useState<SellerStore | null>(null);
  const [kyc, setKyc] = useState<SellerKycRecord | null>(null);
  const [documents, setDocuments] = useState<SellerDocument[]>([]);
  const [wallet, setWallet] = useState<SellerWallet | null>(null);

  const [categories, setCategories] = useState<ProductCategory[]>([]);
  const [subcategories, setSubcategories] = useState<ProductSubcategory[]>([]);
  const [products, setProducts] = useState<MarketplaceProduct[]>([]);
  const [variantsByProduct, setVariantsByProduct] = useState<Record<string, ProductVariant[]>>({});
  const [collections, setCollections] = useState<ProductCollection[]>([]);
  const [collectionLinks, setCollectionLinks] = useState<{ collection_id: string; product_id: string }[]>([]);
  const [orderItems, setOrderItems] = useState<any[]>([]);
  const [ledger, setLedger] = useState<any[]>([]);
  const [payouts, setPayouts] = useState<any[]>([]);
  const [promotions, setPromotions] = useState<any[]>([]);
  const [reviews, setReviews] = useState<any[]>([]);
  const [disputes, setDisputes] = useState<any[]>([]);

  useEffect(() => {
    if (location.pathname === "/seller/catalogue") setSection("catalogue");
  }, [location.pathname]);

  const loadAll = useCallback(async () => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.user) {
        navigate("/seller/login");
        return;
      }
      const uid = session.user.id;
      const ws = await fetchMySellerWorkspace();

      if (!ws.sellerProfile || ws.sellerProfile.application_status === "draft") {
        navigate("/seller/onboarding");
        return;
      }
      if (ws.sellerProfile.application_status !== "approved") {
        navigate("/seller/verification");
        return;
      }

      setSeller(ws.sellerProfile);
      setStore(ws.store);
      setKyc(ws.kycRecord);
      setDocuments(ws.documents);
      setWallet(ws.wallet);

      const [catData, prodsRes, colsRes, ordRes, ledRes, payRes, promoRes, dispRes] = await Promise.all([
        fetchMarketplaceCategories(false),
        db.from("books").select("*").eq("author_id", uid).order("created_at", { ascending: false }),
        db.from("product_collections").select("*").eq("user_id", uid).order("display_order", { ascending: true }),
        db
          .from("marketplace_order_items")
          .select("*, marketplace_orders(order_number, payment_status, delivery_address, delivery_city, delivery_state, delivery_phone)")
          .eq("seller_user_id", uid)
          .order("created_at", { ascending: false }),
        db.from("seller_ledger_transactions").select("*").eq("user_id", uid).order("created_at", { ascending: false }).limit(50),
        db.from("seller_payouts").select("*").eq("user_id", uid).order("created_at", { ascending: false }),
        db.from("marketplace_promotions").select("*").eq("user_id", uid).order("created_at", { ascending: false }),
        db.from("marketplace_disputes").select("*").or(`reporter_id.eq.${uid},seller_user_id.eq.${uid}`).order("created_at", { ascending: false }),
      ]);

      setCategories(catData.categories);
      setSubcategories(catData.subcategories);
      const loadedProds: MarketplaceProduct[] = prodsRes.data || [];
      setProducts(loadedProds);
      const loadedCols: ProductCollection[] = colsRes.data || [];
      setCollections(loadedCols);

      const prodIds = loadedProds.map((p) => p.id);
      if (prodIds.length > 0) {
        const [varRes, revRes] = await Promise.all([
          db.from("product_variants").select("*").in("product_id", prodIds),
          db.from("product_reviews").select("*").in("product_id", prodIds).order("created_at", { ascending: false }),
        ]);
        const vMap: Record<string, ProductVariant[]> = {};
        for (const v of varRes.data || []) {
          vMap[v.product_id] = [...(vMap[v.product_id] || []), v];
        }
        setVariantsByProduct(vMap);
        const prodTitleMap = new Map(loadedProds.map((p) => [p.id, p.title]));
        setReviews((revRes.data || []).map((r: any) => ({ ...r, product_title: prodTitleMap.get(r.product_id) })));
      } else {
        setVariantsByProduct({});
        setReviews([]);
      }

      if (loadedCols.length > 0) {
        const { data: links } = await db
          .from("collection_products")
          .select("collection_id, product_id")
          .in("collection_id", loadedCols.map((c) => c.id));
        setCollectionLinks(links || []);
      } else {
        setCollectionLinks([]);
      }

      const rawOrders = ordRes.data || [];
      const buyerIds = Array.from(new Set(rawOrders.map((o: any) => o.buyer_id).filter(Boolean))) as string[];
      let buyerMap = new Map<string, string>();
      if (buyerIds.length > 0) {
        const { data: profs } = await supabase.from("profiles").select("id, name").in("id", buyerIds);
        buyerMap = new Map((profs || []).map((p) => [p.id, p.name]));
      }
      setOrderItems(rawOrders.map((o: any) => ({ ...o, buyer_name: buyerMap.get(o.buyer_id) || "Customer" })));
      setLedger(ledRes.data || []);
      setPayouts(payRes.data || []);
      setPromotions(promoRes.data || []);
      setDisputes(dispRes.data || []);
    } catch (err: any) {
      toast.error(err.message || "Failed to load Seller Centre");
    } finally {
      setLoading(false);
    }
  }, [navigate]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  if (loading) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <Loader2 className="w-8 h-8 animate-spin text-primary" />
      </div>
    );
  }

  if (!seller) return null;

  const pendingOrdersCount = orderItems.filter(
    (o) =>
      o.marketplace_orders?.payment_status === "paid" &&
      ["pending", "processing", "booking_requested", "accepted", "in_progress"].includes(o.fulfilment_status)
  ).length;
  const lowStockCount = products.filter(
    (p) => p.requires_delivery && (p.stock_quantity ?? 0) <= (p.low_stock_threshold ?? 5)
  ).length;

  const isCatalogueSection = section === "catalogue" || section === "products" || section === "collections" || section === "inventory";

  return (
    <div className="min-h-screen bg-background flex w-full">
      <SellerSidebar
        activeSection={section}
        onChange={setSection}
        storeName={store?.store_name || seller.business_name || "My Store"}
        storeSlug={store?.store_slug}
        isVerified={store?.is_verified}
        pendingOrdersCount={pendingOrdersCount}
        lowStockCount={lowStockCount}
        onOpenStorefront={() => {
          if (store?.store_slug) navigate(`/marketplace/store/${store.store_slug}`);
          else navigate("/marketplace");
        }}
        onSignOut={async () => {
          await supabase.auth.signOut();
          navigate("/seller/login");
        }}
      />

      <main className="flex-1 min-w-0 overflow-y-auto pt-12 lg:pt-0">
        <div className="max-w-7xl mx-auto p-4 sm:p-6 lg:p-8">
          {isCatalogueSection ? (
            <SellerCatalogueModule
              mode={section as "catalogue" | "products" | "collections" | "inventory"}
              seller={seller}
              store={store}
              categories={categories}
              subcategories={subcategories}
              products={products}
              collections={collections}
              collectionProductLinks={collectionLinks}
              variantsByProduct={variantsByProduct}
              onRefresh={loadAll}
              onNavigateSection={setSection}
            />
          ) : (
            <SellerOperationsModule
              section={section}
              seller={seller}
              store={store}
              kyc={kyc}
              documents={documents}
              wallet={wallet}
              products={products}
              orderItems={orderItems}
              ledger={ledger}
              payouts={payouts}
              promotions={promotions}
              reviews={reviews}
              disputes={disputes}
              onRefresh={loadAll}
              onNavigateSection={setSection}
            />
          )}
        </div>
      </main>
    </div>
  );
}
