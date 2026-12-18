import { useCallback, useEffect, useState } from "react";
import { Truck, CheckCircle2, XCircle, Loader2, ShieldCheck, KeyRound, Package, AlertTriangle, RefreshCw } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { toast } from "sonner";
import { invokeDeliveryOp, verifyDeliveryCode } from "@/lib/marketplaceService";

const db = supabase as any;

export function AdminLogisticsTab({ onLogActivity }: { onLogActivity: (action: string, targetType: string, targetId: string, details: string) => void }) {
  const [loading, setLoading] = useState(true);
  const [orders, setOrders] = useState<any[]>([]);
  const [partners, setPartners] = useState<any[]>([]);
  const [providers, setProviders] = useState<any[]>([]);
  const [returns, setReturns] = useState<any[]>([]);
  const [adapters, setAdapters] = useState<any[]>([]);
  const [auditLogs, setAuditLogs] = useState<any[]>([]);

  const [assignTarget, setAssignTarget] = useState<any | null>(null);
  const [selectedPartnerId, setSelectedPartnerId] = useState("");
  const [otpTarget, setOtpTarget] = useState<any | null>(null);
  const [otpInput, setOtpInput] = useState("");

  const loadLogistics = useCallback(async () => {
    setLoading(true);
    try {
      const [ordRes, partRes, provRes, retRes, logRes, adpRes] = await Promise.all([
        db.from("marketplace_order_items").select("*, marketplace_orders!inner(*)").eq("marketplace_orders.payment_status", "paid").order("created_at", { ascending: false }).limit(80),
        db.from("delivery_partners").select("*").order("created_at", { ascending: false }),
        db.from("delivery_providers").select("*").order("name"),
        db.from("return_requests").select("*").order("created_at", { ascending: false }),
        db.from("delivery_audit_logs").select("*").order("created_at", { ascending: false }).limit(60),
        invokeDeliveryOp({ action: "check_provider_adapters", state: "Lagos" }).catch(() => ({ adapters: [] })),
      ]);
      setOrders(ordRes.data || []);
      setPartners(partRes.data || []);
      setProviders(provRes.data || []);
      setReturns(retRes.data || []);
      setAuditLogs(logRes.data || []);
      setAdapters(adpRes?.adapters || []);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadLogistics();
  }, [loadLogistics]);

  if (loading) return <div className="py-12 flex justify-center"><Loader2 className="w-7 h-7 animate-spin text-primary" /></div>;

  const approvedPartners = partners.filter((p) => p.approval_status === "approved");
  const physicalOrders = orders.filter((o) => o.fulfilment_type === "physical");
  const inTransit = physicalOrders.filter((o) => ["dispatched", "shipped", "in_transit", "out_for_delivery", "assigned_to_rider", "picked_up"].includes(o.fulfilment_status)).length;
  const failed = physicalOrders.filter((o) => o.fulfilment_status === "delivery_failed").length;
  const openReturns = returns.filter((r) => ["requested", "admin_review", "seller_approved"].includes(r.status)).length;

  return (
    <div className="space-y-6">
      {/* KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <Card className="p-3.5"><p className="text-[11px] text-muted-foreground">Physical Shipments</p><p className="text-xl font-bold">{physicalOrders.length}</p></Card>
        <Card className="p-3.5"><p className="text-[11px] text-muted-foreground">Active In Transit</p><p className="text-xl font-bold text-blue-500">{inTransit}</p></Card>
        <Card className="p-3.5"><p className="text-[11px] text-muted-foreground">Failed Deliveries</p><p className="text-xl font-bold text-rose-500">{failed}</p></Card>
        <Card className="p-3.5"><p className="text-[11px] text-muted-foreground">Approved Partners</p><p className="text-xl font-bold text-emerald-600">{approvedPartners.length}</p></Card>
        <Card className="p-3.5"><p className="text-[11px] text-muted-foreground">Open Return Cases</p><p className="text-xl font-bold text-amber-500">{openReturns}</p></Card>
      </div>

      {/* Logistics Provider Adapters */}
      <Card className="p-5 space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="font-bold text-sm">Logistics Provider Adapters (GIGL, Kwik, Sendbox, Managed Desk)</h3>
            <p className="text-xs text-muted-foreground">Modular courier integration layer. Add GIGL_API_KEY, KWIK_API_KEY, or SENDBOX_API_KEY in Supabase Edge Secrets to activate live booking.</p>
          </div>
          <Button size="sm" variant="outline" onClick={loadLogistics}><RefreshCw className="w-3.5 h-3.5 mr-1" /> Refresh</Button>
        </div>
        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {providers.map((p) => {
            const adp = adapters.find((a) => a.providerCode === p.code);
            return (
              <div key={p.id} className="p-3 rounded-xl border border-border/70 space-y-1.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold">{p.name}</span>
                  <Badge variant={adp?.isLiveApi ? "default" : "secondary"} className="text-[10px]">
                    {adp?.isLiveApi ? "Live API" : p.adapter_type === "manual" ? "Manual Active" : "Manual Fallback"}
                  </Badge>
                </div>
                <p className="text-[11px] text-muted-foreground">{p.description}</p>
                <Button
                  size="sm"
                  variant="outline"
                  className="w-full h-7 text-[11px]"
                  onClick={async () => {
                    await db.from("delivery_providers").update({ is_active: !p.is_active }).eq("id", p.id);
                    onLogActivity("Toggle logistics provider", "delivery_provider", p.id, `${p.name} -> ${!p.is_active}`);
                    await loadLogistics();
                  }}
                >
                  {p.is_active ? "Disable Provider" : "Enable Provider"}
                </Button>
              </div>
            );
          })}
        </div>
      </Card>

      {/* Delivery Partner Approvals */}
      <Card className="p-5 space-y-3">
        <h3 className="font-bold text-sm">Delivery Partners &amp; Couriers ({partners.length})</h3>
        {partners.length === 0 ? (
          <p className="text-xs text-muted-foreground">No delivery partners registered yet (/delivery-partner).</p>
        ) : (
          <div className="space-y-2">
            {partners.map((dp) => (
              <div key={dp.id} className="p-3 rounded-xl border border-border/70 flex flex-wrap items-center justify-between gap-3 text-xs">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-bold">{dp.business_name}</span>
                    <Badge>{dp.approval_status.toUpperCase()}</Badge>
                    <Badge variant="outline">{dp.vehicle_type}</Badge>
                  </div>
                  <p className="text-muted-foreground mt-0.5">
                    Contact: {dp.contact_person} · {dp.phone} · Completed: {dp.completed_deliveries} · Failed: {dp.failed_deliveries}
                  </p>
                </div>
                <div className="flex gap-2">
                  {dp.approval_status !== "approved" && (
                    <Button
                      size="sm"
                      onClick={async () => {
                        await db.from("delivery_partners").update({ approval_status: "approved", approved_at: new Date().toISOString() }).eq("id", dp.id);
                        toast.success(`${dp.business_name} approved!`);
                        onLogActivity("Approve delivery partner", "delivery_partner", dp.id, dp.business_name);
                        await loadLogistics();
                      }}
                    >
                      <CheckCircle2 className="w-3.5 h-3.5 mr-1" /> Approve
                    </Button>
                  )}
                  {dp.approval_status !== "suspended" && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={async () => {
                        await db.from("delivery_partners").update({ approval_status: "suspended" }).eq("id", dp.id);
                        onLogActivity("Suspend delivery partner", "delivery_partner", dp.id, dp.business_name);
                        await loadLogistics();
                      }}
                    >
                      Suspend
                    </Button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>

      {/* Shipments & Partner Assignment */}
      <Card className="p-5 space-y-3">
        <h3 className="font-bold text-sm">All Physical Shipments ({physicalOrders.length})</h3>
        <div className="space-y-2">
          {physicalOrders.slice(0, 25).map((item) => (
            <div key={item.id} className="p-3 rounded-xl border border-border/70 flex flex-wrap items-center justify-between gap-3 text-xs">
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-mono text-muted-foreground">{item.marketplace_orders?.order_number}</span>
                  <Badge variant="outline">{item.fulfilment_status.replace(/_/g, " ")}</Badge>
                  <Badge variant="secondary">{(item.delivery_method || "seller_arranged").replace(/_/g, " ")}</Badge>
                  {item.tracking_carrier && <Badge variant="outline">{item.tracking_carrier}</Badge>}
                </div>
                <p className="font-semibold mt-1">{item.quantity}× {item.title_snapshot}</p>
                <p className="text-muted-foreground">{item.marketplace_orders?.delivery_city}, {item.marketplace_orders?.delivery_state}</p>
              </div>
              <div className="flex flex-wrap gap-2">
                {approvedPartners.length > 0 && (
                  <Button size="sm" variant="outline" onClick={() => { setAssignTarget(item); setSelectedPartnerId(item.delivery_partner_id || approvedPartners[0].id); }}>
                    <Truck className="w-3.5 h-3.5 mr-1" /> Assign Rider
                  </Button>
                )}
                <Button size="sm" variant="secondary" onClick={() => { setOtpTarget(item); setOtpInput(""); }}>
                  <KeyRound className="w-3.5 h-3.5 mr-1" /> Verify OTP
                </Button>
              </div>
            </div>
          ))}
        </div>
      </Card>

      {/* Returns Management */}
      {returns.length > 0 && (
        <Card className="p-5 space-y-3">
          <h3 className="font-bold text-sm flex items-center gap-2"><AlertTriangle className="w-4 h-4 text-amber-500" /> Return Requests ({returns.length})</h3>
          {returns.map((r) => (
            <div key={r.id} className="p-3 rounded-xl border border-border/70 flex flex-wrap items-center justify-between gap-3 text-xs">
              <div>
                <p className="font-bold">{r.request_number} · {r.reason.replace(/_/g, " ")} ({r.requested_resolution})</p>
                <p className="text-muted-foreground">{r.description}</p>
              </div>
              <div className="flex items-center gap-2">
                <Badge>{r.status.replace(/_/g, " ")}</Badge>
                {!["completed", "closed", "refunded"].includes(r.status) && (
                  <Button
                    size="sm"
                    onClick={async () => {
                      await invokeDeliveryOp({ action: "respond_return_request", returnId: r.id, decision: "approve", notes: "Approved by Administration" });
                      toast.success("Return marked completed");
                      await loadLogistics();
                    }}
                  >
                    Resolve Return
                  </Button>
                )}
              </div>
            </div>
          ))}
        </Card>
      )}

      {/* Delivery Audit Logs */}
      {auditLogs.length > 0 && (
        <Card className="p-5 space-y-2">
          <h3 className="font-bold text-sm">Delivery &amp; Verification Audit Logs</h3>
          {auditLogs.slice(0, 20).map((l) => (
            <div key={l.id} className="text-xs flex justify-between py-1 border-b border-border/50">
              <span><strong>{l.action}</strong> ({l.actor_role})</span>
              <span className="text-muted-foreground">{new Date(l.created_at).toLocaleString()}</span>
            </div>
          ))}
        </Card>
      )}

      {/* Assign Partner Modal */}
      <Dialog open={Boolean(assignTarget)} onOpenChange={(o) => !o && setAssignTarget(null)}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Assign Delivery Partner</DialogTitle>
            <DialogDescription>{assignTarget?.title_snapshot}</DialogDescription>
          </DialogHeader>
          <Select value={selectedPartnerId} onValueChange={setSelectedPartnerId}>
            <SelectTrigger><SelectValue placeholder="Choose approved partner" /></SelectTrigger>
            <SelectContent>
              {approvedPartners.map((p) => (
                <SelectItem key={p.id} value={p.id}>{p.business_name} ({p.contact_person})</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <DialogFooter>
            <Button
              onClick={async () => {
                if (!assignTarget || !selectedPartnerId) return;
                await invokeDeliveryOp({ action: "admin_assign_partner", orderItemId: assignTarget.id, partnerId: selectedPartnerId });
                toast.success("Delivery partner assigned & notified!");
                onLogActivity("Assign delivery partner", "marketplace_order_item", assignTarget.id, selectedPartnerId);
                setAssignTarget(null);
                await loadLogistics();
              }}
            >
              Confirm Assignment
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Admin OTP Verification Modal */}
      <Dialog open={Boolean(otpTarget)} onOpenChange={(o) => !o && setOtpTarget(null)}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Verify Delivery OTP</DialogTitle>
            <DialogDescription>{otpTarget?.title_snapshot}</DialogDescription>
          </DialogHeader>
          <Input maxLength={6} placeholder="6-digit OTP" value={otpInput} onChange={(e) => setOtpInput(e.target.value.replace(/\D/g, ""))} />
          <DialogFooter>
            <Button
              onClick={async () => {
                if (!otpTarget) return;
                await verifyDeliveryCode(otpTarget.id, otpInput);
                toast.success("Verified & Escrow released!");
                setOtpTarget(null);
                await loadLogistics();
              }}
            >
              Verify OTP
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
