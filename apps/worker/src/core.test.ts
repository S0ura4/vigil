import { test } from "node:test";
import assert from "node:assert/strict";
import { classify, parseExpected } from "./classify";
import { transition, type StateSnapshot } from "./state";
import { parseGoogle, parseStatuspage } from "./upstream";

test("expected-code parsing", () => {
  const m = parseExpected("200-299, 401");
  assert.ok(m(204) && m(401));
  assert.ok(!m(301) && !m(500));
  assert.ok(parseExpected("garbage")(302)); // falls back to 200-399
});

test("classification", () => {
  const c = (code: number, ms = 100) => classify({ kind: "response", statusCode: code, latencyMs: ms }, "200-399", 2000);
  assert.deepEqual(c(200), { ok: true, category: "healthy" });
  assert.deepEqual(c(301), { ok: true, category: "healthy" });
  assert.deepEqual(c(200, 3000), { ok: true, category: "slow" });
  assert.equal(c(404).category, "client_error");
  assert.equal(c(503).category, "server_error");
  assert.equal(c(522).category, "cf_edge");
  assert.equal(classify({ kind: "error", code: "ENOTFOUND" }, "", 0).category, "dns");
  assert.equal(classify({ kind: "error", name: "TimeoutError" }, "", 0).category, "timeout");
  assert.equal(classify({ kind: "error", code: "CERT_HAS_EXPIRED" }, "", 0).category, "tls");
  assert.equal(classify({ kind: "error", code: "ECONNREFUSED" }, "", 0).category, "connection");
  assert.equal(classify({ kind: "response", statusCode: 200, latencyMs: 1, keywordMissing: true }, "200", 2000).category, "unexpected");
});

test("state machine: alerts on transitions only", () => {
  const opts = (min = 0) => ({ failThreshold: 3, recoverThreshold: 2, reminderMinutes: 30, now: new Date(Date.UTC(2026, 0, 1, 0, min)) });
  let s: StateSnapshot = { status: "up", consecutiveFails: 0, consecutiveOks: 5, lastAlertAt: null };
  const events: Array<string | null> = [];
  const step = (ok: boolean, min = 0) => {
    const r = transition(s, ok, opts(min));
    s = r.next;
    events.push(r.event);
  };
  step(false); step(false);
  assert.equal(s.status, "pending");
  step(false);
  assert.equal(s.status, "down");
  step(false, 1); step(false, 10);
  step(false, 31);   // reminder after 30m
  step(true, 32);    // one ok is not enough
  assert.equal(s.status, "down");
  step(false, 33);   // flap resets ok streak
  step(true, 34); step(true, 35);
  assert.equal(s.status, "up");
  assert.deepEqual(events, [null, null, "down", null, null, "reminder", null, null, null, "recovered"]);
});

test("statuspage parser", () => {
  const s = parseStatuspage({
    status: { indicator: "minor", description: "Partially Degraded Service" },
    incidents: [
      { name: "CDN latency", impact: "minor", status: "investigating", shortlink: "https://stspg.io/x" },
      { name: "Old", impact: "major", status: "resolved" },
    ],
  });
  assert.equal(s.indicator, "minor");
  assert.equal(s.incidents.length, 1);
});

test("google parser", () => {
  const s = parseGoogle([
    { begin: "2026-01-01T00:00:00Z", end: "2026-01-01T01:00:00Z", external_desc: "done", severity: "high" },
    { begin: "2026-01-02T00:00:00Z", external_desc: "Gmail delays\nmore", severity: "medium", service_name: "Gmail" },
  ]);
  assert.equal(s.indicator, "minor");
  assert.equal(s.incidents[0].title, "Gmail delays");
});
