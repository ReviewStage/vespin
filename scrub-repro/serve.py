# Serves test.mp4 with Range support, 1 s latency and ~20 KB/s, on 127.0.0.1:8931
import http.server, os, re, time
P=os.path.join(os.path.dirname(os.path.abspath(__file__)),"test.mp4"); D=open(P,"rb").read()
class H(http.server.BaseHTTPRequestHandler):
    protocol_version="HTTP/1.1"
    def do_GET(self):
        time.sleep(1); m=re.match(r"bytes=(\d+)-(\d*)",self.headers.get("Range",""))
        a,b=(int(m[1]),min(int(m[2] or len(D)-1),len(D)-1)) if m else (0,len(D)-1)
        self.send_response(206 if m else 200)
        self.send_header("Content-Type","video/mp4"); self.send_header("Accept-Ranges","bytes")
        self.send_header("Content-Length",str(b-a+1))
        if m: self.send_header("Content-Range",f"bytes {a}-{b}/{len(D)}")
        self.end_headers()
        try:
            for i in range(a,b+1,2048): self.wfile.write(D[i:min(i+2048,b+1)]); time.sleep(.1)
        except OSError: pass
http.server.ThreadingHTTPServer(("127.0.0.1",8931),H).serve_forever()
