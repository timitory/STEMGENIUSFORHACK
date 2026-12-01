import { useState, useEffect } from "react";
import { MessageSquarePlus, Send, X, CheckCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";

const FEEDBACK_HIDDEN_KEY = "stem_feedback_hidden";

export function FeedbackWidget() {
  const [open, setOpen] = useState(false);
  const [hidden, setHidden] = useState<boolean>(() => {
    try {
      return typeof window !== "undefined" && sessionStorage.getItem(FEEDBACK_HIDDEN_KEY) === "1";
    } catch {
      return false;
    }
  });
  const [submitted, setSubmitted] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [category, setCategory] = useState("general");
  const [subject, setSubject] = useState("");
  const [message, setMessage] = useState("");
  const [user, setUser] = useState<any>(null);

  const handleHide = () => {
    setOpen(false);
    setHidden(true);
    try {
      sessionStorage.setItem(FEEDBACK_HIDDEN_KEY, "1");
    } catch {
      // Ignore storage restrictions
    }
  };

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      setUser(session?.user ?? null);
    });
  }, []);

  const handleSubmit = async () => {
    if (!user) {
      toast.error("Please sign in to submit feedback");
      return;
    }
    if (!subject.trim() || !message.trim()) {
      toast.error("Please fill in all fields");
      return;
    }

    setIsSubmitting(true);
    try {
      const { error } = await supabase.from("feedback").insert({
        user_id: user.id,
        category,
        subject: subject.trim(),
        message: message.trim(),
      });
      if (error) throw error;
      setSubmitted(true);
      setTimeout(() => {
        setOpen(false);
        setSubmitted(false);
        setCategory("general");
        setSubject("");
        setMessage("");
      }, 2000);
    } catch (error: any) {
      toast.error("Failed to submit feedback");
    } finally {
      setIsSubmitting(false);
    }
  };

  if (hidden) {
    return null;
  }

  return (
    <>
      {/* Floating button with cancel/hide trigger */}
      <div className="fixed bottom-4 right-4 sm:bottom-6 sm:right-6 z-40">
        {!open && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              handleHide();
            }}
            aria-label="Hide feedback button"
            title="Hide feedback button"
            className="absolute -top-1.5 -right-1.5 z-10 w-6 h-6 rounded-full bg-card border border-border text-muted-foreground hover:text-destructive hover:border-destructive/60 shadow-md flex items-center justify-center transition-colors"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}

        <button
          type="button"
          onClick={() => setOpen(!open)}
          className="w-12 h-12 sm:w-14 sm:h-14 rounded-full bg-primary text-primary-foreground shadow-lg flex items-center justify-center hover:bg-primary/90 transition-all hover:scale-105"
          title="Send Feedback"
          aria-label="Send Feedback"
        >
          {open ? <X className="w-5 h-5 sm:w-6 sm:h-6" /> : <MessageSquarePlus className="w-5 h-5 sm:w-6 sm:h-6" />}
        </button>
      </div>

      {/* Feedback panel */}
      {open && (
        <div className="fixed bottom-20 sm:bottom-24 right-4 sm:right-6 z-50 w-[calc(100vw-2rem)] sm:w-96 bg-card border border-border rounded-2xl shadow-2xl overflow-hidden animate-in slide-in-from-bottom-4 fade-in duration-300">
          {submitted ? (
            <div className="p-8 text-center">
              <CheckCircle className="w-12 h-12 text-green-500 mx-auto mb-3" />
              <h3 className="text-lg font-bold text-foreground">Thank you!</h3>
              <p className="text-sm text-muted-foreground mt-1">Your feedback has been submitted.</p>
            </div>
          ) : (
            <>
              <div className="bg-primary/10 p-4 border-b border-border flex items-start justify-between gap-2">
                <div>
                  <h3 className="text-lg font-bold text-foreground">Send Feedback</h3>
                  <p className="text-xs text-muted-foreground">We&apos;d love to hear from you</p>
                </div>
                <div className="flex items-center gap-1">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={handleHide}
                    className="h-7 px-2 text-[11px] text-muted-foreground hover:text-destructive"
                  >
                    Hide
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    onClick={() => setOpen(false)}
                    className="h-7 w-7 text-muted-foreground hover:text-foreground"
                    aria-label="Close feedback panel"
                  >
                    <X className="w-4 h-4" />
                  </Button>
                </div>
              </div>
              <div className="p-4 space-y-3">
                <Select value={category} onValueChange={setCategory}>
                  <SelectTrigger>
                    <SelectValue placeholder="Category" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="general">General Feedback</SelectItem>
                    <SelectItem value="bug">Bug Report</SelectItem>
                    <SelectItem value="feature">Feature Request</SelectItem>
                    <SelectItem value="complaint">Complaint</SelectItem>
                    <SelectItem value="praise">Praise</SelectItem>
                  </SelectContent>
                </Select>
                <Input
                  placeholder="Subject"
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  maxLength={100}
                />
                <Textarea
                  placeholder="Tell us what's on your mind..."
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  rows={4}
                  maxLength={1000}
                />
                <Button onClick={handleSubmit} disabled={isSubmitting} className="w-full gap-2">
                  <Send className="w-4 h-4" />
                  {isSubmitting ? "Submitting..." : "Submit Feedback"}
                </Button>
              </div>
            </>
          )}
        </div>
      )}
    </>
  );
}
