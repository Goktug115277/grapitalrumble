#!/usr/bin/env python3
"""Grapital Rumble — Native Fullscreen Windows Desktop App Launcher.

Bundled into a standalone single-file Windows .exe via PyInstaller.
Starts an embedded threaded local HTTP Range server on 127.0.0.1:38765,
persists settings/career stats to %APPDATA%\\GrapitalRumble\\save.json via /api/save,
and launches a dedicated hardware-accelerated fullscreen app window (Edge/Chrome/Brave).
"""
import argparse
import http.server
import json
import os
import re
import shutil
import socketserver
import subprocess
import sys
import threading
import webbrowser

if getattr(sys, 'frozen', False) and hasattr(sys, '_MEIPASS'):
    APP_DIR = sys._MEIPASS
else:
    APP_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

MUSIC_DIR = os.path.join(APP_DIR, 'assets', 'music')
APPDATA_ROOT = os.environ.get('APPDATA') or os.path.expanduser('~')
DATA_HOME = os.path.join(APPDATA_ROOT, 'GrapitalRumble')
SAVE_FILE = os.path.join(DATA_HOME, 'save.json')
DEFAULT_PORT = 38765
RANGE_RE = re.compile(r'bytes=(\d*)-(\d*)')


class AppHandler(http.server.SimpleHTTPRequestHandler):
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
        super().__init__(*args, directory=APP_DIR, **kwargs)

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


def find_windows_browser():
    pf86 = os.environ.get('PROGRAMFILES(X86)', r'C:\Program Files (x86)')
    pf = os.environ.get('PROGRAMFILES', r'C:\Program Files')
    local = os.environ.get('LOCALAPPDATA', '')

    candidates = [
        os.path.join(pf86, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
        os.path.join(pf, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
        os.path.join(pf, 'Google', 'Chrome', 'Application', 'chrome.exe'),
        os.path.join(pf86, 'Google', 'Chrome', 'Application', 'chrome.exe'),
        os.path.join(local, 'Google', 'Chrome', 'Application', 'chrome.exe'),
        os.path.join(pf, 'BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe'),
        os.path.join(local, 'BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe'),
    ]
    for path in candidates:
        if path and os.path.isfile(path):
            return path

    for exe in ('msedge.exe', 'chrome.exe', 'brave.exe'):
        found = shutil.which(exe)
        if found:
            return found
    return None


def main():
    parser = argparse.ArgumentParser(description='Grapital Rumble — Windows Desktop App')
    parser.add_argument('--windowed', action='store_true', help='Start in a large window instead of fullscreen')
    parser.add_argument('--check', action='store_true', help='Verify bundled assets & local server without opening a window')
    parser.add_argument('--check-file', default='', help='Write --check result to a file (useful for --noconsole builds)')
    args = parser.parse_args()

    try:
        httpd = ThreadingHTTPServer(('127.0.0.1', DEFAULT_PORT), AppHandler)
    except OSError:
        httpd = ThreadingHTTPServer(('127.0.0.1', 0), AppHandler)
    port = httpd.server_address[1]
    url = f'http://127.0.0.1:{port}/'

    srv_thread = threading.Thread(target=httpd.serve_forever, daemon=True)
    srv_thread.start()

    if args.check:
        import urllib.request
        with urllib.request.urlopen(url + 'api/music', timeout=5) as resp:
            music_body = resp.read().decode('utf-8')
        with urllib.request.urlopen(url + 'index.html', timeout=5) as resp:
            html_len = len(resp.read())
        msg = f'OK app_dir={APP_DIR} port={port} html_bytes={html_len} music={music_body}'
        if args.check_file:
            with open(args.check_file, 'w', encoding='utf-8') as fp:
                fp.write(msg + '\n')
        try:
            print(msg)
        except Exception:
            pass
        httpd.shutdown()
        return 0

    browser_profile = os.path.join(DATA_HOME, 'browser-profile')
    os.makedirs(browser_profile, exist_ok=True)
    browser_bin = find_windows_browser()

    proc = None
    try:
        if browser_bin:
            cmd = [
                browser_bin,
                f'--app={url}',
                f'--user-data-dir={browser_profile}',
                '--enable-webgl',
                '--ignore-gpu-blocklist',
                '--enable-gpu-rasterization',
                '--disable-background-timer-throttling',
                '--disable-renderer-backgrounding',
                '--autoplay-policy=no-user-gesture-required',
                '--no-first-run',
                '--no-default-browser-check',
            ]
            if args.windowed:
                cmd.append('--window-size=1600,900')
            else:
                cmd.append('--start-fullscreen')
            proc = subprocess.Popen(cmd)
            proc.wait()
        else:
            webbrowser.open(url)
            srv_thread.join()
    except KeyboardInterrupt:
        pass
    finally:
        if proc is not None and proc.poll() is None:
            try:
                proc.terminate()
            except Exception:
                pass
        try:
            httpd.shutdown()
            httpd.server_close()
        except Exception:
            pass
    return 0


if __name__ == '__main__':
    sys.exit(main())
