#!/usr/bin/env python3
"""Grapital Rumble — Native Fullscreen Linux Desktop App Launcher.

Starts an embedded threaded local HTTP Range server on a free ephemeral loopback port
and launches a dedicated hardware-accelerated fullscreen window (zero browser tabs/chrome,
instant audio autoplay, clean automatic server shutdown on exit).
"""
import argparse
import http.server
import json
import os
import re
import shutil
import signal
import socketserver
import subprocess
import sys
import threading

APP_DIR = os.environ.get('GRAPITAL_RUMBLE_DIR', '/usr/share/grapital-rumble')
if not os.path.isdir(APP_DIR):
    # Fallback to local development directory when run from source tree
    APP_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

MUSIC_DIR = os.path.join(APP_DIR, 'assets', 'music')
DATA_HOME = os.path.join(os.path.expanduser('~'), '.local', 'share', 'grapital-rumble')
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


def find_chromium_binary():
    for name in ('google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'brave-browser'):
        p = shutil.which(name)
        if p:
            return p
    return None


def launch_webkit_fallback(url, fullscreen=True):
    import gi
    gi.require_version('Gtk', '3.0')
    gi.require_version('WebKit2', '4.1')
    from gi.repository import Gtk, WebKit2
    win = Gtk.Window(title='GRAPITAL RUMBLE')
    win.set_default_size(1280, 720)
    if fullscreen:
        win.fullscreen()
    view = WebKit2.WebView()
    settings = view.get_settings()
    settings.set_enable_webgl(True)
    settings.set_enable_accelerated_2d_canvas(True)
    settings.set_media_playback_requires_user_gesture(False)
    view.load_uri(url)
    win.add(view)
    win.connect('destroy', Gtk.main_quit)
    win.show_all()
    Gtk.main()


def main():
    parser = argparse.ArgumentParser(description='Grapital Rumble 3D Brawler Battle Royale')
    parser.add_argument('--windowed', action='store_true', help='Start in a large window instead of fullscreen')
    parser.add_argument('--check', action='store_true', help='Verify assets & local server without opening a window')
    args = parser.parse_args()

    # Use a stable loopback port so browser localStorage origin stays identical across launches,
    # while /api/save also persists directly to ~/.local/share/grapital-rumble/save.json!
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
            body = resp.read().decode('utf-8')
        print(f'OK app_dir={APP_DIR} port={port} music={body}')
        httpd.shutdown()
        return 0

    data_home = DATA_HOME
    chrome_profile = os.path.join(data_home, 'chrome-profile')
    os.makedirs(chrome_profile, exist_ok=True)

    chrome_bin = find_chromium_binary()
    firefox_bin = shutil.which('firefox')

    proc = None
    try:
        if chrome_bin:
            cmd = [
                chrome_bin,
                f'--app={url}',
                '--class=grapital-rumble',
                f'--user-data-dir={chrome_profile}',
                '--enable-webgl',
                '--ignore-gpu-blocklist',
                '--enable-gpu-rasterization',
                '--enable-zero-copy',
                '--disable-background-timer-throttling',
                '--disable-renderer-backgrounding',
                '--autoplay-policy=no-user-gesture-required',
                '--no-first-run',
                '--no-default-browser-check',
            ]
            if args.windowed:
                cmd.append('--window-size=1366,768')
            else:
                cmd.append('--start-fullscreen')
            proc = subprocess.Popen(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            proc.wait()
        elif firefox_bin:
            ff_profile = os.path.join(data_home, 'firefox-profile')
            os.makedirs(ff_profile, exist_ok=True)
            cmd = [firefox_bin, '--no-remote', '-profile', ff_profile]
            if not args.windowed:
                cmd.append('--kiosk')
            cmd.append(url)
            proc = subprocess.Popen(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            proc.wait()
        else:
            launch_webkit_fallback(url, fullscreen=not args.windowed)
    except KeyboardInterrupt:
        if proc and proc.poll() is None:
            proc.send_signal(signal.SIGTERM)
    finally:
        httpd.shutdown()
    return 0


if __name__ == '__main__':
    sys.exit(main())
