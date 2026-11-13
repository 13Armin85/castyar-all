"""Bounded anonymous security checks; no SMS, credentials, writes or load tests.

Run only against an authorized deployment. JSON contains assertions and status
codes, never cookie values, CSRF tokens or response bodies.
"""
import argparse
import concurrent.futures
import http.cookiejar
import json
import re
import socket
import ssl
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("origin")
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--ports", action="store_true")
    args = parser.parse_args()
    origin = args.origin.rstrip("/")
    parsed = urllib.parse.urlsplit(origin)
    if parsed.scheme != "https" or not parsed.hostname or parsed.path or parsed.username:
        parser.error("origin must be an HTTPS origin without credentials or path")
    jar = http.cookiejar.CookieJar()
    opener = urllib.request.build_opener(
        urllib.request.HTTPSHandler(context=ssl.create_default_context()),
        urllib.request.HTTPCookieProcessor(jar), NoRedirect(),
    )
    results = []

    def check(name, condition, **evidence):
        results.append({"check": name, "passed": bool(condition), **evidence})

    def request(path, method="GET", headers=None, data=None):
        time.sleep(0.3)
        req = urllib.request.Request(origin + path, method=method, headers=headers or {}, data=data)
        try:
            response = opener.open(req, timeout=15)
        except urllib.error.HTTPError as exc:
            response = exc
        with response:
            return response.status, response.headers, response.read(2 * 1024 * 1024)

    status, headers, body = request("/")
    check("HTTPS certificate trusted and login page available", status == 200, status=status)
    for name, expected in [("X-Content-Type-Options", "nosniff"), ("X-Frame-Options", "DENY"), ("Referrer-Policy", "no-referrer")]:
        check(name, headers.get(name) == expected)
    check("HSTS enabled", "max-age=" in headers.get("Strict-Transport-Security", ""))
    check("HTML private and not stored", "no-store" in headers.get("Cache-Control", ""))
    csp = headers.get("Content-Security-Policy", "")
    nonce = re.search(r"'nonce-([^']+)'", csp)
    check("CSP nonce, framing and object restrictions", bool(nonce) and "'unsafe-eval'" not in csp and "frame-ancestors 'none'" in csp and "object-src 'none'" in csp)
    status, second, _ = request("/")
    second_nonce = re.search(r"'nonce-([^']+)'", second.get("Content-Security-Policy", ""))
    check("CSP nonce changes per request", nonce and second_nonce and nonce.group(1) != second_nonce.group(1))
    check("Server version hidden", not re.search(r"nginx/|Next.js|Express", headers.get("Server", "") + headers.get("X-Powered-By", ""), re.I))

    status, headers, body = request("/api/v1/auth/config")
    config = json.loads(body)
    check("SMS is the only configured login", status == 200 and config.get("mode") == "phone" and config.get("allowPassword") is False)
    cookies = headers.get_all("Set-Cookie", [])
    check("OTP cookie Secure HttpOnly SameSite", any("castyar_otp=" in c and all(x in c.lower() for x in ["secure", "httponly", "samesite=lax"]) for c in cookies))
    csrf = config.get("csrfToken", "")
    valid = {"Origin": origin, "X-Requested-With": "Castyar", "X-Castyar-CSRF": csrf, "Content-Type": "application/json"}
    for path in ["/auth/login", "/auth/register"]:
        status, _, _ = request("/api/v1" + path, "POST", valid, b"{}")
        check("Password endpoint disabled: " + path, status == 403, status=status)
    for path in ["/me", "/history", "/groups", "/media/1", "/specialties/1", "/jobs?city=%27%20OR%201%3D1--"]:
        # /specialties/{id} has no read handler; it must still enforce authentication.
        status, _, _ = request("/api/v1" + path)
        check("Anonymous data denied: " + path, status in (401, 404, 405), status=status)
    for label, extra, expected in [
        ("Foreign Origin", {"Origin": "https://attacker.invalid"}, 403),
        ("Missing CSRF", {"X-Castyar-CSRF": ""}, 403),
        ("Forged session", {"Cookie": "castyar_session=" + "a" * 64 + "; castyar_otp=" + next(c.value for c in jar if c.name == "castyar_otp")}, 401),
    ]:
        status, _, _ = request("/api/v1/me/preferences", "PUT", {**valid, **extra}, b'{"theme":"dark"}')
        check(label + " denied", status == expected, status=status)
    for path in ["/.env", "/.git/config", "/identity/.env", "/api/v1/..%2F..%2F.env"]:
        status, _, body = request(path)
        check("Private source unavailable: " + path, status in (400, 401, 403, 404, 405) and b"DATABASE_URL=" not in body and b"[core]" not in body, status=status)

    if args.ports:
        def probe(port):
            try:
                with socket.create_connection((parsed.hostname, port), timeout=2):
                    return port, True
            except OSError:
                return port, False
        public = {22, 80, 443, 15051}
        private = {13000, 18080, 15080, 15052, 19001, 5432, 6379, 9000, 9001}
        with concurrent.futures.ThreadPoolExecutor(max_workers=3) as pool:
            for port, opened in pool.map(probe, sorted(public | private)):
                check("Port policy " + str(port), opened == (port in public), reachable=opened)
    result = {"origin": origin, "checkedAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()), "checks": results, "failed": sum(not x["passed"] for x in results)}
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(result, indent=2) + "\n", encoding="utf-8")
    print(json.dumps({"checks": len(results), "failed": result["failed"], "failures": [x for x in results if not x["passed"]]}))
    return bool(result["failed"])


if __name__ == "__main__":
    raise SystemExit(main())
