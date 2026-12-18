import { useState } from "react";
import {
  LayoutDashboard, Grid, PackagePlus, FolderKanban, ShoppingBag, Boxes,
  Users, Store, Tag, Wallet, Banknote, BarChart3, Star, MessageSquare,
  LifeBuoy, ShieldCheck, Settings, ChevronLeft, ChevronRight, ExternalLink, LogOut, Menu, X, Truck
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

export type SellerSection =
  | "overview"
  | "catalogue"
  | "products"
  | "collections"
  | "orders"
  | "delivery_settings"
  | "inventory"
  | "customers"
  | "store"
  | "promotions"
  | "finances"
  | "payouts"
  | "analytics"
  | "reviews"
  | "messages"
  | "support"
  | "compliance"
  | "settings";

export const SELLER_NAV_ITEMS: { id: SellerSection; label: string; icon: React.ElementType }[] = [
  { id: "overview", label: "Overview", icon: LayoutDashboard },
  { id: "catalogue", label: "Catalogue", icon: Grid },
  { id: "products", label: "Products", icon: PackagePlus },
  { id: "collections", label: "Collections", icon: FolderKanban },
  { id: "orders", label: "Orders & Fulfilment", icon: ShoppingBag },
  { id: "delivery_settings", label: "Delivery & Zones", icon: Truck },
  { id: "inventory", label: "Inventory", icon: Boxes },
  { id: "customers", label: "Customers", icon: Users },
  { id: "store", label: "My Store", icon: Store },
  { id: "promotions", label: "Promotions", icon: Tag },
  { id: "finances", label: "Finances", icon: Wallet },
  { id: "payouts", label: "Payouts", icon: Banknote },
  { id: "analytics", label: "Analytics", icon: BarChart3 },
  { id: "reviews", label: "Reviews & Ratings", icon: Star },
  { id: "messages", label: "Messages", icon: MessageSquare },
  { id: "support", label: "Support Centre", icon: LifeBuoy },
  { id: "compliance", label: "Documents & Compliance", icon: ShieldCheck },
  { id: "settings", label: "Account Settings", icon: Settings },
];

interface SellerSidebarProps {
  activeSection: SellerSection;
  onChange: (section: SellerSection) => void;
  storeName: string;
  storeSlug?: string;
  isVerified?: boolean;
  pendingOrdersCount?: number;
  lowStockCount?: number;
  onSignOut: () => void;
  onOpenStorefront: () => void;
}

export function SellerSidebar({
  activeSection,
  onChange,
  storeName,
  isVerified,
  pendingOrdersCount = 0,
  lowStockCount = 0,
  onSignOut,
  onOpenStorefront,
}: SellerSidebarProps) {
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);

  return (
    <>
      <div className="lg:hidden fixed top-3 left-3 z-50">
        <Button size="icon" variant="outline" className="bg-card shadow-md" onClick={() => setMobileOpen(!mobileOpen)}>
          {mobileOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
        </Button>
      </div>

      {mobileOpen && (
        <div className="fixed inset-0 z-40 bg-black/50 lg:hidden" onClick={() => setMobileOpen(false)} />
      )}

      <aside
        className={cn(
          "h-screen sticky top-0 z-40 flex flex-col border-r border-border bg-card transition-all duration-200 shrink-0",
          "fixed lg:static inset-y-0 left-0",
          mobileOpen ? "translate-x-0" : "-translate-x-full lg:translate-x-0",
          collapsed ? "w-16" : "w-64"
        )}
      >
        <div className="h-16 px-3 flex items-center gap-2.5 border-b border-border shrink-0">
          <div className="w-9 h-9 rounded-lg bg-primary text-primary-foreground flex items-center justify-center shrink-0">
            <Store className="w-4 h-4" />
          </div>
          {!collapsed && (
            <div className="min-w-0 flex-1">
              <p className="text-sm font-bold truncate leading-tight">{storeName || "Seller Centre"}</p>
              <div className="flex items-center gap-1 mt-0.5">
                <span className="text-[10px] text-muted-foreground">Seller Centre</span>
                {isVerified && <Badge className="h-4 px-1 text-[9px] bg-emerald-500/15 text-emerald-500 border-0">Verified</Badge>}
              </div>
            </div>
          )}
        </div>

        <nav className="flex-1 overflow-y-auto py-3 px-2 space-y-0.5">
          {SELLER_NAV_ITEMS.map((item) => {
            const active = activeSection === item.id;
            const badgeVal =
              item.id === "orders" && pendingOrdersCount > 0
                ? pendingOrdersCount
                : item.id === "inventory" && lowStockCount > 0
                  ? lowStockCount
                  : 0;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  onChange(item.id);
                  setMobileOpen(false);
                }}
                title={collapsed ? item.label : undefined}
                className={cn(
                  "w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs font-medium transition-colors",
                  active
                    ? "bg-primary/10 text-primary font-semibold"
                    : "text-muted-foreground hover:bg-muted hover:text-foreground"
                )}
              >
                <item.icon className="w-4 h-4 shrink-0" />
                {!collapsed && (
                  <>
                    <span className="flex-1 text-left truncate">{item.label}</span>
                    {badgeVal > 0 && (
                      <Badge variant="secondary" className="h-4 px-1.5 text-[10px]">
                        {badgeVal}
                      </Badge>
                    )}
                  </>
                )}
              </button>
            );
          })}
        </nav>

        <div className="p-2 border-t border-border space-y-1">
          <button
            type="button"
            onClick={onOpenStorefront}
            className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs font-medium text-primary hover:bg-primary/10 transition-colors"
          >
            <ExternalLink className="w-4 h-4 shrink-0" />
            {!collapsed && <span>View Public Store</span>}
          </button>
          <button
            type="button"
            onClick={() => setCollapsed(!collapsed)}
            className="hidden lg:flex w-full items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            {collapsed ? <ChevronRight className="w-4 h-4 shrink-0" /> : <ChevronLeft className="w-4 h-4 shrink-0" />}
            {!collapsed && <span>Collapse</span>}
          </button>
          <button
            type="button"
            onClick={onSignOut}
            className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
          >
            <LogOut className="w-4 h-4 shrink-0" />
            {!collapsed && <span>Sign Out</span>}
          </button>
        </div>
      </aside>
    </>
  );
}
