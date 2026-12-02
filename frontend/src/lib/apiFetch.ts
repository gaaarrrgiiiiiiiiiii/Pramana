const backend = process.env.NEXT_PUBLIC_API_URL || "http://127.0.0.1:8000";

type FetchOptions = {
  method?: "GET" | "POST" | "DELETE";
  json?: unknown;
  audio?: Blob;
  token?: string | null;
  timeoutMs?: number;
};

export type Citation = {
  source_id: string;
  district: string;
  station: string;
  crime_group: string;
  year: number;
};

export type NetworkData = {
  nodes: { id: string; label: string; type: string }[];
  edges: { source: string; target: string; label: string; count?: number }[];
  target?: string;
};

export type QueryAnswer = {
  answer_english: string;
  answer_translated: string;
  language: "English" | "Kannada";
  intent: string;
  confidence: number;
  evidence_status: "supported" | "no_evidence" | "unsupported";
  audit_trail: string[];
  citations: Citation[];
  raw_data: Partial<NetworkData> & {
    count?: number;
    historical_filters?: { crime_group: string; year: number | null; district: string | null };
  };
  session_id: number;
  message_id: number;
  created_at: string;
};

export type DemoUser = {
  id: number;
  username: string;
  full_name: string;
  badge_number: string;
  role: string;
  district: string | null;
  station: string | null;
  scope_districts?: string[] | null;
  is_demo_guest?: boolean;
  can_view_audit?: boolean;
  can_review_all_sessions?: boolean;
};

type FetchResult<T> =
  | { ok: true; status: number; data: T }
  | { ok: false; status: number; data: null; error: string };

export async function apiFetch<T = unknown>(
  path: string,
  { method = "GET", json, audio, token, timeoutMs = 25000 }: FetchOptions = {},
): Promise<FetchResult<T>> {
  const headers = new Headers();
  if (token) headers.set("Authorization", `Bearer ${token}`);
  if (json !== undefined) headers.set("Content-Type", "application/json");
  let response: Response;
  try {
    response = await fetch(`${backend}${path}`, {
      method,
      headers,
      body: audio ?? (json === undefined ? undefined : JSON.stringify(json)),
      cache: "no-store",
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (response.status === 401 && token && typeof window !== "undefined" && sessionStorage.getItem("token") === token) {
      sessionStorage.removeItem("token");
      sessionStorage.removeItem("user");
      window.location.assign("/login");
    }
    if (response.status === 204) return { ok: true, status: 204, data: undefined as T };
    const data = await response.json().catch(() => null);
    if (response.ok && data !== null) return { ok: true, status: response.status, data: data as T };
    const error = typeof data?.detail === "string" ? data.detail : "The demo could not complete this request.";
    return { ok: false, status: response.status, data: null, error };
  } catch {
    return { ok: false, status: 0, data: null, error: "The demo API is unreachable or took too long to respond." };
  }
}
