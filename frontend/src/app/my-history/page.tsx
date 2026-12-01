/* eslint-disable react-hooks/set-state-in-effect */
"use client";
import React, { useEffect, useState, useMemo } from "react";
import {
  ArrowLeft, Clock, FileText,
  Search, MessageCircle,
  Lock, ExternalLink
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { apiFetch, type DemoUser } from "@/lib/apiFetch";

interface Session {
  id: number;
  user_id: number;
  title: string;
  started_at: string;
  updated_at: string;
  username: string;
  full_name: string;
  badge_number: string;
  user_role: string;
  district: string;
  message_count: number;
}

interface Message {
  id: number;
  query: string;
  answer_english: string;
  answer_translated: string;
  confidence: number;
  language: string;
  created_at: string;
}

export default function MyHistoryPage() {
  const [sessions, setSessions] = useState<Session[]>([]);
  const [selectedSessionId, setSelectedSessionId] = useState<number | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [loading, setLoading] = useState(true);
  const [messagesLoading, setMessagesLoading] = useState(false);
  const [currentUser, setCurrentUser] = useState<DemoUser | null>(null);
  const [search, setSearch] = useState("");
  const router = useRouter();



  useEffect(() => {
    const token = sessionStorage.getItem("token") || "";
    const userStr = sessionStorage.getItem("user");
    if (!token || !userStr) { router.push("/login"); return; }
    setCurrentUser(JSON.parse(userStr));

    apiFetch<Session[]>("/api/sessions?mine=true", { token })
      .then(({ ok, data }) => {
        const sessionList: Session[] = ok && Array.isArray(data) ? data : [];
        setSessions(sessionList);
        if (sessionList.length > 0) setSelectedSessionId(sessionList[0].id);
        setLoading(false);
      })
      .catch(() => setLoading(false));

  }, [router]);

  useEffect(() => {
    if (!selectedSessionId) return;
    const token = sessionStorage.getItem("token") || "";
    let active = true;
    setMessages([]);
    setMessagesLoading(true);
    apiFetch<{ messages: Message[] }>(`/api/sessions/${selectedSessionId}`, { token })
      .then(({ ok, data }) => {
        if (!active) return;
        if (ok && data) {
          setMessages(data.messages || []);
        }
        setMessagesLoading(false);
      })
      .catch(() => { if (active) setMessagesLoading(false); });
    return () => { active = false; };
  }, [selectedSessionId]);

  const filteredSessions = useMemo(() => {
    return sessions.filter((s) =>
      s.title.toLowerCase().includes(search.toLowerCase())
    );
  }, [sessions, search]);

  const selectedSession = sessions.find((s) => s.id === selectedSessionId);

  const formatTime = (iso: string) =>
    new Date(iso).toLocaleString("en-IN", {
      day: "2-digit", month: "short", year: "numeric",
      hour: "2-digit", minute: "2-digit",
    });

  const resumeSessionInDashboard = (id: number) => {
    router.push(`/dashboard?session_id=${id}`);
  };

  return (
    <div className="min-h-screen bg-[#050806] text-[#e0e7ef] flex flex-col font-sans">
      {/* ── Header ── */}
      <header className="min-h-16 flex-wrap gap-3 py-3 border-b border-[#26372c] bg-[#0c140f]/90 backdrop-blur-xl flex items-center justify-between px-6 shadow-lg z-10 flex-shrink-0">
        <div className="flex items-center space-x-4">
          <Link
            href="/dashboard"
            className="p-2 bg-[#121f17] hover:bg-[#26372c] text-[#b3c4b7] hover:text-[#00ff88] rounded-xl border border-[#304639] hover:border-[rgba(0,255,136,0.2)] transition-all duration-300 flex items-center space-x-2 text-xs"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Dashboard</span>
          </Link>
          <div className="flex items-center space-x-2">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-[#00ff88] to-[#00cc6a] flex items-center justify-center shadow-lg text-[#050806]">
              <MessageCircle className="w-5 h-5" />
            </div>
            <div>
              <h1 className="font-bold text-base text-white">My chats</h1>
              <p className="text-[10px] text-[#9daf9f] uppercase tracking-wider">Saved investigation sessions</p>
            </div>
          </div>
        </div>

        {currentUser && (
          <div className="flex items-center space-x-3 text-xs">
            <div className="flex items-center space-x-1.5 px-3 py-1.5 rounded-xl border bg-[rgba(0,255,136,0.08)] text-[#00ff88] border-[rgba(0,255,136,0.15)]">
              <Lock className="w-3.5 h-3.5" />
              <span className="font-semibold">{currentUser.role}</span>
              {currentUser.district && <span className="opacity-60">· {currentUser.district}</span>}
            </div>
            <div className="text-[#9daf9f]">
              {currentUser.full_name} ({currentUser.badge_number})
            </div>
          </div>
        )}
      </header>

      <main className="flex flex-1 flex-col overflow-hidden md:flex-row">
        <div className="w-full md:w-[340px] border-r border-[#26372c] bg-[#0c140f] flex flex-col shadow-xl flex-shrink-0">
          <div className="p-3 border-b border-[#26372c]">
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-[#9daf9f]" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search my sessions..."
                className="w-full bg-[#121f17] border border-[#304639] rounded-xl pl-8 pr-3 py-2 text-xs text-[#e0e7ef] outline-none focus:border-[#00ff88] transition-all duration-300"
              />
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-2 space-y-1.5">
            {loading ? (
              <div className="p-6 text-center text-xs text-[#9daf9f]">
                Loading your sessions...
              </div>
            ) : filteredSessions.length === 0 ? (
              <div className="p-6 text-center text-xs text-[#9daf9f]">
                No sessions found.
              </div>
            ) : (
              filteredSessions.map((s) => (
                <div
                  key={s.id}
                  onClick={() => setSelectedSessionId(s.id)}
                  className={`p-3 rounded-xl border transition-all duration-300 cursor-pointer ${
                    selectedSessionId === s.id
                      ? "bg-[rgba(0,255,136,0.05)] border-[rgba(0,255,136,0.2)]"
                      : "bg-[#121f17]/40 border-[#26372c] hover:bg-[#121f17] hover:border-[#304639]"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2 mb-1">
                    <span className="font-medium text-xs text-white truncate flex-1">
                      {s.title}
                    </span>
                    <span className="text-[10px] text-[#9daf9f] flex items-center flex-shrink-0">
                      <Clock className="w-3 h-3 mr-0.5" />
                      {new Date(s.updated_at).toLocaleDateString("en-IN")}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-[10px] text-[#9daf9f]">
                    <span>Session #{s.id}</span>
                    <span className="flex items-center text-[#00ff88]">
                      <MessageCircle className="w-3 h-3 mr-1" />
                      {s.message_count || 0} messages
                    </span>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        {/* ── Right Panel: Messages ── */}
        <div className="flex-1 bg-[#050806] flex flex-col overflow-hidden">
          {selectedSession ? (
            <>
              <div className="px-6 py-4 border-b border-[#26372c] bg-[#0c140f] flex items-center justify-between flex-shrink-0">
                <div>
                  <h3 className="font-bold text-base text-white mb-1">
                    {selectedSession.title}
                  </h3>
                  <div className="flex items-center space-x-3 text-xs text-[#9daf9f]">
                    <span>Started {formatTime(selectedSession.started_at)}</span>
                    <span>•</span>
                    <span>Session #{selectedSession.id}</span>
                  </div>
                </div>
                <button
                  onClick={() => resumeSessionInDashboard(selectedSession.id)}
                  className="flex items-center space-x-2 bg-gradient-to-r from-[#00ff88] to-[#00cc6a] text-[#050806] font-semibold px-4 py-2 rounded-xl text-xs shadow hover:shadow-[0_0_15px_rgba(0,255,136,0.3)] transition-all"
                >
                  <ExternalLink className="w-4 h-4" />
                  <span>Resume in Dashboard</span>
                </button>
              </div>

              <div className="flex-1 overflow-y-auto p-6 space-y-4">
                {messagesLoading ? (
                  <div className="text-center text-[#9daf9f] text-sm">Loading session messages...</div>
                ) : messages.length === 0 ? (
                  <div className="text-[#9daf9f] text-sm text-center mt-10">
                    <FileText className="w-10 h-10 mx-auto mb-2 opacity-20" />
                    No messages recorded in this session.
                  </div>
                ) : (
                  messages.map((m, idx) => (
                    <div key={m.id} className="space-y-2">
                      <div className="flex justify-end">
                        <div className="bg-gradient-to-br from-[#00ff88] to-[#00cc6a] text-[#050806] rounded-2xl rounded-br-none p-3.5 max-w-[75%] font-medium text-sm">
                          <p className="text-[10px] text-[rgba(5,10,14,0.6)] uppercase mb-1 font-bold">Query #{idx + 1}</p>
                          <p>{m.query}</p>
                        </div>
                      </div>
                      <div className="flex justify-start">
                        <div className="bg-[#121f17] border border-[#304639] text-[#e0e7ef] rounded-2xl rounded-bl-none p-3.5 max-w-[80%] space-y-2">
                          <p className="text-[10px] text-[#00ff88] uppercase font-bold">Co-Pilot Answer</p>
                          <p className="whitespace-pre-wrap text-sm">{m.answer_english}</p>
                          {m.answer_translated && m.language !== "English" && (
                            <div className="pt-2 border-t border-[#26372c] text-[#b3c4b7] text-xs">
                              {m.answer_translated}
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </>
          ) : (
            <div className="flex-1 flex flex-col items-center justify-center text-[#9daf9f]">
              Select a session on the left to review past queries and answers.
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
