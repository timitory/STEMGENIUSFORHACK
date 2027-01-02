import { useParams } from "react-router-dom";
import { LiveQuizSessionController } from "@/components/liveQuiz/LiveQuizSessionController";

export const LiveQuizPlayer: React.FC = () => {
  const { quizId } = useParams<{ quizId: string }>();
  return <LiveQuizSessionController quizId={quizId} />;
};
