import { useEffect, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Send, Loader2, MessageSquare, DollarSign } from "lucide-react";
import { toast } from "sonner";
import {
  fetchProposalMessages,
  sendProposalMessage,
} from "@/lib/openTutoringService";
import { TutoringRequestMessage } from "@/types/tutorMarketplace";

interface ProposalThreadDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  requestId: string;
  proposalId: string;
  requestTitle: string;
  currentUserId: string;
  recipientId: string;
  recipientName: string;
}

export function ProposalThreadDialog({
  open,
  onOpenChange,
  requestId,
  proposalId,
  requestTitle,
  currentUserId,
  recipientId,
  recipientName,
}: ProposalThreadDialogProps) {
  const [messages, setMessages] = useState<TutoringRequestMessage[]>([]);
  const [loading, setLoading] = useState(false);
  const [text, setText] = useState("");
  const [counterAmount, setCounterAmount] = useState("");
  const [showCounter, setShowCounter] = useState(false);
  const [sending, setSending] = useState(false);

  useEffect(() => {
    if (!open || !proposalId) return;
    setLoading(true);
    fetchProposalMessages(proposalId)
      .then(setMessages)
      .finally(() => setLoading(false));
  }, [open, proposalId]);

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!text.trim()) return;
    setSending(true);
    try {
      const msg = await sendProposalMessage({
        requestId,
        proposalId,
        senderId: currentUserId,
        recipientId,
        message: text,
        isPriceCounter: showCounter && Boolean(counterAmount),
        proposedAmount: showCounter && counterAmount ? Number(counterAmount) : null,
      });
      setMessages((prev) => [...prev, msg]);
      setText("");
      setCounterAmount("");
      setShowCounter(false);
    } catch (err: any) {
      toast.error(err.message || "Failed to send message");
    } finally {
      setSending(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="glass-card border-border/80 max-w-lg">
        <DialogHeader>
          <DialogTitle className="text-base font-bold flex items-center gap-2">
            <MessageSquare className="w-4 h-4 text-primary" />
            Discussion with {recipientName}
          </DialogTitle>
          <DialogDescription className="text-xs text-muted-foreground truncate">
            {requestTitle}
          </DialogDescription>
        </DialogHeader>

        <div className="h-72 overflow-y-auto space-y-2.5 p-3 rounded-xl bg-secondary/30 border border-border/40">
          {loading ? (
            <div className="h-full flex items-center justify-center">
              <Loader2 className="w-6 h-6 animate-spin text-primary" />
            </div>
          ) : messages.length === 0 ? (
            <div className="h-full flex items-center justify-center text-xs text-muted-foreground text-center px-4">
              No messages yet. Discuss curriculum goals, time slots, or negotiate fees directly inside STEM Genius.
            </div>
          ) : (
            messages.map((m) => {
              const isMine = m.sender_id === currentUserId;
              return (
                <div
                  key={m.id}
                  className={`p-2.5 rounded-xl text-xs max-w-[85%] space-y-1 ${
                    isMine
                      ? "ml-auto bg-primary/15 border border-primary/30 text-foreground"
                      : "mr-auto bg-card border border-border/60 text-foreground"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-[10px] text-muted-foreground">
                    <span className="font-semibold text-foreground">
                      {isMine ? "You" : m.sender?.name || recipientName}
                    </span>
                    <span>{new Date(m.created_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</span>
                  </div>
                  {m.is_price_counter && m.proposed_amount != null && (
                    <Badge className="bg-amber-500/20 text-amber-400 border-amber-500/30 text-[10px]">
                      Counter Proposal: ₦{Number(m.proposed_amount).toLocaleString()}
                    </Badge>
                  )}
                  <p className="leading-relaxed break-words">{m.message}</p>
                </div>
              );
            })
          )}
        </div>

        <form onSubmit={handleSend} className="space-y-2">
          {showCounter && (
            <div className="flex items-center gap-2">
              <Input
                type="number"
                value={counterAmount}
                onChange={(e) => setCounterAmount(e.target.value)}
                placeholder="Proposed total fee (₦ NGN)"
                className="h-8 text-xs"
              />
            </div>
          )}
          <div className="flex gap-2">
            <Button
              type="button"
              size="sm"
              variant={showCounter ? "default" : "outline"}
              onClick={() => setShowCounter((v) => !v)}
              className="h-9 px-2.5 text-xs shrink-0 gap-1"
              title="Attach a price counter-offer"
            >
              <DollarSign className="w-3.5 h-3.5" />
              Offer
            </Button>
            <Input
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="Write a message..."
              className="h-9 text-xs"
            />
            <Button type="submit" size="sm" disabled={sending || !text.trim()} className="h-9 px-3">
              {sending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
