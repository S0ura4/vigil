import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanReport, cleanSites, verdict, type Outside } from "@vigil/db/checkup";

const ok = { code: 200, ms: 40 }, fail = { code: 502, ms: 3 }, none = { code: null, ms: 15000, error: "timed out" };
const server = { hostname: "h", cpus: 4, load: [0, 0, 0], memTotal: 100, memAvail: 60, disks: [{ path: "/", total: 100, used: 30, inodesPct: 5 }] };
const app = { kind: "container", name: "app", status: "running", port: 3000 };
const rep = (over: object = {}) => cleanReport({ host: "a.com", probes: { app: ok, nginx: ok, public: ok }, parts: [app], server, ...over });
const up: Outside = { status: "up", category: "healthy", latencyMs: 90 };
const timeout: Outside = { status: "down", category: "timeout", latencyMs: 10000 };
const title = (r: ReturnType<typeof rep>, o = up) => verdict(r, o).title;

test("checkup verdict names the right culprit", () => {
  assert.equal(verdict(rep(), up).tone, "ok");
  assert.match(title(rep(), timeout), /route from Vigil/);
  assert.match(title(rep({ probes: { app: ok, nginx: ok, public: none } }), timeout), /public address is not/);
  assert.match(title(rep({ probes: { app: ok, nginx: fail, public: fail } }), timeout), /nginx does not pass it on/);
  assert.match(title(rep({ probes: { app: none, nginx: fail }, parts: [{ ...app, status: "exited" }] }), timeout), /app is not running/);
  assert.match(title(rep({ probes: { app: { code: 500, ms: 9 }, nginx: { code: 500, ms: 9 } } })), /failing on its own server/);
  assert.match(title(rep({ probes: { nginx: { code: 200, ms: 4000 } } }), timeout), /slow on its own server/);
  assert.match(title(rep(), { status: "down", category: "forbidden", latencyMs: 50 }), /Vigil gets an error/);
  assert.match(title(rep({ server: { ...server, disks: [{ path: "/", total: 100, used: 96 }] } })), /server needs attention/);
  assert.match(title(rep({ parts: [app, { name: "db", status: "exited", exit: 1, sibling: true }] })), /helper service/);
  // A one-time job that finished well (exit 0) is not a problem.
  assert.equal(verdict(rep({ parts: [app, { name: "migrate", status: "exited", exit: 0, sibling: true }] }), up).tone, "ok");
});

test("agent input is forced into shape", () => {
  const r = cleanReport({
    host: { x: 1 }, probes: "no", parts: [{ name: ["a"], restarts: "9" }], logs: "x",
    issues: [{ line: "a\u0000b" + "x".repeat(9999), level: "<b>" }], access: { codes: { "5xx": 2, evil: 3 } },
  });
  assert.equal(r.host, "");
  assert.equal(r.parts[0].name, "");
  assert.equal(r.parts[0].restarts, 0);
  assert.ok(r.issues[0].line.startsWith("abx") && r.issues[0].line.length <= 420);
  assert.deepEqual(r.access!.codes, { "5xx": 2 });
  assert.doesNotThrow(() => verdict(cleanReport(null), up));
  assert.deepEqual(cleanSites([{ host: "A.com", ports: [1] }, { host: "x y" }, 5]), [{ host: "a.com", ports: [1], php: false }]);
});
