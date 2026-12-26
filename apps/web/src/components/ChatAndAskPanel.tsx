"use client";

import { Bot, MessageSquare, Send, Sparkles } from "lucide-react";
import Link from "next/link";
import { useState, type FormEvent } from "react";
import { api, ApiError, type ChatItem } from "../lib/api";
import { useAuthStore } from "../store/authStore";
import { EmptyState } from "./ui/StateViews";

export function ChatAndAskPanel({
  matchId,
  messages,
}: {
  matchId: string;
  messages: ChatItem[];
}) {
  const { user, token } = useAuthStore();

  // Chat state
  const [chatText, setChatText] = useState("");
  const [sendingChat, setSendingChat] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);

  // Ask the Match state
  const [question, setQuestion] = useState("");
  const [asking, setAsking] = useState(false);
  const [answer, setAnswer] = useState<string | null>(null);
  const [askError, setAskError] = useState<string | null>(null);

  const handleChatSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!token || !chatText.trim()) return;
    setSendingChat(true);
    setChatError(null);
    try {
      await api.postChat(matchId, chatText.trim(), token);
      setChatText("");
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.status === 429 && err.retryAfter) {
          setChatError(
            `Rate limited: please wait ${err.retryAfter}s before sending another message.`
          );
        } else {
          setChatError(err.message);
        }
      } else {
        setChatError("Failed to send message");
      }
    } finally {
      setSendingChat(false);
    }
  };

  const handleAskSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!token || !question.trim()) return;
    setAsking(true);
    setAskError(null);
    try {
      const res = await api.askMatch(matchId, question.trim(), token);
      setAnswer(res.answer);
    } catch (err) {
      setAskError(
        err instanceof ApiError ? err.message : "Failed to get answer"
      );
    } finally {
      setAsking(false);
    }
  };

  return (
    <div className="space-y-4">
      <section
        aria-label="Ask the Match AI"
        className="rounded-xl border border-slate-800 bg-[#0d1424] p-4"
      >
        <div className="mb-2 flex items-center gap-2">
          <Sparkles className="h-4 w-4 text-[#00e676]" aria-hidden="true" />
          <h2 className="text-base font-semibold text-white">Ask the Match</h2>
        </div>
        <p className="mb-3 text-xs text-slate-400">
          Grounded answers from live match data (score, top scorer, run rate,
          target, bowler, previous over).
        </p>

        {!user ? (
          <p className="text-xs text-slate-300">
            <Link href="/login" className="font-semibold text-[#00e676] underline">
              Log in
            </Link>{" "}
            to ask the match assistant.
          </p>
        ) : (
          <form onSubmit={handleAskSubmit} className="space-y-2">
            <div className="flex gap-2">
              <input
                type="text"
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                placeholder="e.g. Who is the top scorer?"
                aria-label="Ask the Match question"
                maxLength={400}
                className="flex-1 rounded-lg border border-slate-700 bg-[#070b14] px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:border-[#00e676] focus:outline-none"
              />
              <button
                type="submit"
                disabled={asking || question.trim().length < 2}
                className="rounded-lg bg-[#00e676] px-3 py-2 text-sm font-semibold text-[#070b14] hover:bg-[#00c864] disabled:opacity-50"
              >
                {asking ? "..." : "Ask"}
              </button>
            </div>
          </form>
        )}

        {askError && (
          <p role="alert" className="mt-2 text-xs text-red-300">
            {askError}
          </p>
        )}
        {answer && (
          <div className="mt-3 flex gap-2 rounded-lg border border-slate-800 bg-[#070b14] p-3 text-xs text-slate-200">
            <Bot className="mt-0.5 h-4 w-4 shrink-0 text-[#00e676]" aria-hidden="true" />
            <p className="whitespace-pre-wrap leading-relaxed">{answer}</p>
          </div>
        )}
      </section>

      <section
        aria-label="Fan Chat"
        className="flex flex-col rounded-xl border border-slate-800 bg-[#0d1424] p-4"
      >
        <div className="mb-3 flex items-center gap-2">
          <MessageSquare className="h-4 w-4 text-[#00e676]" aria-hidden="true" />
          <h2 className="text-base font-semibold text-white">Fan Chat</h2>
        </div>

        <div className="mb-3 h-72 space-y-2.5 overflow-y-auto pr-1">
          {messages.length === 0 ? (
            <EmptyState
              title="No messages yet"
              description="Be the first fan to cheer in chat."
            />
          ) : (
            messages.map((m) => (
              <div
                key={m.id}
                className="flex items-start gap-2.5 rounded-lg border border-slate-800/70 bg-[#070b14]/80 p-2.5"
              >
                <span
                  aria-hidden="true"
                  className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#00e676]/15 text-xs font-bold text-[#00e676]"
                >
                  {m.userName.slice(0, 2).toUpperCase()}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="truncate text-xs font-semibold text-white">
                      {m.userName}
                    </span>
                    <span className="shrink-0 text-[10px] text-slate-500 tabular-nums">
                      {new Date(m.createdAt).toLocaleTimeString([], {
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </span>
                  </div>
                  <p className="mt-0.5 break-words text-xs text-slate-200">
                    {m.text}
                  </p>
                </div>
              </div>
            ))
          )}
        </div>

        {!user ? (
          <p className="text-xs text-slate-300">
            <Link href="/login" className="font-semibold text-[#00e676] underline">
              Log in
            </Link>{" "}
            to join fan chat.
          </p>
        ) : (
          <form onSubmit={handleChatSubmit} className="space-y-1.5">
            <div className="flex gap-2">
              <input
                type="text"
                value={chatText}
                onChange={(e) => setChatText(e.target.value)}
                placeholder="Say something (1–300 chars)..."
                aria-label="Fan chat message"
                maxLength={300}
                className="flex-1 rounded-lg border border-slate-700 bg-[#070b14] px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:border-[#00e676] focus:outline-none"
              />
              <button
                type="submit"
                disabled={sendingChat || chatText.trim().length === 0}
                aria-label="Send chat message"
                className="inline-flex items-center justify-center rounded-lg bg-[#00e676] px-3 py-2 text-sm font-semibold text-[#070b14] hover:bg-[#00c864] disabled:opacity-50"
              >
                <Send className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
            {chatError && (
              <p role="alert" className="text-xs text-red-300">
                {chatError}
              </p>
            )}
          </form>
        )}
      </section>
    </div>
  );
}
