/* eslint-disable react-hooks/set-state-in-effect */
"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Activity, BarChart3, FileText, History, LogOut, MapPin, MessageSquare, Network, Plus, Printer } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useReactToPrint } from "react-to-print";
import AuditTrail from "@/components/AuditTrail";
import ChatInterface from "@/components/ChatInterface";
import HistoricalFirMap from "@/components/HistoricalFirMap";
import HistoricalFirTrends from "@/components/HistoricalFirTrends";
import LanguageSelector from "@/components/LanguageSelector";
import NetworkGraph from "@/components/NetworkGraph";
import { PrintableReport } from "@/components/PrintableReport";
import { apiFetch, type DemoUser, type NetworkData, type QueryAnswer } from "@/lib/apiFetch";
import styles from "./dashboard.module.css";

type SessionItem = { id: number; title: string; message_count: number };

export default function DashboardPage() {
  const [user, setUser] = useState<DemoUser | null>(null);
  const [language, setLanguage] = useState("Kannada");
  const [activeQueryData, setActiveQueryData] = useState<QueryAnswer | null>(null);
  const [selectedTab, setActiveTab] = useState<"historical" | "trends" | null>(null);
  const [sessions, setSessions] = useState<SessionItem[] | null>(null);
  const [activeSessionId, setActiveSessionId] = useState<number | null>(null);
  const [historicalCount, setHistoricalCount] = useState<number | null>(null);
  const [mapGraph, setMapGraph] = useState<{ key: string; data: NetworkData | null } | null>(null);
  const componentRef = useRef<HTMLDivElement>(null);
  const router = useRouter();

  useEffect(() => {
    const token = sessionStorage.getItem("token");
    const userInfo = sessionStorage.getItem("user");
    if (!token || !userInfo) {
      router.replace("/login");
      return;
    }
    setUser(JSON.parse(userInfo));
    const savedLanguage = sessionStorage.getItem("pramana-reply-language");
    if (savedLanguage === "English" || savedLanguage === "Kannada") setLanguage(savedLanguage);
    const sessionId = Number(new URLSearchParams(window.location.search).get("session_id"));
    if (Number.isSafeInteger(sessionId) && sessionId > 0) setActiveSessionId(sessionId);
  }, [router]);

  const fetchSessions = useCallback(async () => {
    const result = await apiFetch<SessionItem[]>("/api/sessions?mine=true", { token: sessionStorage.getItem("token") });
    if (result.ok) setSessions(result.data);
  }, []);

  useEffect(() => {
    if (user) void fetchSessions();
  }, [user, fetchSessions]);

  useEffect(() => {
    if (!activeQueryData) return;
    void fetchSessions();
  }, [activeQueryData, fetchSessions]);

  const showQueryResult = useCallback((result: QueryAnswer | null) => {
    setActiveQueryData(result);
    setActiveTab(null);
  }, []);

  const selectSession = (id: number | null) => {
    if (id === activeSessionId) return;
    setActiveQueryData(null);
    setActiveTab(null);
    setActiveSessionId(id);
  };

  const handleLogout = () => {
    void apiFetch("/api/logout", { method: "POST", token: sessionStorage.getItem("token") });
    sessionStorage.removeItem("token");
    sessionStorage.removeItem("user");
    router.push("/login");
  };

  const handlePrint = useReactToPrint({
    contentRef: componentRef,
    documentTitle: `Investigation_Report_${new Date().toISOString().split("T")[0]}`,
  });

  const historicalAccess = user?.role !== "Field Officer";
  const activeTab = selectedTab ?? "historical";
  const boardKey = activeTab + ":" + (activeQueryData?.message_id ?? "browse");
  const updateGraph = useCallback((data: NetworkData | null) => setMapGraph({ key: boardKey, data }), [boardKey]);
  const needsClarification = activeQueryData?.evidence_status === "unsupported" && !selectedTab;
  const graph = !needsClarification && mapGraph?.key === boardKey ? mapGraph.data : null;

  if (!user) return null;
  const jurisdiction = user.station || user.district || user.scope_districts?.join(" + ") || "Statewide";
  const metrics = [
    { label: "Matching FIR reports", value: needsClarification ? null : historicalCount, Icon: MapPin },
    { label: "Recent chats", value: sessions?.length, Icon: MessageSquare },
    { label: "Reporting areas", value: graph?.nodes.filter((node) => node.type === "reporting_area").length, Icon: FileText },
  ];

  return (
    <div className={styles.page}>
      <div hidden>
        <PrintableReport ref={componentRef} queryData={activeQueryData} role={user.role} language={language} />
      </div>

      <header className={styles.header}>
        <div className={styles.shell}>
          <Link href="/landing" aria-label="PRAMANA home" className={styles.wordmark}>PRAMANA</Link>
          <nav className={styles.actions} aria-label="Account and settings">
            {activeQueryData?.intent === "historical_hotspot" && (
              <button type="button" className={styles.utility} onClick={() => handlePrint()}>
                <Printer size={16} aria-hidden="true" /> <span>Export PDF</span>
              </button>
            )}
            <Link href="/my-history" className={styles.utility}>
              <History size={16} aria-hidden="true" /> <span>My chats</span>
            </Link>
            {user.can_view_audit && (
              <Link href="/audit-history" className={styles.utility}>
                <Activity size={16} aria-hidden="true" /> <span>Audit history</span>
              </Link>
            )}
            <LanguageSelector currentLanguage={language} onLanguageChange={(nextLanguage) => {
              setLanguage(nextLanguage);
              sessionStorage.setItem("pramana-reply-language", nextLanguage);
            }} />
            {user.is_demo_guest && (
              <button type="button" className={styles.utility} onClick={handleLogout}>Switch demo role</button>
            )}
            <button type="button" className={styles.utility} onClick={handleLogout} title="Logout Officer">
              <LogOut size={16} aria-hidden="true" />
            </button>
          </nav>
        </div>
      </header>

      <main className={styles.shell}>
        <section className={styles.overview} aria-labelledby="overview-title">
          <div>
            <h1 id="overview-title">Case explorer</h1>
            <p className={styles.scope}><MapPin size={14} aria-hidden="true" /> {jurisdiction} <span>·</span> {user.role}</p>
          </div>
          <dl className={styles.metrics}>
            {metrics.map(({ label, value, Icon }) => (
              <div key={label} className={styles.metric}>
                <span className={styles.icon}><Icon size={17} aria-hidden="true" /></span>
                <div>
                  <dt>{label}</dt>
                  <dd>{value?.toLocaleString("en-IN") ?? "—"}</dd>
                </div>
              </div>
            ))}
          </dl>
        </section>

        <div className={styles.grid}>
          <section className={`${styles.card} ${styles.chat}`} aria-labelledby="query-title">
            <div className={styles.cardHeader}>
              <h2 id="query-title"><MessageSquare size={16} aria-hidden="true" /> Case search</h2>
              <span className={styles.sourceLabel}>Historical FIR dataset</span>
            </div>
            <div className={styles.chatBody}>
              <ChatInterface
                language={language}
                onQueryComplete={showQueryResult}
                activeSessionId={activeSessionId}
                onSessionChange={setActiveSessionId}
              />
            </div>
          </section>

          <section className={`${styles.card} ${styles.board} ${activeTab === "trends" ? "" : styles.pairedBoard}`}
                   aria-labelledby="board-title">
            <div className={styles.cardHeader}>
              <h2 id="board-title"><MapPin size={17} aria-hidden="true" /> Investigation board</h2>
              <div className={styles.tabs} aria-label="Investigation view" role="group">
                {historicalAccess && (
                  <button type="button" aria-pressed={activeTab === "historical"} onClick={() => setActiveTab("historical")}>
                    <MapPin size={14} aria-hidden="true" /> FIR map
                  </button>
                )}
                {historicalAccess && (
                  <button type="button" aria-pressed={activeTab === "trends"} onClick={() => setActiveTab("trends")}>
                    <BarChart3 size={14} aria-hidden="true" /> Trends
                  </button>
                )}
              </div>
            </div>
            <div className={styles.boardBody}>
              {activeTab === "trends" ? <HistoricalFirTrends /> : (
                <div className={styles.visuals}>
                  <section className={styles.visual} aria-labelledby="hotspot-map-title">
                    <h3 id="hotspot-map-title"><MapPin size={14} aria-hidden="true" /> Hotspot map</h3>
                    <div className={styles.mapVisual}>
                      {!historicalAccess ? (
                        <p className={styles.visualEmpty}>This dataset is grouped by reporting area. Station-only accounts cannot view area totals.</p>
                      ) : needsClarification ? <p className={styles.visualEmpty}>Run a supported search to show matching hotspots.</p> : (
                        <HistoricalFirMap key={boardKey} initialFilters={activeQueryData?.raw_data.historical_filters}
                                          onCountChange={setHistoricalCount} onGraphChange={updateGraph} />
                      )}
                    </div>
                  </section>
                  <section className={styles.visual} aria-labelledby="network-graph-title">
                    <h3 id="network-graph-title"><Network size={14} aria-hidden="true" /> Network graph</h3>
                    <div className={styles.graphVisual}>
                      <NetworkGraph key={boardKey + (graph ? ":loaded" : ":empty")} data={graph}
                                    historical={activeTab === "historical"} />
                    </div>
                  </section>
                </div>
              )}
            </div>
          </section>

          <div className={styles.side}>
            <section className={styles.card} aria-labelledby="sessions-title">
              <div className={styles.cardHeader}>
                <h2 id="sessions-title"><History size={16} aria-hidden="true" /> Recent chats</h2>
                <button className={styles.add} type="button" onClick={() => selectSession(null)} title="New Chat Session">
                  <Plus size={17} aria-hidden="true" /><span className="sr-only">New chat session</span>
                </button>
              </div>
              <div className={styles.sessions}>
                {!sessions?.length && <p className={styles.empty}>{sessions ? "No saved chats yet." : "Loading recent chats…"}</p>}
                {sessions?.map((session) => (
                  <button type="button" key={session.id} onClick={() => selectSession(session.id)}
                          aria-pressed={session.id === activeSessionId} className={styles.session}>
                    <MessageSquare size={14} aria-hidden="true" />
                    <span>{session.title}</span>
                    <span className={styles.sessionCount} aria-hidden="true">{session.message_count}</span>
                  </button>
                ))}
              </div>
            </section>
            <section className={styles.card} aria-labelledby="audit-title">
              <div className={styles.cardHeader}>
                <h2 id="audit-title"><Activity size={16} aria-hidden="true" /> Evidence checks</h2>
              </div>
              <div className={styles.auditBody}>
                <AuditTrail auditTrail={activeQueryData?.audit_trail || []} />
              </div>
            </section>
          </div>
        </div>
      </main>
    </div>
  );
}
