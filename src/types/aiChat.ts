export type AIChatRole = 'user' | 'assistant' | 'system';

export type DocumentProcessingStatus =
  | 'uploading'
  | 'extracting'
  | 'chunking'
  | 'ready'
  | 'failed';

export type ResponseMode =
  | 'balanced'
  | 'short'
  | 'detailed'
  | 'step_by_step'
  | 'exam_focused'
  | 'beginner';

export interface DocumentCitation {
  documentId: string;
  fileName: string;
  pageNumber: number | null;
  sectionHeading: string | null;
}

export interface AIDocument {
  id: string;
  user_id: string;
  conversation_id: string;
  file_name: string;
  mime_type: string;
  file_size: number;
  storage_path: string | null;
  file_hash: string | null;
  processing_status: DocumentProcessingStatus;
  error_message: string | null;
  page_count: number;
  total_chunks: number;
  is_scanned: boolean;
  extraction_method: string | null;
  extracted_summary: string | null;
  created_at: string;
  updated_at: string;
}

export interface ChatAttachment {
  name: string;
  type: string; // mimeType e.g. "image/png", "application/pdf"
  size: number;
  dataUrl?: string; // base64 or preview url (for images)
  storageUrl?: string;
  storagePath?: string;
  documentId?: string;
  status?: DocumentProcessingStatus;
  errorMessage?: string;
  pageCount?: number;
  totalChunks?: number;
  isScanned?: boolean;
  file?: File; // Retained in memory only for retry if processing fails
}

export interface AIChatMessage {
  id: string;
  conversation_id: string;
  user_id: string;
  role: AIChatRole;
  content: string;
  attachments?: ChatAttachment[];
  metadata?: {
    model?: string;
    provider?: string;
    responseMode?: ResponseMode;
    tokens_used?: number;
    error?: boolean;
    regenerated_from?: string;
    is_streaming?: boolean;
    feedback?: 'helpful' | 'not_helpful' | null;
    citations?: DocumentCitation[];
    attachments?: ChatAttachment[];
    completionStatus?: 'completed' | 'incomplete' | 'interrupted' | 'failed' | 'cancelled' | null;
    finishReason?: string | null;
    [key: string]: any;
  } | null;
  created_at: string;
}

export interface AIChatConversation {
  id: string;
  user_id: string;
  title: string;
  created_at: string;
  updated_at: string;
  last_message_at: string;
  conversation_summary?: string | null;
  settings?: Record<string, any> | null;
  messages?: AIChatMessage[];
  message_count?: number;
}

export interface SendMessageRequest {
  conversationId?: string;
  message: string;
  attachments?: ChatAttachment[];
  documentIds?: string[];
  model?: string;
  responseMode?: ResponseMode;
}

export interface SendMessageResponse {
  conversationId: string;
  conversationTitle: string;
  userMessage: AIChatMessage;
  assistantMessage: AIChatMessage;
  citations?: DocumentCitation[];
  completionStatus?: string;
  finishReason?: string;
}
