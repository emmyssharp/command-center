"""The website. Standard library only."""
import base64
import hmac
import json
import os
import tempfile
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit

from .demo import fill
from .store import OpError, Store, apply_ops, setup_todo

WEB = Path(__file__).resolve().parent.parent / "web"
FILES = {"/": ("index.html", "text/html"), "/app.js": ("app.js", "text/javascript"),
         "/tour.js": ("tour.js", "text/javascript"), "/style.css": ("style.css", "text/css")}
LOCAL = ("127.0.0.1", "localhost", "::1")


def payload(store):
    config, state = store.load()
    return {"config": config, "state": state, "setup_todo": setup_todo(config, state)}


def sample():
    """A made-up day for the product tour. Built in a throwaway folder, never the person's own."""
    with tempfile.TemporaryDirectory() as folder:
        demo = Store(folder)
        demo.init()
        fill(demo)
        return payload(demo)


def snapshot(store):
    """One self-contained, read-only HTML file."""
    data = json.dumps(payload(store), ensure_ascii=False).replace("<", "\\u003c")
    page = (WEB / "index.html").read_text(encoding="utf-8")
    css = (WEB / "style.css").read_text(encoding="utf-8")
    js = (WEB / "app.js").read_text(encoding="utf-8")
    page = page.replace('<link rel="stylesheet" href="style.css">', "<style>\n%s</style>" % css)
    return page.replace('<script src="app.js" defer></script>', "") \
        .replace('<script src="tour.js" defer></script>', "").replace(
        "</body>", '<script type="application/json" id="snapshot">%s</script>\n<script>\n%s</script>\n</body>' % (data, js))


def make_handler(store, password):
    class Handler(BaseHTTPRequestHandler):
        server_version = "CommandCenter"

        def log_message(self, *args):
            pass

        def send(self, code, body, kind="application/json", extra=()):
            body = body if isinstance(body, bytes) else json.dumps(body, ensure_ascii=False).encode()
            self.send_response(code)
            for key, value in (("Content-Type", kind + "; charset=utf-8"), ("Content-Length", str(len(body))),
                               ("Cache-Control", "no-store"), ("X-Content-Type-Options", "nosniff"),
                               ("Referrer-Policy", "no-referrer"),
                               ("Content-Security-Policy", "default-src 'none'; script-src 'self'; style-src 'self'; "
                                "connect-src 'self'; img-src data:; base-uri 'none'; form-action 'none'; "
                                "frame-ancestors 'none'")) + tuple(extra):
                self.send_header(key, value)
            self.end_headers()
            self.wfile.write(body)

        def allowed(self):
            host = self.headers.get("Host", "")
            if password:
                given = self.headers.get("Authorization", "").partition(" ")[2]
                try:
                    given = base64.b64decode(given).partition(b":")[2]
                except ValueError:
                    given = b""
                if not hmac.compare_digest(given, password.encode()):
                    self.send(401, {"error": "Password needed"},
                              extra=(("WWW-Authenticate", 'Basic realm="Command Center"'),))
                    return False
            elif urlsplit("//" + host).hostname not in LOCAL:  # stops other sites reaching it by DNS tricks
                self.send(403, {"error": "Open this page at http://localhost"})
                return False
            return True

        def do_GET(self):
            if not self.allowed():
                return
            path = urlsplit(self.path).path
            try:
                if path in FILES:
                    name, kind = FILES[path]
                    self.send(200, (WEB / name).read_bytes(), kind)
                elif path == "/api/state":
                    self.send(200, payload(store))
                elif path == "/api/demo":
                    self.send(200, sample())
                else:
                    self.send(404, {"error": "Not found"})
            except OpError as error:
                self.send(500, {"error": str(error)})

        def do_POST(self):
            if not self.allowed():
                return
            origin = self.headers.get("Origin")
            if self.headers.get("X-Command-Center") != "1" or \
                    (origin and urlsplit(origin).netloc != self.headers.get("Host")):
                return self.send(403, {"error": "Changes must come from the Command Center page"})
            if urlsplit(self.path).path != "/api/ops":
                return self.send(404, {"error": "Not found"})
            try:
                length = int(self.headers.get("Content-Length", 0))
                if not 0 < length <= 1000000:
                    return self.send(413, {"error": "That change is too large"})
                ops = json.loads(self.rfile.read(length))["ops"]
                store.change(lambda config, state: apply_ops(config, state, ops, "me"))
                self.send(200, payload(store))
            except OpError as error:
                self.send(400, {"error": str(error)})
            except (ValueError, KeyError, TypeError):
                self.send(400, {"error": "That change wasn't readable"})
    return Handler


def serve(store, host="127.0.0.1", port=4680):
    password = os.environ.get("COMMAND_CENTER_PASSWORD", "")
    if host not in LOCAL and len(password) < 12:
        raise OpError("To open this beyond your own computer, set COMMAND_CENTER_PASSWORD "
                      "to 12 or more characters first, and put it behind HTTPS. See docs/hosting.md.")
    server = ThreadingHTTPServer((host, port), make_handler(store, password))
    return server
