#!/usr/bin/env python3
import http.server
import socketserver
import os
import re
import json

PORT = 8765
DIRECTORY = os.path.dirname(os.path.abspath(__file__))
MUSIC_DIR = os.path.join(DIRECTORY, 'assets', 'music')
DATA_HOME = os.path.join(os.path.expanduser('~'), '.local', 'share', 'grapital-rumble')
SAVE_FILE = os.path.join(DATA_HOME, 'save.json')
RANGE_RE = re.compile(r'bytes=(\d*)-(\d*)')


class GameHandler(http.server.SimpleHTTPRequestHandler):
    extensions_map = {
        **http.server.SimpleHTTPRequestHandler.extensions_map,
        '.js': 'application/javascript',
        '.mjs': 'application/javascript',
        '.wasm': 'application/wasm',
        '.glb': 'model/gltf-binary',
        '.gltf': 'model/gltf+json',
        '.hdr': 'application/octet-stream',
        '.bin': 'application/octet-stream',
        '.mp3': 'audio/mpeg',
        '.ogg': 'audio/ogg',
        '.wav': 'audio/wav',
        '.m4a': 'audio/mp4',
        '.flac': 'audio/flac',
    }

    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=DIRECTORY, **kwargs)

    def do_GET(self):
        req_path = self.path.split('?', 1)[0]
        if req_path == '/api/save':
            payload = b'{}'
            if os.path.isfile(SAVE_FILE):
                try:
                    with open(SAVE_FILE, 'rb') as fp:
                        raw = fp.read()
                    json.loads(raw.decode('utf-8'))
                    payload = raw
                except Exception:
                    payload = b'{}'
            self.send_response(200)
            self.send_header('Content-Type', 'application/json')
            self.send_header('Content-Length', str(len(payload)))
            self.end_headers()
            self.wfile.write(payload)
            return

        if req_path == '/api/music':
            tracks = {}
            if os.path.isdir(MUSIC_DIR):
                for fn in sorted(os.listdir(MUSIC_DIR)):
                    low = fn.lower()
                    if not low.endswith(('.mp3', '.ogg', '.wav', '.m4a', '.flac')):
                        continue
                    stem = os.path.splitext(low)[0]
                    for slot in ('lobby', 'barge', 'battle', 'final'):
                        if stem == slot or stem.startswith(slot):
                            tracks[slot] = f'./assets/music/{fn}'
            payload = json.dumps(tracks).encode('utf-8')
            self.send_response(200)
            self.send_header('Content-Type', 'application/json')
            self.send_header('Content-Length', str(len(payload)))
            self.end_headers()
            self.wfile.write(payload)
            return

        # Support HTTP Byte-Range requests (206 Partial Content) for smooth MP3 seeking & looping
        range_hdr = self.headers.get('Range')
        path = self.translate_path(self.path)
        if range_hdr and os.path.isfile(path):
            m = RANGE_RE.match(range_hdr.strip())
            if m:
                file_size = os.path.getsize(path)
                start_s, end_s = m.groups()
                if start_s == '' and end_s != '':
                    length = int(end_s)
                    start = max(0, file_size - length)
                    end = file_size - 1
                else:
                    start = int(start_s) if start_s else 0
                    end = int(end_s) if end_s else file_size - 1
                end = min(end, file_size - 1)
                if start > end or start >= file_size:
                    self.send_response(416)
                    self.send_header('Content-Range', f'bytes */{file_size}')
                    self.end_headers()
                    return
                chunk_len = end - start + 1
                ctype = self.guess_type(path)
                self.send_response(206)
                self.send_header('Content-Type', ctype)
                self.send_header('Accept-Ranges', 'bytes')
                self.send_header('Content-Range', f'bytes {start}-{end}/{file_size}')
                self.send_header('Content-Length', str(chunk_len))
                self.end_headers()
                with open(path, 'rb') as fp:
                    fp.seek(start)
                    remaining = chunk_len
                    while remaining > 0:
                        buf = fp.read(min(65536, remaining))
                        if not buf:
                            break
                        self.wfile.write(buf)
                        remaining -= len(buf)
                return

        super().do_GET()

    def do_POST(self):
        req_path = self.path.split('?', 1)[0]
        if req_path == '/api/save':
            try:
                length = int(self.headers.get('Content-Length', '0') or '0')
                if length <= 0 or length > 262144:
                    self.send_response(400)
                    self.end_headers()
                    return
                body = self.rfile.read(length)
                data = json.loads(body.decode('utf-8'))
                if not isinstance(data, dict):
                    raise ValueError('Expected JSON object')
                os.makedirs(DATA_HOME, exist_ok=True)
                tmp_path = SAVE_FILE + '.tmp'
                with open(tmp_path, 'w', encoding='utf-8') as fp:
                    json.dump(data, fp, ensure_ascii=False, indent=2)
                os.replace(tmp_path, SAVE_FILE)
                ok = b'{"ok":true}'
                self.send_response(200)
                self.send_header('Content-Type', 'application/json')
                self.send_header('Content-Length', str(len(ok)))
                self.end_headers()
                self.wfile.write(ok)
            except Exception:
                self.send_response(400)
                self.end_headers()
            return
        self.send_response(404)
        self.end_headers()

    def end_headers(self):
        self.send_header('Accept-Ranges', 'bytes')
        self.send_header('Cache-Control', 'no-cache')
        super().end_headers()

    def log_message(self, format, *args):
        pass


class ThreadingHTTPServer(socketserver.ThreadingMixIn, socketserver.TCPServer):
    allow_reuse_address = True
    daemon_threads = True


if __name__ == '__main__':
    os.makedirs(MUSIC_DIR, exist_ok=True)
    with ThreadingHTTPServer(('127.0.0.1', PORT), GameHandler) as httpd:
        print(f'Grapital Rumble server running at http://127.0.0.1:{PORT}', flush=True)
        httpd.serve_forever()
