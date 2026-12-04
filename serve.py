"""Puzzle Trainer local server (needed so the chess engine can run)."""
import http.server, os, socket, webbrowser, subprocess, sys, urllib.request, urllib.error, urllib.parse

PORT = 8791
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "app")
URL = f"http://127.0.0.1:{PORT}/index.html"
DATA = os.path.join(os.path.dirname(os.path.abspath(__file__)), "data", "games.json")


class H(http.server.SimpleHTTPRequestHandler):
    extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map, ".wasm": "application/wasm", ".js": "text/javascript"}

    def __init__(self, *a, **kw):
        super().__init__(*a, directory=ROOT, **kw)

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def log_message(self, *a):
        pass

    def do_GET(self):
        if self.path.startswith("/proxy?"):
            return self.proxy()
        if self.path.startswith("/api/games"):
            body = open(DATA, "rb").read() if os.path.exists(DATA) else b"{}"
            self.send_response(200); self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(body))); self.end_headers(); self.wfile.write(body)
            return
        return super().do_GET()

    def do_POST(self):
        if not self.path.startswith("/api/games"):
            self.send_error(404); return
        body = self.rfile.read(int(self.headers.get("Content-Length", 0)))
        os.makedirs(os.path.dirname(DATA), exist_ok=True)
        tmp = DATA + ".tmp"
        with open(tmp, "wb") as f:
            f.write(body)
        os.replace(tmp, DATA)
        self.send_response(204); self.end_headers()

    def proxy(self):
        """Fetch games from Chess.com / Lichess for the page (avoids browser blocks)."""
        q = urllib.parse.parse_qs(urllib.parse.urlparse(self.path).query)
        url = (q.get("u") or [""])[0]
        host = urllib.parse.urlparse(url).hostname or ""
        if not url.startswith("https://") or host not in ("api.chess.com", "lichess.org"):
            self.send_error(400); return
        req = urllib.request.Request(url, headers={"User-Agent": "PuzzleTrainer/1.0", "Accept": self.headers.get("Accept", "*/*")})
        try:
            r = urllib.request.urlopen(req, timeout=60)
        except urllib.error.HTTPError as e:
            self.send_response(e.code); self.end_headers(); return
        except Exception:
            self.send_response(502); self.end_headers(); return
        self.send_response(200)
        self.send_header("Content-Type", r.headers.get("Content-Type", "application/json"))
        self.end_headers()
        try:
            while True:
                chunk = r.read1(65536) if hasattr(r, "read1") else r.read(65536)
                if not chunk:
                    break
                self.wfile.write(chunk); self.wfile.flush()
        except (BrokenPipeError, ConnectionResetError):
            pass


def running():
    with socket.socket() as s:
        return s.connect_ex(("127.0.0.1", PORT)) == 0


def open_app():
    for c in [r"C:\Program Files\Google\Chrome\Application\chrome.exe", r"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe"]:
        if os.path.exists(c):
            subprocess.Popen([c, f"--app={URL}", "--window-size=1300,880"])
            return
    webbrowser.open(URL)


if __name__ == "__main__":
    if running():
        open_app(); sys.exit()
    srv = http.server.ThreadingHTTPServer(("127.0.0.1", PORT), H)
    if "--no-open" not in sys.argv:
        open_app()
    srv.serve_forever()
