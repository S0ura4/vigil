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
  assert.equal(c(404).category, "not_found");
  assert.equal(c(410).category, "not_found");
  assert.equal(c(401).category, "auth_required");
  assert.equal(c(403).category, "forbidden");
  assert.equal(c(429).category, "rate_limited");
  assert.equal(c(418).category, "client_error");
  assert.equal(c(503).category, "unavailable");
  assert.equal(c(500).category, "server_error");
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

import { backoffSec, retryAfterSec } from "./backoff";
test("backoff: full speed until confirmed, then doubles up to a cap, obeys Retry-After", () => {
  const b = (fails: number, category: any = "timeout", retryAfter?: string) =>
    backoffSec({ ok: false, category, consecutiveFails: fails, failThreshold: 3, intervalSec: 30, retryAfter });
  assert.equal(b(1), null);
  assert.equal(b(2), null);
  assert.equal(b(3), 60);
  assert.equal(b(4), 120);
  assert.equal(b(5), 240);
  assert.equal(b(6), 300);              // timeout cap
  assert.equal(b(20), 300);
  assert.equal(b(9, "bot_challenge"), 900);
  assert.equal(b(1, "rate_limited", "120"), 120); // honoured even before confirmation
  assert.equal(b(3, "rate_limited", "7200"), 3600); // but never more than an hour
  assert.equal(backoffSec({ ok: true, category: "healthy", consecutiveFails: 0, failThreshold: 3, intervalSec: 30 }), null);
  assert.equal(retryAfterSec("Wed, 21 Oct 2015 07:28:00 GMT", Date.parse("Wed, 21 Oct 2015 07:27:00 GMT")), 60);
});
