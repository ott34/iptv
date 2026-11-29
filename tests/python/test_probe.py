import importlib.util
import json
import pathlib
import sys
import tempfile
import threading
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from unittest.mock import patch

ROOT = pathlib.Path(__file__).resolve().parents[2]
spec = importlib.util.spec_from_file_location('probe', ROOT / 'scripts/commands/playlist/probe.py')
probe = importlib.util.module_from_spec(spec)
spec.loader.exec_module(probe)


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *_):
        pass

    def do_GET(self):
        if self.headers.get('Referer') != 'https://player.example/' or self.headers.get('User-Agent') != 'Test Player':
            self.send_error(403)
            return
        bodies = {
            '/master.m3u8': b'#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=100\nmedia.m3u8\n',
            '/media.m3u8': b'#EXTM3U\n#EXT-X-KEY:METHOD=AES-128,URI="key"\n#EXTINF:5,\nsegment.ts\n',
            '/key': b'0123456789abcdef',
            '/segment.ts': b'\x47' + bytes(187),
            '/fake.m3u8': b'<html>Stream unavailable</html>',
            '/broken.m3u8': b'#EXTM3U\n#EXTINF:5,\nmissing.ts\n'
        }
        body = bodies.get(self.path)
        if body is None:
            self.send_error(404)
            return
        self.send_response(200)
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        self.wfile.write(body)


class ProbeTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.server = ThreadingHTTPServer(('127.0.0.1', 0), Handler)
        cls.thread = threading.Thread(target=cls.server.serve_forever, daemon=True)
        cls.thread.start()

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        cls.server.server_close()
        cls.thread.join()

    def entry(self, pathname):
        url = f'http://127.0.0.1:{self.server.server_port}{pathname}'
        return {'file': 'us.m3u', 'url': url, 'user_agent': 'Test Player',
                'referrer': 'https://player.example/', 'stanza': f'#EXTINF:-1,TV\n{url}'}

    def test_hls_checks_rendition_segment_key_and_custom_headers(self):
        self.assertEqual(probe.probe(self.entry('/master.m3u8'), 2, 2), 'passed_hls')

    def test_http_success_with_html_is_not_a_working_stream(self):
        self.assertEqual(probe.probe(self.entry('/fake.m3u8'), 2, 2), 'unrecognized_media')

    def test_missing_media_segment_fails(self):
        self.assertEqual(probe.probe(self.entry('/broken.m3u8'), 2, 2), 'http_404')

    def test_empty_verified_result_does_not_replace_previous_output_or_source(self):
        with tempfile.TemporaryDirectory() as directory:
            root = pathlib.Path(directory)
            output = root / 'verified'
            output.mkdir()
            (output / '.verified-streams').write_text('previous')
            (output / 'us.m3u').write_text('previous publication')
            source = root / 'source.json'
            original = json.dumps([self.entry('/fake.m3u8')])
            source.write_text(original)
            args = ['probe', '--input', str(source), '--output', str(output), '--reports', str(root / 'reports')]
            with patch.object(sys, 'argv', args), patch.object(probe.shutil, 'which', return_value='/fake/ffmpeg'):
                with self.assertRaisesRegex(ValueError, 'No streams passed'):
                    probe.main()
            self.assertEqual(source.read_text(), original)
            self.assertEqual((output / 'us.m3u').read_text(), 'previous publication')

    def test_decoder_requires_a_decoded_frame(self):
        import subprocess
        with patch.object(probe.subprocess, 'run', return_value=subprocess.CompletedProcess([], 0, 'frame=0\n')):
            self.assertEqual(probe.decode_video(self.entry('/dash.mpd'), 2), 'decoder_failed')
        with patch.object(probe.subprocess, 'run', return_value=subprocess.CompletedProcess([], 0, 'frame=1\n')):
            self.assertEqual(probe.decode_video(self.entry('/dash.mpd'), 2), 'passed_decoded_video')
