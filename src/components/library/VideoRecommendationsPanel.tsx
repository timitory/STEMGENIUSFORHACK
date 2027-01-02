import { useEffect, useState } from "react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  ExternalLink,
  EyeOff,
  Flag,
  Loader2,
  PlayCircle,
  Plus,
  Trash2,
  Video,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { TutorAvatar } from "@/components/tutors/TutorAvatar";
import {
  addVideoRecommendation,
  deleteVideoRecommendation,
  fetchVideoRecommendations,
  hideVideoRecommendation,
  parseAndValidateExternalVideoUrl,
  type VideoRecommendationRecord,
} from "@/lib/pdfReadingService";
import { reportDiscussionItem } from "@/lib/pastQuestionDiscussionService";

interface VideoRecommendationsPanelProps {
  resourceType: "collection" | "book" | "submission";
  resourceId: string;
  resourceTitle?: string;
  compact?: boolean;
  onClose?: () => void;
}

/**
 * Community External Video Recommendations panel (YouTube, Vimeo, Khan Academy, Osmosis, etc.).
 * Enforces external URLs only — no video file uploads.
 */
export function VideoRecommendationsPanel({
  resourceType,
  resourceId,
  resourceTitle,
  compact = false,
  onClose,
}: VideoRecommendationsPanelProps) {
  const [videos, setVideos] = useState<VideoRecommendationRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [userId, setUserId] = useState<string | null>(null);
  const [isModerator, setIsModerator] = useState(false);

  const [showAddForm, setShowAddForm] = useState(false);
  const [videoUrl, setVideoUrl] = useState("");
  const [videoTitle, setVideoTitle] = useState("");
  const [videoDesc, setVideoDesc] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [activeEmbedId, setActiveEmbedId] = useState<string | null>(null);

  const [reportTargetId, setReportTargetId] = useState<string | null>(null);
  const [reportReason, setReportReason] = useState("");

  useEffect(() => {
    supabase.auth.getUser().then(async ({ data }) => {
      const uid = data.user?.id || null;
      setUserId(uid);
      if (uid) {
        const { data: roleRows } = await supabase
          .from("user_roles")
          .select("role")
          .eq("user_id", uid);
        setIsModerator(
          (roleRows || []).some((r: any) => ["admin", "super_admin"].includes(String(r.role)))
        );
      }
    });
  }, []);

  const loadVideos = async () => {
    if (!resourceId) return;
    setLoading(true);
    try {
      const rows = await fetchVideoRecommendations(resourceType, resourceId);
      setVideos(rows);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadVideos();
  }, [resourceType, resourceId]);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!userId) {
      toast.error("Please sign in to recommend educational videos.");
      return;
    }

    const check = parseAndValidateExternalVideoUrl(videoUrl);
    if (!check.valid) {
      toast.error(check.error || "Please enter a valid video URL.");
      return;
    }

    setSubmitting(true);
    try {
      await addVideoRecommendation({
        resourceType,
        resourceId,
        contributorId: userId,
        videoUrl,
        title: videoTitle,
        description: videoDesc,
      });
      toast.success("Video recommendation added!");
      setVideoUrl("");
      setVideoTitle("");
      setVideoDesc("");
      setShowAddForm(false);
      await loadVideos();
    } catch (err: any) {
      toast.error(err?.message || "Could not add video recommendation.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await deleteVideoRecommendation(id);
      setVideos((prev) => prev.filter((v) => v.id !== id));
      toast.success("Recommendation removed.");
    } catch (err: any) {
      toast.error(err?.message || "Failed to delete recommendation.");
    }
  };

  const handleHide = async (id: string) => {
    try {
      await hideVideoRecommendation(id);
      setVideos((prev) => prev.filter((v) => v.id !== id));
      toast.success("Recommendation hidden by moderator.");
    } catch (err: any) {
      toast.error(err?.message || "Failed to hide recommendation.");
    }
  };

  return (
    <div className={compact ? "space-y-3" : "space-y-4"}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h4 className="text-xs sm:text-sm font-bold text-foreground flex items-center gap-1.5">
            <Video className="w-4 h-4 text-primary" />
            Recommended Video Explanations ({videos.length})
          </h4>
          {!compact && resourceTitle && (
            <p className="text-[11px] text-muted-foreground">
              Curated external videos for {resourceTitle} (YouTube, Vimeo, Khan Academy, Osmosis)
            </p>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          <Button
            type="button"
            size="sm"
            variant={showAddForm ? "secondary" : "outline"}
            onClick={() => setShowAddForm((v) => !v)}
            className="h-7 text-xs gap-1"
          >
            <Plus className="w-3.5 h-3.5" />
            Recommend Video
          </Button>
          {onClose && (
            <Button type="button" size="icon" variant="ghost" onClick={onClose} className="h-7 w-7">
              <X className="w-4 h-4" />
            </Button>
          )}
        </div>
      </div>

      {showAddForm && (
        <Card className="p-3.5 border-primary/30 bg-primary/5 space-y-2.5">
          <form onSubmit={handleAdd} className="space-y-2.5">
            <div className="text-[11px] text-muted-foreground">
              Paste an external video link (e.g. YouTube, Vimeo, Khan Academy). Video file uploads are not allowed.
            </div>
            <Input
              value={videoUrl}
              onChange={(e) => setVideoUrl(e.target.value)}
              placeholder="https://www.youtube.com/watch?v=..."
              className="h-8 text-xs bg-background"
              required
            />
            <Input
              value={videoTitle}
              onChange={(e) => setVideoTitle(e.target.value)}
              placeholder="Topic / Video title (e.g. Brachial Plexus Simplified)"
              className="h-8 text-xs bg-background"
            />
            <Textarea
              value={videoDesc}
              onChange={(e) => setVideoDesc(e.target.value)}
              placeholder="Briefly explain why this video is helpful for this material..."
              rows={2}
              className="text-xs bg-background resize-none"
            />
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => setShowAddForm(false)}
                className="h-7 text-xs"
              >
                Cancel
              </Button>
              <Button type="submit" size="sm" disabled={submitting} className="h-7 text-xs gap-1">
                {submitting && <Loader2 className="w-3 h-3 animate-spin" />}
                Save Recommendation
              </Button>
            </div>
          </form>
        </Card>
      )}

      {loading ? (
        <div className="py-6 flex justify-center">
          <Loader2 className="w-5 h-5 animate-spin text-primary" />
        </div>
      ) : videos.length === 0 ? (
        <Card className="p-5 text-center border-border/50 bg-secondary/20 text-xs text-muted-foreground">
          No external video recommendations yet. Know a great explanation? Click <strong>Recommend Video</strong> to share it!
        </Card>
      ) : (
        <div className="space-y-2.5">
          {videos.map((v) => {
            const parsed = parseAndValidateExternalVideoUrl(v.video_url);
            const isOwner = userId === v.contributor_id;
            const isEmbedOpen = activeEmbedId === v.id && parsed.embedUrl;

            return (
              <Card key={v.id} className="p-3 border-border/60 bg-secondary/25 space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="space-y-1 min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <Badge variant="outline" className="text-[10px] uppercase">
                        {v.platform}
                      </Badge>
                      <span className="text-xs font-bold text-foreground truncate">
                        {v.title || v.video_url}
                      </span>
                    </div>
                    {v.description && (
                      <p className="text-xs text-muted-foreground leading-relaxed">{v.description}</p>
                    )}
                    <div className="flex items-center gap-1.5 text-[10px] text-muted-foreground pt-0.5">
                      <TutorAvatar
                        name={v.contributor_name || "User"}
                        avatarUrl={v.contributor_avatar_url}
                        size="sm"
                      />
                      <span>Recommended by {v.contributor_name || "User"}</span>
                    </div>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    {parsed.embedUrl && (
                      <Button
                        type="button"
                        size="sm"
                        variant={isEmbedOpen ? "default" : "outline"}
                        className="h-7 px-2 text-[11px] gap-1"
                        onClick={() => setActiveEmbedId(isEmbedOpen ? null : v.id)}
                      >
                        <PlayCircle className="w-3.5 h-3.5" />
                        {isEmbedOpen ? "Hide" : "Watch"}
                      </Button>
                    )}
                    <a
                      href={v.video_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center justify-center h-7 px-2 rounded-md border border-border/60 text-[11px] text-foreground hover:bg-secondary"
                      title="Open video in new tab"
                    >
                      <ExternalLink className="w-3 h-3" />
                    </a>
                    {isOwner && (
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        className="h-7 w-7 text-destructive"
                        onClick={() => void handleDelete(v.id)}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </Button>
                    )}
                    {isModerator && !isOwner && (
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        className="h-7 w-7 text-amber-400"
                        onClick={() => void handleHide(v.id)}
                      >
                        <EyeOff className="w-3.5 h-3.5" />
                      </Button>
                    )}
                    {!isOwner && (
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        className="h-7 w-7 text-muted-foreground hover:text-destructive"
                        onClick={() => setReportTargetId(v.id)}
                      >
                        <Flag className="w-3.5 h-3.5" />
                      </Button>
                    )}
                  </div>
                </div>

                {isEmbedOpen && parsed.embedUrl && (
                  <div className="aspect-video w-full rounded-lg overflow-hidden border border-border bg-black">
                    <iframe
                      src={parsed.embedUrl}
                      title={v.title || "Educational Video"}
                      className="w-full h-full"
                      allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                      allowFullScreen
                    />
                  </div>
                )}
              </Card>
            );
          })}
        </div>
      )}

      <Dialog open={Boolean(reportTargetId)} onOpenChange={(o) => !o && setReportTargetId(null)}>
        <DialogContent className="max-w-md z-[100]">
          <DialogHeader>
            <DialogTitle className="text-sm font-bold">Report Video Recommendation</DialogTitle>
            <DialogDescription className="text-xs">
              Report broken, irrelevant, or inappropriate external video links.
            </DialogDescription>
          </DialogHeader>
          <Textarea
            value={reportReason}
            onChange={(e) => setReportReason(e.target.value)}
            rows={3}
            placeholder="Reason for reporting..."
            className="text-xs"
          />
          <DialogFooter>
            <Button type="button" size="sm" variant="outline" onClick={() => setReportTargetId(null)}>
              Cancel
            </Button>
            <Button
              type="button"
              size="sm"
              variant="destructive"
              disabled={!reportReason.trim() || !userId}
              onClick={async () => {
                if (!userId || !reportTargetId) return;
                await reportDiscussionItem({
                  targetType: "video_recommendation",
                  targetId: reportTargetId,
                  reportedBy: userId,
                  reason: reportReason,
                });
                toast.success("Report submitted.");
                setReportTargetId(null);
                setReportReason("");
              }}
            >
              Submit Report
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
