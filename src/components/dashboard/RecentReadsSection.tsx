import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { ArrowRight, BookOpen, Clock, FileText, Loader2 } from "lucide-react";
import { fetchRecentReads, type ReadingProgressRecord } from "@/lib/pdfReadingService";
import { getCollectionById } from "@/lib/pastQuestionsService";
import { PDFDocumentReader } from "@/components/pastQuestions/PDFDocumentReader";
import type { PastQuestionCollection } from "@/types/pastQuestions";

interface RecentReadsSectionProps {
  userId: string;
  isPremium?: boolean;
  limit?: number;
}

/**
 * Displays the authenticated user's personalized Recent Reads list across textbooks,
 * past questions, and library PDFs with progress bars and one-click Resume Reading.
 */
export function RecentReadsSection({
  userId,
  isPremium = false,
  limit = 6,
}: RecentReadsSectionProps) {
  const navigate = useNavigate();
  const [reads, setReads] = useState<ReadingProgressRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [resumingCollection, setResumingCollection] = useState<PastQuestionCollection | null>(null);
  const [resumingDocType, setResumingDocType] = useState<"question" | "answers" | "marking_scheme">("question");
  const [resumingResourceType, setResumingResourceType] = useState<"collection" | "book" | "submission" | "external">("collection");
  const [readerOpen, setReaderOpen] = useState(false);

  const loadReads = async () => {
    if (!userId) return;
    setLoading(true);
    try {
      const data = await fetchRecentReads(userId, limit);
      setReads(data);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadReads();
  }, [userId, limit]);

  const handleResume = async (item: ReadingProgressRecord) => {
    if (item.resource_type === "collection") {
      const col = await getCollectionById(item.resource_id);
      if (col) {
        setResumingCollection(col);
        setResumingResourceType("collection");
        setResumingDocType(
          (["question", "answers", "marking_scheme"].includes(item.doc_type)
            ? item.doc_type
            : "question") as "question" | "answers" | "marking_scheme"
        );
        setReaderOpen(true);
        return;
      }
    }

    if (item.document_url) {
      setResumingCollection({
        id: item.resource_id,
        institution_id: null,
        programme_id: null,
        exam_structure_id: null,
        course_id: null,
        title: item.resource_title,
        compiler_name: item.resource_subtitle || "STEM Genius Library",
        description: null,
        academic_level: null,
        subject: item.subject || "Study Material",
        course_code: null,
        start_year: new Date().getFullYear(),
        end_year: null,
        supported_formats: ["PDF"],
        total_questions: 0,
        document_url: item.document_url,
        document_path: null,
        answers_document_url: null,
        marking_scheme_document_url: null,
        cover_image_url: item.cover_image_url,
        cover_image_path: null,
        has_answers: false,
        has_marking_scheme: false,
        attribution_info: null,
        is_verified: true,
        is_published: true,
        views_count: 0,
        created_at: item.last_opened_at,
      });
      setResumingResourceType(item.resource_type);
      setResumingDocType("question");
      setReaderOpen(true);
      return;
    }

    if (item.resource_type === "book") {
      navigate(`/marketplace/book/${item.resource_id}`);
    } else {
      navigate("/past-questions/university");
    }
  };

  if (loading) {
    return (
      <Card className="p-5 glass-card border-border/60">
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <Loader2 className="w-4 h-4 animate-spin text-primary" />
          Loading your recent reads...
        </div>
      </Card>
    );
  }

  return (
    <Card className="p-4 sm:p-5 glass-card border-border/60 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-bold text-foreground flex items-center gap-2">
            <BookOpen className="w-4 h-4 text-primary" />
            Recent Reads
          </h2>
          <p className="text-xs text-muted-foreground">
            Resume your recently opened textbooks, past questions, and study PDFs right where you left off.
          </p>
        </div>
        <Button
          variant="ghost"
          size="sm"
          onClick={() => navigate("/past-questions/university")}
          className="text-xs text-primary gap-1"
        >
          Browse Library <ArrowRight className="w-3.5 h-3.5" />
        </Button>
      </div>

      {reads.length === 0 ? (
        <div className="p-6 text-center rounded-xl bg-secondary/20 border border-border/40 text-xs text-muted-foreground">
          You haven&apos;t opened any library PDFs or past question compilations yet. Open any textbook or past paper to track your reading progress here!
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
          {reads.map((item) => (
            <div
              key={item.id}
              className="p-3.5 rounded-xl bg-secondary/30 border border-border/50 hover:border-primary/40 transition-all flex flex-col justify-between gap-3"
            >
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <Badge variant="outline" className="text-[10px] capitalize">
                    {item.resource_type === "book" ? "Textbook" : "Past Paper / PDF"}
                  </Badge>
                  <span className="text-[10px] text-muted-foreground flex items-center gap-1">
                    <Clock className="w-3 h-3" />
                    {new Date(item.last_opened_at).toLocaleDateString()}
                  </span>
                </div>

                <h3 className="text-xs sm:text-sm font-bold text-foreground line-clamp-2 flex items-start gap-1.5">
                  <FileText className="w-3.5 h-3.5 text-primary shrink-0 mt-0.5" />
                  <span>{item.resource_title}</span>
                </h3>
                {item.subject && (
                  <p className="text-[11px] text-muted-foreground truncate">{item.subject}</p>
                )}
              </div>

              <div className="space-y-2">
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[10px] text-muted-foreground">
                    <span>Page {item.last_page} of {item.total_pages}</span>
                    <span className="font-mono font-semibold text-primary">
                      {Math.round(Number(item.progress_percentage || 0))}%
                    </span>
                  </div>
                  <Progress value={Number(item.progress_percentage || 0)} className="h-1.5" />
                </div>

                <Button
                  size="sm"
                  onClick={() => void handleResume(item)}
                  className="w-full h-7 text-xs gap-1"
                >
                  Resume Reading
                  <ArrowRight className="w-3 h-3" />
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}

      {resumingCollection && (
        <PDFDocumentReader
          collection={resumingCollection}
          resourceType={resumingResourceType}
          isOpen={readerOpen}
          onClose={() => {
            setReaderOpen(false);
            void loadReads();
          }}
          initialDocType={resumingDocType}
          isPremium={isPremium}
        />
      )}
    </Card>
  );
}
