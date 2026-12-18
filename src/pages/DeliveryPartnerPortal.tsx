import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Truck, ArrowLeft, CheckCircle2, KeyRound, Package, AlertTriangle, Loader2, ShieldCheck, MapPin } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { toast } from "sonner";
import { NIGERIAN_STATES, updateDeliveryFulfilmentStage, verifyDeliveryCode } from "@/lib/marketplaceService";

const db = supabase as any;

export default function DeliveryPartnerPortal() {
  const navigate = useNavigate();
  const [loading, setLoading] = useState(true);
  const [user, setUser] = useState<any>(null);
  const [partner, setPartner] = useState<any>(null);
  const [assignments, setAssignments] = useState<any[]>([]);

  // Registration form
  const [regForm, setRegForm] = useState({
    business_name: "",
    contact_person: "",
    phone: "",
    email: "",
    business_address: "",
    vehicle_type: "motorcycle",
    registration_number: "",
    service_state: "Lagos",
  });
  const [submitting, setSubmitting] = useState(false);

  // OTP Modal
  const [otpTarget, setOtpTarget] = useState<any | null>(null);
  const [otpCode, setOtpCode] = useState("");
  const [verifying, setVerifying] = useState(false);

  const loadPortal = useCallback(async () => {
    setLoading(true);
    try {
      const { data: { user: u } } = await supabase.auth.getUser();
      setUser(u ?? null);
      if (!u) return;

      const { data: dp } = await db.from("delivery_partners").select("*").eq("user_id", u.id).maybeSingle();
      setPartner(dp);

      if (dp?.approval_status === "approved") {
        // Note: strictly logistics/destination fields — never seller payouts or payment secrets
        const { data: items } = await db
          .from("marketplace_order_items")
          .select("id, order_id, title_snapshot, variant_name, quantity, fulfilment_status, delivery_method, tracking_number, delivery_attempts, created_at, marketplace_orders(order_number, delivery_recipient_name, delivery_address, delivery_city, delivery_state, delivery_landmark, delivery_instructions, delivery_phone)")
          .eq("delivery_partner_id", dp.id)
          .order("created_at", { ascending: false });
        setAssignments(items || []);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadPortal();
  }, [loadPortal]);

  if (loading) {
    return <div className="min-h-screen flex items-center justify-center"><Loader2 className="w-8 h-8 animate-spin text-primary" /></div>;
  }

  return (
    <div className="min-h-screen bg-background pb-14">
      <header className="border-b border-border bg-card px-4 sm:px-6 py-4">
        <div className="max-w-5xl mx-auto flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Button variant="ghost" size="icon" onClick={() => navigate("/dashboard")}>
              <ArrowLeft className="w-5 h-5" />
            </Button>
            <div>
              <h1 className="text-xl font-bold flex items-center gap-2"><Truck className="w-5 h-5 text-primary" /> Delivery Partner Portal</h1>
              <p className="text-xs text-muted-foreground">Dispatch assignments, live transit tracking &amp; OTP proof of delivery</p>
            </div>
          </div>
        </div>
      </header>

      <main className="max-w-5xl mx-auto p-4 sm:p-6 space-y-6">
        {!user ? (
          <Card className="p-10 text-center space-y-4">
            <Truck className="w-12 h-12 mx-auto text-primary/40" />
            <h2 className="text-lg font-bold">Sign in as a Delivery Partner</h2>
            <p className="text-sm text-muted-foreground">Register or sign in to view assigned STEM Genius Marketplace deliveries.</p>
            <Button onClick={() => navigate("/auth?returnUrl=/delivery-partner")}>Sign In / Register</Button>
          </Card>
        ) : !partner ? (
          <Card className="p-6 space-y-4">
            <h2 className="text-lg font-bold">Apply as Verified Delivery Partner / Courier</h2>
            <p className="text-xs text-muted-foreground">Applications are reviewed by STEM Genius Administration before live delivery access is granted.</p>
            <div className="grid sm:grid-cols-2 gap-3 text-xs">
              <div><Label>Agency / Rider Name *</Label><Input className="mt-1" value={regForm.business_name} onChange={(e) => setRegForm({ ...regForm, business_name: e.target.value })} /></div>
              <div><Label>Contact Person *</Label><Input className="mt-1" value={regForm.contact_person} onChange={(e) => setRegForm({ ...regForm, contact_person: e.target.value })} /></div>
              <div><Label>Phone *</Label><Input className="mt-1" value={regForm.phone} onChange={(e) => setRegForm({ ...regForm, phone: e.target.value })} /></div>
              <div><Label>Email</Label><Input className="mt-1" value={regForm.email} onChange={(e) => setRegForm({ ...regForm, email: e.target.value })} /></div>
              <div>
                <Label>Primary State</Label>
                <Select value={regForm.service_state} onValueChange={(s) => setRegForm({ ...regForm, service_state: s })}>
                  <SelectTrigger className="mt-1"><SelectValue /></SelectTrigger>
                  <SelectContent>{NIGERIAN_STATES.map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}</SelectContent>
                </Select>
              </div>
              <div>
                <Label>Vehicle / Method</Label>
                <Select value={regForm.vehicle_type} onValueChange={(v) => setRegForm({ ...regForm, vehicle_type: v })}>
                  <SelectTrigger className="mt-1"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="motorcycle">Dispatch Motorcycle</SelectItem>
                    <SelectItem value="van">Delivery Van</SelectItem>
                    <SelectItem value="bicycle">Campus Bicycle</SelectItem>
                    <SelectItem value="courier_agency">Multi-State Courier Agency</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            <Button
              disabled={submitting}
              onClick={async () => {
                if (!regForm.business_name.trim() || !regForm.contact_person.trim() || !regForm.phone.trim()) {
                  return toast.error("Business name, contact person, and phone are required");
                }
                setSubmitting(true);
                try {
                  const { error } = await db.from("delivery_partners").insert({
                    user_id: user.id,
                    business_name: regForm.business_name.trim(),
                    contact_person: regForm.contact_person.trim(),
                    phone: regForm.phone.trim(),
                    email: regForm.email.trim() || user.email,
                    vehicle_type: regForm.vehicle_type,
                    service_states: [regForm.service_state],
                    approval_status: "pending",
                  });
                  if (error) throw error;
                  toast.success("Application submitted for Admin verification!");
                  await loadPortal();
                } catch (err: any) {
                  toast.error(err.message || "Submission failed");
                } finally {
                  setSubmitting(false);
                }
              }}
            >
              {submitting ? "Submitting..." : "Submit Partner Application"}
            </Button>
          </Card>
        ) : partner.approval_status !== "approved" ? (
          <Card className="p-8 text-center space-y-3">
            <ShieldCheck className="w-12 h-12 mx-auto text-amber-500" />
            <h2 className="text-lg font-bold">Partner Application Status: {partner.approval_status.toUpperCase()}</h2>
            <p className="text-sm text-muted-foreground">Live customer delivery addresses remain restricted until STEM Genius Administration approves your partner account.</p>
          </Card>
        ) : (
          <div className="space-y-4">
            <div className="grid grid-cols-3 gap-3">
              <Card className="p-4"><p className="text-xs text-muted-foreground">Assigned</p><p className="text-xl font-bold">{assignments.length}</p></Card>
              <Card className="p-4"><p className="text-xs text-muted-foreground">Completed</p><p className="text-xl font-bold text-emerald-600">{partner.completed_deliveries || 0}</p></Card>
              <Card className="p-4"><p className="text-xs text-muted-foreground">Failed</p><p className="text-xl font-bold text-rose-500">{partner.failed_deliveries || 0}</p></Card>
            </div>

            {assignments.length === 0 ? (
              <Card className="p-10 text-center text-sm text-muted-foreground">No assigned deliveries right now.</Card>
            ) : (
              assignments.map((a) => (
                <Card key={a.id} className="p-4 space-y-3">
                  <div className="flex flex-wrap justify-between gap-2">
                    <div>
                      <Badge variant="outline" className="text-[10px] mr-2">{a.marketplace_orders?.order_number}</Badge>
                      <Badge>{a.fulfilment_status.replace(/_/g, " ").toUpperCase()}</Badge>
                      <h3 className="font-bold text-sm mt-1">{a.quantity}× {a.title_snapshot}</h3>
                    </div>
                  </div>
                  {a.marketplace_orders?.delivery_address && (
                    <p className="text-xs bg-muted/40 p-2.5 rounded-lg flex items-start gap-1.5">
                      <MapPin className="w-4 h-4 text-primary shrink-0" />
                      <span>
                        <strong>{a.marketplace_orders.delivery_recipient_name || "Recipient"}:</strong> {a.marketplace_orders.delivery_address}, {a.marketplace_orders.delivery_city}, {a.marketplace_orders.delivery_state}
                        {a.marketplace_orders.delivery_landmark ? ` (Landmark: ${a.marketplace_orders.delivery_landmark})` : ""}
                      </span>
                    </p>
                  )}
                  <div className="flex flex-wrap gap-2">
                    {!["delivery_confirmed", "completed"].includes(a.fulfilment_status) && (
                      <>
                        <Button size="sm" variant="outline" onClick={() => updateDeliveryFulfilmentStage({ orderItemId: a.id, fulfilmentStatus: "picked_up" }).then(() => loadPortal())}>
                          <Package className="w-3.5 h-3.5 mr-1" /> Mark Picked Up
                        </Button>
                        <Button size="sm" variant="outline" onClick={() => updateDeliveryFulfilmentStage({ orderItemId: a.id, fulfilmentStatus: "out_for_delivery" }).then(() => loadPortal())}>
                          <Truck className="w-3.5 h-3.5 mr-1" /> Out for Delivery
                        </Button>
                        <Button size="sm" onClick={() => { setOtpTarget(a); setOtpCode(""); }}>
                          <KeyRound className="w-3.5 h-3.5 mr-1" /> Submit Buyer OTP
                        </Button>
                        <Button size="sm" variant="destructive" onClick={() => updateDeliveryFulfilmentStage({ orderItemId: a.id, fulfilmentStatus: "delivery_failed", failureReason: "Buyer unreachable" }).then(() => loadPortal())}>
                          <AlertTriangle className="w-3.5 h-3.5 mr-1" /> Report Failed Attempt
                        </Button>
                      </>
                    )}
                  </div>
                </Card>
              ))
            )}
          </div>
        )}
      </main>

      <Dialog open={Boolean(otpTarget)} onOpenChange={(o) => !o && setOtpTarget(null)}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Proof of Delivery — Buyer OTP</DialogTitle>
            <DialogDescription>Ask the recipient for their private 6-digit OTP after parcel handover.</DialogDescription>
          </DialogHeader>
          <Input maxLength={6} className="text-center font-mono text-2xl tracking-[0.25em] h-12" value={otpCode} onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, ""))} />
          <DialogFooter>
            <Button
              disabled={verifying}
              onClick={async () => {
                if (!otpTarget) return;
                setVerifying(true);
                try {
                  await verifyDeliveryCode(otpTarget.id, otpCode);
                  toast.success("Delivery verified cleanly!");
                  setOtpTarget(null);
                  await loadPortal();
                } catch (err: any) {
                  toast.error(err.message || "Invalid OTP");
                } finally {
                  setVerifying(false);
                }
              }}
            >
              {verifying ? "Verifying..." : "Confirm Delivery"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
