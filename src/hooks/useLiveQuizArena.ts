import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import type { ArenaQuestionDistribution } from "@/types/clinicalArena";
import {
  computeServerClockOffsetMs,
  fetchLiveQuizDistribution,
  fetchLiveQuizParticipants,
  fetchLiveQuizQuestions,
  fetchLiveQuizRoom,
  fetchLiveQuizSessionReport,
  heartbeatLiveQuizParticipant,
  hostControlLiveQuiz,
  leaveLiveQuizRoom,
  submitLiveQuizAnswer,
  toggleLiveQuizReady,
  type LiveQuizParticipant,
  type LiveQuizQuestion,
  type LiveQuizRoom,
  type LiveQuizSessionReport,
} from "@/lib/liveQuizService";
import { clinicalArenaAudio } from "@/lib/clinicalArenaAudio";
import { toast } from "sonner";

export function useLiveQuizArena(quizId: string | undefined) {
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const [quiz, setQuiz] = useState<LiveQuizRoom | null>(null);
  const [questions, setQuestions] = useState<LiveQuizQuestion[]>([]);
  const [participants, setParticipants] = useState<LiveQuizParticipant[]>([]);
  const [distribution, setDistribution] = useState<ArenaQuestionDistribution | null>(null);
  const [report, setReport] = useState<LiveQuizSessionReport | null>(null);
  const [serverOffsetMs, setServerOffsetMs] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [phaseCountdownSec, setPhaseCountdownSec] = useState(0);
  const [submittedByQuestion, setSubmittedByQuestion] = useState<
    Record<
      string,
      {
        submitted: boolean;
        response_time_ms: number;
        is_correct: boolean | null;
        points_earned: number | null;
      }
    >
  >({});

  const [isMuted, setIsMuted] = useState(false);
  const [volume, setVolume] = useState(0.7);
  const [reducedMotion, setReducedMotion] = useState(false);

  const prevPhaseRef = useRef<string | null>(null);
  const prevQuestionIdxRef = useRef<number | null>(null);
  const hostAutoLockRef = useRef<string | null>(null);
  const broadcastRef = useRef<ReturnType<typeof supabase.channel> | null>(null);

  const isHost = Boolean(currentUserId && quiz && quiz.creator_id === currentUserId);
  const activeQuestionIndex = quiz?.current_question_index ?? 0;
  const activeQuestion = questions[activeQuestionIndex] ?? null;

  const loadAll = useCallback(async () => {
    if (!quizId) return;
    try {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      setCurrentUserId(user?.id ?? null);

      const [{ quiz: loadedQuiz }, loadedQuestions, loadedParts, { data: srvNow }] =
        await Promise.all([
          fetchLiveQuizRoom(quizId),
          fetchLiveQuizQuestions(quizId),
          fetchLiveQuizParticipants(quizId),
          supabase.rpc("live_quiz_server_now" as never),
        ]);

      setServerOffsetMs(
        computeServerClockOffsetMs(typeof srvNow === "string" ? srvNow : null)
      );
      setQuiz(loadedQuiz);
      setQuestions(loadedQuestions);
      setParticipants(loadedParts);

      const currentQ = loadedQuestions[loadedQuiz.current_question_index ?? 0];
      if (currentQ && loadedQuiz.phase !== "lobby") {
        const dist = await fetchLiveQuizDistribution(quizId, currentQ.id).catch(() => null);
        if (dist) setDistribution(dist);
      }

      if (loadedQuiz.phase === "completed" || loadedQuiz.status === "completed") {
        const rep = await fetchLiveQuizSessionReport(quizId).catch(() => null);
        if (rep) setReport(rep);
      }

      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load live quiz");
    } finally {
      setLoading(false);
    }
  }, [quizId]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  // Sync server clock using a lightweight RPC/select timestamp if needed
  useEffect(() => {
    if (!quizId) return;
    let active = true;
    const poll = setInterval(() => {
      if (active) loadAll();
    }, 4000);
    const hb = setInterval(() => {
      if (active) heartbeatLiveQuizParticipant(quizId).catch(() => {});
    }, 12000);
    return () => {
      active = false;
      clearInterval(poll);
      clearInterval(hb);
    };
  }, [quizId, loadAll]);

  // Realtime DB subscriptions + broadcast channel
  useEffect(() => {
    if (!quizId) return;
    const channel = supabase
      .channel(`live-quiz-arena-${quizId}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "live_quizzes",
          filter: `id=eq.${quizId}`,
        },
        () => {
          loadAll();
        }
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "live_quiz_participants",
          filter: `quiz_id=eq.${quizId}`,
        },
        () => {
          fetchLiveQuizParticipants(quizId)
            .then(setParticipants)
            .catch(() => {});
        }
      )
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "live_quiz_answers",
          filter: `quiz_id=eq.${quizId}`,
        },
        () => {
          if (activeQuestion?.id) {
            fetchLiveQuizDistribution(quizId, activeQuestion.id)
              .then(setDistribution)
              .catch(() => {});
          }
        }
      )
      .on("broadcast", { event: "quiz_sync" }, () => {
        loadAll();
      })
      .subscribe();

    broadcastRef.current = channel;
    return () => {
      broadcastRef.current = null;
      supabase.removeChannel(channel);
    };
  }, [quizId, activeQuestion?.id, loadAll]);

  // Audio SFX & music stage transitions
  useEffect(() => {
    if (!quiz) return;
    const stageMap: Record<string, "lobby" | "countdown" | "exam" | "leaderboard"> = {
      lobby: "lobby",
      countdown: "countdown",
      transition: "countdown",
      question_active: "exam",
      reveal: "exam",
      paused: "exam",
      completed: "leaderboard",
    };

    const prevPhase = prevPhaseRef.current;
    const prevIdx = prevQuestionIdxRef.current;

    if (prevPhase !== quiz.phase) {
      if (quiz.phase === "countdown") {
        clinicalArenaAudio.playSfx("starting_bell", quiz.audio_settings);
      } else if (quiz.phase === "question_active") {
        clinicalArenaAudio.playSfx(
          prevPhase === "countdown" ? "start_signal" : "question_transition",
          quiz.audio_settings
        );
      } else if (quiz.phase === "reveal" && activeQuestion && submittedByQuestion[activeQuestion.id]) {
        const sub = submittedByQuestion[activeQuestion.id];
        if (sub.is_correct === true) {
          clinicalArenaAudio.playSfx("correct", quiz.audio_settings);
        } else if (sub.is_correct === false) {
          clinicalArenaAudio.playSfx("incorrect", quiz.audio_settings);
        }
      } else if (quiz.phase === "completed") {
        clinicalArenaAudio.playSfx("leaderboard_reveal", quiz.audio_settings);
      }
      prevPhaseRef.current = quiz.phase;
    }

    if (prevIdx !== quiz.current_question_index) {
      prevQuestionIdxRef.current = quiz.current_question_index;
    }

    if (!isMuted) {
      clinicalArenaAudio.syncBackgroundMusic(
        quiz.audio_settings,
        stageMap[quiz.phase] ?? "lobby"
      );
    } else {
      clinicalArenaAudio.stopMusic();
    }
  }, [quiz, isMuted, activeQuestion, submittedByQuestion]);

  // Countdown / Transition overlay ticker
  useEffect(() => {
    if (!quiz) return;
    if (quiz.phase !== "countdown" && quiz.phase !== "transition") {
      setPhaseCountdownSec(0);
      return;
    }
    const targetIso =
      quiz.phase === "countdown" ? quiz.countdown_ends_at : quiz.transition_ends_at;
    let lastTickInt = -1;
    const tick = () => {
      if (!targetIso) {
        setPhaseCountdownSec(0);
        return;
      }
      const sec = Math.max(0, (Date.parse(targetIso) - (Date.now() + serverOffsetMs)) / 1000);
      setPhaseCountdownSec(sec);
      const rounded = Math.ceil(sec);
      if (rounded > 0 && rounded <= 3 && rounded !== lastTickInt) {
        lastTickInt = rounded;
        clinicalArenaAudio.playSfx("countdown_tick", quiz.audio_settings);
      }
    };
    tick();
    const id = setInterval(tick, 200);
    return () => clearInterval(id);
  }, [quiz, serverOffsetMs]);

  // Host automatic phase progression driver
  useEffect(() => {
    if (!quiz || !isHost || !quizId) return;

    const runAction = async (
      lockKey: string,
      action:
        | "activate_question"
        | "reveal_stage"
        | "start_transition"
        | "complete",
      payload?: Record<string, unknown>
    ) => {
      if (hostAutoLockRef.current === lockKey) return;
      hostAutoLockRef.current = lockKey;
      try {
        await hostControlLiveQuiz(quizId, action, payload ?? {});
        broadcastRef.current?.send({
          type: "broadcast",
          event: "quiz_sync",
          payload: { action },
        });
        await loadAll();
      } catch {
        hostAutoLockRef.current = null;
      }
    };

    const checkInterval = setInterval(() => {
      const now = Date.now() + serverOffsetMs;

      if (quiz.phase === "countdown" && quiz.countdown_ends_at) {
        if (now >= Date.parse(quiz.countdown_ends_at)) {
          runAction(`cd-${quiz.countdown_ends_at}`, "activate_question", {
            question_index: 0,
          });
        }
      } else if (quiz.phase === "transition" && quiz.transition_ends_at) {
        if (now >= Date.parse(quiz.transition_ends_at)) {
          const nextIdx = (quiz.current_question_index ?? 0) + 1;
          runAction(
            `tr-${quiz.current_question_index}-${quiz.transition_ends_at}`,
            nextIdx < questions.length ? "activate_question" : "complete",
            nextIdx < questions.length ? { question_index: nextIdx } : {}
          );
        }
      } else if (quiz.phase === "question_active") {
        const expired =
          quiz.question_ends_at &&
          now >= Date.parse(quiz.question_ends_at) + 300;
        const everyoneAnswered =
          quiz.progression_mode === "all_submitted" &&
          distribution &&
          distribution.total_participants > 0 &&
          distribution.submitted_count >= distribution.total_participants;

        if (
          (quiz.progression_mode === "auto_timer" && expired) ||
          (quiz.progression_mode === "all_submitted" && (expired || everyoneAnswered))
        ) {
          const lockKey = `qexp-${quiz.current_question_index}-${quiz.question_ends_at}`;
          if (quiz.reveal_answers_mode === "after_question") {
            runAction(lockKey, "reveal_stage", {
              chart_revealed: true,
              answer_revealed: true,
              explanation_revealed: true,
            });
          } else {
            const isLast = (quiz.current_question_index ?? 0) + 1 >= questions.length;
            runAction(lockKey, isLast ? "complete" : "start_transition");
          }
        }
      }
    }, 350);

    return () => clearInterval(checkInterval);
  }, [quiz, isHost, quizId, serverOffsetMs, questions.length, distribution, loadAll]);

  // Also auto-advance out of reveal stage after 3.8s when auto_timer or all_submitted is selected
  useEffect(() => {
    if (!quiz || !isHost || !quizId || quiz.phase !== "reveal") return;
    if (quiz.progression_mode === "host_manual") return;

    const timer = setTimeout(async () => {
      const lockKey = `rev-${quiz.current_question_index}`;
      if (hostAutoLockRef.current === lockKey) return;
      hostAutoLockRef.current = lockKey;
      const isLast = (quiz.current_question_index ?? 0) + 1 >= questions.length;
      try {
        await hostControlLiveQuiz(quizId, isLast ? "complete" : "start_transition");
        broadcastRef.current?.send({
          type: "broadcast",
          event: "quiz_sync",
          payload: { action: "advance_from_reveal" },
        });
        await loadAll();
      } catch {
        hostAutoLockRef.current = null;
      }
    }, 3800);

    return () => clearTimeout(timer);
  }, [quiz, isHost, quizId, questions.length, loadAll]);

  const handleHostAction = useCallback(
    async (
      action:
        | "start_countdown"
        | "activate_question"
        | "reveal_stage"
        | "start_transition"
        | "pause"
        | "resume"
        | "extend_timer"
        | "toggle_lock"
        | "kick_participant"
        | "complete",
      payload?: Record<string, unknown>
    ) => {
      if (!quizId) return;
      try {
        const updated = await hostControlLiveQuiz(quizId, action, payload ?? {});
        setQuiz(updated);
        broadcastRef.current?.send({
          type: "broadcast",
          event: "quiz_sync",
          payload: { action },
        });
        await loadAll();
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Host control action failed");
      }
    },
    [quizId, loadAll]
  );

  const handleSubmitAnswer = useCallback(
    async (payload: {
      selectedIndex?: number;
      selectedIndices?: number[];
      text?: string;
      elapsed_ms?: number;
    }) => {
      if (!quizId || !activeQuestion || !quiz) return;
      try {
        const result = await submitLiveQuizAnswer(
          quizId,
          activeQuestion.id,
          activeQuestionIndex,
          payload
        );
        setSubmittedByQuestion((prev) => ({
          ...prev,
          [activeQuestion.id]: result,
        }));
        broadcastRef.current?.send({
          type: "broadcast",
          event: "quiz_sync",
          payload: { action: "answer_submitted" },
        });
        await loadAll();
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Failed to submit answer");
      }
    },
    [quizId, activeQuestion, quiz, activeQuestionIndex, loadAll]
  );

  const handleToggleReady = useCallback(
    async (ready: boolean) => {
      if (!quizId) return;
      try {
        await toggleLiveQuizReady(quizId, ready);
        await loadAll();
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Failed to update ready state");
      }
    },
    [quizId, loadAll]
  );

  const handleLeave = useCallback(async () => {
    clinicalArenaAudio.stopMusic();
    if (quizId) {
      await leaveLiveQuizRoom(quizId).catch(() => {});
    }
  }, [quizId]);

  const handleToggleMute = useCallback(() => {
    setIsMuted((prev) => {
      const next = !prev;
      clinicalArenaAudio.setUserMuted(next);
      return next;
    });
  }, []);

  const handleChangeVolume = useCallback((v: number) => {
    setVolume(v);
    clinicalArenaAudio.setUserVolume(v);
  }, []);

  const activeQuestionId = activeQuestion?.id ?? null;
  const quizPhase = quiz?.phase ?? null;
  const resolvedQuizId = quiz?.id ?? null;

  // Refresh submitted question answers correctness when reveal triggers
  useEffect(() => {
    if (!resolvedQuizId || !activeQuestionId || quizPhase !== "reveal" || !currentUserId) return;
    supabase
      .from("live_quiz_answers")
      .select("is_correct, points_earned, response_time_ms")
      .eq("quiz_id", resolvedQuizId)
      .eq("question_id", activeQuestionId)
      .eq("user_id", currentUserId)
      .maybeSingle()
      .then(({ data }) => {
        if (data) {
          setSubmittedByQuestion((prev) => ({
            ...prev,
            [activeQuestionId]: {
              submitted: true,
              response_time_ms: Number(data.response_time_ms ?? 0),
              is_correct: Boolean(data.is_correct),
              points_earned: Number(data.points_earned ?? 0),
            },
          }));
        }
      });
  }, [quizPhase, resolvedQuizId, activeQuestionId, currentUserId]);

  return {
    currentUserId,
    quiz,
    questions,
    activeQuestion,
    activeQuestionIndex,
    participants,
    distribution,
    report,
    isHost,
    serverOffsetMs,
    phaseCountdownSec,
    mySubmittedResult: activeQuestion ? submittedByQuestion[activeQuestion.id] ?? null : null,
    loading,
    error,
    isMuted,
    volume,
    reducedMotion,
    handleToggleMute,
    handleChangeVolume,
    onToggleReducedMotion: () => setReducedMotion((v) => !v),
    handleHostAction,
    handleSubmitAnswer,
    handleToggleReady,
    handleLeave,
    reload: loadAll,
  };
}
