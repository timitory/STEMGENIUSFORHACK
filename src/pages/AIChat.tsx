import { useState, useEffect, useRef } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { Header } from "@/components/dashboard/Header";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  Brain,
  Sparkles,
  Send,
  Plus,
  Trash2,
  Edit2,
  Copy,
  Check,
  RotateCcw,
  AlertCircle,
  Loader2,
  MessageSquare,
  Search,
  PanelLeftClose,
  PanelLeft,
  BookOpen,
  GraduationCap,
  FileText,
  Calculator,
  User,
  Paperclip,
  X,
  Square,
  ThumbsUp,
  ThumbsDown,
  Volume2,
  RefreshCw,
  CheckCircle2,
  SlidersHorizontal,
  Layers,
  Pencil,
} from "lucide-react";
import { toast } from "sonner";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import rehypeKatex from "rehype-katex";
import "katex/dist/katex.min.css";
import {
  fetchUserConversations,
  fetchConversationMessages,
  fetchConversationDocuments,
  ensureConversation,
  deleteConversationDocument,
  streamChatMessage,
  updateMessageFeedback,
  updateMessageContent,
  deleteMessagesAfter,
  renameConversation,
  deleteConversation,
  clearAllConversations,
} from "@/lib/aiChatService";
import { processAndIndexChatFile, validateChatFile } from "@/lib/documentProcessor";
import {
  AIChatConversation,
  AIChatMessage,
  AIDocument,
  ChatAttachment,
  ResponseMode,
} from "@/types/aiChat";
import { DiagramViewer } from "@/components/chat/DiagramViewer";

const RESPONSE_MODE_OPTIONS: { value: ResponseMode; label: string }[] = [
  { value: "balanced", label: "Balanced Tutor" },
  { value: "short", label: "Short & Concise" },
  { value: "detailed", label: "Detailed / Medical" },
  { value: "step_by_step", label: "Step-by-Step" },
  { value: "exam_focused", label: "Exam-Focused" },
  { value: "beginner", label: "Beginner-Friendly" },
];

const MODEL_OPTIONS = [
  { value: "gemini-2.5-flash", label: "Gemini 2.5 Flash" },
  { value: "gemini-2.5-pro", label: "Gemini 2.5 Pro" },
  { value: "gemini-2.0-flash", label: "Gemini 2.0 Flash" },
  { value: "gpt-4o-mini", label: "OpenAI GPT-4o Mini" },
  { value: "gpt-4o", label: "OpenAI GPT-4o" },
];

export default function AIChat() {
  const { conversationId } = useParams<{ conversationId?: string }>();
  const navigate = useNavigate();

  const [user, setUser] = useState<any>(null);
  const [profile, setProfile] = useState<any>(null);

  // Conversations, Messages & Documents
  const [conversations, setConversations] = useState<AIChatConversation[]>([]);
  const [activeConversationId, setActiveConversationId] = useState<string | null>(
    conversationId || null
  );
  const [messages, setMessages] = useState<AIChatMessage[]>([]);
  const [conversationDocs, setConversationDocs] = useState<AIDocument[]>([]);
  const [selectedDocIds, setSelectedDocIds] = useState<string[]>([]);
  const [loadingConversations, setLoadingConversations] = useState(true);
  const [loadingMessages, setLoadingMessages] = useState(false);

  // Controls & Settings
  const [searchQuery, setSearchQuery] = useState("");
  const [responseMode, setResponseMode] = useState<ResponseMode>("balanced");
  const [selectedModel, setSelectedModel] = useState<string>("gemini-2.5-flash");

  // Input, Attachments & Streaming state
  const [inputMessage, setInputMessage] = useState("");
  const [attachments, setAttachments] = useState<ChatAttachment[]>([]);
  const [isSending, setIsSending] = useState(false);
  const [streamingContent, setStreamingContent] = useState("");
  const [copiedMessageId, setCopiedMessageId] = useState<string | null>(null);
  const [speakingMessageId, setSpeakingMessageId] = useState<string | null>(null);

  // Edit user message state
  const [editingMsgId, setEditingMsgId] = useState<string | null>(null);
  const [editingMsgText, setEditingMsgText] = useState("");

  // Mobile Drawer state
  const [sidebarOpen, setSidebarOpen] = useState(false);

  // Dialogs
  const [renameDialogOpen, setRenameDialogOpen] = useState(false);
  const [targetConvToRename, setTargetConvToRename] =
    useState<AIChatConversation | null>(null);
  const [newTitleInput, setNewTitleInput] = useState("");

  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [targetConvToDelete, setTargetConvToDelete] =
    useState<AIChatConversation | null>(null);

  const [clearAllDialogOpen, setClearAllDialogOpen] = useState(false);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const processSingleAttachment = async (
    file: File,
    attIndexId: string,
    convId: string,
    userId: string
  ) => {
    try {
      const { document, imageDataUrl } = await processAndIndexChatFile({
        file,
        conversationId: convId,
        userId,
        onStatus: (status) => {
          setAttachments((prev) =>
            prev.map((a) =>
              a.name === file.name && a.size === file.size && a.documentId !== "done"
                ? { ...a, status }
                : a
            )
          );
        },
      });

      setAttachments((prev) =>
        prev.map((a) =>
          (a.storagePath === attIndexId || (a.name === file.name && a.size === file.size))
            ? {
                ...a,
                status: "ready",
                documentId: document.id,
                storagePath: document.storage_path || undefined,
                pageCount: document.page_count,
                totalChunks: document.total_chunks,
                isScanned: document.is_scanned,
                dataUrl: imageDataUrl || a.dataUrl,
                errorMessage: undefined,
              }
            : a
        )
      );

      setConversationDocs((prev) => {
        const exists = prev.some((d) => d.id === document.id);
        return exists ? prev.map((d) => (d.id === document.id ? document : d)) : [...prev, document];
      });

      toast.success(
        `"${file.name}" ready (${document.page_count} page${document.page_count === 1 ? "" : "s"}, ${document.total_chunks} indexed sections)`
      );
    } catch (err: any) {
      console.error("File processing failed:", err);
      setAttachments((prev) =>
        prev.map((a) =>
          (a.storagePath === attIndexId || (a.name === file.name && a.size === file.size))
            ? {
                ...a,
                status: "failed",
                errorMessage: err.message || "Processing failed",
              }
            : a
        )
      );
      toast.error(err.message || `Failed to process "${file.name}"`);
    }
  };

  const handleFileSelect = async (files: FileList | null) => {
    if (!files || files.length === 0 || !user) return;
    const fileArray = Array.from(files);

    // Validate all files first
    const validFiles: File[] = [];
    for (const file of fileArray) {
      const check = validateChatFile(file);
      if (!check.valid) {
        toast.error(check.error || `Unsupported file: ${file.name}`);
      } else {
        validFiles.push(file);
      }
    }
    if (validFiles.length === 0) return;

    // Ensure a conversation exists so documents can be indexed into it immediately
    let convId = activeConversationId;
    if (!convId) {
      try {
        const newConv = await ensureConversation(`Study: ${validFiles[0].name}`);
        convId = newConv.id;
        setActiveConversationId(convId);
        setConversations((prev) => [newConv, ...prev]);
        navigate(`/ai-chat/${convId}`, { replace: true });
      } catch (err: any) {
        toast.error(err.message || "Could not initialize conversation for upload");
        return;
      }
    }

    for (const file of validFiles) {
      const tempKey = `pending-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const previewUrl = file.type.startsWith("image/") ? URL.createObjectURL(file) : undefined;

      setAttachments((prev) => [
        ...prev,
        {
          name: file.name,
          type: file.type || "application/octet-stream",
          size: file.size,
          dataUrl: previewUrl,
          storagePath: tempKey,
          status: "uploading",
          file,
        },
      ]);

      processSingleAttachment(file, tempKey, convId, user.id);
    }
  };

  const retryFailedAttachment = (att: ChatAttachment) => {
    if (!att.file || !activeConversationId || !user) return;
    setAttachments((prev) =>
      prev.map((a) =>
        a.name === att.name && a.size === att.size
          ? { ...a, status: "uploading", errorMessage: undefined }
          : a
      )
    );
    processSingleAttachment(att.file, att.storagePath || att.name, activeConversationId, user.id);
  };

  const removeAttachment = (indexToRemove: number) => {
    setAttachments((prev) => prev.filter((_, i) => i !== indexToRemove));
  };

  const suggestionCards = [
    {
      title: "Explain a difficult concept",
      prompt:
        "Explain how photosynthesis converts light energy into chemical energy step by step with chemical equations and a flowchart.",
      icon: <BookOpen className="w-4 h-4 text-emerald-500" />,
    },
    {
      title: "Prepare for examinations",
      prompt:
        "Give me 5 practice multiple-choice questions on projectile motion for the JAMB / WAEC examination with detailed solutions.",
      icon: <GraduationCap className="w-4 h-4 text-primary" />,
    },
    {
      title: "Solve mathematics step-by-step",
      prompt:
        "How do I solve quadratic equations using the quadratic formula? Please provide an example with complex roots.",
      icon: <Calculator className="w-4 h-4 text-accent" />,
    },
    {
      title: "Analyze uploaded notes or slides",
      prompt:
        "Summarize my uploaded document(s), extract key definitions, high-yield exam takeaways, and create a comparison table.",
      icon: <FileText className="w-4 h-4 text-sky-500" />,
    },
  ];

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      if (!session?.user) {
        navigate("/auth");
        return;
      }
      setUser(session.user);
      loadUserProfile(session.user.id);
      loadConversations();
    });
  }, [navigate]);

  const loadUserProfile = async (userId: string) => {
    const { data } = await supabase.from("profiles").select("*").eq("id", userId).maybeSingle();
    if (data) setProfile(data);
  };

  const loadConversations = async () => {
    try {
      setLoadingConversations(true);
      const convs = await fetchUserConversations();
      setConversations(convs);

      if (conversationId) {
        setActiveConversationId(conversationId);
        loadConversationData(conversationId);
      }
    } catch (err) {
      console.error("Failed to load conversations:", err);
      toast.error("Could not load previous chats");
    } finally {
      setLoadingConversations(false);
    }
  };

  const loadConversationData = async (convId: string) => {
    try {
      setLoadingMessages(true);
      const [msgs, docs] = await Promise.all([
        fetchConversationMessages(convId),
        fetchConversationDocuments(convId),
      ]);
      setMessages(msgs);
      setConversationDocs(docs);
      setSelectedDocIds([]);
    } catch (err) {
      console.error("Failed to load conversation data:", err);
      toast.error("Could not load messages for this conversation");
    } finally {
      setLoadingMessages(false);
    }
  };

  const selectConversation = (id: string) => {
    setActiveConversationId(id);
    setAttachments([]);
    navigate(`/ai-chat/${id}`);
    loadConversationData(id);
    setSidebarOpen(false);
  };

  const handleStartNewChat = () => {
    abortControllerRef.current?.abort();
    setActiveConversationId(null);
    setMessages([]);
    setConversationDocs([]);
    setSelectedDocIds([]);
    setAttachments([]);
    setInputMessage("");
    setStreamingContent("");
    navigate("/ai-chat");
    setSidebarOpen(false);
    textareaRef.current?.focus();
  };

  const scrollToBottom = (smooth = true) => {
    messagesEndRef.current?.scrollIntoView({ behavior: smooth ? "smooth" : "auto" });
  };

  useEffect(() => {
    scrollToBottom(false);
  }, [messages, streamingContent, isSending]);

  const handleStopGeneration = () => {
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    setIsSending(false);
    toast.info("Generation stopped");
  };

  const handleSendMessage = async (
    textToSend?: string,
    options?: { skipUserMessageInsert?: boolean }
  ) => {
    const text = (textToSend ?? inputMessage).trim();
    const stillProcessing = attachments.some(
      (a) => a.status === "uploading" || a.status === "extracting" || a.status === "chunking"
    );

    if (stillProcessing) {
      toast.info("Please wait a moment for your uploaded file(s) to finish indexing.");
      return;
    }

    const readyAttachments = attachments.filter((a) => a.status === "ready");
    if ((!text && readyAttachments.length === 0) || isSending) return;

    if (!textToSend) setInputMessage("");
    setAttachments((prev) => prev.filter((a) => a.status === "failed"));
    setIsSending(true);
    setStreamingContent("");

    const tempUserMsgId = `temp-user-${Date.now()}`;
    const optimisticUserMsg: AIChatMessage = {
      id: tempUserMsgId,
      conversation_id: activeConversationId || "temp",
      user_id: user?.id || "",
      role: "user",
      content:
        text ||
        (readyAttachments.length > 0
          ? `[Uploaded ${readyAttachments.map((a) => a.name).join(", ")}]`
          : ""),
      attachments: readyAttachments,
      metadata: { attachments: readyAttachments },
      created_at: new Date().toISOString(),
    };

    if (!options?.skipUserMessageInsert) {
      setMessages((prev) => [...prev, optimisticUserMsg]);
    }

    const controller = new AbortController();
    abortControllerRef.current = controller;

    try {
      let accumulated = "";
      const response = await streamChatMessage({
        message: text,
        conversationId: activeConversationId,
        attachments: readyAttachments,
        documentIds: selectedDocIds.length > 0 ? selectedDocIds : undefined,
        model: selectedModel,
        responseMode,
        skipUserMessageInsert: options?.skipUserMessageInsert,
        signal: controller.signal,
        onMeta: (meta) => {
          if (!activeConversationId && meta.conversationId) {
            setActiveConversationId(meta.conversationId);
            navigate(`/ai-chat/${meta.conversationId}`, { replace: true });
          }
          if (meta.userMessage && !options?.skipUserMessageInsert) {
            setMessages((prev) => [
              ...prev.filter((m) => m.id !== tempUserMsgId),
              meta.userMessage,
            ]);
          }
        },
        onDelta: (delta) => {
          accumulated += delta;
          setStreamingContent(accumulated);
        },
      });

      setStreamingContent("");
      setMessages((prev) => {
        const filtered = prev.filter((m) => m.id !== tempUserMsgId);
        const hasUser = filtered.some((m) => m.id === response.userMessage?.id);
        return [
          ...filtered,
          ...(hasUser || options?.skipUserMessageInsert ? [] : [response.userMessage]),
          response.assistantMessage,
        ];
      });

      const updatedConvs = await fetchUserConversations();
      setConversations(updatedConvs);
    } catch (err: any) {
      if (err?.name === "AbortError") {
        if (streamingContent.trim()) {
          setMessages((prev) => [
            ...prev,
            {
              id: `partial-${Date.now()}`,
              conversation_id: activeConversationId || "temp",
              user_id: user?.id || "",
              role: "assistant",
              content: streamingContent + "\n\n*(Generation stopped)*",
              created_at: new Date().toISOString(),
            },
          ]);
        }
        setStreamingContent("");
        return;
      }
      console.error("Failed to send message:", err);
      toast.error(err.message || "Failed to receive response from STEM Genius AI");
      setStreamingContent("");
      if (!options?.skipUserMessageInsert) {
        setMessages((prev) => [
          ...prev.filter((m) => m.id !== tempUserMsgId),
          {
            ...optimisticUserMsg,
            metadata: { error: true, attachments: readyAttachments },
          },
        ]);
      }
    } finally {
      abortControllerRef.current = null;
      setIsSending(false);
      textareaRef.current?.focus();
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSendMessage();
    }
  };

  const handleCopy = (id: string, text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedMessageId(id);
    toast.success("Copied to clipboard");
    setTimeout(() => setCopiedMessageId(null), 2000);
  };

  const handleRegenerate = async () => {
    const lastUserMsg = [...messages].reverse().find((m) => m.role === "user");
    if (!lastUserMsg || !activeConversationId) return;
    try {
      await deleteMessagesAfter(activeConversationId, lastUserMsg.created_at);
      setMessages((prev) => {
        const idx = prev.findIndex((m) => m.id === lastUserMsg.id);
        return idx >= 0 ? prev.slice(0, idx + 1) : prev;
      });
      await handleSendMessage(lastUserMsg.content, { skipUserMessageInsert: true });
    } catch (err: any) {
      toast.error(err.message || "Could not regenerate response");
    }
  };

  const handleContinueGeneration = async (msg: AIChatMessage) => {
    if (!activeConversationId || isSending) return;
    const continuationPrompt = `You stopped mid-response. Please continue EXACTLY from where you left off. Do not repeat any content you already provided. Do not add a preamble or restart. Just continue the explanation seamlessly from your last word.`;
    setIsSending(true);
    setStreamingContent("");
    const controller = new AbortController();
    abortControllerRef.current = controller;
    try {
      let accumulated = "";
      const response = await streamChatMessage({
        message: continuationPrompt,
        conversationId: activeConversationId,
        model: selectedModel,
        responseMode,
        signal: controller.signal,
        onMeta: (meta) => {},
        onDelta: (delta) => {
          accumulated += delta;
          setStreamingContent(accumulated);
        },
      });
      setStreamingContent("");
      setMessages((prev) => [...prev, response.assistantMessage]);
      const updatedConvs = await fetchUserConversations();
      setConversations(updatedConvs);
    } catch (err: any) {
      if (err?.name !== "AbortError") {
        toast.error(err.message || "Could not continue generation");
      }
      setStreamingContent("");
    } finally {
      abortControllerRef.current = null;
      setIsSending(false);
    }
  };

  const handleSaveEditedMessage = async (msg: AIChatMessage) => {
    const trimmed = editingMsgText.trim();
    if (!trimmed || !activeConversationId) return;
    try {
      await updateMessageContent(msg.id, trimmed);
      await deleteMessagesAfter(activeConversationId, msg.created_at);
      setMessages((prev) => {
        const idx = prev.findIndex((m) => m.id === msg.id);
        if (idx < 0) return prev;
        return [...prev.slice(0, idx), { ...msg, content: trimmed }];
      });
      setEditingMsgId(null);
      setEditingMsgText("");
      await handleSendMessage(trimmed, { skipUserMessageInsert: true });
    } catch (err: any) {
      toast.error(err.message || "Failed to edit message");
    }
  };

  const handleFeedback = async (
    msg: AIChatMessage,
    rating: "helpful" | "not_helpful"
  ) => {
    const nextRating = msg.metadata?.feedback === rating ? null : rating;
    setMessages((prev) =>
      prev.map((m) =>
        m.id === msg.id
          ? { ...m, metadata: { ...(m.metadata || {}), feedback: nextRating } }
          : m
      )
    );
    try {
      await updateMessageFeedback(msg.id, nextRating, msg.metadata);
    } catch {
      toast.error("Could not save feedback");
    }
  };

  const handleReadAloud = async (msg: AIChatMessage) => {
    if (speakingMessageId === msg.id) {
      audioRef.current?.pause();
      setSpeakingMessageId(null);
      return;
    }

    try {
      setSpeakingMessageId(msg.id);
      const plainText = msg.content
        .replace(/```[\s\S]*?```/g, " ")
        .replace(/[#*_`$>]/g, "")
        .slice(0, 1800);

      const { data, error } = await supabase.functions.invoke("text-to-speech", {
        body: { text: plainText, voice: "Emma" },
      });

      if (error || !data?.audioContent) {
        throw new Error(error?.message || "TTS unavailable");
      }

      const audio = new Audio(`data:audio/mp3;base64,${data.audioContent}`);
      audioRef.current = audio;
      audio.onended = () => setSpeakingMessageId(null);
      audio.onerror = () => setSpeakingMessageId(null);
      await audio.play();
    } catch {
      setSpeakingMessageId(null);
      toast.error("Audio playback unavailable right now");
    }
  };

  const handleDeleteDoc = async (doc: AIDocument) => {
    try {
      await deleteConversationDocument(doc.id, doc.storage_path);
      setConversationDocs((prev) => prev.filter((d) => d.id !== doc.id));
      setSelectedDocIds((prev) => prev.filter((id) => id !== doc.id));
      toast.success(`Removed "${doc.file_name}"`);
    } catch {
      toast.error("Failed to remove document");
    }
  };

  const toggleDocFocus = (docId: string) => {
    setSelectedDocIds((prev) =>
      prev.includes(docId) ? prev.filter((id) => id !== docId) : [...prev, docId]
    );
  };

  // Rename / Delete / Clear dialogs
  const openRenameModal = (conv: AIChatConversation, e: React.MouseEvent) => {
    e.stopPropagation();
    setTargetConvToRename(conv);
    setNewTitleInput(conv.title);
    setRenameDialogOpen(true);
  };

  const handleConfirmRename = async () => {
    if (!targetConvToRename || !newTitleInput.trim()) return;
    try {
      await renameConversation(targetConvToRename.id, newTitleInput.trim());
      setConversations((prev) =>
        prev.map((c) =>
          c.id === targetConvToRename.id ? { ...c, title: newTitleInput.trim() } : c
        )
      );
      toast.success("Conversation renamed");
      setRenameDialogOpen(false);
    } catch {
      toast.error("Failed to rename conversation");
    }
  };

  const openDeleteModal = (conv: AIChatConversation, e: React.MouseEvent) => {
    e.stopPropagation();
    setTargetConvToDelete(conv);
    setDeleteDialogOpen(true);
  };

  const handleConfirmDelete = async () => {
    if (!targetConvToDelete) return;
    try {
      await deleteConversation(targetConvToDelete.id);
      setConversations((prev) => prev.filter((c) => c.id !== targetConvToDelete.id));
      if (activeConversationId === targetConvToDelete.id) {
        handleStartNewChat();
      }
      toast.success("Conversation deleted");
      setDeleteDialogOpen(false);
    } catch {
      toast.error("Failed to delete conversation");
    }
  };

  const handleConfirmClearAll = async () => {
    try {
      await clearAllConversations();
      setConversations([]);
      handleStartNewChat();
      toast.success("Conversation history cleared");
      setClearAllDialogOpen(false);
    } catch {
      toast.error("Failed to clear chat history");
    }
  };

  const filteredConversations = conversations.filter((c) =>
    c.title.toLowerCase().includes(searchQuery.toLowerCase())
  );

  const activeConv = conversations.find((c) => c.id === activeConversationId);
  const readyConvDocs = conversationDocs.filter((d) => d.processing_status === "ready");
  const hasProcessingAttachments = attachments.some(
    (a) => a.status === "uploading" || a.status === "extracting" || a.status === "chunking"
  );

  const renderMarkdown = (content: string, isStreaming = false) => (
    <div className="prose prose-sm dark:prose-invert max-w-none text-xs sm:text-sm">
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkMath]}
        rehypePlugins={[rehypeKatex]}
        components={{
          table: ({ node, ...props }) => (
            <div className="overflow-x-auto my-3 rounded-xl border border-border/70 shadow-sm bg-card/60">
              <table className="w-full text-xs sm:text-sm text-left border-collapse" {...props} />
            </div>
          ),
          thead: ({ node, ...props }) => (
            <thead
              className="bg-secondary/70 border-b border-border/70 text-foreground font-semibold"
              {...props}
            />
          ),
          th: ({ node, ...props }) => (
            <th
              className="py-2.5 px-3 text-xs font-bold tracking-wide uppercase border-r last:border-r-0 border-border/50 text-foreground"
              {...props}
            />
          ),
          td: ({ node, ...props }) => (
            <td
              className="py-2 px-3 border-b border-r last:border-r-0 border-border/40 text-foreground/90"
              {...props}
            />
          ),
          img: ({ node, ...props }) => (
            <div className="my-3 rounded-xl overflow-hidden border border-border/60 shadow-md bg-secondary/20">
              <img
                className="max-w-full h-auto object-cover rounded-xl mx-auto max-h-96"
                loading="lazy"
                {...props}
              />
              {props.alt && (
                <p className="text-[11px] text-muted-foreground text-center py-1.5 px-3 bg-secondary/40 border-t border-border/40">
                  {props.alt}
                </p>
              )}
            </div>
          ),
          code: ({ node, inline, className, children, ...props }: any) => {
            const match = /language-(\w+)/.exec(className || "");
            const lang = match ? match[1] : "";
            const codeString = String(children).replace(/\n$/, "");

            if (
              lang === "mermaid" ||
              codeString.startsWith("graph TD") ||
              codeString.startsWith("graph LR") ||
              codeString.startsWith("flowchart TD") ||
              codeString.startsWith("flowchart LR") ||
              codeString.startsWith("mindmap") ||
              codeString.startsWith("sequenceDiagram")
            ) {
              return <DiagramViewer code={codeString} isStreaming={isStreaming} />;
            }

            if (!inline && lang) {
              return (
                <div className="my-2 rounded-xl overflow-hidden border border-border/60 bg-secondary/30">
                  <div className="px-3 py-1 bg-secondary/60 text-[10px] font-mono font-bold text-muted-foreground border-b border-border/40 uppercase">
                    {lang}
                  </div>
                  <pre className="p-3 text-xs font-mono overflow-x-auto">
                    <code className={className} {...props}>
                      {children}
                    </code>
                  </pre>
                </div>
              );
            }

            return (
              <code
                className="px-1.5 py-0.5 rounded bg-secondary font-mono text-[11px] text-primary"
                {...props}
              >
                {children}
              </code>
            );
          },
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
  );

  return (
    <div className="min-h-screen bg-background flex flex-col h-screen overflow-hidden">
      <Header
        userName={profile?.name || "Student"}
        isPremium={profile?.is_premium || false}
        onSignOut={async () => {
          await supabase.auth.signOut();
          navigate("/");
        }}
      />

      <div className="flex-1 flex overflow-hidden relative">
        {/* ── LEFT SIDEBAR ─────────────────────────────────────────────── */}
        <aside
          className={`
            fixed inset-y-0 left-0 z-40 w-72 sm:w-80 bg-card border-r border-border/60 flex flex-col transition-transform duration-300 ease-in-out
            lg:static lg:translate-x-0
            ${sidebarOpen ? "translate-x-0 shadow-2xl" : "-translate-x-full lg:translate-x-0"}
          `}
        >
          <div className="p-3.5 border-b border-border/50 flex items-center justify-between gap-2">
            <Button
              onClick={handleStartNewChat}
              className="flex-1 justify-start gap-2 h-10 text-xs font-semibold shadow-sm"
              variant="default"
            >
              <Plus className="w-4 h-4" />
              <span>New Chat</span>
            </Button>

            <Button
              variant="ghost"
              size="icon"
              className="lg:hidden h-10 w-10 text-muted-foreground hover:text-foreground shrink-0"
              onClick={() => setSidebarOpen(false)}
            >
              <PanelLeftClose className="w-5 h-5" />
            </Button>
          </div>

          <div className="px-3 pt-3">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
              <Input
                placeholder="Search conversations..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="pl-9 h-8 text-xs bg-secondary/40 border-border/40"
              />
            </div>
          </div>

          <div className="flex-1 overflow-y-auto px-2 py-3 space-y-1">
            <div className="px-2 pb-1.5 flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
              <span>Recent Chats</span>
              <span className="text-[10px] text-primary font-mono">
                {filteredConversations.length}
              </span>
            </div>

            {loadingConversations ? (
              <div className="flex items-center justify-center p-8 text-muted-foreground text-xs gap-2">
                <Loader2 className="w-4 h-4 animate-spin text-primary" />
                <span>Loading chats...</span>
              </div>
            ) : filteredConversations.length === 0 ? (
              <div className="p-6 text-center text-xs text-muted-foreground">
                {searchQuery
                  ? "No matching conversations"
                  : "No past conversations yet. Start asking questions!"}
              </div>
            ) : (
              filteredConversations.map((conv) => {
                const isActive = conv.id === activeConversationId;
                return (
                  <div
                    key={conv.id}
                    onClick={() => selectConversation(conv.id)}
                    className={`
                      group relative flex items-center justify-between px-3 py-2.5 rounded-xl text-xs cursor-pointer transition-all
                      ${
                        isActive
                          ? "bg-primary/10 text-primary font-semibold border border-primary/25 shadow-sm"
                          : "text-foreground hover:bg-secondary/60 border border-transparent"
                      }
                    `}
                  >
                    <div className="flex items-center gap-2 truncate pr-2">
                      <MessageSquare
                        className={`w-3.5 h-3.5 shrink-0 ${
                          isActive ? "text-primary" : "text-muted-foreground"
                        }`}
                      />
                      <span className="truncate">{conv.title}</span>
                    </div>

                    <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                      <button
                        onClick={(e) => openRenameModal(conv, e)}
                        className="p-1 hover:text-primary rounded"
                        title="Rename Chat"
                      >
                        <Edit2 className="w-3 h-3" />
                      </button>
                      <button
                        onClick={(e) => openDeleteModal(conv, e)}
                        className="p-1 hover:text-destructive rounded"
                        title="Delete Chat"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {conversations.length > 0 && (
            <div className="p-3 border-t border-border/50 bg-card/60">
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setClearAllDialogOpen(true)}
                className="w-full justify-start gap-2 text-xs text-muted-foreground hover:text-destructive hover:bg-destructive/10 h-8"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Clear All Conversations</span>
              </Button>
            </div>
          )}
        </aside>

        {sidebarOpen && (
          <div
            className="fixed inset-0 z-30 bg-black/60 backdrop-blur-sm lg:hidden"
            onClick={() => setSidebarOpen(false)}
          />
        )}

        {/* ── MAIN CHAT AREA ───────────────────────────────────────────── */}
        <main className="flex-1 flex flex-col bg-background/50 h-full relative overflow-hidden">
          {/* Top Assistant Header + Model & Response Mode Controls */}
          <div className="border-b border-border/40 px-3 sm:px-4 py-2 flex flex-wrap items-center justify-between gap-2 shrink-0 bg-background/80 backdrop-blur supports-[backdrop-filter]:bg-background/60 z-10">
            <div className="flex items-center gap-2.5 min-w-0">
              <Button
                variant="ghost"
                size="icon"
                className="lg:hidden h-8 w-8 text-foreground shrink-0"
                onClick={() => setSidebarOpen(true)}
              >
                <PanelLeft className="w-4 h-4" />
              </Button>

              <div className="w-8 h-8 rounded-xl bg-primary/15 border border-primary/30 flex items-center justify-center text-primary shadow-sm shrink-0">
                <Brain className="w-4 h-4" />
              </div>

              <div className="min-w-0">
                <h2 className="text-sm font-bold text-foreground truncate max-w-[160px] sm:max-w-xs">
                  {activeConv?.title || "STEM Genius AI"}
                </h2>
                <p className="text-[10px] text-muted-foreground hidden sm:block">
                  Multimodal RAG Tutor • Reads PDFs, Word, Slides, Excel &amp; Images
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap">
              <Select
                value={responseMode}
                onValueChange={(v) => setResponseMode(v as ResponseMode)}
              >
                <SelectTrigger className="h-8 text-[11px] w-[132px] sm:w-[148px] bg-secondary/50 border-border/50">
                  <SlidersHorizontal className="w-3 h-3 mr-1 text-primary shrink-0" />
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {RESPONSE_MODE_OPTIONS.map((opt) => (
                    <SelectItem key={opt.value} value={opt.value} className="text-xs">
                      {opt.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              <Select value={selectedModel} onValueChange={setSelectedModel}>
                <SelectTrigger className="h-8 text-[11px] w-[130px] sm:w-[150px] bg-secondary/50 border-border/50">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {MODEL_OPTIONS.map((m) => (
                    <SelectItem key={m.value} value={m.value} className="text-xs">
                      {m.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              <Button
                variant="outline"
                size="sm"
                onClick={handleStartNewChat}
                className="text-xs h-8 gap-1 hidden md:inline-flex"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>New</span>
              </Button>
            </div>
          </div>

          {/* Active Study Materials Bar (Persists across refreshes!) */}
          {readyConvDocs.length > 0 && (
            <div className="px-3 sm:px-4 py-2 border-b border-border/40 bg-secondary/30 flex items-center gap-2 overflow-x-auto shrink-0">
              <div className="flex items-center gap-1 text-[11px] font-semibold text-muted-foreground shrink-0">
                <Layers className="w-3.5 h-3.5 text-primary" />
                <span>Study Files ({readyConvDocs.length}):</span>
              </div>
              {readyConvDocs.map((doc) => {
                const isFocused = selectedDocIds.includes(doc.id);
                return (
                  <div
                    key={doc.id}
                    className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[11px] shrink-0 transition-colors ${
                      isFocused
                        ? "bg-primary/15 border-primary/50 text-primary font-semibold"
                        : "bg-background/80 border-border/60 text-foreground"
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => toggleDocFocus(doc.id)}
                      className="flex items-center gap-1 max-w-[160px]"
                      title={
                        isFocused
                          ? "Click to stop focusing only on this file"
                          : "Click to focus questions on this file"
                      }
                    >
                      <CheckCircle2 className="w-3 h-3 text-emerald-500 shrink-0" />
                      <span className="truncate">{doc.file_name}</span>
                      <span className="text-[9px] text-muted-foreground font-mono shrink-0">
                        ({doc.page_count}p)
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteDoc(doc)}
                      className="text-muted-foreground hover:text-destructive ml-0.5"
                      title="Remove document from conversation"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                );
              })}
              {selectedDocIds.length > 0 && (
                <button
                  type="button"
                  onClick={() => setSelectedDocIds([])}
                  className="text-[10px] text-primary hover:underline shrink-0"
                >
                  Search all files
                </button>
              )}
            </div>
          )}

          {/* Messages Scroll Area */}
          <div className="flex-1 overflow-y-auto px-3 py-5 sm:px-6 space-y-6">
            {loadingMessages ? (
              <div className="flex items-center justify-center py-16 gap-2 text-xs text-muted-foreground">
                <Loader2 className="w-4 h-4 animate-spin text-primary" />
                <span>Loading conversation and study materials...</span>
              </div>
            ) : messages.length === 0 ? (
              <div className="max-w-2xl mx-auto py-8 sm:py-12 space-y-8 text-center">
                <div className="w-16 h-16 rounded-2xl bg-gradient-to-br from-primary/20 via-primary/10 to-transparent border border-primary/30 flex items-center justify-center mx-auto shadow-xl shadow-primary/10 text-primary">
                  <Sparkles className="w-8 h-8" />
                </div>

                <div className="space-y-2">
                  <h3 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-foreground">
                    Hello! I&apos;m{" "}
                    <span className="bg-gradient-to-r from-primary to-accent bg-clip-text text-transparent">
                      STEM Genius AI
                    </span>
                  </h3>
                  <p className="text-xs sm:text-sm text-muted-foreground max-w-lg mx-auto leading-relaxed">
                    Upload PDFs (including scanned notes), Word docs, PowerPoint slides, Excel sheets, or scientific images — I&apos;ll read them page by page, cite sources, build flowcharts, and teach you step by step.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 text-left">
                  {suggestionCards.map((card, i) => (
                    <Card
                      key={i}
                      onClick={() => handleSendMessage(card.prompt)}
                      className="p-4 rounded-xl border-border/60 hover:border-primary/40 hover:bg-primary/5 cursor-pointer transition-all space-y-2 group"
                    >
                      <div className="flex items-center gap-2 text-xs font-semibold text-foreground">
                        {card.icon}
                        <span>{card.title}</span>
                      </div>
                      <p className="text-[11px] text-muted-foreground line-clamp-2 leading-relaxed group-hover:text-foreground/90">
                        &quot;{card.prompt}&quot;
                      </p>
                    </Card>
                  ))}
                </div>
              </div>
            ) : (
              <div className="max-w-3xl mx-auto space-y-5">
                {messages.map((msg) => {
                  const isUser = msg.role === "user";
                  const isCopied = copiedMessageId === msg.id;
                  const citations = msg.metadata?.citations || [];
                  const feedback = msg.metadata?.feedback;

                  return (
                    <div
                      key={msg.id}
                      className={`flex gap-3 ${isUser ? "justify-end" : "justify-start"}`}
                    >
                      {!isUser && (
                        <div className="w-8 h-8 rounded-xl bg-primary/20 border border-primary/30 flex items-center justify-center text-primary shrink-0 shadow-sm mt-1">
                          <Brain className="w-4 h-4" />
                        </div>
                      )}

                      <div className="space-y-1.5 max-w-[90%] sm:max-w-[82%]">
                        <div
                          className={`
                            p-3.5 sm:p-4 rounded-2xl text-xs sm:text-sm leading-relaxed
                            ${
                              isUser
                                ? "bg-primary text-primary-foreground rounded-tr-sm shadow-md"
                                : "bg-card border border-border/70 rounded-tl-sm text-foreground shadow-sm"
                            }
                          `}
                        >
                          {isUser && (msg.attachments || msg.metadata?.attachments) && (
                            <div className="flex flex-wrap gap-2 mb-2">
                              {(msg.attachments || msg.metadata?.attachments).map(
                                (att: any, i: number) =>
                                  att.type?.startsWith("image/") && att.dataUrl ? (
                                    <img
                                      key={i}
                                      src={att.dataUrl}
                                      alt={att.name}
                                      className="w-24 h-24 object-cover rounded-xl border border-white/30 shadow-sm"
                                    />
                                  ) : (
                                    <div
                                      key={i}
                                      className="flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-black/20 border border-white/20 text-xs text-white"
                                    >
                                      <FileText className="w-3.5 h-3.5 shrink-0" />
                                      <span className="max-w-[150px] truncate font-medium">
                                        {att.name}
                                      </span>
                                    </div>
                                  )
                              )}
                            </div>
                          )}

                          {isUser ? (
                            editingMsgId === msg.id ? (
                              <div className="space-y-2 min-w-[220px]">
                                <Textarea
                                  value={editingMsgText}
                                  onChange={(e) => setEditingMsgText(e.target.value)}
                                  rows={3}
                                  className="bg-background text-foreground text-xs"
                                />
                                <div className="flex justify-end gap-1.5">
                                  <Button
                                    size="sm"
                                    variant="ghost"
                                    onClick={() => setEditingMsgId(null)}
                                    className="h-7 text-xs text-primary-foreground"
                                  >
                                    Cancel
                                  </Button>
                                  <Button
                                    size="sm"
                                    variant="secondary"
                                    onClick={() => handleSaveEditedMessage(msg)}
                                    className="h-7 text-xs"
                                  >
                                    Save &amp; Resend
                                  </Button>
                                </div>
                              </div>
                            ) : (
                              <p className="whitespace-pre-wrap">{msg.content}</p>
                            )
                          ) : (
                            renderMarkdown(msg.content)
                          )}

                          {/* Incomplete response warning badge */}
                          {!isUser && msg.metadata?.completionStatus === "incomplete" && (
                            <div className="mt-2 flex items-center gap-1.5 text-[10px] text-amber-500 border border-amber-500/30 rounded-lg px-2 py-1 bg-amber-500/5">
                              <AlertCircle className="w-3 h-3 shrink-0" />
                              <span>Response reached the output limit — use <strong>Continue</strong> below to get the rest.</span>
                            </div>
                          )}

                          {/* Source Citations */}
                          {!isUser && citations.length > 0 && (
                            <div className="mt-3 pt-2.5 border-t border-border/50 flex flex-wrap gap-1.5">
                              <span className="text-[10px] font-semibold text-muted-foreground mr-1 self-center">
                                Sources:
                              </span>
                              {citations.map((c, idx) => (
                                <Badge
                                  key={idx}
                                  variant="secondary"
                                  className="text-[10px] font-normal px-2 py-0.5"
                                >
                                  {c.fileName}
                                  {c.pageNumber ? ` • p.${c.pageNumber}` : ""}
                                </Badge>
                              ))}
                            </div>
                          )}
                        </div>

                        {/* Message Actions */}
                        {isUser ? (
                          <div className="flex items-center justify-end gap-2 text-[10px] text-muted-foreground px-1">
                            {msg.metadata?.error && (
                              <button
                                onClick={() => handleSendMessage(msg.content)}
                                className="flex items-center gap-1 text-destructive hover:underline"
                              >
                                <RefreshCw className="w-3 h-3" />
                                <span>Retry</span>
                              </button>
                            )}
                            {!isSending && !msg.id.startsWith("temp-") && (
                              <button
                                onClick={() => {
                                  setEditingMsgId(msg.id);
                                  setEditingMsgText(msg.content);
                                }}
                                className="flex items-center gap-1 hover:text-foreground transition-colors"
                                title="Edit and resend"
                              >
                                <Pencil className="w-3 h-3" />
                                <span>Edit</span>
                              </button>
                            )}
                          </div>
                        ) : (
                          <div className="flex items-center gap-2.5 text-[10px] text-muted-foreground px-1 flex-wrap">
                            <span>{msg.metadata?.model || "STEM Genius AI"}</span>
                            <span>•</span>
                            <button
                              onClick={() => handleCopy(msg.id, msg.content)}
                              className="flex items-center gap-1 hover:text-foreground transition-colors"
                            >
                              {isCopied ? (
                                <Check className="w-3 h-3 text-emerald-500" />
                              ) : (
                                <Copy className="w-3 h-3" />
                              )}
                              <span>{isCopied ? "Copied" : "Copy"}</span>
                            </button>
                            <button
                              onClick={() => handleReadAloud(msg)}
                              className={`flex items-center gap-1 hover:text-foreground transition-colors ${
                                speakingMessageId === msg.id ? "text-primary font-semibold" : ""
                              }`}
                              title="Read aloud"
                            >
                              <Volume2 className="w-3 h-3" />
                              <span>{speakingMessageId === msg.id ? "Stop" : "Listen"}</span>
                            </button>
                            <button
                              onClick={() => handleFeedback(msg, "helpful")}
                              className={`p-0.5 rounded hover:text-emerald-500 ${
                                feedback === "helpful" ? "text-emerald-500" : ""
                              }`}
                              title="Helpful"
                            >
                              <ThumbsUp className="w-3 h-3" />
                            </button>
                            <button
                              onClick={() => handleFeedback(msg, "not_helpful")}
                              className={`p-0.5 rounded hover:text-destructive ${
                                feedback === "not_helpful" ? "text-destructive" : ""
                              }`}
                              title="Not helpful"
                            >
                              <ThumbsDown className="w-3 h-3" />
                            </button>
                            {msg.metadata?.completionStatus === "incomplete" && !isSending && (
                              <button
                                onClick={() => handleContinueGeneration(msg)}
                                className="flex items-center gap-1 text-amber-500 hover:text-amber-600 transition-colors"
                                title="Response was cut short — click to continue"
                              >
                                <RefreshCw className="w-3 h-3" />
                                <span>Continue (hit token limit)</span>
                              </button>
                            )}
                          </div>
                        )}
                      </div>

                      {isUser && (
                        <div className="w-8 h-8 rounded-xl bg-secondary border border-border/60 flex items-center justify-center text-foreground shrink-0 shadow-sm mt-1">
                          <User className="w-4 h-4" />
                        </div>
                      )}
                    </div>
                  );
                })}

                {/* Live Streaming Assistant Response */}
                {isSending && (
                  <div className="flex gap-3 justify-start">
                    <div className="w-8 h-8 rounded-xl bg-primary/20 border border-primary/30 flex items-center justify-center text-primary shrink-0 shadow-sm mt-1 animate-pulse">
                      <Brain className="w-4 h-4" />
                    </div>
                    <div className="space-y-1.5 max-w-[90%] sm:max-w-[82%]">
                      <div className="p-3.5 sm:p-4 rounded-2xl bg-card border border-border/70 rounded-tl-sm text-foreground shadow-sm">
                        {streamingContent ? (
                          renderMarkdown(streamingContent, true)
                        ) : (
                          <div className="flex items-center gap-2 text-xs text-muted-foreground">
                            <Loader2 className="w-3.5 h-3.5 animate-spin text-primary" />
                            <span>
                              Reading study materials &amp; formulating explanation...
                            </span>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                )}

                <div ref={messagesEndRef} />
              </div>
            )}
          </div>

          {/* ── BOTTOM INPUT BAR ─────────────────────────────────────────── */}
          <div className="p-3 sm:p-4 border-t border-border/40 bg-card/60 backdrop-blur shrink-0 z-10">
            <div className="max-w-3xl mx-auto relative">
              {attachments.length > 0 && (
                <div className="flex flex-wrap gap-2 p-2 mb-2 bg-secondary/60 rounded-xl border border-border/60">
                  {attachments.map((att, i) => {
                    const statusLabel =
                      att.status === "uploading"
                        ? "Uploading..."
                        : att.status === "extracting"
                        ? "Extracting text..."
                        : att.status === "chunking"
                        ? "OCR & Indexing..."
                        : att.status === "ready"
                        ? `Ready (${att.pageCount || 1}p)`
                        : att.status === "failed"
                        ? "Failed"
                        : `${(att.size / 1024).toFixed(0)} KB`;

                    return (
                      <div
                        key={i}
                        className={`relative group flex items-center gap-2 p-1.5 rounded-lg bg-background border shadow-xs ${
                          att.status === "failed"
                            ? "border-destructive/60"
                            : att.status === "ready"
                            ? "border-emerald-500/40"
                            : "border-border/80"
                        }`}
                      >
                        {att.type.startsWith("image/") && att.dataUrl ? (
                          <img
                            src={att.dataUrl}
                            alt={att.name}
                            className="w-9 h-9 rounded-md object-cover"
                          />
                        ) : (
                          <div className="w-9 h-9 rounded-md bg-primary/10 flex items-center justify-center text-primary">
                            {att.status === "uploading" ||
                            att.status === "extracting" ||
                            att.status === "chunking" ? (
                              <Loader2 className="w-4 h-4 animate-spin" />
                            ) : att.status === "failed" ? (
                              <AlertCircle className="w-4 h-4 text-destructive" />
                            ) : (
                              <FileText className="w-4 h-4" />
                            )}
                          </div>
                        )}
                        <div className="flex flex-col pr-1">
                          <span className="text-[11px] max-w-[120px] sm:max-w-[160px] truncate text-foreground font-semibold">
                            {att.name}
                          </span>
                          <span
                            className={`text-[9px] font-mono ${
                              att.status === "failed"
                                ? "text-destructive"
                                : att.status === "ready"
                                ? "text-emerald-600 dark:text-emerald-400"
                                : "text-muted-foreground"
                            }`}
                          >
                            {statusLabel}
                          </span>
                        </div>

                        {att.status === "failed" && att.file && (
                          <button
                            type="button"
                            onClick={() => retryFailedAttachment(att)}
                            className="p-1 rounded hover:bg-primary/10 text-primary transition-colors"
                            title="Retry processing"
                          >
                            <RefreshCw className="w-3.5 h-3.5" />
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => removeAttachment(i)}
                          className="p-1 rounded hover:bg-destructive/10 hover:text-destructive text-muted-foreground transition-colors"
                          title="Remove attachment"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}

              <input
                ref={fileInputRef}
                type="file"
                multiple
                accept="image/*,.pdf,.docx,.pptx,.xlsx,.xls,.csv,.txt,.md,.rtf"
                className="hidden"
                onChange={(e) => {
                  handleFileSelect(e.target.files);
                  if (e.target) e.target.value = "";
                }}
              />

              <div className="relative rounded-2xl border border-border/70 bg-background/90 shadow-lg focus-within:border-primary/60 transition-colors p-2">
                <Textarea
                  ref={textareaRef}
                  placeholder="Ask any STEM question, or upload PDFs, slides, notes, spreadsheets, or diagrams..."
                  value={inputMessage}
                  onChange={(e) => setInputMessage(e.target.value)}
                  onKeyDown={handleKeyDown}
                  rows={2}
                  className="w-full resize-none border-0 bg-transparent text-xs sm:text-sm p-1.5 focus-visible:ring-0 shadow-none max-h-36 placeholder:text-muted-foreground/70"
                />

                <div className="flex items-center justify-between pt-1 border-t border-border/40">
                  <div className="flex items-center gap-1">
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => fileInputRef.current?.click()}
                      className="h-8 gap-1 px-2.5 text-xs text-muted-foreground hover:text-foreground hover:bg-secondary rounded-xl"
                      title="Attach PDF, DOCX, PPTX, XLSX, CSV, TXT, or Image"
                    >
                      <Paperclip className="w-3.5 h-3.5 text-primary" />
                      <span className="text-[11px] font-medium hidden sm:inline">Attach</span>
                    </Button>
                    <span className="text-[10px] text-muted-foreground px-1 hidden md:block">
                      PDF (incl. scanned), DOCX, PPTX, XLSX, CSV, TXT, Images (up to 50MB)
                    </span>
                  </div>

                  <div className="flex items-center gap-2 ml-auto">
                    {messages.length > 0 && !isSending && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={handleRegenerate}
                        className="h-8 text-xs text-muted-foreground hover:text-foreground gap-1 px-2"
                        title="Regenerate last response"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span className="hidden sm:inline">Regenerate</span>
                      </Button>
                    )}

                    {isSending ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="destructive"
                        onClick={handleStopGeneration}
                        className="h-8 px-3.5 rounded-xl gap-1.5 text-xs font-semibold shadow-sm"
                      >
                        <Square className="w-3 h-3 fill-current" />
                        <span>Stop</span>
                      </Button>
                    ) : (
                      <Button
                        type="button"
                        size="sm"
                        disabled={
                          hasProcessingAttachments ||
                          (!inputMessage.trim() &&
                            attachments.filter((a) => a.status === "ready").length === 0)
                        }
                        onClick={() => handleSendMessage()}
                        className="h-8 px-4 rounded-xl gap-1.5 text-xs font-semibold shadow-sm"
                      >
                        <Send className="w-3.5 h-3.5" />
                        <span>Send</span>
                      </Button>
                    )}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </main>
      </div>

      {/* ── DIALOGS ──────────────────────────────────────────────────────── */}
      <Dialog open={renameDialogOpen} onOpenChange={setRenameDialogOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Rename Chat</DialogTitle>
            <DialogDescription>
              Enter a descriptive title for this conversation.
            </DialogDescription>
          </DialogHeader>
          <div className="py-2">
            <Input
              value={newTitleInput}
              onChange={(e) => setNewTitleInput(e.target.value)}
              placeholder="e.g. Cardiac Cycle Physiology"
              className="text-xs sm:text-sm"
            />
          </div>
          <DialogFooter className="gap-2 sm:gap-0">
            <Button variant="outline" size="sm" onClick={() => setRenameDialogOpen(false)}>
              Cancel
            </Button>
            <Button size="sm" onClick={handleConfirmRename}>
              Save Title
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="text-destructive flex items-center gap-2">
              <Trash2 className="w-4 h-4" />
              Delete Conversation
            </DialogTitle>
            <DialogDescription>
              Are you sure you want to delete &quot;{targetConvToDelete?.title}&quot;? All messages and indexed study files in this conversation will be permanently removed.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2 sm:gap-0">
            <Button variant="outline" size="sm" onClick={() => setDeleteDialogOpen(false)}>
              Cancel
            </Button>
            <Button variant="destructive" size="sm" onClick={handleConfirmDelete}>
              Delete Chat
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={clearAllDialogOpen} onOpenChange={setClearAllDialogOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="text-destructive flex items-center gap-2">
              <AlertCircle className="w-4 h-4" />
              Clear Entire Chat History
            </DialogTitle>
            <DialogDescription>
              This will permanently delete all your conversation history, messages, and uploaded study files with STEM Genius AI. This action cannot be undone.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2 sm:gap-0">
            <Button variant="outline" size="sm" onClick={() => setClearAllDialogOpen(false)}>
              Cancel
            </Button>
            <Button variant="destructive" size="sm" onClick={handleConfirmClearAll}>
              Yes, Clear All
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
