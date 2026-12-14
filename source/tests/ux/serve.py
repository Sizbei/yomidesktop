import http.server, os, sys
ROOT=sys.argv[1]; STUB=os.path.join(os.path.dirname(os.path.abspath(__file__)),'stub.js')
class H(http.server.SimpleHTTPRequestHandler):
    def __init__(s,*a,**k): super().__init__(*a,directory=ROOT,**k)
    def end_headers(s): s.send_header('Cache-Control','no-store'); super().end_headers()
    def do_GET(s):
        p=s.path.split('?')[0]
        if p in ('/__stub.js','/__ux.js'):
            b=open(os.path.join(os.path.dirname(STUB),p[3:]),'rb').read(); s.send_response(200); s.send_header('Content-Type','text/javascript'); s.end_headers(); s.wfile.write(b); return
        if p in ('/ui/index.html','/ui/setup.html'):
            b=open(ROOT+p,encoding='utf-8').read().replace('<script defer src="i18n.js"></script>','<script src="i18n.js"></script><script src="/__stub.js"></script><script defer src="/__ux.js"></script>',1).encode()
            s.send_response(200); s.send_header('Content-Type','text/html'); s.end_headers(); s.wfile.write(b); return
        super().do_GET()
http.server.ThreadingHTTPServer(('127.0.0.1',int(sys.argv[2])),H).serve_forever()
