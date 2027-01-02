import { supabase } from "@/integrations/supabase/client";

export interface PQCommentUserProfile {
  name: string | null;
  avatar_url: string | null;
  role: string | null;
}

export interface PastQuestionComment {
  id: string;
  question_id: string;
  user_id: string;
  parent_comment_id: string | null;
  content: string;
  attachment_url?: string | null;
  likes_count: number;
  is_edited: boolean;
  is_hidden: boolean;
  created_at: string;
  updated_at: string;
  user_profile?: PQCommentUserProfile;
  liked_by_me?: boolean;
}

export interface PastQuestionChatMessage {
  id: string;
  question_id: string;
  user_id: string;
  reply_to_id: string | null;
  message: string;
  attachment_url?: string | null;
  is_hidden: boolean;
  created_at: string;
  updated_at: string;
  user_profile?: PQCommentUserProfile;
  reply_to_preview?: {
    id: string;
    message: string;
    senderName: string;
  } | null;
}

const db = supabase as any;

async function fetchProfilesMap(userIds: string[]): Promise<Map<string, PQCommentUserProfile>> {
  const uniqueIds = Array.from(new Set(userIds.filter(Boolean)));
  const map = new Map<string, PQCommentUserProfile>();
  if (uniqueIds.length === 0) return map;

  const { data } = await supabase
    .from("profiles")
    .select("id, name, avatar_url, role")
    .in("id", uniqueIds);

  for (const row of (data || []) as any[]) {
    map.set(row.id, {
      name: row.name || "Student",
      avatar_url: row.avatar_url || null,
      role: row.role || null,
    });
  }
  return map;
}

/** Fetches structured comments for an individual past question, attaching commenter profile & like state. */
export async function fetchQuestionComments(
  questionId: string,
  currentUserId?: string | null
): Promise<PastQuestionComment[]> {
  const { data, error } = await db
    .from("past_question_comments")
    .select("*")
    .eq("question_id", questionId)
    .eq("is_hidden", false)
    .order("created_at", { ascending: true });

  if (error) {
    console.error("Error loading question comments:", error);
    return [];
  }

  const rows = (data || []) as PastQuestionComment[];
  const profilesMap = await fetchProfilesMap(rows.map((r) => r.user_id));

  let likedSet = new Set<string>();
  if (currentUserId && rows.length > 0) {
    const { data: likesData } = await db
      .from("past_question_comment_likes")
      .select("comment_id")
      .eq("user_id", currentUserId)
      .in("comment_id", rows.map((r) => r.id));
    likedSet = new Set((likesData || []).map((l: any) => l.comment_id));
  }

  return rows.map((r) => ({
    ...r,
    user_profile: profilesMap.get(r.user_id) || { name: "Student", avatar_url: null, role: null },
    liked_by_me: likedSet.has(r.id),
  }));
}

export async function uploadDiscussionImage(file: File, userId: string): Promise<string> {
  if (!file.type.startsWith("image/")) {
    throw new Error("Only image files (JPG, PNG, WebP, GIF) are allowed.");
  }
  if (file.size > 10 * 1024 * 1024) {
    throw new Error("Image must be 10 MB or smaller.");
  }
  const rawExt = file.name.split(".").pop()?.toLowerCase() || "png";
  const ext = ["jpg", "jpeg", "png", "webp", "gif"].includes(rawExt) ? rawExt : "png";
  const path = `${userId}/${Date.now()}_${crypto.randomUUID()}.${ext}`;
  const { error } = await supabase.storage
    .from("question-discussions-media")
    .upload(path, file, { contentType: file.type, upsert: false });
  if (error) throw new Error(error.message || "Failed to upload image.");
  const { data } = supabase.storage.from("question-discussions-media").getPublicUrl(path);
  return data.publicUrl;
}

export async function askCommunityQuestion(params: {
  questionText: string;
  subject: string;
  examTypeCode?: string;
  topic?: string;
  diagramUrl?: string | null;
  academicCategory?: string;
  courseCode?: string;
}) {
  const { data, error } = await db.rpc("create_community_past_question", {
    p_question_text: params.questionText,
    p_subject: params.subject,
    p_exam_type_code: params.examTypeCode || "UNIVERSITY",
    p_topic: params.topic || null,
    p_diagram_url: params.diagramUrl || null,
    p_academic_category: params.academicCategory || null,
    p_course_code: params.courseCode || null,
    p_year: new Date().getFullYear(),
  });
  if (error) throw new Error(error.message || "Failed to post question.");
  return data;
}

export async function addQuestionComment(params: {
  questionId: string;
  userId: string;
  content: string;
  parentCommentId?: string | null;
  attachmentUrl?: string | null;
}): Promise<PastQuestionComment> {
  const clean = params.content.trim();
  if (!clean && !params.attachmentUrl) throw new Error("Comment text or image cannot be empty.");

  const { data, error } = await db
    .from("past_question_comments")
    .insert({
      question_id: params.questionId,
      user_id: params.userId,
      parent_comment_id: params.parentCommentId || null,
      content: clean || (params.attachmentUrl ? "[Attached image]" : ""),
      attachment_url: params.attachmentUrl || null,
    })
    .select("*")
    .single();

  if (error) throw new Error(error.message || "Failed to post comment.");
  const profilesMap = await fetchProfilesMap([params.userId]);
  return {
    ...(data as PastQuestionComment),
    user_profile: profilesMap.get(params.userId) || { name: "Student", avatar_url: null, role: null },
    liked_by_me: false,
  };
}

export async function updateQuestionComment(commentId: string, content: string): Promise<void> {
  const clean = content.trim();
  if (!clean) throw new Error("Comment cannot be empty.");
  const { error } = await db
    .from("past_question_comments")
    .update({
      content: clean,
      is_edited: true,
      updated_at: new Date().toISOString(),
    })
    .eq("id", commentId);
  if (error) throw new Error(error.message || "Failed to update comment.");
}

export async function deleteQuestionComment(commentId: string): Promise<void> {
  const { error } = await db.from("past_question_comments").delete().eq("id", commentId);
  if (error) throw new Error(error.message || "Failed to delete comment.");
}

export async function toggleQuestionCommentLike(commentId: string, userId: string, currentlyLiked: boolean): Promise<void> {
  if (currentlyLiked) {
    const { error } = await db
      .from("past_question_comment_likes")
      .delete()
      .eq("comment_id", commentId)
      .eq("user_id", userId);
    if (error) throw new Error(error.message);
  } else {
    const { error } = await db.from("past_question_comment_likes").insert({
      comment_id: commentId,
      user_id: userId,
    });
    if (error) throw new Error(error.message);
  }
}

/** Fetches chat history for an individual past question's dedicated discussion room. */
export async function fetchQuestionChatMessages(questionId: string): Promise<PastQuestionChatMessage[]> {
  const { data, error } = await db
    .from("past_question_chat_messages")
    .select("*")
    .eq("question_id", questionId)
    .eq("is_hidden", false)
    .order("created_at", { ascending: true })
    .limit(200);

  if (error) {
    console.error("Error loading question chat messages:", error);
    return [];
  }

  const rows = (data || []) as PastQuestionChatMessage[];
  const profilesMap = await fetchProfilesMap(rows.map((r) => r.user_id));
  const rowById = new Map(rows.map((r) => [r.id, r]));

  return rows.map((r) => {
    const parent = r.reply_to_id ? rowById.get(r.reply_to_id) : undefined;
    const parentName = parent ? profilesMap.get(parent.user_id)?.name || "Student" : "Student";
    return {
      ...r,
      user_profile: profilesMap.get(r.user_id) || { name: "Student", avatar_url: null, role: null },
      reply_to_preview: parent
        ? { id: parent.id, message: parent.message, senderName: parentName }
        : null,
    };
  });
}

export async function sendQuestionChatMessage(params: {
  questionId: string;
  userId: string;
  message: string;
  replyToId?: string | null;
  attachmentUrl?: string | null;
}): Promise<PastQuestionChatMessage> {
  const clean = params.message.trim();
  if (!clean && !params.attachmentUrl) throw new Error("Message or image cannot be empty.");

  const { data, error } = await db
    .from("past_question_chat_messages")
    .insert({
      question_id: params.questionId,
      user_id: params.userId,
      reply_to_id: params.replyToId || null,
      message: clean || (params.attachmentUrl ? "[Shared an image]" : ""),
      attachment_url: params.attachmentUrl || null,
    })
    .select("*")
    .single();

  if (error) throw new Error(error.message || "Failed to send message.");
  const profilesMap = await fetchProfilesMap([params.userId]);
  return {
    ...(data as PastQuestionChatMessage),
    user_profile: profilesMap.get(params.userId) || { name: "Student", avatar_url: null, role: null },
  };
}

export async function hideDiscussionItem(targetType: "comment" | "chat_message", targetId: string): Promise<void> {
  const table = targetType === "comment" ? "past_question_comments" : "past_question_chat_messages";
  const { error } = await db.from(table).update({ is_hidden: true }).eq("id", targetId);
  if (error) throw new Error(error.message || "Failed to hide item.");
}

export async function deleteQuestionChatMessage(messageId: string): Promise<void> {
  const { error } = await db.from("past_question_chat_messages").delete().eq("id", messageId);
  if (error) throw new Error(error.message || "Failed to delete message.");
}

export async function reportDiscussionItem(params: {
  targetType: "comment" | "chat_message" | "video_recommendation";
  targetId: string;
  reportedBy: string;
  reason: string;
}): Promise<void> {
  const { error } = await db.from("past_question_discussion_reports").insert({
    target_type: params.targetType,
    target_id: params.targetId,
    reported_by: params.reportedBy,
    reason: params.reason.trim(),
  });
  if (error) throw new Error(error.message || "Could not submit report.");
}
