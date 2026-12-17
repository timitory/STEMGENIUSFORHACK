import { useState } from "react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { BarChart3, CheckCircle2, Lock, Plus, Trash2, XCircle } from "lucide-react";

export interface ClassroomPollOption {
  id: string;
  label: string;
}

export interface ClassroomPollState {
  id: string;
  question: string;
  options: ClassroomPollOption[];
  votes: Record<string, string>; // userId -> optionId
  isOpen: boolean;
  createdAt: string;
  createdByName: string;
}

export type ClassroomPollMessage =
  | { kind: "poll_launch"; poll: ClassroomPollState }
  | { kind: "poll_vote"; pollId: string; userId: string; userName: string; optionId: string }
  | { kind: "poll_close"; pollId: string }
  | { kind: "poll_clear"; pollId: string }
  | { kind: "poll_request_snapshot"; fromUserId: string }
  | { kind: "poll_snapshot"; targetUserId?: string; poll: ClassroomPollState | null };

interface ClassroomPollPanelProps {
  userId: string;
  isHost: boolean;
  activePoll: ClassroomPollState | null;
  onLaunchPoll: (question: string, optionLabels: string[]) => void;
  onVote: (pollId: string, optionId: string) => void;
  onClosePoll: (pollId: string) => void;
  onClearPoll: (pollId: string) => void;
}

export function ClassroomPollPanel({
  userId,
  isHost,
  activePoll,
  onLaunchPoll,
  onVote,
  onClosePoll,
  onClearPoll,
}: ClassroomPollPanelProps) {
  const [question, setQuestion] = useState("");
  const [optionInputs, setOptionInputs] = useState<string[]>(["", ""]);
  const [showBuilder, setShowBuilder] = useState(false);

  const handleAddOption = () => {
    if (optionInputs.length >= 6) return;
    setOptionInputs((prev) => [...prev, ""]);
  };

  const handleRemoveOption = (idx: number) => {
    if (optionInputs.length <= 2) return;
    setOptionInputs((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleSubmitPoll = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedQ = question.trim();
    const validOpts = optionInputs.map((o) => o.trim()).filter(Boolean);
    if (!trimmedQ || validOpts.length < 2) return;
    onLaunchPoll(trimmedQ, validOpts);
    setQuestion("");
    setOptionInputs(["", ""]);
    setShowBuilder(false);
  };

  const totalVotes = activePoll ? Object.keys(activePoll.votes).length : 0;
  const myVoteOptionId = activePoll ? activePoll.votes[userId] : undefined;

  return (
    <div className="flex-1 p-3 overflow-y-auto space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h4 className="text-xs font-bold text-foreground flex items-center gap-1.5">
            <BarChart3 className="w-3.5 h-3.5 text-primary" />
            Live Classroom Polls
          </h4>
          <p className="text-[11px] text-muted-foreground">
            Real-time interactive voting for all attendees
          </p>
        </div>
        {isHost && (!activePoll || !activePoll.isOpen) && !showBuilder && (
          <Button
            type="button"
            size="sm"
            onClick={() => setShowBuilder(true)}
            className="h-7 px-2.5 text-[11px] gap-1"
          >
            <Plus className="w-3 h-3" />
            New Poll
          </Button>
        )}
      </div>

      {/* Host Poll Builder */}
      {isHost && (showBuilder || !activePoll) && (
        <Card className="p-3 glass-card border-primary/30 space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-foreground">Create Live Poll</span>
            {activePoll && (
              <button
                type="button"
                onClick={() => setShowBuilder(false)}
                className="text-[11px] text-muted-foreground hover:text-foreground"
              >
                Cancel
              </button>
            )}
          </div>
          <form onSubmit={handleSubmitPoll} className="space-y-2.5">
            <Input
              required
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder="Ask a live poll question..."
              className="h-8 text-xs bg-background/80"
            />
            <div className="space-y-1.5">
              {optionInputs.map((opt, idx) => (
                <div key={idx} className="flex items-center gap-1.5">
                  <Input
                    required
                    value={opt}
                    onChange={(e) =>
                      setOptionInputs((prev) => prev.map((v, i) => (i === idx ? e.target.value : v)))
                    }
                    placeholder={`Option ${idx + 1}`}
                    className="h-8 text-xs bg-background/80"
                  />
                  {optionInputs.length > 2 && (
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      onClick={() => handleRemoveOption(idx)}
                      className="h-8 w-8 text-muted-foreground hover:text-destructive shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </Button>
                  )}
                </div>
              ))}
            </div>
            <div className="flex items-center justify-between gap-2 pt-1">
              {optionInputs.length < 6 ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={handleAddOption}
                  className="h-7 px-2 text-[11px] gap-1"
                >
                  <Plus className="w-3 h-3" /> Add Option
                </Button>
              ) : (
                <span />
              )}
              <Button type="submit" size="sm" className="h-8 px-3 text-xs font-semibold">
                Launch Poll Live
              </Button>
            </div>
          </form>
        </Card>
      )}

      {/* Active / Closed Poll Results Card */}
      {activePoll ? (
        <Card className="p-3.5 glass-card border-border/70 space-y-3">
          <div className="flex items-start justify-between gap-2">
            <div className="space-y-1 min-w-0">
              <div className="flex items-center gap-1.5">
                <Badge
                  className={
                    activePoll.isOpen
                      ? "bg-emerald-500/20 text-emerald-400 border-emerald-500/40 text-[10px]"
                      : "bg-secondary text-muted-foreground text-[10px]"
                  }
                >
                  {activePoll.isOpen ? "LIVE POLL" : "POLL CLOSED"}
                </Badge>
                <span className="text-[10px] text-muted-foreground">
                  {totalVotes} {totalVotes === 1 ? "vote" : "votes"}
                </span>
              </div>
              <h5 className="text-xs sm:text-sm font-bold text-foreground leading-snug break-words">
                {activePoll.question}
              </h5>
            </div>
          </div>

          <div className="space-y-2">
            {activePoll.options.map((opt) => {
              const count = Object.values(activePoll.votes).filter((v) => v === opt.id).length;
              const pct = totalVotes > 0 ? Math.round((count / totalVotes) * 100) : 0;
              const isSelected = myVoteOptionId === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  disabled={!activePoll.isOpen}
                  onClick={() => onVote(activePoll.id, opt.id)}
                  className={`w-full text-left rounded-lg border p-2.5 transition-all relative overflow-hidden ${
                    isSelected
                      ? "border-primary bg-primary/10"
                      : activePoll.isOpen
                      ? "border-border/60 hover:border-primary/50 bg-background/50"
                      : "border-border/40 bg-background/30 cursor-default"
                  }`}
                >
                  <div
                    className="absolute inset-y-0 left-0 bg-primary/15 transition-all duration-300 pointer-events-none"
                    style={{ width: `${pct}%` }}
                  />
                  <div className="relative flex items-center justify-between gap-2 text-xs">
                    <span className="flex items-center gap-1.5 font-medium text-foreground min-w-0">
                      {isSelected && <CheckCircle2 className="w-3.5 h-3.5 text-primary shrink-0" />}
                      <span className="truncate">{opt.label}</span>
                    </span>
                    <span className="font-mono text-[11px] font-bold text-foreground shrink-0">
                      {pct}% ({count})
                    </span>
                  </div>
                </button>
              );
            })}
          </div>

          {!activePoll.isOpen && (
            <p className="text-[10px] text-muted-foreground flex items-center gap-1">
              <Lock className="w-3 h-3" /> Voting ended by host. Final results visible to all.
            </p>
          )}

          {isHost && (
            <div className="flex items-center gap-2 pt-2 border-t border-border/50">
              {activePoll.isOpen && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => onClosePoll(activePoll.id)}
                  className="h-7 text-[11px] flex-1 border-amber-500/40 text-amber-400"
                >
                  End Voting
                </Button>
              )}
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => onClearPoll(activePoll.id)}
                className="h-7 px-2 text-[11px] text-muted-foreground hover:text-destructive gap-1"
              >
                <XCircle className="w-3.5 h-3.5" />
                Clear
              </Button>
            </div>
          )}
        </Card>
      ) : (
        !isHost && (
          <div className="text-center py-10 text-muted-foreground space-y-2">
            <BarChart3 className="w-8 h-8 mx-auto text-muted-foreground/30" />
            <p className="text-xs">No active poll right now.</p>
            <p className="text-[11px]">When the host launches a poll, you can vote live here.</p>
          </div>
        )
      )}
    </div>
  );
}
