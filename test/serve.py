"""本機開發伺服器：提供 mock.html，並加上 CORS 標頭，方便在真實頁面注入 src/ 測試。"""
import http.server
import sys
from pathlib import Path


class Handler(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Cache-Control", "no-store")
        super().end_headers()


if __name__ == "__main__":
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8765
    root = Path(__file__).resolve().parent.parent
    handler = lambda *a, **kw: Handler(*a, directory=str(root), **kw)
    http.server.ThreadingHTTPServer(("127.0.0.1", port), handler).serve_forever()
