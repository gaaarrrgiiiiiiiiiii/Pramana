/* eslint-disable react-hooks/set-state-in-effect */
"use client";
import React, { useState, useRef, useEffect } from "react";
import { Send, Mic, Loader2, Plus, MessageSquare, ThumbsUp, ThumbsDown, Search, X, Volume2 } from "lucide-react";
import { SUPPORTED_LANGUAGES } from "./LanguageSelector";
import { apiFetch, type Citation, type QueryAnswer } from "@/lib/apiFetch";

interface Message {
  role: "user" | "agent";
  citations?: Citation[];
  text: string;
  translated?: string;
  messageId?: number;          // DB message id — used for feedback submission
  feedback?: 1 | -1 | null;   // +1 = helpful, -1 = not helpful
}

type HistoryMessage = {
  id: number;
  query: string;
  answer_english: string;
  answer_translated: string;
  feedback: 1 | -1 | null;
  citations: Citation[];
};

export default function ChatInterface({
  language,
  onQueryComplete,
  activeSessionId,
  onSessionChange,
}: {
  language: string;
  onQueryComplete: (data: QueryAnswer | null) => void;
  activeSessionId?: number | null;
  onSessionChange?: (id: number | null) => void;
}) {
  const [query, setQuery] = useState("");
  const [messages, setMessages] = useState<Message[]>([]);
  const [sessionId, setSessionId] = useState<number | null>(activeSessionId ?? null);
  const [isLoading, setIsLoading] = useState(false);
  const [isSessionLoading, setIsSessionLoading] = useState(false);
  
  // Voice Recording States
  const [isListening, setIsListening] = useState(false);
  const [isAiTranscribing, setIsAiTranscribing] = useState(false);
  const [voiceError, setVoiceError] = useState<string | null>(null);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const messageScroll = useRef<HTMLDivElement>(null);
  const queryInput = useRef<HTMLInputElement>(null);

  const requestGeneration = useRef(0);
  const voiceTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const langMeta = SUPPORTED_LANGUAGES.find((l) => l.code === language);
  const nativeLabel = langMeta?.native ?? language;

  // Auto-scroll to latest message
  useEffect(() => {
    const container = messageScroll.current;
    if (container) container.scrollTop = container.scrollHeight;
  }, [messages]);

  // Sync state when activeSessionId changes from parent
  useEffect(() => {
    if (activeSessionId === undefined) return;
    requestGeneration.current += 1;
    setIsLoading(false);
    setSessionId(activeSessionId);
    if (!activeSessionId) {
      setMessages([]);
      setIsSessionLoading(false);
      return;
    }

    const token = sessionStorage.getItem("token") || "";
    let active = true;
    setIsSessionLoading(true);
    apiFetch<{ messages: HistoryMessage[]; latest_result: QueryAnswer | null }>(`/api/sessions/${activeSessionId}`, { token })
      .then(({ ok, data }) => {
        if (!active) return;
        if (ok) {
          const rawMsgs = data.messages || [];
          const loadedMsgs: Message[] = [];

          rawMsgs.forEach((m) => {
            loadedMsgs.push({ role: "user", text: m.query });
            loadedMsgs.push({
              role: "agent",
              text: m.answer_english || "",
              translated: m.answer_translated || "",
              messageId: m.id,
              feedback: m.feedback,
              citations: m.citations,
            });
          });

          setMessages(loadedMsgs);
          onQueryComplete(data.latest_result);
        } else {
          setMessages([{ role: "agent", text: "Could not load this demo session." }]);
        }
        setIsSessionLoading(false);
      });
    return () => { active = false; };
  }, [activeSessionId, onQueryComplete]);

  useEffect(() => () => {
    if (voiceTimer.current) clearTimeout(voiceTimer.current);
    const recorder = mediaRecorderRef.current;
    if (recorder?.state === "recording") {
      recorder.onstop = null;
      recorder.stop();
      recorder.stream.getTracks().forEach((track) => track.stop());
    }
  }, []);

  const toggleVoiceRecording = async () => {
    setVoiceError(null);
    const currentRecorder = mediaRecorderRef.current;
    if (currentRecorder?.state === "recording") {
      currentRecorder.stop();
      return;
    }
    if (isAiTranscribing) return;
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      setVoiceError("This browser cannot record audio. You can type a question.");
      return;
    }
    const voice = await apiFetch<{ enabled: boolean }>("/api/voice/status", {
      token: sessionStorage.getItem("token"),
    });
    if (!voice.ok || !voice.data.enabled) {
      setVoiceError("Voice transcription is unavailable. You can type a question.");
      return;
    }
    let stream: MediaStream | undefined;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      mediaRecorderRef.current = recorder;
      audioChunksRef.current = [];
      recorder.ondataavailable = ({ data }) => {
        if (data.size) audioChunksRef.current.push(data);
      };
      recorder.onstop = async () => {
        if (voiceTimer.current) clearTimeout(voiceTimer.current);
        recorder.stream.getTracks().forEach((track) => track.stop());
        setIsListening(false);
        const audio = new Blob(audioChunksRef.current, { type: recorder.mimeType || "audio/webm" });
        if (!audio.size) return;
        setIsAiTranscribing(true);
        const result = await apiFetch<{ transcription: string }>("/voice-query", {
          method: "POST", audio, token: sessionStorage.getItem("token"),
        });
        if (result.ok) setQuery(result.data.transcription);
        else setVoiceError(result.error);
        setIsAiTranscribing(false);
      };
      recorder.start();
      setIsListening(true);
      voiceTimer.current = setTimeout(() => {
        if (recorder.state === "recording") recorder.stop();
      }, 30000);
    } catch {
      stream?.getTracks().forEach((track) => track.stop());
      setVoiceError("Could not start the microphone. Check the browser permission or type your question.");
    }
  };

  const startNewChat = () => {
    requestGeneration.current += 1;
    setIsLoading(false);
    setMessages([]);
    setSessionId(null);
    if (onSessionChange) onSessionChange(null);
    onQueryComplete(null);
  };

  const submitFeedback = async (msgIndex: number, value: 1 | -1) => {
    const msg = messages[msgIndex];
    if (!msg.messageId || msg.feedback != null) return;
    const result = await apiFetch("/api/feedback", {
      method: "POST",
      token: sessionStorage.getItem("token"),
      json: { message_id: msg.messageId, feedback: value },
    });
    if (result.ok) {
      setMessages((prev) => prev.map((m) => (
        m.messageId === msg.messageId ? { ...m, feedback: value } : m
      )));
    } else {
      setVoiceError(result.error);
    }
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    const currentQuery = query.trim();
    if (!currentQuery || isLoading || isSessionLoading || isListening || isAiTranscribing) return;
    const generation = requestGeneration.current;

    setMessages((prev) => [...prev, { role: "user", text: currentQuery }]);
    setIsLoading(true);
    setQuery("");
    const result = await apiFetch<QueryAnswer>("/api/query", {
      method: "POST",
      token: sessionStorage.getItem("token"),
      json: { query: currentQuery, language, session_id: sessionId },
    });
    if (generation !== requestGeneration.current) return;
    if (!result.ok) {
      setMessages((prev) => [...prev, { role: "agent", text: result.error }]);
      onQueryComplete(null);
      setIsLoading(false);
      return;
    }
    const data = result.data;
    if (!sessionId) {
      setSessionId(data.session_id);
      onSessionChange?.(data.session_id);
    }
    onQueryComplete(data);
    setMessages((prev) => [...prev, {
      role: "agent",
      text: data.answer_english,
      translated: data.answer_translated,
      citations: data.citations,
      messageId: data.message_id,
      feedback: null,
    }]);
    setIsLoading(false);
  };

  return (
    <div className="flex flex-col h-full bg-[#0a110d]">
      {/* Chat Header */}
      <div className="flex items-center justify-between px-4 py-2.5 border-b border-[#26382c] bg-[#0a110d]/90 backdrop-blur-sm">
        <div className="flex items-center space-x-2 text-xs text-[#9bae9f]">
          <MessageSquare className="w-3.5 h-3.5 text-[#28d782]" />
          {sessionId ? (
            <span className="text-[#9bae9f]">
              Session{" "}
              <span className="text-[#28d782] font-mono font-semibold">
                #{sessionId}
              </span>
            </span>
          ) : (
            <span className="text-[#9bae9f] italic">No active session</span>
          )}
        </div>
        <button
          onClick={startNewChat}
          className="flex items-center space-x-1.5 text-xs bg-[#121e16] hover:bg-[#26382c] text-[#b2c3b7] hover:text-[#28d782] px-2.5 py-1.5 rounded-lg border border-[#314337] hover:border-[rgba(0,255,136,0.2)] transition-all duration-300 cursor-pointer"
          title="Start a new investigation session"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>New Chat</span>
        </button>
      </div>

      {/* Message Thread */}
      <div ref={messageScroll} className="min-h-0 flex-1 overflow-y-auto p-4 space-y-4">
        {isSessionLoading ? (
          <div className="flex items-center justify-center h-full text-xs text-[#9bae9f] space-x-2">
            <Loader2 className="w-4 h-4 animate-spin text-[#28d782]" />
            <span>Loading investigation history...</span>
          </div>
        ) : messages.length === 0 ? (
          <div className="mt-4 space-y-3">
            <div className="grid h-9 w-9 place-items-center rounded-lg bg-[#13291c] text-[#62e5a0]">
              <Search size={17} aria-hidden="true" />
            </div>
            <p className="text-sm font-semibold text-[#eff5ef]">Try a case search</p>
            <div className="flex flex-wrap gap-2">
              {["Theft in 2024", "Murder in 2023", "All FIR reports in 2024"].map((example) => (
                <button type="button" key={example}
                        className="rounded-md border border-[#2c4737] px-2 py-1.5 text-xs text-[#d0e5d6] hover:bg-[#193524]"
                        onClick={() => { setQuery(example); queryInput.current?.focus(); }}>
                  {example}
                </button>
              ))}
            </div>
          </div>
        ) : null}

        {!isSessionLoading && messages.map((m, i) => (
          <div
            key={i}
            className={`flex flex-col ${
              m.role === "user" ? "items-end" : "items-start"
            }`}
          >
            <div
              className={`max-w-[85%] rounded-xl p-3.5 ${
                m.role === "user"
                  ? "bg-[#28d782] text-[#050a0e] rounded-br-none font-medium"
                  : "bg-[#121e16] text-[#edf4ef] border border-[#314337] rounded-bl-none"
              }`}
            >
              <p lang={language === "Kannada" && m.translated ? "kn" : undefined} className="whitespace-pre-wrap text-sm">
                {(language === "Kannada" && m.translated) || m.text}
              </p>

              {!!m.citations?.length && (
                <details className="mt-3 text-xs text-[#b2c3b7]">
                  <summary>Sources ({m.citations.length})</summary>
                  <ul className="mt-2 space-y-1">
                    {m.citations.map((source) => (
                      <li key={source.source_id}>{source.source_id} · {source.station} · {source.crime_group} · {source.year}</li>
                    ))}
                  </ul>
                </details>
              )}

            </div>

            {m.role === "agent" && m.messageId && (
              <div className="flex items-center space-x-1 mt-1 ml-1">
                <span className="text-[10px] text-[#9bae9f]">Helpful?</span>
                <button
                  onClick={() => submitFeedback(i, 1)}
                  disabled={m.feedback !== null && m.feedback !== undefined}
                  title="Helpful"
                  className={`p-1 rounded transition-colors ${m.feedback === 1 ? "text-[#28d782]" : "text-[#9bae9f] hover:text-[#28d782] disabled:opacity-40"}`}
                >
                  <ThumbsUp className="w-3.5 h-3.5" />
                </button>
                <button
                  onClick={() => submitFeedback(i, -1)}
                  disabled={m.feedback !== null && m.feedback !== undefined}
                  title="Not helpful"
                  className={`p-1 rounded transition-colors ${m.feedback === -1 ? "text-[#b0dfbd]" : "text-[#9bae9f] hover:text-[#b0dfbd] disabled:opacity-40"}`}
                >
                  <ThumbsDown className="w-3.5 h-3.5" />
                </button>
                {m.feedback !== null && m.feedback !== undefined && (
                  <span className="text-[10px] text-[#9bae9f] italic ml-1">recorded</span>
                )}
              </div>
            )}
          </div>
        ))}

        {isLoading && (
          <div className="flex items-start">
            <div className="bg-[#121e16] rounded-2xl p-4 border border-[#314337] flex items-center space-x-3 rounded-bl-none">
              <Loader2 className="w-5 h-5 animate-spin text-[#28d782]" />
              <span className="text-sm text-[#b2c3b7] font-medium tracking-wide">
                Searching the historical FIR dataset…
              </span>
            </div>
          </div>
        )}

      </div>

      {/* Input Bar */}
      <div className="p-4 bg-[#0a110d] border-t border-[#26382c] relative">
        {/* Live Recording HUD Banner */}
        {isListening && (
          <div className="mb-2 bg-[#17271e] border border-[#345643] rounded-xl px-3 py-2 text-xs text-[#b4e4c5] flex items-center justify-between animate-pulse shadow-lg">
            <div className="flex items-center space-x-2">
              <span className="w-2.5 h-2.5 rounded-full bg-[#68eaa0] animate-ping" />
              <Volume2 className="w-4 h-4 text-[#b0dfbd]" />
              <span className="font-semibold">Listening to Voice...</span>
              <span className="text-[11px] text-[#b0dfbd] font-mono">({nativeLabel})</span>
            </div>
            <button
              type="button"
              onClick={toggleVoiceRecording}
              className="text-[10px] underline hover:text-white font-medium cursor-pointer"
            >
              Transcribe recording
            </button>
          </div>
        )}

        {/* Gemini AI Transcribing Banner */}
        {isAiTranscribing && (
          <div className="mb-2 bg-[#28d782]/10 border border-[#28d782]/40 rounded-xl px-3 py-2 text-xs text-[#28d782] flex items-center space-x-2 animate-pulse shadow-lg">
            <Loader2 size={16} className="text-[#28d782] animate-spin" aria-hidden="true" />
            <span>Transcribing demo audio with Gemini…</span>
          </div>
        )}

        {/* Request feedback */}
        {voiceError && (
          <div className="mb-2 bg-[#152019] border border-[#485b4d] rounded-xl px-3 py-2 text-xs text-[#d7e7da] flex items-center justify-between shadow-lg">
            <span>{voiceError}</span>
            <button
              type="button"
              onClick={() => setVoiceError(null)}
              className="text-[#c0d4c5] hover:text-white text-xs font-bold ml-2 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        <form onSubmit={handleSubmit} className="relative flex items-center">
          <input
            ref={queryInput}
            aria-label="Case query"
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={
              isListening
                ? `Listening... speak in ${nativeLabel}`
                : isAiTranscribing
                ? `Gemini AI transcribing audio...`
                : `Ask about the demo (reply in ${nativeLabel})`
            }
            className={`w-full bg-[#121e16] text-[#edf4ef] rounded-lg pl-3 pr-24 py-3 outline-none border transition-all duration-300 focus:shadow-[0_0_15px_rgba(0,255,136,0.08)] shadow-inner text-sm ${
              isListening ? "border-[#57ce87] shadow-[0_0_15px_rgba(49,153,96,0.18)]" : "border-[#314337] focus:border-[#28d782]"
            }`}
          />
          <div className="absolute right-2 flex items-center space-x-1">
            <button
              type="button"
              onClick={toggleVoiceRecording}
              aria-label={isListening ? "Stop recording" : "Record demo audio with Gemini"}
              className={`p-2 rounded-full transition-all duration-300 cursor-pointer ${
                isListening
                  ? "bg-[#68eaa0]/20 text-[#b0dfbd] border border-red-500/60 animate-pulse shadow-[0_0_15px_rgba(239,68,68,0.4)]"
                  : "text-[#9bae9f] hover:text-[#28d782] hover:bg-[#26382c]"
              }`}
              title={isListening ? "Stop and send demo audio to Gemini" : "Record demo audio for Gemini transcription"}
            >
              <Mic className="w-5 h-5" />
            </button>

            <button
              type="submit"
              aria-label="Search cases"
              disabled={isLoading || isSessionLoading || isListening || isAiTranscribing || !query.trim()}
              className="p-2 bg-[#28d782] text-[#050a0e] rounded-full hover:shadow-[0_0_15px_rgba(0,255,136,0.3)] disabled:opacity-50 disabled:cursor-not-allowed transition-all duration-300 shadow-md cursor-pointer"
            >
              <Send className="w-5 h-5" />
            </button>
          </div>
        </form>


      </div>
    </div>
  );
}
