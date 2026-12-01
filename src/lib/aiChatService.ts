/**
 * AI Chat Service
 * Handles conversation management, persistent message & document history,
 * SSE streaming, and interactions with the RAG-enabled AI backend.
 */

import { supabase } from "@/integrations/supabase/client";
import {
  AIChatConversation,
  AIChatMessage,
  AIDocument,
  ChatAttachment,
  DocumentCitation,
  ResponseMode,
  SendMessageResponse,
} from "@/types/aiChat";

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL;
const SUPABASE_PUBLISHABLE_KEY = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;

function generateTitleFromMessage(message: string): string {
  const cleaned = (message || "New Topic")
    .trim()
    .replace(/^["']|["']$/g, "")
    .replace(/[\r\n]+/g, " ");
  if (cleaned.length <= 40) return cleaned;
  const words = cleaned.split(" ");
  let title = "";
  for (const word of words) {
    if ((title + " " + word).trim().length > 40) break;
    title = (title + " " + word).trim();
  }
  return title ? `${title}...` : cleaned.slice(0, 37) + "...";
}

export async function fetchUserConversations(): Promise<AIChatConversation[]> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return [];

  const { data, error } = await supabase
    .from("ai_conversations")
    .select("*")
    .eq("user_id", user.id)
    .order("last_message_at", { ascending: false });

  if (error) {
    console.error("Error fetching AI conversations:", error);
    throw error;
  }

  return (data || []) as AIChatConversation[];
}

export async function fetchConversationMessages(conversationId: string): Promise<AIChatMessage[]> {
  const { data, error } = await supabase
    .from("ai_messages")
    .select("*")
    .eq("conversation_id", conversationId)
    .order("created_at", { ascending: true });

  if (error) {
    console.error("Error fetching AI messages:", error);
    throw error;
  }

  return (data || []) as AIChatMessage[];
}

export async function fetchConversationDocuments(conversationId: string): Promise<AIDocument[]> {
  const { data, error } = await (supabase as any)
    .from("ai_documents")
    .select("*")
    .eq("conversation_id", conversationId)
    .order("created_at", { ascending: true });

  if (error) {
    console.error("Error fetching AI documents:", error);
    return [];
  }

  return (data || []) as AIDocument[];
}

export async function ensureConversation(titleHint?: string): Promise<AIChatConversation> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error("You must be logged in");

  const now = new Date().toISOString();
  const { data, error } = await supabase
    .from("ai_conversations")
    .insert({
      user_id: user.id,
      title: generateTitleFromMessage(titleHint || "New Study Session"),
      created_at: now,
      updated_at: now,
      last_message_at: now,
    })
    .select()
    .single();

  if (error || !data) {
    throw new Error(error?.message || "Could not create conversation");
  }
  return data as AIChatConversation;
}

export async function deleteConversationDocument(
  documentId: string,
  storagePath?: string | null
): Promise<void> {
  if (storagePath) {
    await supabase.storage.from("ai-chat-documents").remove([storagePath]);
  }
  const { error } = await (supabase as any)
    .from("ai_documents")
    .delete()
    .eq("id", documentId);
  if (error) throw error;
}

export interface StreamChatParams {
  message: string;
  conversationId?: string | null;
  attachments?: ChatAttachment[];
  documentIds?: string[];
  model?: string;
  responseMode?: ResponseMode;
  skipUserMessageInsert?: boolean;
  signal?: AbortSignal;
  onMeta?: (meta: {
    conversationId: string;
    conversationTitle: string;
    userMessage: AIChatMessage;
    citations: DocumentCitation[];
    model?: string;
    provider?: string;
    completionStatus?: string;
    finishReason?: string;
  }) => void;
  onDelta?: (deltaText: string) => void;
  onDone?: (payload: SendMessageResponse & { completionStatus?: string; finishReason?: string }) => void;
}

export async function streamChatMessage(params: StreamChatParams): Promise<SendMessageResponse> {
  const {
    message,
    conversationId,
    attachments = [],
    documentIds,
    model,
    responseMode = "balanced",
    skipUserMessageInsert = false,
    signal,
    onMeta,
    onDelta,
    onDone,
  } = params;

  const { data: { session } } = await supabase.auth.getSession();
  if (!session?.access_token) {
    throw new Error("You must be logged in to chat with STEM Genius AI");
  }

  const cleanAttachments = attachments.map((att) => ({
    name: att.name,
    type: att.type,
    size: att.size,
    documentId: att.documentId,
    storagePath: att.storagePath,
    dataUrl: att.type.startsWith("image/") ? att.dataUrl : undefined,
  }));

  const response = await fetch(`${SUPABASE_URL}/functions/v1/gemini-chat`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${session.access_token}`,
      apikey: SUPABASE_PUBLISHABLE_KEY,
    },
    body: JSON.stringify({
      conversationId: conversationId || null,
      message: message.trim(),
      attachments: cleanAttachments,
      documentIds: documentIds && documentIds.length > 0 ? documentIds : null,
      model: model || undefined,
      responseMode,
      stream: true,
      skipUserMessageInsert,
    }),
    signal,
  });

  if (!response.ok) {
    const errBody = await response.json().catch(() => ({}));
    throw new Error(errBody?.error || `AI request failed (${response.status})`);
  }

  const contentType = response.headers.get("content-type") || "";
  if (!contentType.includes("text/event-stream") || !response.body) {
    const jsonData = (await response.json()) as SendMessageResponse;
    onDone?.(jsonData);
    return jsonData;
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let finalPayload: SendMessageResponse | null = null;
  let currentEvent = "message";

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    const blocks = buffer.split("\n\n");
    buffer = blocks.pop() || "";

    for (const block of blocks) {
      const lines = block.split("\n");
      let dataStr = "";
      currentEvent = "message";

      for (const line of lines) {
        if (line.startsWith("event:")) {
          currentEvent = line.slice(6).trim();
        } else if (line.startsWith("data:")) {
          dataStr += (dataStr ? "\n" : "") + line.slice(5);
        }
      }

      if (!dataStr) continue;
      try {
        const parsed = JSON.parse(dataStr);
        if (currentEvent === "meta") {
          onMeta?.(parsed);
        } else if (currentEvent === "delta") {
          if (parsed.text) onDelta?.(parsed.text);
        } else if (currentEvent === "done") {
          finalPayload = parsed as SendMessageResponse;
          onDone?.({
            ...finalPayload,
            completionStatus: parsed.completionStatus,
            finishReason: parsed.finishReason,
          });
        } else if (currentEvent === "error") {
          throw new Error(parsed.error || "Streaming error occurred");
        }
      } catch (parseErr: any) {
        if (currentEvent === "error") throw parseErr;
      }
    }
  }

  if (!finalPayload) {
    // Stream ended without a done event — network interruption
    // Return a synthetic interrupted response rather than throwing
    // The accumulated content is preserved in the calling code's `accumulated` variable
    throw new Error("STREAM_INTERRUPTED");
  }

  return finalPayload;
}

export async function repairMermaidWithAI(invalidCode: string, parserError?: string): Promise<string> {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session?.access_token) {
    throw new Error("Not authenticated");
  }

  const response = await fetch(`${SUPABASE_URL}/functions/v1/gemini-chat`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${session.access_token}`,
      apikey: SUPABASE_PUBLISHABLE_KEY,
    },
    body: JSON.stringify({
      action: "repair-mermaid",
      invalidCode,
      parserError,
    }),
  });

  if (!response.ok) {
    const errBody = await response.json().catch(() => ({}));
    throw new Error(errBody?.error || `Mermaid repair request failed (${response.status})`);
  }

  const data = await response.json();
  return data.repairedCode || "";
}

export async function sendChatMessage(
  message: string,
  conversationId?: string,
  attachments?: ChatAttachment[],
  model?: string,
  responseMode: ResponseMode = "balanced"
): Promise<SendMessageResponse> {
  return streamChatMessage({
    message,
    conversationId,
    attachments,
    model,
    responseMode,
  });
}

export async function updateMessageFeedback(
  messageId: string,
  feedback: "helpful" | "not_helpful" | null,
  existingMetadata?: Record<string, any> | null
): Promise<void> {
  const { error } = await supabase
    .from("ai_messages")
    .update({
      metadata: {
        ...(existingMetadata || {}),
        feedback,
      },
    })
    .eq("id", messageId);

  if (error) {
    console.error("Failed to save message feedback:", error);
    throw error;
  }
}

export async function updateMessageContent(messageId: string, content: string): Promise<void> {
  const { error } = await supabase
    .from("ai_messages")
    .update({ content })
    .eq("id", messageId);
  if (error) throw error;
}

export async function deleteMessagesAfter(
  conversationId: string,
  afterIsoTimestamp: string
): Promise<void> {
  const { error } = await supabase
    .from("ai_messages")
    .delete()
    .eq("conversation_id", conversationId)
    .gt("created_at", afterIsoTimestamp);
  if (error) throw error;
}

export async function renameConversation(conversationId: string, newTitle: string): Promise<boolean> {
  const { error } = await supabase
    .from("ai_conversations")
    .update({
      title: newTitle.trim(),
      updated_at: new Date().toISOString(),
    })
    .eq("id", conversationId);

  if (error) {
    console.error("Error renaming conversation:", error);
    throw error;
  }
  return true;
}

export async function deleteConversation(conversationId: string): Promise<boolean> {
  const { data: docs } = await (supabase as any)
    .from("ai_documents")
    .select("storage_path")
    .eq("conversation_id", conversationId);

  if (Array.isArray(docs) && docs.length > 0) {
    const paths = docs.map((d: any) => d.storage_path).filter(Boolean);
    if (paths.length > 0) {
      await supabase.storage.from("ai-chat-documents").remove(paths);
    }
  }

  const { error } = await supabase
    .from("ai_conversations")
    .delete()
    .eq("id", conversationId);

  if (error) {
    console.error("Error deleting conversation:", error);
    throw error;
  }
  return true;
}

export async function clearAllConversations(): Promise<boolean> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return false;

  const { data: docs } = await (supabase as any)
    .from("ai_documents")
    .select("storage_path")
    .eq("user_id", user.id);

  if (Array.isArray(docs) && docs.length > 0) {
    const paths = docs.map((d: any) => d.storage_path).filter(Boolean);
    if (paths.length > 0) {
      await supabase.storage.from("ai-chat-documents").remove(paths);
    }
  }

  const { error } = await supabase
    .from("ai_conversations")
    .delete()
    .eq("user_id", user.id);

  if (error) {
    console.error("Error clearing all conversations:", error);
    throw error;
  }
  return true;
}
