import { test } from "node:test";
import assert from "node:assert/strict";
import { opinion, type Opinion } from "./second";
import { transition, type StateSnapshot } from "./state";

const now = new Date("2026-01-01T00:10:00Z");
const ago = (s: number) => new Date(now.getTime() - s * 1000);

test("second opinion: only a fresh answer from an online checker counts", () => {
  const row = (fails: number, age = 10, skipped: string | null = null) => ({ checkedAt: ago(age), fails, skipped });
  assert.equal(opinion(row(0), ago(5), now), "up");
  assert.equal(opinion(row(1), ago(5), now), "unsure");
  assert.equal(opinion(row(2), ago(5), now), "down");
  assert.equal(opinion(row(0, 600), ago(5), now), "waiting");
  assert.equal(opinion(null, ago(5), now), "waiting");
  assert.equal(opinion(row(0), ago(300), now), "none"); // checker went offline
  assert.equal(opinion(null, null, now), "none");
  assert.equal(opinion(row(0, 10, "same server"), ago(5), now), "none");
});

/** Feed [our check ok?, second opinion] pairs, one minute apart. */
function run(steps: Array<[boolean, Opinion]>, alertAfterMinutes = 15) {
  let s: StateSnapshot = { status: "up", consecutiveFails: 0, consecutiveOks: 5, lastAlertAt: null };
  let downSince: Date | null = null;
  const log: string[] = [];
  steps.forEach(([ok, second], i) => {
    const t = new Date(Date.UTC(2026, 0, 1, 0, i));
    const r = transition(s, ok, { failThreshold: 3, recoverThreshold: 2, alertAfterMinutes, reminderMinutes: 30, downSince, now: t, second });
    s = r.next;
    if (r.event === "down") downSince = t;
    if (r.event === "recovered") downSince = null;
    if (r.event) log.push(`${i} ${r.event}`);
    if (r.notify) log.push(`${i} mail:${r.notify}`);
  });
  return { status: s.status, fails: s.consecutiveFails, log };
}
const bad = (n: number, o: Opinion): Array<[boolean, Opinion]> => Array.from({ length: n }, () => [false, o]);

test("second opinion: works elsewhere, so it never goes down", () => {
  assert.deepEqual(run(bad(60, "up")), { status: "pending", fails: 60, log: [] });
  assert.deepEqual(run([...bad(5, "up"), [true, "none"]]), { status: "up", fails: 0, log: [] });
});

test("second opinion: both agree, so it goes down at the usual moment", () => {
  assert.deepEqual(run(bad(4, "down")).log, ["2 down"]);
  assert.deepEqual(run(bad(4, "none")).log, ["2 down"]); // no checker: same as before
});

test("second opinion: one failed look from there is not enough", () => {
  assert.deepEqual(run([...bad(10, "up"), [false, "unsure"], [false, "up"]]).log, []);
  assert.deepEqual(run([...bad(10, "up"), [false, "unsure"], [false, "down"]]).log, ["11 down"]);
});

test("second opinion: a silent checker delays an outage by two checks at most", () => {
  assert.deepEqual(run(bad(8, "waiting")).log, ["4 down"]);
});

test("second opinion: an outage ends when the site is back elsewhere, with one recovery mail", () => {
  const r = run([...bad(19, "down"), ...bad(5, "up")]);
  assert.deepEqual(r.log, ["2 down", "17 mail:down", "20 recovered", "20 mail:recovered"]);
  assert.equal(r.status, "pending"); // still failing from here
  assert.ok(r.fails > 0); // keeps the checker looking
});
