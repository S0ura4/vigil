#!/usr/bin/env python3
"""Vigil server agent: a read-only checkup for the sites on this server.

What it does
  * asks Vigil every ~20 s (outgoing HTTPS only) whether a site needs a checkup
  * for that site: tests it locally, looks at its container/service, reads recent log lines, masks secrets, sends the result
What it can't do
  * it opens no port, changes nothing, and never runs a command, URL or file path that Vigil sends.
    Vigil may only name a site, and the site must already be in this server's nginx config.
  * one exception, off unless you run "checker on" here: as Vigil's second checker it also opens public web addresses
    that Vigil asks about, and sends back only the status code and the time. Private addresses are refused.
  * it does not update itself: re-run the install command for a new version.

Usage: vigil-agent.py sites | check <site> | checker on|off | enroll --url URL --code CODE | run
       ("sites" and "check" only print to the screen; nothing is sent.)
Python 3.8+, standard library only.
"""
import argparse, collections, concurrent.futures, datetime, glob, ipaddress, json, os, re, shutil, socket, subprocess, sys, time
import urllib.error, urllib.parse, urllib.request

VERSION = "1.1.0"
CONFIG = "/etc/vigil-agent/config.json"
NGINX_CONF = os.environ.get("VIGIL_NGINX_CONF", "/etc/nginx/nginx.conf")
UA = "vigil-agent/" + VERSION
TAIL_BYTES = 1024 * 1024
MAX_LINE = 400


def run(args, timeout=15):
    """Run a fixed command (never through a shell). Returns stdout+stderr, or '' when it fails to start."""
    try:
        p = subprocess.run(args, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, stdin=subprocess.DEVNULL, timeout=timeout)
        return p.returncode, p.stdout.decode("utf-8", "replace")
    except (OSError, subprocess.SubprocessError):
        return -1, ""


# ------------------------------------------------------------------ secrets never leave the server
_MASK = "[hidden]"
_RULES = [
    (re.compile(r"(?i)\b(authorization|proxy-authorization|cookie|set-cookie)(\"?\s*[:=]\s*).*"), r"\1\2" + _MASK),
    (re.compile(r"(?i)\b(bearer|basic)\s+[A-Za-z0-9._~+/=-]{8,}"), r"\1 " + _MASK),
    (re.compile(r"\beyJ[A-Za-z0-9_-]{8,}(?:\.[A-Za-z0-9_-]*){1,2}"), _MASK),
    (re.compile(r"([a-z][a-z0-9+.-]*://)[^/\s:@]*:[^/\s@]+@", re.I), r"\1" + _MASK + "@"),
    (re.compile(r"(?i)([?&](?:code|state|key|sig|signature|auth|session|sid|nonce|otp|email)=)[^&\s\"']+"), r"\1" + _MASK),
    (re.compile(r"(?i)([\w-]*(?:passw(?:or)?d|passwd|passphrase|pwd|secret|token|api[_-]?key|access[_-]?key|private[_-]?key|session[_-]?id)[\w-]*[\"']?\s*[=:]\s*)"
                r"(\"[^\"]*\"|'[^']*'|[^\s&,;\"'}\])]+)"), r"\1" + _MASK),
    (re.compile(r"\b([A-Za-z0-9])[A-Za-z0-9._%+-]*@([A-Za-z0-9.-]+\.[A-Za-z]{2,})"), r"\1***@\2"),
]
_LONG = re.compile(r"[A-Za-z0-9_+=-]{32,}")


def _mask_long(m):
    s = m.group(0)
    return _MASK if re.search(r"\d", s) and re.search(r"[A-Za-z]", s) and s.count("-") < 4 else s


def redact(line):
    line = re.sub(r"\x1b\[[0-9;]*[A-Za-z]", "", line)
    line = "".join(c if c >= " " or c == "\t" else " " for c in line).rstrip()
    for rx, to in _RULES:
        line = rx.sub(to, line)
    line = _LONG.sub(_mask_long, line)
    return line if len(line) <= MAX_LINE else line[:MAX_LINE] + " …"


# ------------------------------------------------------------------ nginx config (read, never run)
def _tokens(text):
    for m in re.finditer(r"#[^\n]*|\"(?:\\.|[^\"\\])*\"|'(?:\\.|[^'\\])*'|[{};]|(?:\$\{\w+\}|\\.|[^\s{};])+", text):
        t = m.group(0)
        if t[0] == "#":
            continue
        yield t[1:-1] if len(t) > 1 and t[0] in "\"'" and t[-1] == t[0] else t


def parse_nginx(path, depth=0):
    """-> [(args, children|None)], with include files expanded."""
    if depth > 8:
        return []
    try:
        with open(path, encoding="utf-8", errors="replace") as f:
            toks = _tokens(f.read())
    except OSError:
        return []
    root = []
    stack, cur = [root], []
    for t in toks:
        if t == ";":
            if cur and cur[0] == "include" and len(cur) > 1:
                pat = cur[1] if cur[1].startswith("/") else os.path.join(os.path.dirname(NGINX_CONF), cur[1])
                for p in sorted(glob.glob(pat)):
                    stack[-1].extend(parse_nginx(p, depth + 1))
            elif cur:
                stack[-1].append((cur, None))
            cur = []
        elif t == "{":
            kids = []
            stack[-1].append((cur or [""], kids))
            stack.append(kids)
            cur = []
        elif t == "}":
            if len(stack) > 1:
                stack.pop()
            cur = []
        else:
            cur.append(t)
    return root


def _walk(nodes):
    for args, kids in nodes:
        yield args, kids
        if kids:
            yield from _walk(kids)


def _logpath(nodes, name, default):
    for a, k in nodes:
        if k is None and a[0] == name and len(a) > 1:
            return (a[1], True)
    return (default[0], False)


def bare(host):
    host = host.lower().rstrip(".")
    return host[4:] if host.startswith("www.") else host


def discover():
    """Every site in nginx: {bare host: {...}}"""
    tree = parse_nginx(NGINX_CONF)
    http = [n for a, k in tree if a[0] == "http" and k for n in k] or tree
    ups = {a[1]: [x[1] for x, _ in k if x[0] == "server" and len(x) > 1] for a, k in http if a[0] == "upstream" and k and len(a) > 1}
    acc0 = (_logpath(http, "access_log", ("/var/log/nginx/access.log", False))[0], False)
    err0 = (_logpath(http, "error_log", _logpath(tree, "error_log", ("/var/log/nginx/error.log", False)))[0], False)
    sites = {}
    for a, k in http:
        if a[0] != "server" or k is None:
            continue
        names = [n for x, _ in k if x[0] == "server_name" for n in x[1:] if "." in n and not re.search(r"[*~^$]", n)]
        names = [n for n in names if not re.match(r"^\d+(\.\d+){3}$", n)]
        if not names:
            continue
        root = next((x[1] for x, _ in k if x[0] == "root" and len(x) > 1), None)
        targets = []  # (location, target)
        fcgi = False
        for x, kk in k:
            if x[0] == "location" and kk is not None:
                for y, _ in _walk(kk):
                    if y[0] == "proxy_pass" and len(y) > 1:
                        targets.append((x[-1], y[1]))
                    fcgi = fcgi or y[0] == "fastcgi_pass"
                    if y[0] == "root" and root is None and len(y) > 1 and x[-1] == "/":
                        root = y[1]
        if not targets and root is None:
            continue  # redirect-only block
        targets.sort(key=lambda t: (t[0] != "/", len(t[0])))
        ports = []
        for _, t in targets:
            m = re.match(r"https?://([^/:$]+)(?::(\d+))?", t)
            if not m:
                continue
            for s in ups.get(m.group(1), [m.group(1) + ":" + (m.group(2) or "80")]):
                h, _, p = s.partition(":")
                if h in ("127.0.0.1", "localhost", "0.0.0.0", "[") and (p or "80").isdigit() and int(p or 80) not in ports:
                    ports.append(int(p or 80))
        ssl, addr, port = False, "127.0.0.1", 80
        for x, _ in k:
            if x[0] != "listen" or len(x) < 2 or x[1].startswith(("[", "unix:")):
                continue
            h, _, p = x[1].rpartition(":")
            if "ssl" in x or not ssl:
                ssl = "ssl" in x
                port = int(p) if p.isdigit() else 80
                addr = h if re.match(r"^\d+(\.\d+){3}$", h) and h != "0.0.0.0" else "127.0.0.1"
        site = {"names": names, "root": root, "php": fcgi, "ports": ports, "ssl": ssl, "addr": addr, "port": port,
                "access": _logpath(k, "access_log", acc0), "error": _logpath(k, "error_log", err0)}
        for n in names:
            old = sites.get(bare(n))
            if old is None or (ssl and not old["ssl"]):
                sites[bare(n)] = site
    return sites


# ------------------------------------------------------------------ logs
def tail(path, nbytes=TAIL_BYTES):
    def last(p):
        with open(p, "rb") as f:
            size = f.seek(0, 2)
            f.seek(max(0, size - nbytes))
            lines = f.read(nbytes).decode("utf-8", "replace").splitlines()
            return lines[1:] if size > nbytes else lines
    try:
        out = last(path)
        if len(out) < 50 and os.path.isfile(path + ".1"):  # just rotated: include yesterday's end
            out = last(path + ".1") + out
        return out
    except OSError:
        return None


BAD = re.compile(r"\b(emerg|alert|crit(?:ical)?|fatal|err(?:or)?|exception|traceback|panic|uncaught|unhandled|segfault|oom|killed|refused|timed? ?out|warn(?:ing)?)\b|\w+(?:Error|Exception)\b|\" 5\d\d[ \n]", re.I)
WARN = re.compile(r"\bwarn(ing)?\b", re.I)
SEVERE = re.compile(r"emerg|crit|fatal|exception|traceback|panic|uncaught|unhandled|segfault|oom|(?<!no )\berr(or)?\b|Error\b|\" 5\d\d", re.I)
LEVEL = re.compile(r"\b(DEBUG|INFO|NOTICE|WARN(?:ING)?|ERROR|CRITICAL|FATAL)\b")  # the app's own label beats guessing from words
NOISE = re.compile(r"^\s*(raise |File \"|at )|Traceback \(most recent|During handling of the above")
CALM = re.compile(r"\b(?:0|no) errors?\b|error[_-]?(?:log|page)s?\b", re.I)


def issues(source, lines):
    """Problem lines, with repeats folded together (numbers and ids ignored), most recent group first."""
    groups = collections.OrderedDict()
    for ln in lines:
        if NOISE.search(ln) or not BAD.search(CALM.sub("", ln)):
            continue
        lv = LEVEL.search(ln[:120])
        lv = lv.group(1) if lv else ""
        if lv in ("DEBUG", "INFO", "NOTICE") and not re.search(r"\" 5\d\d\b", ln):
            continue
        key = re.sub(r"0x[0-9a-f]+|[0-9a-f]{8,}|\d+", "#", ln.lower())
        key = re.sub(r"client: [^,]+|port: #", "", key)[:220]
        g = groups.pop(key, None) or {"source": source, "count": 0}
        g["count"] += 1
        g["line"] = redact(ln)
        soft = lv.startswith("WARN") or (not lv and WARN.search(ln) and not SEVERE.search(ln))
        g["level"] = "warning" if soft else "error"
        groups[key] = g
    return list(reversed(groups.values()))[:25]


_ACC = re.compile(r'^(\S+) \S+ \S+ \[([^\]]+)\] "(?:(\S+) (\S+)[^"]*|[^"]*)" (\d{3}) ')


def access_summary(path, own):
    lines = tail(path)
    if lines is None:
        return None
    now = datetime.datetime.now(datetime.timezone.utc)
    codes, paths, errs, ips = (collections.Counter() for _ in range(4))
    first, n = None, 0
    for ln in lines:
        m = _ACC.match(ln)
        if not m:
            continue
        try:
            at = datetime.datetime.strptime(m.group(2), "%d/%b/%Y:%H:%M:%S %z")
        except ValueError:
            continue
        if (now - at).total_seconds() > 3600:
            continue
        first = first or at
        n += 1
        p = redact((m.group(4) or "-").split("?")[0])[:120]
        codes[m.group(5)[0] + "xx"] += 1
        paths[p] += 1
        ips[m.group(1)] += 1
        if m.group(5)[0] == "5":
            errs[m.group(5) + " " + p] += 1
    top = lambda c: [{"name": k, "n": v} for k, v in c.most_common(5)]
    return {"file": path, "own": own, "total": n, "minutes": round((now - first).total_seconds() / 60) if first else 0,
            "codes": dict(codes), "topPaths": top(paths), "topErrors": top(errs), "topIps": top(ips)}


# ------------------------------------------------------------------ server, container, service
def host_info():
    mem = {}
    try:
        with open("/proc/meminfo") as f:
            for ln in f:
                k, v = ln.split(":")
                mem[k] = int(v.split()[0]) * 1024
    except (OSError, ValueError):
        pass
    try:
        with open("/proc/uptime") as f:
            up = int(float(f.read().split()[0]))
    except OSError:
        up = 0
    disks = []
    for p in ("/", "/var", "/var/lib/docker", "/home"):
        try:
            if p != "/" and os.stat(p).st_dev in [d["dev"] for d in disks]:
                continue
            u, s = shutil.disk_usage(p), os.statvfs(p)
            disks.append({"dev": os.stat(p).st_dev, "path": p, "total": u.total, "used": u.used,
                          "inodesPct": round(100 * (1 - s.f_favail / s.f_files)) if s.f_files else 0})
        except OSError:
            pass
    for d in disks:
        d.pop("dev")
    _, failed = run(["systemctl", "list-units", "--state=failed", "--plain", "--no-legend", "--no-pager"])
    return {"hostname": socket.gethostname(), "cpus": os.cpu_count() or 1, "load": [round(x, 2) for x in os.getloadavg()],
            "memTotal": mem.get("MemTotal", 0), "memAvail": mem.get("MemAvailable", 0),
            "swapTotal": mem.get("SwapTotal", 0), "swapFree": mem.get("SwapFree", 0), "uptimeSec": up, "disks": disks,
            "failedUnits": [l.split()[0] for l in failed.splitlines() if l.strip() and "." in l.split()[0]][:10],
            "rebootNeeded": os.path.exists("/var/run/reboot-required")}


def oom_kills():
    rc, out = run(["journalctl", "-k", "--since", "-24h", "--no-pager", "-o", "short-iso", "-g", "Out of memory"], 20)
    return [redact(l) for l in out.splitlines() if "Out of memory" in l][-5:] if rc == 0 else []


_FMT = ('{"name":{{json .Name}},"status":{{json .State.Status}},"started":{{json .State.StartedAt}},"restarts":{{.RestartCount}},'
        '"oom":{{.State.OOMKilled}},"exit":{{.State.ExitCode}},"health":{{if .State.Health}}{{json .State.Health.Status}}{{else}}null{{end}},'
        '"project":{{json (index .Config.Labels "com.docker.compose.project")}},"ports":{{json .HostConfig.PortBindings}}}')


def containers():
    if not shutil.which("docker"):
        return []
    rc, ids = run(["docker", "ps", "-aq", "--no-trunc"])
    if rc != 0 or not ids.split():
        return []
    _, out = run(["docker", "inspect", "--format", _FMT] + ids.split(), 30)  # no env, no args: those hold secrets
    res = []
    for ln in out.splitlines():
        try:
            c = json.loads(ln)
        except ValueError:
            continue
        c["name"] = c["name"].lstrip("/")
        c["ports"] = [int(b["HostPort"]) for v in (c["ports"] or {}).values() for b in (v or []) if str(b.get("HostPort", "")).isdigit()]
        res.append(c)
    return res


def unit_on_port(port):
    """systemd unit that listens on a local port (for apps that are not in Docker)."""
    _, out = run(["ss", "-ltnpH", "sport = :%d" % port])
    m = re.search(r"pid=(\d+)", out)
    if not m:
        return None
    try:
        with open("/proc/%s/cgroup" % m.group(1)) as f:
            u = re.findall(r"([\w@.\\-]+\.service)", f.read())
        return u[-1] if u else None
    except OSError:
        return None


def unit_info(unit):
    _, out = run(["systemctl", "show", unit, "-p", "ActiveState,SubState,NRestarts,ActiveEnterTimestamp"])
    d = dict(l.split("=", 1) for l in out.splitlines() if "=" in l)
    return {"kind": "service", "name": unit, "status": d.get("ActiveState", "unknown"), "detail": d.get("SubState", ""),
            "restarts": int(d.get("NRestarts") or 0), "started": d.get("ActiveEnterTimestamp", "")}


def probe(url, resolve=None, headers=(), timeout=15):
    args = ["curl", "-gsk", "-o", "/dev/null", "--max-time", str(timeout), "-A", UA + " (checkup)",
            "-w", "\n%{http_code} %{time_starttransfer} %{time_total} %{errormsg}"]
    for h in headers:
        args += ["-H", h]
    if resolve:
        args += ["--resolve", resolve]
    _, out = run(args + ["--", url], timeout + 5)
    p = out.strip().split(" ", 3)
    try:
        code = int(p[0])
        return {"code": code or None, "ms": round(float(p[2]) * 1000), "error": redact(p[3]) if code == 0 and len(p) > 3 else None}
    except (ValueError, IndexError):
        return {"code": None, "ms": 0, "error": "could not run curl"}


# ------------------------------------------------------------------ one site
def checkup(host, path="/"):
    t0 = time.time()
    site = discover().get(bare(host))
    if not site:
        return {"v": 1, "agent": VERSION, "host": host, "error": "This site is not in the server's nginx config any more.", "server": host_info()}
    if not re.match(r"^/[^\s\\]{0,500}$", path or ""):
        path = "/"
    name = next((n for n in site["names"] if n == host), site["names"][0])
    scheme = "https" if site["ssl"] else "http"
    probes = {"nginx": probe("%s://%s:%d%s" % (scheme, name, site["port"], path), "%s:%d:%s" % (name, site["port"], site["addr"])),
              "public": probe("%s://%s%s" % (scheme, name, path))}
    parts, logs, found = [], [], []

    def add_log(source, lines, keep=80):
        if lines is None:
            logs.append({"source": source, "lines": [], "note": "log file not found or not readable"})
            return
        found.extend(issues(source, lines))
        logs.append({"source": source, "lines": [redact(l) for l in lines[-keep:]]})

    cs = containers()
    if site["ports"]:
        port = site["ports"][0]
        probes["app"] = dict(probe("http://127.0.0.1:%d%s" % (port, path), headers=["Host: " + name, "X-Forwarded-Proto: " + scheme]), port=port)
    for port in site["ports"][:3]:
        mine = [c for c in cs if port in c["ports"]]
        mine.sort(key=lambda c: c["status"] != "running")
        if mine:
            c = mine[0]
            if any(x["name"] == c["name"] for x in parts):
                continue
            part = {"kind": "container", "name": c["name"], "status": c["status"], "detail": c["health"] or "", "restarts": c["restarts"],
                    "started": c["started"], "oom": c["oom"], "port": port}
            if c["status"] == "running":
                _, st = run(["docker", "stats", "--no-stream", "--format", "{{.CPUPerc}}|{{.MemUsage}}", c["name"]], 20)
                if "|" in st:
                    part["cpu"], part["mem"] = [x.strip() for x in st.strip().splitlines()[-1].split("|")[:2]]
            parts.append(part)
            _, out = run(["docker", "logs", "--tail", "1500", "--since", "24h", c["name"]], 30)
            add_log("app log (%s)" % c["name"], out.splitlines())
            if c["project"]:  # the rest of its compose stack: database, cache, worker
                parts += [{"kind": "container", "name": o["name"], "status": o["status"], "detail": o["health"] or "", "restarts": o["restarts"],
                           "started": o["started"], "oom": o["oom"], "exit": o["exit"], "sibling": True}
                          for o in cs if o["project"] == c["project"] and o["name"] != c["name"] and port not in o["ports"]][:8]
        else:
            unit = unit_on_port(port)
            if unit:
                parts.append(dict(unit_info(unit), port=port))
                _, out = run(["journalctl", "-u", unit, "-n", "800", "--since", "-24h", "--no-pager", "-o", "short-iso"], 20)
                add_log("app log (%s)" % unit, out.splitlines())
            else:
                parts.append({"kind": "port", "name": "port %d" % port, "status": "nothing listening", "restarts": 0, "port": port})
    parts.append(unit_info("nginx.service"))
    if site["php"]:
        _, out = run(["systemctl", "list-units", "--type=service", "--plain", "--no-legend", "--no-pager", "php*-fpm*"])
        parts += [unit_info(l.split()[0]) for l in out.splitlines() if l.strip()][:3]
        for f in sorted(glob.glob("/var/log/php*fpm.log"))[-1:]:
            add_log("php-fpm log", tail(f))
        if site["root"]:
            dbg = os.path.join(site["root"], "wp-content", "debug.log")
            if os.path.isfile(dbg):
                add_log("WordPress debug.log", tail(dbg))

    epath, eown = site["error"]
    if epath not in ("off", "/dev/null", "stderr"):
        lines = tail(epath)
        if lines is not None and not eown:  # shared file: keep only this site's lines
            want = set(site["names"])
            lines = [l for l in lines if any(("server: %s," % n) in l or ('host: "%s"' % n) in l for n in want)]
        add_log("nginx error log", lines)
    apath, aown = site["access"]
    access = None if apath in ("off", "/dev/null") or "$" in apath else access_summary(apath, aown)
    srv = host_info()
    srv["oomKills"] = oom_kills()
    found.sort(key=lambda g: g["level"] != "error")
    return {"v": 1, "agent": VERSION, "host": name, "probes": probes, "parts": parts, "server": srv, "access": access,
            "issues": found[:40], "logs": logs, "tookMs": round((time.time() - t0) * 1000)}


# ------------------------------------------------------------------ second checker (opt-in)
class Skip(Exception):
    """This server can't or won't judge that address."""


def public_ip(host):
    """The address to connect to. Refuses private ones and this very server (a request to itself proves nothing)."""
    ips = [i[4][0] for i in socket.getaddrinfo(host, None, socket.AF_INET, socket.SOCK_STREAM)]
    for ip in ips:
        if not ipaddress.ip_address(ip).is_global:
            raise Skip("not a public address")
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
            try:
                s.bind((ip, 0))  # only works for an address of this machine
            except OSError:
                continue
        raise Skip("runs on this same server")
    return ips[0]


def look(url, timeout):
    """Open a web address like a visitor: follow redirects (each one checked again), certificate must be valid."""
    end, total = time.time() + timeout, 0
    for _ in range(8):
        u = urllib.parse.urlsplit(url)
        port = u.port or (443 if u.scheme == "https" else 80)
        if u.scheme not in ("http", "https") or not u.hostname or port not in (80, 443, 8080, 8443) or re.search(r"[\s\x00-\x1f]", url):
            raise Skip("address not allowed")
        try:
            ip = public_ip(u.hostname)
        except (OSError, UnicodeError):
            return {"code": None, "ms": total, "error": "name not found"}
        left = max(1, end - time.time())
        _, out = run(["curl", "-q", "-gs", "-o", "/dev/null", "--noproxy", "*", "--proto", "=http,https", "--max-time", "%.1f" % left,
                      "-A", "VigilMonitor/0.1 (+uptime check; second location)", "--resolve", "%s:%d:%s" % (u.hostname, port, ip),
                      "-w", "\n%{http_code}\t%{time_starttransfer}\t%{time_total}\t%{redirect_url}\t%{errormsg}", "--", url], left + 5)
        p = (out.rsplit("\n", 1)[-1].split("\t") + [""] * 5)[:5]
        try:
            code = int(p[0])
            total += round(float(p[1] if code else p[2]) * 1000)
        except ValueError:
            raise Skip("could not run curl")
        if not code:
            return {"code": None, "ms": total, "error": redact(p[4])[:200] or "no answer"}
        if 300 <= code < 400 and p[3]:
            url = p[3]
            if time.time() >= end:
                return {"code": None, "ms": total, "error": "timed out"}
            continue
        return {"code": code, "ms": total}
    return {"code": None, "ms": total, "error": "too many redirects"}


def second_looks(asks):
    def one(a):
        res = {"monitorId": a.get("monitorId")}
        try:
            res.update(look(str(a.get("url", "")), min(60, max(1, int(a.get("timeoutSec", 10))))))
        except Skip as e:
            res["skipped"] = str(e)
        except Exception as e:
            res["skipped"] = "check failed: " + type(e).__name__
        return res
    with concurrent.futures.ThreadPoolExecutor(8) as pool:
        return list(pool.map(one, asks[:40]))


# ------------------------------------------------------------------ talking to Vigil
class _NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *a, **k):
        return None  # never carry the token to another address


_http = urllib.request.build_opener(_NoRedirect)


def post(base, path, body, token=None):
    req = urllib.request.Request(base.rstrip("/") + path, json.dumps(body).encode(), {"content-type": "application/json", "user-agent": UA})
    if token:
        req.add_header("authorization", "Bearer " + token)
    with _http.open(req, timeout=30) as r:
        return json.loads(r.read(1 << 20) or b"{}")


def say(msg):
    print(msg, flush=True)


def cmd_enroll(a):
    if not a.url.startswith("https://") and not re.match(r"^http://(127\.0\.0\.1|localhost)(:|/|$)", a.url):
        sys.exit("The Vigil address must start with https://")
    try:
        r = post(a.url, "/api/agent/enroll", {"code": a.code, "hostname": socket.gethostname(), "version": VERSION})
    except urllib.error.HTTPError as e:
        sys.exit("Vigil refused the code (HTTP %d). It works once and expires after 30 minutes: make a new one on the Servers page." % e.code)
    except (OSError, ValueError) as e:
        sys.exit("Could not reach Vigil: %s" % e)
    os.makedirs(os.path.dirname(a.config), mode=0o700, exist_ok=True)
    save_config(a.config, {"url": a.url.rstrip("/"), "token": r["token"]})
    say("Connected to Vigil as \"%s\"." % r.get("name", "server"))


def save_config(path, cfg):
    fd = os.open(path + ".new", os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "w") as f:
        json.dump(cfg, f)
    os.replace(path + ".new", path)


def load_config(path):
    with open(path) as f:
        return json.load(f)


def cmd_checker(a):
    cfg = load_config(a.config)
    cfg["checker"] = a.state == "on"
    save_config(a.config, cfg)
    say("Second checker is %s. It takes effect within a minute." % a.state)


def cmd_run(a):
    cfg = load_config(a.config)
    say("vigil-agent %s: checking in with %s" % (VERSION, cfg["url"]))
    wait, fails = 20, 0
    while True:
        try:
            cfg = load_config(a.config)
            checker = cfg.get("checker") is True
            sites = [{"host": h, "ports": s["ports"], "php": s["php"]} for h, s in sorted(discover().items())][:200]
            r = post(cfg["url"], "/api/agent/poll", {"version": VERSION, "hostname": socket.gethostname(), "sites": sites, "server": host_info(), "checker": checker}, cfg["token"])
            if fails:
                say("back in touch with Vigil")
            fails, wait = 0, max(10, min(300, int(r.get("pollSec", 20))))
            if checker and r.get("second"):
                post(cfg["url"], "/api/agent/second", {"results": second_looks(r["second"])}, cfg["token"])
            for job in (r.get("jobs") or [])[:20]:
                data = checkup(str(job.get("host", "")), str(job.get("path", "/")))
                post(cfg["url"], "/api/agent/report", {"monitorId": job.get("monitorId"), "kind": job.get("kind"), "incidentId": job.get("incidentId"), "data": data}, cfg["token"])
                if job.get("kind") != "auto":
                    say("sent %s checkup for %s" % (job.get("kind"), data["host"]))
        except urllib.error.HTTPError as e:
            fails += 1
            wait = 600 if e.code == 401 else min(300, 20 * 2 ** min(fails, 4))
            if fails in (1, 5) or fails % 50 == 0:
                say("Vigil answered HTTP %d%s" % (e.code, " (this server was disconnected in Vigil)" if e.code == 401 else ""))
        except Exception as e:  # keep running: one bad checkup must not stop the agent
            fails += 1
            wait = min(300, 20 * 2 ** min(fails, 4))
            if fails in (1, 5) or fails % 50 == 0:
                say("check-in failed: %s: %s" % (type(e).__name__, redact(str(e))))
        if a.once:
            return
        time.sleep(wait)


def main():
    p = argparse.ArgumentParser(description="Vigil server agent (read-only)")
    p.add_argument("--config", default=CONFIG)
    sub = p.add_subparsers(dest="cmd", required=True)
    e = sub.add_parser("enroll"); e.add_argument("--url", required=True); e.add_argument("--code", required=True)
    r = sub.add_parser("run"); r.add_argument("--once", action="store_true")
    c = sub.add_parser("check"); c.add_argument("host"); c.add_argument("--path", default="/")
    k = sub.add_parser("checker"); k.add_argument("state", choices=["on", "off"])
    sub.add_parser("sites"); sub.add_parser("version")
    a = p.parse_args()
    if a.cmd == "enroll":
        cmd_enroll(a)
    elif a.cmd == "checker":
        cmd_checker(a)
    elif a.cmd == "run":
        cmd_run(a)
    elif a.cmd == "check":
        say(json.dumps(checkup(a.host, a.path), indent=2, ensure_ascii=False))
    elif a.cmd == "sites":
        for h, s in sorted(discover().items()):
            say("%-45s %s" % (h, "ports " + ", ".join(map(str, s["ports"])) if s["ports"] else "php" if s["php"] else "static files"))
    else:
        say(VERSION)


if __name__ == "__main__":
    main()
