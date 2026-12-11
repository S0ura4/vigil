"""Tests for the server agent: python3 apps/worker/src/agent_test.py"""
import importlib.util, os, sys, tempfile, unittest
here = os.path.dirname(os.path.abspath(__file__))
sp = importlib.util.spec_from_file_location("agent", os.environ.get("AGENT", os.path.join(here, "../../web/public/agent/vigil-agent.py")))
A = importlib.util.module_from_spec(sp); sp.loader.exec_module(A)

class Redact(unittest.TestCase):
    def test_secrets_hidden(self):
        for line, secret in [
            ("DB_PASSWORD=hunter2 next", "hunter2"), ('{"password": "p w d", "a":1}', "p w d"), ("api_key: 'abc123'", "abc123"),
            ("Authorization: Bearer abc.def-123456", "abc.def"), ("sent Bearer abcdef123456", "abcdef123456"),
            ("postgres://vigil:s3cr3t@db:5432/x", "s3cr3t"), ("redis://:onlypass@r:6379", "onlypass"), ("Cookie: sid=1; nz_session=zzz", "zzz"),
            ("GET /reset?code=778899&x=1", "778899"), ("GET /x?access_token=qwe", "qwe"), ("jwt eyJhbGciOiJI.eyJzdWIiOiIx.abc", "eyJzdWI"),
            ("key sk_" + "live_51Habcdefghijklmnopqrstuvwxyz0123", "51Habc"), ("login sourav@example.com failed", "sourav@"),
            ("RESEND_API_KEY=re_123", "re_123"), ("client_secret=xyz&grant=1", "xyz"), ("refreshToken: 'tok1'", "tok1"),
        ]:
            self.assertNotIn(secret, A.redact(line), line)
    def test_useful_text_kept(self):
        for line in ["HTTP 500 for /checkout in 1200ms", "status code: 502 from upstream 127.0.0.1:3120", "token expired for user 12",
                     "GET /blog/ten-things-to-know-about-the-2026-budget 200"]:
            self.assertEqual(A.redact(line), line)
    def test_control_chars_and_length(self):
        self.assertEqual(A.redact("\x1b[31mred\x1b[0m\x00!"), "red !")
        self.assertLess(len(A.redact("a b " * 500)), 420)

class Issues(unittest.TestCase):
    def test_grouping_and_levels(self):
        g = A.issues("app", ["2026-01-01 10:00:01 WARNING x: call failed (401 Client Error)", "2026-01-01 10:05:09 WARNING x: call failed (401 Client Error)",
            "INFO: ok, no error here", 'INFO:  1.2.3.4:5 - "GET /a HTTP/1.1" 500 Internal', "Traceback (most recent call last):", "ValueError: bad thing", "0 errors found"])
        self.assertEqual([(x["count"], x["level"]) for x in g], [(1, "error"), (1, "error"), (2, "warning")])

class Nginx(unittest.TestCase):
    def test_discovery(self):
        d = tempfile.mkdtemp(); os.mkdir(d + "/s")
        open(d + "/nginx.conf", "w").write('error_log /l/e.log;\nhttp { access_log /l/a.log; include s/*; }')
        open(d + "/s/a", "w").write('''upstream app { server 127.0.0.1:4100 weight=2; }
          # server { server_name no.com; }
          map $x $y { "" "a;b{"; default z; }
          server { listen 80; server_name www.a.com a.com; return 301 https://a.com$request_uri; }
          server { listen 10.0.0.5:443 ssl http2; server_name www.a.com a.com; error_log /l/a.err warn;
            location /api { proxy_pass http://localhost:5000/; } location / { if ($x) { return 1; } proxy_pass http://app; } }
          server { listen 443 ssl; server_name b.com *.b.com _; root /srv/b; location ~ \\.php$ { fastcgi_pass unix:/run/php.sock; } }''')
        A.NGINX_CONF = d + "/nginx.conf"; s = A.discover()
        self.assertEqual(sorted(s), ["a.com", "b.com"])
        self.assertEqual((s["a.com"]["ports"], s["a.com"]["addr"], s["a.com"]["port"], s["a.com"]["ssl"]), ([4100, 5000], "10.0.0.5", 443, True))
        self.assertEqual((s["a.com"]["error"], s["a.com"]["access"]), (("/l/a.err", True), ("/l/a.log", False)))
        self.assertEqual((s["b.com"]["php"], s["b.com"]["root"]), (True, "/srv/b"))
    def test_unknown_site_is_refused(self):
        A.discover = lambda: {}
        self.assertIn("error", A.checkup("evil.example", "/"))

class SecondChecker(unittest.TestCase):
    def test_refuses_private_odd_and_own_addresses(self):
        for url in ["http://127.0.0.1/", "http://localhost/", "http://169.254.169.254/latest/meta-data", "http://10.0.0.5/", "http://192.168.1.1/", "http://2130706433/",
                    "file:///etc/passwd", "gopher://example.com/", "http://example.com:22/", "https://example.com/ -o /tmp/x", "http:///x"]:
            with self.assertRaises(A.Skip, msg=url):
                A.look(url, 3)
    def test_redirect_to_private_address_is_refused(self):
        calls = []
        real_ip, real_run = A.public_ip, A.run
        A.public_ip = lambda h: "93.184.215.14" if h == "good.example" else real_ip(h)
        A.run = lambda args, t=0: (calls.append(args), (0, "\n302\t0.1\t0.1\thttp://169.254.169.254/\t"))[1]
        try:
            with self.assertRaises(A.Skip):
                A.look("https://good.example/", 5)
        finally:
            A.public_ip, A.run = real_ip, real_run
        self.assertEqual(len(calls), 1)
    def test_bad_request_never_breaks_the_batch(self):
        self.assertTrue(all("skipped" in r for r in A.second_looks([{}, {"url": 5}, {"url": "http://127.0.0.1", "timeoutSec": "x"}])))

if __name__ == "__main__": unittest.main()
