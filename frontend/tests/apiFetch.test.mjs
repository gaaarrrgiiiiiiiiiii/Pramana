import assert from "node:assert/strict";
import test from "node:test";
import { apiFetch } from "../src/lib/apiFetch.ts";

test("JSON requests carry authorization and bypass the fetch cache", async (context) => {
  const sent = context.mock.method(globalThis, "fetch", async () => Response.json({ count: 40 }));
  const response = await apiFetch("/api/query", { method: "POST", json: { query: "Theft" }, token: "fixture" });
  assert.deepEqual(response, { ok: true, status: 200, data: { count: 40 } });
  const [url, options] = sent.mock.calls[0].arguments;
  assert.ok(url.endsWith("/api/query"));
  assert.equal(options.cache, "no-store");
  assert.equal(options.headers.get("Authorization"), "Bearer fixture");
  assert.equal(options.headers.get("Content-Type"), "application/json");
  assert.equal(options.body, '{"query":"Theft"}');
});

test("audio keeps its media type and is sent without a JSON wrapper", async (context) => {
  const sent = context.mock.method(globalThis, "fetch", async () => Response.json({ transcription: "Theft" }));
  const audio = new Blob(["fixture"], { type: "audio/webm" });
  await apiFetch("/voice-query", { method: "POST", audio });
  const [url, options] = sent.mock.calls[0].arguments;
  assert.equal(options.body, audio);
  assert.equal(new Request(url, options).headers.get("Content-Type"), "audio/webm");
});

test("returns empty success, HTTP error details, and a transport failure", async (context) => {
  const sent = context.mock.method(globalThis, "fetch", async () => new Response(null, { status: 204 }));
  assert.deepEqual(await apiFetch("/api/logout"), { ok: true, status: 204, data: undefined });
  sent.mock.mockImplementation(async () => Response.json({ detail: "Access denied" }, { status: 403 }));
  assert.deepEqual(await apiFetch("/api/activity-log"), { ok: false, status: 403, data: null, error: "Access denied" });
  sent.mock.mockImplementation(async () => { throw new TypeError("offline"); });
  const offline = await apiFetch("/api/sessions");
  assert.equal(offline.ok, false);
  assert.equal(offline.status, 0);
});
