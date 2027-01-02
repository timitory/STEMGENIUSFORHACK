import { useEffect, useRef, useState } from "react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  CornerDownRight,
  Edit3,
  EyeOff,
  Flag,
  ImagePlus,
  Loader2,
  MessageCircle,
  MessageSquare,
  Send,
  ThumbsUp,
  Trash2,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { TutorAvatar } from "@/components/tutors/TutorAvatar";
import {
  addQuestionComment,
  deleteQuestionChatMessage,
  deleteQuestionComment,
  fetchQuestionChatMessages,
  fetchQuestionComments,
  hideDiscussionItem,
  reportDiscussionItem,
  sendQuestionChatMessage,
  toggleQuestionCommentLike,
  updateQuestionComment,
  uploadDiscussionImage,
  type PastQuestionChatMessage,
  type PastQuestionComment,
} from "@/lib/pastQuestionDiscussionService";

interface PastQuestionDiscussionProps {
  questionId: string;
  questionLabel?: string;
  defaultTab?: "comments" | "chat";
}

function formatRelativeTime(iso: string): string {
  const diffMs = Date.now() - new Date(iso).getTime();
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return "Just now";
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return new Date(iso).toLocaleDateString();
}

/**
 * Per-question interactive community module combining:
 * 1) Structured Comments & Explanations (permanent study notes, edit/delete, likes, replies, moderation)
 * 2) Dedicated Real-time Question Chat Room (live peer discussion, reply threading, avatars, moderation)
 */
export function PastQuestionDiscussion({
  questionId,
  questionLabel,
  defaultTab = "comments",
}: PastQuestionDiscussionProps) {
  const [activeTab, setActiveTab] = useState<"comments" | "chat">(defaultTab);
  const [userId, setUserId] = useState<string | null>(null);
  const [isModerator, setIsModerator] = useState(false);

  // Comments state
  const [comments, setComments] = useState<PastQuestionComment[]>([]);
  const [commentsLoading, setCommentsLoading] = useState(true);
  const [newComment, setNewComment] = useState("");
  const [commentImageFile, setCommentImageFile] = useState<File | null>(null);
  const [commentImagePreview, setCommentImagePreview] = useState<string | null>(null);
  const [replyToComment, setReplyToComment] = useState<PastQuestionComment | null>(null);
  const [editingCommentId, setEditingCommentId] = useState<string | null>(null);
  const [editingText, setEditingText] = useState("");
  const [postingComment, setPostingComment] = useState(false);

  // Chat room state
  const [messages, setMessages] = useState<PastQuestionChatMessage[]>([]);
  const [chatLoading, setChatLoading] = useState(true);
  const [chatInput, setChatInput] = useState("");
  const [chatImageFile, setChatImageFile] = useState<File | null>(null);
  const [chatImagePreview, setChatImagePreview] = useState<string | null>(null);
  const [replyToMsg, setReplyToMsg] = useState<PastQuestionChatMessage | null>(null);
  const [sendingChat, setSendingChat] = useState(false);
  const [lightboxImage, setLightboxImage] = useState<string | null>(null);
  const chatScrollRef = useRef<HTMLDivElement>(null);

  // Reporting modal state
  const [reportTarget, setReportTarget] = useState<{
    type: "comment" | "chat_message";
    id: string;
  } | null>(null);
  const [reportReason, setReportReason] = useState("");
  const [submittingReport, setSubmittingReport] = useState(false);

  useEffect(() => {
    supabase.auth.getUser().then(async ({ data }) => {
      const uid = data.user?.id || null;
      setUserId(uid);
      if (uid) {
        const { data: roleRows } = await supabase
          .from("user_roles")
          .select("role")
          .eq("user_id", uid);
        const mod = (roleRows || []).some((r: any) =>
          ["admin", "super_admin"].includes(String(r.role))
        );
        setIsModerator(mod);
      }
    });
  }, []);

  const loadComments = async (uid: string | null) => {
    setCommentsLoading(true);
    try {
      const data = await fetchQuestionComments(questionId, uid);
      setComments(data);
    } finally {
      setCommentsLoading(false);
    }
  };

  const loadChat = async () => {
    setChatLoading(true);
    try {
      const data = await fetchQuestionChatMessages(questionId);
      setMessages(data);
    } finally {
      setChatLoading(false);
    }
  };

  useEffect(() => {
    if (!questionId) return;
    loadComments(userId);
    loadChat();

    // Real-time subscription scoped to THIS individual past question
    const channel = supabase
      .channel(`pq-discussion-${questionId}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "past_question_chat_messages",
          filter: `question_id=eq.${questionId}`,
        },
        () => {
          void loadChat();
        }
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "past_question_comments",
          filter: `question_id=eq.${questionId}`,
        },
        () => {
          void loadComments(userId);
        }
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [questionId, userId]);

  useEffect(() => {
    if (activeTab === "chat" && chatScrollRef.current) {
      chatScrollRef.current.scrollTop = chatScrollRef.current.scrollHeight;
    }
  }, [messages.length, activeTab]);

  const handleSelectImage = (
    e: React.ChangeEvent<HTMLInputElement>,
    target: "comment" | "chat"
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      toast.error("Please select an image file (JPG, PNG, WebP, GIF).");
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      toast.error("Image must be 10 MB or smaller.");
      return;
    }
    const preview = URL.createObjectURL(file);
    if (target === "comment") {
      if (commentImagePreview) URL.revokeObjectURL(commentImagePreview);
      setCommentImageFile(file);
      setCommentImagePreview(preview);
    } else {
      if (chatImagePreview) URL.revokeObjectURL(chatImagePreview);
      setChatImageFile(file);
      setChatImagePreview(preview);
    }
  };

  const clearSelectedImage = (target: "comment" | "chat") => {
    if (target === "comment") {
      if (commentImagePreview) URL.revokeObjectURL(commentImagePreview);
      setCommentImageFile(null);
      setCommentImagePreview(null);
    } else {
      if (chatImagePreview) URL.revokeObjectURL(chatImagePreview);
      setChatImageFile(null);
      setChatImagePreview(null);
    }
  };

  const handlePostComment = async () => {
    if (!userId) {
      toast.error("Please sign in to post comments.");
      return;
    }
    if (!newComment.trim() && !commentImageFile) return;
    setPostingComment(true);
    try {
      let attachmentUrl: string | null = null;
      if (commentImageFile) {
        attachmentUrl = await uploadDiscussionImage(commentImageFile, userId);
      }
      const created = await addQuestionComment({
        questionId,
        userId,
        content: newComment,
        parentCommentId: replyToComment?.id || null,
        attachmentUrl,
      });
      setComments((prev) => [...prev, created]);
      setNewComment("");
      setReplyToComment(null);
      clearSelectedImage("comment");
      toast.success("Comment added.");
    } catch (err: any) {
      toast.error(err?.message || "Failed to post comment.");
    } finally {
      setPostingComment(false);
    }
  };

  const handleSaveEditComment = async (commentId: string) => {
    try {
      await updateQuestionComment(commentId, editingText);
      setComments((prev) =>
        prev.map((c) =>
          c.id === commentId ? { ...c, content: editingText.trim(), is_edited: true } : c
        )
      );
      setEditingCommentId(null);
      setEditingText("");
      toast.success("Comment updated.");
    } catch (err: any) {
      toast.error(err?.message || "Could not update comment.");
    }
  };

  const handleDeleteComment = async (commentId: string) => {
    try {
      await deleteQuestionComment(commentId);
      setComments((prev) => prev.filter((c) => c.id !== commentId));
      toast.success("Comment deleted.");
    } catch (err: any) {
      toast.error(err?.message || "Could not delete comment.");
    }
  };

  const handleLikeComment = async (c: PastQuestionComment) => {
    if (!userId) {
      toast.error("Please sign in to interact with comments.");
      return;
    }
    const liked = Boolean(c.liked_by_me);
    setComments((prev) =>
      prev.map((item) =>
        item.id === c.id
          ? {
              ...item,
              liked_by_me: !liked,
              likes_count: Math.max(0, item.likes_count + (liked ? -1 : 1)),
            }
          : item
      )
    );
    try {
      await toggleQuestionCommentLike(c.id, userId, liked);
    } catch (err: any) {
      toast.error(err?.message || "Could not update reaction.");
      void loadComments(userId);
    }
  };

  const handleSendChat = async () => {
    if (!userId) {
      toast.error("Please sign in to participate in the question chat room.");
      return;
    }
    if (!chatInput.trim() && !chatImageFile) return;
    setSendingChat(true);
    try {
      let attachmentUrl: string | null = null;
      if (chatImageFile) {
        attachmentUrl = await uploadDiscussionImage(chatImageFile, userId);
      }
      const sent = await sendQuestionChatMessage({
        questionId,
        userId,
        message: chatInput,
        replyToId: replyToMsg?.id || null,
        attachmentUrl,
      });
      setMessages((prev) => (prev.some((m) => m.id === sent.id) ? prev : [...prev, sent]));
      setChatInput("");
      setReplyToMsg(null);
      clearSelectedImage("chat");
    } catch (err: any) {
      toast.error(err?.message || "Failed to send message.");
    } finally {
      setSendingChat(false);
    }
  };

  const handleModerateHide = async (type: "comment" | "chat_message", id: string) => {
    try {
      await hideDiscussionItem(type, id);
      if (type === "comment") {
        setComments((prev) => prev.filter((c) => c.id !== id));
      } else {
        setMessages((prev) => prev.filter((m) => m.id !== id));
      }
      toast.success("Hidden from public discussion.");
    } catch (err: any) {
      toast.error(err?.message || "Moderation action failed.");
    }
  };

  const handleDeleteChat = async (messageId: string) => {
    try {
      await deleteQuestionChatMessage(messageId);
      setMessages((prev) => prev.filter((m) => m.id !== messageId));
      toast.success("Message deleted.");
    } catch (err: any) {
      toast.error(err?.message || "Could not delete message.");
    }
  };

  const handleSubmitReport = async () => {
    if (!userId || !reportTarget || !reportReason.trim()) return;
    setSubmittingReport(true);
    try {
      await reportDiscussionItem({
        targetType: reportTarget.type,
        targetId: reportTarget.id,
        reportedBy: userId,
        reason: reportReason,
      });
      toast.success("Thank you. Our moderation team has received this report.");
      setReportTarget(null);
      setReportReason("");
    } catch (err: any) {
      toast.error(err?.message || "Failed to submit report.");
    } finally {
      setSubmittingReport(false);
    }
  };

  const topLevelComments = comments.filter((c) => !c.parent_comment_id);
  const repliesByParent = new Map<string, PastQuestionComment[]>();
  comments
    .filter((c) => Boolean(c.parent_comment_id))
    .forEach((c) => {
      const list = repliesByParent.get(c.parent_comment_id!) || [];
      list.push(c);
      repliesByParent.set(c.parent_comment_id!, list);
    });

  return (
    <Card className="p-4 sm:p-5 glass-card border-border/60 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
            <MessageSquare className="w-4 h-4 text-primary" />
            Question Learning Community
            {questionLabel && (
              <Badge variant="outline" className="text-[10px]">
                {questionLabel}
              </Badge>
            )}
          </h4>
          <p className="text-[11px] text-muted-foreground">
            Share structured explanations in Comments, or discuss live doubts with peers in this question's Chat Room.
          </p>
        </div>
      </div>

      <Tabs value={activeTab} onValueChange={(v) => setActiveTab(v as "comments" | "chat")}>
        <TabsList className="grid w-full grid-cols-2 bg-secondary/50 p-1">
          <TabsTrigger value="comments" className="text-xs gap-1.5">
            <MessageSquare className="w-3.5 h-3.5" />
            Comments &amp; Notes ({comments.length})
          </TabsTrigger>
          <TabsTrigger value="chat" className="text-xs gap-1.5">
            <MessageCircle className="w-3.5 h-3.5 text-emerald-400" />
            Question Chat Room ({messages.length})
          </TabsTrigger>
        </TabsList>

        {/* TAB 1: STRUCTURED COMMENTS & THOUGHTS */}
        <TabsContent value="comments" className="space-y-4 pt-2">
          <div className="space-y-2">
            {replyToComment && (
              <div className="flex items-center justify-between px-3 py-1.5 rounded-lg bg-primary/10 border border-primary/25 text-xs">
                <span>
                  Replying to <strong>{replyToComment.user_profile?.name || "Student"}</strong>
                </span>
                <button
                  type="button"
                  onClick={() => setReplyToComment(null)}
                  className="text-muted-foreground hover:text-foreground text-[11px]"
                >
                  Cancel
                </button>
              </div>
            )}
            <Textarea
              value={newComment}
              onChange={(e) => setNewComment(e.target.value)}
              placeholder="Share a clearer explanation, mnemonic, alternative method, or attach an image..."
              className="min-h-[76px] text-xs bg-secondary/40"
            />
            {commentImagePreview && (
              <div className="relative inline-block">
                <img
                  src={commentImagePreview}
                  alt="Attachment preview"
                  className="max-h-32 rounded-lg border border-border/60 object-contain"
                />
                <button
                  type="button"
                  onClick={() => clearSelectedImage("comment")}
                  className="absolute -top-2 -right-2 w-5 h-5 rounded-full bg-destructive text-destructive-foreground flex items-center justify-center shadow"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            )}
            <div className="flex items-center justify-between gap-2">
              <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-border/60 bg-secondary/40 hover:bg-secondary cursor-pointer text-xs text-muted-foreground hover:text-foreground transition-colors">
                <ImagePlus className="w-3.5 h-3.5 text-primary" />
                <span>Attach Image</span>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp,image/gif"
                  onChange={(e) => handleSelectImage(e, "comment")}
                  className="hidden"
                />
              </label>
              <Button
                type="button"
                size="sm"
                onClick={handlePostComment}
                disabled={postingComment || (!newComment.trim() && !commentImageFile)}
                className="text-xs gap-1.5"
              >
                {postingComment ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                Post Comment
              </Button>
            </div>
          </div>

          {commentsLoading ? (
            <div className="py-6 flex justify-center">
              <Loader2 className="w-5 h-5 animate-spin text-primary" />
            </div>
          ) : topLevelComments.length === 0 ? (
            <div className="p-6 text-center rounded-xl bg-secondary/20 border border-border/40 text-xs text-muted-foreground">
              No comments yet on this question. Share the first helpful explanation or tip!
            </div>
          ) : (
            <div className="space-y-3">
              {topLevelComments.map((c) => {
                const isOwner = userId === c.user_id;
                const replies = repliesByParent.get(c.id) || [];
                return (
                  <div key={c.id} className="p-3.5 rounded-xl bg-secondary/25 border border-border/40 space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <TutorAvatar
                          name={c.user_profile?.name || "Student"}
                          avatarUrl={c.user_profile?.avatar_url}
                          size="sm"
                        />
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="text-xs font-semibold text-foreground truncate">
                              {c.user_profile?.name || "Student"}
                            </span>
                            {c.user_profile?.role && c.user_profile.role !== "student" && (
                              <Badge variant="outline" className="text-[9px] capitalize py-0">
                                {c.user_profile.role}
                              </Badge>
                            )}
                          </div>
                          <span className="text-[10px] text-muted-foreground">
                            {formatRelativeTime(c.created_at)}
                            {c.is_edited && " • edited"}
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        {isOwner && (
                          <>
                            <Button
                              type="button"
                              size="icon"
                              variant="ghost"
                              className="h-7 w-7"
                              onClick={() => {
                                setEditingCommentId(c.id);
                                setEditingText(c.content);
                              }}
                              title="Edit comment"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </Button>
                            <Button
                              type="button"
                              size="icon"
                              variant="ghost"
                              className="h-7 w-7 text-destructive"
                              onClick={() => handleDeleteComment(c.id)}
                              title="Delete comment"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </Button>
                          </>
                        )}
                        {isModerator && !isOwner && (
                          <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            className="h-7 w-7 text-amber-400"
                            onClick={() => handleModerateHide("comment", c.id)}
                            title="Moderator: hide comment"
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
                            onClick={() => setReportTarget({ type: "comment", id: c.id })}
                            title="Report comment"
                          >
                            <Flag className="w-3.5 h-3.5" />
                          </Button>
                        )}
                      </div>
                    </div>

                    {editingCommentId === c.id ? (
                      <div className="space-y-2">
                        <Textarea
                          value={editingText}
                          onChange={(e) => setEditingText(e.target.value)}
                          className="min-h-[64px] text-xs"
                        />
                        <div className="flex gap-2 justify-end">
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => setEditingCommentId(null)}
                            className="text-xs h-7"
                          >
                            Cancel
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            onClick={() => handleSaveEditComment(c.id)}
                            className="text-xs h-7"
                          >
                            Save
                          </Button>
                        </div>
                      </div>
                    ) : (
                      <div className="space-y-2">
                        <p className="text-xs sm:text-sm text-foreground/90 whitespace-pre-wrap leading-relaxed">
                          {c.content}
                        </p>
                        {c.attachment_url && (
                          <button
                            type="button"
                            onClick={() => setLightboxImage(c.attachment_url!)}
                            className="block rounded-lg overflow-hidden border border-border/60 hover:border-primary/60 transition-colors"
                          >
                            <img
                              src={c.attachment_url}
                              alt="Comment attachment"
                              className="max-h-52 object-contain bg-black/20"
                            />
                          </button>
                        )}
                      </div>
                    )}

                    <div className="flex items-center gap-3 pt-1">
                      <button
                        type="button"
                        onClick={() => handleLikeComment(c)}
                        className={`inline-flex items-center gap-1 text-[11px] font-medium transition-colors ${
                          c.liked_by_me ? "text-primary" : "text-muted-foreground hover:text-foreground"
                        }`}
                      >
                        <ThumbsUp className="w-3.5 h-3.5" />
                        Helpful ({c.likes_count || 0})
                      </button>
                      <button
                        type="button"
                        onClick={() => setReplyToComment(c)}
                        className="inline-flex items-center gap-1 text-[11px] text-muted-foreground hover:text-foreground"
                      >
                        <CornerDownRight className="w-3.5 h-3.5" />
                        Reply
                      </button>
                    </div>

                    {replies.length > 0 && (
                      <div className="pl-4 sm:pl-6 border-l-2 border-border/50 space-y-2 pt-1">
                        {replies.map((rep) => (
                          <div key={rep.id} className="p-2.5 rounded-lg bg-background/50 border border-border/30 space-y-1">
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex items-center gap-2">
                                <TutorAvatar
                                  name={rep.user_profile?.name || "Student"}
                                  avatarUrl={rep.user_profile?.avatar_url}
                                  size="sm"
                                />
                                <span className="text-[11px] font-semibold text-foreground">
                                  {rep.user_profile?.name || "Student"}
                                </span>
                                <span className="text-[10px] text-muted-foreground">
                                  {formatRelativeTime(rep.created_at)}
                                </span>
                              </div>
                              {userId === rep.user_id && (
                                <button
                                  type="button"
                                  onClick={() => handleDeleteComment(rep.id)}
                                  className="text-[10px] text-destructive hover:underline"
                                >
                                  Delete
                                </button>
                              )}
                            </div>
                            <p className="text-xs text-foreground/90 whitespace-pre-wrap">{rep.content}</p>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </TabsContent>

        {/* TAB 2: DEDICATED REAL-TIME CHAT ROOM */}
        <TabsContent value="chat" className="space-y-3 pt-2">
          <div
            ref={chatScrollRef}
            className="h-72 overflow-y-auto rounded-xl bg-secondary/25 border border-border/40 p-3 space-y-2.5"
          >
            {chatLoading ? (
              <div className="h-full flex items-center justify-center">
                <Loader2 className="w-5 h-5 animate-spin text-primary" />
              </div>
            ) : messages.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-center text-xs text-muted-foreground px-4">
                <MessageCircle className="w-7 h-7 text-primary/50 mb-1.5" />
                <p className="font-medium text-foreground">No live messages in this question room yet.</p>
                <p>Ask a question about a concept or reply to help fellow students!</p>
              </div>
            ) : (
              messages.map((m) => {
                const isOwn = userId === m.user_id;
                return (
                  <div
                    key={m.id}
                    className={`flex items-start gap-2.5 p-2.5 rounded-xl border ${
                      isOwn
                        ? "bg-primary/10 border-primary/25"
                        : "bg-card/80 border-border/40"
                    }`}
                  >
                    <TutorAvatar
                      name={m.user_profile?.name || "Student"}
                      avatarUrl={m.user_profile?.avatar_url}
                      size="sm"
                    />
                    <div className="flex-1 min-w-0 space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="text-xs font-semibold text-foreground">
                            {m.user_profile?.name || "Student"}
                          </span>
                          <span className="text-[10px] text-muted-foreground">
                            {formatRelativeTime(m.created_at)}
                          </span>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => setReplyToMsg(m)}
                            className="text-[10px] text-muted-foreground hover:text-primary px-1"
                            title="Reply"
                          >
                            Reply
                          </button>
                          {isOwn && (
                            <button
                              type="button"
                              onClick={() => handleDeleteChat(m.id)}
                              className="text-[10px] text-destructive px-1"
                              title="Delete"
                            >
                              Delete
                            </button>
                          )}
                          {isModerator && !isOwn && (
                            <button
                              type="button"
                              onClick={() => handleModerateHide("chat_message", m.id)}
                              className="text-[10px] text-amber-400 px-1"
                              title="Hide message"
                            >
                              Hide
                            </button>
                          )}
                          {!isOwn && (
                            <button
                              type="button"
                              onClick={() => setReportTarget({ type: "chat_message", id: m.id })}
                              className="text-[10px] text-muted-foreground hover:text-destructive px-1"
                              title="Report message"
                            >
                              Report
                            </button>
                          )}
                        </div>
                      </div>

                      {m.reply_to_preview && (
                        <div className="px-2 py-1 rounded bg-secondary/70 border-l-2 border-primary text-[11px] text-muted-foreground truncate">
                          <span className="font-semibold text-foreground">
                            {m.reply_to_preview.senderName}:{" "}
                          </span>
                          {m.reply_to_preview.message}
                        </div>
                      )}

                      <p className="text-xs sm:text-sm text-foreground whitespace-pre-wrap break-words">
                        {m.message}
                      </p>
                      {m.attachment_url && (
                        <button
                          type="button"
                          onClick={() => setLightboxImage(m.attachment_url!)}
                          className="block mt-1.5 rounded-lg overflow-hidden border border-border/60 hover:border-primary/60 transition-colors"
                        >
                          <img
                            src={m.attachment_url}
                            alt="Chat attachment"
                            className="max-h-48 object-contain bg-black/20"
                          />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {replyToMsg && (
            <div className="flex items-center justify-between px-3 py-1.5 rounded-lg bg-primary/10 border border-primary/25 text-xs">
              <span className="truncate">
                Replying to <strong>{replyToMsg.user_profile?.name || "Student"}</strong>:{" "}
                {replyToMsg.message}
              </span>
              <button
                type="button"
                onClick={() => setReplyToMsg(null)}
                className="text-muted-foreground hover:text-foreground shrink-0 ml-2"
              >
                Cancel
              </button>
            </div>
          )}

          {chatImagePreview && (
            <div className="relative inline-block">
              <img
                src={chatImagePreview}
                alt="Chat attachment preview"
                className="max-h-28 rounded-lg border border-border/60 object-contain"
              />
              <button
                type="button"
                onClick={() => clearSelectedImage("chat")}
                className="absolute -top-2 -right-2 w-5 h-5 rounded-full bg-destructive text-destructive-foreground flex items-center justify-center shadow"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          )}

          <div className="flex gap-2 items-center">
            <label
              className="h-9 w-9 shrink-0 rounded-lg border border-border/60 bg-secondary/40 hover:bg-secondary flex items-center justify-center cursor-pointer text-muted-foreground hover:text-primary transition-colors"
              title="Attach image"
            >
              <ImagePlus className="w-4 h-4" />
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp,image/gif"
                onChange={(e) => handleSelectImage(e, "chat")}
                className="hidden"
              />
            </label>
            <Input
              value={chatInput}
              onChange={(e) => setChatInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  void handleSendChat();
                }
              }}
              placeholder="Ask a question, upload a diagram, or join the discussion..."
              className="text-xs bg-secondary/40"
            />
            <Button
              type="button"
              size="sm"
              onClick={handleSendChat}
              disabled={sendingChat || (!chatInput.trim() && !chatImageFile)}
              className="shrink-0 gap-1.5"
            >
              {sendingChat ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
              Send
            </Button>
          </div>
        </TabsContent>
      </Tabs>

      {/* Attachment Lightbox */}
      <Dialog open={Boolean(lightboxImage)} onOpenChange={(o) => !o && setLightboxImage(null)}>
        <DialogContent className="max-w-3xl p-2 bg-background/95">
          {lightboxImage && (
            <img
              src={lightboxImage}
              alt="Full attachment preview"
              className="w-full max-h-[82vh] object-contain rounded-lg"
            />
          )}
        </DialogContent>
      </Dialog>

      {/* Moderation Report Modal */}
      <Dialog open={Boolean(reportTarget)} onOpenChange={(o) => !o && setReportTarget(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="text-base">Report Inappropriate Content</DialogTitle>
            <DialogDescription className="text-xs">
              Help keep STEM Genius safe and focused on academic collaboration.
            </DialogDescription>
          </DialogHeader>
          <Textarea
            value={reportReason}
            onChange={(e) => setReportReason(e.target.value)}
            placeholder="Describe why this message or comment violates community guidelines..."
            className="min-h-[90px] text-xs"
          />
          <DialogFooter>
            <Button type="button" variant="outline" size="sm" onClick={() => setReportTarget(null)}>
              Cancel
            </Button>
            <Button
              type="button"
              size="sm"
              variant="destructive"
              onClick={handleSubmitReport}
              disabled={submittingReport || !reportReason.trim()}
            >
              {submittingReport ? "Submitting..." : "Submit Report"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
