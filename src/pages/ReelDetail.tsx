import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import {
  ArrowLeft, BookOpen, Calendar, Download, Eye, Heart, Loader2,
  MessageCircle, Play, Share2, User, Video
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Separator } from "@/components/ui/separator";
import { CommentSection } from "@/components/reels/CommentSection";
import { useFeatureAuth } from "@/hooks/useFeatureAuth";
import { notifyReelLike } from "@/lib/notifications";
import { toast } from "sonner";

interface ReelRecord {
  id: string;
  user_id: string;
  title: string | null;
  description: string | null;
  video_url: string;
  thumbnail_url: string | null;
  duration: number | null;
  views_count: number | null;
  likes_count: number | null;
  comments_count: number | null;
  shares_count: number | null;
  created_at: string | null;
  profiles?: { name: string };
}

export default function ReelDetail() {
  const { reelId } = useParams<{ reelId: string }>();
  const navigate = useNavigate();
  const { user, requireAuth } = useFeatureAuth("stem_reels");

  const [reel, setReel] = useState<ReelRecord | null>(null);
  const [relatedReels, setRelatedReels] = useState<ReelRecord[]>([]);
  const [isLiked, setIsLiked] = useState(false);
  const [loading, setLoading] = useState(true);

  const loadReelDetail = async () => {
    if (!reelId) return;
    setLoading(true);
    try {
      const { data, error } = await supabase
        .from("reels")
        .select("*")
        .eq("id", reelId)
        .maybeSingle();

      if (error || !data) {
        setReel(null);
        return;
      }

      const [{ data: profile }, { data: related }] = await Promise.all([
        supabase.from("profiles").select("id, name").eq("id", data.user_id).maybeSingle(),
        supabase
          .from("reels")
          .select("*")
          .eq("is_public", true)
          .neq("id", reelId)
          .order("created_at", { ascending: false })
          .limit(4),
      ]);

      setReel({ ...data, profiles: profile || { name: "Creator" } });

      if (related && related.length > 0) {
        const uids = [...new Set(related.map((r) => r.user_id))];
        const { data: relProfs } = await supabase.from("profiles").select("id, name").in("id", uids);
        setRelatedReels(
          related.map((r) => ({
            ...r,
            profiles: relProfs?.find((p) => p.id === r.user_id) || { name: "Creator" },
          }))
        );
      } else {
        setRelatedReels([]);
      }

      const { data: authData } = await supabase.auth.getUser();
      if (authData.user) {
        const { data: likedRow } = await supabase
          .from("reel_likes")
          .select("id")
          .eq("reel_id", reelId)
          .eq("user_id", authData.user.id)
          .maybeSingle();
        setIsLiked(Boolean(likedRow));
      }
    } catch {
      toast.error("Failed to load video details");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadReelDetail();
  }, [reelId]);

  const handleLike = async () => {
    if (!user) {
      requireAuth("Please log in or create a free account to like STEM Reels.");
      return;
    }
    if (!reel) return;

    if (isLiked) {
      await supabase.from("reel_likes").delete().eq("reel_id", reel.id).eq("user_id", user.id);
      await supabase.rpc("decrement_reel_likes", { reel_id: reel.id });
      setIsLiked(false);
      setReel((prev) => (prev ? { ...prev, likes_count: Math.max(0, (prev.likes_count || 1) - 1) } : prev));
    } else {
      await supabase.from("reel_likes").insert({ reel_id: reel.id, user_id: user.id });
      await supabase.rpc("increment_reel_likes", { reel_id: reel.id });
      setIsLiked(true);
      setReel((prev) => (prev ? { ...prev, likes_count: (prev.likes_count || 0) + 1 } : prev));

      if (reel.user_id !== user.id) {
        await notifyReelLike(
          user.id,
          reel.user_id,
          user.user_metadata?.full_name || user.email || "Someone",
          reel.title || "STEM Reel"
        );
      }
    }
  };

  const handleShare = async () => {
    if (!reel) return;
    await supabase.rpc("increment_reel_shares", { reel_id: reel.id });
    const url = `${window.location.origin}/reels/${reel.id}/details`;
    try {
      if (navigator.share) {
        await navigator.share({ title: reel.title || "STEM Reel", text: reel.description || "", url });
        return;
      }
    } catch {}
    await navigator.clipboard.writeText(url);
    toast.success("Video detail link copied to clipboard!");
    setReel((prev) => (prev ? { ...prev, shares_count: (prev.shares_count || 0) + 1 } : prev));
  };

  const handleDownload = async () => {
    if (!user) {
      requireAuth("Please log in or register to download STEM Reels.");
      return;
    }
    if (!reel) return;
    try {
      const resp = await fetch(reel.video_url);
      const blob = await resp.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${reel.title || "stem-reel"}.mp4`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.URL.revokeObjectURL(url);
      toast.success("Video saved!");
    } catch {
      toast.error("Failed to download video");
    }
  };

  const extractHashtags = (text: string | null) => {
    if (!text) return [];
    const matches = text.match(/#[A-Za-z0-9_]+/g) || [];
    return [...new Set(matches)];
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <Loader2 className="w-8 h-8 animate-spin text-primary" />
      </div>
    );
  }

  if (!reel) {
    return (
      <div className="min-h-screen bg-background flex flex-col items-center justify-center p-6 text-center space-y-4">
        <Video className="w-12 h-12 text-muted-foreground/40" />
        <h1 className="text-xl font-bold">STEM Reel Not Found</h1>
        <Button onClick={() => navigate("/stem-reels")}>Back to STEM Reels</Button>
      </div>
    );
  }

  const hashtags = extractHashtags(reel.description);

  return (
    <div className="min-h-screen bg-background pb-14">
      <header className="sticky top-0 z-30 border-b border-border bg-card/95 backdrop-blur-md">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <Button variant="ghost" size="sm" onClick={() => navigate(`/reels/${reel.id}`)}>
              <ArrowLeft className="w-4 h-4 mr-1.5" /> Back to Reels Feed
            </Button>
            <span className="hidden sm:inline text-xs text-muted-foreground truncate">
              · Video Explanation &amp; Study Notes
            </span>
          </div>
          <div className="flex items-center gap-2">
            <Button size="sm" variant="outline" onClick={handleShare} className="gap-1.5 text-xs">
              <Share2 className="w-3.5 h-3.5" /> Share
            </Button>
            <Button size="sm" variant="outline" onClick={handleDownload} className="gap-1.5 text-xs">
              <Download className="w-3.5 h-3.5" /> Save
            </Button>
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 sm:px-6 pt-6 space-y-8">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 items-start">
          {/* Left 5 cols: Crisp Framed Video Player */}
          <div className="lg:col-span-5 lg:sticky lg:top-20 space-y-3">
            <Card className="overflow-hidden bg-black rounded-2xl border-border/70 shadow-xl">
              <div className="aspect-[9/16] max-h-[75vh] w-full flex items-center justify-center bg-black">
                <video
                  src={reel.video_url}
                  controls
                  playsInline
                  className="w-full h-full object-contain"
                />
              </div>
            </Card>

            {/* Quick Engagement Row */}
            <div className="grid grid-cols-4 gap-2">
              <Button
                variant={isLiked ? "default" : "outline"}
                size="sm"
                className="gap-1.5 text-xs"
                onClick={handleLike}
              >
                <Heart className={`w-3.5 h-3.5 ${isLiked ? "fill-current" : ""}`} />
                {reel.likes_count || 0}
              </Button>
              <Button variant="outline" size="sm" className="gap-1.5 text-xs" onClick={handleShare}>
                <Share2 className="w-3.5 h-3.5" /> {reel.shares_count || 0}
              </Button>
              <div className="flex items-center justify-center gap-1.5 rounded-md border border-border px-2 text-xs text-muted-foreground">
                <Eye className="w-3.5 h-3.5" /> {reel.views_count || 0}
              </div>
              <div className="flex items-center justify-center gap-1.5 rounded-md border border-border px-2 text-xs text-muted-foreground">
                <MessageCircle className="w-3.5 h-3.5" /> {reel.comments_count || 0}
              </div>
            </div>
          </div>

          {/* Right 7 cols: Full Text, Explanation & Discussion */}
          <div className="lg:col-span-7 space-y-6">
            {/* Creator & Metadata Header */}
            <Card className="p-5 sm:p-6 space-y-4 border-border/70">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <Avatar className="w-10 h-10 ring-2 ring-primary/30">
                    <AvatarFallback className="bg-primary/15 text-primary font-bold">
                      {(reel.profiles?.name || "C").slice(0, 2).toUpperCase()}
                    </AvatarFallback>
                  </Avatar>
                  <div>
                    <button
                      type="button"
                      onClick={() => navigate(`/profile/${reel.user_id}`)}
                      className="font-bold text-sm hover:text-primary hover:underline flex items-center gap-1"
                    >
                      @{reel.profiles?.name || "STEM Creator"}
                    </button>
                    {reel.created_at && (
                      <p className="text-xs text-muted-foreground flex items-center gap-1 mt-0.5">
                        <Calendar className="w-3 h-3" />
                        Published {new Date(reel.created_at).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" })}
                      </p>
                    )}
                  </div>
                </div>
                <Button size="sm" variant="outline" className="text-xs gap-1.5" onClick={() => navigate(`/profile/${reel.user_id}`)}>
                  <User className="w-3.5 h-3.5" /> Creator Profile
                </Button>
              </div>

              <Separator />

              {/* Full Video Title & Detailed Explanation */}
              <div className="space-y-3">
                <div className="flex items-center gap-2">
                  <Badge variant="secondary" className="text-xs gap-1">
                    <BookOpen className="w-3 h-3" /> Detailed Explanation &amp; Study Notes
                  </Badge>
                </div>
                <h1 className="text-2xl sm:text-3xl font-extrabold text-foreground leading-tight">
                  {reel.title || "STEM Reel Lesson"}
                </h1>
                <div className="rounded-xl bg-muted/40 border border-border/60 p-4 sm:p-5">
                  <p className="text-sm sm:text-base text-foreground/90 whitespace-pre-wrap leading-relaxed">
                    {reel.description?.trim()
                      ? reel.description
                      : "The creator has not added extended written notes for this video yet."}
                  </p>
                </div>

                {hashtags.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {hashtags.map((tag) => (
                      <Badge key={tag} variant="outline" className="text-xs text-primary border-primary/30 bg-primary/5">
                        {tag}
                      </Badge>
                    ))}
                  </div>
                )}
              </div>
            </Card>

            {/* Comments & Discussion */}
            <Card className="p-5 sm:p-6 border-border/70 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-bold flex items-center gap-2">
                  <MessageCircle className="w-4 h-4 text-primary" />
                  Discussion &amp; Questions ({reel.comments_count || 0})
                </h2>
              </div>
              <div className="max-h-[460px] overflow-y-auto pr-1">
                <CommentSection reelId={reel.id} onCommentCountChange={loadReelDetail} />
              </div>
            </Card>

            {/* More STEM Reels */}
            {relatedReels.length > 0 && (
              <section className="space-y-3">
                <h3 className="text-sm font-bold uppercase tracking-wider text-muted-foreground">More STEM Reels</h3>
                <div className="grid sm:grid-cols-2 gap-3">
                  {relatedReels.map((rr) => (
                    <Card
                      key={rr.id}
                      onClick={() => navigate(`/reels/${rr.id}/details`)}
                      className="p-3.5 border-border/70 hover:border-primary/40 cursor-pointer flex items-center gap-3 transition-all"
                    >
                      <div className="w-11 h-11 rounded-xl bg-primary/15 text-primary flex items-center justify-center shrink-0">
                        <Play className="w-5 h-5 fill-current" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="font-bold text-sm truncate">{rr.title || "STEM Reel"}</p>
                        <p className="text-xs text-muted-foreground truncate">
                          @{rr.profiles?.name || "Creator"} · {rr.views_count || 0} views
                        </p>
                      </div>
                    </Card>
                  ))}
                </div>
              </section>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
