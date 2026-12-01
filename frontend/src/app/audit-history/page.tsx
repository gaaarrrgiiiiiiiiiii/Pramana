"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Activity, ArrowLeft } from "lucide-react";
import { apiFetch, type DemoUser } from "@/lib/apiFetch";

type ActivityEntry = {
  id: number; action: string; endpoint: string; created_at: string; full_name: string; role: string;
};
type AuditState =
  | { status: "loading" | "denied" }
  | { status: "error"; message: string }
  | { status: "ready"; statewide: boolean; records: ActivityEntry[]; hasOlder: boolean };

const actionLabels: Record<string, string> = {
  sign_in: "Signed in",
  query: "Ran a search",
  query_blocked: "Search blocked",
  feedback: "Submitted feedback",
};
const dateTime = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short",
});

export default function AuditHistoryPage() {
  const [state, setState] = useState<AuditState>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  const [signInsOnly, setSignInsOnly] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [pageError, setPageError] = useState("");

  useEffect(() => {
    let active = true;
    const token = sessionStorage.getItem("token");
    async function load() {
      if (!token) {
        window.location.replace("/login");
        return;
      }
      const access = await apiFetch<DemoUser>("/api/me", { token });
      if (!active) return;
      if (!access.ok) {
        setState({ status: "error", message: access.error });
        return;
      }
      if (!access.data.can_view_audit) {
        setState({ status: "denied" });
        return;
      }
      const statewide = Boolean(access.data.can_review_all_sessions);
      const endpoint = statewide ? "/api/activity-log" : "/api/audit-log/me";
      const result = await apiFetch<ActivityEntry[]>(endpoint + (signInsOnly ? "?action=sign_in" : ""), { token });
      if (!active) return;
      setState(result.ok ? { status: "ready", statewide, records: result.data, hasOlder: result.data.length === 100 }
        : { status: "error", message: result.error });
    }
    void load();
    return () => { active = false; };
  }, [attempt, signInsOnly]);

  async function loadOlder() {
    if (state.status !== "ready" || loadingOlder || !state.records.length) return;
    const endpoint = state.statewide ? "/api/activity-log" : "/api/audit-log/me";
    const cursor = state.records.at(-1)?.id;
    const params = new URLSearchParams({ before_id: String(cursor) });
    if (signInsOnly) params.set("action", "sign_in");
    setLoadingOlder(true);
    setPageError("");
    const result = await apiFetch<ActivityEntry[]>(endpoint + "?" + params, { token: sessionStorage.getItem("token") });
    if (result.ok) {
      setState((current) => current === state
        ? { ...state, records: [...state.records, ...result.data], hasOlder: result.data.length === 100 } : current);
    } else setPageError(result.error);
    setLoadingOlder(false);
  }

  return (
    <main className="min-h-screen bg-[#050806] px-4 py-7 text-[#edf4ef] sm:px-8">
      <div className="mx-auto max-w-5xl">
        <Link href="/dashboard" className="inline-flex items-center gap-2 text-sm text-[#a9c1b0] hover:text-[#86ecb2]">
          <ArrowLeft size={16} aria-hidden="true" /> Dashboard
        </Link>
        <header className="mt-7 flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="flex items-center gap-3 text-3xl font-semibold tracking-tight">
              <Activity size={23} className="text-[#60e49a]" aria-hidden="true" /> Audit history
            </h1>
            {state.status === "ready" && (
              <p className="mt-2 text-sm text-[#b3c4b7]">
                {state.statewide ? "Statewide demo activity" : "This DGP demo sign-in · Your activity only"} · Times in IST
              </p>
            )}
          </div>
          {state.status === "ready" && state.statewide && (
            <Link href="/sessions" className="rounded-lg border border-[#304639] px-3 py-2 text-sm text-[#9de9bc]">
              Review statewide sessions
            </Link>
          )}
        </header>

        {state.status === "ready" && (
          <label className="mt-5 flex w-fit items-center gap-2 text-sm text-[#b3c4b7]">
            <input type="checkbox" checked={signInsOnly} disabled={loadingOlder} onChange={(event) => {
              setPageError("");
              setSignInsOnly(event.target.checked);
              setState({ status: "loading" });
            }} />
            Sign-ins only
          </label>
        )}

        <section aria-label="Activity records" className="mt-6 overflow-x-auto rounded-xl border border-[#26372c] bg-[#0c140f]">
          {state.status === "loading" && <p className="p-5 text-[#b3c4b7]" role="status">Loading audit history…</p>}
          {state.status === "denied" && <p className="p-5" role="alert">Audit history is available to DGP accounts only.</p>}
          {state.status === "error" && (
            <div className="p-5" role="alert">
              <p>{state.message}</p>
              <button type="button" className="mt-3 text-[#86ecb2] underline" onClick={() => {
                setState({ status: "loading" });
                setAttempt((value) => value + 1);
              }}>Retry</button>
            </div>
          )}
          {state.status === "ready" && (state.records.length ? (
            <table className="w-full text-left text-sm">
              <thead className="bg-[#121f17] text-[#c2d4c7]">
                <tr>
                  <th scope="col" className="px-4 py-3">Time</th>
                  <th scope="col" className="px-4 py-3">Action</th>
                  {state.statewide && <th scope="col" className="px-4 py-3">Account</th>}
                  <th scope="col" className="px-4 py-3">Endpoint</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#26372c]">
                {state.records.map((record) => (
                  <tr key={record.id}>
                    <td className="whitespace-nowrap px-4 py-3 text-[#b3c4b7]">
                      <time dateTime={record.created_at}>{dateTime.format(new Date(record.created_at))}</time>
                    </td>
                    <td className={`px-4 py-3 font-medium ${record.action === "query_blocked" ? "text-red-300" : "text-[#86ecb2]"}`}>
                      {actionLabels[record.action] ?? record.action}
                    </td>
                    {state.statewide && <td className="px-4 py-3">{record.full_name} · {record.role}</td>}
                    <td className="px-4 py-3 font-mono text-xs text-[#b3c4b7]">{record.endpoint}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className="p-5 text-[#b3c4b7]">No activity has been recorded for this account yet. Run a search to add an entry.</p>
          ))}
        </section>
        {state.status === "ready" && state.hasOlder && (
          <button type="button" disabled={loadingOlder} className="mt-4 text-sm text-[#86ecb2] underline"
                  onClick={() => void loadOlder()}>{loadingOlder ? "Loading…" : "Load older activity"}</button>
        )}
        {pageError && <p role="alert" className="mt-3 text-sm text-red-300">{pageError}</p>}
      </div>
    </main>
  );
}
