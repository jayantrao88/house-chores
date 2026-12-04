# Local test server: serves the app and a fake GitHub contents API on port 8765.
# Usage: python3 scripts/mock_server.py app /tmp/hc-data
# In the browser: localStorage.api_base = "http://127.0.0.1:8765"; localStorage.gh_token = "test"
import base64, hashlib, json, os, sys
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

APP, DATA = sys.argv[1], sys.argv[2]


class H(SimpleHTTPRequestHandler):
    def __init__(self, *a, **k):
        super().__init__(*a, directory=APP, **k)

    def cors(self):
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Headers", "*")
        self.send_header("Access-Control-Allow-Methods", "GET,PUT,OPTIONS")

    def reply(self, code, obj):
        b = json.dumps(obj).encode()
        self.send_response(code)
        self.cors()
        self.send_header("Content-Type", "application/json")
        self.end_headers()
        self.wfile.write(b)

    def data_path(self):
        p = self.path.split("?")[0]
        return os.path.join(DATA, p.split("/contents/", 1)[1]) if "/contents/" in p else None

    def do_OPTIONS(self):
        self.send_response(204)
        self.cors()
        self.end_headers()

    def do_GET(self):
        f = self.data_path()
        if not f:
            return super().do_GET()
        if os.path.isdir(f):
            return self.reply(200, [{"name": n} for n in sorted(os.listdir(f))])
        if not os.path.exists(f):
            return self.reply(404, {})
        raw = open(f, "rb").read()
        self.reply(200, {"content": base64.b64encode(raw).decode(), "sha": hashlib.sha1(raw).hexdigest()})

    def do_PUT(self):
        f = self.data_path()
        body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        if os.path.exists(f) and body.get("sha") != hashlib.sha1(open(f, "rb").read()).hexdigest():
            return self.reply(409, {})
        os.makedirs(os.path.dirname(f), exist_ok=True)
        open(f, "wb").write(base64.b64decode(body["content"]))
        self.reply(200, {})


ThreadingHTTPServer(("127.0.0.1", 8765), H).serve_forever()
