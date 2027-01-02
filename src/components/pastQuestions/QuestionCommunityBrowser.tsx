import { useEffect, useState } from "react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  BookOpen,
  ImagePlus,
  Loader2,
  MessageCircle,
  MessageSquare,
  Plus,
  Search,
  Send,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { MathRenderer } from "@/components/MathRenderer";
import { PastQuestionDiscussion } from "@/components/pastQuestions/PastQuestionDiscussion";
import { askCommunityQuestion, uploadDiscussionImage } from "@/lib/pastQuestionDiscussionService";
import { fetchPastQuestions } from "@/lib/pastQuestionsService";
import type { PastQuestion } from "@/types/pastQuestions";

interface QuestionCommunityBrowserProps {
  examTypeId?: string;
  collectionId?: string;
  initialSubject?: string;
  subjectOptions?: string[];
  heading?: string;
}

/**
 * Directly accessible Question Forum & Dedicated Chat Room explorer.
 * Lets students browse individual past questions and open any question's
 * comments or real-time chat room BEFORE starting a quiz or opening a PDF.
 */
export function QuestionCommunityBrowser({
  examTypeId,
  collectionId,
  initialSubject = "all",
  subjectOptions = [],
  heading = "Past Question Community & Chat Rooms",
}: QuestionCommunityBrowserProps) {
  const [questions, setQuestions] = useState<PastQuestion[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchText, setSearchText] = useState("");
  const [subjectFilter, setSubjectFilter] = useState(initialSubject);
  const [activeQuestion, setActiveQuestion] = useState<PastQuestion | null>(null);
  const [activeDiscussionTab, setActiveDiscussionTab] = useState<"comments" | "chat">("chat");

  // Ask-a-question state
  const [askDialogOpen, setAskDialogOpen] = useState(false);
  const [askQuestionText, setAskQuestionText] = useState("");
  const [askSubject, setAskSubject] = useState(
    initialSubject !== "all" ? initialSubject : subjectOptions[0] || "Gross Anatomy"
  );
  const [askTopic, setAskTopic] = useState("");
  const [askExamCode, setAskExamCode] = useState("UNIVERSITY");
  const [askImageFile, setAskImageFile] = useState<File | null>(null);
  const [askImagePreview, setAskImagePreview] = useState<string | null>(null);
  const [submittingAsk, setSubmittingAsk] = useState(false);

  const handleSelectAskImage = (e: React.ChangeEvent<HTMLInputElement>) => {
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
    if (askImagePreview) URL.revokeObjectURL(askImagePreview);
    setAskImageFile(file);
    setAskImagePreview(URL.createObjectURL(file));
  };

  const handleCreateCommunityQuestion = async () => {
    const { data: authData } = await supabase.auth.getUser();
    const uid = authData.user?.id;
    if (!uid) {
      toast.error("Please sign in to ask a question.");
      return;
    }
    if (!askQuestionText.trim()) {
      toast.error("Please type your question.");
      return;
    }
    if (!askSubject.trim()) {
      toast.error("Please enter or select a subject.");
      return;
    }
    setSubmittingAsk(true);
    try {
      let diagramUrl: string | null = null;
      if (askImageFile) {
        diagramUrl = await uploadDiscussionImage(askImageFile, uid);
      }
      const created = await askCommunityQuestion({
        questionText: askQuestionText.trim(),
        subject: askSubject.trim(),
        examTypeCode: askExamCode,
        topic: askTopic.trim() || undefined,
        diagramUrl,
      });
      toast.success("Question posted! Opening its dedicated chat room...");
      setAskDialogOpen(false);
      setAskQuestionText("");
      setAskTopic("");
      if (askImagePreview) URL.revokeObjectURL(askImagePreview);
      setAskImageFile(null);
      setAskImagePreview(null);

      const newQ: PastQuestion = {
        ...created,
        exam_types: { id: created.exam_type_id, code: askExamCode, name: askExamCode },
      };
      setQuestions((prev) => [newQ, ...prev]);
      setActiveQuestion(newQ);
      setActiveDiscussionTab("chat");
    } catch (err: any) {
      toast.error(err?.message || "Failed to post question.");
    } finally {
      setSubmittingAsk(false);
    }
  };

  const loadQuestions = async () => {
    setLoading(true);
    try {
      const rows = await fetchPastQuestions({
        examTypeId: examTypeId || undefined,
        collectionId: collectionId || undefined,
        subject: subjectFilter !== "all" ? subjectFilter : undefined,
        searchQuery: searchText.trim() || undefined,
      });
      const limited = rows.slice(0, 40);
      setQuestions(limited);
      if (limited.length > 0 && (!activeQuestion || !limited.some((q) => q.id === activeQuestion.id))) {
        setActiveQuestion(limited[0]);
      } else if (limited.length === 0) {
        setActiveQuestion(null);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadQuestions();
  }, [examTypeId, collectionId, subjectFilter]);

  return (
    <div className="space-y-4">
      <Card className="p-4 sm:p-5 glass-card border-border/60 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h3 className="text-base font-bold text-foreground flex items-center gap-2">
              <MessageCircle className="w-4 h-4 text-emerald-400" />
              {heading}
            </h3>
            <p className="text-xs text-muted-foreground">
              Select any past question below, or ask your own question (with text or image) to open a live discussion &amp; chat room.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <Badge variant="outline" className="text-xs w-fit">
              {questions.length} Question{questions.length === 1 ? "" : "s"}
            </Badge>
            <Button
              type="button"
              size="sm"
              onClick={() => setAskDialogOpen(true)}
              className="text-xs gap-1.5"
            >
              <Plus className="w-3.5 h-3.5" />
              Ask a Question
            </Button>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row gap-2.5">
          <div className="relative flex-1">
            <Search className="w-3.5 h-3.5 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
            <Input
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  void loadQuestions();
                }
              }}
              placeholder="Search question text, topic, or keyword (e.g. brachial plexus, electrolysis)..."
              className="pl-9 text-xs bg-secondary/40"
            />
          </div>

          {subjectOptions.length > 0 && !collectionId && (
            <Select value={subjectFilter} onValueChange={setSubjectFilter}>
              <SelectTrigger className="w-full sm:w-52 text-xs bg-secondary/40">
                <SelectValue placeholder="All Subjects" />
              </SelectTrigger>
              <SelectContent className="max-h-60">
                <SelectItem value="all">All Subjects</SelectItem>
                {subjectOptions.map((s) => (
                  <SelectItem key={s} value={s}>{s}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}

          <Button
            type="button"
            size="sm"
            onClick={() => void loadQuestions()}
            className="text-xs shrink-0"
          >
            Search
          </Button>
        </div>
      </Card>

      {loading ? (
        <div className="py-10 flex justify-center">
          <Loader2 className="w-6 h-6 animate-spin text-primary" />
        </div>
      ) : questions.length === 0 ? (
        <Card className="p-8 text-center glass-card border-border/60 space-y-2">
          <BookOpen className="w-10 h-10 text-muted-foreground/40 mx-auto" />
          <p className="text-sm font-semibold text-foreground">No published past questions match your filter yet</p>
          <p className="text-xs text-muted-foreground">
            Try switching subjects or clearing your search text to browse available question rooms.
          </p>
        </Card>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          {/* Question List Selector */}
          <div className="lg:col-span-5 space-y-2 max-h-[540px] overflow-y-auto pr-1">
            {questions.map((q) => {
              const isSelected = activeQuestion?.id === q.id;
              return (
                <Card
                  key={q.id}
                  onClick={() => setActiveQuestion(q)}
                  className={`p-3.5 cursor-pointer transition-all space-y-2 ${
                    isSelected
                      ? "border-primary bg-primary/10 ring-1 ring-primary/40"
                      : "glass-card border-border/60 hover:border-primary/40"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-1.5">
                      <Badge variant="outline" className="text-[10px] text-primary border-primary/30">
                        {q.subject}
                      </Badge>
                      {q.year && (
                        <Badge variant="secondary" className="text-[10px]">
                          {q.year}
                        </Badge>
                      )}
                    </div>
                    {q.topic && (
                      <span className="text-[10px] text-muted-foreground truncate max-w-[140px]">
                        {q.topic}
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-foreground line-clamp-3 leading-relaxed">
                    {q.question_text}
                  </p>
                  <div className="flex items-center gap-2 pt-1">
                    <Button
                      type="button"
                      size="sm"
                      variant={isSelected && activeDiscussionTab === "chat" ? "default" : "outline"}
                      onClick={(e) => {
                        e.stopPropagation();
                        setActiveQuestion(q);
                        setActiveDiscussionTab("chat");
                      }}
                      className="h-6 px-2 text-[10px] gap-1"
                    >
                      <MessageCircle className="w-3 h-3" />
                      Open Chat Room
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant={isSelected && activeDiscussionTab === "comments" ? "default" : "ghost"}
                      onClick={(e) => {
                        e.stopPropagation();
                        setActiveQuestion(q);
                        setActiveDiscussionTab("comments");
                      }}
                      className="h-6 px-2 text-[10px] gap-1"
                    >
                      <MessageSquare className="w-3 h-3" />
                      Comments
                    </Button>
                  </div>
                </Card>
              );
            })}
          </div>

          {/* Active Question Preview + Community & Real-Time Chat Room */}
          <div className="lg:col-span-7 space-y-4">
            {activeQuestion && (
              <>
                <Card className="p-4 sm:p-5 glass-card border-border/60 space-y-2.5">
                  <div className="flex items-center justify-between flex-wrap gap-2">
                    <div className="flex items-center gap-2 flex-wrap">
                      <Badge className="text-[10px]">{activeQuestion.exam_types?.name || "Past Question"}</Badge>
                      <Badge variant="outline" className="text-[10px]">{activeQuestion.subject}</Badge>
                      {activeQuestion.topic && (
                        <Badge variant="secondary" className="text-[10px]">{activeQuestion.topic}</Badge>
                      )}
                      {activeQuestion.year && (
                        <span className="text-xs text-muted-foreground font-mono">{activeQuestion.year}</span>
                      )}
                    </div>
                  </div>
                  <div className="text-sm text-foreground font-medium leading-relaxed">
                    <MathRenderer content={activeQuestion.question_text} />
                  </div>
                  {activeQuestion.diagram_url && (
                    <a
                      href={activeQuestion.diagram_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="block w-fit rounded-xl overflow-hidden border border-border/60 hover:border-primary/60 transition-colors"
                    >
                      <img
                        src={activeQuestion.diagram_url}
                        alt="Question attachment"
                        className="max-h-64 object-contain bg-black/20"
                      />
                    </a>
                  )}
                </Card>

                <PastQuestionDiscussion
                  key={`${activeQuestion.id}-${activeDiscussionTab}`}
                  questionId={activeQuestion.id}
                  questionLabel={`${activeQuestion.subject}${activeQuestion.topic ? ` • ${activeQuestion.topic}` : ""}`}
                  defaultTab={activeDiscussionTab}
                />
              </>
            )}
          </div>
        </div>
      )}

      {/* Ask a Community Question Modal (Text + Image) */}
      <Dialog open={askDialogOpen} onOpenChange={setAskDialogOpen}>
        <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base">
              <MessageCircle className="w-4 h-4 text-primary" />
              Ask a Question in Community Chat Rooms
            </DialogTitle>
            <DialogDescription className="text-xs">
              Type your question or upload a photo/diagram of a past paper question. A dedicated chat room will open immediately.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3 py-1">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="text-xs font-semibold text-muted-foreground block mb-1">Exam Category</label>
                <Select value={askExamCode} onValueChange={setAskExamCode}>
                  <SelectTrigger className="text-xs h-9 bg-secondary/40">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="UNIVERSITY">University / Medical</SelectItem>
                    <SelectItem value="WAEC">WAEC</SelectItem>
                    <SelectItem value="NECO">NECO</SelectItem>
                    <SelectItem value="NABTEB">NABTEB</SelectItem>
                    <SelectItem value="JAMB">JAMB</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div>
                <label className="text-xs font-semibold text-muted-foreground block mb-1">Subject *</label>
                {subjectOptions.length > 0 ? (
                  <Select value={askSubject} onValueChange={setAskSubject}>
                    <SelectTrigger className="text-xs h-9 bg-secondary/40">
                      <SelectValue placeholder="Choose subject" />
                    </SelectTrigger>
                    <SelectContent className="max-h-60">
                      {subjectOptions.map((s) => (
                        <SelectItem key={s} value={s}>{s}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                ) : (
                  <Input
                    value={askSubject}
                    onChange={(e) => setAskSubject(e.target.value)}
                    placeholder="e.g. Anatomy, Physics, Chemistry"
                    className="text-xs h-9 bg-secondary/40"
                  />
                )}
              </div>
            </div>

            <div>
              <label className="text-xs font-semibold text-muted-foreground block mb-1">Topic / Block (Optional)</label>
              <Input
                value={askTopic}
                onChange={(e) => setAskTopic(e.target.value)}
                placeholder="e.g. Brachial Plexus, Facial Nerve, Electrolysis"
                className="text-xs h-9 bg-secondary/40"
              />
            </div>

            <div>
              <label className="text-xs font-semibold text-muted-foreground block mb-1">Your Question *</label>
              <Textarea
                value={askQuestionText}
                onChange={(e) => setAskQuestionText(e.target.value)}
                placeholder="Write out the question or describe what you are stuck on..."
                className="min-h-[100px] text-xs bg-secondary/40"
              />
            </div>

            <div className="space-y-2">
              <label className="text-xs font-semibold text-muted-foreground block">
                Attach Question Photo / Diagram (Optional)
              </label>
              {askImagePreview ? (
                <div className="relative inline-block">
                  <img
                    src={askImagePreview}
                    alt="Question attachment preview"
                    className="max-h-44 rounded-xl border border-border/60 object-contain"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      URL.revokeObjectURL(askImagePreview);
                      setAskImageFile(null);
                      setAskImagePreview(null);
                    }}
                    className="absolute -top-2 -right-2 w-6 h-6 rounded-full bg-destructive text-destructive-foreground flex items-center justify-center shadow"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              ) : (
                <label className="flex flex-col items-center justify-center p-4 rounded-xl border-2 border-dashed border-border/60 hover:border-primary/50 cursor-pointer bg-secondary/20 transition-colors">
                  <ImagePlus className="w-6 h-6 text-primary/70 mb-1" />
                  <span className="text-xs font-medium text-foreground">Click to upload diagram, slide screenshot, or question photo</span>
                  <span className="text-[10px] text-muted-foreground">JPG, PNG, WebP, GIF up to 10 MB</span>
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp,image/gif"
                    onChange={handleSelectAskImage}
                    className="hidden"
                  />
                </label>
              )}
            </div>
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" size="sm" onClick={() => setAskDialogOpen(false)}>
              Cancel
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={handleCreateCommunityQuestion}
              disabled={submittingAsk || !askQuestionText.trim() || !askSubject.trim()}
              className="gap-1.5"
            >
              {submittingAsk ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
              Post &amp; Open Chat Room
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
