import { useState, useEffect, ChangeEvent, useRef } from "react";
import heroChallengeImg from "@/assets/hero-challenge.jpg";
import { PageHeroBanner } from "@/components/PageHeroBanner";
import { useNavigate, useSearchParams } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { 
  ArrowLeft, Trophy, Zap, Clock, CheckCircle2, XCircle, Star, Crown, Flame,
  History, Share2, Plus, Gift, DollarSign, Copy, Users, Sparkles, BookOpen, Eye, RotateCcw,
  Layers, ChevronLeft, ChevronRight, Upload, Trash2, RotateCw, CheckCircle,
  BarChart3, Calculator, Lock, LockOpen, FileSpreadsheet, AlertCircle, Download, Calendar, Edit3
} from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { notifyQuizCompletion, notifyQuizChallenge, checkAndNotifyAchievements } from "@/lib/notifications";
import { handleError, withErrorHandling, validateInput } from "@/lib/errorHandler";
import { requestQueue, rateLimiter, fileSizeValidator, requestDeduplicator } from "@/lib/requestQueue";
import SUBJECTED from "./Subjects";
import { QuizCalculator } from "@/components/quiz/QuizCalculator";
import { QuizCreatorAnalytics } from "@/components/quiz/QuizCreatorAnalytics";
import { extractDocumentTextForAI } from "@/lib/documentProcessor";
import {
  formatHMS,
  computeRemainingSecondsFromDeadline,
  triggerCsvTemplateDownload,
  triggerXlsxTemplateDownload,
  parseAndValidateBulkQuestionsFile,
  type BulkQuestionParseResult,
} from "@/lib/challengeArenaUtils";

interface Question {
  id?: string;
  question: string;
  options: string[];
  correctAnswer: number;
  explanation?: string;
  points: number;
  questionFormat?: "mcq" | "theory";
  modelAnswer?: string;
  markingGuide?: string[];
  sourceReference?: string;
}

interface QuizAttempt {
  id: string;
  quiz_id: string | null;
  score: number;
  total_points: number;
  correct_answers: number;
  total_questions: number;
  subject: string;
  topic: string | null;
  completed_at: string;
  answers?: (number | null)[];
}

interface Quiz {
  id: string;
  title: string;
  description: string | null;
  subject: string;
  topic: string | null;
  difficulty: string;
  quiz_code: string;
  cash_prize: number;
  gift_description: string | null;
  total_questions: number;
  creator_id: string;
  is_ai_generated?: boolean;
  is_timed?: boolean;
  total_time?: number;
  time_per_question?: number | null;
  is_closed?: boolean;
  availability_mode?: "always" | "scheduled" | "duration" | string;
  available_from?: string | null;
  available_until?: string | null;
  availability_duration_minutes?: number | null;
  activated_at?: string | null;
  allow_calculator?: boolean;
}

interface Flashcard {
  id?: string;
  front: string;
  back: string;
  order_index: number;
}

interface FlashcardDeck {
  id: string;
  title: string;
  subject: string;
  topic: string | null;
  source_type: string;
  total_cards: number;
  created_at: string;
}
const sortedSubjects = [...SUBJECTED]
  .sort((a, b) =>
    a.value.toLowerCase().localeCompare(b.value.toLowerCase())
  )
  .map(subject => ({
    ...subject,
    topics: [...subject.topics].sort((a, b) =>
      a.toLowerCase().localeCompare(b.toLowerCase())
    )
  }));
const SUBJECTS = sortedSubjects;

export default function STEMChallengeArena() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const joinCode = searchParams.get('code');
  
  const [user, setUser] = useState<any>(null);
  const [gameState, setGameState] = useState<"menu" | "setup" | "playing" | "results" | "create" | "created-share" | "my-quizzes" | "analytics" | "history" | "join" | "review" | "flashcards" | "flashcard-view" | "flashcard-decks">("menu");
  const [currentQuestionIndex, setCurrentQuestionIndex] = useState(0);
  const [selectedAnswer, setSelectedAnswer] = useState<number | null>(null);
  const [score, setScore] = useState(0);
  const [correctAnswers, setCorrectAnswers] = useState(0);
  const [streak, setStreak] = useState(0);
  const [timeLeft, setTimeLeft] = useState(30);
  const [userSubmittedAnswers, setUserSubmittedAnswers] = useState<(number | null)[]>([]);
  const [timerActive, setTimerActive] = useState(false);
  const [questions, setQuestions] = useState<Question[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  
  // Setup state - Legacy
  const [selectedSubject, setSelectedSubject] = useState("");
  const [selectedTopic, setSelectedTopic] = useState("");
  const [selectedDifficulty, setSelectedDifficulty] = useState("medium");
  const [numberOfQuestions, setNumberOfQuestions] = useState(10);
  
  // Setup state - Multi-subject/topic
  const [multiSetup, setMultiSetup] = useState(false);
  interface SubjectTopicSelection {
    subject: string;
    topics: string[];
    customTopic?: string;
    questionCount: number;
  }
  const [selectedSubjectsWithTopics, setSelectedSubjectsWithTopics] = useState<SubjectTopicSelection[]>([]);
  const [setupDifficulty, setSetupDifficulty] = useState("medium");

  // Setup state - Document-based quiz generation
  const [documentSetup, setDocumentSetup] = useState(false);
  const [quizFile, setQuizFile] = useState<File | null>(null);
  const [quizDocText, setQuizDocText] = useState("");
  const [documentSource, setDocumentSource] = useState<"upload" | "paste">("upload");
  const [documentQuestionFormat, setDocumentQuestionFormat] = useState<"mcq" | "theory" | "mixed">("mcq");
  const [theoryAnswers, setTheoryAnswers] = useState<Record<number, string>>({});

  // Custom quiz time settings - AI Quiz
  const [aiQuizTotalTimeMinutes, setAiQuizTotalTimeMinutes] = useState('5');
  const [customNumberOfQuestions, setCustomNumberOfQuestions] = useState(10);
  
  // Deferred feedback mode - new quiz flow
  const [timerMode, setTimerMode] = useState<'timed' | 'untimed'>('timed');
  const [submittedQuiz, setSubmittedQuiz] = useState(false);
  
  // History state
  const [quizHistory, setQuizHistory] = useState<QuizAttempt[]>([]);
  
  // Create quiz state
  const [quizTitle, setQuizTitle] = useState("");
  const [quizDescription, setQuizDescription] = useState("");
  const [cashPrize, setCashPrize] = useState(0);
  const [giftDescription, setGiftDescription] = useState("");
  const [manualQuestions, setManualQuestions] = useState<Question[]>([]);
  const [currentManualQuestion, setCurrentManualQuestion] = useState<Question>({
    question: "",
    options: ["", "", "", ""],
    correctAnswer: 0,
    points: 10
  });
  const [isParsingQuestions, setIsParsingQuestions] = useState(false);
  const [bulkParseResult, setBulkParseResult] = useState<BulkQuestionParseResult | null>(null);
  const [editingQuestionIdx, setEditingQuestionIdx] = useState<number | null>(null);

  // Timing & assessment settings for custom/AI quizzes
  const [quizIsTimed, setQuizIsTimed] = useState(true);
  const [quizTotalTimeAmount, setQuizTotalTimeAmount] = useState('5');
  const [quizTotalTimeUnit, setQuizTotalTimeUnit] = useState<'seconds' | 'minutes' | 'hours'>('minutes');
  const [quizAllowCalculator, setQuizAllowCalculator] = useState(false);
  const [aiAllowCalculator, setAiAllowCalculator] = useState(false);
  const [quizAvailabilityMode, setQuizAvailabilityMode] = useState<'always' | 'scheduled' | 'duration'>('always');
  const [quizAvailableFrom, setQuizAvailableFrom] = useState('');
  const [quizAvailableUntil, setQuizAvailableUntil] = useState('');
  const [quizAvailabilityDurationMins, setQuizAvailabilityDurationMins] = useState('60');

  // Post-creation immediate share & creator management portal state
  const [createdQuizSummary, setCreatedQuizSummary] = useState<Quiz | null>(null);
  const [myQuizzes, setMyQuizzes] = useState<Array<{
    quiz: Quiz;
    availability: { is_open: boolean; reason: string; message: string };
    question_count: number;
    total_attempts: number;
    completed_attempts: number;
    average_percentage: number;
  }>>([]);
  const [loadingMyQuizzes, setLoadingMyQuizzes] = useState(false);
  const [analyticsQuizId, setAnalyticsQuizId] = useState<string | null>(null);

  // Library publishing state (for Challenge Arena → Library publishing)
  const [publishToLibrary, setPublishToLibrary] = useState(false);
  const [libraryCategory, setLibraryCategory] = useState<'national' | 'university' | 'general'>('university');
  const [libraryInstitution, setLibraryInstitution] = useState('');
  const [libraryFaculty, setLibraryFaculty] = useState('');
  const [libraryProgramme, setLibraryProgramme] = useState('');
  const [libraryAcademicLevel, setLibraryAcademicLevel] = useState('');
  const [libraryExamPeriod, setLibraryExamPeriod] = useState('');
  const [libraryAcademicSession, setLibraryAcademicSession] = useState('');
  const [libraryCourseCode, setLibraryCourseCode] = useState('');
  const [libraryCourseTitle, setLibraryCourseTitle] = useState('');
  const [libraryCompilerName, setLibraryCompilerName] = useState('');
  const [libraryDescription, setLibraryDescription] = useState('');
  const [libraryCoverImage, setLibraryCoverImage] = useState<File | null>(null);
  const [libraryCoverImagePreview, setLibraryCoverImagePreview] = useState<string | null>(null);
  const [isPublishingToLibrary, setIsPublishingToLibrary] = useState(false);

  // AI Quiz → Library publishing state (results screen)
  const [aiPublishToLibrary, setAiPublishToLibrary] = useState(false);
  const [aiLibraryCategory, setAiLibraryCategory] = useState<'national' | 'university' | 'general'>('university');
  const [aiLibraryInstitution, setAiLibraryInstitution] = useState('');
  const [aiLibraryFaculty, setAiLibraryFaculty] = useState('');
  const [aiLibraryProgramme, setAiLibraryProgramme] = useState('');
  const [aiLibraryAcademicLevel, setAiLibraryAcademicLevel] = useState('');
  const [aiLibraryExamPeriod, setAiLibraryExamPeriod] = useState('');
  const [aiLibraryAcademicSession, setAiLibraryAcademicSession] = useState('');
  const [aiLibraryCourseCode, setAiLibraryCourseCode] = useState('');
  const [aiLibraryCourseTitle, setAiLibraryCourseTitle] = useState('');
  const [aiLibraryCompilerName, setAiLibraryCompilerName] = useState('');
  const [aiLibraryDescription, setAiLibraryDescription] = useState('');
  const [aiLibraryCoverImage, setAiLibraryCoverImage] = useState<File | null>(null);
  const [aiLibraryCoverImagePreview, setAiLibraryCoverImagePreview] = useState<string | null>(null);
  const [isAiPublishingToLibrary, setIsAiPublishingToLibrary] = useState(false);

  // Join quiz state & persistent server-backed attempt state
  const [quizCode, setQuizCode] = useState(joinCode || "");
  const [joinedQuiz, setJoinedQuiz] = useState<Quiz | null>(null);
  const [joinedAvailability, setJoinedAvailability] = useState<{
    is_open: boolean;
    reason: string;
    message: string;
    opens_at?: string | null;
    closes_at?: string | null;
  } | null>(null);
  const [participantFullName, setParticipantFullName] = useState("");
  const [participantClass, setParticipantClass] = useState("");
  const [activeAttemptId, setActiveAttemptId] = useState<string | null>(null);
  const [activeAttemptToken, setActiveAttemptToken] = useState<string | null>(null);
  const [activeAttemptExpiresAt, setActiveAttemptExpiresAt] = useState<string | null>(null);
  const [serverOffsetMs, setServerOffsetMs] = useState(0);
  const [activeQuizAllowCalculator, setActiveQuizAllowCalculator] = useState(false);
  const [calcOpen, setCalcOpen] = useState(false);
  
  // Current quiz tracking
  const [currentQuizId, setCurrentQuizId] = useState<string | null>(null);
  const [startTime, setStartTime] = useState<number>(0);

  // Review state
  const [reviewingAttempt, setReviewingAttempt] = useState<QuizAttempt | null>(null);
  const [reviewQuiz, setReviewQuiz] = useState<Quiz | null>(null);
  const [userAnswers, setUserAnswers] = useState<number[]>([]);
  const [showQuizCode, setShowQuizCode] = useState(false);
  const [generatedQuizCode, setGeneratedQuizCode] = useState<string | null>(null);

  // Flashcard state
  const [flashcardSubject, setFlashcardSubject] = useState("");
  const [flashcardTopic, setFlashcardTopic] = useState("");
  const [flashcardCount, setFlashcardCount] = useState(15);
  const [flashcardFile, setFlashcardFile] = useState<File | null>(null);
  const [flashcardDocText, setFlashcardDocText] = useState("");
  const [flashcardSource, setFlashcardSource] = useState<"topic" | "document">("topic");
  const [generatedFlashcards, setGeneratedFlashcards] = useState<Flashcard[]>([]);
  const [currentCardIndex, setCurrentCardIndex] = useState(0);
  const [isFlipped, setIsFlipped] = useState(false);
  const [flashcardDecks, setFlashcardDecks] = useState<FlashcardDeck[]>([]);
  const [viewingDeckCards, setViewingDeckCards] = useState<Flashcard[]>([]);
  const [isGeneratingFlashcards, setIsGeneratingFlashcards] = useState(false);

  // Refs for upload tracking & deduplication
  const pendingUploadsRef = useRef<Set<string>>(new Set());
  const lastDocumentUploadRef = useRef<{ file: File; timestamp: number } | null>(null);

  useEffect(() => {
    checkAuth();
    if (joinCode) {
      setGameState("join");
      setQuizCode(joinCode.toUpperCase());
      void lookupQuizByCode(joinCode);
    }
  }, [joinCode]);

  useEffect(() => {
    if (user) {
      fetchHistory();
      fetchFlashcardDecks();
      if (!participantFullName) {
        const metaName = user.user_metadata?.name || user.user_metadata?.full_name || user.email?.split("@")[0] || "";
        if (metaName) setParticipantFullName(metaName);
      }
    }
  }, [user]);

  useEffect(() => {
    if (gameState !== "playing" || !timerActive) return;

    // Server-backed deadline countdown (immune to refresh or background tab sleep)
    if (activeAttemptExpiresAt) {
      const tick = () => {
        const remaining = computeRemainingSecondsFromDeadline(activeAttemptExpiresAt, serverOffsetMs);
        setTimeLeft(remaining);
        if (remaining <= 0 && !submittedQuiz) {
          handleTimeUp(true);
        }
      };
      tick();
      const timer = setInterval(tick, 500);
      return () => clearInterval(timer);
    }

    // Legacy / ephemeral client-only practice timer
    if (timeLeft <= 0) return;
    const timer = setInterval(() => {
      setTimeLeft((prev) => {
        if (prev <= 1) {
          handleTimeUp();
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [gameState, timerActive, timeLeft, activeAttemptExpiresAt, serverOffsetMs, submittedQuiz]);

  const checkAuth = async () => {
    const { data: { user } } = await supabase.auth.getUser();
    setUser(user);
  };

  const fetchHistory = async () => {
    if (!user) return;
    const { data, error } = await supabase
      .from("quiz_attempts")
      .select("*")
      .eq("user_id", user.id)
      .order("completed_at", { ascending: false })
      .limit(20);
    
    if (!error && data) {
      setQuizHistory(data as unknown as QuizAttempt[]);
    }
  };

  const fetchFlashcardDecks = async () => {
    if (!user) return;
    const { data, error } = await supabase
      .from("flashcard_decks" as any)
      .select("*")
      .eq("user_id", user.id)
      .order("created_at", { ascending: false });
    if (!error && data) {
      setFlashcardDecks(data as unknown as FlashcardDeck[]);
    }
  };

  const generateFlashcards = async () => {
    // Check if user is authenticated
    if (!user) {
      toast.error("Please sign in to generate flashcards");
      return;
    }

    // Check if user is rate limited
    if (!rateLimiter.isAllowed(user.id)) {
      const resetTime = rateLimiter.getResetTime(user.id);
      toast.error(`Too many requests. Please wait ${Math.ceil(resetTime / 1000)}s`);
      return;
    }

    if (flashcardSource === "topic" && !flashcardSubject) {
      toast.error("Please select a subject");
      return;
    }
    if (flashcardSource === "document" && !flashcardDocText.trim() && !flashcardFile) {
      toast.error("Please paste document text or upload a file");
      return;
    }

    // Prevent duplicate requests
    let flashcardHash = "";
    if (flashcardSource === "topic") {
      flashcardHash = `flashcard_topic_${flashcardSubject}_${flashcardTopic}_${flashcardCount}`;
    } else if (flashcardSource === "document" && flashcardFile) {
      flashcardHash = `flashcard_file_${flashcardFile.name}_${flashcardFile.size}_${flashcardCount}`;
    } else {
      flashcardHash = `flashcard_text_${flashcardDocText.length}_${flashcardCount}`;
    }

    const dedupeResult = requestDeduplicator.checkAndStore(flashcardHash);
    if (dedupeResult.isDuplicate) {
      toast.warning("This request was just submitted. Please wait a moment...");
      return;
    }

    setIsGeneratingFlashcards(true);
    try {
      let body: any = {
        subject: flashcardSubject,
        topic: flashcardTopic,
        numberOfCards: flashcardCount
      };

      if (flashcardSource === "document" && flashcardFile) {
        // Validate file size
        const sizeValidation = fileSizeValidator.validate(flashcardFile);
        if (!sizeValidation.valid) {
          throw new Error(sizeValidation.error);
        }

        const formData = new FormData();
        formData.append('file', flashcardFile);
        formData.append('subject', flashcardSubject || '');
        formData.append('topic', flashcardTopic || '');
        formData.append('numberOfCards', flashcardCount.toString());
        body = formData;
      } else if (flashcardSource === "document") {
        body.documentText = flashcardDocText;
      }

      // Queue the flashcard generation request
      const requestId = `flashcard_${user.id}_${flashcardHash}`;
      
      await requestQueue.enqueue(requestId, async () => {
        const { data, error } = await supabase.functions.invoke('generate-flashcards', {
          body
        });
        if (error) {
          console.error("Flashcard generation error:", error);
          throw error;
        }
        if (data?.flashcards && Array.isArray(data.flashcards)) {
          const cards: Flashcard[] = data.flashcards.map((f: any, idx: number) => ({
            front: f.front, 
            back: f.back, 
            order_index: idx
          }));
          setGeneratedFlashcards(cards);
          setCurrentCardIndex(0);
          setIsFlipped(false);
          setGameState("flashcard-view");
          await saveFlashcardDeck(cards);
        } else {
          console.error("Invalid response format:", data);
          throw new Error("Invalid response format from flashcard generation");
        }
      });
    } catch (error: any) {
      console.error("Flashcard generation error:", error);
      handleError(error, "flashcard generation");
    } finally {
      setIsGeneratingFlashcards(false);
    }
  };

  const saveFlashcardDeck = async (cards: Flashcard[]) => {
    if (!user) return;

    const result = await withErrorHandling(async () => {
      const title = flashcardSource === "document"
        ? `Document Flashcards (${cards.length} cards)`
        : `${flashcardSubject}${flashcardTopic ? ` - ${flashcardTopic}` : ""} Flashcards`;

      const { data: deck, error: deckError } = await supabase
        .from("flashcard_decks" as any)
        .insert({ user_id: user.id, title, subject: flashcardSubject || "Document", topic: flashcardTopic || null, source_type: flashcardSource, total_cards: cards.length })
        .select().single();

      if (deckError) throw deckError;

      const cardsToInsert = cards.map((c, idx) => ({ deck_id: (deck as any).id, front: c.front, back: c.back, order_index: idx }));
      const { error: cardsError } = await supabase.from("flashcards" as any).insert(cardsToInsert);

      if (cardsError) throw cardsError;

      toast.success("Flashcards saved!");
      fetchFlashcardDecks();
    }, "saving flashcard deck");
  };

  const viewDeck = async (deckId: string) => {
    const { data, error } = await supabase.from("flashcards" as any).select("*").eq("deck_id", deckId).order("order_index");
    if (!error && data) {
      setGeneratedFlashcards(data as unknown as Flashcard[]);
      setCurrentCardIndex(0);
      setIsFlipped(false);
      setGameState("flashcard-view");
    }
  };

  const deleteDeck = async (deckId: string) => {
    const { error } = await supabase.from("flashcard_decks" as any).delete().eq("id", deckId);
    if (!error) { toast.success("Deck deleted"); fetchFlashcardDecks(); }
  };

  const handleFlashcardFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    // Validate file size
    const sizeValidation = fileSizeValidator.validate(file);
    if (!sizeValidation.valid) {
      toast.error(sizeValidation.error);
      return;
    }

    const allowedTypes = [
      'text/plain',
      'application/pdf',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'application/msword',
      'application/vnd.openxmlformats-officedocument.presentationml.presentation',
      'application/vnd.ms-powerpoint',
      'image/jpeg',
      'image/png',
      'image/gif',
      'image/webp'
    ];
    if (!allowedTypes.includes(file.type)) {
      toast.error("Please upload a supported file type: TXT, PDF, DOC, DOCX, PPT, PPTX, JPG, PNG, GIF, WEBP");
      return;
    }
    
    // Prevent duplicate uploads of same file
    if (lastDocumentUploadRef.current?.file.name === file.name && 
        lastDocumentUploadRef.current?.file.size === file.size &&
        Date.now() - lastDocumentUploadRef.current.timestamp < 2000) {
      toast.warning("This file was just uploaded. Please wait a moment.");
      return;
    }

    setFlashcardFile(file);
    lastDocumentUploadRef.current = { file, timestamp: Date.now() };
    toast.success("File uploaded successfully!");
  };

  const persistGeneratedQuizAsShareable = async (
    generatedQuestions: Question[],
    meta: { title: string; description: string; subject: string; topic?: string | null; difficulty: string }
  ) => {
    if (!user) {
      toast.error("Please sign in to save and share generated quizzes.");
      return;
    }
    const quizCodeGenerated = Math.random().toString(36).substring(2, 8).toUpperCase();
    const totalTimeInSeconds = timerMode === "timed" ? parseInt(aiQuizTotalTimeMinutes, 10) * 60 : null;

    const { data: quiz, error: quizError } = await (supabase as any)
      .from("quizzes")
      .insert({
        creator_id: user.id,
        title: meta.title,
        description: meta.description,
        subject: meta.subject || "Mixed",
        topic: meta.topic || null,
        difficulty: meta.difficulty,
        quiz_code: quizCodeGenerated,
        total_questions: generatedQuestions.length,
        cash_prize: 0,
        gift_description: null,
        is_ai_generated: true,
        is_timed: timerMode === "timed",
        time_per_question: null,
        total_time: totalTimeInSeconds,
        allow_calculator: aiAllowCalculator,
      })
      .select()
      .single();

    if (quizError) throw quizError;

    const questionsToInsert = generatedQuestions.map((q, idx) => ({
      quiz_id: quiz.id,
      question: q.question,
      options: q.questionFormat === "theory" || q.options.length === 0 ? ["Theory Question — Compare with Model Answer"] : q.options,
      correct_answer: q.questionFormat === "theory" || q.options.length === 0 ? 0 : q.correctAnswer,
      explanation:
        q.questionFormat === "theory"
          ? [q.modelAnswer ? `Model Answer: ${q.modelAnswer}` : "", q.explanation || ""].filter(Boolean).join("\n\n")
          : q.explanation || null,
      points: q.points || 10,
      order_index: idx,
    }));

    const { error: qErr } = await supabase.from("quiz_questions").insert(questionsToInsert);
    if (qErr) throw qErr;

    setGeneratedQuizCode(quizCodeGenerated);
    setCurrentQuizId(quiz.id);
    setCreatedQuizSummary(quiz as Quiz);
    setGameState("created-share");
    toast.success(`Quiz saved & ready to share! Code: ${quizCodeGenerated}`);
  };

  const normalizeAIQuestions = (rawList: any[]): Question[] =>
    (rawList || []).map((q: any) => {
      const options: string[] = Array.isArray(q?.options) ? q.options.map((o: any) => String(o ?? "")) : [];
      const isTheory = q?.questionFormat === "theory" || (options.length === 0 && Boolean(q?.modelAnswer));

      if (isTheory) {
        const modelAnswer = String(q?.modelAnswer || q?.explanation || "").trim();
        const markingGuide = Array.isArray(q?.markingGuide)
          ? q.markingGuide.map((item: any) => String(item ?? "").trim()).filter(Boolean)
          : [];
        const rawExp = typeof q?.explanation === "string" ? q.explanation.trim() : "";
        return {
          id: q?.id,
          question: String(q?.question || ""),
          options: [],
          correctAnswer: 0,
          questionFormat: "theory",
          modelAnswer,
          markingGuide,
          sourceReference: typeof q?.sourceReference === "string" ? q.sourceReference.trim() : undefined,
          explanation: rawExp || modelAnswer || "Compare your written response with the model answer and marking guide.",
          points: Number(q?.points) || 10,
        };
      }

      const rawAns = q?.correctAnswer ?? q?.correct_answer ?? 0;
      let correctIdx = 0;

      if (typeof rawAns === "number" && Number.isFinite(rawAns)) {
        correctIdx = Math.max(0, Math.min(Math.max(0, options.length - 1), Math.floor(rawAns)));
      } else if (typeof rawAns === "string") {
        const trimmed = rawAns.trim();
        if (/^[0-9]+$/.test(trimmed)) {
          correctIdx = Math.max(0, Math.min(Math.max(0, options.length - 1), parseInt(trimmed, 10)));
        } else {
          const letterMatch = trimmed.match(/^(?:option\s*)?([A-Da-d])(?:[.)\s]|$)/i);
          if (letterMatch) {
            correctIdx = Math.max(0, Math.min(Math.max(0, options.length - 1), letterMatch[1].toUpperCase().charCodeAt(0) - 65));
          } else {
            const matchedOptIdx = options.findIndex((o) => o.trim().toLowerCase() === trimmed.toLowerCase());
            if (matchedOptIdx >= 0) correctIdx = matchedOptIdx;
          }
        }
      }

      const correctText = options[correctIdx] || "the highlighted option";
      const rawExp = typeof q?.explanation === "string" ? q.explanation.trim() : "";
      return {
        id: q?.id,
        question: String(q?.question || ""),
        options,
        correctAnswer: correctIdx,
        questionFormat: "mcq",
        sourceReference: typeof q?.sourceReference === "string" ? q.sourceReference.trim() : undefined,
        explanation: rawExp || `The correct answer is "${correctText}".`,
        points: Number(q?.points) || 10,
      };
    });

  const generateQuestions = async (saveAndShareOnly = false) => {
    const subjectError = validateInput(selectedSubject, "Subject");
    if (subjectError) {
      toast.error(subjectError);
      return;
    }

    setIsLoading(true);
    await withErrorHandling(async () => {
      const { data, error } = await supabase.functions.invoke('generate-quiz', {
        body: {
          subject: selectedSubject,
          topic: selectedTopic,
          difficulty: selectedDifficulty,
          numberOfQuestions: customNumberOfQuestions
        }
      });

      if (error) throw error;

      if (data.questions && Array.isArray(data.questions)) {
        const normalizedQs = normalizeAIQuestions(data.questions);
        setQuestions(normalizedQs);
        if (saveAndShareOnly) {
          await persistGeneratedQuizAsShareable(normalizedQs, {
            title: `${selectedSubject}${selectedTopic ? ` — ${selectedTopic}` : ""} (${selectedDifficulty})`,
            description: `STEMGEN AI-generated ${selectedDifficulty} quiz in ${selectedSubject}`,
            subject: selectedSubject,
            topic: selectedTopic || null,
            difficulty: selectedDifficulty,
          });
        } else {
          setActiveQuizAllowCalculator(aiAllowCalculator);
          startGame(normalizedQs);
        }
      } else {
        throw new Error("Invalid response format");
      }
    }, "quiz generation");

    setIsLoading(false);
  };

  const addSubjectToMultiSetup = (subject: string) => {
    if (!selectedSubjectsWithTopics.find(s => s.subject === subject)) {
      setSelectedSubjectsWithTopics([...selectedSubjectsWithTopics, {
        subject,
        topics: [],
        questionCount: 5
      }]);
    }
  };

  const removeSubjectFromMultiSetup = (subject: string) => {
    setSelectedSubjectsWithTopics(selectedSubjectsWithTopics.filter(s => s.subject !== subject));
  };

  const toggleTopicForSubject = (subject: string, topic: string) => {
    setSelectedSubjectsWithTopics(prev => prev.map(s => {
      if (s.subject === subject) {
        const hasTopics = s.topics.includes(topic);
        return {
          ...s,
          topics: hasTopics ? s.topics.filter(t => t !== topic) : [...s.topics, topic]
        };
      }
      return s;
    }));
  };

  const updateSubjectQuestionCount = (subject: string, count: number) => {
    setSelectedSubjectsWithTopics(prev => prev.map(s =>
      s.subject === subject ? { ...s, questionCount: count } : s
    ));
  };

  const updateSubjectCustomTopic = (subject: string, customTopic: string) => {
    setSelectedSubjectsWithTopics(prev => prev.map(s =>
      s.subject === subject ? { ...s, customTopic } : s
    ));
  };

  const generateMultiSubjectQuestions = async (saveAndShareOnly = false) => {
    if (selectedSubjectsWithTopics.length === 0) {
      toast.error("Please select at least one subject");
      return;
    }
    setIsLoading(true);
    await withErrorHandling(async () => {
      const allQuestions: Question[] = [];
      for (const selection of selectedSubjectsWithTopics) {
        const topics = selection.topics.length > 0 ? selection.topics : [selection.customTopic || ""];
        const topicsStr = topics.filter(t => t).join(", ");
        const { data, error } = await supabase.functions.invoke('generate-quiz', {
          body: {
            subject: selection.subject,
            topic: topicsStr,
            difficulty: setupDifficulty,
            numberOfQuestions: selection.questionCount
          }
        });
        if (error) throw error;
        if (data.questions && Array.isArray(data.questions)) {
          allQuestions.push(...normalizeAIQuestions(data.questions));
        }
      }
      if (allQuestions.length === 0) {
        throw new Error("No questions were generated");
      }
      setQuestions(allQuestions);
      const subjLabel = selectedSubjectsWithTopics.map(s => s.subject).join(", ");
      const topicLabel = selectedSubjectsWithTopics.map(s => s.customTopic || s.topics.join(", ") || "Mixed").join(" | ");
      setSelectedSubject(subjLabel);
      setSelectedTopic(topicLabel);
      if (saveAndShareOnly) {
        await persistGeneratedQuizAsShareable(allQuestions, {
          title: `Multi-Subject STEM Quiz (${setupDifficulty})`,
          description: `Subjects: ${subjLabel}`,
          subject: subjLabel,
          topic: topicLabel,
          difficulty: setupDifficulty,
        });
      } else {
        setActiveQuizAllowCalculator(aiAllowCalculator);
        startGame(allQuestions);
      }
    }, "multi-subject quiz generation");
    setIsLoading(false);
  };

  const extractInvokeErrorMessage = async (error: any, fallbackData?: any): Promise<string> => {
    if (fallbackData?.error) return String(fallbackData.error);
    try {
      const ctx = error?.context;
      if (ctx && typeof ctx.json === "function") {
        const payload = await ctx.json();
        if (payload?.error) return String(payload.error);
      }
    } catch {
      // ignore json parse failure
    }
    return error?.message || "Failed to generate questions from the document.";
  };

  const generateDocumentQuestions = async (saveAndShareOnly = false) => {
    // Check if user is rate limited
    if (user && !rateLimiter.isAllowed(user.id)) {
      const resetTime = rateLimiter.getResetTime(user.id);
      toast.error(`Too many requests. Please wait ${Math.ceil(resetTime / 1000)}s`);
      return;
    }

    // Prevent duplicate concurrent uploads
    let documentHash = "";
    if (documentSource === "upload" && quizFile) {
      documentHash = `${quizFile.name}_${quizFile.size}_${quizFile.lastModified}_${documentQuestionFormat}`;
    } else if (documentSource === "paste") {
      documentHash = `paste_${quizDocText.length}_${selectedDifficulty}_${documentQuestionFormat}`;
    }

    if (pendingUploadsRef.current.has(documentHash)) {
      toast.warning("This document is already being processed. Please wait...");
      return;
    }

    pendingUploadsRef.current.add(documentHash);
    setIsLoading(true);

    try {
      await withErrorHandling(async () => {
        let documentText = "";
        let documentTitle = quizFile ? quizFile.name : "Pasted Study Notes";

        if (documentSource === "upload" && quizFile) {
          const sizeValidation = fileSizeValidator.validate(quizFile);
          if (!sizeValidation.valid) {
            throw new Error(sizeValidation.error);
          }

          toast.info(`Extracting content from "${quizFile.name}"...`);
          const extracted = await extractDocumentTextForAI(quizFile);
          documentText = extracted.text;
          documentTitle = `${quizFile.name} (${extracted.pageCount} ${extracted.pageCount === 1 ? "page" : "pages"})`;
        } else if (documentSource === "paste") {
          documentText = quizDocText;
        }

        if (!documentText || documentText.trim().length < 30) {
          throw new Error("Could not find enough readable text in the document. Please check that the file is not empty, encrypted, or an unreadable scan.");
        }

        const requestId = `doc_quiz_${user?.id}_${documentHash}`;

        await requestQueue.enqueue(requestId, async () => {
          const { data, error } = await supabase.functions.invoke("generate-quiz", {
            body: {
              subject: "Document Content",
              topic: documentTitle,
              documentTitle,
              difficulty: selectedDifficulty,
              numberOfQuestions: customNumberOfQuestions,
              questionFormat: documentQuestionFormat,
              documentText,
            },
          });

          if (error || data?.error) {
            const detailedMsg = await extractInvokeErrorMessage(error, data);
            throw new Error(detailedMsg);
          }

          if (data?.questions && Array.isArray(data.questions) && data.questions.length > 0) {
            const normalizedQs = normalizeAIQuestions(data.questions);
            setQuestions(normalizedQs);
            setSelectedSubject("Document-Based Quiz");
            setSelectedTopic(quizFile ? quizFile.name : "Pasted Text");
            if (saveAndShareOnly) {
              await persistGeneratedQuizAsShareable(normalizedQs, {
                title: quizFile ? `${quizFile.name.replace(/\.[^/.]+$/, "")} Quiz` : "Document Quiz",
                description: `Generated directly from document: ${quizFile ? quizFile.name : "Pasted Notes"}`,
                subject: "Document-Based Quiz",
                topic: quizFile ? quizFile.name : "Pasted Text",
                difficulty: selectedDifficulty,
              });
            } else {
              setActiveQuizAllowCalculator(aiAllowCalculator);
              startGame(normalizedQs);
            }
          } else {
            throw new Error("The AI did not return any questions for this document. Please try fewer questions or a clearer section.");
          }
        });
      }, "document quiz generation");
    } catch (error: any) {
      console.error("Error in generateDocumentQuestions:", error);
      toast.error(error?.message || "Failed to process this document for question generation.");
    } finally {
      pendingUploadsRef.current.delete(documentHash);
      setIsLoading(false);
    }
  };

  const startGame = (
    questionsToUse: Question[],
    quizData?: Quiz,
    persistedAnswers?: (number | null)[] | null,
    attemptMeta?: { attemptId: string; attemptToken: string; expiresAt: string | null; serverNow?: string }
  ) => {
    setQuestions(questionsToUse);
    setGameState("playing");
    setCurrentQuestionIndex(0);
    setScore(0);
    setCorrectAnswers(0);
    setStreak(0);
    const initialAnswers =
      persistedAnswers && persistedAnswers.length === questionsToUse.length
        ? persistedAnswers
        : new Array(questionsToUse.length).fill(null);
    setUserSubmittedAnswers(initialAnswers);
    setSelectedAnswer(initialAnswers[0] ?? null);
    setTheoryAnswers({});
    setSubmittedQuiz(false);
    setCalcOpen(false);

    if (quizData) {
      setActiveQuizAllowCalculator(Boolean(quizData.allow_calculator));
    }

    if (attemptMeta) {
      setActiveAttemptId(attemptMeta.attemptId);
      setActiveAttemptToken(attemptMeta.attemptToken);
      setActiveAttemptExpiresAt(attemptMeta.expiresAt);
      if (attemptMeta.serverNow) {
        setServerOffsetMs(new Date(attemptMeta.serverNow).getTime() - Date.now());
      }
    } else {
      setActiveAttemptId(null);
      setActiveAttemptToken(null);
      setActiveAttemptExpiresAt(null);
    }

    const isTimed = quizData?.is_timed !== undefined ? quizData.is_timed : (timerMode === 'timed');

    if (isTimed) {
      let totalSeconds = 0;
      if (attemptMeta?.expiresAt) {
        const offset = attemptMeta.serverNow
          ? new Date(attemptMeta.serverNow).getTime() - Date.now()
          : serverOffsetMs;
        totalSeconds = computeRemainingSecondsFromDeadline(attemptMeta.expiresAt, offset);
      } else if (quizData?.total_time) {
        totalSeconds = quizData.total_time;
      } else {
        totalSeconds = parseInt(aiQuizTotalTimeMinutes, 10) * 60;
      }
      setTimeLeft(totalSeconds);
      setTimerActive(true);
    } else {
      setTimeLeft(0);
      setTimerActive(false);
    }
    setStartTime(Date.now());
  };

  const handleTimeUp = (immediate = false) => {
    if (!submittedQuiz) {
      toast.error("Time's up! Submitting your quiz...");
      if (immediate) {
        void handleSubmitQuiz();
      } else {
        setTimeout(() => {
          void handleSubmitQuiz();
        }, 1500);
      }
    }
  };

  const handleSelectAnswer = (answerIndex: number) => {
    setSelectedAnswer(answerIndex);
    const updatedAnswers = [...userSubmittedAnswers];
    updatedAnswers[currentQuestionIndex] = answerIndex;
    setUserSubmittedAnswers(updatedAnswers);

    if (activeAttemptId && activeAttemptToken) {
      void (supabase as any).rpc("save_quiz_attempt_answers", {
        p_attempt_id: activeAttemptId,
        p_attempt_token: activeAttemptToken,
        p_user_answers: updatedAnswers,
      });
    }
  };

  const handlePreviousQuestion = () => {
    if (currentQuestionIndex > 0) {
      setCurrentQuestionIndex(currentQuestionIndex - 1);
      setSelectedAnswer(userSubmittedAnswers[currentQuestionIndex - 1]);
    }
  };

  const handleNextQuestion = () => {
    if (currentQuestionIndex < questions.length - 1) {
      setCurrentQuestionIndex(currentQuestionIndex + 1);
      setSelectedAnswer(userSubmittedAnswers[currentQuestionIndex + 1]);
    }
  };

  const handleJumpToQuestion = (index: number) => {
    setCurrentQuestionIndex(index);
    setSelectedAnswer(userSubmittedAnswers[index]);
  };

  const handleSubmitQuiz = async () => {
    if (submittedQuiz) return;
    setSubmittedQuiz(true);
    setTimerActive(false);
    setCalcOpen(false);

    // Server-authoritative grading path for stored/shared Challenge Arena quizzes
    if (activeAttemptId && activeAttemptToken) {
      setIsLoading(true);
      try {
        const { data: resultData, error: submitErr } = await (supabase as any).rpc(
          "submit_quiz_attempt_server",
          {
            p_attempt_id: activeAttemptId,
            p_attempt_token: activeAttemptToken,
            p_user_answers: userSubmittedAnswers,
          }
        );
        if (submitErr) throw submitErr;

        const gradedAttempt = resultData.attempt;
        const reviewQs: Question[] = (resultData.review_questions || []).map((q: any) => ({
          id: q.id,
          question: q.question,
          options: q.options || [],
          correctAnswer: q.correct_answer,
          explanation: q.explanation || undefined,
          points: q.points || 10,
        }));

        if (reviewQs.length > 0) {
          setQuestions(reviewQs);
        }

        const gradedScore = Number(gradedAttempt.score || 0);
        const gradedCorrect = Number(gradedAttempt.correct_answers || 0);
        setScore(gradedScore);
        setCorrectAnswers(gradedCorrect);

        if (joinedQuiz?.quiz_code) {
          sessionStorage.removeItem(`ca_active_attempt_${joinedQuiz.quiz_code}`);
        }
        setActiveAttemptId(null);
        setActiveAttemptToken(null);
        setActiveAttemptExpiresAt(null);

        if (user) {
          fetchHistory();
          await notifyQuizCompletion(user.id, gradedScore, reviewQs.length || questions.length, selectedSubject || "Mixed");
          await checkAndNotifyAchievements(user.id);
        }

        toast.success("Quiz graded and recorded!");
        setGameState("results");
      } catch (err: any) {
        console.error("Server submission error:", err);
        toast.error(err?.message || "Could not submit quiz");
        setSubmittedQuiz(false);
      } finally {
        setIsLoading(false);
      }
      return;
    }

    // Ephemeral AI quiz scoring (pass explicit totals directly so saveAttempt never reads stale React state)
    let correctCount = 0;
    let totalScore = 0;
    questions.forEach((q, idx) => {
      if (q.questionFormat === "theory" || q.options.length === 0) {
        if ((theoryAnswers[idx] || "").trim().length >= 10) {
          correctCount++;
          totalScore += q.points;
        }
        return;
      }
      const userAnswer = userSubmittedAnswers[idx];
      if (userAnswer === q.correctAnswer) {
        correctCount++;
        totalScore += q.points;
      }
    });

    setCorrectAnswers(correctCount);
    setScore(totalScore);
    await saveAttempt(correctCount, totalScore);
    setGameState("results");
  };

  const saveAttempt = async (computedCorrectCount?: number, computedTotalScore?: number) => {
    if (!user) return;

    const finalScore = computedTotalScore ?? score;
    const finalCorrect = computedCorrectCount ?? correctAnswers;
    const finalIncorrect = questions.filter(
      (q, i) => userSubmittedAnswers[i] !== null && userSubmittedAnswers[i] !== undefined && userSubmittedAnswers[i] !== q.correctAnswer
    ).length;
    const finalUnanswered = questions.filter((_, i) => userSubmittedAnswers[i] === null || userSubmittedAnswers[i] === undefined).length;
    const timeTaken = Math.max(1, Math.floor((Date.now() - startTime) / 1000));
    const totalPoints = questions.reduce((sum, q) => sum + q.points, 0);
    const pct = totalPoints > 0 ? Number(((finalScore / totalPoints) * 100).toFixed(2)) : 0;

    const { error } = await (supabase as any).from("quiz_attempts").insert({
      quiz_id: currentQuizId,
      user_id: user.id,
      participant_name: user.user_metadata?.name || user.user_metadata?.full_name || user.email || "Participant",
      status: "completed",
      score: finalScore,
      max_score: totalPoints,
      total_points: totalPoints,
      percentage: pct,
      correct_answers: finalCorrect,
      incorrect_answers: finalIncorrect,
      unanswered_questions: finalUnanswered,
      total_questions: questions.length,
      time_taken: timeTaken,
      subject: selectedSubject || "Mixed",
      topic: selectedTopic || null,
      answers: userSubmittedAnswers,
      user_answers: userSubmittedAnswers.map((a) => (a === undefined ? null : a)),
      submitted_at: new Date().toISOString(),
    });

    if (error) {
      console.error("Error saving attempt:", error);
    } else {
      fetchHistory();
      toast.success("Quiz completed and saved!");
      await notifyQuizCompletion(user.id, finalScore, questions.length, selectedSubject || "Mixed");
      await checkAndNotifyAchievements(user.id);
    }
  };

  const reviewAttempt = async (attempt: QuizAttempt) => {
    setReviewingAttempt(attempt);
    const initialAns = Array.isArray(attempt.answers) ? attempt.answers : [];
    setUserAnswers(initialAns as number[]);
    setUserSubmittedAnswers(initialAns as (number | null)[]);

    if (attempt.quiz_id) {
      try {
        const { data: detail, error: detailErr } = await (supabase as any).rpc(
          "get_quiz_attempt_detail",
          { p_attempt_id: attempt.id, p_attempt_token: null }
        );
        if (detailErr) throw detailErr;
        if (detail?.quiz) setReviewQuiz(detail.quiz);
        const resolvedAns = detail?.attempt?.user_answers ?? detail?.attempt?.answers;
        if (Array.isArray(resolvedAns)) {
          setUserSubmittedAnswers(resolvedAns);
          setUserAnswers(resolvedAns);
        }
        if (Array.isArray(detail?.questions)) {
          setQuestions(
            detail.questions.map((q: any) => ({
              id: q.id,
              question: q.question,
              options: q.options || [],
              correctAnswer: q.correct_answer,
              explanation: q.explanation || undefined,
              points: q.points || 10,
            }))
          );
        }
      } catch (error) {
        console.error("Error loading attempt detail:", error);
        toast.error("Could not load quiz details");
      }
    }

    setGameState("review");
  };

  const reattemptQuiz = async (attempt: QuizAttempt) => {
    if (attempt.quiz_id) {
      try {
        await lookupQuizByCode(attempt.quiz_id);
        setGameState("join");
      } catch {
        toast.error("Failed to load quiz for reattempt");
      }
    } else {
      setGameState("setup");
      toast.info("Please configure and regenerate the quiz to reattempt");
    }
  };

  // Convert time to seconds based on unit
  const getQuizTimeInSeconds = () => {
    const amount = parseInt(quizTotalTimeAmount, 10);
    if (quizTotalTimeUnit === 'seconds') return amount;
    if (quizTotalTimeUnit === 'minutes') return amount * 60;
    if (quizTotalTimeUnit === 'hours') return amount * 3600;
    return amount * 60;
  };

  const createQuiz = async () => {
    if (!user) {
      toast.error("Please sign in to create quizzes");
      return;
    }
    
    if (!quizTitle || manualQuestions.length === 0) {
      toast.error("Please add a title and at least one question");
      return;
    }

    if (publishToLibrary) {
      if (!libraryInstitution.trim()) {
        toast.error("Library Publishing: Please enter the Institution or Examination Body.");
        return;
      }
      if (!libraryCourseTitle.trim() && !selectedSubject) {
        toast.error("Library Publishing: Please enter the Course Title / Subject.");
        return;
      }
      if (!libraryAcademicSession.trim()) {
        toast.error("Library Publishing: Please enter the Academic Session or Year.");
        return;
      }
      if (!libraryCompilerName.trim()) {
        toast.error("Library Publishing: Please enter the Compiler / Author Name.");
        return;
      }
    }

    setIsLoading(true);
    try {
      const quizCodeGenerated = Math.random().toString(36).substring(2, 8).toUpperCase();
      const totalTimeInSeconds = getQuizTimeInSeconds();
      
      if (quizAvailabilityMode === "scheduled" && quizAvailableFrom && quizAvailableUntil) {
        if (new Date(quizAvailableUntil).getTime() <= new Date(quizAvailableFrom).getTime()) {
          toast.error("Closing date/time must be after opening date/time.");
          setIsLoading(false);
          return;
        }
      }

      const { data: quiz, error: quizError } = await (supabase as any)
        .from("quizzes")
        .insert({
          creator_id: user.id,
          title: quizTitle,
          description: quizDescription,
          subject: selectedSubject || "Mixed",
          topic: selectedTopic,
          difficulty: selectedDifficulty,
          quiz_code: quizCodeGenerated,
          total_questions: manualQuestions.length,
          cash_prize: cashPrize,
          gift_description: giftDescription || null,
          is_ai_generated: false,
          is_timed: quizIsTimed,
          time_per_question: null,
          total_time: quizIsTimed ? totalTimeInSeconds : null,
          allow_calculator: quizAllowCalculator,
          availability_mode: quizAvailabilityMode,
          available_from: quizAvailabilityMode === "scheduled" && quizAvailableFrom ? new Date(quizAvailableFrom).toISOString() : null,
          available_until: quizAvailabilityMode === "scheduled" && quizAvailableUntil ? new Date(quizAvailableUntil).toISOString() : null,
          availability_duration_minutes: quizAvailabilityMode === "duration" ? Math.max(1, parseInt(quizAvailabilityDurationMins, 10) || 60) : null,
          activated_at: quizAvailabilityMode === "duration" ? new Date().toISOString() : null,
        })
        .select()
        .single();

      if (quizError) throw quizError;

      const questionsToInsert = manualQuestions.map((q, idx) => ({
        quiz_id: quiz.id,
        question: q.question,
        options: q.options,
        correct_answer: q.correctAnswer,
        explanation: q.explanation || null,
        points: q.points,
        order_index: idx
      }));

      const { error: questionsError } = await supabase
        .from("quiz_questions")
        .insert(questionsToInsert);

      if (questionsError) throw questionsError;

      // Optional: Publish to Past Question Library
      if (publishToLibrary) {
        setIsPublishingToLibrary(true);
        try {
          let coverImageUrl: string | null = null;
          let coverImagePath: string | null = null;

          // Upload cover image if provided (folder must start with user.id to satisfy book-covers RLS)
          if (libraryCoverImage) {
            const uuid = crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).substring(2);
            const ext = libraryCoverImage.name.split('.').pop()?.toLowerCase() || 'jpg';
            const path = `${user.id}/library-covers/${uuid}.${ext}`;
            const { data: uploadData, error: uploadError } = await supabase.storage
              .from('book-covers')
              .upload(path, libraryCoverImage, { upsert: false, contentType: libraryCoverImage.type });
            if (!uploadError && uploadData) {
              coverImagePath = path;
              const { data: urlData } = supabase.storage.from('book-covers').getPublicUrl(path);
              coverImageUrl = urlData?.publicUrl || null;
            } else if (uploadError) {
              console.warn('Cover image upload failed:', uploadError);
              toast.warning('Cover image could not be uploaded; continuing without cover.');
            }
          }

          // Insert into user_submitted_collections
          const { data: submission, error: submissionError } = await (supabase as any)
            .from('user_submitted_collections')
            .insert({
              submitted_by: user.id,
              institution_name: libraryInstitution.trim() || (libraryCategory === 'national' ? 'National Examination' : 'General / Challenge Arena'),
              faculty: libraryCategory === 'national' ? 'National Examination' : (libraryFaculty.trim() || null),
              programme: libraryProgramme.trim() || null,
              academic_level: libraryAcademicLevel || null,
              exam_period: libraryExamPeriod.trim() || null,
              academic_session: libraryAcademicSession.trim() || new Date().getFullYear().toString(),
              course_code: libraryCourseCode.trim() || null,
              course_title: libraryCourseTitle.trim() || selectedSubject || quizTitle,
              question_formats: ['MCQ'],
              title: quizTitle,
              compiler_name: libraryCompilerName.trim() || user.user_metadata?.full_name || user.email || 'Unknown',
              description: libraryDescription.trim() || quizDescription || null,
              has_answers: true,
              has_marking_scheme: false,
              document_url: null,
              cover_image_url: coverImageUrl,
              cover_image_path: coverImagePath,
              status: 'pending',
              source_quiz_id: quiz.id,
              library_category: libraryCategory,
            })
            .select()
            .single();

          if (submissionError) {
            console.warn('Library submission warning:', submissionError);
            toast.warning('Quiz created! Library submission could not be queued — you can re-submit later.');
          } else {
            // Update quiz record with library submission reference
            await supabase
              .from('quizzes')
              .update({
                publish_to_library: true,
                library_submission_id: submission.id,
                library_category: libraryCategory,
                library_institution: libraryInstitution || null,
                library_faculty: libraryFaculty || null,
                library_programme: libraryProgramme || null,
                library_academic_level: libraryAcademicLevel || null,
                library_exam_period: libraryExamPeriod || null,
                library_academic_session: libraryAcademicSession || null,
                library_course_code: libraryCourseCode || null,
                library_course_title: libraryCourseTitle || null,
                library_compiler_name: libraryCompilerName || null,
                library_description: libraryDescription || null,
                library_cover_image_url: coverImageUrl || null,
              } as any)
              .eq('id', quiz.id);

            toast.success(`Quiz created! Code: ${quizCodeGenerated}. Submitted to library for review 📚`);
            setCreatedQuizSummary(quiz as Quiz);
            setGeneratedQuizCode(quizCodeGenerated);
            setGameState("created-share");
            resetCreateForm();
            return;
          }
        } catch (libError: any) {
          console.warn('Library publishing error (non-fatal):', libError);
          toast.warning('Quiz created! Library publishing encountered an error — please try again later.');
        } finally {
          setIsPublishingToLibrary(false);
        }
      }

      toast.success(`Quiz created! Code: ${quizCodeGenerated}`);
      setCreatedQuizSummary(quiz as Quiz);
      setGeneratedQuizCode(quizCodeGenerated);
      setGameState("created-share");
      resetCreateForm();
    } catch (error: any) {
      console.error("Error creating quiz:", error);
      toast.error(error.message || "Failed to create quiz");
    } finally {
      setIsLoading(false);
    }
  };

  const saveAIQuizAsShareable = async () => {
    if (!user) {
      toast.error("Please sign in to save and share quizzes");
      return;
    }

    setIsLoading(true);
    try {
      const quizCodeGenerated = Math.random().toString(36).substring(2, 8).toUpperCase();
      const totalTimeInSeconds = timerMode === 'timed' ? parseInt(aiQuizTotalTimeMinutes, 10) * 60 : null;
      
      const { data: quiz, error: quizError } = await supabase
        .from("quizzes")
        .insert({
          creator_id: user.id,
          title: `${selectedSubject} Quiz - ${selectedDifficulty}`,
          description: `STEMGEN-generated ${selectedDifficulty} ${selectedSubject}${selectedTopic ? ` - ${selectedTopic}` : ""} quiz`,
          subject: selectedSubject || "Mixed",
          topic: selectedTopic || null,
          difficulty: selectedDifficulty,
          quiz_code: quizCodeGenerated,
          total_questions: questions.length,
          cash_prize: 0,
          gift_description: null,
          is_ai_generated: true,
          is_timed: timerMode === 'timed',
          time_per_question: null,
          total_time: totalTimeInSeconds
        })
        .select()
        .single();

      if (quizError) throw quizError;

      const questionsToInsert = questions.map((q, idx) => ({
        quiz_id: quiz.id,
        question: q.question,
        options: q.options,
        correct_answer: q.correctAnswer,
        explanation: q.explanation || null,
        points: q.points,
        order_index: idx
      }));

      const { error: questionsError } = await supabase
        .from("quiz_questions")
        .insert(questionsToInsert);

      if (questionsError) throw questionsError;

      setGeneratedQuizCode(quizCodeGenerated);
      setCurrentQuizId(quiz.id);
      toast.success(`Quiz saved! Code: ${quizCodeGenerated}`);
    } catch (error: any) {
      console.error("Error saving quiz:", error);
      toast.error(error.message || "Failed to save quiz");
    } finally {
      setIsLoading(false);
    }
  };

  const saveAIQuizToLibrary = async () => {
    if (!user) {
      toast.error("Please sign in to publish quizzes to the library");
      return;
    }
    if (!aiLibraryInstitution.trim()) {
      toast.error("Library Publishing: Please enter the Institution or Examination Body.");
      return;
    }
    if (!aiLibraryAcademicSession.trim()) {
      toast.error("Library Publishing: Please enter the Academic Session or Year.");
      return;
    }
    if (!aiLibraryCompilerName.trim()) {
      toast.error("Library Publishing: Please enter the Compiler / Author Name.");
      return;
    }

    setIsAiPublishingToLibrary(true);
    try {
      // First, save the AI quiz as a shareable quiz record (get a quiz ID)
      const quizCodeGenerated = Math.random().toString(36).substring(2, 8).toUpperCase();
      const totalTimeInSeconds = timerMode === 'timed' ? parseInt(aiQuizTotalTimeMinutes, 10) * 60 : null;

      let targetQuizId = currentQuizId;
      if (!targetQuizId) {
        const { data: quiz, error: quizError } = await supabase
          .from("quizzes")
          .insert({
            creator_id: user.id,
            title: aiLibraryCourseTitle.trim() || `${selectedSubject} Quiz - ${selectedDifficulty}`,
            description: aiLibraryDescription.trim() || `STEMGEN AI-generated ${selectedDifficulty} quiz`,
            subject: selectedSubject || "Mixed",
            topic: selectedTopic || null,
            difficulty: selectedDifficulty,
            quiz_code: quizCodeGenerated,
            total_questions: questions.length,
            cash_prize: 0,
            gift_description: null,
            is_ai_generated: true,
            is_timed: timerMode === 'timed',
            time_per_question: null,
            total_time: totalTimeInSeconds
          })
          .select()
          .single();

        if (quizError) throw quizError;
        targetQuizId = quiz.id;

        const questionsToInsert = questions.map((q, idx) => ({
          quiz_id: quiz.id,
          question: q.question,
          options: q.options,
          correct_answer: q.correctAnswer,
          explanation: q.explanation || null,
          points: q.points,
          order_index: idx
        }));
        await supabase.from("quiz_questions").insert(questionsToInsert);
        setCurrentQuizId(quiz.id);
        setGeneratedQuizCode(quizCodeGenerated);
      }

      // Upload cover image if provided
      let coverImageUrl: string | null = null;
      let coverImagePath: string | null = null;
      if (aiLibraryCoverImage) {
        const uuid = crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).substring(2);
        const ext = aiLibraryCoverImage.name.split('.').pop()?.toLowerCase() || 'jpg';
        const path = `${user.id}/library-covers/${uuid}.${ext}`;
        const { data: uploadData, error: uploadError } = await supabase.storage
          .from('book-covers')
          .upload(path, aiLibraryCoverImage, { upsert: false, contentType: aiLibraryCoverImage.type });
        if (!uploadError && uploadData) {
          coverImagePath = path;
          const { data: urlData } = supabase.storage.from('book-covers').getPublicUrl(path);
          coverImageUrl = urlData?.publicUrl || null;
        } else if (uploadError) {
          console.warn('AI Library cover upload failed:', uploadError);
          toast.warning('Cover image could not be uploaded; continuing without cover.');
        }
      }

      // Insert into user_submitted_collections
      const { data: submission, error: submissionError } = await (supabase as any)
        .from('user_submitted_collections')
        .insert({
          submitted_by: user.id,
          institution_name: aiLibraryInstitution.trim() || (aiLibraryCategory === 'national' ? 'National Examination' : 'General / Challenge Arena'),
          faculty: aiLibraryCategory === 'national' ? 'National Examination' : (aiLibraryFaculty.trim() || null),
          programme: aiLibraryProgramme.trim() || null,
          academic_level: aiLibraryAcademicLevel || null,
          exam_period: aiLibraryExamPeriod.trim() || null,
          academic_session: aiLibraryAcademicSession.trim() || new Date().getFullYear().toString(),
          course_code: aiLibraryCourseCode.trim() || null,
          course_title: aiLibraryCourseTitle.trim() || selectedSubject || 'AI Generated Quiz',
          question_formats: ['MCQ'],
          title: aiLibraryCourseTitle.trim() || `${selectedSubject} Quiz - ${selectedDifficulty}`,
          compiler_name: aiLibraryCompilerName.trim() || user.user_metadata?.full_name || user.email || 'Unknown',
          description: aiLibraryDescription.trim() || null,
          has_answers: true,
          has_marking_scheme: false,
          document_url: null,
          cover_image_url: coverImageUrl,
          cover_image_path: coverImagePath,
          status: 'pending',
          source_quiz_id: targetQuizId,
          library_category: aiLibraryCategory,
        })
        .select()
        .single();

      if (submissionError) {
        console.warn('AI Library submission warning:', submissionError);
        toast.warning('Library submission could not be queued — please try again later.');
      } else {
        // Update quiz with library reference
        await supabase.from('quizzes').update({
          publish_to_library: true,
          library_submission_id: submission.id,
          library_category: aiLibraryCategory,
          library_institution: aiLibraryInstitution || null,
        } as any).eq('id', targetQuizId);

        toast.success('Quiz submitted to the Past Question Library for review! 📚');
        setAiPublishToLibrary(false);
        // Reset AI library form
        setAiLibraryCategory('university');
        setAiLibraryInstitution('');
        setAiLibraryFaculty('');
        setAiLibraryProgramme('');
        setAiLibraryAcademicLevel('');
        setAiLibraryExamPeriod('');
        setAiLibraryAcademicSession('');
        setAiLibraryCourseCode('');
        setAiLibraryCourseTitle('');
        setAiLibraryCompilerName('');
        setAiLibraryDescription('');
        setAiLibraryCoverImage(null);
        if (aiLibraryCoverImagePreview) URL.revokeObjectURL(aiLibraryCoverImagePreview);
        setAiLibraryCoverImagePreview(null);
      }
    } catch (error: any) {
      console.error('AI Library publishing error:', error);
      toast.error(error.message || 'Failed to submit to library');
    } finally {
      setIsAiPublishingToLibrary(false);
    }
  };

  const shareQuiz = async (code: string) => {
    const shareUrl = `${window.location.origin}/stem-challenge-arena?code=${code}`;
    try {
      await navigator.clipboard.writeText(shareUrl);
      toast.success("Quiz link copied to clipboard!");
    } catch {
      toast.error("Failed to copy link");
    }
  };

  const fetchMyCreatedQuizzes = async () => {
    if (!user) return;
    setLoadingMyQuizzes(true);
    try {
      const { data, error } = await (supabase as any).rpc("get_my_created_quizzes");
      if (error) throw error;
      setMyQuizzes(Array.isArray(data) ? data : []);
    } catch (err: any) {
      console.error("Failed loading creator quizzes:", err);
      toast.error(err?.message || "Could not load your created quizzes");
    } finally {
      setLoadingMyQuizzes(false);
    }
  };

  const lookupQuizByCode = async (rawCodeOrId: string) => {
    const clean = rawCodeOrId.trim();
    if (!clean) {
      toast.error("Please enter a quiz code");
      return;
    }

    setIsLoading(true);
    try {
      const { data, error } = await (supabase as any).rpc("get_quiz_for_entry", {
        p_quiz_code: clean,
      });
      if (error) throw error;

      const quizObj = data?.quiz as Quiz | undefined;
      const availabilityObj = data?.availability;
      if (!quizObj) {
        toast.error("Quiz not found");
        return;
      }

      setJoinedQuiz(quizObj);
      setJoinedAvailability(availabilityObj || null);
      setCurrentQuizId(quizObj.id);
      setSelectedSubject(quizObj.subject);
      setSelectedTopic(quizObj.topic || "");
      setActiveQuizAllowCalculator(Boolean(quizObj.allow_calculator));
      setQuizCode(quizObj.quiz_code);

      // Auto-resume an in-progress attempt on refresh if sessionStorage holds the matching attempt token
      if (availabilityObj?.is_open) {
        const savedRaw = sessionStorage.getItem(`ca_active_attempt_${quizObj.quiz_code}`);
        if (savedRaw) {
          try {
            const saved = JSON.parse(savedRaw);
            if (saved?.attemptId && saved?.attemptToken) {
              const { data: resumeData, error: resumeErr } = await (supabase as any).rpc(
                "start_or_resume_quiz_attempt",
                {
                  p_quiz_id: quizObj.id,
                  p_participant_name: saved.participantName || participantFullName || "Participant",
                  p_participant_class: saved.participantClass || null,
                  p_existing_attempt_id: saved.attemptId,
                  p_existing_token: saved.attemptToken,
                }
              );
              if (!resumeErr && resumeData?.attempt && Array.isArray(resumeData.questions)) {
                const formattedQs: Question[] = resumeData.questions.map((q: any) => ({
                  id: q.id,
                  question: q.question,
                  options: q.options || [],
                  correctAnswer: -1, // Never exposed before submission
                  points: q.points || 10,
                }));
                const persistedAns = Array.isArray(resumeData.attempt.user_answers)
                  ? resumeData.attempt.user_answers
                  : [];
                startGame(formattedQs, quizObj, persistedAns, {
                  attemptId: resumeData.attempt.id,
                  attemptToken: resumeData.attempt.attempt_token,
                  expiresAt: resumeData.attempt.expires_at,
                  serverNow: resumeData.attempt.server_now,
                });
                toast.info("Resumed your active quiz attempt & timer.");
                return;
              }
            }
          } catch {
            sessionStorage.removeItem(`ca_active_attempt_${quizObj.quiz_code}`);
          }
        }
      }
    } catch (error: any) {
      console.error("Error loading quiz:", error);
      toast.error(error?.message || "Quiz not found or inaccessible");
    } finally {
      setIsLoading(false);
    }
  };

  const joinQuiz = async () => {
    await lookupQuizByCode(quizCode);
  };

  const startJoinedQuiz = async () => {
    if (!joinedQuiz) return;
    if (joinedAvailability && !joinedAvailability.is_open) {
      toast.error(joinedAvailability.message || "This quiz is currently closed or unavailable.");
      return;
    }

    const cleanName = participantFullName.trim();
    if (!cleanName) {
      toast.error("Please enter your full name before starting the quiz.");
      return;
    }

    setIsLoading(true);
    try {
      const { data: startedData, error: startErr } = await (supabase as any).rpc(
        "start_or_resume_quiz_attempt",
        {
          p_quiz_id: joinedQuiz.id,
          p_participant_name: cleanName,
          p_participant_class: participantClass.trim() || null,
          p_existing_attempt_id: null,
          p_existing_token: null,
        }
      );

      if (startErr) throw startErr;
      const attempt = startedData.attempt;
      const formattedQs: Question[] = (startedData.questions || []).map((q: any) => ({
        id: q.id,
        question: q.question,
        options: q.options || [],
        correctAnswer: -1, // Server retains answer key until submission
        points: q.points || 10,
      }));

      sessionStorage.setItem(
        `ca_active_attempt_${joinedQuiz.quiz_code}`,
        JSON.stringify({
          attemptId: attempt.id,
          attemptToken: attempt.attempt_token,
          participantName: cleanName,
          participantClass: participantClass.trim() || null,
        })
      );

      startGame(formattedQs, joinedQuiz, null, {
        attemptId: attempt.id,
        attemptToken: attempt.attempt_token,
        expiresAt: attempt.expires_at,
        serverNow: attempt.server_now,
      });
    } catch (err: any) {
      console.error("Error starting quiz attempt:", err);
      toast.error(err?.message?.replace(/^QUIZ_UNAVAILABLE:/, "") || "Could not start quiz attempt");
    } finally {
      setIsLoading(false);
    }
  };

  const addManualQuestion = () => {
    if (!currentManualQuestion.question || currentManualQuestion.options.some(o => !o)) {
      toast.error("Please fill in the question and all options");
      return;
    }
    setManualQuestions([...manualQuestions, { ...currentManualQuestion }]);
    setCurrentManualQuestion({
      question: "",
      options: ["", "", "", ""],
      correctAnswer: 0,
      points: 10
    });
    toast.success("Question added!");
  };

  const handleUploadQuestions = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    setIsParsingQuestions(true);
    try {
      const result = await parseAndValidateBulkQuestionsFile(file);
      setBulkParseResult(result);

      if (result.fileErrors.length > 0) {
        toast.error(result.fileErrors[0]);
      } else if (result.validQuestions.length > 0) {
        const imported: Question[] = result.validQuestions.map((q) => ({
          question: q.question,
          options: q.options,
          correctAnswer: q.correctAnswer,
          points: q.points,
          explanation: q.explanation,
        }));
        setManualQuestions((prev) => [...prev, ...imported]);
        if (result.invalidRows.length > 0) {
          toast.warning(
            `Imported ${imported.length} valid question(s); ${result.invalidRows.length} row(s) skipped due to validation errors.`
          );
        } else {
          toast.success(`${imported.length} questions imported from ${file.name}!`);
        }
      } else {
        toast.error("No valid questions found. Check the row validation details below.");
      }
    } catch (error: any) {
      console.error("Upload error:", error);
      toast.error(error?.message || "Failed to parse uploaded questions.");
    } finally {
      setIsParsingQuestions(false);
      event.target.value = "";
    }
  };

  const resetCreateForm = () => {
    setQuizTitle("");
    setQuizDescription("");
    setCashPrize(0);
    setGiftDescription("");
    setManualQuestions([]);
    setBulkParseResult(null);
    setEditingQuestionIdx(null);
    setQuizAllowCalculator(false);
    setQuizAvailabilityMode('always');
    setQuizAvailableFrom('');
    setQuizAvailableUntil('');
    setQuizAvailabilityDurationMins('60');
    setCurrentManualQuestion({
      question: "",
      options: ["", "", "", ""],
      correctAnswer: 0,
      points: 10
    });
    setPublishToLibrary(false);
    setLibraryCategory('university');
    setLibraryInstitution('');
    setLibraryFaculty('');
    setLibraryProgramme('');
    setLibraryAcademicLevel('');
    setLibraryExamPeriod('');
    setLibraryAcademicSession('');
    setLibraryCourseCode('');
    setLibraryCourseTitle('');
    setLibraryCompilerName('');
    setLibraryDescription('');
    setLibraryCoverImage(null);
    if (libraryCoverImagePreview) {
      URL.revokeObjectURL(libraryCoverImagePreview);
    }
    setLibraryCoverImagePreview(null);
  };

  const getPerformanceRank = () => {
    const percentage = (correctAnswers / questions.length) * 100;
    if (percentage >= 90) return { rank: "STEM Master", icon: <Crown className="w-6 h-6" />, color: "text-accent" };
    if (percentage >= 70) return { rank: "STEM Expert", icon: <Star className="w-6 h-6" />, color: "text-primary" };
    if (percentage >= 50) return { rank: "STEM Scholar", icon: <Trophy className="w-6 h-6" />, color: "text-blue-500" };
    return { rank: "STEM Learner", icon: <Zap className="w-6 h-6" />, color: "text-muted-foreground" };
  };

  const currentQuestion = questions[currentQuestionIndex];
  const availableTopics = SUBJECTS.find(s => s.value === selectedSubject)?.topics || [];

  return (
    <div className="min-h-screen bg-background flex flex-col">
      {/* Header */}
      <header className="border-b border-border bg-card">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-4">
              <Button variant="ghost" size="icon" onClick={() => navigate("/dashboard")}>
                <ArrowLeft className="w-5 h-5" />
              </Button>
              <div>
                <h1 className="text-2xl font-bold text-foreground">STEM Challenge Arena</h1>
                <p className="text-sm text-muted-foreground">Test your knowledge and earn rewards</p>
              </div>
            </div>
            {gameState === "playing" && (
              <div className="flex items-center gap-4">
                <div className="flex items-center gap-2 bg-primary/10 px-4 py-2 rounded-lg">
                  <Trophy className="w-5 h-5 text-accent" />
                  <span className="font-bold text-foreground">{score}</span>
                </div>
                {streak > 1 && (
                  <div className="flex items-center gap-2 bg-destructive/10 px-4 py-2 rounded-lg">
                    <Flame className="w-5 h-5 text-destructive" />
                    <span className="font-bold text-foreground">{streak}x</span>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 overflow-y-auto">
        <div className="max-w-4xl mx-auto p-6">
          {/* Menu State */}
          {gameState === "menu" && (
            <div className="space-y-6">
              <PageHeroBanner image={heroChallengeImg} title="Ready to Challenge Yourself?" subtitle="Take AI-generated quizzes, create your own challenges, or join quizzes shared by others!" badge="Win Prizes" />
              <Card className="p-8 text-center bg-gradient-to-br from-primary/10 to-accent/10 border-primary/20">
                <Trophy className="w-16 h-16 mx-auto mb-4 text-primary" />
                <h2 className="text-2xl sm:text-3xl font-bold mb-3 text-foreground">Ready to Challenge Yourself?</h2>
                <p className="text-muted-foreground mb-6 max-w-2xl mx-auto">
                  Take STEMGEN-AI-generated quizzes, create your own challenges, or join quizzes shared by others!
                </p>
                <div className="flex flex-col sm:flex-row flex-wrap gap-3 justify-center">
                  <Button size="lg" className="w-full sm:w-auto" onClick={() => setGameState("setup")}>
                    <Sparkles className="w-5 h-5 mr-2" />
                    STEMGEN-AI Quiz
                  </Button>
                  <Button size="lg" className="w-full sm:w-auto" variant="outline" onClick={() => setGameState("create")}>
                    <Plus className="w-5 h-5 mr-2" />
                    Create Quiz
                  </Button>
                  <Button size="lg" className="w-full sm:w-auto" variant="outline" onClick={() => setGameState("join")}>
                    <Users className="w-5 h-5 mr-2" />
                    Join Quiz
                  </Button>
                  {user && (
                    <Button
                      size="lg"
                      className="w-full sm:w-auto"
                      variant="outline"
                      onClick={() => {
                        void fetchMyCreatedQuizzes();
                        setGameState("my-quizzes");
                      }}
                    >
                      <BarChart3 className="w-5 h-5 mr-2" />
                      My Quizzes & Analytics
                    </Button>
                  )}
                  <Button size="lg" className="w-full sm:w-auto" variant="outline" onClick={() => setGameState("history")}>
                    <History className="w-5 h-5 mr-2" />
                    History
                  </Button>
                  <Button size="lg" className="w-full sm:w-auto" variant="outline" onClick={() => setGameState("flashcards")}>
                    <Layers className="w-5 h-5 mr-2" />
                    Flashcards
                  </Button>
                </div>
              </Card>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <Card className="p-4 cursor-pointer hover:border-primary/50 transition-colors" onClick={() => navigate("/leaderboard")}>
                  <div className="flex items-center gap-3">
                    <div className="w-12 h-12 rounded-full bg-accent/10 flex items-center justify-center">
                      <Trophy className="w-6 h-6 text-accent" />
                    </div>
                    <div>
                      <h4 className="font-semibold text-foreground">Leaderboard</h4>
                      <p className="text-sm text-muted-foreground">See top performers</p>
                    </div>
                  </div>
                </Card>
                <Card className="p-4 cursor-pointer hover:border-primary/50 transition-colors" onClick={() => navigate("/dashboard")}>
                  <div className="flex items-center gap-3">
                    <div className="w-12 h-12 rounded-full bg-primary/10 flex items-center justify-center">
                      <BookOpen className="w-6 h-6 text-primary" />
                    </div>
                    <div>
                      <h4 className="font-semibold text-foreground">Learning Progress</h4>
                      <p className="text-sm text-muted-foreground">Track your growth</p>
                    </div>
                  </div>
                </Card>
              </div>
            </div>
          )}

          {/* Setup State - AI Quiz Configuration */}
          {gameState === "setup" && (
            <div className="space-y-6">
              <Card className="p-6">
                <h3 className="text-xl font-semibold mb-4 flex items-center gap-2">
                  <Sparkles className="w-5 h-5 text-primary" />
                  Configure STEMGEN-AI Quiz
                </h3>

                {/* Mode Selection */}
                <div className="mb-6 p-4 bg-secondary/50 rounded-lg">
                  <Label className="mb-2 block">Quiz Mode</Label>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <label className="flex items-center gap-2 cursor-pointer p-3 rounded-lg border-2 transition-all hover:border-primary/50">
                      <input 
                        type="radio" 
                        checked={!multiSetup && !documentSetup} 
                        onChange={() => { setMultiSetup(false); setDocumentSetup(false); }} 
                        className="w-4 h-4" 
                      />
                      <div>
                        <span className="text-sm font-medium">Single Subject</span>
                        <p className="text-xs text-muted-foreground">Choose from predefined subjects</p>
                      </div>
                    </label>
                    <label className="flex items-center gap-2 cursor-pointer p-3 rounded-lg border-2 transition-all hover:border-primary/50">
                      <input 
                        type="radio" 
                        checked={multiSetup} 
                        onChange={() => { setMultiSetup(true); setDocumentSetup(false); }} 
                        className="w-4 h-4" 
                      />
                      <div>
                        <span className="text-sm font-medium">Multiple Subjects</span>
                        <p className="text-xs text-muted-foreground">Combine multiple topics</p>
                      </div>
                    </label>
                    <label className="flex items-center gap-2 cursor-pointer p-3 rounded-lg border-2 transition-all hover:border-primary/50">
                      <input 
                        type="radio" 
                        checked={documentSetup} 
                        onChange={() => { setDocumentSetup(true); setMultiSetup(false); }} 
                        className="w-4 h-4" 
                      />
                      <div>
                        <span className="text-sm font-medium">From Document</span>
                        <p className="text-xs text-muted-foreground">Upload PDF/slides or paste text</p>
                      </div>
                    </label>
                  </div>
                </div>

                {/* Single Subject Mode */}
                {!multiSetup && !documentSetup ? (
                  <div className="space-y-4">
                    <div>
                      <Label>Subject *</Label>
                      <Select value={selectedSubject} onValueChange={(v) => { setSelectedSubject(v); setSelectedTopic(""); }}>
                        <SelectTrigger>
                          <SelectValue placeholder="Select a subject" />
                        </SelectTrigger>
                        <SelectContent>
                          {SUBJECTS.map(s => (
                            <SelectItem key={s.value} value={s.value}>{s.value}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>

                    {availableTopics.length > 0 && (
                      <div>
                        <Label>Topic (Optional)</Label>
                        <Select value={selectedTopic} onValueChange={setSelectedTopic}>
                          <SelectTrigger>
                            <SelectValue placeholder="Select a topic" />
                          </SelectTrigger>
                          <SelectContent>
                            {availableTopics.map(t => (
                              <SelectItem key={t} value={t}>{t}</SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                    )}

                    <div>
                      <Label>Question Format</Label>
                      <Select value={documentQuestionFormat} onValueChange={(v) => setDocumentQuestionFormat(v as "mcq" | "theory" | "mixed")}>
                        <SelectTrigger className="mt-1">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="mcq">Multiple Choice Questions (MCQ)</SelectItem>
                          <SelectItem value="theory">Theory / Essay Questions (with Model Answers)</SelectItem>
                          <SelectItem value="mixed">Mixed (MCQ + Theory Questions)</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>

                    <div>
                      <Label>Difficulty</Label>
                      <Select value={selectedDifficulty} onValueChange={setSelectedDifficulty}>
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="easy">Easy (10 pts/question)</SelectItem>
                          <SelectItem value="medium">Medium (20 pts/question)</SelectItem>
                          <SelectItem value="hard">Hard (30 pts/question)</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>

                    <div>
                      <Label>Number of Questions</Label>
                      <div className="space-y-2 ">
                        <div className="flex gap-2 ">
                          <input 
                            type="number" 
                            value={customNumberOfQuestions}
                            onChange={(e) => setCustomNumberOfQuestions(Math.max(1, parseInt(e.target.value) || 1))}
                            placeholder="Enter number"
                            className="flex-1 px-3 py-2 border rounded-md border-border bg-secondary/50"
                            min="1"
                            max="100"
                          />
                        </div>
                        <p className="text-xs text-muted-foreground">Or select from presets:</p>
                        <Select value={numberOfQuestions.toString()} onValueChange={(v) => {
                          setNumberOfQuestions(parseInt(v));
                          setCustomNumberOfQuestions(parseInt(v));
                        }}>
                          <SelectTrigger>
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="5">5 Questions</SelectItem>
                            <SelectItem value="10">10 Questions</SelectItem>
                            <SelectItem value="15">15 Questions</SelectItem>
                            <SelectItem value="20">20 Questions</SelectItem>
                            <SelectItem value="30">30 Questions</SelectItem>
                            <SelectItem value="40">40 Questions</SelectItem>
                            <SelectItem value="50">50 Questions</SelectItem>
                             <SelectItem value="60">60 Questions</SelectItem>
                              <SelectItem value="70">70 Questions</SelectItem>
                              <SelectItem value="80">80 Questions</SelectItem>
                              <SelectItem value="90">90 Questions</SelectItem>
                              <SelectItem value="100">100 Questions</SelectItem>
                              <SelectItem value="120">120 Questions</SelectItem>
                              <SelectItem value="130">130 Questions</SelectItem>
                              <SelectItem value="150">150 Questions</SelectItem>
                              <SelectItem value="200">200 Questions</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                    </div>

                    <div className="space-y-3 p-4 bg-secondary/50 rounded-lg">
                      <Label className="font-medium">⏱️ Total Quiz Time</Label>
                      <div className="flex gap-2 items-end">
                        <div className="flex-1">
                          <Label className="text-sm mb-2 block">Minutes</Label>
                          <Select value={aiQuizTotalTimeMinutes} onValueChange={setAiQuizTotalTimeMinutes}>
                            <SelectTrigger>
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="1">1 Minute</SelectItem>
                              <SelectItem value="2">2 Minutes</SelectItem>
                              <SelectItem value="3">3 Minutes</SelectItem>
                              <SelectItem value="5">5 Minutes</SelectItem>
                              <SelectItem value="10">10 Minutes</SelectItem>
                              <SelectItem value="15">15 Minutes</SelectItem>
                              <SelectItem value="20">20 Minutes</SelectItem>
                              <SelectItem value="30">30 Minutes</SelectItem>
                              <SelectItem value="40">40 Minutes</SelectItem>
                              <SelectItem value="50">50 Minutes</SelectItem>
                              <SelectItem value="60">60 Minutes</SelectItem>
                              <SelectItem value="80">80 Minutes</SelectItem>
                              <SelectItem value="100">100 Minutes</SelectItem>
                              <SelectItem value="120">120 Minutes</SelectItem>

                            </SelectContent>
                          </Select>
                        </div>
                      </div>
                      <p className="text-xs text-muted-foreground">Total time for all questions in timed mode</p>
                    </div>

                    {/* Timer Mode Selection */}
                    <div className="space-y-3 p-4 bg-secondary/50 rounded-lg">
                      <Label className="font-medium">Quiz Mode</Label>
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          onClick={() => setTimerMode('timed')}
                          className={`p-3 rounded-lg border-2 text-sm font-medium transition-all ${
                            timerMode === 'timed'
                              ? "border-primary bg-primary/10 text-foreground"
                              : "border-border bg-card text-muted-foreground hover:border-primary/50"
                          }`}
                        >
                          <Clock className="w-4 h-4 mb-1 mx-auto" />
                          <span>Timed</span>
                        </button>
                        <button
                          onClick={() => setTimerMode('untimed')}
                          className={`p-3 rounded-lg border-2 text-sm font-medium transition-all ${
                            timerMode === 'untimed'
                              ? "border-primary bg-primary/10 text-foreground"
                              : "border-border bg-card text-muted-foreground hover:border-primary/50"
                          }`}
                        >
                          <span>Untimed</span>
                        </button>
                      </div>
                      <p className="text-xs text-muted-foreground">
                        {timerMode === 'timed' 
                          ? 'Quiz will auto-submit when time runs out' 
                          : 'Take your time, submit when ready'}
                      </p>
                      <div className="flex items-center justify-between pt-2 border-t border-border/50">
                        <div className="flex items-center gap-2">
                          <Calculator className="w-4 h-4 text-primary" />
                          <span className="text-sm font-medium">Enable On-Screen Calculator</span>
                        </div>
                        <Switch checked={aiAllowCalculator} onCheckedChange={setAiAllowCalculator} />
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-3 mt-6">
                      <Button onClick={() => void generateQuestions(false)} disabled={isLoading || !selectedSubject}>
                        {isLoading ? (
                          <>
                            <div className="w-4 h-4 border-2 border-background border-t-transparent rounded-full animate-spin mr-2" />
                            Generating...
                          </>
                        ) : (
                          <>
                            <Zap className="w-4 h-4 mr-2" />
                            Start Quiz
                          </>
                        )}
                      </Button>
                      <Button
                        variant="secondary"
                        onClick={() => void generateQuestions(true)}
                        disabled={isLoading || !selectedSubject || !user}
                      >
                        <Share2 className="w-4 h-4 mr-2" />
                        Generate & Share Link
                      </Button>
                      <Button variant="outline" onClick={() => setGameState("menu")}>Cancel</Button>
                    </div>
                  </div>
                ) : multiSetup ? (
                  /* Multi-Subject Mode */
                  <div className="space-y-4">
                    <div>
                      <Label>Question Format</Label>
                      <Select value={documentQuestionFormat} onValueChange={(v) => setDocumentQuestionFormat(v as "mcq" | "theory" | "mixed")}>
                        <SelectTrigger className="mt-1">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="mcq">Multiple Choice Questions (MCQ)</SelectItem>
                          <SelectItem value="theory">Theory / Essay Questions (with Model Answers)</SelectItem>
                          <SelectItem value="mixed">Mixed (MCQ + Theory Questions)</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>

                    <div>
                      <Label>Difficulty</Label>
                      <Select value={setupDifficulty} onValueChange={setSetupDifficulty}>
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="easy">Easy (10 pts/question)</SelectItem>
                          <SelectItem value="medium">Medium (20 pts/question)</SelectItem>
                          <SelectItem value="hard">Hard (30 pts/question)</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>

                    {/* Subject Selection */}
                    <div>
                      <Label>Select Subjects to Include *</Label>
                      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-1.5 sm:gap-2 mt-2">
                        {SUBJECTS.map(subject => (
                          <button
                            key={subject.value}
                            onClick={() => {
                              if (selectedSubjectsWithTopics.find(s => s.subject === subject.value)) {
                                removeSubjectFromMultiSetup(subject.value);
                              } else {
                                addSubjectToMultiSetup(subject.value);
                              }
                            }}
                            className={`p-2 sm:p-3 rounded-lg border-2 text-xs sm:text-sm font-medium transition-all min-h-[40px] flex items-center justify-center ${
                              selectedSubjectsWithTopics.find(s => s.subject === subject.value)
                                ? "border-primary bg-primary/10 text-foreground"
                                : "border-border bg-card text-muted-foreground hover:border-primary/50"
                            }`}
                          >
                            {subject.value}
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Selected Subjects Configuration */}
                    {selectedSubjectsWithTopics.length > 0 && (
                      <div className="space-y-4 border-t pt-4">
                        <h4 className="font-semibold text-sm">Configure Selected Subjects</h4>
                        {selectedSubjectsWithTopics.map((selection) => {
                          const subjectData = SUBJECTS.find(s => s.value === selection.subject);
                          return (
                            <Card key={selection.subject} className="p-4 bg-secondary/30">
                              <div className="flex items-start justify-between mb-3">
                                <h5 className="font-medium text-foreground">{selection.subject}</h5>
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  onClick={() => removeSubjectFromMultiSetup(selection.subject)}
                                  className="text-destructive hover:text-destructive"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </Button>
                              </div>

                              {/* Topics Selection */}
                              {subjectData && subjectData.topics.length > 0 && (
                                <div className="mb-3">
                                  <Label className="text-xs">Topics (Optional - leave empty for all)</Label>
                                  <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-1.5 sm:gap-2 mt-2">
                                    {subjectData.topics.map(topic => (
                                      <label key={topic} className="flex items-center gap-2 cursor-pointer text-xs sm:text-sm min-h-[40px] flex-col sm:flex-row justify-center sm:justify-start">
                                        <input
                                          type="checkbox"
                                          checked={selection.topics.includes(topic)}
                                          onChange={() => toggleTopicForSubject(selection.subject, topic)}
                                          className="w-4 h-4"
                                        />
                                        <span className="line-clamp-2">{topic}</span>
                                      </label>
                                    ))}
                                  </div>
                                </div>
                              )}

                              {/* Custom Topic Input */}
                              <div className="mb-3">
                                <Label className="text-xs">Or enter custom topic</Label>
                                <Input
                                  value={selection.customTopic || ""}
                                  onChange={(e) => updateSubjectCustomTopic(selection.subject, e.target.value)}
                                  placeholder="e.g., Quantum Computing"
                                  className="text-sm mt-1"
                                />
                              </div>

                              {/* Questions per Subject */}
                              <div>
                                <Label className="text-xs">Questions for {selection.subject}</Label>
                                <Select value={selection.questionCount.toString()} onValueChange={(v) => updateSubjectQuestionCount(selection.subject, parseInt(v))}>
                                  <SelectTrigger className="text-sm mt-1">
                                    <SelectValue />
                                  </SelectTrigger>
                                  <SelectContent>
                                    {[3, 5, 10, 15, 20].map(num => (
                                      <SelectItem key={num} value={num.toString()}>{num} Questions</SelectItem>
                                    ))}
                                  </SelectContent>
                                </Select>
                              </div>
                            </Card>
                          );
                        })}
                        <div className="text-sm text-muted-foreground bg-primary/5 p-3 rounded">
                          Total questions: {selectedSubjectsWithTopics.reduce((sum, s) => sum + s.questionCount, 0)}
                        </div>
                      </div>
                    )}

                    <div className="space-y-3 p-4 bg-secondary/50 rounded-lg">
                      <Label className="font-medium">⏱️ Total Quiz Time</Label>
                      <div className="flex gap-2 items-end">
                        <div className="flex-1">
                          <Label className="text-sm mb-2 block">Minutes</Label>
                          <Select value={aiQuizTotalTimeMinutes} onValueChange={setAiQuizTotalTimeMinutes}>
                            <SelectTrigger>
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="1">1 Minute</SelectItem>
                              <SelectItem value="2">2 Minutes</SelectItem>
                              <SelectItem value="3">3 Minutes</SelectItem>
                              <SelectItem value="5">5 Minutes</SelectItem>
                              <SelectItem value="10">10 Minutes</SelectItem>
                              <SelectItem value="15">15 Minutes</SelectItem>
                              <SelectItem value="20">20 Minutes</SelectItem>
                              <SelectItem value="30">30 Minutes</SelectItem>
                              <SelectItem value="40">40 Minutes</SelectItem>
                              <SelectItem value="50">50 Minutes</SelectItem>
                              <SelectItem value="60">60 Minutes</SelectItem>
                              <SelectItem value="80">80 Minutes</SelectItem>
                              <SelectItem value="100">100 Minutes</SelectItem>
                              <SelectItem value="120">120 Minutes</SelectItem>
                            </SelectContent>
                          </Select>
                        </div>
                      </div>
                      <p className="text-xs text-muted-foreground">Total time for all questions in timed mode</p>
                    </div>

                    {/* Timer Mode Selection */}
                    <div className="space-y-3 p-4 bg-secondary/50 rounded-lg">
                      <Label className="font-medium">Quiz Mode</Label>
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          onClick={() => setTimerMode('timed')}
                          className={`p-3 rounded-lg border-2 text-sm font-medium transition-all ${
                            timerMode === 'timed'
                              ? "border-primary bg-primary/10 text-foreground"
                              : "border-border bg-card text-muted-foreground hover:border-primary/50"
                          }`}
                        >
                          <Clock className="w-4 h-4 mb-1 mx-auto" />
                          <span>Timed</span>
                        </button>
                        <button
                          onClick={() => setTimerMode('untimed')}
                          className={`p-3 rounded-lg border-2 text-sm font-medium transition-all ${
                            timerMode === 'untimed'
                              ? "border-primary bg-primary/10 text-foreground"
                              : "border-border bg-card text-muted-foreground hover:border-primary/50"
                          }`}
                        >
                          <span>Untimed</span>
                        </button>
                      </div>
                      <p className="text-xs text-muted-foreground">
                        {timerMode === 'timed' 
                          ? 'Quiz will auto-submit when time runs out' 
                          : 'Take your time, submit when ready'}
                      </p>
                      <div className="flex items-center justify-between pt-2 border-t border-border/50">
                        <div className="flex items-center gap-2">
                          <Calculator className="w-4 h-4 text-primary" />
                          <span className="text-sm font-medium">Enable On-Screen Calculator</span>
                        </div>
                        <Switch checked={aiAllowCalculator} onCheckedChange={setAiAllowCalculator} />
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-3 mt-6">
                      <Button 
                        onClick={() => void generateMultiSubjectQuestions(false)} 
                        disabled={isLoading || selectedSubjectsWithTopics.length === 0}
                      >
                        {isLoading ? (
                          <>
                            <div className="w-4 h-4 border-2 border-background border-t-transparent rounded-full animate-spin mr-2" />
                            Generating...
                          </>
                        ) : (
                          <>
                            <Zap className="w-4 h-4 mr-2" />
                            Start Quiz
                          </>
                        )}
                      </Button>
                      <Button
                        variant="secondary"
                        onClick={() => void generateMultiSubjectQuestions(true)}
                        disabled={isLoading || selectedSubjectsWithTopics.length === 0 || !user}
                      >
                        <Share2 className="w-4 h-4 mr-2" />
                        Generate & Share Link
                      </Button>
                      <Button variant="outline" onClick={() => setGameState("menu")}>Cancel</Button>
                    </div>
                  </div>
                ) : documentSetup ? (
                  /* Document-Based Mode */
                  <div className="space-y-4">
                    <Tabs value={documentSource} onValueChange={(v) => setDocumentSource(v as "upload" | "paste")}>
                      <TabsList className="mb-4">
                        <TabsTrigger value="upload">Upload File</TabsTrigger>
                        <TabsTrigger value="paste">Paste Text</TabsTrigger>
                      </TabsList>

                      <TabsContent value="upload" className="space-y-4">
                        <div>
                          <Label>Upload Document (PDF, DOCX, PPTX, XLSX, CSV, TXT)</Label>
                          <Input 
                            type="file" 
                            accept=".pdf,.pptx,.docx,.xlsx,.xls,.csv,.txt,.md" 
                            onChange={(e) => setQuizFile(e.target.files?.[0] || null)} 
                            className="mt-1"
                          />
                          <p className="text-xs text-muted-foreground mt-1">
                            Text is extracted directly from uploaded PDFs (including scanned PDF OCR) so questions stay grounded in your document.
                          </p>
                          {quizFile && (
                            <p className="text-sm text-muted-foreground mt-2">
                              Selected: {quizFile.name} ({(quizFile.size / 1024 / 1024).toFixed(2)} MB)
                            </p>
                          )}
                        </div>
                      </TabsContent>

                      <TabsContent value="paste" className="space-y-4">
                        <div>
                          <Label>Paste Document Text</Label>
                          <Textarea
                            value={quizDocText}
                            onChange={(e) => setQuizDocText(e.target.value)}
                            placeholder="Paste your document text here..."
                            className="min-h-[200px] mt-1"
                          />
                        </div>
                      </TabsContent>
                    </Tabs>

                    <div>
                      <Label>Question Format</Label>
                      <Select value={documentQuestionFormat} onValueChange={(v) => setDocumentQuestionFormat(v as "mcq" | "theory" | "mixed")}>
                        <SelectTrigger className="mt-1">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="mcq">Multiple Choice Questions (MCQ)</SelectItem>
                          <SelectItem value="theory">Theory / Essay Questions (with Model Answers)</SelectItem>
                          <SelectItem value="mixed">Mixed (MCQ + Theory Questions)</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>

                    <div>
                      <Label>Difficulty</Label>
                      <Select value={selectedDifficulty} onValueChange={setSelectedDifficulty}>
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="easy">Easy (10 pts/question)</SelectItem>
                          <SelectItem value="medium">Medium (20 pts/question)</SelectItem>
                          <SelectItem value="hard">Hard (30 pts/question)</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>

                    <div>
                      <Label>Number of Questions</Label>
                      <div className="space-y-2">
                        <div className="flex gap-2">
                          <input 
                            type="number" 
                            value={customNumberOfQuestions}
                            onChange={(e) => setCustomNumberOfQuestions(Math.max(1, parseInt(e.target.value) || 1))}
                            placeholder="Enter number"
                            className="flex-1 px-3 py-2 border rounded-md border-border bg-secondary/50"
                            min="1"
                            max="100"
                          />
                        </div>
                        <p className="text-xs text-muted-foreground">Or select from presets:</p>
                        <Select value={numberOfQuestions.toString()} onValueChange={(v) => {
                          setNumberOfQuestions(parseInt(v));
                          setCustomNumberOfQuestions(parseInt(v));
                        }}>
                          <SelectTrigger>
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="5">5 Questions</SelectItem>
                            <SelectItem value="10">10 Questions</SelectItem>
                            <SelectItem value="15">15 Questions</SelectItem>
                            <SelectItem value="20">20 Questions</SelectItem>
                            <SelectItem value="30">30 Questions</SelectItem>
                            <SelectItem value="40">40 Questions</SelectItem>
                            <SelectItem value="50">50 Questions</SelectItem>
                             <SelectItem value="60">60 Questions</SelectItem>
                              <SelectItem value="70">70 Questions</SelectItem>
                              <SelectItem value="80">80 Questions</SelectItem>
                              <SelectItem value="90">90 Questions</SelectItem>
                              <SelectItem value="100">100 Questions</SelectItem>
                              <SelectItem value="120">120 Questions</SelectItem>
                              <SelectItem value="130">130 Questions</SelectItem>
                              <SelectItem value="150">150 Questions</SelectItem>
                              <SelectItem value="200">200 Questions</SelectItem>
                              
                          </SelectContent>
                        </Select>
                      </div>
                    </div>

                    <div className="space-y-3 p-4 bg-secondary/50 rounded-lg">
                      <Label className="font-medium">⏱️ Total Quiz Time</Label>
                      <div className="flex gap-2 items-end">
                        <div className="flex-1">
                          <Label className="text-sm mb-2 block">Minutes</Label>
                          <Select value={aiQuizTotalTimeMinutes} onValueChange={setAiQuizTotalTimeMinutes}>
                            <SelectTrigger>
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="1">1 Minute</SelectItem>
                              <SelectItem value="2">2 Minutes</SelectItem>
                              <SelectItem value="3">3 Minutes</SelectItem>
                              <SelectItem value="5">5 Minutes</SelectItem>
                              <SelectItem value="10">10 Minutes</SelectItem>
                              <SelectItem value="15">15 Minutes</SelectItem>
                              <SelectItem value="20">20 Minutes</SelectItem>
                              <SelectItem value="30">30 Minutes</SelectItem>
                              <SelectItem value="40">40 Minutes</SelectItem>
                              <SelectItem value="50">50 Minutes</SelectItem>
                              <SelectItem value="60">60 Minutes</SelectItem>
                              <SelectItem value="80">80 Minutes</SelectItem>
                              <SelectItem value="100">100 Minutes</SelectItem>
                              <SelectItem value="120">120 Minutes</SelectItem>
                            </SelectContent>
                          </Select>
                        </div>
                      </div>
                      <p className="text-xs text-muted-foreground">Total time for all questions in timed mode</p>
                    </div>

                    {/* Timer Mode Selection */}
                    <div className="space-y-3 p-4 bg-secondary/50 rounded-lg">
                      <Label className="font-medium">Quiz Mode</Label>
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          onClick={() => setTimerMode('timed')}
                          className={`p-3 rounded-lg border-2 text-sm font-medium transition-all ${
                            timerMode === 'timed'
                              ? "border-primary bg-primary/10 text-foreground"
                              : "border-border bg-card text-muted-foreground hover:border-primary/50"
                          }`}
                        >
                          <Clock className="w-4 h-4 mb-1 mx-auto" />
                          <span>Timed</span>
                        </button>
                        <button
                          onClick={() => setTimerMode('untimed')}
                          className={`p-3 rounded-lg border-2 text-sm font-medium transition-all ${
                            timerMode === 'untimed'
                              ? "border-primary bg-primary/10 text-foreground"
                              : "border-border bg-card text-muted-foreground hover:border-primary/50"
                          }`}
                        >
                          <span>Untimed</span>
                        </button>
                      </div>
                      <p className="text-xs text-muted-foreground">
                        {timerMode === 'timed' 
                          ? 'Quiz will auto-submit when time runs out' 
                          : 'Take your time, submit when ready'}
                      </p>
                      <div className="flex items-center justify-between pt-2 border-t border-border/50">
                        <div className="flex items-center gap-2">
                          <Calculator className="w-4 h-4 text-primary" />
                          <span className="text-sm font-medium">Enable On-Screen Calculator</span>
                        </div>
                        <Switch checked={aiAllowCalculator} onCheckedChange={setAiAllowCalculator} />
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-3 mt-6">
                      <Button 
                        onClick={() => void generateDocumentQuestions(false)} 
                        disabled={isLoading || (documentSource === "upload" && !quizFile) || (documentSource === "paste" && !quizDocText.trim())}
                      >
                        {isLoading ? (
                          <>
                            <div className="w-4 h-4 border-2 border-background border-t-transparent rounded-full animate-spin mr-2" />
                            Generating...
                          </>
                        ) : (
                          <>
                            <Upload className="w-4 h-4 mr-2" />
                            Generate Quiz
                          </>
                        )}
                      </Button>
                      <Button
                        variant="secondary"
                        onClick={() => void generateDocumentQuestions(true)}
                        disabled={isLoading || !user || (documentSource === "upload" && !quizFile) || (documentSource === "paste" && !quizDocText.trim())}
                      >
                        <Share2 className="w-4 h-4 mr-2" />
                        Generate & Share Link
                      </Button>
                      <Button variant="outline" onClick={() => setGameState("menu")}>Cancel</Button>
                    </div>
                  </div>
                ) : null}
              </Card>
            </div>
          )}

          {/* Create Quiz State */}
          {gameState === "create" && (
            <div className="space-y-6">
              <Card className="p-6">
                <h3 className="text-xl font-semibold mb-4 flex items-center gap-2">
                  <Plus className="w-5 h-5 text-primary" />
                  Create Custom Quiz
                </h3>
                
                <Tabs defaultValue="details">
                  <TabsList className="mb-4">
                    <TabsTrigger value="details">Quiz Details</TabsTrigger>
                    <TabsTrigger value="questions">Questions ({manualQuestions.length})</TabsTrigger>
                    <TabsTrigger value="prizes">Prizes</TabsTrigger>
                  </TabsList>

                  <TabsContent value="details" className="space-y-4">
                    <div>
                      <Label>Quiz Title *</Label>
                      <Input value={quizTitle} onChange={(e) => setQuizTitle(e.target.value)} placeholder="Enter quiz title" />
                    </div>
                    <div>
                      <Label>Description</Label>
                      <Textarea value={quizDescription} onChange={(e) => setQuizDescription(e.target.value)} placeholder="Describe your quiz" />
                    </div>
                    <div className="grid grid-cols-2 gap-4">
                      <div>
                        <Label>Subject</Label>
                        <Select value={selectedSubject} onValueChange={setSelectedSubject}>
                          <SelectTrigger>
                            <SelectValue placeholder="Select subject" />
                          </SelectTrigger>
                          <SelectContent>
                            {SUBJECTS.map(s => (
                              <SelectItem key={s.value} value={s.value}>{s.value}</SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                      <div>
                        <Label>Difficulty</Label>
                        <Select value={selectedDifficulty} onValueChange={setSelectedDifficulty}>
                          <SelectTrigger>
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="easy">Easy</SelectItem>
                            <SelectItem value="medium">Medium</SelectItem>
                            <SelectItem value="hard">Hard</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                    </div>

                    {/* Timing Settings */}
                    <div className="border-t pt-4 mt-4">
                      <div className="flex items-center gap-3 mb-4">
                        <input
                          type="checkbox"
                          id="quizTimed"
                          checked={quizIsTimed}
                          onChange={(e) => setQuizIsTimed(e.target.checked)}
                          className="w-4 h-4 cursor-pointer"
                        />
                        <Label htmlFor="quizTimed" className="cursor-pointer font-medium">
                          ⏱️ Enable Timed Mode
                        </Label>
                      </div>
                      
                      {quizIsTimed && (
                        <div className="flex gap-4 items-end">
                          <div className="flex-1">
                            <Label>Quiz Duration</Label>
                            <Input 
                              type="number" 
                              value={quizTotalTimeAmount} 
                              onChange={(e) => setQuizTotalTimeAmount(e.target.value)}
                              min="1"
                              max="3600"
                              step="1"
                            />
                          </div>
                          <div className="flex-1">
                            <Label>Unit</Label>
                            <Select value={quizTotalTimeUnit} onValueChange={(e) => setQuizTotalTimeUnit(e as 'seconds' | 'minutes' | 'hours')}>
                              <SelectTrigger>
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                <SelectItem value="seconds">Seconds</SelectItem>
                                <SelectItem value="minutes">Minutes</SelectItem>
                                <SelectItem value="hours">Hours</SelectItem>
                              </SelectContent>
                            </Select>
                          </div>
                        </div>
                      )}
                      
                      {!quizIsTimed && (
                        <div className="p-3 bg-blue-500/10 border border-blue-500/30 rounded-lg text-sm text-blue-600 dark:text-blue-400">
                          ✓ No time limits - participants answer at their own pace
                        </div>
                      )}
                    </div>

                    {/* Availability Controls & Optional Calculator */}
                    <div className="border-t pt-4 mt-4 space-y-4">
                      <div className="flex items-center justify-between gap-4 p-3 rounded-lg bg-secondary/40 border border-border/60">
                        <div>
                          <p className="text-sm font-medium flex items-center gap-2">
                            <Calculator className="w-4 h-4 text-primary" />
                            Allow On-Screen Calculator
                          </p>
                          <p className="text-xs text-muted-foreground">
                            Optional safe calculator for participants during quiz attempts (disabled by default).
                          </p>
                        </div>
                        <Switch checked={quizAllowCalculator} onCheckedChange={setQuizAllowCalculator} />
                      </div>

                      <div className="space-y-3 p-3 rounded-lg bg-secondary/40 border border-border/60">
                        <Label className="text-sm font-medium flex items-center gap-2">
                          <Calendar className="w-4 h-4 text-primary" />
                          Quiz Availability Window
                        </Label>
                        <Select
                          value={quizAvailabilityMode}
                          onValueChange={(v: 'always' | 'scheduled' | 'duration') => setQuizAvailabilityMode(v)}
                        >
                          <SelectTrigger>
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="always">Always Available (until manually closed)</SelectItem>
                            <SelectItem value="scheduled">Scheduled Date & Time Window</SelectItem>
                            <SelectItem value="duration">Active for Fixed Duration (Minutes)</SelectItem>
                          </SelectContent>
                        </Select>

                        {quizAvailabilityMode === 'scheduled' && (
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                            <div>
                              <Label className="text-xs">Opens At</Label>
                              <Input
                                type="datetime-local"
                                value={quizAvailableFrom}
                                onChange={(e) => setQuizAvailableFrom(e.target.value)}
                                className="mt-1"
                              />
                            </div>
                            <div>
                              <Label className="text-xs">Closes At</Label>
                              <Input
                                type="datetime-local"
                                value={quizAvailableUntil}
                                onChange={(e) => setQuizAvailableUntil(e.target.value)}
                                className="mt-1"
                              />
                            </div>
                          </div>
                        )}

                        {quizAvailabilityMode === 'duration' && (
                          <div className="pt-1">
                            <Label className="text-xs">Keep Quiz Open For (Minutes)</Label>
                            <Input
                              type="number"
                              min={1}
                              value={quizAvailabilityDurationMins}
                              onChange={(e) => setQuizAvailabilityDurationMins(e.target.value)}
                              className="mt-1 max-w-xs"
                            />
                          </div>
                        )}
                      </div>
                    </div>
                  </TabsContent>

                  <TabsContent value="questions" className="space-y-4">
                    <Card className="p-4 bg-secondary/50 space-y-3">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                        <h4 className="font-medium">Bulk Upload Questions (CSV or Excel)</h4>
                        <div className="flex flex-wrap gap-2">
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => triggerCsvTemplateDownload()}
                          >
                            <Download className="w-3.5 h-3.5 mr-1.5" />
                            CSV Template
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="secondary"
                            onClick={() => triggerXlsxTemplateDownload()}
                          >
                            <FileSpreadsheet className="w-3.5 h-3.5 mr-1.5" />
                            Excel (.xlsx) Template
                          </Button>
                        </div>
                      </div>
                      <div className="space-y-2">
                        <Input
                          type="file"
                          accept=".csv,.xlsx,.xls"
                          onChange={(e: ChangeEvent<HTMLInputElement>) => handleUploadQuestions(e)}
                        />
                        <p className="text-xs text-muted-foreground">
                          Download either template above, fill your questions in the <strong>Questions</strong> sheet (headers: <code>question_number, question_type, question_text, option_a..option_e, correct_answer, explanation, marks, topic</code>), then upload here.
                        </p>
                        {isParsingQuestions && <p className="text-sm text-primary">Validating and importing questions...</p>}
                      </div>

                      {bulkParseResult && (bulkParseResult.fileErrors.length > 0 || bulkParseResult.invalidRows.length > 0) && (
                        <div className="p-3 rounded-lg bg-destructive/10 border border-destructive/30 space-y-2 text-xs">
                          <p className="font-semibold text-destructive flex items-center gap-1.5">
                            <AlertCircle className="w-4 h-4" />
                            Import Validation Issues ({bulkParseResult.invalidRows.length} invalid row(s))
                          </p>
                          {bulkParseResult.fileErrors.map((err, i) => (
                            <p key={i} className="text-destructive">{err}</p>
                          ))}
                          {bulkParseResult.invalidRows.slice(0, 8).map((row) => (
                            <div key={row.rowNumber} className="bg-background/70 p-2 rounded border border-destructive/20">
                              <span className="font-semibold">Row {row.rowNumber}:</span> {row.questionPreview} —{" "}
                              <span className="text-destructive">{row.errors.join(" ")}</span>
                            </div>
                          ))}
                        </div>
                      )}
                    </Card>
                    <Card className="p-4 bg-secondary/50">
                      <h4 className="font-medium mb-3">Add Question</h4>
                      <div className="space-y-3">
                        <div>
                          <Label>Question *</Label>
                          <Textarea 
                            value={currentManualQuestion.question} 
                            onChange={(e) => setCurrentManualQuestion({...currentManualQuestion, question: e.target.value})}
                            placeholder="Enter your question"
                          />
                        </div>
                        <RadioGroup 
                          value={currentManualQuestion.correctAnswer.toString()} 
                          onValueChange={(val) => setCurrentManualQuestion({...currentManualQuestion, correctAnswer: parseInt(val)})}
                        >
                          {currentManualQuestion.options.map((opt, idx) => (
                            <div key={idx} className="flex items-center gap-2">
                              <RadioGroupItem
                                value={idx.toString()}
                                id={`manual-option-${idx}`}
                              />
                              <Input
                                value={opt}
                                onChange={(e) => {
                                  const newOpts = [...currentManualQuestion.options];
                                  newOpts[idx] = e.target.value;
                                  setCurrentManualQuestion({...currentManualQuestion, options: newOpts});
                                }}
                                placeholder={`Option ${idx + 1}`}
                                className="flex-1"
                              />
                              <Label htmlFor={`manual-option-${idx}`} className="text-xs text-muted-foreground whitespace-nowrap">
                                {currentManualQuestion.correctAnswer === idx ? "✓ Correct" : "Mark correct"}
                              </Label>
                            </div>
                          ))}
                        </RadioGroup>
                        <div className="flex items-center gap-4">
                          <div>
                            <Label>Points</Label>
                            <Input
                              type="number"
                              value={currentManualQuestion.points}
                              onChange={(e) => setCurrentManualQuestion({...currentManualQuestion, points: parseInt(e.target.value) || 10})}
                              className="w-24"
                            />
                          </div>
                          <Button onClick={addManualQuestion} className="mt-5">
                            <Plus className="w-4 h-4 mr-2" />
                            Add Question
                          </Button>
                        </div>
                      </div>
                    </Card>

                    {manualQuestions.length > 0 && (
                      <div className="space-y-2">
                        <h4 className="font-medium">Questions Preview ({manualQuestions.length})</h4>
                        {manualQuestions.map((q, idx) => (
                          <Card key={idx} className="p-3 space-y-2">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-sm font-medium flex-1">
                                {idx + 1}. {q.question}
                              </span>
                              <div className="flex items-center gap-1.5 shrink-0">
                                <Badge variant="secondary">{q.points} pts</Badge>
                                <Button
                                  type="button"
                                  size="icon"
                                  variant="ghost"
                                  className="h-7 w-7"
                                  onClick={() => setEditingQuestionIdx(editingQuestionIdx === idx ? null : idx)}
                                  title="Edit question"
                                >
                                  <Edit3 className="w-3.5 h-3.5" />
                                </Button>
                                <Button
                                  type="button"
                                  size="icon"
                                  variant="ghost"
                                  className="h-7 w-7 text-destructive"
                                  onClick={() =>
                                    setManualQuestions((prev) => prev.filter((_, qIdx) => qIdx !== idx))
                                  }
                                  title="Remove question"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </Button>
                              </div>
                            </div>
                            {editingQuestionIdx === idx && (
                              <div className="pt-2 border-t border-border space-y-2">
                                <Input
                                  value={q.question}
                                  onChange={(e) => {
                                    const copy = [...manualQuestions];
                                    copy[idx] = { ...copy[idx], question: e.target.value };
                                    setManualQuestions(copy);
                                  }}
                                />
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                  {q.options.map((opt, optIdx) => (
                                    <div key={optIdx} className="flex items-center gap-1.5">
                                      <Input
                                        value={opt}
                                        onChange={(e) => {
                                          const copy = [...manualQuestions];
                                          const opts = [...copy[idx].options];
                                          opts[optIdx] = e.target.value;
                                          copy[idx] = { ...copy[idx], options: opts };
                                          setManualQuestions(copy);
                                        }}
                                        className="text-xs"
                                      />
                                      <Button
                                        type="button"
                                        size="sm"
                                        variant={q.correctAnswer === optIdx ? "default" : "outline"}
                                        className="text-[11px] h-8 px-2"
                                        onClick={() => {
                                          const copy = [...manualQuestions];
                                          copy[idx] = { ...copy[idx], correctAnswer: optIdx };
                                          setManualQuestions(copy);
                                        }}
                                      >
                                        {String.fromCharCode(65 + optIdx)}
                                      </Button>
                                    </div>
                                  ))}
                                </div>
                              </div>
                            )}
                          </Card>
                        ))}
                      </div>
                    )}
                  </TabsContent>

                  <TabsContent value="prizes" className="space-y-4">
                    <div>
                      <Label className="flex items-center gap-2">
                        <DollarSign className="w-4 h-4" />
                        Cash Prize (Optional)
                      </Label>
                      <Input
                        type="number"
                        value={cashPrize}
                        onChange={(e) => setCashPrize(parseFloat(e.target.value) || 0)}
                        placeholder="0.00"
                      />
                    </div>
                    <div>
                      <Label className="flex items-center gap-2">
                        <Gift className="w-4 h-4" />
                        Gift Description (Optional)
                      </Label>
                      <Textarea
                        value={giftDescription}
                        onChange={(e) => setGiftDescription(e.target.value)}
                        placeholder="Describe the gift/prize for winners"
                      />
                    </div>
                  </TabsContent>
                </Tabs>

                {/* Optional: Publish to Past Question Library */}
                <Card className="p-5 mt-6 glass-card border-border/60 space-y-4">
                  <div className="flex items-center justify-between gap-4">
                    <div className="flex items-center gap-2.5">
                      <BookOpen className="w-4 h-4 text-primary shrink-0" />
                      <div>
                        <h3 className="font-semibold text-sm text-foreground">
                          Add this quiz to the Past Question Library (Optional)
                        </h3>
                        <p className="text-xs text-muted-foreground">
                          Catalog this quiz in the STEM Genius Past Question Library so students can discover and practice it.
                        </p>
                      </div>
                    </div>
                    <Switch checked={publishToLibrary} onCheckedChange={setPublishToLibrary} />
                  </div>

                  {publishToLibrary && (
                    <div className="space-y-4 pt-3 border-t border-border/40">
                      <div>
                        <Label className="text-xs font-semibold text-muted-foreground">Library Category *</Label>
                        <Select value={libraryCategory} onValueChange={(v: 'national' | 'university' | 'general') => setLibraryCategory(v)}>
                          <SelectTrigger className="mt-1 bg-secondary/40 text-xs">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="university">University & Tertiary Exams</SelectItem>
                            <SelectItem value="national">National Exams (WAEC / JAMB / NECO / Post-UTME)</SelectItem>
                            <SelectItem value="general">General Academic / Secondary / Other</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <Label className="text-xs font-semibold text-muted-foreground">
                            {libraryCategory === 'national' ? 'Examination Body *' : 'Institution / University *'}
                          </Label>
                          <Input
                            className="mt-1 bg-secondary/40 text-xs"
                            placeholder={libraryCategory === 'national' ? 'e.g. WAEC (WASSCE), JAMB (UTME)' : 'e.g. University of Lagos (UNILAG)'}
                            value={libraryInstitution}
                            onChange={(e) => setLibraryInstitution(e.target.value)}
                          />
                        </div>
                        <div>
                          <Label className="text-xs font-semibold text-muted-foreground">Faculty</Label>
                          <Input
                            className="mt-1 bg-secondary/40 text-xs"
                            placeholder="e.g. Faculty of Science"
                            value={libraryFaculty}
                            onChange={(e) => setLibraryFaculty(e.target.value)}
                          />
                        </div>
                        <div>
                          <Label className="text-xs font-semibold text-muted-foreground">Department / Programme</Label>
                          <Input
                            className="mt-1 bg-secondary/40 text-xs"
                            placeholder="e.g. Medicine and Surgery, Computer Science"
                            value={libraryProgramme}
                            onChange={(e) => setLibraryProgramme(e.target.value)}
                          />
                        </div>
                        <div>
                          <Label className="text-xs font-semibold text-muted-foreground">Academic Level</Label>
                          <Select value={libraryAcademicLevel} onValueChange={setLibraryAcademicLevel}>
                            <SelectTrigger className="mt-1 bg-secondary/40 text-xs">
                              <SelectValue placeholder="Select level" />
                            </SelectTrigger>
                            <SelectContent>
                              {["100L", "200L", "300L", "400L", "500L", "600L", "Secondary / Pre-Degree", "Postgraduate", "Other"].map((l) => (
                                <SelectItem key={l} value={l}>{l}</SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>
                        <div>
                          <Label className="text-xs font-semibold text-muted-foreground">Course Code</Label>
                          <Input
                            className="mt-1 bg-secondary/40 text-xs"
                            placeholder="e.g. BCH 201 or Paper 1"
                            value={libraryCourseCode}
                            onChange={(e) => setLibraryCourseCode(e.target.value)}
                          />
                        </div>
                        <div>
                          <Label className="text-xs font-semibold text-muted-foreground">Course Title / Subject *</Label>
                          <Input
                            className="mt-1 bg-secondary/40 text-xs"
                            placeholder={selectedSubject || "e.g. Biochemistry, Physics"}
                            value={libraryCourseTitle}
                            onChange={(e) => setLibraryCourseTitle(e.target.value)}
                          />
                        </div>
                        <div>
                          <Label className="text-xs font-semibold text-muted-foreground">Academic Session / Year *</Label>
                          <Input
                            className="mt-1 bg-secondary/40 text-xs"
                            placeholder="e.g. 2024/2025 or 2024"
                            value={libraryAcademicSession}
                            onChange={(e) => setLibraryAcademicSession(e.target.value)}
                          />
                        </div>
                        <div>
                          <Label className="text-xs font-semibold text-muted-foreground">Examination Period / Type</Label>
                          <Input
                            className="mt-1 bg-secondary/40 text-xs"
                            placeholder="e.g. First Semester, Block 1, Objective"
                            value={libraryExamPeriod}
                            onChange={(e) => setLibraryExamPeriod(e.target.value)}
                          />
                        </div>
                        <div className="sm:col-span-2">
                          <Label className="text-xs font-semibold text-muted-foreground">Compiler / Publisher Name *</Label>
                          <Input
                            className="mt-1 bg-secondary/40 text-xs"
                            placeholder="Your name or academic organization"
                            value={libraryCompilerName}
                            onChange={(e) => setLibraryCompilerName(e.target.value)}
                          />
                        </div>
                        <div className="sm:col-span-2">
                          <Label className="text-xs font-semibold text-muted-foreground">Library Description (Optional)</Label>
                          <Textarea
                            className="mt-1 bg-secondary/40 text-xs"
                            placeholder="Describe the scope, topics covered, and exam context..."
                            value={libraryDescription}
                            onChange={(e) => setLibraryDescription(e.target.value)}
                            rows={2}
                          />
                        </div>
                      </div>

                      {/* Book Cover Image (Optional) */}
                      <div>
                        <Label className="text-xs font-semibold text-muted-foreground">Book Cover Image (Optional)</Label>
                        <div className="mt-1.5 flex items-start gap-3">
                          {libraryCoverImagePreview && (
                            <div className="relative shrink-0">
                              <img
                                src={libraryCoverImagePreview}
                                alt="Cover preview"
                                className="w-16 h-24 object-cover rounded-lg border border-border/60"
                              />
                              <button
                                type="button"
                                onClick={() => {
                                  if (libraryCoverImagePreview) URL.revokeObjectURL(libraryCoverImagePreview);
                                  setLibraryCoverImage(null);
                                  setLibraryCoverImagePreview(null);
                                }}
                                className="absolute -top-1.5 -right-1.5 bg-destructive text-destructive-foreground rounded-full w-5 h-5 flex items-center justify-center text-xs font-bold shadow"
                                title="Remove cover image"
                              >
                                ×
                              </button>
                            </div>
                          )}
                          <label className="flex-1 cursor-pointer border-2 border-dashed border-border/60 rounded-lg p-3 text-center hover:border-primary/50 transition-colors">
                            <Upload className="w-4 h-4 mx-auto mb-1 text-muted-foreground" />
                            <span className="text-xs text-muted-foreground block">
                              {libraryCoverImage ? `Replace: ${libraryCoverImage.name}` : 'Click to upload cover image (JPG, PNG, WebP · max 5 MB)'}
                            </span>
                            <input
                              type="file"
                              accept="image/jpeg,image/png,image/webp"
                              className="hidden"
                              onChange={(e) => {
                                const f = e.target.files?.[0];
                                if (!f) return;
                                if (!['image/jpeg', 'image/png', 'image/webp'].includes(f.type)) {
                                  toast.error('Please upload a JPG, PNG, or WebP image');
                                  return;
                                }
                                if (f.size > 5 * 1024 * 1024) {
                                  toast.error('Cover image must be under 5 MB');
                                  return;
                                }
                                if (libraryCoverImagePreview) URL.revokeObjectURL(libraryCoverImagePreview);
                                setLibraryCoverImage(f);
                                setLibraryCoverImagePreview(URL.createObjectURL(f));
                              }}
                            />
                          </label>
                        </div>
                        <p className="text-[11px] text-muted-foreground mt-1.5">
                          Respects STEM Genius moderation: your quiz will enter the library review queue while remaining immediately playable in Challenge Arena.
                        </p>
                      </div>
                    </div>
                  )}
                </Card>

                <div className="flex gap-3 mt-6">
                  <Button onClick={createQuiz} disabled={isLoading || isPublishingToLibrary || !quizTitle || manualQuestions.length === 0}>
                    {isLoading || isPublishingToLibrary ? "Creating..." : "Create Quiz"}
                  </Button>
                  <Button variant="outline" onClick={() => { setGameState("menu"); resetCreateForm(); }}>Cancel</Button>
                </div>
              </Card>
            </div>
          )}

          {/* Immediate Post-Creation Share & Manage State */}
          {gameState === "created-share" && createdQuizSummary && (
            <div className="space-y-6">
              <Card className="p-6 sm:p-8 text-center space-y-5 bg-gradient-to-br from-primary/10 to-accent/10 border-primary/30">
                <div className="w-16 h-16 rounded-full bg-primary/15 text-primary flex items-center justify-center mx-auto">
                  <CheckCircle2 className="w-8 h-8" />
                </div>
                <div className="space-y-1">
                  <h2 className="text-2xl font-bold text-foreground">Quiz Created & Ready to Share!</h2>
                  <p className="text-sm text-muted-foreground">
                    <strong>{createdQuizSummary.title}</strong> • {createdQuizSummary.total_questions} Questions •{" "}
                    {createdQuizSummary.is_timed ? formatHMS(createdQuizSummary.total_time || 0) : "Untimed"}
                  </p>
                </div>

                <div className="max-w-md mx-auto space-y-3 text-left">
                  <div>
                    <Label className="text-xs text-muted-foreground">Share Code</Label>
                    <div className="flex items-center gap-2 mt-1">
                      <code className="flex-1 text-2xl font-mono font-bold text-primary bg-card border border-border rounded-lg p-3 text-center tracking-widest">
                        {createdQuizSummary.quiz_code}
                      </code>
                      <Button variant="outline" size="icon" onClick={() => shareQuiz(createdQuizSummary.quiz_code)}>
                        <Copy className="w-4 h-4" />
                      </Button>
                    </div>
                  </div>
                  <div>
                    <Label className="text-xs text-muted-foreground">Direct Participant Link</Label>
                    <div className="flex items-center gap-2 mt-1">
                      <Input
                        readOnly
                        value={`${window.location.origin}/stem-challenge-arena?code=${createdQuizSummary.quiz_code}`}
                        className="text-xs sm:text-sm"
                      />
                      <Button onClick={() => shareQuiz(createdQuizSummary.quiz_code)}>
                        <Copy className="w-4 h-4 mr-1.5" /> Copy
                      </Button>
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap justify-center gap-3 pt-2">
                  <Button
                    onClick={() => {
                      setAnalyticsQuizId(createdQuizSummary.id);
                      setGameState("analytics");
                    }}
                  >
                    <BarChart3 className="w-4 h-4 mr-2" />
                    Analytics & Settings
                  </Button>
                  <Button
                    variant="outline"
                    onClick={() => {
                      setQuizCode(createdQuizSummary.quiz_code);
                      void lookupQuizByCode(createdQuizSummary.quiz_code);
                      setGameState("join");
                    }}
                  >
                    <Eye className="w-4 h-4 mr-2" />
                    Preview / Attempt Quiz
                  </Button>
                  <Button variant="outline" onClick={() => setGameState("create")}>
                    <Plus className="w-4 h-4 mr-2" />
                    Create Another
                  </Button>
                  <Button variant="ghost" onClick={() => setGameState("menu")}>
                    Back to Menu
                  </Button>
                </div>
              </Card>
            </div>
          )}

          {/* My Created Quizzes Portal */}
          {gameState === "my-quizzes" && (
            <div className="space-y-5">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h3 className="text-xl font-bold flex items-center gap-2">
                    <BarChart3 className="w-5 h-5 text-primary" />
                    My Created Quizzes & Analytics
                  </h3>
                  <p className="text-xs sm:text-sm text-muted-foreground">
                    Share links immediately, open/close assessments, and inspect detailed participant results.
                  </p>
                </div>
                <div className="flex gap-2">
                  <Button size="sm" onClick={() => setGameState("create")}>
                    <Plus className="w-4 h-4 mr-1.5" /> New Quiz
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => setGameState("menu")}>
                    Back
                  </Button>
                </div>
              </div>

              {loadingMyQuizzes ? (
                <Card className="p-8 text-center text-sm text-muted-foreground">Loading your quizzes...</Card>
              ) : myQuizzes.length === 0 ? (
                <Card className="p-8 text-center space-y-3">
                  <p className="text-sm text-muted-foreground">You haven&apos;t saved or created any quizzes yet.</p>
                  <Button onClick={() => setGameState("create")}>Create Your First Quiz</Button>
                </Card>
              ) : (
                <div className="space-y-3">
                  {myQuizzes.map((item) => (
                    <Card key={item.quiz.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <h4 className="font-semibold text-base truncate">{item.quiz.title}</h4>
                          <Badge variant={item.availability?.is_open ? "default" : "destructive"}>
                            {item.availability?.is_open ? "Open" : item.availability?.reason === "closed" ? "Closed" : "Unavailable"}
                          </Badge>
                          {item.quiz.allow_calculator && (
                            <Badge variant="outline" className="text-[11px]">Calculator On</Badge>
                          )}
                        </div>
                        <p className="text-xs text-muted-foreground">
                          {item.quiz.subject} • Code: <code className="font-mono font-bold text-primary">{item.quiz.quiz_code}</code> •{" "}
                          {item.question_count} questions • {item.total_attempts} attempt(s) • Avg: {item.average_percentage}%
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <Button size="sm" variant="outline" onClick={() => shareQuiz(item.quiz.quiz_code)}>
                          <Copy className="w-3.5 h-3.5 mr-1.5" /> Share Link
                        </Button>
                        <Button
                          size="sm"
                          onClick={() => {
                            setAnalyticsQuizId(item.quiz.id);
                            setGameState("analytics");
                          }}
                        >
                          <BarChart3 className="w-3.5 h-3.5 mr-1.5" /> Analytics
                        </Button>
                      </div>
                    </Card>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Detailed Quiz Creator Analytics View */}
          {gameState === "analytics" && analyticsQuizId && (
            <QuizCreatorAnalytics
              quizId={analyticsQuizId}
              onBack={() => {
                void fetchMyCreatedQuizzes();
                setGameState("my-quizzes");
              }}
              onQuizUpdated={() => void fetchMyCreatedQuizzes()}
              onPreviewQuiz={(code) => {
                setQuizCode(code);
                void lookupQuizByCode(code);
                setGameState("join");
              }}
            />
          )}

          {/* Join Quiz State */}
          {gameState === "join" && (
            <div className="space-y-6">
              <Card className="p-6">
                <h3 className="text-xl font-semibold mb-4 flex items-center gap-2">
                  <Users className="w-5 h-5 text-primary" />
                  Join a Quiz
                </h3>
                
                {!joinedQuiz ? (
                  <div className="space-y-4">
                    <div>
                      <Label>Quiz Code</Label>
                      <Input
                        value={quizCode}
                        onChange={(e) => setQuizCode(e.target.value.toUpperCase())}
                        placeholder="Enter 6-character code"
                        maxLength={6}
                        className="text-2xl text-center tracking-widest"
                      />
                    </div>
                    <div className="flex gap-3">
                      <Button onClick={joinQuiz} disabled={isLoading || quizCode.length < 6}>
                        {isLoading ? "Joining..." : "Join Quiz"}
                      </Button>
                      <Button variant="outline" onClick={() => { setGameState("menu"); setQuizCode(""); }}>Cancel</Button>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-4">
                    <div className="bg-secondary/50 p-4 rounded-lg space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h4 className="text-lg font-semibold">{joinedQuiz.title}</h4>
                        {joinedAvailability && (
                          <Badge variant={joinedAvailability.is_open ? "default" : "destructive"}>
                            {joinedAvailability.is_open ? "Open for Attempts" : "Closed / Unavailable"}
                          </Badge>
                        )}
                      </div>
                      {joinedQuiz.description && <p className="text-sm text-muted-foreground">{joinedQuiz.description}</p>}
                      <div className="flex flex-wrap gap-2 pt-1">
                        <Badge>{joinedQuiz.subject}</Badge>
                        <Badge variant="outline">{joinedQuiz.difficulty}</Badge>
                        <Badge variant="outline">{joinedQuiz.total_questions} Questions</Badge>
                        <Badge variant="outline">
                          <Clock className="w-3 h-3 mr-1" />
                          {joinedQuiz.is_timed ? formatHMS(joinedQuiz.total_time || 0) : "Untimed"}
                        </Badge>
                        {joinedQuiz.allow_calculator && (
                          <Badge variant="outline" className="text-primary border-primary/40">
                            <Calculator className="w-3 h-3 mr-1" /> Calculator Enabled
                          </Badge>
                        )}
                      </div>
                      {(joinedQuiz.cash_prize > 0 || joinedQuiz.gift_description) && (
                        <div className="mt-3 p-3 bg-accent/10 rounded-lg">
                          <p className="text-sm font-medium text-accent flex items-center gap-2">
                            <Gift className="w-4 h-4" />
                            Prizes Available!
                          </p>
                          {joinedQuiz.cash_prize > 0 && <p className="text-sm">Cash: ${joinedQuiz.cash_prize}</p>}
                          {joinedQuiz.gift_description && <p className="text-sm">{joinedQuiz.gift_description}</p>}
                        </div>
                      )}
                    </div>

                    {joinedAvailability && !joinedAvailability.is_open ? (
                      <Card className="p-4 bg-destructive/10 border-destructive/30 text-sm space-y-1">
                        <p className="font-semibold text-destructive flex items-center gap-2">
                          <Lock className="w-4 h-4" />
                          {joinedAvailability.message || "This quiz is not currently accepting attempts."}
                        </p>
                        {joinedAvailability.opens_at && (
                          <p className="text-xs text-muted-foreground">
                            Scheduled Window: {new Date(joinedAvailability.opens_at).toLocaleString()}
                            {joinedAvailability.closes_at ? ` – ${new Date(joinedAvailability.closes_at).toLocaleString()}` : ""}
                          </p>
                        )}
                      </Card>
                    ) : (
                      <Card className="p-4 border-border/70 space-y-3 bg-card">
                        <h5 className="font-semibold text-sm">Participant Details</h5>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <div>
                            <Label className="text-xs">Full Name *</Label>
                            <Input
                              value={participantFullName}
                              onChange={(e) => setParticipantFullName(e.target.value)}
                              placeholder="Enter your full name"
                              className="mt-1"
                            />
                          </div>
                          <div>
                            <Label className="text-xs">Class / Level (Optional)</Label>
                            <Input
                              value={participantClass}
                              onChange={(e) => setParticipantClass(e.target.value)}
                              placeholder="e.g., SS2, Year 1, 300 Level"
                              className="mt-1"
                            />
                          </div>
                        </div>
                      </Card>
                    )}

                    <div className="flex gap-3">
                      <Button
                        onClick={() => void startJoinedQuiz()}
                        disabled={
                          isLoading ||
                          Boolean(joinedAvailability && !joinedAvailability.is_open) ||
                          !participantFullName.trim()
                        }
                      >
                        <Zap className="w-4 h-4 mr-2" />
                        {isLoading ? "Starting..." : "Start Quiz"}
                      </Button>
                      <Button
                        variant="outline"
                        onClick={() => {
                          setJoinedQuiz(null);
                          setJoinedAvailability(null);
                          setQuizCode("");
                        }}
                      >
                        Back
                      </Button>
                    </div>
                  </div>
                )}
              </Card>
            </div>
          )}

          {/* History State */}
          {gameState === "history" && (
            <div className="space-y-6">
              <div className="flex items-center justify-between">
                <h3 className="text-xl font-semibold flex items-center gap-2">
                  <History className="w-5 h-5 text-primary" />
                  Quiz History
                </h3>
                <Button variant="outline" onClick={() => setGameState("menu")}>Back</Button>
              </div>

              {!user ? (
                <Card className="p-6 text-center">
                  <p className="text-muted-foreground mb-4">Sign in to view your quiz history</p>
                  <Button onClick={() => navigate("/auth")}>Sign In</Button>
                </Card>
              ) : quizHistory.length === 0 ? (
                <Card className="p-3 sm:p-4 text-center">
                  <p className="text-xs sm:text-sm text-muted-foreground">No quiz attempts yet. Start your first challenge!</p>
                </Card>
              ) : (
                <div className="space-y-2 sm:space-y-3">
                  {quizHistory.map((attempt) => (
                    <Card key={attempt.id} className="p-3 sm:p-4">
                      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                        <div className="flex-1 min-w-0">
                          <p className="font-medium text-xs sm:text-base truncate">{attempt.subject}{attempt.topic ? ` - ${attempt.topic}` : ""}</p>
                          <p className="text-[10px] sm:text-sm text-muted-foreground">
                            {new Date(attempt.completed_at).toLocaleDateString()} • {attempt.correct_answers}/{attempt.total_questions} correct
                          </p>
                        </div>
                        <div className="text-right">
                          <p className="text-lg sm:text-2xl font-bold text-primary">{attempt.score}</p>
                          <p className="text-[9px] sm:text-xs text-muted-foreground">
                            {Math.round((attempt.correct_answers / attempt.total_questions) * 100)}% accuracy
                          </p>
                        </div>
                        <div className="flex flex-col sm:flex-row gap-1.5 sm:gap-2">
                          <Button
                            size="sm"
                            variant="outline"
                            className="text-xs h-8 sm:h-9"
                            onClick={() => reviewAttempt(attempt)}
                          >
                            <Eye className="w-3 h-3 sm:w-4 sm:h-4 mr-1" />
                            Review
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            className="text-xs h-8 sm:h-9"
                            onClick={() => reattemptQuiz(attempt)}
                          >
                            <RotateCcw className="w-3 h-3 sm:w-4 sm:h-4 mr-1" />
                            Reattempt
                          </Button>
                        </div>
                      </div>
                    </Card>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Review State */}
          {gameState === "review" && reviewingAttempt && (
            <div className="space-y-6">
              <div className="flex items-center justify-between">
                <h3 className="text-xl font-semibold flex items-center gap-2">
                  <Eye className="w-5 h-5 text-primary" />
                  Review Quiz
                </h3>
                <Button variant="outline" onClick={() => {
                  if (reviewingAttempt.id === 'current') {
                    setGameState("results");
                  } else {
                    setGameState("history");
                  }
                }}>
                  Back
                </Button>
              </div>

              <Card className="p-3 sm:p-6 bg-secondary/50">
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2 sm:gap-4 mb-3 sm:mb-4">
                  <div className="text-center p-2 sm:p-0">
                    <Trophy className="w-5 h-5 sm:w-6 sm:h-6 mx-auto mb-1 sm:mb-2 text-accent" />
                    <p className="text-lg sm:text-2xl font-bold text-foreground">{reviewingAttempt.score}</p>
                    <p className="text-[10px] sm:text-xs text-muted-foreground">Points</p>
                  </div>
                  <div className="text-center p-2 sm:p-0">
                    <CheckCircle2 className="w-5 h-5 sm:w-6 sm:h-6 mx-auto mb-1 sm:mb-2 text-primary" />
                    <p className="text-lg sm:text-2xl font-bold text-foreground">{reviewingAttempt.correct_answers}/{reviewingAttempt.total_questions}</p>
                    <p className="text-[10px] sm:text-xs text-muted-foreground">Correct</p>
                  </div>
                  <div className="text-center p-2 sm:p-0">
                    <Star className="w-5 h-5 sm:w-6 sm:h-6 mx-auto mb-1 sm:mb-2 text-primary" />
                    <p className="text-lg sm:text-2xl font-bold text-foreground">{Math.round((reviewingAttempt.correct_answers / reviewingAttempt.total_questions) * 100)}%</p>
                    <p className="text-[10px] sm:text-xs text-muted-foreground">Accuracy</p>
                  </div>
                </div>
              </Card>

              <div className="space-y-3 sm:space-y-4">
                <h4 className="font-semibold text-foreground text-sm sm:text-base">Questions Review</h4>
                {questions.map((q, idx) => {
                  const userAnswer = userSubmittedAnswers[idx];
                  const isAnswered = userAnswer !== null && userAnswer !== undefined;
                  const correctIdx = typeof q.correctAnswer === "number" ? q.correctAnswer : Number(q.correctAnswer ?? 0);
                  const isCorrect = isAnswered && Number(userAnswer) === correctIdx;
                  const correctOptionText = q.options[correctIdx] || "the highlighted option";
                  const explanationText =
                    q.explanation?.trim() ||
                    `The correct answer is "${correctOptionText}", which directly satisfies the concept tested in this question.`;

                  return (
                    <Card
                      key={idx}
                      className={`p-3.5 sm:p-5 border-2 transition-colors ${
                        isAnswered
                          ? isCorrect
                            ? "border-emerald-500/60 bg-emerald-500/10"
                            : "border-red-500/60 bg-red-500/10"
                          : "border-amber-500/40 bg-amber-500/5"
                      }`}
                    >
                      <div className="space-y-3">
                        <div className="flex items-start justify-between gap-3">
                          <p className="font-semibold text-foreground leading-snug">Q{idx + 1}: {q.question}</p>
                          {isAnswered ? (
                            isCorrect ? (
                              <Badge className="bg-emerald-600 text-white border-0 shrink-0 gap-1">
                                <CheckCircle2 className="w-3.5 h-3.5" /> Correct
                              </Badge>
                            ) : (
                              <Badge variant="destructive" className="bg-red-600 text-white border-0 shrink-0 gap-1">
                                <XCircle className="w-3.5 h-3.5" /> Wrong
                              </Badge>
                            )
                          ) : (
                            <Badge variant="outline" className="border-amber-500/50 text-amber-500 shrink-0">
                              Unanswered
                            </Badge>
                          )}
                        </div>

                        <div className="space-y-2 sm:ml-2">
                          {q.options.map((option, optIdx) => {
                            const isUserAnswer = isAnswered && Number(userAnswer) === optIdx;
                            const isCorrectOption = optIdx === correctIdx;

                            let optionStyle = "bg-secondary/60 border-border/70 text-foreground";
                            if (isCorrectOption) {
                              optionStyle = "bg-emerald-500/15 border-emerald-500 text-emerald-700 dark:text-emerald-300 font-medium";
                            } else if (isUserAnswer && !isCorrect) {
                              optionStyle = "bg-red-500/15 border-red-500 text-red-700 dark:text-red-300 font-medium";
                            }

                            return (
                              <div key={optIdx} className={`p-2.5 rounded-lg border-2 ${optionStyle}`}>
                                <div className="flex items-center justify-between gap-2">
                                  <div className="flex items-center gap-2 min-w-0">
                                    {isCorrectOption && <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />}
                                    {isUserAnswer && !isCorrect && <XCircle className="w-4 h-4 text-red-500 shrink-0" />}
                                    <span className="text-sm">{option}</span>
                                  </div>
                                  <div className="flex items-center gap-1.5 shrink-0">
                                    {isUserAnswer && (
                                      <Badge
                                        variant="outline"
                                        className={`text-[10px] ${
                                          isCorrect
                                            ? "border-emerald-500 text-emerald-600 dark:text-emerald-300"
                                            : "border-red-500 text-red-600 dark:text-red-300"
                                        }`}
                                      >
                                        {isCorrect ? "Your Choice ✓" : "Your Choice ✗"}
                                      </Badge>
                                    )}
                                    {isCorrectOption && !isUserAnswer && (
                                      <Badge className="text-[10px] bg-emerald-600 text-white border-0">
                                        Correct Answer
                                      </Badge>
                                    )}
                                  </div>
                                </div>
                              </div>
                            );
                          })}
                        </div>

                        <div className="mt-3 p-3 rounded-lg bg-emerald-500/10 border border-emerald-500/25">
                          <p className="text-xs font-semibold text-emerald-600 dark:text-emerald-400 mb-1">
                            Why this answer is correct
                          </p>
                          <p className="text-sm text-foreground leading-relaxed">{explanationText}</p>
                        </div>
                      </div>
                    </Card>
                  );
                })}
              </div>

              <div className="flex gap-3">
                <Button onClick={() => reattemptQuiz(reviewingAttempt)}>
                  <RotateCcw className="w-4 h-4 mr-2" />
                  Reattempt Quiz
                </Button>
                <Button variant="outline" onClick={() => {
                  if (reviewingAttempt.id === 'current') {
                    setGameState("results");
                  } else {
                    setGameState("history");
                  }
                }}>
                  Back
                </Button>
              </div>
            </div>
          )}

          {/* Playing State */}
          {gameState === "playing" && currentQuestion && (
            <div className="space-y-6">
              <div>
                <div className="flex items-center justify-between mb-2">
                  <span className="text-sm text-muted-foreground">
                    Question {currentQuestionIndex + 1} of {questions.length}
                  </span>
                  <Badge variant="outline" className="text-xs">{selectedSubject}</Badge>
                </div>
                <Progress value={((currentQuestionIndex + 1) / questions.length) * 100} className="h-2" />
              </div>

              <Card className={`p-4 ${timerActive && timeLeft <= 30 ? "bg-destructive/10 border-destructive/50" : "bg-card"}`}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  {timerActive ? (
                    <div className="flex items-center gap-3">
                      <Clock className={`w-5 h-5 ${timeLeft <= 30 ? "text-destructive" : "text-primary"}`} />
                      <div>
                        <span className={`text-2xl font-mono font-bold tracking-wider ${timeLeft <= 30 ? "text-destructive" : "text-foreground"}`}>
                          {formatHMS(timeLeft)}
                        </span>
                        <p className="text-[10px] text-muted-foreground uppercase tracking-wide">Time Remaining (HH:MM:SS)</p>
                      </div>
                    </div>
                  ) : (
                    <span className="text-sm text-muted-foreground">Untimed Mode</span>
                  )}

                  <div className="flex items-center gap-2">
                    {activeQuizAllowCalculator && (
                      <Button
                        type="button"
                        size="sm"
                        variant={calcOpen ? "default" : "outline"}
                        onClick={() => setCalcOpen((v) => !v)}
                        className="gap-1.5"
                      >
                        <Calculator className="w-4 h-4" />
                        Calculator
                      </Button>
                    )}
                    <Badge variant="outline">{currentQuestion.points} pts</Badge>
                  </div>
                </div>
              </Card>

              <QuizCalculator open={calcOpen && activeQuizAllowCalculator} onClose={() => setCalcOpen(false)} />

              <Card className="p-6 bg-card">
                <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                  <Badge variant="secondary" className="text-xs">
                    {currentQuestion.questionFormat === "theory" || currentQuestion.options.length === 0
                      ? "Theory Question"
                      : "Multiple Choice"}
                  </Badge>
                  {currentQuestion.sourceReference && (
                    <Badge variant="outline" className="text-xs">
                      Source: {currentQuestion.sourceReference}
                    </Badge>
                  )}
                </div>
                <h3 className="text-xl font-semibold mb-6 text-foreground">{currentQuestion.question}</h3>
                {currentQuestion.questionFormat === "theory" || currentQuestion.options.length === 0 ? (
                  <div className="space-y-3">
                    <Label htmlFor="theory-answer-box" className="text-sm text-muted-foreground">
                      Write your structured answer below. You will be able to compare it against the AI model answer and marking guide on submission.
                    </Label>
                    <Textarea
                      id="theory-answer-box"
                      value={theoryAnswers[currentQuestionIndex] || ""}
                      onChange={(e) => {
                        const val = e.target.value;
                        setTheoryAnswers((prev) => ({ ...prev, [currentQuestionIndex]: val }));
                        const updatedAnswers = [...userSubmittedAnswers];
                        updatedAnswers[currentQuestionIndex] = val.trim().length > 0 ? 0 : null;
                        setUserSubmittedAnswers(updatedAnswers);
                      }}
                      placeholder="Type your explanation, steps, or answer..."
                      className="min-h-[160px]"
                    />
                  </div>
                ) : (
                 <RadioGroup value={selectedAnswer !== null ? selectedAnswer.toString() : ""} onValueChange={(val) => handleSelectAnswer(parseInt(val))}>
                  <div className="space-y-3">
                    {currentQuestion.options.map((option, index) => (
                      <div
                        key={index}
                        className={`flex items-center space-x-3 p-4 rounded-lg border-2 transition-all cursor-pointer ${
                          selectedAnswer === index
                            ? "border-primary bg-primary/10"
                            : "border-border hover:border-primary/50 bg-secondary"
                        }`}
                        onClick={() => handleSelectAnswer(index)}
                      >
                        <RadioGroupItem value={index.toString()} id={`option-${index}`} />
                        <Label htmlFor={`option-${index}`} className="flex-1 cursor-pointer text-foreground">
                          {option}
                        </Label>
                      </div>
                    ))}
                  </div>
                </RadioGroup>
                )}
              </Card>

              {/* Question Navigator - showing answered questions */}
              <Card className="p-4 bg-card">
                <div className="flex items-center justify-between mb-3">
                  <span className="text-sm font-medium text-foreground">
                    Answered: {userSubmittedAnswers.filter(a => a !== null).length}/{questions.length}
                  </span>
                </div>
                <div className="grid grid-cols-8 gap-2">
                  {questions.map((_, idx) => (
                    <Button
                      key={idx}
                      variant={idx === currentQuestionIndex ? "default" : userSubmittedAnswers[idx] !== null ? "secondary" : "outline"}
                      size="sm"
                      className="h-8 w-8 p-0"
                      onClick={() => handleJumpToQuestion(idx)}
                    >
                      {idx + 1}
                    </Button>
                  ))}
                </div>
              </Card>

              {/* Navigation Buttons */}
              <div className="flex gap-2">
                <Button
                  variant="outline"
                  onClick={handlePreviousQuestion}
                  disabled={currentQuestionIndex === 0}
                  className="flex-1"
                >
                  <ChevronLeft className="w-4 h-4 mr-1" />
                  Previous
                </Button>
                <Button
                  variant="outline"
                  onClick={handleNextQuestion}
                  disabled={currentQuestionIndex === questions.length - 1}
                  className="flex-1"
                >
                  Next
                  <ChevronRight className="w-4 h-4 ml-1" />
                </Button>
              </div>

              {/* Submit Quiz Button */}
              <Button size="lg" onClick={handleSubmitQuiz} className="w-full bg-green-600 hover:bg-green-700">
                <CheckCircle className="w-4 h-4 mr-2" />
                Submit Quiz
              </Button>
            </div>
          )}

          {/* Results State */}
          {gameState === "results" && (
            <div className="space-y-6">
              <Card className="p-8 text-center bg-gradient-to-br from-primary/10 to-accent/10 border-primary/20">
                <div className={`w-20 h-20 mx-auto mb-4 rounded-full bg-primary/20 flex items-center justify-center ${getPerformanceRank().color}`}>
                  {getPerformanceRank().icon}
                </div>
                <h2 className="text-3xl font-bold mb-2 text-foreground">{getPerformanceRank().rank}</h2>
                <p className="text-muted-foreground mb-6">Challenge Complete!</p>
                
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4 max-w-md mx-auto mb-6">
                  <div className="bg-card p-4 rounded-lg border border-border">
                    <Trophy className="w-6 h-6 mx-auto mb-2 text-accent" />
                    <p className="text-2xl font-bold text-foreground">{score}</p>
                    <p className="text-xs text-muted-foreground">Total Points</p>
                  </div>
                  <div className="bg-card p-4 rounded-lg border border-border">
                    <CheckCircle2 className="w-6 h-6 mx-auto mb-2 text-primary" />
                    <p className="text-2xl font-bold text-foreground">{correctAnswers}/{questions.length}</p>
                    <p className="text-xs text-muted-foreground">Correct</p>
                  </div>
                  <div className="bg-card p-4 rounded-lg border border-border">
                    <Star className="w-6 h-6 mx-auto mb-2 text-primary" />
                    <p className="text-2xl font-bold text-foreground">{Math.round((correctAnswers / questions.length) * 100)}%</p>
                    <p className="text-xs text-muted-foreground">Accuracy</p>
                  </div>
                </div>

                {/* Show quiz code for AI-generated quizzes */}
                {!currentQuizId && !showQuizCode && (
                  <div className="mb-6 p-4 bg-accent/10 rounded-lg">
                    <p className="text-sm text-muted-foreground mb-3">Want to share this quiz with others?</p>
                    <Button onClick={saveAIQuizAsShareable} disabled={isLoading} size="sm">
                      <Share2 className="w-4 h-4 mr-2" />
                      Generate & Share Code
                    </Button>
                  </div>
                )}

                {generatedQuizCode && (
                  <Dialog open={showQuizCode} onOpenChange={setShowQuizCode}>
                    <DialogTrigger asChild>
                      <div className="mb-6 p-4 bg-accent/10 rounded-lg">
                        <p className="text-sm font-mono font-bold text-accent mb-2">Quiz Code Generated!</p>
                        <div className="flex items-center gap-2 justify-center">
                          <code className="text-xl font-mono font-bold text-accent">{generatedQuizCode}</code>
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => shareQuiz(generatedQuizCode)}
                          >
                            <Copy className="w-4 h-4" />
                          </Button>
                        </div>
                      </div>
                    </DialogTrigger>
                    <DialogContent>
                      <DialogHeader>
                        <DialogTitle>Share Your Quiz</DialogTitle>
                      </DialogHeader>
                      <div className="space-y-4">
                        <div>
                          <Label>Quiz Code</Label>
                          <div className="flex items-center gap-2 mt-2">
                            <code className="flex-1 text-2xl font-mono font-bold text-accent p-4 bg-secondary rounded-lg text-center">
                              {generatedQuizCode}
                            </code>
                            <Button
                              onClick={() => shareQuiz(generatedQuizCode)}
                              variant="outline"
                              size="icon"
                            >
                              <Copy className="w-4 h-4" />
                            </Button>
                          </div>
                        </div>
                        <div>
                          <Label>Share Link</Label>
                          <div className="flex items-center gap-2 mt-2">
                            <Input
                              readOnly
                              value={`${window.location.origin}/stem-challenge-arena?code=${generatedQuizCode}`}
                              className="text-sm"
                            />
                            <Button
                              onClick={() => shareQuiz(generatedQuizCode)}
                              variant="outline"
                              size="icon"
                            >
                              <Copy className="w-4 h-4" />
                            </Button>
                          </div>
                        </div>
                        <p className="text-sm text-muted-foreground">
                          Share this code or link with others so they can take the same quiz!
                        </p>
                      </div>
                    </DialogContent>
                  </Dialog>
                )}

                <div className="flex gap-3 justify-center flex-wrap">
                  <Button onClick={() => {
                    // Set up review data for current quiz
                    setReviewingAttempt({
                      id: 'current',
                      quiz_id: currentQuizId || null,
                      score: score,
                      total_points: questions.reduce((sum, q) => sum + q.points, 0),
                      correct_answers: correctAnswers,
                      total_questions: questions.length,
                      subject: selectedSubject,
                      topic: selectedTopic || null,
                      completed_at: new Date().toISOString(),
                      answers: userSubmittedAnswers
                    });
                    setUserAnswers(userSubmittedAnswers);
                    setGameState("review");
                  }}>
                    <Eye className="w-4 h-4 mr-2" />
                    Review Answers
                  </Button>
                  <Button onClick={() => setGameState("setup")}>Play Again</Button>
                  <Button variant="outline" onClick={() => navigate("/leaderboard")}>
                    <Trophy className="w-4 h-4 mr-2" />
                    Leaderboard
                  </Button>
                  <Button variant="outline" onClick={() => setGameState("menu")}>Back to Menu</Button>
                </div>
              </Card>

              {/* Immediate Answer Review & Explanations Breakdown on Results */}
              {questions.length > 0 && (
                <Card className="p-5 sm:p-6 border-border/70 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="text-base sm:text-lg font-bold text-foreground">
                        Answer Review &amp; Explanations
                      </h3>
                      <p className="text-xs text-muted-foreground">
                        Green indicates the right answer; red highlights incorrect selections.
                      </p>
                    </div>
                    <Badge variant="outline" className="text-xs">
                      {correctAnswers} / {questions.length} Correct
                    </Badge>
                  </div>
                  <div className="space-y-3">
                    {questions.map((q, idx) => {
                      const isTheoryQ = q.questionFormat === "theory" || q.options.length === 0;
                      const userTheoryText = theoryAnswers[idx] || "";
                      const userAnswer = userSubmittedAnswers[idx];
                      const isAnswered = isTheoryQ ? userTheoryText.trim().length > 0 : userAnswer !== null && userAnswer !== undefined;
                      const correctIdx = typeof q.correctAnswer === "number" ? q.correctAnswer : Number(q.correctAnswer ?? 0);
                      const isCorrect = isTheoryQ ? userTheoryText.trim().length >= 10 : isAnswered && Number(userAnswer) === correctIdx;
                      const correctOptionText = q.options[correctIdx] || "the highlighted option";
                      const explanationText =
                        q.explanation?.trim() ||
                        (isTheoryQ
                          ? q.modelAnswer?.trim() || "Compare your answer with the key marking points."
                          : `The correct answer is "${correctOptionText}", which directly satisfies the concept tested in this question.`);

                      return (
                        <Card
                          key={idx}
                          className={`p-3.5 sm:p-4 border-2 ${
                            isTheoryQ
                              ? "border-primary/40 bg-primary/5"
                              : isAnswered
                              ? isCorrect
                                ? "border-emerald-500/60 bg-emerald-500/10"
                                : "border-red-500/60 bg-red-500/10"
                              : "border-amber-500/40 bg-amber-500/5"
                          }`}
                        >
                          <div className="space-y-2.5">
                            <div className="flex items-start justify-between gap-2">
                              <div>
                                <p className="font-semibold text-sm sm:text-base text-foreground">Q{idx + 1}: {q.question}</p>
                                {q.sourceReference && (
                                  <p className="text-[11px] text-muted-foreground mt-0.5">Reference: {q.sourceReference}</p>
                                )}
                              </div>
                              {isTheoryQ ? (
                                <Badge variant="secondary" className="shrink-0">Theory</Badge>
                              ) : isAnswered ? (
                                isCorrect ? (
                                  <Badge className="bg-emerald-600 text-white border-0 shrink-0 gap-1">
                                    <CheckCircle2 className="w-3.5 h-3.5" /> Correct
                                  </Badge>
                                ) : (
                                  <Badge variant="destructive" className="bg-red-600 text-white border-0 shrink-0 gap-1">
                                    <XCircle className="w-3.5 h-3.5" /> Wrong
                                  </Badge>
                                )
                              ) : (
                                <Badge variant="outline" className="border-amber-500/50 text-amber-500 shrink-0">
                                  Unanswered
                                </Badge>
                              )}
                            </div>

                            {isTheoryQ ? (
                              <div className="space-y-2">
                                <div className="p-2.5 rounded-lg bg-secondary/70 border border-border">
                                  <p className="text-[11px] font-semibold text-muted-foreground mb-1">Your Written Response</p>
                                  <p className="text-xs sm:text-sm text-foreground whitespace-pre-wrap">
                                    {userTheoryText.trim() || "No response written."}
                                  </p>
                                </div>
                                {q.modelAnswer && (
                                  <div className="p-2.5 rounded-lg bg-emerald-500/10 border border-emerald-500/30">
                                    <p className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 mb-1">Model Answer</p>
                                    <p className="text-xs sm:text-sm text-foreground whitespace-pre-wrap">{q.modelAnswer}</p>
                                  </div>
                                )}
                                {q.markingGuide && q.markingGuide.length > 0 && (
                                  <div className="p-2.5 rounded-lg bg-primary/5 border border-primary/20">
                                    <p className="text-[11px] font-semibold text-primary mb-1">Key Marking Points</p>
                                    <ul className="list-disc pl-4 space-y-0.5 text-xs text-foreground">
                                      {q.markingGuide.map((pt, mIdx) => (
                                        <li key={mIdx}>{pt}</li>
                                      ))}
                                    </ul>
                                  </div>
                                )}
                              </div>
                            ) : (
                            <div className="space-y-1.5">
                              {q.options.map((option, optIdx) => {
                                const isUserAnswer = isAnswered && Number(userAnswer) === optIdx;
                                const isCorrectOption = optIdx === correctIdx;
                                let optionStyle = "bg-secondary/60 border-border/70 text-foreground";
                                if (isCorrectOption) {
                                  optionStyle = "bg-emerald-500/15 border-emerald-500 text-emerald-700 dark:text-emerald-300 font-medium";
                                } else if (isUserAnswer && !isCorrect) {
                                  optionStyle = "bg-red-500/15 border-red-500 text-red-700 dark:text-red-300 font-medium";
                                }
                                return (
                                  <div key={optIdx} className={`p-2 rounded-lg border-2 ${optionStyle}`}>
                                    <div className="flex items-center justify-between gap-2">
                                      <div className="flex items-center gap-2 min-w-0">
                                        {isCorrectOption && <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />}
                                        {isUserAnswer && !isCorrect && <XCircle className="w-4 h-4 text-red-500 shrink-0" />}
                                        <span className="text-sm">{option}</span>
                                      </div>
                                      {isUserAnswer && (
                                        <span className={`text-[10px] font-semibold shrink-0 ${isCorrect ? "text-emerald-600 dark:text-emerald-300" : "text-red-600 dark:text-red-300"}`}>
                                          {isCorrect ? "Your Choice ✓" : "Your Choice ✗"}
                                        </span>
                                      )}
                                      {isCorrectOption && !isUserAnswer && (
                                        <span className="text-[10px] font-semibold text-emerald-600 dark:text-emerald-300 shrink-0">
                                          Correct Answer
                                        </span>
                                      )}
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                            )}

                            <div className="p-2.5 rounded-lg bg-emerald-500/10 border border-emerald-500/25">
                              <p className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 mb-0.5">
                                Why this answer is correct
                              </p>
                              <p className="text-xs sm:text-sm text-foreground leading-relaxed">{explanationText}</p>
                            </div>
                          </div>
                        </Card>
                      );
                    })}
                  </div>
                </Card>
              )}

              {/* Add AI Quiz to Past Question Library */}
              <Card className="p-5 glass-card border-border/60 space-y-4">
                <div className="flex items-center justify-between gap-4">
                  <div className="flex items-center gap-2.5">
                    <BookOpen className="w-4 h-4 text-primary shrink-0" />
                    <div>
                      <h3 className="font-semibold text-sm text-foreground">
                        Add this AI-generated Quiz to the Past Question Library (Optional)
                      </h3>
                      <p className="text-xs text-muted-foreground">
                        Catalog this quiz in the STEM Genius Past Question Library so students can discover and practise it.
                      </p>
                    </div>
                  </div>
                  <Switch checked={aiPublishToLibrary} onCheckedChange={setAiPublishToLibrary} />
                </div>

                {aiPublishToLibrary && (
                  <div className="space-y-4 pt-3 border-t border-border/40">
                    <div>
                      <Label className="text-xs font-semibold text-muted-foreground">Library Category *</Label>
                      <Select value={aiLibraryCategory} onValueChange={(v: 'national' | 'university' | 'general') => setAiLibraryCategory(v)}>
                        <SelectTrigger className="mt-1 bg-secondary/40 text-xs">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="university">University &amp; Tertiary Exams</SelectItem>
                          <SelectItem value="national">National Exams (WAEC / JAMB / NECO / Post-UTME)</SelectItem>
                          <SelectItem value="general">General Academic / Secondary / Other</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <Label className="text-xs font-semibold text-muted-foreground">
                          {aiLibraryCategory === 'national' ? 'Examination Body *' : 'Institution / University *'}
                        </Label>
                        <Input
                          className="mt-1 bg-secondary/40 text-xs"
                          placeholder={aiLibraryCategory === 'national' ? 'e.g. WAEC (WASSCE), JAMB (UTME)' : 'e.g. University of Lagos (UNILAG)'}
                          value={aiLibraryInstitution}
                          onChange={(e) => setAiLibraryInstitution(e.target.value)}
                        />
                      </div>
                      <div>
                        <Label className="text-xs font-semibold text-muted-foreground">Faculty</Label>
                        <Input
                          className="mt-1 bg-secondary/40 text-xs"
                          placeholder="e.g. Faculty of Science"
                          value={aiLibraryFaculty}
                          onChange={(e) => setAiLibraryFaculty(e.target.value)}
                        />
                      </div>
                      <div>
                        <Label className="text-xs font-semibold text-muted-foreground">Department / Programme</Label>
                        <Input
                          className="mt-1 bg-secondary/40 text-xs"
                          placeholder="e.g. Medicine and Surgery, Computer Science"
                          value={aiLibraryProgramme}
                          onChange={(e) => setAiLibraryProgramme(e.target.value)}
                        />
                      </div>
                      <div>
                        <Label className="text-xs font-semibold text-muted-foreground">Academic Level</Label>
                        <Select value={aiLibraryAcademicLevel} onValueChange={setAiLibraryAcademicLevel}>
                          <SelectTrigger className="mt-1 bg-secondary/40 text-xs">
                            <SelectValue placeholder="Select level" />
                          </SelectTrigger>
                          <SelectContent>
                            {["100L", "200L", "300L", "400L", "500L", "600L", "Secondary / Pre-Degree", "Postgraduate", "Other"].map((l) => (
                              <SelectItem key={l} value={l}>{l}</SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                      <div>
                        <Label className="text-xs font-semibold text-muted-foreground">Course Code</Label>
                        <Input
                          className="mt-1 bg-secondary/40 text-xs"
                          placeholder="e.g. BCH 201 or Paper 1"
                          value={aiLibraryCourseCode}
                          onChange={(e) => setAiLibraryCourseCode(e.target.value)}
                        />
                      </div>
                      <div>
                        <Label className="text-xs font-semibold text-muted-foreground">Course Title / Subject *</Label>
                        <Input
                          className="mt-1 bg-secondary/40 text-xs"
                          placeholder={selectedSubject || "e.g. Biochemistry, Physics"}
                          value={aiLibraryCourseTitle}
                          onChange={(e) => setAiLibraryCourseTitle(e.target.value)}
                        />
                      </div>
                      <div>
                        <Label className="text-xs font-semibold text-muted-foreground">Academic Session / Year *</Label>
                        <Input
                          className="mt-1 bg-secondary/40 text-xs"
                          placeholder="e.g. 2024/2025 or 2024"
                          value={aiLibraryAcademicSession}
                          onChange={(e) => setAiLibraryAcademicSession(e.target.value)}
                        />
                      </div>
                      <div>
                        <Label className="text-xs font-semibold text-muted-foreground">Examination Period / Type</Label>
                        <Input
                          className="mt-1 bg-secondary/40 text-xs"
                          placeholder="e.g. First Semester, Block 1, Objective"
                          value={aiLibraryExamPeriod}
                          onChange={(e) => setAiLibraryExamPeriod(e.target.value)}
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <Label className="text-xs font-semibold text-muted-foreground">Compiler / Publisher Name *</Label>
                        <Input
                          className="mt-1 bg-secondary/40 text-xs"
                          placeholder="Your name or academic organization"
                          value={aiLibraryCompilerName}
                          onChange={(e) => setAiLibraryCompilerName(e.target.value)}
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <Label className="text-xs font-semibold text-muted-foreground">Library Description (Optional)</Label>
                        <Textarea
                          className="mt-1 bg-secondary/40 text-xs"
                          placeholder="Describe the scope, topics covered, and exam context..."
                          value={aiLibraryDescription}
                          onChange={(e) => setAiLibraryDescription(e.target.value)}
                          rows={2}
                        />
                      </div>
                    </div>

                    {/* Book Cover Image */}
                    <div>
                      <Label className="text-xs font-semibold text-muted-foreground">Book Cover Image (Optional)</Label>
                      <div className="mt-1.5 flex items-start gap-3">
                        {aiLibraryCoverImagePreview && (
                          <div className="relative shrink-0">
                            <img
                              src={aiLibraryCoverImagePreview}
                              alt="Cover preview"
                              className="w-16 h-24 object-cover rounded-lg border border-border/60"
                            />
                            <button
                              type="button"
                              onClick={() => {
                                if (aiLibraryCoverImagePreview) URL.revokeObjectURL(aiLibraryCoverImagePreview);
                                setAiLibraryCoverImage(null);
                                setAiLibraryCoverImagePreview(null);
                              }}
                              className="absolute -top-1.5 -right-1.5 bg-destructive text-destructive-foreground rounded-full w-5 h-5 flex items-center justify-center text-xs font-bold shadow"
                              title="Remove cover image"
                            >
                              ×
                            </button>
                          </div>
                        )}
                        <label className="flex-1 cursor-pointer border-2 border-dashed border-border/60 rounded-lg p-3 text-center hover:border-primary/50 transition-colors">
                          <Upload className="w-4 h-4 mx-auto mb-1 text-muted-foreground" />
                          <span className="text-xs text-muted-foreground block">
                            {aiLibraryCoverImage ? `Replace: ${aiLibraryCoverImage.name}` : 'Click to upload cover image (JPG, PNG, WebP · max 5 MB)'}
                          </span>
                          <input
                            type="file"
                            accept="image/jpeg,image/png,image/webp"
                            className="hidden"
                            onChange={(e) => {
                              const f = e.target.files?.[0];
                              if (!f) return;
                              if (!['image/jpeg', 'image/png', 'image/webp'].includes(f.type)) {
                                toast.error('Please upload a JPG, PNG, or WebP image');
                                return;
                              }
                              if (f.size > 5 * 1024 * 1024) {
                                toast.error('Cover image must be under 5 MB');
                                return;
                              }
                              if (aiLibraryCoverImagePreview) URL.revokeObjectURL(aiLibraryCoverImagePreview);
                              setAiLibraryCoverImage(f);
                              setAiLibraryCoverImagePreview(URL.createObjectURL(f));
                            }}
                          />
                        </label>
                      </div>
                      <p className="text-[11px] text-muted-foreground mt-1.5">
                        Your quiz will enter the library review queue while remaining immediately playable in Challenge Arena.
                      </p>
                    </div>

                    <Button
                      onClick={saveAIQuizToLibrary}
                      disabled={isAiPublishingToLibrary || !aiLibraryInstitution.trim() || !aiLibraryAcademicSession.trim() || !aiLibraryCompilerName.trim()}
                      className="w-full bg-emerald-600 hover:bg-emerald-700 text-white gap-2"
                    >
                      {isAiPublishingToLibrary ? (
                        <>
                          <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                          Submitting to Library...
                        </>
                      ) : (
                        <>
                          <BookOpen className="w-4 h-4" />
                          Submit to Past Question Library
                        </>
                      )}
                    </Button>
                  </div>
                )}
              </Card>

              <Card className="p-6 bg-card">
                <h3 className="text-lg font-semibold mb-4 text-foreground">Performance Breakdown</h3>
                <div className="space-y-3">
                  {questions.map((q, idx) => {
                    const userAnswer = userSubmittedAnswers[idx];
                    const wasAnswered = userAnswer !== null;
                    const isCorrect = userAnswer === q.correctAnswer;
                    return (
                      <div key={idx} className={`flex items-center justify-between p-3 rounded-lg ${
                        isCorrect ? 'bg-primary/5 border border-primary/30' : 'bg-destructive/5 border border-destructive/30'
                      }`}>
                        <div className="flex items-center gap-3">
                          {isCorrect ? (
                            <CheckCircle2 className="w-5 h-5 text-primary" />
                          ) : (
                            <XCircle className="w-5 h-5 text-destructive" />
                          )}
                          <div>
                            <p className="text-sm font-medium text-foreground line-clamp-1">Question {idx + 1}</p>
                            <p className="text-xs text-muted-foreground line-clamp-1">{q.question}</p>
                          </div>
                        </div>
                        <Badge variant="outline" className="text-xs">{q.points} pts</Badge>
                      </div>
                    );
                  })}
                </div>
              </Card>
            </div>
          )}

          {/* Flashcards Setup State */}
          {gameState === "flashcards" && (
            <div className="space-y-6">
              <Card className="p-6">
                <h3 className="text-xl font-semibold mb-4 flex items-center gap-2">
                  <Layers className="w-5 h-5 text-primary" />
                  Generate Flashcards
                </h3>

                <Tabs value={flashcardSource} onValueChange={(v) => setFlashcardSource(v as "topic" | "document")}>
                  <TabsList className="mb-4">
                    <TabsTrigger value="topic">By Topic</TabsTrigger>
                    <TabsTrigger value="document">From Document</TabsTrigger>
                  </TabsList>

                  <TabsContent value="topic" className="space-y-4">
                    <div>
                      <Label>Subject *</Label>
                      <Select value={flashcardSubject} onValueChange={(v) => { setFlashcardSubject(v); setFlashcardTopic(""); }}>
                        <SelectTrigger><SelectValue placeholder="Select a subject" /></SelectTrigger>
                        <SelectContent>
                          {SUBJECTS.map(s => (<SelectItem key={s.value} value={s.value}>{s.value}</SelectItem>))}
                        </SelectContent>
                      </Select>
                    </div>
                    {(SUBJECTS.find(s => s.value === flashcardSubject)?.topics || []).length > 0 && (
                      <div>
                        <Label>Topic (Optional)</Label>
                        <Select value={flashcardTopic} onValueChange={setFlashcardTopic}>
                          <SelectTrigger><SelectValue placeholder="Select a topic" /></SelectTrigger>
                          <SelectContent>
                            {(SUBJECTS.find(s => s.value === flashcardSubject)?.topics || []).map(t => (
                              <SelectItem key={t} value={t}>{t}</SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                    )}
                  </TabsContent>

                  <TabsContent value="document" className="space-y-4">
                    <div>
                      <Label>Upload Document (TXT, PDF, DOC, DOCX, JPG, PNG)</Label>
                      <Input type="file" accept=".txt,.pdf,.doc,.docx,.jpg,.jpeg,.png" onChange={handleFlashcardFileUpload} />
                    </div>
                    <div>
                      <Label>Or Paste Document Text</Label>
                      <Textarea
                        value={flashcardDocText}
                        onChange={(e) => setFlashcardDocText(e.target.value)}
                        placeholder="Paste your study material, notes, or textbook content here..."
                        className="min-h-[150px]"
                      />
                    </div>
                  </TabsContent>
                </Tabs>

                <div className="mt-4">
                  <Label>Number of Flashcards</Label>
                  <Select value={flashcardCount.toString()} onValueChange={(v) => setFlashcardCount(parseInt(v))}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="10">10 Cards</SelectItem>
                      <SelectItem value="15">15 Cards</SelectItem>
                      <SelectItem value="20">20 Cards</SelectItem>
                      <SelectItem value="30">30 Cards</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                {/* Validation message */}
                {(flashcardSource === "topic" && !flashcardSubject) && (
                  <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg text-sm text-amber-700 mt-4">
                    ℹ️ Please select a subject to generate flashcards
                  </div>
                )}
                {(flashcardSource === "document" && !flashcardDocText.trim() && !flashcardFile) && (
                  <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg text-sm text-amber-700 mt-4">
                    ℹ️ Please upload a document or paste text to generate flashcards
                  </div>
                )}

                <div className="flex gap-3 mt-6">
                  <Button 
                    onClick={generateFlashcards} 
                    disabled={isGeneratingFlashcards || (flashcardSource === "topic" && !flashcardSubject) || (flashcardSource === "document" && !flashcardDocText.trim() && !flashcardFile)}
                  >
                    {isGeneratingFlashcards ? (
                      <>
                        <div className="w-4 h-4 border-2 border-background border-t-transparent rounded-full animate-spin mr-2" />
                        Generating...
                      </>
                    ) : (
                      <>
                        <Sparkles className="w-4 h-4 mr-2" />
                        Generate Flashcards
                      </>
                    )}
                  </Button>
                  <Button variant="outline" onClick={() => setGameState("flashcard-decks")}>
                    <History className="w-4 h-4 mr-2" />
                    My Decks ({flashcardDecks.length})
                  </Button>
                  <Button variant="outline" onClick={() => setGameState("menu")}>Cancel</Button>
                </div>
              </Card>
            </div>
          )}

          {/* Flashcard View State */}
          {gameState === "flashcard-view" && generatedFlashcards.length > 0 && (
            <div className="space-y-4 sm:space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 sm:gap-0">
                <h3 className="text-lg sm:text-xl font-semibold flex items-center gap-2">
                  <Layers className="w-4 h-4 sm:w-5 sm:h-5 text-primary" />
                  Flashcards
                </h3>
                <div className="flex gap-2">
                  <Badge variant="outline" className="text-[10px] sm:text-xs">{currentCardIndex + 1} / {generatedFlashcards.length}</Badge>
                  <Button variant="outline" size="sm" className="text-xs h-8 sm:h-9" onClick={() => setGameState("flashcards")}>Back</Button>
                </div>
              </div>

              {/* Flashcard */}
              <div
                className="cursor-pointer perspective-1000"
                onClick={() => setIsFlipped(!isFlipped)}
              >
                 <Card className={`p-4 sm:p-8 min-h-[200px] sm:min-h-[240px] md:min-h-[280px] lg:min-h-[300px] flex items-center justify-center text-center transition-all duration-500 ${
                  isFlipped ? "bg-primary/5 border-primary/30" : "bg-card"
                }`}>
                  <div className="space-y-3 sm:space-y-4">
                    <Badge variant={isFlipped ? "default" : "outline"} className="mb-2 sm:mb-4 text-[9px] sm:text-xs">
                      {isFlipped ? "Answer" : "Question"}
                    </Badge>
                    <p className="text-base sm:text-lg md:text-xl font-medium text-foreground leading-relaxed">
                      {isFlipped ? generatedFlashcards[currentCardIndex].back : generatedFlashcards[currentCardIndex].front}
                    </p>
                    <p className="text-[10px] sm:text-xs text-muted-foreground mt-2 sm:mt-4">
                      {isFlipped ? "Click to see question" : "Click to reveal answer"}
                    </p>
                  </div>
                </Card>
              </div>

              {/* Navigation */}
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  className="text-xs h-8 sm:h-9"
                  onClick={() => { setCurrentCardIndex(Math.max(0, currentCardIndex - 1)); setIsFlipped(false); }}
                  disabled={currentCardIndex === 0}
                >
                  <ChevronLeft className="w-3 h-3 sm:w-4 sm:h-4 mr-0.5 sm:mr-1" />
                  <span className="hidden sm:inline">Previous</span>
                </Button>
                <div className="flex gap-1 sm:gap-2">
                  <Button variant="ghost" size="sm" className="text-xs h-8 sm:h-9" onClick={() => setIsFlipped(!isFlipped)}>
                    <RotateCw className="w-3 h-3 sm:w-4 sm:h-4 mr-0.5 sm:mr-1" />
                    <span className="hidden sm:inline">Flip</span>
                  </Button>
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  className="text-xs h-8 sm:h-9"
                  onClick={() => { setCurrentCardIndex(Math.min(generatedFlashcards.length - 1, currentCardIndex + 1)); setIsFlipped(false); }}
                  disabled={currentCardIndex === generatedFlashcards.length - 1}
                >
                  <span className="hidden sm:inline">Next</span>
                  <ChevronRight className="w-3 h-3 sm:w-4 sm:h-4 ml-0 sm:ml-1" />
                </Button>
              </div>

              {/* Progress dots */}
              <div className="flex justify-center gap-0.5 sm:gap-1 flex-wrap">
                {generatedFlashcards.map((_, idx) => (
                  <button
                    key={idx}
                    className={`w-2.5 h-2.5 rounded-full transition-colors ${
                      idx === currentCardIndex ? "bg-primary" : "bg-muted"
                    }`}
                    onClick={() => { setCurrentCardIndex(idx); setIsFlipped(false); }}
                  />
                ))}
              </div>
            </div>
          )}

          {/* Flashcard Decks State */}
          {gameState === "flashcard-decks" && (
            <div className="space-y-6">
              <div className="flex items-center justify-between">
                <h3 className="text-xl font-semibold flex items-center gap-2">
                  <Layers className="w-5 h-5 text-primary" />
                  My Flashcard Decks
                </h3>
                <div className="flex gap-2">
                  <Button variant="outline" onClick={() => setGameState("flashcards")}>
                    <Plus className="w-4 h-4 mr-2" />
                    New Deck
                  </Button>
                  <Button variant="outline" onClick={() => setGameState("menu")}>Back</Button>
                </div>
              </div>

              {!user ? (
                <Card className="p-6 text-center">
                  <p className="text-muted-foreground mb-4">Sign in to view your flashcard decks</p>
                  <Button onClick={() => navigate("/auth")}>Sign In</Button>
                </Card>
              ) : flashcardDecks.length === 0 ? (
                <Card className="p-6 text-center">
                  <Layers className="w-12 h-12 mx-auto mb-3 text-muted-foreground" />
                  <p className="text-muted-foreground">No flashcard decks yet. Generate your first deck!</p>
                </Card>
              ) : (
                <div className="space-y-3">
                  {flashcardDecks.map((deck) => (
                    <Card key={deck.id} className="p-4">
                      <div className="flex items-center justify-between">
                        <div className="flex-1">
                          <p className="font-medium text-foreground">{deck.title}</p>
                          <div className="flex items-center gap-2 mt-1">
                            <Badge variant="outline" className="text-xs">{deck.subject}</Badge>
                            {deck.topic && <Badge variant="outline" className="text-xs">{deck.topic}</Badge>}
                            <span className="text-xs text-muted-foreground">{deck.total_cards} cards</span>
                            <span className="text-xs text-muted-foreground">
                              {new Date(deck.created_at).toLocaleDateString()}
                            </span>
                          </div>
                        </div>
                        <div className="flex gap-2">
                          <Button size="sm" onClick={() => viewDeck(deck.id)}>
                            <Eye className="w-4 h-4 mr-1" />
                            Study
                          </Button>
                          <Button size="sm" variant="destructive" onClick={() => deleteDeck(deck.id)}>
                            <Trash2 className="w-4 h-4" />
                          </Button>
                        </div>
                      </div>
                    </Card>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
