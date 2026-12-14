"""Serve source/ui for the UX battery, with stub.js and ux.js injected. Local use only.

Only /ui/, /extension/images/ and the two injected scripts are served; every other path is a 404, and a request
whose Host header is not this server (127.0.0.1:PORT or localhost:PORT) is refused, so a web page cannot reach it
through DNS rebinding.
"""
import http.server, os, sys

ROOT = os.path.abspath(sys.argv[1]); PORT = int(sys.argv[2])
HERE = os.path.dirname(os.path.abspath(__file__))
HOSTS = {f'127.0.0.1:{PORT}', f'localhost:{PORT}'}
ALLOWED = ('/ui/', '/extension/images/')
SCRIPTS = {'/__stub.js': 'stub.js', '/__ux.js': 'ux.js'}
PAGES = ('/ui/index.html', '/ui/setup.html')
TAG = '<script defer src="i18n.js"></script>'
INJECT = '<script src="i18n.js"></script><script src="/__stub.js"></script><script defer src="/__ux.js"></script>'


def inject(path):
    html = open(os.path.join(ROOT, path.lstrip('/')), encoding='utf-8').read()
    if html.count(TAG) != 1:
        raise RuntimeError(f'{path}: expected exactly one {TAG!r} to replace, found {html.count(TAG)}')
    return html.replace(TAG, INJECT, 1).encode()


class Handler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *a, **k): super().__init__(*a, directory=ROOT, **k)

    def end_headers(self): self.send_header('Cache-Control', 'no-store'); super().end_headers()

    def send(self, body, kind):
        self.send_response(200); self.send_header('Content-Type', kind); self.end_headers(); self.wfile.write(body)

    def do_HEAD(self): self.send_error(405)

    def do_GET(self):
        if self.headers.get('Host') not in HOSTS:
            return self.send_error(403, 'unexpected Host header')
        path = self.path.split('?')[0].split('#')[0]
        if '..' in path or '//' in path:
            return self.send_error(404)
        if path in SCRIPTS:
            return self.send(open(os.path.join(HERE, SCRIPTS[path]), 'rb').read(), 'text/javascript')
        if path in PAGES:
            return self.send(inject(path), 'text/html')  # raises (500 + traceback) if the page changed shape
        if not path.startswith(ALLOWED):
            return self.send_error(404)
        super().do_GET()


if __name__ == '__main__':
    for page in PAGES: inject(page)  # fail at start, loudly, if the script tag is not there
    http.server.ThreadingHTTPServer(('127.0.0.1', PORT), Handler).serve_forever()
